import Anthropic from "@anthropic-ai/sdk";

import { env } from "~/env";
import { type AssistantMessage } from "~/lib/validators/assistant";

/**
 * Language model behind the dovivo assistant (US-24, ADR 0003). Chosen with
 * `ASSISTANT_PROVIDER`: `anthropic` (Claude API) for staging and production, `ollama` (an open
 * model running on the same machine) for local development and the demo, at no cost.
 *
 * Kept behind this small interface so the assistant can be tested with a fake.
 */
/**
 * A function the model can call while answering (e.g. searching listings, US-24.B2). The input
 * comes from the model, so `run` must validate it; an invalid input is returned as an error for
 * the model to correct, not thrown.
 */
export type AssistantTool = {
  name: string;
  description: string;
  /** JSON Schema of the input object. */
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    additionalProperties?: boolean;
  };
  run(input: unknown): Promise<{ content: string; isError?: boolean }>;
};

export type AssistantProvider = {
  complete(request: {
    system: string;
    messages: AssistantMessage[];
    tools?: AssistantTool[];
  }): Promise<{ text: string; refused: boolean }>;
};

/**
 * Output tokens per model call. The prompt asks for short answers; this is only the ceiling. On
 * Claude it also covers the model's thinking (adaptive, on by default), so leave room for both
 * or long answers get cut halfway.
 */
export const ASSISTANT_MAX_TOKENS = 4096;
/**
 * Model calls per user message that may use tools. Bounds the cost of one message if the model
 * keeps calling tools; the last call's text is the answer.
 */
export const ASSISTANT_MAX_ROUNDS = 3;
/** Fail fast: a slow model must not keep the request waiting for minutes. */
const TIMEOUT_MS = 30_000;

export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";
export const DEFAULT_OLLAMA_MODEL = "llama3.2";
const DEFAULT_OLLAMA_URL = "http://localhost:11434";

type MessagesClient = Pick<Anthropic["messages"], "create">;

/** The answer hit `ASSISTANT_MAX_TOKENS`: it may end halfway through a sentence. */
function warnCutOff() {
  console.warn(
    `[assistant] The model reached ASSISTANT_MAX_TOKENS (${ASSISTANT_MAX_TOKENS}): the answer may be cut off`,
  );
}

async function runTool(
  tools: AssistantTool[],
  name: string,
  input: unknown,
): Promise<{ content: string; isError?: boolean }> {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return { content: `Unknown tool: ${name}`, isError: true };
  return tool.run(input);
}

export function createAnthropicProvider(
  messages: MessagesClient,
  model: string,
): AssistantProvider {
  return {
    async complete({ system, messages: conversation, tools = [] }) {
      const history: Anthropic.MessageParam[] = [...conversation];
      for (let round = 1; ; round++) {
        const response = await messages.create({
          model,
          max_tokens: ASSISTANT_MAX_TOKENS,
          // FAQ answers and filter extraction don't need deep reasoning: low effort is faster
          // and cheaper.
          output_config: { effort: "low" },
          system,
          messages: history,
          ...(tools.length > 0 && {
            tools: tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              input_schema: tool.inputSchema,
            })),
          }),
        });
        const calls = response.content.filter(
          (block) => block.type === "tool_use",
        );
        if (
          response.stop_reason !== "tool_use" ||
          calls.length === 0 ||
          round >= ASSISTANT_MAX_ROUNDS
        ) {
          const text = response.content
            .flatMap((block) => (block.type === "text" ? [block.text] : []))
            .join("")
            .trim();
          if (response.stop_reason === "max_tokens") warnCutOff();
          return { text, refused: response.stop_reason === "refusal" };
        }
        // All the results go back in one user message, in the order of the calls.
        const results = await Promise.all(
          calls.map(async (call) => {
            const result = await runTool(tools, call.name, call.input);
            return {
              type: "tool_result" as const,
              tool_use_id: call.id,
              content: result.content,
              ...(result.isError && { is_error: true }),
            };
          }),
        );
        history.push(
          { role: "assistant", content: response.content },
          { role: "user", content: results },
        );
      }
    },
  };
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

type OllamaMessage = {
  role: string;
  content: string;
  tool_calls?: { function: { name: string; arguments: unknown } }[];
  tool_name?: string;
};

export function createOllamaProvider(
  fetchImpl: FetchLike,
  baseUrl: string,
  model: string,
): AssistantProvider {
  const url = `${baseUrl.replace(/\/+$/, "")}/api/chat`;
  return {
    async complete({ system, messages, tools = [] }) {
      const history: OllamaMessage[] = [
        { role: "system", content: system },
        ...messages,
      ];
      for (let round = 1; ; round++) {
        const response = await fetchImpl(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            stream: false,
            messages: history,
            ...(tools.length > 0 && {
              tools: tools.map((tool) => ({
                type: "function",
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.inputSchema,
                },
              })),
            }),
            options: { num_predict: ASSISTANT_MAX_TOKENS },
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) {
          throw new Error(`Ollama answered HTTP ${response.status}`);
        }
        const data = (await response.json()) as {
          message?: Partial<OllamaMessage>;
          done_reason?: string;
        };
        if (data.done_reason === "length") warnCutOff();
        const message = data.message;
        if (typeof message?.content !== "string") {
          throw new Error("Ollama answered without a message");
        }
        const calls = message.tool_calls ?? [];
        if (calls.length === 0 || round >= ASSISTANT_MAX_ROUNDS) {
          return { text: message.content.trim(), refused: false };
        }
        history.push({
          role: "assistant",
          content: message.content,
          tool_calls: calls,
        });
        for (const call of calls) {
          const result = await runTool(
            tools,
            call.function.name,
            call.function.arguments,
          );
          history.push({
            role: "tool",
            tool_name: call.function.name,
            content: result.content,
          });
        }
      }
    },
  };
}

let cached: AssistantProvider | null | undefined;

/**
 * The provider configured in the env, or `null` when the assistant is off (no
 * `ASSISTANT_PROVIDER`, or `anthropic` without `ANTHROPIC_API_KEY`): the rest of the app works.
 */
export function getAssistantProvider(): AssistantProvider | null {
  if (cached !== undefined) return cached;

  if (env.ASSISTANT_PROVIDER === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) {
      console.warn(
        "[assistant] ASSISTANT_PROVIDER is anthropic but ANTHROPIC_API_KEY is missing",
      );
      cached = null;
      return cached;
    }
    const client = new Anthropic({
      apiKey: env.ANTHROPIC_API_KEY,
      timeout: TIMEOUT_MS,
      maxRetries: 1,
    });
    cached = createAnthropicProvider(
      client.messages,
      env.ASSISTANT_MODEL ?? DEFAULT_ANTHROPIC_MODEL,
    );
  } else if (env.ASSISTANT_PROVIDER === "ollama") {
    cached = createOllamaProvider(
      (url, init) => fetch(url, init),
      env.OLLAMA_URL ?? DEFAULT_OLLAMA_URL,
      env.ASSISTANT_MODEL ?? DEFAULT_OLLAMA_MODEL,
    );
  } else {
    cached = null;
  }
  return cached;
}

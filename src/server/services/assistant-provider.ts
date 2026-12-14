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
export type AssistantProvider = {
  complete(request: {
    system: string;
    messages: AssistantMessage[];
  }): Promise<{ text: string; refused: boolean }>;
};

/** Short answers: keeps the cost per message low and the chat readable. */
export const ASSISTANT_MAX_TOKENS = 1024;
/** Fail fast: a slow model must not keep the request waiting for minutes. */
const TIMEOUT_MS = 30_000;

export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";
export const DEFAULT_OLLAMA_MODEL = "llama3.2";
const DEFAULT_OLLAMA_URL = "http://localhost:11434";

type MessagesClient = Pick<Anthropic["messages"], "create">;

export function createAnthropicProvider(
  messages: MessagesClient,
  model: string,
): AssistantProvider {
  return {
    async complete({ system, messages: conversation }) {
      const response = await messages.create({
        model,
        max_tokens: ASSISTANT_MAX_TOKENS,
        // FAQ answers don't need deep reasoning: low effort is faster and cheaper.
        output_config: { effort: "low" },
        system,
        messages: conversation,
      });
      const text = response.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("")
        .trim();
      return { text, refused: response.stop_reason === "refusal" };
    },
  };
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function createOllamaProvider(
  fetchImpl: FetchLike,
  baseUrl: string,
  model: string,
): AssistantProvider {
  const url = `${baseUrl.replace(/\/+$/, "")}/api/chat`;
  return {
    async complete({ system, messages }) {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          messages: [{ role: "system", content: system }, ...messages],
          options: { num_predict: ASSISTANT_MAX_TOKENS },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`Ollama answered HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        message?: { content?: unknown };
      };
      const text = data.message?.content;
      if (typeof text !== "string") {
        throw new Error("Ollama answered without a message");
      }
      return { text: text.trim(), refused: false };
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

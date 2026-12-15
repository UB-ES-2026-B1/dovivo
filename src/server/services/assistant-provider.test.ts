import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ASSISTANT_MAX_ROUNDS,
  ASSISTANT_MAX_TOKENS,
  createAnthropicProvider,
  createOllamaProvider,
  type AssistantTool,
} from "./assistant-provider";

const config = vi.hoisted(() => ({
  ASSISTANT_PROVIDER: undefined as string | undefined,
  ANTHROPIC_API_KEY: undefined as string | undefined,
  ASSISTANT_MODEL: undefined as string | undefined,
  OLLAMA_URL: undefined as string | undefined,
}));
vi.mock("~/env", () => ({ env: config }));

const request = {
  system: "You are the dovivo assistant.",
  messages: [
    { role: "user" as const, content: "Hi" },
    { role: "assistant" as const, content: "Hello!" },
    { role: "user" as const, content: "What is a draft?" },
  ],
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("createAnthropicProvider", () => {
  const create = vi.fn();
  const provider = createAnthropicProvider({ create }, "claude-haiku-5-5");

  beforeEach(() => create.mockReset());

  it("sends the model, a token cap, low effort, the system prompt and the conversation", async () => {
    create.mockResolvedValue({
      content: [{ type: "text", text: "A draft is private." }],
      stop_reason: "end_turn",
    });

    await expect(provider.complete(request)).resolves.toEqual({
      text: "A draft is private.",
      refused: false,
    });
    expect(create).toHaveBeenCalledWith({
      model: "claude-haiku-5-5",
      max_tokens: ASSISTANT_MAX_TOKENS,
      output_config: { effort: "low" },
      system: request.system,
      messages: request.messages,
    });
  });

  it("joins the text blocks and skips the others", async () => {
    create.mockResolvedValue({
      content: [
        { type: "thinking", thinking: "" },
        { type: "text", text: "First. " },
        { type: "text", text: "Second. " },
      ],
      stop_reason: "end_turn",
    });

    await expect(provider.complete(request)).resolves.toEqual({
      text: "First. Second.",
      refused: false,
    });
  });

  it("reports a refusal", async () => {
    create.mockResolvedValue({ content: [], stop_reason: "refusal" });

    await expect(provider.complete(request)).resolves.toEqual({
      text: "",
      refused: true,
    });
  });

  it("returns a cut-off answer and warns about it", async () => {
    create.mockResolvedValue({
      content: [{ type: "text", text: "First, open" }],
      stop_reason: "max_tokens",
    });

    await expect(provider.complete(request)).resolves.toEqual({
      text: "First, open",
      refused: false,
    });
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("ASSISTANT_MAX_TOKENS"),
    );
  });
});

describe("createOllamaProvider", () => {
  const fetchImpl =
    vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  const provider = createOllamaProvider(
    fetchImpl,
    "http://localhost:11434/",
    "llama3.2",
  );

  beforeEach(() => fetchImpl.mockReset());

  it("posts the system prompt and the conversation to /api/chat without streaming", async () => {
    fetchImpl.mockResolvedValue(
      Response.json({ message: { role: "assistant", content: " A draft. " } }),
    );

    await expect(provider.complete(request)).resolves.toEqual({
      text: "A draft.",
      refused: false,
    });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("http://localhost:11434/api/chat");
    expect(JSON.parse(init.body as string)).toEqual({
      model: "llama3.2",
      stream: false,
      messages: [
        { role: "system", content: request.system },
        ...request.messages,
      ],
      options: { num_predict: ASSISTANT_MAX_TOKENS },
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns a cut-off answer and warns about it", async () => {
    fetchImpl.mockResolvedValue(
      Response.json({
        message: { role: "assistant", content: "First, open" },
        done_reason: "length",
      }),
    );

    await expect(provider.complete(request)).resolves.toEqual({
      text: "First, open",
      refused: false,
    });
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("ASSISTANT_MAX_TOKENS"),
    );
  });

  it("throws on an HTTP error or an answer without a message", async () => {
    fetchImpl.mockResolvedValueOnce(
      new Response("model not found", { status: 404 }),
    );
    await expect(provider.complete(request)).rejects.toThrow("HTTP 404");

    fetchImpl.mockResolvedValueOnce(Response.json({ done: true }));
    await expect(provider.complete(request)).rejects.toThrow(
      "without a message",
    );
  });
});

describe("getAssistantProvider", () => {
  // The provider is cached per module: load a fresh copy for each configuration.
  const load = async () => {
    vi.resetModules();
    const fresh = await import("./assistant-provider");
    return fresh.getAssistantProvider();
  };

  beforeEach(() => {
    config.ASSISTANT_PROVIDER = undefined;
    config.ANTHROPIC_API_KEY = undefined;
  });

  it("is off when no provider is configured", async () => {
    await expect(load()).resolves.toBeNull();
  });

  it("is off, with a warning, for anthropic without an API key", async () => {
    config.ASSISTANT_PROVIDER = "anthropic";

    await expect(load()).resolves.toBeNull();
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it.each([
    ["anthropic", "sk-ant-test"],
    ["ollama", undefined],
  ])("returns a provider for %s", async (name, key) => {
    config.ASSISTANT_PROVIDER = name;
    config.ANTHROPIC_API_KEY = key;

    const provider = await load();
    expect(provider).not.toBeNull();
    expect(typeof provider?.complete).toBe("function");
  });
});

describe("tool use", () => {
  const run = vi.fn<AssistantTool["run"]>();
  const tool: AssistantTool = {
    name: "search_listings",
    description: "Search listings",
    inputSchema: { type: "object", properties: { city: { type: "string" } } },
    run,
  };
  const question = {
    system: "sys",
    messages: [{ role: "user" as const, content: "Flats in Girona?" }],
    tools: [tool],
  };

  beforeEach(() => {
    run.mockReset();
    run.mockResolvedValue({ content: '{"total":1}' });
  });

  describe("anthropic", () => {
    const create = vi.fn();
    const provider = createAnthropicProvider({ create }, "claude-haiku-5-5");
    const toolUse = {
      content: [
        { type: "text", text: "Let me look." },
        {
          type: "tool_use",
          id: "toolu_1",
          name: "search_listings",
          input: { city: "Girona" },
        },
      ],
      stop_reason: "tool_use",
    };

    beforeEach(() => create.mockReset());

    it("runs the tool, sends the result back and returns the final text", async () => {
      create.mockResolvedValueOnce(toolUse).mockResolvedValueOnce({
        content: [{ type: "text", text: "The cheapest is in Girona." }],
        stop_reason: "end_turn",
      });

      await expect(provider.complete(question)).resolves.toEqual({
        text: "The cheapest is in Girona.",
        refused: false,
      });
      expect(run).toHaveBeenCalledWith({ city: "Girona" });
      expect(create.mock.calls[0]![0]).toMatchObject({
        tools: [
          {
            name: "search_listings",
            description: "Search listings",
            input_schema: tool.inputSchema,
          },
        ],
      });
      // The second call carries the model's turn unchanged and the tool result after it.
      const secondCall = create.mock.calls[1]![0] as { messages: unknown[] };
      expect(secondCall.messages).toEqual([
        ...question.messages,
        { role: "assistant", content: toolUse.content },
        {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "toolu_1",
              content: '{"total":1}',
            },
          ],
        },
      ]);
    });

    it("marks errors and unknown tools as error results", async () => {
      run.mockResolvedValue({ content: "Invalid filters", isError: true });
      create
        .mockResolvedValueOnce({
          content: [
            { ...toolUse.content[1], id: "toolu_1" },
            { ...toolUse.content[1], id: "toolu_2", name: "delete_listing" },
          ],
          stop_reason: "tool_use",
        })
        .mockResolvedValueOnce({
          content: [{ type: "text", text: "Sorry." }],
          stop_reason: "end_turn",
        });

      await provider.complete(question);

      const secondCall = create.mock.calls[1]![0] as {
        messages: { content: unknown }[];
      };
      expect(secondCall.messages.at(-1)!.content).toEqual([
        {
          type: "tool_result",
          tool_use_id: "toolu_1",
          content: "Invalid filters",
          is_error: true,
        },
        {
          type: "tool_result",
          tool_use_id: "toolu_2",
          content: "Unknown tool: delete_listing",
          is_error: true,
        },
      ]);
    });

    it(`stops after ${ASSISTANT_MAX_ROUNDS} calls even if the model keeps using tools`, async () => {
      create.mockResolvedValue(toolUse);

      await expect(provider.complete(question)).resolves.toEqual({
        text: "Let me look.",
        refused: false,
      });
      expect(create).toHaveBeenCalledTimes(ASSISTANT_MAX_ROUNDS);
      expect(run).toHaveBeenCalledTimes(ASSISTANT_MAX_ROUNDS - 1);
    });

    it("sends no tools when there are none", async () => {
      create.mockResolvedValue({
        content: [{ type: "text", text: "Hi" }],
        stop_reason: "end_turn",
      });

      await provider.complete({ ...question, tools: [] });

      expect(create.mock.calls[0]![0]).not.toHaveProperty("tools");
    });
  });

  describe("ollama", () => {
    const fetchImpl =
      vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
    const provider = createOllamaProvider(
      fetchImpl,
      "http://localhost:11434",
      "llama3.2",
    );
    const body = (call: number) =>
      JSON.parse(fetchImpl.mock.calls[call]![1].body as string) as {
        messages: unknown[];
        tools?: unknown[];
      };

    beforeEach(() => fetchImpl.mockReset());

    it("runs the tool calls and sends the results back as tool messages", async () => {
      const assistantTurn = {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            function: {
              name: "search_listings",
              arguments: { city: "Girona" },
            },
          },
        ],
      };
      fetchImpl
        .mockResolvedValueOnce(Response.json({ message: assistantTurn }))
        .mockResolvedValueOnce(
          Response.json({
            message: { role: "assistant", content: "One flat in Girona." },
          }),
        );

      await expect(provider.complete(question)).resolves.toEqual({
        text: "One flat in Girona.",
        refused: false,
      });
      expect(run).toHaveBeenCalledWith({ city: "Girona" });
      expect(body(0).tools).toEqual([
        {
          type: "function",
          function: {
            name: "search_listings",
            description: "Search listings",
            parameters: tool.inputSchema,
          },
        },
      ]);
      expect(body(1).messages.slice(-2)).toEqual([
        assistantTurn,
        { role: "tool", tool_name: "search_listings", content: '{"total":1}' },
      ]);
    });

    it(`stops after ${ASSISTANT_MAX_ROUNDS} calls`, async () => {
      fetchImpl.mockImplementation(async () =>
        Response.json({
          message: {
            role: "assistant",
            content: "Searching",
            tool_calls: [
              { function: { name: "search_listings", arguments: {} } },
            ],
          },
        }),
      );

      await expect(provider.complete(question)).resolves.toEqual({
        text: "Searching",
        refused: false,
      });
      expect(fetchImpl).toHaveBeenCalledTimes(ASSISTANT_MAX_ROUNDS);
    });
  });
});

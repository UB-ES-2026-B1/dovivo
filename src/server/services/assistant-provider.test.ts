import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ASSISTANT_MAX_TOKENS,
  createAnthropicProvider,
  createOllamaProvider,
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

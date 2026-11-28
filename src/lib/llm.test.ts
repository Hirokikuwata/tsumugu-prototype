import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { complete, getLlmConfig, getProviderLabel, isLiveMode, LlmError, streamComplete } from "./llm";

const ENV_KEYS = [
  "LLM_PROVIDER",
  "GEMINI_API_KEY",
  "GEMINI_BASE_URL",
  "GEMINI_MODEL",
  "GEMINI_REASONING_EFFORT",
] as const;

function sseResponse(lines: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const l of lines) controller.enqueue(encoder.encode(l));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

const jsonResponse = (content: string): Response =>
  new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));

type FetchMock = ReturnType<typeof vi.fn<(url: string, init: RequestInit) => Promise<Response>>>;
const bodyOf = (mock: FetchMock, call = 0): Record<string, unknown> => JSON.parse(String(mock.mock.calls[call]![1].body)) as Record<string, unknown>;

beforeEach(() => {
  for (const k of ENV_KEYS) process.env[k] = "";
});
afterEach(() => {
  for (const k of ENV_KEYS) process.env[k] = "";
  vi.unstubAllGlobals();
});

describe("mode", () => {
  it("is in demo mode without a Gemini API key", () => {
    expect(isLiveMode()).toBe(false);
    expect(getProviderLabel()).toBeNull();
  });

  it("uses Gemini when the key is set", () => {
    process.env.GEMINI_API_KEY = "g-key";
    expect(getLlmConfig()).toMatchObject({
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini-3.5-flash-lite",
    });
    expect(getProviderLabel()).toBe("Gemini");
  });

  it("can be forced into demo mode even with a key", () => {
    process.env.GEMINI_API_KEY = "g-key";
    process.env.LLM_PROVIDER = "demo";
    expect(isLiveMode()).toBe(false);
  });
});

describe("requests", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_BASE_URL = "https://example.test";
  });

  it("streams deltas and usage", async () => {
    const fetchMock: FetchMock = vi.fn(async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"こん"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"にちは"}}]}\n',
        '\ndata: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":3,"total_tokens":13}}\n\n',
        "data: [DONE]\n\n",
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    let text = "";
    let total = 0;
    for await (const c of streamComplete({ messages: [{ role: "user", content: "hi" }] })) {
      if (c.text) text += c.text;
      if (c.usage) total = c.usage.totalTokens;
    }
    expect(text).toBe("こんにちは");
    expect(total).toBe(13);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://example.test/chat/completions");
    const body = bodyOf(fetchMock);
    expect(body.stream).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
  });

  it("maps HTTP errors to user-friendly messages", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad key", { status: 401 })));
    await expect(complete({ messages: [{ role: "user", content: "x" }] })).rejects.toMatchObject({ name: "LlmError", status: 401 });
  });

  it("times out slow requests", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      ),
    );
    const err = await complete({ messages: [{ role: "user", content: "x" }], timeoutMs: 20 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect((err as LlmError).userMessage).toContain("時間がかかりすぎ");
  });

  it("requests JSON mode for extraction", async () => {
    const fetchMock: FetchMock = vi.fn(async () => jsonResponse("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const res = await complete({ messages: [{ role: "user", content: "x" }], json: true });
    expect(res.content).toBe("{}");
    expect(bodyOf(fetchMock).response_format).toEqual({ type: "json_object" });
  });
});

describe("gemini", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "g-key";
  });

  it("uses the OpenAI-compatible endpoint with minimal reasoning", async () => {
    const fetchMock: FetchMock = vi.fn(async () => jsonResponse("こんにちは"));
    vi.stubGlobal("fetch", fetchMock);
    await complete({ messages: [{ role: "user", content: "x" }] });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer g-key");
    const body = bodyOf(fetchMock);
    expect(body.model).toBe("gemini-3.5-flash-lite");
    expect(body.reasoning_effort).toBe("minimal");
    expect(body.thinking).toBeUndefined();
  });

  it("allows overriding model and reasoning effort", async () => {
    process.env.GEMINI_MODEL = "gemini-2.5-flash-lite";
    process.env.GEMINI_REASONING_EFFORT = "none";
    const fetchMock: FetchMock = vi.fn(async () => jsonResponse("ok"));
    vi.stubGlobal("fetch", fetchMock);
    await complete({ messages: [{ role: "user", content: "x" }] });
    expect(bodyOf(fetchMock)).toMatchObject({ model: "gemini-2.5-flash-lite", reasoning_effort: "none" });
  });

  it("retries without json_object when the endpoint rejects it", async () => {
    const fetchMock: FetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(new Response("response_format not supported", { status: 400 }))
      .mockResolvedValueOnce(jsonResponse('{"memories":[]}'));
    vi.stubGlobal("fetch", fetchMock);
    const res = await complete({ messages: [{ role: "user", content: "x" }], json: true });
    expect(res.content).toBe('{"memories":[]}');
    expect(bodyOf(fetchMock, 0).response_format).toEqual({ type: "json_object" });
    expect(bodyOf(fetchMock, 1).response_format).toBeUndefined();
  });

  it("does not retry other 400 errors for non-JSON requests", async () => {
    const fetchMock: FetchMock = vi.fn(async () => new Response("bad", { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(complete({ messages: [{ role: "user", content: "x" }] })).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

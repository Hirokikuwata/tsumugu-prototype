/**
 * Server-side LLM client for OpenAI-compatible /chat/completions endpoints.
 * Uses Gemini through Google's OpenAI compatibility layer.
 * Never import this module from client components: it reads API keys.
 */
import "server-only";
import { isApiBudgetExhausted, recordApiCall } from "./budget";
import { parseSseStream } from "./sse";

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

interface CompletionOptions {
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  json?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Use this model instead of GEMINI_MODEL (e.g. a Pro model for structuring). */
  geminiModel?: string;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly userMessage: string = "AIとの接続でエラーが発生しました。少し時間をおいてもう一度お試しください。",
  ) {
    super(message);
    this.name = "LlmError";
  }
}

interface LlmConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  /** OpenAI-compatible reasoning_effort ("none" works only on 2.5 models). */
  reasoningEffort?: string;
}

const env = (name: string): string | undefined => process.env[name]?.trim() || undefined;

/**
 * Gemini settings, or null in Demo Mode: no GEMINI_API_KEY, LLM_PROVIDER=demo (forces
 * Demo Mode even with a key), or the public demo's daily API budget is used up.
 */
export function getLlmConfig(): LlmConfig | null {
  if (env("LLM_PROVIDER")?.toLowerCase() === "demo" || isApiBudgetExhausted()) return null;
  const apiKey = env("GEMINI_API_KEY");
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: (env("GEMINI_BASE_URL") ?? "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/+$/, ""),
    model: env("GEMINI_MODEL") ?? "gemini-3.5-flash-lite",
    reasoningEffort: env("GEMINI_REASONING_EFFORT") ?? "minimal",
  };
}

export function isLiveMode(): boolean {
  return getLlmConfig() !== null;
}

export function getModelName(): string {
  return getLlmConfig()?.model ?? "demo";
}

export function getProviderLabel(): string | null {
  return getLlmConfig() ? "Gemini" : null;
}

function requireConfig(): LlmConfig {
  const config = getLlmConfig();
  if (!config) throw new LlmError("No LLM API key is set", undefined, "APIキーが設定されていません。");
  return config;
}

function buildBody(config: LlmConfig, opts: CompletionOptions, stream: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: opts.geminiModel ?? config.model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.8,
    max_tokens: opts.maxTokens ?? 600,
    stream,
  };
  // Prioritise latency for conversation: minimise thinking.
  if (config.reasoningEffort) body.reasoning_effort = config.reasoningEffort;
  if (stream) body.stream_options = { include_usage: true };
  if (opts.json) body.response_format = { type: "json_object" };
  return body;
}

function mapHttpError(status: number, detail: string): LlmError {
  const short = detail.slice(0, 300);
  if (status === 401 || status === 403) return new LlmError(`Unauthorized: ${short}`, status, "APIキーが正しくないようです。設定を確認してください。");
  if (status === 402) return new LlmError(`Payment required: ${short}`, status, "APIの残高が不足しています。");
  if (status === 429) return new LlmError(`Rate limited: ${short}`, status, "混み合っています。少し待ってからもう一度お試しください。");
  if (status >= 500) return new LlmError(`Server error ${status}: ${short}`, status, "AIサーバーが一時的に応答していません。");
  return new LlmError(`HTTP ${status}: ${short}`, status);
}

function combineSignals(timeoutMs: number, external?: AbortSignal): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new LlmError("timeout", undefined, "AIの応答に時間がかかりすぎています。もう一度お試しください。")), timeoutMs);
  const onAbort = (): void => controller.abort(external?.reason);
  external?.addEventListener("abort", onAbort);
  return {
    signal: controller.signal,
    clear: () => {
      clearTimeout(timer);
      external?.removeEventListener("abort", onAbort);
    },
  };
}

function toUsage(raw: unknown): LlmUsage | null {
  if (!raw || typeof raw !== "object") return null;
  const u = raw as Record<string, unknown>;
  const num = (v: unknown): number => (typeof v === "number" ? v : 0);
  return {
    promptTokens: num(u.prompt_tokens),
    completionTokens: num(u.completion_tokens),
    totalTokens: num(u.total_tokens),
  };
}

function wrapFetchError(e: unknown, signal: AbortSignal): LlmError {
  if (e instanceof LlmError) return e;
  if (signal.aborted && signal.reason instanceof LlmError) return signal.reason;
  return new LlmError(e instanceof Error ? e.message : String(e), undefined, "AIに接続できませんでした。ネットワークを確認してください。");
}

async function post(config: LlmConfig, body: Record<string, unknown>, signal: AbortSignal, stream: boolean): Promise<Response> {
  recordApiCall();
  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
      ...(stream ? { Accept: "text/event-stream" } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw mapHttpError(res.status, await res.text().catch(() => ""));
  return res;
}

/** Non-streaming completion. Used for memory extraction and short generations. */
export async function complete(opts: CompletionOptions): Promise<{ content: string; usage: LlmUsage | null }> {
  const config = requireConfig();
  const { signal, clear } = combineSignals(opts.timeoutMs ?? 30_000, opts.signal);
  try {
    let res: Response;
    try {
      res = await post(config, buildBody(config, opts, false), signal, false);
    } catch (e) {
      // Some OpenAI-compatible layers reject json_object; retry once relying on the prompt alone.
      if (!(opts.json && e instanceof LlmError && e.status === 400)) throw e;
      res = await post(config, buildBody(config, { ...opts, json: false }, false), signal, false);
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: unknown };
    const content = data.choices?.[0]?.message?.content ?? "";
    return { content, usage: toUsage(data.usage) };
  } catch (e) {
    throw wrapFetchError(e, signal);
  } finally {
    clear();
  }
}

interface StreamChunk {
  text?: string;
  usage?: LlmUsage;
}

/** Streaming completion yielding text deltas, and usage when the provider reports it. */
export async function* streamComplete(opts: CompletionOptions): AsyncGenerator<StreamChunk> {
  const config = requireConfig();
  const { signal, clear } = combineSignals(opts.timeoutMs ?? 60_000, opts.signal);
  try {
    const res = await post(config, buildBody(config, opts, true), signal, true);
    if (!res.body) throw new LlmError("Empty response body");
    for await (const payload of parseSseStream(res.body)) {
      const p = payload as { choices?: { delta?: { content?: string | null } }[]; usage?: unknown };
      const text = p.choices?.[0]?.delta?.content;
      if (text) yield { text };
      const usage = toUsage(p.usage);
      if (usage) yield { usage };
    }
  } catch (e) {
    throw wrapFetchError(e, signal);
  } finally {
    clear();
  }
}

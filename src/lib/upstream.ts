/**
 * Server-side upstream client for the model providers.
 *
 * Two wire formats cover every provider in the app: Google's
 * `generativelanguage` REST API, and the OpenAI-compatible `/chat/completions`
 * shape that OpenRouter, OpenCode and most custom endpoints speak.
 */

export type UpstreamKind = "google" | "openai";

export interface UpstreamProvider {
  id: string;
  name?: string;
  baseUrl: string;
  /** Key entered in Settings › Providers. Falls back to a server env var. */
  apiKey?: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface UpstreamModel {
  id: string;
  name: string;
  contextWindow: number;
}

/** Env vars checked when a provider has no key stored in the browser. */
const ENV_KEYS: Record<string, string[]> = {
  openrouter: ["OPENROUTER_API_KEY"],
  google: ["GOOGLE_API_KEY", "GEMINI_API_KEY"],
  opencode: ["OPENCODE_API_KEY"],
};

export function resolveApiKey(provider: UpstreamProvider): string {
  const fromClient = provider.apiKey?.trim();
  if (fromClient) return fromClient;

  const slug = provider.id.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  const candidates = [...(ENV_KEYS[provider.id] ?? []), `${slug}_API_KEY`];
  for (const name of candidates) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return "";
}

/** True when the provider can be called without the user pasting a key. */
export function hasServerKey(providerId: string): boolean {
  const slug = providerId.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  const candidates = [...(ENV_KEYS[providerId] ?? []), `${slug}_API_KEY`];
  return candidates.some((name) => !!process.env[name]?.trim());
}

export function upstreamKind(baseUrl: string): UpstreamKind {
  return /generativelanguage\.googleapis\.com/i.test(baseUrl) ? "google" : "openai";
}

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

/** OpenRouter attributes traffic with these; harmless elsewhere. */
function openAiHeaders(apiKey: string, baseUrl: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (/openrouter\.ai/i.test(baseUrl)) {
    headers["HTTP-Referer"] = process.env.APP_URL || "http://localhost:3000";
    headers["X-Title"] = "AgentChat";
  }
  return headers;
}

export class UpstreamError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "UpstreamError";
  }
}

/** Pull the provider's own error text out of whatever shape it returned. */
async function describeFailure(res: Response, providerName: string): Promise<UpstreamError> {
  const raw = await res.text().catch(() => "");
  let detail = raw.slice(0, 400);
  try {
    const parsed = JSON.parse(raw);
    detail = parsed?.error?.message ?? parsed?.message ?? parsed?.error ?? detail;
  } catch {
    /* not JSON — the truncated body is the best description available */
  }
  const suffix = detail ? ` — ${detail}` : "";
  return new UpstreamError(`${providerName} returned ${res.status}${suffix}`, res.status);
}

/* ── Credential check ── */

/**
 * Confirms the key actually authenticates.
 *
 * This can't be inferred from a successful model listing: OpenRouter serves
 * `/models` unauthenticated, so a bad key would still "pass". Where a provider
 * exposes an auth-only endpoint we call that instead.
 */
export async function verifyCredentials(
  provider: UpstreamProvider,
  signal?: AbortSignal
): Promise<void> {
  const apiKey = resolveApiKey(provider);
  const label = provider.name || provider.id;
  if (!apiKey) throw new UpstreamError(`No API key configured for ${label}`, 401);

  const base = trimBase(provider.baseUrl);

  if (/openrouter\.ai/i.test(provider.baseUrl)) {
    const res = await fetch(`${base}/key`, {
      headers: openAiHeaders(apiKey, provider.baseUrl),
      signal,
    });
    if (!res.ok) throw await describeFailure(res, label);
    return;
  }

  // Google and standard OpenAI-compatible endpoints both gate `/models`, so a
  // successful listing is a real credential check there.
  await listUpstreamModels(provider, signal);
}

/* ── Model discovery ── */

export async function listUpstreamModels(
  provider: UpstreamProvider,
  signal?: AbortSignal
): Promise<UpstreamModel[]> {
  const apiKey = resolveApiKey(provider);
  const label = provider.name || provider.id;
  if (!apiKey) throw new UpstreamError(`No API key configured for ${label}`, 401);

  const base = trimBase(provider.baseUrl);

  if (upstreamKind(provider.baseUrl) === "google") {
    const res = await fetch(`${base}/models?key=${encodeURIComponent(apiKey)}`, { signal });
    if (!res.ok) throw await describeFailure(res, label);
    const json = await res.json();
    return (json.models ?? [])
      .filter((m: { supportedGenerationMethods?: string[] }) =>
        (m.supportedGenerationMethods ?? []).includes("generateContent")
      )
      .map((m: { name: string; displayName?: string; inputTokenLimit?: number }) => ({
        id: m.name.replace(/^models\//, ""),
        name: m.displayName || m.name.replace(/^models\//, ""),
        contextWindow: m.inputTokenLimit ?? 0,
      }));
  }

  const res = await fetch(`${base}/models`, {
    headers: openAiHeaders(apiKey, provider.baseUrl),
    signal,
  });
  if (!res.ok) throw await describeFailure(res, label);
  const json = await res.json();
  const rows: unknown[] = json.data ?? json.models ?? [];
  return rows
    .map((row) => {
      const m = row as { id?: string; name?: string; context_length?: number; top_provider?: { context_length?: number } };
      if (!m.id) return null;
      return {
        id: m.id,
        name: m.name || m.id,
        contextWindow: m.context_length ?? m.top_provider?.context_length ?? 0,
      };
    })
    .filter((m): m is UpstreamModel => m !== null);
}

/* ── Streaming chat ── */

export interface ChatRequest {
  provider: UpstreamProvider;
  model: string;
  system: string;
  messages: ChatTurn[];
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}

/**
 * Opens the upstream connection and returns a stream of plain-text deltas.
 * The upstream response status is checked before returning, so a failed
 * request throws rather than producing an empty stream.
 */
export async function openChatStream(req: ChatRequest): Promise<ReadableStream<Uint8Array>> {
  const apiKey = resolveApiKey(req.provider);
  const label = req.provider.name || req.provider.id;
  if (!apiKey) throw new UpstreamError(`No API key configured for ${label}`, 401);

  const base = trimBase(req.provider.baseUrl);
  const kind = upstreamKind(req.provider.baseUrl);

  let res: Response;
  if (kind === "google") {
    const url = `${base}/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: req.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: req.messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        generationConfig: {
          maxOutputTokens: req.maxTokens ?? 400,
          temperature: req.temperature ?? 0.9,
        },
      }),
    });
  } else {
    res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: openAiHeaders(apiKey, req.provider.baseUrl),
      signal: req.signal,
      body: JSON.stringify({
        model: req.model,
        stream: true,
        max_tokens: req.maxTokens ?? 400,
        temperature: req.temperature ?? 0.9,
        messages: [{ role: "system", content: req.system }, ...req.messages],
      }),
    });
  }

  if (!res.ok) throw await describeFailure(res, label);
  if (!res.body) throw new UpstreamError(`${label} returned an empty response body`, 502);

  return decodeSse(res.body, kind);
}

/** Turns a provider's SSE body into a stream of raw text deltas. */
function decodeSse(body: ReadableStream<Uint8Array>, kind: UpstreamKind): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";

  function extract(payload: string): string {
    if (payload === "[DONE]") return "";
    let json: unknown;
    try {
      json = JSON.parse(payload);
    } catch {
      return ""; // keep-alive or partial frame
    }
    if (kind === "google") {
      const g = json as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return (g.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
    }
    const o = json as { choices?: { delta?: { content?: string }; text?: string }[] };
    return o.choices?.[0]?.delta?.content ?? o.choices?.[0]?.text ?? "";
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        const tail = buffer.trim();
        if (tail.startsWith("data:")) {
          const text = extract(tail.slice(5).trim());
          if (text) controller.enqueue(encoder.encode(text));
        }
        controller.close();
        return;
      }

      buffer += decoder.decode(value, { stream: true });
      let out = "";
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line.startsWith("data:")) out += extract(line.slice(5).trim());
      }
      if (out) controller.enqueue(encoder.encode(out));
    },
    cancel(reason) {
      reader.cancel(reason).catch(() => {});
    },
  });
}

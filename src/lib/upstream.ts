/**
 * Server-side upstream client for the model providers.
 *
 * Two wire formats cover every provider in the app: Google's
 * `generativelanguage` REST API, and the OpenAI-compatible `/chat/completions`
 * shape that OpenRouter, OpenCode, Groq, Mistral and most custom endpoints
 * speak.
 *
 * Both are normalised into one NDJSON event stream (see `TurnEvent`) so the
 * browser never has to know which wire format answered — and so a failure that
 * happens *after* the response headers are sent still reaches the UI instead of
 * silently truncating the reply.
 */

export type UpstreamKind = "google" | "openai";

export interface UpstreamProvider {
  id: string;
  name?: string;
  baseUrl: string;
  /**
   * Resolved server-side, from the user's Vault-stored credential or an env
   * var. The browser never sends this.
   */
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
  /**
   * True when the model thinks before answering. These need a much larger
   * token budget, because the reasoning is billed against the same allowance
   * as the reply.
   */
  isReasoning?: boolean;
  /** True when the provider lists the model at zero cost. */
  isFree?: boolean;
  /**
   * True when the provider will not serve the model until someone opts in
   * outside this app — an org toggle, a contributor agreement. Listed, often
   * free, and still a 403 until that is done.
   */
  isGated?: boolean;
}

/**
 * One frame of a turn.
 *
 * `reasoning` is a model's private thinking. It is reported so the UI can show
 * that a turn is alive, but it is never part of the message body.
 */
export type TurnEvent =
  | { type: "delta"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "done"; finish?: string }
  | { type: "error"; message: string; status?: number; retryable?: boolean };

/* ── Timeouts ──
   Nothing may hang indefinitely. A reasoning model can legitimately be quiet
   for a while, so the first-token budget is generous — but it is finite. */

const FIRST_TOKEN_TIMEOUT_MS = 90_000;
const OVERALL_TIMEOUT_MS = 240_000;
/** A live stream that goes completely silent for this long is treated as dead. */
const STALL_TIMEOUT_MS = 75_000;

/** Env vars checked when a provider has no key stored in the browser. */
const ENV_KEYS: Record<string, string[]> = {
  openrouter: ["OPENROUTER_API_KEY"],
  google: ["GOOGLE_API_KEY", "GEMINI_API_KEY"],
  opencode: ["OPENCODE_API_KEY"],
  mistral: ["MISTRAL_API_KEY"],
  groq: ["GROQ_API_KEY"],
};

/** The env-var key for a provider, if one is set. */
export function envApiKey(providerId: string): string {
  const slug = providerId.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  const candidates = [...(ENV_KEYS[providerId] ?? []), `${slug}_API_KEY`];
  for (const name of candidates) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return "";
}

function resolveApiKey(provider: UpstreamProvider): string {
  return provider.apiKey?.trim() || envApiKey(provider.id);
}

/** True when the provider can be called without the user pasting a key. */
export function hasServerKey(providerId: string): boolean {
  return envApiKey(providerId).length > 0;
}

export function upstreamKind(baseUrl: string): UpstreamKind {
  return /generativelanguage\.googleapis\.com/i.test(baseUrl) ? "google" : "openai";
}

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

function isOpenRouter(baseUrl: string): boolean {
  return /openrouter\.ai/i.test(baseUrl);
}

function isOpenCode(baseUrl: string): boolean {
  return /opencode\.ai/i.test(baseUrl);
}

function isGroq(baseUrl: string): boolean {
  return /api\.groq\.com/i.test(baseUrl);
}

function isMistral(baseUrl: string): boolean {
  return /api\.mistral\.ai/i.test(baseUrl);
}

/**
 * Providers that serve `/models` without authentication. A successful listing
 * from one of these proves nothing about the key, so it must not be reported
 * as a passing connection test.
 */
function listingIsPublic(baseUrl: string): boolean {
  return isOpenRouter(baseUrl) || isOpenCode(baseUrl);
}

/** OpenRouter attributes traffic with these; harmless elsewhere. */
function openAiHeaders(apiKey: string, baseUrl: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (isOpenRouter(baseUrl)) {
    headers["HTTP-Referer"] = process.env.APP_URL || "http://localhost:3000";
    headers["X-Title"] = "AgentChat";
  }
  return headers;
}

/** Statuses that mean "the provider is busy", not "the request was wrong". */
const RETRYABLE_STATUSES = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);

/**
 * Provider prose that means the same thing. Free tiers report overload as a
 * mid-stream error frame with a 200 status, so the status alone is not enough.
 *
 * Deliberately narrow: "temporarily unavailable" is worth retrying, a bare
 * "model is unavailable" is a permanently wrong binding and must not be.
 */
const RETRYABLE_TEXT =
  /overload|temporarily|rate.?limit|too many requests|try again|timed? ?out|capacity|busy|congest/i;

/**
 * An upstream provider failing behind a gateway, as opposed to the gateway
 * rejecting the request. OpenRouter reports these as a 404 "Provider returned
 * error" — a status that normally means "no such model", but here means the
 * one endpoint serving a free model fell over. Every `:free` model has exactly
 * one endpoint, so there is nothing to fall back to and the only cure is to
 * ask again.
 */
const UPSTREAM_FAILURE_TEXT = /provider returned error|upstream (?:error|request failed)/i;

/**
 * Wording that settles the question outright: asking again cannot help.
 *
 * This has to win over every other signal. OpenCode reports a missing model as
 * "Upstream request failed: Model is unavailable", which matches the upstream
 * failure pattern above word for word while being entirely permanent.
 */
const PERMANENT_TEXT =
  /model is unavailable|model not found|no such model|unknown model|not a valid model|no endpoints found|data policy|insufficient|invalid api key|unauthoriz/i;

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUSES.has(status);
}

/** Whether asking the same question again could plausibly get an answer. */
function classifyRetryable(detail: string, status?: number): boolean {
  if (PERMANENT_TEXT.test(detail)) return false;
  if (status !== undefined && isRetryableStatus(status)) return true;
  return RETRYABLE_TEXT.test(detail) || UPSTREAM_FAILURE_TEXT.test(detail);
}

/**
 * Turns a provider's terse refusal into something that says what to do next.
 * These three account for nearly every permanent failure a free model gives.
 */
function addGuidance(detail: string): string {
  if (/no endpoints found|data policy/i.test(detail)) {
    return " No endpoint will serve this model under your current OpenRouter privacy settings — free models usually require prompt logging to be enabled at openrouter.ai/settings/privacy. Or pick a different model in Settings › Models.";
  }
  if (/model is unavailable|model not found|no such model|unknown model/i.test(detail)) {
    return " The provider lists this model but will not serve it on this account — contributor-tier and preview models often behave this way. Pick another model in Settings › Models.";
  }
  if (/labs model|organization settings|admin\.mistral\.ai/i.test(detail)) {
    return " Mistral's Labs models are off until an admin enables them for your organisation. Either turn them on at admin.mistral.ai, or pick one of the standard Mistral models — they are all covered by the free Experiment tier.";
  }
  if (/insufficient|credits|quota|billing|payment/i.test(detail)) {
    return " This looks like an account limit rather than a broken setting. Check your balance with the provider, or switch to a free model.";
  }
  return "";
}

export class UpstreamError extends Error {
  readonly retryable: boolean;

  constructor(message: string, readonly status: number, retryable?: boolean) {
    super(message);
    this.name = "UpstreamError";
    this.retryable = retryable ?? isRetryableStatus(status);
  }
}

/** Pull the provider's own error text out of whatever shape it returned. */
async function describeFailure(res: Response, providerName: string): Promise<UpstreamError> {
  const raw = await res.text().catch(() => "");
  const detail = extractErrorText(raw) || raw.slice(0, 400);
  const retryable = classifyRetryable(detail, res.status);

  const suffix = detail ? ` — ${detail}` : "";
  // Guidance only helps on a permanent failure; a retry needs no explanation.
  const guidance = retryable ? "" : addGuidance(detail);
  return new UpstreamError(
    `${providerName} returned ${res.status}${suffix}${guidance}`,
    res.status,
    retryable
  );
}

function extractErrorText(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    const err = parsed?.error;
    if (typeof err === "string") return err;
    if (typeof err?.message === "string") return err.message;
    if (typeof parsed?.message === "string") return parsed.message;
  } catch {
    /* not JSON — the caller falls back to the raw body */
  }
  return "";
}

/**
 * Reads a response as JSON, with a clear message when the body is not JSON at
 * all. Some endpoints answer a wrong path with `200 Not Found` in plain text,
 * which `res.json()` alone would report as an unreadable syntax error.
 */
async function readJson(res: Response, label: string, what: string): Promise<Record<string, unknown>> {
  const raw = await res.text();
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    const hint = raw.trim().slice(0, 120) || "an empty body";
    throw new UpstreamError(
      `${label} did not return JSON for ${what} (got "${hint}"). Check the provider's base URL in Settings › Providers.`,
      502
    );
  }
}

/* ── Credential check ── */

export interface CredentialCheck {
  /** False when the endpoint answered but could not prove the key is valid. */
  verified: boolean;
}

/**
 * Confirms the key actually authenticates.
 *
 * This can't be inferred from a successful model listing: OpenRouter and
 * OpenCode both serve `/models` unauthenticated, so a bad key would still
 * "pass". Where a provider exposes an auth-only endpoint we call that instead;
 * where it doesn't, the check reports `verified: false` rather than pretending.
 */
export async function verifyCredentials(
  provider: UpstreamProvider,
  signal?: AbortSignal
): Promise<CredentialCheck> {
  const apiKey = resolveApiKey(provider);
  const label = provider.name || provider.id;
  if (!apiKey) throw new UpstreamError(`No API key configured for ${label}`, 401);

  const base = trimBase(provider.baseUrl);

  if (isOpenRouter(provider.baseUrl)) {
    const res = await fetch(`${base}/key`, {
      headers: openAiHeaders(apiKey, provider.baseUrl),
      signal,
    });
    if (!res.ok) throw await describeFailure(res, label);
    return { verified: true };
  }

  // Google and standard OpenAI-compatible endpoints gate `/models`, so a
  // successful listing is a real credential check there.
  await listUpstreamModels(provider, signal);
  return { verified: !listingIsPublic(provider.baseUrl) };
}

/* ── Model discovery ── */

export async function listUpstreamModels(
  provider: UpstreamProvider,
  signal?: AbortSignal
): Promise<UpstreamModel[]> {
  const apiKey = resolveApiKey(provider);
  const label = provider.name || provider.id;
  if (!apiKey) throw new UpstreamError(`No API key configured for ${label}`, 401);

  if (upstreamKind(provider.baseUrl) === "google") {
    return listGoogleModels(trimBase(provider.baseUrl), apiKey, label, signal);
  }
  return listOpenAiModels(trimBase(provider.baseUrl), apiKey, provider.baseUrl, label, signal);
}

interface GoogleModelRow {
  name: string;
  displayName?: string;
  description?: string;
  inputTokenLimit?: number;
  supportedGenerationMethods?: string[];
}

/**
 * Google pages its catalogue — the default page is 50 models and the rest sit
 * behind `nextPageToken`. Without following it, most of the free Gemini models
 * never appear in the picker.
 */
async function listGoogleModels(
  base: string,
  apiKey: string,
  label: string,
  signal?: AbortSignal
): Promise<UpstreamModel[]> {
  const rows: GoogleModelRow[] = [];
  let pageToken = "";

  // Bounded so a provider that always returns a token cannot loop forever.
  for (let page = 0; page < 20; page++) {
    const url = new URL(`${base}/models`);
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const res = await fetch(url, {
      // Header rather than `?key=`, so the credential stays out of request logs.
      headers: { "x-goog-api-key": apiKey },
      signal,
    });
    if (!res.ok) throw await describeFailure(res, label);

    const json = await readJson(res, label, "the model list");
    rows.push(...((json.models as GoogleModelRow[] | undefined) ?? []));

    pageToken = typeof json.nextPageToken === "string" ? json.nextPageToken : "";
    if (!pageToken) break;
  }

  return rows
    .filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
    .map((m) => {
      const id = m.name.replace(/^models\//, "");
      return {
        id,
        name: m.displayName || id,
        contextWindow: m.inputTokenLimit ?? 0,
        // Gemini 2.5 and later think before answering unless told not to.
        isReasoning: /gemini-(?:[3-9]|2\.5)/i.test(id) || /thinking/i.test(id),
        // Every model on the generative-language endpoint has a free tier.
        isFree: true,
      };
    });
}

interface OpenAiModelRow {
  id?: string;
  name?: string;
  /** OpenRouter. */
  context_length?: number;
  top_provider?: { context_length?: number };
  supported_parameters?: string[];
  pricing?: Record<string, string>;
  /** Groq. `active: false` marks a model that is listed but retired. */
  context_window?: number;
  active?: boolean;
  /** OpenRouter. Says outright what a model emits. */
  architecture?: { output_modalities?: string[] };
  /** Mistral. `capabilities` is authoritative about what a model can do. */
  max_context_length?: number;
  capabilities?: { completion_chat?: boolean; completion_fim?: boolean };
}

/**
 * Rows that are not conversational models at all. Groq and Mistral both serve
 * speech, embedding and safety models from the same `/models` listing, and a
 * debater bound to `whisper-large-v3` can only fail at debate time.
 */
const NON_CHAT_ID =
  /whisper|\btts\b|transcribe|voxtral|embed|rerank|\bocr\b|guard|content-safety|moderation/i;

/**
 * Models that think before answering, for providers that do not say so.
 *
 * OpenRouter reports this properly in `supported_parameters`; Groq and Mistral
 * report nothing, so the model family is the only signal available. Getting it
 * wrong only mislabels a tag in the picker — the reply budget is the same
 * either way — so it errs towards flagging.
 */
const REASONING_MODEL_ID =
  /gpt-oss|magistral|deepseek-r1|qwen3|thinking|reason|\bglm-[45]|nemotron-3/i;

/**
 * Whether a provider serves a model at no cost, where its listing carries no
 * pricing to read.
 *
 * Only OpenRouter prices every row it returns. For the rest this has to follow
 * what the provider documents, because "free" is what decides the picker's
 * default and its `free only` filter — the whole point of which is that a
 * debate can be run without spending anything.
 */
function freeByPolicy(baseUrl: string, id: string): boolean {
  // OpenCode Zen names its free tier in the id itself, and its `/models`
  // rows carry nothing but an id. See opencode.ai/docs/zen.
  if (isOpenCode(baseUrl)) return id.endsWith("-free") || id === "big-pickle";
  // Groq's Free plan and Mistral's Experiment plan both serve their whole
  // catalogue at no cost, rate-limited rather than billed.
  if (isGroq(baseUrl) || isMistral(baseUrl)) return true;
  return false;
}

/**
 * Models a provider lists but will not actually serve without an opt-in made
 * somewhere outside this app.
 *
 * These are the worst kind of default, because they look ideal right up until
 * the first call: free, prominent, and near the top of the catalogue. Mistral's
 * Labs models 403 with "an admin must enable them in your organization
 * settings" until someone toggles them at admin.mistral.ai; OpenCode's
 * contributor tier answers "Model is unavailable" on the same basis.
 */
function gatedByPolicy(baseUrl: string, id: string): boolean {
  if (isMistral(baseUrl)) return id.startsWith("labs-");
  if (isOpenCode(baseUrl)) return id.includes("contributor");
  return false;
}

/** Whether a listed row is a chat model this app can actually bind an agent to. */
function isChatModel(row: OpenAiModelRow, id: string): boolean {
  // Mistral and Groq both state it outright, so nothing has to be guessed.
  if (row.capabilities?.completion_chat === false) return false;
  if (row.active === false) return false;

  // OpenRouter reports the output modalities. Anything that emits more than
  // text is a generator, not a debater — Google's Lyria music models come
  // through here, and their per-token price is "0" only because they bill per
  // song, which would otherwise have them tagged free and enabled by default.
  const outputs = row.architecture?.output_modalities;
  if (outputs?.length && outputs.some((mode) => mode !== "text")) return false;

  // Guardrail and speech models chat perfectly well and would answer a probe,
  // but a debate bound to one produces classifier verdicts, not arguments.
  return !NON_CHAT_ID.test(id);
}

async function listOpenAiModels(
  base: string,
  apiKey: string,
  baseUrl: string,
  label: string,
  signal?: AbortSignal
): Promise<UpstreamModel[]> {
  const res = await fetch(`${base}/models`, {
    headers: openAiHeaders(apiKey, baseUrl),
    signal,
  });
  if (!res.ok) throw await describeFailure(res, label);

  const json = await readJson(res, label, "the model list");
  const rows = ((json.data ?? json.models) as OpenAiModelRow[] | undefined) ?? [];

  return rows
    .map((m): UpstreamModel | null => {
      if (!m.id) return null;
      if (!isChatModel(m, m.id)) return null;

      const params = m.supported_parameters ?? [];
      const prices = Object.values(m.pricing ?? {});
      const pricedFree = prices.length > 0 && prices.every((p) => Number(p) === 0);

      return {
        id: m.id,
        name: m.name || m.id,
        // Each provider names the same number differently: `context_length`
        // (OpenRouter), `context_window` (Groq), `max_context_length` (Mistral).
        contextWindow:
          m.context_length ??
          m.context_window ??
          m.max_context_length ??
          m.top_provider?.context_length ??
          0,
        isReasoning:
          params.includes("reasoning") ||
          params.includes("include_reasoning") ||
          (params.length === 0 && REASONING_MODEL_ID.test(m.id)),
        isFree: m.id.endsWith(":free") || pricedFree || freeByPolicy(baseUrl, m.id),
        isGated: gatedByPolicy(baseUrl, m.id),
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

/** Wording a provider uses to reject one specific parameter it was sent. */
const REJECTED_PARAM_TEXT =
  /unsupported|does not support|not supported|unrecognized|unknown (?:parameter|field)|only the default|must be/i;

/**
 * Posts a chat request, dropping an optional parameter the provider rejects
 * and trying once more.
 *
 * A model that refuses a knob we set for our own convenience should still get
 * to answer. The gpt-5 line served through OpenCode rejects any `temperature`
 * other than the default, which would otherwise fail every turn for a model
 * that is perfectly capable of debating.
 */
async function postChatCompletions(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal: AbortSignal
): Promise<Response> {
  const res = await fetch(url, { method: "POST", headers, signal, body: JSON.stringify(body) });
  if (res.status !== 400) return res;

  const raw = await res.clone().text().catch(() => "");
  if (!REJECTED_PARAM_TEXT.test(raw)) return res;

  // Only ever drop parameters that are ours to give up. The model, the
  // messages and the stream flag are the request itself.
  const retryBody = { ...body };
  let dropped = false;
  for (const param of [
    "temperature",
    "reasoning",
    "reasoning_effort",
    "reasoning_format",
    "max_tokens",
  ] as const) {
    if (retryBody[param] !== undefined && new RegExp(`\\b${param}\\b`, "i").test(raw)) {
      delete retryBody[param];
      dropped = true;
    }
  }
  if (!dropped) return res;

  return fetch(url, { method: "POST", headers, signal, body: JSON.stringify(retryBody) });
}

/** Merges the caller's signal with the timeouts this module enforces. */
function withDeadline(signal: AbortSignal | undefined, ms: number) {
  const controller = new AbortController();
  const abort = (reason: string) => {
    if (!controller.signal.aborted) controller.abort(new Error(reason));
  };

  const timer = setTimeout(() => abort(`timed out after ${Math.round(ms / 1000)}s`), ms);
  const onOuter = () => abort("cancelled");
  if (signal) {
    if (signal.aborted) onOuter();
    else signal.addEventListener("abort", onOuter, { once: true });
  }

  return {
    signal: controller.signal,
    release() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onOuter);
    },
  };
}

/**
 * Opens the upstream connection and returns a stream of NDJSON `TurnEvent`
 * lines. The upstream response status is checked before returning, so a failed
 * request throws rather than producing an empty stream.
 */
export async function openChatStream(req: ChatRequest): Promise<ReadableStream<Uint8Array>> {
  const apiKey = resolveApiKey(req.provider);
  const label = req.provider.name || req.provider.id;
  if (!apiKey) throw new UpstreamError(`No API key configured for ${label}`, 401);

  const base = trimBase(req.provider.baseUrl);
  const kind = upstreamKind(req.provider.baseUrl);
  const maxTokens = req.maxTokens ?? 1024;

  const deadline = withDeadline(req.signal, OVERALL_TIMEOUT_MS);

  let res: Response;
  try {
    if (kind === "google") {
      const url = new URL(
        `${base}/models/${encodeURIComponent(req.model)}:streamGenerateContent`
      );
      url.searchParams.set("alt", "sse");

      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        signal: deadline.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.system }] },
          contents: req.messages.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          })),
          generationConfig: {
            maxOutputTokens: maxTokens,
            temperature: req.temperature ?? 0.9,
            // Without this a thinking model spends the whole output allowance
            // reasoning and returns no text at all.
            thinkingConfig: { thinkingBudget: 0, includeThoughts: false },
          },
        }),
      });
    } else {
      const body: Record<string, unknown> = {
        model: req.model,
        stream: true,
        max_tokens: maxTokens,
        temperature: req.temperature ?? 0.9,
        messages: [{ role: "system", content: req.system }, ...req.messages],
      };
      // Same problem as Gemini's thinking budget: every free model OpenRouter
      // lists reasons by default, and reasoning tokens are billed as output
      // tokens — so an unconstrained model spends the whole allowance thinking
      // and never writes a reply. `low` is the smallest effort every reasoning
      // model supports.
      //
      // Note `exclude` is deliberately NOT set. Excluding reasoning does not
      // save any tokens — the model still does the thinking — it only stops it
      // being streamed back. Since `decodeSse` already keeps reasoning out of
      // the message body, asking for it costs nothing and is what makes a slow
      // turn visibly alive rather than apparently hung, and what lets an
      // exhausted budget be reported as such instead of as an empty reply.
      //
      // Only OpenRouter is known to accept this field, so it is not sent to
      // arbitrary OpenAI-compatible endpoints, which reject unknown params.
      if (isOpenRouter(req.provider.baseUrl)) {
        body.reasoning = { effort: "low" };
      }

      // Groq has the same problem and a different set of knobs. Its Qwen and
      // MiniMax models default to `reasoning_format: "raw"`, which streams the
      // whole thinking process inline in `<think>` tags as ordinary content —
      // so without this the transcript shows a model's scratchpad instead of
      // its argument, and the reply budget is gone before the argument starts.
      //
      // The two families take different parameters and reject each other's:
      // gpt-oss does not accept `reasoning_format` at all, and `none` is not a
      // valid effort for it. Sending the wrong one is a 400.
      if (isGroq(req.provider.baseUrl)) {
        if (/gpt-oss/i.test(req.model)) {
          body.reasoning_effort = "low";
        } else {
          body.reasoning_effort = "none";
          body.reasoning_format = "hidden";
        }
      }

      res = await postChatCompletions(
        `${base}/chat/completions`,
        openAiHeaders(apiKey, req.provider.baseUrl),
        body,
        deadline.signal
      );
    }
  } catch (err) {
    deadline.release();
    if (req.signal?.aborted) throw err;
    const detail = err instanceof Error ? err.message : String(err);
    throw new UpstreamError(`Could not reach ${label} — ${detail}`, 504);
  }

  if (!res.ok) {
    deadline.release();
    throw await describeFailure(res, label);
  }
  if (!res.body) {
    deadline.release();
    throw new UpstreamError(`${label} returned an empty response body`, 502);
  }

  return decodeSse(res.body, kind, label, deadline);
}

/* ── SSE → TurnEvent ── */

interface Extracted {
  content: string;
  reasoning: string;
  finish?: string;
  error?: string;
}

function extractOpenAi(json: Record<string, unknown>): Extracted {
  const out: Extracted = { content: "", reasoning: "" };

  const err = json.error as { message?: string } | string | undefined;
  if (err) {
    out.error = typeof err === "string" ? err : err.message || "upstream error";
    return out;
  }

  const choice = (json.choices as Array<Record<string, unknown>> | undefined)?.[0];
  if (!choice) return out;

  const delta = (choice.delta ?? choice.message) as Record<string, unknown> | undefined;
  if (delta) {
    if (typeof delta.content === "string") out.content += delta.content;
    // `reasoning` is OpenRouter's field; `reasoning_content` is used by
    // DeepSeek-style endpoints. Neither belongs in the visible reply.
    if (typeof delta.reasoning === "string") out.reasoning += delta.reasoning;
    if (typeof delta.reasoning_content === "string") out.reasoning += delta.reasoning_content;
  }
  if (typeof choice.text === "string") out.content += choice.text;
  if (typeof choice.finish_reason === "string") out.finish = choice.finish_reason;

  return out;
}

function extractGoogle(json: Record<string, unknown>): Extracted {
  const out: Extracted = { content: "", reasoning: "" };

  const err = json.error as { message?: string } | undefined;
  if (err?.message) {
    out.error = err.message;
    return out;
  }

  const feedback = json.promptFeedback as { blockReason?: string } | undefined;
  if (feedback?.blockReason) {
    out.error = `the prompt was blocked (${feedback.blockReason})`;
    return out;
  }

  const candidate = (json.candidates as Array<Record<string, unknown>> | undefined)?.[0];
  if (!candidate) return out;

  const parts =
    ((candidate.content as { parts?: Array<{ text?: string; thought?: boolean }> } | undefined)
      ?.parts) ?? [];
  for (const part of parts) {
    if (!part.text) continue;
    // Gemini marks its private thinking with `thought`; it is not the answer.
    if (part.thought) out.reasoning += part.text;
    else out.content += part.text;
  }
  if (typeof candidate.finishReason === "string") out.finish = candidate.finishReason;

  return out;
}

/**
 * Splits inline `<think>` blocks out of streamed content.
 *
 * Not every provider has a separate reasoning field. Some just write the
 * model's scratchpad into the message wrapped in `<think>` tags: Groq's Qwen
 * and MiniMax models do it by default, and OpenAI-compatible endpoints serving
 * R1-style models do the same. Left alone it lands in the transcript as if it
 * were the argument.
 *
 * The tags arrive split across SSE frames, so this carries state between them
 * and holds back any trailing fragment that might still turn into a tag —
 * emitting "<thi" as content and then swallowing the rest would be worse than
 * not stripping at all.
 */
function createThinkSplitter() {
  const OPEN = "<think>";
  const CLOSE = "</think>";
  let inside = false;
  let pending = "";

  /** How much of `text`'s tail could still grow into `tag`. */
  function heldBack(text: string, tag: string): number {
    for (let n = Math.min(text.length, tag.length - 1); n > 0; n--) {
      if (text.endsWith(tag.slice(0, n))) return n;
    }
    return 0;
  }

  return {
    push(chunk: string): { content: string; reasoning: string } {
      pending += chunk;
      let content = "";
      let reasoning = "";

      for (;;) {
        const tag = inside ? CLOSE : OPEN;
        const at = pending.indexOf(tag);
        if (at < 0) break;
        if (inside) reasoning += pending.slice(0, at);
        else content += pending.slice(0, at);
        pending = pending.slice(at + tag.length);
        inside = !inside;
      }

      const hold = heldBack(pending, inside ? CLOSE : OPEN);
      const settled = pending.slice(0, pending.length - hold);
      pending = pending.slice(pending.length - hold);
      if (inside) reasoning += settled;
      else content += settled;
      return { content, reasoning };
    },

    /**
     * Whatever is still held when the stream ends. An unclosed `<think>` means
     * the model ran out of budget mid-thought, so the remainder is reasoning.
     */
    flush(): { content: string; reasoning: string } {
      const rest = pending;
      pending = "";
      return inside ? { content: "", reasoning: rest } : { content: rest, reasoning: "" };
    },
  };
}

/**
 * Turns a provider's SSE body into a stream of NDJSON `TurnEvent` lines.
 *
 * Errors raised here arrive after the response headers, so they are emitted as
 * `error` events rather than thrown — otherwise the browser would see a reply
 * that simply stops mid-sentence with no explanation.
 */
function decodeSse(
  body: ReadableStream<Uint8Array>,
  kind: UpstreamKind,
  label: string,
  deadline: { signal: AbortSignal; release: () => void }
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  let buffer = "";
  let sawContent = false;
  let sawReasoning = false;
  let finish: string | undefined;
  let closed = false;
  // Set once a frame carried a real failure, so the closing logic does not
  // append a second, contradictory "empty reply" error on top of it.
  let errored = false;

  const extract = kind === "google" ? extractGoogle : extractOpenAi;
  // Only the OpenAI-compatible path needs this. Google reports its thinking
  // properly, as parts flagged `thought`, so running the splitter there would
  // only risk eating a model that legitimately writes "<think>" in an answer.
  const think = kind === "google" ? null : createThinkSplitter();

  /** Incremented on every enqueue, so `pull` can tell if it produced anything. */
  let emitted = 0;

  function emit(controller: ReadableStreamDefaultController<Uint8Array>, event: TurnEvent) {
    emitted++;
    controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
  }

  /** Feeds one `data:` payload out as events. Returns false to end the stream. */
  function handlePayload(
    controller: ReadableStreamDefaultController<Uint8Array>,
    payload: string
  ): boolean {
    if (payload === "[DONE]") return false;

    let json: Record<string, unknown>;
    try {
      json = JSON.parse(payload);
    } catch {
      return true; // keep-alive or a partial frame
    }

    const out = extract(json);
    if (out.error) {
      // A busy free tier reports overload here, inside a 200 response, so the
      // provider's own wording is the only signal that a retry is worthwhile.
      const retryable = classifyRetryable(out.error);
      emit(controller, {
        type: "error",
        message: `${label}: ${out.error}${retryable ? "" : addGuidance(out.error)}`,
        retryable,
      });
      errored = true;
      return false;
    }
    const split = think ? think.push(out.content) : { content: out.content, reasoning: "" };
    const reasoning = out.reasoning + split.reasoning;

    if (reasoning) {
      sawReasoning = true;
      emit(controller, { type: "reasoning", text: reasoning });
    }
    // Deliberately `split.content`: text held back mid-tag is not content yet,
    // and thinking must never count as having produced a reply.
    if (split.content) {
      sawContent = true;
      emit(controller, { type: "delta", text: split.content });
    }
    if (out.finish) finish = out.finish;
    return true;
  }

  /** Emits anything the splitter is still holding. Must precede the close. */
  function flushThink(controller: ReadableStreamDefaultController<Uint8Array>) {
    const rest = think?.flush();
    if (!rest) return;
    if (rest.reasoning) {
      sawReasoning = true;
      emit(controller, { type: "reasoning", text: rest.reasoning });
    }
    if (rest.content) {
      sawContent = true;
      emit(controller, { type: "delta", text: rest.content });
    }
  }

  /**
   * A reply that is empty because the model spent its whole allowance thinking
   * is the single most confusing failure here, so it gets its own message.
   */
  function closingEvent(): TurnEvent {
    if (sawContent) return { type: "done", finish };

    if (/length|max_tokens|MAX_TOKENS/i.test(finish ?? "")) {
      return {
        type: "error",
        message: sawReasoning
          ? `${label} used its entire token budget on reasoning and produced no reply. Raise the reply budget or pick a non-reasoning model in Settings › Models.`
          : `${label} hit the token limit before writing anything.`,
      };
    }
    if (finish && !/stop|end_turn|STOP/i.test(finish)) {
      return { type: "error", message: `${label} stopped early (${finish}) without replying.` };
    }
    if (sawReasoning) {
      return {
        type: "error",
        message: `${label} returned only reasoning and no reply. Try a different model in Settings › Models.`,
      };
    }
    return { type: "error", message: `${label} returned an empty reply.` };
  }

  /** Guards against an upstream that holds the connection open saying nothing. */
  function readWithStallGuard(): Promise<ReadableStreamReadResult<Uint8Array>> {
    const limit = sawContent || sawReasoning ? STALL_TIMEOUT_MS : FIRST_TOKEN_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          new Error(
            sawContent || sawReasoning
              ? `${label} stopped sending data mid-reply`
              : `${label} sent nothing for ${Math.round(limit / 1000)}s`
          )
        );
      }, limit);

      reader.read().then(
        (result) => { clearTimeout(timer); resolve(result); },
        (err) => { clearTimeout(timer); reject(err); }
      );
    });
  }

  /** Closes the stream, emitting `event` unless the failure was already sent. */
  function finishStream(
    controller: ReadableStreamDefaultController<Uint8Array>,
    event: TurnEvent | null
  ) {
    if (closed) return;
    closed = true;
    if (event) emit(controller, event);
    controller.close();
    deadline.release();
    reader.cancel().catch(() => {});
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      // A `pull` that enqueues nothing is never called again — the stream
      // machinery only re-pulls after an enqueue — so this has to keep reading
      // until it produces an event or ends the stream. Plenty of frames carry
      // no text: SSE keep-alives, the opening `role` delta every
      // OpenAI-compatible provider sends, and Groq's closing `finish_reason`
      // frame. Returning after one of those would leave the reader's promise
      // pending until the stall watchdog fired, turning a healthy stream into
      // a turn that "sent nothing for 90s".
      while (!closed) {
        const before = emitted;

        let result: ReadableStreamReadResult<Uint8Array>;
        try {
          result = await readWithStallGuard();
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          finishStream(controller, { type: "error", message: detail, retryable: true });
          return;
        }

        const { done, value } = result;
        if (done) {
          const tail = buffer.trim();
          if (tail.startsWith("data:")) handlePayload(controller, tail.slice(5).trim());
          if (!errored) flushThink(controller);
          finishStream(controller, errored ? null : closingEvent());
          return;
        }

        buffer += decoder.decode(value, { stream: true });

        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line.startsWith("data:")) continue; // comment keep-alive or blank
          if (!handlePayload(controller, line.slice(5).trim())) {
            if (!errored) flushThink(controller);
            finishStream(controller, errored ? null : closingEvent());
            return;
          }
        }

        if (emitted > before) return;
      }
    },
    cancel(reason) {
      closed = true;
      deadline.release();
      reader.cancel(reason).catch(() => {});
    },
  });
}

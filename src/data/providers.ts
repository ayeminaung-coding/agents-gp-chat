/** Provider catalogue shared by the browser and the route handlers. */

export interface ProviderModel {
  id: string;
  name: string;
  contextWindow: number;
  isEnabled: boolean;
  /** Thinks before answering, so it needs a much larger reply budget. */
  isReasoning?: boolean;
  /** Listed by the provider at zero cost. */
  isFree?: boolean;
  /**
   * Listed, but refused until someone opts in with the provider directly.
   *
   * Gating no longer holds a model back: every free model ships enabled, so
   * this is a label on the picker rather than a reason to hide one. A gated
   * model fails at the first call with the provider's own explanation, which
   * `explainFailure` turns into the opt-in instructions.
   */
  isGated?: boolean;
}

export interface Provider {
  id: string;
  name: string;
  baseUrl: string;
  models: ProviderModel[];
  isEnabled: boolean;
  isBuiltIn: boolean;
  color: string;
  icon: string;
  /** Whether a key is stored for this user. The key itself never leaves the server. */
  hasKey: boolean;
  /** Last four characters of the stored key, for recognising which one it is. */
  lastFour: string;
  /** True when the server holds an env-var key, so no user key is needed. */
  hasServerKey: boolean;
}

/**
 * Seed configuration. Model lists are starting points — the real catalogue for
 * an account is fetched from each provider's own API in Settings › Models and
 * persisted per user.
 */
export const DEFAULT_PROVIDERS: Omit<Provider, "hasKey" | "lastFour" | "hasServerKey">[] = [
  {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    isEnabled: true,
    isBuiltIn: true,
    color: "#7c3aed",
    icon: "🔀",
    models: [
      // Free tier — the defaults, so a debate costs nothing to run. Every free
      // model OpenRouter currently lists reasons before answering, which is
      // why the reply budget has to leave room for it.
      { id: "openai/gpt-oss-20b:free", name: "gpt-oss-20b", contextWindow: 131072, isEnabled: true, isFree: true, isReasoning: true },
      { id: "z-ai/glm-5.2:free", name: "GLM 5.2", contextWindow: 256000, isEnabled: true, isFree: true, isReasoning: true },
      { id: "google/gemma-4-31b-it:free", name: "Gemma 4 31B", contextWindow: 262144, isEnabled: true, isFree: true, isReasoning: true },
      { id: "nvidia/nemotron-3-super-120b-a12b:free", name: "Nemotron 3 Super", contextWindow: 262144, isEnabled: true, isFree: true, isReasoning: true },
      { id: "poolside/laguna-s-2.1:free", name: "Laguna S 2.1", contextWindow: 262144, isEnabled: true, isFree: true, isReasoning: true },
      { id: "dots-studio/dots-3-note-preview:free", name: "Dots3-Note", contextWindow: 512000, isEnabled: true, isFree: true, isReasoning: true },
      // A router rather than a model: it picks one of OpenRouter's free models
      // per request. Two agents bound to it can land on the same model and
      // argue with themselves — rebind one if that happens.
      { id: "openrouter/free", name: "Free (auto-routed)", contextWindow: 200000, isEnabled: true, isFree: true, isReasoning: true },
      // Paid — available to assign, off by default.
      { id: "openai/gpt-5.6-terra", name: "GPT-5.6 Terra", contextWindow: 400000, isEnabled: false },
      { id: "anthropic/claude-sonnet-5", name: "Claude Sonnet 5", contextWindow: 200000, isEnabled: false },
      { id: "google/gemini-3.7-flash", name: "Gemini 3.7 Flash", contextWindow: 1048576, isEnabled: false },
      { id: "deepseek/deepseek-v4-pro", name: "DeepSeek V4 Pro", contextWindow: 1048576, isEnabled: false },
    ],
  },
  {
    id: "google",
    name: "Google AI",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    isEnabled: true,
    isBuiltIn: true,
    color: "#10b981",
    icon: "✦",
    // Starting points only — "Sync from API" replaces these with whatever the
    // account can actually call.
    models: [
      { id: "gemini-3.7-flash", name: "Gemini 3.7 Flash", contextWindow: 1048576, isEnabled: true, isFree: true, isReasoning: true },
      { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", contextWindow: 1048576, isEnabled: true, isFree: true, isReasoning: true },
      { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash Lite", contextWindow: 1048576, isEnabled: true, isFree: true, isReasoning: true },
    ],
  },
  {
    id: "opencode",
    name: "OpenCode",
    // OpenCode Zen. `api.opencode.ai` is not the API host: it answers every
    // path with a 200 whose body is the plain text "Not Found", so a listing
    // there fails in a way that looks like malformed JSON.
    baseUrl: "https://opencode.ai/zen/v1",
    isEnabled: true,
    isBuiltIn: true,
    color: "#f43f5e",
    icon: "🔬",
    // Zen's `/models` rows carry an id and nothing else — no pricing, no context
    // window — so the free tier is recognised from the id suffix instead, which
    // is also how a model Zen serves before documenting it can be listed here.
    models: [
      { id: "big-pickle", name: "Big Pickle", contextWindow: 0, isEnabled: true, isFree: true },
      { id: "nemotron-3-ultra-free", name: "Nemotron 3 Ultra", contextWindow: 0, isEnabled: true, isFree: true },
      { id: "nemotron-3.5-lightning-free", name: "Nemotron 3.5 Lightning", contextWindow: 0, isEnabled: true, isFree: true },
      { id: "mimo-v2.5-free", name: "MiMo-V2.5", contextWindow: 0, isEnabled: true, isFree: true },
      { id: "hy3-free", name: "Hy3", contextWindow: 0, isEnabled: true, isFree: true },
      { id: "x-preview-f-free", name: "Ox Alpha", contextWindow: 0, isEnabled: true, isFree: true },
      // Served by Zen's /models but not yet in its published pricing table.
      { id: "deepseek-v4-flash-free", name: "DeepSeek V4 Flash", contextWindow: 0, isEnabled: true, isFree: true },
      { id: "laguna-s-2.1-free", name: "Laguna S 2.1", contextWindow: 0, isEnabled: true, isFree: true },
      // Free only in exchange for letting Meta train on the transcript, and it
      // answers "Model is unavailable" until the account joins the contributor
      // tier. Still on by default — see the note on `isGated`.
      { id: "muse-spark-1.2-contributor-free", name: "Muse Spark 1.2", contextWindow: 0, isEnabled: true, isFree: true, isGated: true },
      // Billed — available to assign, off by default.
      { id: "claude-sonnet-5", name: "Claude Sonnet 5", contextWindow: 200000, isEnabled: false },
      { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", contextWindow: 200000, isEnabled: false },
    ],
  },
  {
    id: "groq",
    name: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    isEnabled: true,
    isBuiltIn: true,
    color: "#f55036",
    icon: "⚡",
    // Groq's Free plan serves the whole catalogue — it rate-limits rather than
    // bills — so every chat model it lists counts as free here. Its listing
    // also includes speech and safety models, which the sync filters out.
    models: [
      { id: "openai/gpt-oss-120b", name: "GPT-OSS 120B", contextWindow: 131072, isEnabled: true, isFree: true, isReasoning: true },
      { id: "openai/gpt-oss-20b", name: "GPT-OSS 20B", contextWindow: 131072, isEnabled: true, isFree: true, isReasoning: true },
      { id: "groq/compound-mini", name: "Compound Mini", contextWindow: 131072, isEnabled: true, isFree: true },
    ],
  },
  {
    id: "mistral",
    name: "Mistral",
    baseUrl: "https://api.mistral.ai/v1",
    isEnabled: true,
    isBuiltIn: true,
    color: "#ff7000",
    icon: "🌪️",
    // Mistral's free Experiment plan covers the whole standard catalogue,
    // rate-limited rather than billed. The Labs line is free too but 403s
    // until an org admin enables it.
    models: [
      { id: "mistral-small-latest", name: "Mistral Small", contextWindow: 131072, isEnabled: true, isFree: true },
      { id: "mistral-medium-latest", name: "Mistral Medium", contextWindow: 131072, isEnabled: true, isFree: true },
      { id: "magistral-medium-latest", name: "Magistral Medium", contextWindow: 40000, isEnabled: true, isFree: true, isReasoning: true },
      { id: "labs-leanstral-2603", name: "Leanstral", contextWindow: 0, isEnabled: true, isFree: true, isGated: true },
    ],
  },
];

/**
 * Fallback context limits, used only until a provider reports the real window
 * for a model via Settings › Models › "Sync from API".
 */
export const MODEL_CONTEXT_LIMITS: Record<string, number> = {
  "openai/gpt-oss-20b:free": 131072,
  "z-ai/glm-5.2:free": 256000,
  "google/gemma-4-31b-it:free": 262144,
  "nvidia/nemotron-3-super-120b-a12b:free": 262144,
  "poolside/laguna-s-2.1:free": 262144,
  "dots-studio/dots-3-note-preview:free": 512000,
  "openai/gpt-5.6-terra": 400000,
  "anthropic/claude-sonnet-5": 200000,
  "google/gemini-3.7-flash": 1048576,
  "deepseek/deepseek-v4-pro": 1048576,
  "openrouter/free": 200000,
  // Groq
  "openai/gpt-oss-120b": 131072,
  "openai/gpt-oss-20b": 131072,
  "groq/compound": 131072,
  "groq/compound-mini": 131072,
  // Mistral
  "mistral-small-latest": 131072,
  "mistral-medium-latest": 131072,
  "magistral-medium-latest": 40000,
};

/**
 * Base URLs that were shipped, saved into accounts, and later found to be
 * wrong. A stored value listed here is ignored in favour of the current
 * default, so an existing account is repaired without the user having to
 * notice the URL was the problem.
 */
export const SUPERSEDED_BASE_URLS: Record<string, string[]> = {
  opencode: ["https://api.opencode.ai/v1"],
};

/** The base URL to actually use for a built-in provider. */
export function effectiveBaseUrl(providerId: string, saved: string | undefined, fallback: string): string {
  if (!saved) return fallback;
  const retired = SUPERSEDED_BASE_URLS[providerId] ?? [];
  const normalised = saved.replace(/\/+$/, "");
  return retired.some((url) => url.replace(/\/+$/, "") === normalised) ? fallback : saved;
}

export function maskKey(lastFour: string): string {
  if (!lastFour) return "";
  return `••••••••${lastFour}`;
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

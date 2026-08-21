export interface ProviderModel {
  id: string;
  name: string;
  contextWindow: number;
  isEnabled: boolean;
}

export interface Provider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  models: ProviderModel[];
  isEnabled: boolean;
  isBuiltIn: boolean;
  color: string;
  icon: string;
}

const STORAGE_KEY = "agentchat_providers";

/**
 * Seed configuration only. The model lists are starting points — the real
 * catalogue for an account is fetched from each provider's own API in
 * Settings › Models.
 */
export const DEFAULT_PROVIDERS: Provider[] = [
  {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "",
    isEnabled: true,
    isBuiltIn: true,
    color: "#7c3aed",
    icon: "🔀",
    models: [
      { id: "openai/gpt-5.6-terra", name: "GPT-5.6 Terra", contextWindow: 400000, isEnabled: true },
      { id: "anthropic/claude-sonnet-5", name: "Claude Sonnet 5", contextWindow: 200000, isEnabled: true },
      { id: "meta-llama/llama-4-maverick", name: "Llama 4 Maverick", contextWindow: 1048576, isEnabled: true },
      { id: "mistralai/mistral-large-2512", name: "Mistral Large 2512", contextWindow: 128000, isEnabled: true },
      { id: "google/gemini-3.7-flash", name: "Gemini 3.7 Flash", contextWindow: 1048576, isEnabled: true },
      { id: "deepseek/deepseek-v4-pro", name: "DeepSeek V4 Pro", contextWindow: 1048576, isEnabled: true },
    ],
  },
  {
    id: "google",
    name: "Google AI",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    apiKey: "",
    isEnabled: true,
    isBuiltIn: true,
    color: "#10b981",
    icon: "✦",
    models: [
      { id: "gemini-1.5-pro", name: "Gemini 1.5 Pro", contextWindow: 1000000, isEnabled: true },
      { id: "gemini-1.5-flash", name: "Gemini 1.5 Flash", contextWindow: 1000000, isEnabled: true },
      { id: "gemini-2.0-flash", name: "Gemini 2.0 Flash", contextWindow: 1000000, isEnabled: false },
    ],
  },
  {
    id: "opencode",
    name: "OpenCode",
    baseUrl: "https://api.opencode.ai/v1",
    apiKey: "",
    isEnabled: true,
    isBuiltIn: true,
    color: "#f43f5e",
    icon: "🔬",
    models: [
      { id: "deepseek-r1", name: "DeepSeek R1", contextWindow: 64000, isEnabled: true },
      { id: "deepseek-v3", name: "DeepSeek V3", contextWindow: 128000, isEnabled: true },
    ],
  },
];

export function loadProviders(): Provider[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROVIDERS;
    const saved: Provider[] = JSON.parse(raw);
    // Merge built-ins (update keys but keep user's apiKey/isEnabled)
    const merged = DEFAULT_PROVIDERS.map((def) => {
      const found = saved.find((s) => s.id === def.id);
      if (!found) return def;
      return { ...def, apiKey: found.apiKey, isEnabled: found.isEnabled, models: found.models ?? def.models };
    });
    // Append custom providers
    const customs = saved.filter((s) => !s.isBuiltIn);
    return [...merged, ...customs];
  } catch {
    return DEFAULT_PROVIDERS;
  }
}

export function saveProviders(providers: Provider[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(providers));
}

export function addProvider(p: Omit<Provider, "id" | "isBuiltIn">): Provider {
  const provider: Provider = {
    ...p,
    id: `custom-${Date.now()}`,
    isBuiltIn: false,
  };
  const current = loadProviders();
  saveProviders([...current, provider]);
  return provider;
}

export function updateProvider(id: string, updates: Partial<Provider>) {
  const providers = loadProviders();
  saveProviders(providers.map((p) => (p.id === id ? { ...p, ...updates } : p)));
}

export function deleteProvider(id: string) {
  const providers = loadProviders();
  saveProviders(providers.filter((p) => p.id !== id || p.isBuiltIn));
}

export function maskKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "•".repeat(key.length);
  return key.slice(0, 4) + "•".repeat(Math.min(key.length - 8, 20)) + key.slice(-4);
}

/**
 * Fallback context limits, used only until a provider reports the real window
 * for a model via Settings › Models › "Sync from API".
 */
export const MODEL_CONTEXT_LIMITS: Record<string, number> = {
  "openai/gpt-5.6-terra": 400000,
  "anthropic/claude-sonnet-5": 200000,
  "meta-llama/llama-4-maverick": 1048576,
  "mistralai/mistral-large-2512": 128000,
  "google/gemini-3.7-flash": 1048576,
  "deepseek/deepseek-v4-pro": 1048576,
};

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

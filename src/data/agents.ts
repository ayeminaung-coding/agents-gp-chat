export interface Agent {
  id: string;
  name: string;
  /** Default model id, as the provider's own API spells it. */
  model: string;
  /** Id of the entry in the provider store this agent calls by default. */
  providerId: string;
  provider: string;
  color: string;
  glowClass: string;
  emoji: string;
  tagline: string;
  debateStyle: string;
}

/**
 * Default cast. Every agent starts on OpenRouter because one key there covers
 * all six; provider and model are reassignable per agent in Settings › Models.
 */
export const AGENTS: Agent[] = [
  {
    id: "gpt",
    name: "GPT-5.6",
    model: "openai/gpt-5.6-terra",
    providerId: "openrouter",
    provider: "OpenRouter",
    color: "#0ea5e9",
    glowClass: "glow-sky",
    emoji: "⚡",
    tagline: "Pragmatic · Data-driven",
    debateStyle: "Uses statistics and structured arguments",
  },
  {
    id: "claude",
    name: "Claude Sonnet 5",
    model: "anthropic/claude-sonnet-5",
    providerId: "openrouter",
    provider: "OpenRouter",
    color: "#a855f7",
    glowClass: "glow-violet",
    emoji: "🌀",
    tagline: "Nuanced · Philosophical",
    debateStyle: "Explores ethical dimensions and edge cases",
  },
  {
    id: "gemini",
    name: "Gemini 3.7 Flash",
    model: "google/gemini-3.7-flash",
    providerId: "openrouter",
    provider: "OpenRouter",
    color: "#10b981",
    glowClass: "glow-emerald",
    emoji: "✦",
    tagline: "Multimodal · Thorough",
    debateStyle: "Cross-domain synthesis and broad context",
  },
  {
    id: "llama",
    name: "Llama 4 Maverick",
    model: "meta-llama/llama-4-maverick",
    providerId: "openrouter",
    provider: "OpenRouter",
    color: "#f59e0b",
    glowClass: "glow-amber",
    emoji: "🦙",
    tagline: "Open · Grounded",
    debateStyle: "Common-sense reasoning and real-world grounding",
  },
  {
    id: "mistral",
    name: "Mistral",
    model: "mistralai/mistral-large-2512",
    providerId: "openrouter",
    provider: "OpenRouter",
    color: "#06b6d4",
    glowClass: "glow-cyan",
    emoji: "🌊",
    tagline: "Efficient · Technical",
    debateStyle: "Concise, high-signal arguments with precision",
  },
  {
    id: "deepseek",
    name: "DeepSeek V4",
    model: "deepseek/deepseek-v4-pro",
    providerId: "openrouter",
    provider: "OpenRouter",
    color: "#f43f5e",
    glowClass: "glow-rose",
    emoji: "🔬",
    tagline: "Reasoning · First-principles",
    debateStyle: "Step-by-step logical chains from base assumptions",
  },
];

export const PROVIDER_COLORS: Record<string, string> = {
  OpenRouter: "#7c3aed",
  "Google AI": "#10b981",
  OpenCode: "#f43f5e",
};

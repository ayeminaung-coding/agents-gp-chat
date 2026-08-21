import { AGENTS } from "../data/agents";

/** Which provider + model each agent speaks through. Editable in Settings. */
export interface AgentBinding {
  providerId: string;
  model: string;
}

const STORAGE_KEY = "agentchat_agent_bindings";

export function defaultBindings(): Record<string, AgentBinding> {
  return Object.fromEntries(
    AGENTS.map((a) => [a.id, { providerId: a.providerId, model: a.model }])
  );
}

export function loadBindings(): Record<string, AgentBinding> {
  const defaults = defaultBindings();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const saved: Record<string, Partial<AgentBinding>> = JSON.parse(raw);
    // Only known agents survive, and each field falls back to its default so a
    // partially written entry can't leave an agent without a model.
    for (const id of Object.keys(defaults)) {
      const entry = saved[id];
      if (!entry) continue;
      defaults[id] = {
        providerId: entry.providerId || defaults[id].providerId,
        model: entry.model || defaults[id].model,
      };
    }
    return defaults;
  } catch {
    return defaults;
  }
}

export function saveBindings(bindings: Record<string, AgentBinding>) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings));
}

export function setBinding(agentId: string, updates: Partial<AgentBinding>) {
  const bindings = loadBindings();
  bindings[agentId] = { ...bindings[agentId], ...updates };
  saveBindings(bindings);
  return bindings;
}

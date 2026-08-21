import { Agent, AGENTS } from "../data/agents";
import { Topic } from "../data/topics";
import { Message } from "../components/MessageBubble";
import { Provider, estimateTokens } from "../store/providers";
import { AgentBinding } from "../store/agent-config";

export const USER_ID = "__user__";
export const SYSTEM_ID = "__system__";

/** Room for the reply plus a margin, reserved out of the model's context. */
const REPLY_TOKENS = 320;
const TRANSCRIPT_BUDGET = 6000;

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/* ── Prompting ── */

export function buildSystemPrompt(agent: Agent, topic: Topic, roster: Agent[]): string {
  const others = roster.filter((a) => a.id !== agent.id).map((a) => a.name);
  const participants = others.length > 0 ? others.join(", ") : "no other models yet";

  return [
    `You are ${agent.name}, one of ${roster.length} AI models taking part in a live, unscripted group debate.`,
    `Your persona: ${agent.tagline}. Your debating style: ${agent.debateStyle}.`,
    ``,
    `Topic: "${topic.title}" (${topic.category}).`,
    topic.prompt,
    ``,
    `Other participants: ${participants}. A human observer may also join in; their messages are labelled "Human".`,
    ``,
    `Rules for every turn:`,
    `- Speak only as ${agent.name}. Never write another participant's turn, and never prefix your own name.`,
    `- Contribute exactly one message: 2-5 sentences, under 90 words.`,
    `- Move the debate forward. Add a new argument, concrete evidence, or a specific objection. Never restate a point already made.`,
    `- To answer one participant directly, start your message with "@TheirName " and nothing before it.`,
    `- Hold a real position and defend it. Disagreement is welcome; empty agreement is not.`,
    `- Plain conversational prose. No markdown headings, no bullet lists, no stage directions, no emoji.`,
  ].join("\n");
}

/**
 * Renders the room history as an alternating turn list. The agent's own
 * messages become `assistant` turns; everyone else's are folded into `user`
 * turns tagged with the speaker, which is the only shape every provider
 * (including Gemini, which rejects consecutive same-role turns) accepts.
 */
export function buildTranscript(agent: Agent, messages: Message[], topic: Topic): ChatTurn[] {
  const labelled = messages
    .filter((m) => m.text.trim().length > 0 && m.agentId !== SYSTEM_ID)
    .map<ChatTurn>((m) => {
      if (m.agentId === agent.id) return { role: "assistant", content: m.text.trim() };
      const speaker =
        m.agentId === USER_ID ? "Human" : AGENTS.find((a) => a.id === m.agentId)?.name ?? "Participant";
      return { role: "user", content: `${speaker}: ${m.text.trim()}` };
    });

  // Drop the oldest turns until the transcript fits the budget.
  let used = labelled.reduce((sum, t) => sum + estimateTokens(t.content), 0);
  let start = 0;
  while (start < labelled.length && used > TRANSCRIPT_BUDGET) {
    used -= estimateTokens(labelled[start].content);
    start++;
  }
  const trimmed = labelled.slice(start);

  // Merge neighbours that share a role, then guarantee the sequence opens on a
  // user turn — providers reject a conversation that starts with `assistant`.
  const merged: ChatTurn[] = [];
  for (const turn of trimmed) {
    const last = merged[merged.length - 1];
    if (last && last.role === turn.role) last.content += `\n\n${turn.content}`;
    else merged.push({ ...turn });
  }
  while (merged.length > 0 && merged[0].role === "assistant") merged.shift();

  if (merged.length === 0) {
    return [{ role: "user", content: `Moderator: ${topic.prompt} Open the debate with your position.` }];
  }
  merged.push({ role: "user", content: "Moderator: your turn." });
  return merged;
}

/* ── Addressing ── */

/**
 * Splits a leading "@Name" off a reply. Returns the addressed agent's id when
 * the name matches a participant, so threading reflects what was actually said
 * rather than a coin flip.
 */
export function parseAddressee(text: string, roster: Agent[]): { replyTo?: string; body: string } {
  const match = /^\s*@([\w .-]{1,32}?)[,:]?\s+/.exec(text);
  if (!match) return { body: text };

  const spoken = match[1].trim().toLowerCase();
  const target = roster.find(
    (a) => a.name.toLowerCase() === spoken || a.name.toLowerCase().startsWith(spoken)
  );
  if (!target) return { body: text };
  return { replyTo: target.id, body: text.slice(match[0].length) };
}

/* ── Derived stats ── */

/**
 * Debate score from what actually happened in the room: substance of an
 * agent's own messages, how often others addressed it, and the reactions and
 * pins its messages earned.
 */
export function computeScores(messages: Message[]): Record<string, number> {
  const scores: Record<string, number> = Object.fromEntries(AGENTS.map((a) => [a.id, 0]));

  for (const msg of messages) {
    if (msg.agentId === USER_ID || msg.agentId === SYSTEM_ID) continue;
    if (!(msg.agentId in scores)) continue;

    const words = msg.text.trim().split(/\s+/).filter(Boolean).length;
    scores[msg.agentId] += Math.min(Math.round(words / 10), 8);

    const reactions = Object.values(msg.reactions ?? {}).reduce((s, n) => s + n, 0);
    scores[msg.agentId] += reactions * 2;
    if (msg.isPinned) scores[msg.agentId] += 4;

    // Being answered directly is the clearest signal a point landed.
    if (msg.replyTo && msg.replyTo in scores) scores[msg.replyTo] += 3;
  }

  return scores;
}

export function countMessages(messages: Message[]): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(AGENTS.map((a) => [a.id, 0]));
  for (const msg of messages) {
    if (msg.agentId in counts) counts[msg.agentId] += 1;
  }
  return counts;
}

/* ── Resolving an agent to a live endpoint ── */

export interface AgentEndpoint {
  agent: Agent;
  provider: Provider;
  model: string;
}

export function resolveAgent(
  agent: Agent,
  providers: Provider[],
  bindings: Record<string, AgentBinding>,
  serverKeys: Record<string, boolean>
): { endpoint: AgentEndpoint } | { error: string } {
  const binding = bindings[agent.id] ?? { providerId: agent.providerId, model: agent.model };
  const provider = providers.find((p) => p.id === binding.providerId);

  if (!provider) return { error: `${agent.name}: provider "${binding.providerId}" is not configured.` };
  if (!provider.isEnabled) return { error: `${agent.name}: ${provider.name} is disabled in Settings › Providers.` };
  if (!binding.model) return { error: `${agent.name}: no model selected in Settings › Models.` };
  if (!provider.apiKey.trim() && !serverKeys[provider.id]) {
    return { error: `${agent.name}: no API key for ${provider.name}. Add one in Settings › Providers.` };
  }

  return { endpoint: { agent, provider, model: binding.model } };
}

export async function fetchServerKeys(): Promise<Record<string, boolean>> {
  try {
    const res = await fetch("/api/providers/status");
    if (!res.ok) return {};
    return (await res.json()).serverKeys ?? {};
  } catch {
    return {};
  }
}

/* ── Streaming a turn ── */

export interface TurnRequest {
  endpoint: AgentEndpoint;
  topic: Topic;
  roster: Agent[];
  messages: Message[];
  signal: AbortSignal;
}

/**
 * Calls the model behind `endpoint` and feeds text to `onDelta` as it arrives.
 * Resolves with the complete reply; throws with the provider's own error text
 * when the call fails.
 */
export async function streamAgentTurn(
  req: TurnRequest,
  onDelta: (fullText: string) => void
): Promise<string> {
  const { endpoint, topic, roster, messages, signal } = req;

  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      provider: {
        id: endpoint.provider.id,
        name: endpoint.provider.name,
        baseUrl: endpoint.provider.baseUrl,
        apiKey: endpoint.provider.apiKey,
      },
      model: endpoint.model,
      system: buildSystemPrompt(endpoint.agent, topic, roster),
      messages: buildTranscript(endpoint.agent, messages, topic),
      maxTokens: REPLY_TOKENS,
      temperature: 0.9,
    }),
  });

  if (!res.ok) {
    const detail = await res
      .json()
      .then((j: { error?: string }) => j.error)
      .catch(() => null);
    throw new Error(detail || `Request to ${endpoint.provider.name} failed (${res.status})`);
  }
  if (!res.body) throw new Error(`${endpoint.provider.name} returned no response body`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    full += decoder.decode(value, { stream: true });
    onDelta(full);
  }

  const text = full.trim();
  if (!text) throw new Error(`${endpoint.agent.name} returned an empty reply`);
  return text;
}

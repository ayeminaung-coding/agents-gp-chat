/**
 * Share snapshots — the shape a transcript takes once it leaves the app.
 *
 * Shared by the browser (which builds a snapshot), the route handlers (which
 * store and resolve one) and the `/s/[id]` page (which renders one), so the
 * wire format is defined once and cannot drift between them.
 */

import type { Message } from "../components/MessageBubble";
import type { Topic } from "../data/topics";
import { AGENTS, type Agent } from "../data/agents";

/** The slice of an agent a read-only transcript needs to render. */
export interface SharedAgent {
  id: string;
  name: string;
  provider: string;
  color: string;
  emoji: string;
}

/** One message as it travels: a timestamp is a number, never a Date. */
export interface SharedMessage {
  id: string;
  agentId: string;
  text: string;
  ts: number;
}

/** What lands in `shares.payload`, and what a legacy `#share=` link carried. */
export interface SharedSnapshot {
  v: number;
  topic: Topic | null;
  roster: SharedAgent[];
  messages: SharedMessage[];
}

/** The same snapshot after rehydration, ready for `SharedView`. */
export interface SharedPayload {
  topic: Topic | null;
  roster: SharedAgent[];
  messages: Message[];
}

/** Rejects a snapshot big enough to be an accident or an attack. */
export const MAX_SHARED_MESSAGES = 500;
export const MAX_SHARED_BYTES = 1_000_000;

/**
 * Base58: no 0/O/I/l, so an id survives being read aloud or retyped. Ten
 * characters is ~5e17 possibilities — the id is the only thing guarding a
 * share, so it has to be far too wide to enumerate.
 */
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ID_LENGTH = 10;

export function newShareId(): string {
  let id = "";
  while (id.length < ID_LENGTH) {
    const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
    for (const b of bytes) {
      // 232 = 4 × 58. Bytes above it would make the low ids likelier, so they
      // are discarded rather than folded in.
      if (b < 232 && id.length < ID_LENGTH) id += ALPHABET[b % 58];
    }
  }
  return id;
}

/** An id that could plausibly have come from `newShareId`. */
export function isShareId(value: string): boolean {
  return value.length === ID_LENGTH && [...value].every((c) => ALPHABET.includes(c));
}

/** Only the agents that actually spoke, so a snapshot carries no dead weight. */
export function rosterFor(messages: { agentId: string }[], roster: Agent[]): SharedAgent[] {
  const spoke = new Set(messages.map((m) => m.agentId));
  return roster
    .filter((a) => spoke.has(a.id))
    .map((a) => ({ id: a.id, name: a.name, provider: a.provider, color: a.color, emoji: a.emoji }));
}

/**
 * Freezes a transcript into the stored shape.
 *
 * The roster travels with it: a viewer has none of the sender's model
 * bindings, so without it the transcript would render under placeholder
 * personas.
 */
export function buildSnapshot(topic: Topic | null, messages: Message[], roster: Agent[] = AGENTS): SharedSnapshot {
  return {
    v: 3,
    topic,
    roster: rosterFor(messages, roster),
    messages: messages.map((m) => ({
      id: m.id,
      agentId: m.agentId,
      text: m.text,
      ts: new Date(m.timestamp).getTime(),
    })),
  };
}

/** Turns a stored or decoded snapshot back into something renderable. */
export function hydrate(data: Partial<SharedSnapshot> | null | undefined): SharedPayload | null {
  if (!data || !data.v) return null;
  const messages = Array.isArray(data.messages) ? data.messages : [];
  // v1 links predate the travelling roster; fall back to the default cast so
  // older links keep rendering.
  const roster =
    Array.isArray(data.roster) && data.roster.length > 0 ? data.roster : rosterFor(messages, AGENTS);

  return {
    topic: data.topic ?? null,
    roster,
    messages: messages.map((m) => ({
      id: m.id,
      agentId: m.agentId,
      text: m.text,
      timestamp: new Date(m.ts),
      reactions: {},
      isPinned: false,
      isStreaming: false,
    })),
  };
}

/**
 * Reads a legacy `#share=` link, which carried the whole transcript inline.
 * Nothing produces these any more — short links replaced them — but the ones
 * already handed out have to keep working.
 */
export function decodeShare(encoded: string): SharedPayload | null {
  try {
    return hydrate(JSON.parse(decodeURIComponent(atob(encoded))));
  } catch {
    return null;
  }
}

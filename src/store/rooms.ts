"use client";

/**
 * Room and transcript persistence.
 *
 * Messages are append-only rows ordered by a server-assigned `seq`, not a jsonb
 * blob per room: individual reactions and pins update single rows, history
 * paginates, and row level security applies per message.
 *
 * Streaming does NOT write per token. A row is inserted once when a turn
 * begins, and a single update lands the final text — one insert and one update
 * per agent turn, regardless of how many tokens arrive.
 */

import { supabaseBrowser } from "../lib/supabase/client";
import { Message } from "../components/MessageBubble";
import { Topic } from "../data/topics";
import { normaliseReactions, type Reactions } from "../data/reactions";
import { USER_ID } from "../lib/debate";

export interface StoredRoom {
  id: string;
  topic: Topic | null;
  messages: Message[];
  contextLimit: number;
  autoCompact: boolean;
  createdAt: Date;
}

interface MessageRow {
  id: string;
  seq: number;
  agent_id: string;
  content: string;
  reply_to_agent: string | null;
  /** Pre-attribution rows hold a numeric tally; current rows hold reactor ids. */
  reactions: Record<string, number | string[]> | null;
  is_pinned: boolean;
  created_at: string;
}

interface RoomRow {
  id: string;
  topic_id: string | null;
  title: string | null;
  category: string | null;
  prompt: string | null;
  context_limit: number;
  auto_compact: boolean;
  created_at: string;
}

function toTopic(row: RoomRow): Topic | null {
  if (!row.title) return null;
  return {
    id: row.topic_id ?? row.id,
    title: row.title,
    category: row.category ?? "",
    prompt: row.prompt ?? "",
  };
}

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    agentId: row.agent_id,
    text: row.content,
    timestamp: new Date(row.created_at),
    reactions: normaliseReactions(row.reactions, USER_ID),
    isPinned: row.is_pinned,
    replyTo: row.reply_to_agent ?? undefined,
  };
}

/** All of the signed-in user's rooms, oldest first, with their transcripts. */
export async function loadRooms(): Promise<StoredRoom[]> {
  const supabase = supabaseBrowser();

  const { data: roomRows, error } = await supabase
    .from("rooms")
    .select("id, topic_id, title, category, prompt, context_limit, auto_compact, created_at")
    .order("created_at", { ascending: true });

  if (error || !roomRows) return [];

  const ids = (roomRows as RoomRow[]).map((r) => r.id);
  if (ids.length === 0) return [];

  // One query for every transcript, rather than one per room.
  const { data: messageRows } = await supabase
    .from("messages")
    .select("id, room_id, seq, agent_id, content, reply_to_agent, reactions, is_pinned, created_at")
    .in("room_id", ids)
    // Superseded messages are kept for the record but are not part of the
    // live transcript.
    .is("superseded_by", null)
    .order("seq", { ascending: true });

  const byRoom = new Map<string, Message[]>();
  for (const row of (messageRows ?? []) as (MessageRow & { room_id: string })[]) {
    const list = byRoom.get(row.room_id) ?? [];
    list.push(toMessage(row));
    byRoom.set(row.room_id, list);
  }

  return (roomRows as RoomRow[]).map((row) => ({
    id: row.id,
    topic: toTopic(row),
    messages: byRoom.get(row.id) ?? [],
    contextLimit: row.context_limit,
    autoCompact: row.auto_compact,
    createdAt: new Date(row.created_at),
  }));
}

export async function createRoomRow(topic: Topic | null, contextLimit: number): Promise<StoredRoom | null> {
  const supabase = supabaseBrowser();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;

  const { data, error } = await supabase
    .from("rooms")
    .insert({
      user_id: auth.user.id,
      topic_id: topic?.id ?? null,
      title: topic?.title ?? null,
      category: topic?.category ?? null,
      prompt: topic?.prompt ?? null,
      context_limit: contextLimit,
    })
    .select("id, topic_id, title, category, prompt, context_limit, auto_compact, created_at")
    .single();

  if (error || !data) return null;
  const row = data as RoomRow;
  return {
    id: row.id,
    topic: toTopic(row),
    messages: [],
    contextLimit: row.context_limit,
    autoCompact: row.auto_compact,
    createdAt: new Date(row.created_at),
  };
}

export async function updateRoomRow(
  roomId: string,
  patch: { topic?: Topic | null; contextLimit?: number; autoCompact?: boolean }
) {
  const supabase = supabaseBrowser();
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (patch.topic !== undefined) {
    update.topic_id = patch.topic?.id ?? null;
    update.title = patch.topic?.title ?? null;
    update.category = patch.topic?.category ?? null;
    update.prompt = patch.topic?.prompt ?? null;
  }
  if (patch.contextLimit !== undefined) update.context_limit = patch.contextLimit;
  if (patch.autoCompact !== undefined) update.auto_compact = patch.autoCompact;

  await supabase.from("rooms").update(update).eq("id", roomId);
}

export async function deleteRoomRow(roomId: string) {
  await supabaseBrowser().from("rooms").delete().eq("id", roomId);
}

/** Wipes a room's transcript without deleting the room itself. */
export async function clearRoomMessages(roomId: string) {
  await supabaseBrowser().from("messages").delete().eq("room_id", roomId);
}

/**
 * Opens a turn. Inserts the row up front so the message has a real id and its
 * place in `seq` is reserved before any tokens arrive.
 */
export async function insertMessage(
  roomId: string,
  message: {
    agentId: string;
    text: string;
    replyTo?: string;
    model?: string;
    providerId?: string;
  }
): Promise<string | null> {
  const { data, error } = await supabaseBrowser()
    .from("messages")
    .insert({
      room_id: roomId,
      agent_id: message.agentId,
      content: message.text,
      reply_to_agent: message.replyTo ?? null,
      model: message.model ?? null,
      provider_id: message.providerId ?? null,
    })
    .select("id")
    .single();

  if (error || !data) return null;
  return data.id as string;
}

/** Lands the finished turn — one write, not one per token. */
export async function finalizeMessage(
  messageId: string,
  patch: { text: string; replyTo?: string }
) {
  await supabaseBrowser()
    .from("messages")
    .update({ content: patch.text, reply_to_agent: patch.replyTo ?? null })
    .eq("id", messageId);
}

/** Drops a reserved row whose turn produced nothing. */
export async function deleteMessageRow(messageId: string) {
  await supabaseBrowser().from("messages").delete().eq("id", messageId);
}

export async function setMessageReactions(messageId: string, reactions: Reactions) {
  await supabaseBrowser().from("messages").update({ reactions }).eq("id", messageId);
}

export async function setMessagePinned(messageId: string, isPinned: boolean) {
  await supabaseBrowser().from("messages").update({ is_pinned: isPinned }).eq("id", messageId);
}

/**
 * Records a compaction: the summary is stored, and the messages it replaces
 * are marked superseded rather than deleted, so the full history survives.
 */
export async function compactRoomMessages(
  roomId: string,
  summary: string,
  supersededIds: string[]
): Promise<Message | null> {
  const supabase = supabaseBrowser();
  if (supersededIds.length === 0) return null;

  const { data: bounds } = await supabase
    .from("messages")
    .select("seq")
    .in("id", supersededIds)
    .order("seq", { ascending: true });

  const seqs = ((bounds ?? []) as { seq: number }[]).map((b) => b.seq);
  if (seqs.length === 0) return null;

  const { data: summaryRow, error } = await supabase
    .from("room_summaries")
    .insert({
      room_id: roomId,
      content: summary,
      from_seq: seqs[0],
      to_seq: seqs[seqs.length - 1],
    })
    .select("id")
    .single();

  if (error || !summaryRow) return null;

  await supabase
    .from("messages")
    .update({ superseded_by: summaryRow.id })
    .in("id", supersededIds);

  // The summary re-enters the transcript as a system message.
  const id = await insertMessage(roomId, { agentId: "__system__", text: summary });
  if (!id) return null;
  return {
    id,
    agentId: "__system__",
    text: summary,
    timestamp: new Date(),
    reactions: {},
    isPinned: false,
  };
}

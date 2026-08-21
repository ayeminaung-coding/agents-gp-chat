"use client";

import { useState } from "react";
import { useHasHover } from "../hooks/useBreakpoint";
import { Agent } from "../data/agents";
import { REACTIONS, REACTION_EMOJIS, type Reactions } from "../data/reactions";

export interface Message {
  id: string;
  agentId: string;
  text: string;
  timestamp: Date;
  isStreaming?: boolean;
  reactions: Reactions;
  isPinned?: boolean;
  replyTo?: string;
}

interface MessageBubbleProps {
  message: Message;
  agent: Agent;
  replyToAgent?: Agent;
  replyToText?: string;
  onReact: (msgId: string, emoji: string) => void;
  onPin: (msgId: string) => void;
  /** Everyone who could have reacted, so a reaction can be attributed. */
  roster?: Agent[];
  /** Marks the observer's own reactions. */
  userId?: string;
}

export default function MessageBubble({
  message,
  agent,
  replyToAgent,
  replyToText,
  onReact,
  onPin,
  roster = [],
  userId = "__user__",
}: MessageBubbleProps) {
  /** The face to show for one reactor, and the name behind it. */
  function reactorFace(id: string): { face: string; name: string } {
    if (id === userId) return { face: "🧑", name: "You" };
    const found = roster.find((a) => a.id === id);
    return found ? { face: found.emoji, name: found.name } : { face: "🤖", name: id };
  }
  const [showReactions, setShowReactions] = useState(false);
  const hasHover = useHasHover();
  const timeStr = message.timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  return (
    <div
      className="message-in group relative flex gap-2 px-3 py-2 hover:bg-white/[0.01] transition-colors sm:gap-3 sm:px-4"
      // A touch screen never fires hover, so the reaction bar would be
      // unreachable there. Tapping the message toggles it instead.
      onMouseEnter={hasHover ? () => setShowReactions(true) : undefined}
      onMouseLeave={hasHover ? () => setShowReactions(false) : undefined}
      onClick={hasHover ? undefined : () => setShowReactions((v) => !v)}
    >
      {/* Avatar */}
      <div
        className="flex-shrink-0 flex h-[34px] w-[34px] items-center justify-center rounded-xl mt-0.5 text-lg sm:h-10 sm:w-10 sm:text-xl"
        style={{
          background: `${agent.color}18`,
          border: `1.5px solid ${agent.color}35`,
        }}
      >
        {agent.emoji}
      </div>

      <div className="flex-1 min-w-0">
        {/* Header */}
        <div className="flex items-baseline gap-2 mb-1">
          <span
            className="text-base font-semibold"
            style={{ color: agent.color, fontFamily: "'Outfit', sans-serif" }}
          >
            {agent.name}
          </span>
          <span
            className="text-sm px-1.5 py-0.5 rounded"
            style={{
              background: `${agent.color}15`,
              color: agent.color,
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 11,
              opacity: 0.8,
            }}
          >
            {agent.provider}
          </span>
          <span
            className="text-sm"
            style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}
          >
            {timeStr}
          </span>
          {message.isPinned && (
            <span className="text-sm" style={{ color: "#f59e0b" }}>
              📌
            </span>
          )}
        </div>

        {/* Reply context */}
        {replyToAgent && replyToText && (
          <div
            className="rounded px-2 py-1 mb-2 text-sm truncate"
            style={{
              background: `${replyToAgent.color}10`,
              borderLeft: `2px solid ${replyToAgent.color}60`,
              color: "var(--muted-foreground)",
            }}
          >
            <span style={{ color: replyToAgent.color }}>{replyToAgent.name}: </span>
            {replyToText.length > 80 ? `${replyToText.slice(0, 80)}…` : replyToText}
          </div>
        )}

        {/* Message text */}
        <p
          className="text-base leading-relaxed"
          style={{ color: "var(--card-foreground)", fontFamily: "'Outfit', sans-serif" }}
        >
          {message.text}
          {message.isStreaming && <span className="stream-cursor" style={{ color: agent.color }} />}
        </p>

        {/* Reactions */}
        {Object.values(message.reactions).some((reactors) => reactors.length > 0) && (
          <div className="flex gap-1 mt-2 flex-wrap">
            {Object.entries(message.reactions)
              .filter(([, reactors]) => reactors.length > 0)
              .map(([emoji, reactors]) => {
                const faces = reactors.map(reactorFace);
                const mine = reactors.includes(userId);
                const meaning = REACTIONS.find((r) => r.emoji === emoji)?.meaning ?? "";
                return (
                  <button
                    key={emoji}
                    onClick={() => onReact(message.id, emoji)}
                    title={`${faces.map((f) => f.name).join(", ")}${meaning ? ` — ${meaning}` : ""}`}
                    className="flex items-center gap-1 rounded-full px-2 py-0.5 text-sm transition-all"
                    style={{
                      // The observer's own reactions are highlighted, so it is
                      // obvious at a glance which of these the models gave.
                      background: mine ? "var(--secondary)" : "var(--muted)",
                      border: `1px solid ${mine ? "var(--primary)" : "var(--border)"}`,
                      color: "var(--foreground)",
                      cursor: "pointer",
                    }}
                  >
                    {emoji}
                    <span style={{ fontSize: 11, letterSpacing: "-1px" }}>
                      {faces.slice(0, 4).map((f) => f.face).join("")}
                    </span>
                    {faces.length > 4 && (
                      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
                        +{faces.length - 4}
                      </span>
                    )}
                  </button>
                );
              })}
          </div>
        )}
      </div>

      {/* Action toolbar */}
      {showReactions && !message.isStreaming && (
        <div
          className="absolute right-3 top-2 flex max-w-[calc(100%_-_1.5rem)] flex-wrap items-center gap-1 rounded-lg px-2 py-1 sm:right-4 sm:flex-nowrap"
          style={{
            background: "var(--card)",
            border: "1px solid var(--border)",
            zIndex: 10,
          }}
        >
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              onClick={() => onReact(message.id, emoji)}
              className="rounded px-1 py-0.5 text-base hover:bg-white/10 transition-colors"
              style={{ cursor: "pointer", background: "transparent", border: "none" }}
            >
              {emoji}
            </button>
          ))}
          <div style={{ width: 1, height: 16, background: "var(--border)", margin: "0 2px" }} />
          <button
            onClick={() => onPin(message.id)}
            className="rounded px-1 py-0.5 text-sm hover:bg-white/10 transition-colors"
            style={{
              cursor: "pointer",
              background: "transparent",
              border: "none",
              color: message.isPinned ? "#f59e0b" : "var(--muted-foreground)",
            }}
          >
            📌
          </button>
        </div>
      )}
    </div>
  );
}

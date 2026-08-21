"use client";

import { useState } from "react";
import { Message } from "./MessageBubble";
import { Topic } from "../data/topics";
import { AGENTS } from "../data/agents";

interface ShareModalProps {
  topic: Topic | null;
  messages: Message[];
  onClose: () => void;
}

export function encodeShare(topic: Topic | null, messages: Message[]): string {
  const payload = {
    v: 1,
    topic,
    messages: messages.slice(-80).map((m) => ({
      id: m.id,
      agentId: m.agentId,
      text: m.text,
      ts: new Date(m.timestamp).getTime(),
    })),
  };
  return btoa(encodeURIComponent(JSON.stringify(payload)));
}

export function decodeShare(encoded: string): { topic: Topic | null; messages: Message[] } | null {
  try {
    const data = JSON.parse(decodeURIComponent(atob(encoded)));
    if (!data.v) return null;
    return {
      topic: data.topic ?? null,
      messages: (data.messages ?? []).map((m: { id: string; agentId: string; text: string; ts: number }) => ({
        id: m.id,
        agentId: m.agentId,
        text: m.text,
        timestamp: new Date(m.ts),
        reactions: {},
        isPinned: false,
        isStreaming: false,
      })),
    };
  } catch {
    return null;
  }
}

export default function ShareModal({ topic, messages, onClose }: ShareModalProps) {
  const [msgCount, setMsgCount] = useState<20 | 50 | "all">("all");
  const [copied, setCopied] = useState(false);

  const subset =
    msgCount === "all"
      ? messages
      : messages.slice(-msgCount);

  const encoded = encodeShare(topic, subset);
  const shareUrl = `${window.location.origin}${window.location.pathname}#share=${encoded}`;

  function handleCopy() {
    navigator.clipboard.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  const agentIds = [...new Set(subset.filter((m) => !["__user__", "__system__"].includes(m.agentId)).map((m) => m.agentId))];
  const agents = agentIds.map((id) => AGENTS.find((a) => a.id === id)).filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(8px)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full max-w-md rounded-2xl overflow-hidden"
        style={{ background: "var(--card)", border: "1px solid var(--border)", boxShadow: "0 0 60px rgba(0,0,0,0.5)" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <div>
            <h2 className="text-base font-bold" style={{ fontFamily: "'Fraunces', serif", color: "var(--foreground)" }}>
              Share Debate
            </h2>
            <p className="text-sm mt-0.5" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
              Anyone with the link can view this chat
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg w-8 h-8 flex items-center justify-center hover:bg-white/10 transition-colors"
            style={{ background: "transparent", border: "none", color: "var(--muted-foreground)", cursor: "pointer" }}
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Topic preview */}
          {topic && (
            <div className="rounded-xl px-4 py-3" style={{ background: "var(--muted)", border: "1px solid var(--border)" }}>
              <div className="text-sm mb-1" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
                TOPIC
              </div>
              <div className="text-base font-medium" style={{ color: "var(--foreground)", fontFamily: "'Fraunces', serif", fontStyle: "italic" }}>
                {topic.title}
              </div>
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                {agents.map((a) => a && (
                  <span key={a.id} className="text-sm flex items-center gap-1 rounded-full px-2 py-0.5" style={{ background: `${a.color}18`, color: a.color, fontFamily: "'Outfit', sans-serif" }}>
                    {a.emoji} {a.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Message range */}
          <div>
            <div className="text-sm mb-2" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
              INCLUDE MESSAGES
            </div>
            <div className="flex gap-2">
              {([20, 50, "all"] as const).map((v) => {
                const label = v === "all" ? `All (${messages.length})` : `Last ${v}`;
                const available = v === "all" || messages.length >= v;
                return (
                  <button
                    key={v}
                    onClick={() => available && setMsgCount(v)}
                    disabled={!available}
                    className="rounded-lg px-3 py-1.5 text-sm transition-all"
                    style={{
                      background: msgCount === v ? "var(--primary)" : "var(--muted)",
                      color: msgCount === v ? "#fff" : available ? "var(--foreground)" : "var(--muted-foreground)",
                      border: "1px solid var(--border)",
                      cursor: available ? "pointer" : "not-allowed",
                      fontFamily: "'Outfit', sans-serif",
                      opacity: available ? 1 : 0.4,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="text-sm mt-1.5" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
              {subset.length} messages · ~{(shareUrl.length / 1024).toFixed(1)} KB encoded
            </p>
          </div>

          {/* Link */}
          <div>
            <div className="text-sm mb-2" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
              SHARE LINK
            </div>
            <div className="flex gap-2">
              <div
                className="flex-1 rounded-xl px-3 py-2 text-sm truncate"
                style={{
                  background: "var(--muted)",
                  border: "1px solid var(--border)",
                  color: "var(--muted-foreground)",
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 12,
                }}
              >
                {shareUrl.slice(0, 60)}…
              </div>
              <button
                onClick={handleCopy}
                className="rounded-xl px-4 py-2 text-sm font-medium transition-all flex-shrink-0"
                style={{
                  background: copied ? "#10b98122" : "var(--primary)",
                  color: copied ? "#10b981" : "#fff",
                  border: copied ? "1px solid #10b98140" : "none",
                  cursor: "pointer",
                  fontFamily: "'Outfit', sans-serif",
                }}
              >
                {copied ? "✓ Copied" : "Copy Link"}
              </button>
            </div>
          </div>

          <p className="text-sm" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
            🔒 All data is encoded in the URL — no server involved. The link expires only when the URL is lost.
          </p>
        </div>
      </div>
    </div>
  );
}

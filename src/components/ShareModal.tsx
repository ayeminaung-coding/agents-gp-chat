"use client";

import { useEffect, useState } from "react";
import { Message } from "./MessageBubble";
import { Topic } from "../data/topics";
import { Agent } from "../data/agents";
import { buildSnapshot } from "../lib/share";

interface ShareModalProps {
  topic: Topic | null;
  messages: Message[];
  /**
   * The agents as the sender sees them — model-bound names and providers, not
   * the default cast. A viewer has none of the sender's bindings, so the
   * roster has to travel with the snapshot or the transcript renders under
   * placeholder personas.
   */
  roster: Agent[];
  /** Recorded alongside the snapshot so the owner can tell links apart. */
  roomId?: string | null;
  onClose: () => void;
}

interface ShareLink {
  id: string;
  title: string;
  messageCount: number;
  views: number;
  createdAt: string;
}

const MONO = "'JetBrains Mono', monospace";
const SANS = "'Outfit', sans-serif";

function shareUrl(id: string): string {
  return `${window.location.origin}/s/${id}`;
}

export default function ShareModal({ topic, messages, roster, roomId, onClose }: ShareModalProps) {
  const [msgCount, setMsgCount] = useState<20 | 50 | "all">("all");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [links, setLinks] = useState<ShareLink[]>([]);

  const subset = msgCount === "all" ? messages : messages.slice(-msgCount);

  useEffect(() => {
    let live = true;
    fetch("/api/share")
      .then((r) => (r.ok ? r.json() : { shares: [] }))
      .then((d) => live && setLinks(d.shares ?? []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  async function handleCreate() {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId: roomId ?? null, snapshot: buildSnapshot(topic, subset, roster) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not create the link");

      setCreated(data.id);
      setLinks((prev) => [
        { id: data.id, title: topic?.title ?? "", messageCount: subset.length, views: 0, createdAt: new Date().toISOString() },
        ...prev,
      ]);
      navigator.clipboard.writeText(shareUrl(data.id)).then(
        () => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        },
        () => {} // Clipboard denied — the link is on screen to copy by hand.
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the link");
    } finally {
      setCreating(false);
    }
  }

  function handleCopy() {
    if (!created) return;
    navigator.clipboard.writeText(shareUrl(created)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  async function handleRevoke(id: string) {
    // Dropped from the list first; a failed delete puts it back.
    const previous = links;
    setLinks((prev) => prev.filter((l) => l.id !== id));
    if (created === id) setCreated(null);

    const res = await fetch(`/api/share/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res || !res.ok) {
      setLinks(previous);
      setError("Could not revoke that link");
    }
  }

  const agentIds = [...new Set(subset.filter((m) => !["__user__", "__system__"].includes(m.agentId)).map((m) => m.agentId))];
  const agents = agentIds.map((id) => roster.find((a) => a.id === id)).filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(8px)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full max-w-md rounded-2xl overflow-hidden flex flex-col"
        style={{ background: "var(--card)", border: "1px solid var(--border)", boxShadow: "0 0 60px rgba(0,0,0,0.5)", maxHeight: "min(90vh, calc(100dvh - 2rem))" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b flex-shrink-0" style={{ borderColor: "var(--border)" }}>
          <div>
            <h2 className="text-base font-bold" style={{ fontFamily: "'Fraunces', serif", color: "var(--foreground)" }}>
              Share Debate
            </h2>
            <p className="text-sm mt-0.5" style={{ color: "var(--muted-foreground)", fontFamily: SANS }}>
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

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Topic preview */}
          {topic && (
            <div className="rounded-xl px-4 py-3" style={{ background: "var(--muted)", border: "1px solid var(--border)" }}>
              <div className="text-sm mb-1" style={{ color: "var(--muted-foreground)", fontFamily: MONO, fontSize: 11 }}>
                TOPIC
              </div>
              <div className="text-base font-medium break-words" style={{ color: "var(--foreground)", fontFamily: "'Fraunces', serif", fontStyle: "italic" }}>
                {topic.title}
              </div>
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                {agents.map((a) => a && (
                  <span key={a.id} className="text-sm flex items-center gap-1 rounded-full px-2 py-0.5" style={{ background: `${a.color}18`, color: a.color, fontFamily: SANS }}>
                    {a.emoji} {a.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Message range */}
          <div>
            <div className="text-sm mb-2" style={{ color: "var(--muted-foreground)", fontFamily: MONO, fontSize: 12 }}>
              INCLUDE MESSAGES
            </div>
            <div className="flex gap-2">
              {([20, 50, "all"] as const).map((v) => {
                const label = v === "all" ? `All (${messages.length})` : `Last ${v}`;
                const available = v === "all" || messages.length >= v;
                return (
                  <button
                    key={v}
                    // Changing the range invalidates a link already made from
                    // the old one, so the created link is cleared with it.
                    onClick={() => { if (available) { setMsgCount(v); setCreated(null); } }}
                    disabled={!available}
                    className="rounded-lg px-3 py-1.5 text-sm transition-all"
                    style={{
                      background: msgCount === v ? "var(--primary)" : "var(--muted)",
                      color: msgCount === v ? "#fff" : available ? "var(--foreground)" : "var(--muted-foreground)",
                      border: "1px solid var(--border)",
                      cursor: available ? "pointer" : "not-allowed",
                      fontFamily: SANS,
                      opacity: available ? 1 : 0.4,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="text-sm mt-1.5" style={{ color: "var(--muted-foreground)", fontFamily: MONO, fontSize: 11 }}>
              {subset.length} messages in this snapshot
            </p>
          </div>

          {/* Link */}
          <div>
            <div className="text-sm mb-2" style={{ color: "var(--muted-foreground)", fontFamily: MONO, fontSize: 12 }}>
              SHARE LINK
            </div>
            {created ? (
              <div className="flex gap-2">
                <div
                  className="flex-1 rounded-xl px-3 py-2 text-sm truncate"
                  style={{ background: "var(--muted)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: MONO, fontSize: 12 }}
                >
                  {shareUrl(created)}
                </div>
                <button
                  onClick={handleCopy}
                  className="rounded-xl px-4 py-2 text-sm font-medium transition-all flex-shrink-0"
                  style={{
                    background: copied ? "#10b98122" : "var(--primary)",
                    color: copied ? "#10b981" : "#fff",
                    border: copied ? "1px solid #10b98140" : "none",
                    cursor: "pointer",
                    fontFamily: SANS,
                  }}
                >
                  {copied ? "✓ Copied" : "Copy"}
                </button>
              </div>
            ) : (
              <button
                onClick={handleCreate}
                disabled={creating || subset.length === 0}
                className="w-full rounded-xl px-4 py-2.5 text-sm font-medium transition-all"
                style={{
                  background: "var(--primary)",
                  color: "#fff",
                  border: "none",
                  cursor: creating || subset.length === 0 ? "not-allowed" : "pointer",
                  fontFamily: SANS,
                  opacity: creating || subset.length === 0 ? 0.6 : 1,
                }}
              >
                {creating ? "Creating…" : subset.length === 0 ? "Nothing to share yet" : "Create short link"}
              </button>
            )}
            {error && (
              <p className="text-sm mt-2" style={{ color: "#f87171", fontFamily: SANS }}>
                {error}
              </p>
            )}
          </div>

          {/* Existing links */}
          {links.length > 0 && (
            <div>
              <div className="text-sm mb-2" style={{ color: "var(--muted-foreground)", fontFamily: MONO, fontSize: 12 }}>
                YOUR LINKS ({links.length})
              </div>
              <div className="space-y-1.5">
                {links.map((link) => (
                  <div
                    key={link.id}
                    className="flex items-center gap-2 rounded-lg px-3 py-2"
                    style={{ background: "var(--muted)", border: "1px solid var(--border)" }}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="truncate text-sm" style={{ color: "var(--foreground)", fontFamily: SANS }}>
                        {link.title || "Untitled debate"}
                      </div>
                      <div style={{ color: "var(--muted-foreground)", fontFamily: MONO, fontSize: 11 }}>
                        /s/{link.id} · {link.messageCount} msgs · {link.views} views
                      </div>
                    </div>
                    <button
                      onClick={() => handleRevoke(link.id)}
                      className="rounded-lg px-2 py-1 text-sm flex-shrink-0 transition-colors hover:bg-white/10"
                      style={{ background: "transparent", border: "1px solid var(--border)", color: "var(--muted-foreground)", cursor: "pointer", fontFamily: SANS }}
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-sm" style={{ color: "var(--muted-foreground)", fontFamily: SANS }}>
            🔗 The link holds a frozen copy of this transcript, stored on your account. Later messages
            won&apos;t appear in it. Anyone with the link can read it until you revoke it.
          </p>
        </div>
      </div>
    </div>
  );
}

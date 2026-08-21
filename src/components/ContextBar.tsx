"use client";

import { estimateTokens } from "../store/providers";
import { Message } from "./MessageBubble";

const DEFAULT_LIMIT = 128000;

interface ContextBarProps {
  messages: Message[];
  contextLimit: number;
  autoCompact: boolean;
  onToggleAutoCompact: () => void;
  onCompactNow: () => void;
}

export default function ContextBar({
  messages,
  contextLimit,
  autoCompact,
  onToggleAutoCompact,
  onCompactNow,
}: ContextBarProps) {
  const usedTokens = messages.reduce(
    (sum, m) => sum + estimateTokens(m.text),
    0
  );
  const pct = Math.min((usedTokens / contextLimit) * 100, 100);
  const remaining = contextLimit - usedTokens;
  const isWarning = pct > 70;
  const isDanger = pct > 90;

  const color = isDanger ? "#f43f5e" : isWarning ? "#f59e0b" : "#10b981";

  if (messages.length === 0) return null;

  return (
    <div
      className="flex items-center gap-2 px-3 py-2 border-b sm:gap-3 sm:px-4"
      style={{
        borderColor: "var(--border)",
        background: isDanger ? "#f43f5e08" : isWarning ? "#f59e0b08" : "transparent",
      }}
    >
      {/* Label */}
      <span
        className="text-sm flex-shrink-0"
        style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
      >
        CTX
      </span>

      {/* Bar */}
      <div className="flex-1 rounded-full overflow-hidden" style={{ height: 4, background: "var(--border)" }}>
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>

      {/* Token count — the bar carries the signal on narrow screens, so the
          exact figures only appear once there is room for them. */}
      <span
        className="hidden text-sm flex-shrink-0 tabular-nums sm:inline"
        style={{ color, fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
      >
        ~{formatTokens(usedTokens)} / {formatTokens(contextLimit)}
      </span>

      {/* Remaining */}
      <span
        className="hidden text-sm flex-shrink-0 md:inline"
        style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
      >
        {formatTokens(remaining)} left
      </span>

      {/* Auto-compact toggle */}
      <button
        onClick={onToggleAutoCompact}
        aria-label="Toggle auto-compaction"
        aria-pressed={autoCompact}
        className="flex items-center gap-1 rounded px-2 py-0.5 text-sm flex-shrink-0 transition-all"
        style={{
          background: autoCompact ? "#06b6d422" : "var(--muted)",
          color: autoCompact ? "#06b6d4" : "var(--muted-foreground)",
          border: autoCompact ? "1px solid #06b6d440" : "1px solid var(--border)",
          cursor: "pointer",
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: 11,
        }}
      >
        ⚡<span className="hidden sm:inline">auto</span>
      </button>

      {/* Compact now */}
      {(isWarning || messages.length > 20) && (
        <button
          onClick={onCompactNow}
          aria-label="Compact context now"
          className="flex items-center gap-1 rounded px-2 py-0.5 text-sm flex-shrink-0 transition-all hover:opacity-80"
          style={{
            background: isDanger ? "#f43f5e22" : "#f59e0b22",
            color: isDanger ? "#f43f5e" : "#f59e0b",
            border: `1px solid ${isDanger ? "#f43f5e40" : "#f59e0b40"}`,
            cursor: "pointer",
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: 11,
          }}
          title="Summarize oldest messages to free context"
        >
          {isDanger ? "⚠" : "✂"}
          <span className="hidden sm:inline">{isDanger ? "compact now" : "compact"}</span>
        </button>
      )}
    </div>
  );
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1000) return (n / 1000).toFixed(1) + "k";
  return String(n);
}

/* Context window compaction logic */

export interface CompactionPlan {
  summary: string;
  /** Ids of the messages the summary stands in for. */
  supersededIds: string[];
  recent: Message[];
}

/**
 * Works out what a compaction would do without performing it, so the caller
 * can record the summary and mark the superseded rows in one transaction.
 */
export function planCompaction(messages: Message[], keepRecent = 20): CompactionPlan | null {
  if (messages.length <= keepRecent) return null;

  const toSummarize = messages.slice(0, messages.length - keepRecent);
  const recent = messages.slice(messages.length - keepRecent);

  return {
    summary: buildSummary(toSummarize),
    supersededIds: toSummarize.map((m) => m.id),
    recent,
  };
}

export function compactMessages(messages: Message[], keepRecent = 20): Message[] {
  const plan = planCompaction(messages, keepRecent);
  if (!plan) return messages;

  const summaryMsg: Message = {
    id: `compact-${Date.now()}`,
    agentId: "__system__",
    text: plan.summary,
    timestamp: new Date(),
    reactions: {},
    isPinned: false,
    isStreaming: false,
  };

  return [summaryMsg, ...plan.recent];
}

function buildSummary(messages: Message[]): string {
  const agentCounts: Record<string, number> = {};
  const snippets: string[] = [];

  messages.forEach((m) => {
    if (m.agentId === "__user__" || m.agentId === "__system__") return;
    agentCounts[m.agentId] = (agentCounts[m.agentId] || 0) + 1;
    if (snippets.length < 3) snippets.push(`${m.agentId}: "${m.text.slice(0, 60)}…"`);
  });

  const agentList = Object.entries(agentCounts)
    .map(([id, c]) => `${id} (${c} msgs)`)
    .join(", ");

  return `📋 [Context compacted — ${messages.length} earlier messages summarized]\n\nParticipants: ${agentList}\n\nKey points from earlier:\n${snippets.map((s, i) => `${i + 1}. ${s}`).join("\n")}`;
}

export { DEFAULT_LIMIT };

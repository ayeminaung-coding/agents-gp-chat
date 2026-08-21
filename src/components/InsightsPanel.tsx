"use client";

import { Agent } from "../data/agents";
import { Message } from "./MessageBubble";

interface InsightsPanelProps {
  agents: Agent[];
  scores: Record<string, number>;
  messages: Message[];
  pinnedMessages: Message[];
  /** Live provider/model wiring per agent, keyed by agent id. */
  agentModels: Record<string, { model: string; provider: string; ready: boolean }>;
  topic: string;
  isRunning: boolean;
  onExport: () => void;
  onClearChat: () => void;
  onCollapse: () => void;
}

export default function InsightsPanel({
  agents,
  scores,
  messages,
  pinnedMessages,
  agentModels,
  topic,
  isRunning,
  onExport,
  onClearChat,
  onCollapse,
}: InsightsPanelProps) {
  const totalMessages = messages.length;
  const maxScore = Math.max(...agents.map((a) => scores[a.id] || 0), 1);
  const leader = agents.reduce((best, a) =>
    (scores[a.id] || 0) > (scores[best.id] || 0) ? a : best
  );

  const wordCount = messages.reduce((sum, m) => sum + m.text.split(" ").length, 0);
  const avgWordsPerMsg = totalMessages > 0 ? Math.round(wordCount / totalMessages) : 0;

  return (
    <aside
      // Fills its drawer below lg; pins to its docked width from lg up.
      className="flex w-full flex-col border-l overflow-y-auto lg:w-[272px] lg:min-w-[272px] lg:flex-shrink-0"
      style={{
        background: "var(--card)",
        borderColor: "var(--border)",
      }}
    >
      {/* Stats bar */}
      <div
        className="px-4 py-4 border-b"
        style={{ borderColor: "var(--border)" }}
      >
        <div className="flex items-center justify-between mb-3">
          <div
            className="text-sm font-semibold uppercase tracking-widest"
            style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
          >
            Session Stats
          </div>
          <button
            onClick={onCollapse}
            title="Hide insights panel"
            className="flex items-center justify-center rounded transition-all hover:bg-white/10"
            style={{ width: 26, height: 26, background: "transparent", border: "none", cursor: "pointer", color: "var(--muted-foreground)", fontSize: 15 }}
          >
            ▶
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[
            { label: "Messages", value: totalMessages },
            { label: "Avg Words", value: avgWordsPerMsg },
            { label: "Agents", value: agents.length },
            { label: "Pinned", value: pinnedMessages.length },
          ].map(({ label, value }) => (
            <div
              key={label}
              className="rounded-lg px-3 py-2"
              style={{ background: "var(--muted)" }}
            >
              <div
                className="text-lg font-bold leading-none"
                style={{ color: "var(--foreground)", fontFamily: "'Fraunces', serif" }}
              >
                {value}
              </div>
              <div
                className="text-sm mt-0.5"
                style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
              >
                {label}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Debate Scores */}
      <div
        className="px-4 py-4 border-b"
        style={{ borderColor: "var(--border)" }}
      >
        <div
          className="text-sm font-semibold uppercase tracking-widest mb-3"
          style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
        >
          Debate Scores
        </div>
        {agents
          .slice()
          .sort((a, b) => (scores[b.id] || 0) - (scores[a.id] || 0))
          .map((agent, i) => {
            const score = scores[agent.id] || 0;
            // Clamped: ❌ can take a score negative, and a negative width is
            // invalid CSS, which makes the bar fall back to full — showing the
            // worst-scoring agent with the longest bar.
            const pct = Math.max(0, maxScore > 0 ? (score / maxScore) * 100 : 0);
            return (
              <div key={agent.id} className="mb-2.5">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5">
                    <span style={{ fontSize: 14 }}>{agent.emoji}</span>
                    <span
                      className="text-sm font-medium"
                      style={{ color: i === 0 && score > 0 ? agent.color : "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
                    >
                      {agent.name}
                    </span>
                    {i === 0 && score > 0 && (
                      <span className="text-sm">👑</span>
                    )}
                  </div>
                  <span
                    className="text-sm font-bold"
                    style={{ color: agent.color, fontFamily: "'JetBrains Mono', monospace" }}
                  >
                    {score}
                  </span>
                </div>
                <div
                  className="rounded-full overflow-hidden"
                  style={{ height: 3, background: "var(--border)" }}
                >
                  <div
                    className="h-full rounded-full bar-fill transition-all duration-500"
                    style={{ width: `${pct}%`, background: agent.color }}
                  />
                </div>
              </div>
            );
          })}
        {totalMessages > 0 && (
          <div
            className="mt-2 rounded-lg px-3 py-2 text-sm"
            style={{ background: `${leader.color}15`, border: `1px solid ${leader.color}25` }}
          >
            <span style={{ color: "var(--muted-foreground)" }}>Leading: </span>
            <span style={{ color: leader.color, fontFamily: "'Outfit', sans-serif" }}>
              {leader.name}
            </span>
          </div>
        )}
      </div>

      {/* Pinned Messages */}
      {pinnedMessages.length > 0 && (
        <div
          className="px-4 py-4 border-b"
          style={{ borderColor: "var(--border)" }}
        >
          <div
            className="text-sm font-semibold uppercase tracking-widest mb-3 flex items-center gap-1"
            style={{ color: "#f59e0b", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
          >
            📌 Pinned
          </div>
          <div className="space-y-2">
            {pinnedMessages.slice(0, 3).map((msg) => {
              const agent = agents.find((a) => a.id === msg.agentId);
              return (
                <div
                  key={msg.id}
                  className="rounded-lg px-2.5 py-2"
                  style={{ background: "var(--muted)", borderLeft: `2px solid ${agent?.color || "var(--border)"}` }}
                >
                  <div
                    className="text-sm font-medium mb-0.5"
                    style={{ color: agent?.color, fontFamily: "'Outfit', sans-serif" }}
                  >
                    {agent?.name}
                  </div>
                  <div
                    className="text-sm leading-relaxed line-clamp-2"
                    style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}
                  >
                    {msg.text.slice(0, 100)}…
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Live model wiring */}
      <div className="px-4 py-4 flex-1">
        <div
          className="text-sm font-semibold uppercase tracking-widest mb-3"
          style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
        >
          Models In Play
        </div>
        <div className="space-y-1.5">
          {agents.map((agent) => {
            const wiring = agentModels[agent.id];
            if (!wiring) return null;
            return (
              <div
                key={agent.id}
                className="flex items-start gap-2.5 rounded-lg px-3 py-2.5"
                style={{ border: "1px solid var(--border)", opacity: wiring.ready ? 1 : 0.55 }}
              >
                <span style={{ fontSize: 15, marginTop: 1 }}>{agent.emoji}</span>
                <div className="min-w-0">
                  <div
                    className="text-sm font-medium truncate"
                    style={{ color: agent.color, fontFamily: "'Outfit', sans-serif" }}
                  >
                    {agent.name}
                  </div>
                  <div
                    className="text-sm truncate"
                    style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
                    title={`${wiring.provider} · ${wiring.model}`}
                  >
                    {wiring.model}
                  </div>
                </div>
                <div
                  className="ml-auto text-sm rounded px-1.5 py-0.5 flex-shrink-0"
                  style={{
                    background: wiring.ready ? "#10b98118" : "var(--muted)",
                    color: wiring.ready ? "#10b981" : "var(--muted-foreground)",
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: 11,
                  }}
                  title={wiring.ready ? "Provider is configured" : "Add an API key in Settings \u203a Providers"}
                >
                  {wiring.ready ? "live" : "no key"}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Actions */}
      <div
        className="px-4 py-4 border-t space-y-2"
        style={{ borderColor: "var(--border)" }}
      >
        <button
          onClick={onExport}
          className="w-full rounded-lg py-2 text-sm font-medium transition-all hover:opacity-80"
          style={{
            background: "var(--primary)",
            color: "#fff",
            border: "none",
            cursor: "pointer",
            fontFamily: "'Outfit', sans-serif",
          }}
        >
          Export Transcript
        </button>
        <button
          onClick={onClearChat}
          className="w-full rounded-lg py-2 text-sm font-medium transition-all hover:opacity-80"
          style={{
            background: "transparent",
            color: "var(--muted-foreground)",
            border: "1px solid var(--border)",
            cursor: "pointer",
            fontFamily: "'Outfit', sans-serif",
          }}
        >
          Clear Chat
        </button>
      </div>
    </aside>
  );
}

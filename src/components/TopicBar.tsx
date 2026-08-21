"use client";

import { useState, useRef, useEffect } from "react";
import { Topic, RANDOM_TOPICS, getRandomTopic } from "../data/topics";

export interface PanelVisibility {
  rooms: boolean;
  agents: boolean;
  insights: boolean;
}

interface TopicBarProps {
  currentTopic: Topic | null;
  isRunning: boolean;
  onStart: (topic: Topic) => void;
  onStop: () => void;
  onNewTopic: () => void;
  onShare: () => void;
  panels: PanelVisibility;
  onTogglePanel: (key: keyof PanelVisibility) => void;
  hasMessages: boolean;
}

export default function TopicBar({ currentTopic, isRunning, onStart, onStop, onNewTopic, onShare, panels, onTogglePanel, hasMessages }: TopicBarProps) {
  const [showPicker, setShowPicker] = useState(false);
  const [customTopic, setCustomTopic] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const barRef = useRef<HTMLDivElement>(null);

  // A dropdown that only its own toggle can dismiss traps the user: clicking
  // anywhere else, or pressing Escape, should close it too.
  useEffect(() => {
    if (!showPicker) return;
    function onPointerDown(e: PointerEvent) {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setShowPicker(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setShowPicker(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showPicker]);

  const filteredTopics =
    selectedCategory === "All"
      ? RANDOM_TOPICS
      : RANDOM_TOPICS.filter((t) => t.category === selectedCategory);

  function handleCustomSubmit() {
    if (!customTopic.trim()) return;
    const topic: Topic = {
      id: "custom-" + Date.now(),
      title: customTopic.trim(),
      category: "Custom",
      prompt: customTopic.trim(),
    };
    setCustomTopic("");
    setShowPicker(false);
    onStart(topic);
  }

  function handleTopicSelect(topic: Topic) {
    setShowPicker(false);
    onStart(topic);
  }

  function handleRandom() {
    setShowPicker(false);
    onStart(getRandomTopic());
  }

  return (
    <div className="relative" ref={barRef}>
      {/* Main bar */}
      <div
        className="flex items-center gap-2 px-3 py-2.5 border-b sm:gap-3 sm:px-4 sm:py-3"
        style={{
          background: "var(--card)",
          borderColor: "var(--border)",
          minHeight: 58,
        }}
      >
        {/* Topic display */}
        <div className="flex-1 min-w-0">
          {currentTopic ? (
            <div className="flex items-center gap-2 min-w-0 sm:flex-wrap">
              <span
                className="hidden text-sm px-2 py-0.5 rounded-full sm:inline"
                style={{
                  background: "var(--primary)",
                  color: "#fff",
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 11,
                }}
              >
                {currentTopic.category}
              </span>
              <span
                className="text-base font-semibold truncate"
                style={{ color: "var(--foreground)", fontFamily: "'Fraunces', serif", fontStyle: "italic" }}
              >
                {currentTopic.title}
              </span>
              {isRunning && (
                <div className="flex items-center gap-1.5">
                  <div
                    className="rounded-full status-active"
                    style={{ width: 6, height: 6, background: "#10b981" }}
                  />
                  <span
                    className="hidden text-sm sm:inline"
                    style={{ color: "#10b981", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}
                  >
                    LIVE
                  </span>
                </div>
              )}
            </div>
          ) : (
            <span
              className="block truncate text-base"
              style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}
            >
              <span className="hidden sm:inline">No topic selected — pick one to start the debate</span>
              <span className="sm:hidden">No topic selected</span>
            </span>
          )}
        </div>

        {/* Controls */}
        <div className="flex items-center gap-1 flex-shrink-0 sm:gap-2">
          {isRunning ? (
            <button
              onClick={onStop}
              aria-label="Stop debate"
              className="flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-all hover:opacity-80 sm:px-3"
              style={{
                background: "#f43f5e22",
                color: "#f43f5e",
                border: "1px solid #f43f5e40",
                cursor: "pointer",
                fontFamily: "'Outfit', sans-serif",
                minHeight: 34,
              }}
            >
              ⏹<span className="hidden sm:inline">Stop</span>
            </button>
          ) : (
            currentTopic && (
              <button
                onClick={() => onStart(currentTopic)}
                aria-label="Resume debate"
                className="flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-all hover:opacity-80 sm:px-3"
                style={{
                  background: "#10b98122",
                  color: "#10b981",
                  border: "1px solid #10b98140",
                  cursor: "pointer",
                  fontFamily: "'Outfit', sans-serif",
                  minHeight: 34,
                }}
              >
                ▶<span className="hidden sm:inline">Resume</span>
              </button>
            )
          )}

          <button
            onClick={handleRandom}
            aria-label="Pick a random topic"
            className="flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-all hover:opacity-80 sm:px-3"
            style={{
              background: "var(--accent)",
              color: "#fff",
              border: "none",
              cursor: "pointer",
              fontFamily: "'Outfit', sans-serif",
              minHeight: 34,
            }}
          >
            🎲<span className="hidden sm:inline">Random</span>
          </button>

          <button
            onClick={() => setShowPicker(!showPicker)}
            aria-label="Choose a topic"
            aria-expanded={showPicker}
            className="flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-all sm:px-3"
            style={{
              background: showPicker ? "var(--primary)" : "var(--muted)",
              color: showPicker ? "#fff" : "var(--foreground)",
              border: "1px solid var(--border)",
              cursor: "pointer",
              fontFamily: "'Outfit', sans-serif",
              minHeight: 34,
            }}
          >
            📋<span className="hidden sm:inline">Topics</span>
          </button>

          {/* Divider */}
          <div className="hidden sm:block" style={{ width: 1, height: 18, background: "var(--border)", flexShrink: 0 }} />

          {/* Share — icon only */}
          {hasMessages && (
            <button
              // This button is inside barRef, so the outside-pointerdown
              // handler never fires for it and the picker would stay open
              // underneath the modal.
              onClick={() => { setShowPicker(false); onShare(); }}
              title="Share chat history"
              aria-label="Share chat history"
              className="flex flex-shrink-0 items-center justify-center rounded-lg transition-all hover:bg-white/10"
              style={{ width: 34, height: 34, background: "transparent", border: "1px solid var(--border)", cursor: "pointer", fontSize: 17 }}
            >
              🔗
            </button>
          )}

          {/* Panel toggles — icon pills */}
          <div className="flex items-center gap-0.5 rounded-lg p-0.5" style={{ background: "var(--muted)", border: "1px solid var(--border)" }}>
            {([
              ["rooms", "⬛", "Rooms panel"],
              ["agents", "⬛", "Agents panel"],
              ["insights", "⬛", "Insights panel"],
            ] as [keyof PanelVisibility, string, string][]).map(([key, , label], i) => {
              const icons = ["🗂", "🤖", "📊"];
              return (
                <button
                  key={key}
                  onClick={() => onTogglePanel(key)}
                  title={`${panels[key] ? "Hide" : "Show"} ${label}`}
                  aria-label={`${panels[key] ? "Hide" : "Show"} ${label}`}
                  aria-pressed={panels[key]}
                  // Roomier hit area on touch, original size once there is a pointer.
                  className="h-8 w-8 rounded-md flex items-center justify-center transition-all sm:h-[30px] sm:w-[30px]"
                  style={{
                    background: panels[key] ? "var(--card)" : "transparent",
                    border: "none",
                    cursor: "pointer",
                    fontSize: 16,
                    opacity: panels[key] ? 1 : 0.35,
                    transition: "opacity 0.15s, background 0.15s",
                  }}
                >
                  {icons[i]}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Topic picker dropdown */}
      {showPicker && (
        <div
          className="absolute top-full right-0 left-2 z-[var(--z-dropdown)] rounded-xl shadow-2xl overflow-hidden sm:left-auto sm:w-[480px]"
          style={{
            // Never wider than the viewport, never wider than it needs to be.
            maxWidth: "calc(100vw - 1rem)",
            background: "var(--card)",
            border: "1px solid var(--border)",
            marginTop: 4,
          }}
        >
          {/* Custom input */}
          <div className="px-4 py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <div
              className="text-sm font-semibold mb-2 uppercase tracking-widest"
              style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
            >
              Custom Topic
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCustomSubmit()}
                placeholder="Enter your own debate topic..."
                className="flex-1 min-w-0 rounded-lg px-3 py-2 text-base outline-none"
                style={{
                  background: "var(--muted)",
                  border: "1px solid var(--border)",
                  color: "var(--foreground)",
                  fontFamily: "'Outfit', sans-serif",
                  fontSize: 16,
                }}
              />
              <button
                onClick={handleCustomSubmit}
                disabled={!customTopic.trim()}
                className="rounded-lg px-3 py-2 text-sm font-medium transition-all"
                style={{
                  background: customTopic.trim() ? "var(--primary)" : "var(--muted)",
                  color: customTopic.trim() ? "#fff" : "var(--muted-foreground)",
                  border: "none",
                  cursor: customTopic.trim() ? "pointer" : "not-allowed",
                  fontFamily: "'Outfit', sans-serif",
                }}
              >
                Start
              </button>
            </div>
          </div>

          {/* Category filter */}
          <div
            className="flex gap-1 px-4 py-2 overflow-x-auto scrollbar-hide border-b"
            style={{ borderColor: "var(--border)" }}
          >
            {["All", "AI & Future", "Philosophy", "Science", "Society", "Economics"].map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className="flex-shrink-0 rounded-full px-2.5 py-1 text-sm transition-all"
                style={{
                  background: selectedCategory === cat ? "var(--primary)" : "var(--muted)",
                  color: selectedCategory === cat ? "#fff" : "var(--muted-foreground)",
                  border: "none",
                  cursor: "pointer",
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 12,
                }}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Topic list */}
          <div className="max-h-[50vh] overflow-y-auto sm:max-h-64">
            {filteredTopics.map((topic) => (
              <button
                key={topic.id}
                onClick={() => handleTopicSelect(topic)}
                className="w-full text-left px-4 py-3 hover:bg-white/5 transition-colors border-b last:border-b-0"
                style={{ borderColor: "var(--border)", cursor: "pointer", background: "transparent" }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div
                      className="text-base font-medium"
                      style={{ color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
                    >
                      {topic.title}
                    </div>
                    <div
                      className="text-sm mt-0.5 line-clamp-1"
                      style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}
                    >
                      {topic.prompt}
                    </div>
                  </div>
                  <span
                    className="hidden flex-shrink-0 text-sm px-2 py-0.5 rounded-full sm:inline-block"
                    style={{
                      background: "var(--muted)",
                      color: "var(--muted-foreground)",
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: 11,
                    }}
                  >
                    {topic.category}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

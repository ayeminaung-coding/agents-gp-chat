"use client";

import { useState } from "react";
import { Room } from "../App";
import { User } from "../store/auth";
import { useHasHover } from "../hooks/useBreakpoint";

interface RoomsPanelProps {
  rooms: Room[];
  activeRoomId: string | null;
  onSelectRoom: (id: string) => void;
  onCreateRoom: () => void;
  onDeleteRoom: (id: string) => void;
  onStopRoom: (id: string) => void;
  onResumeRoom: (room: Room) => void;
  user: User;
  onOpenSettings: () => void;
  onCollapse: () => void;
}

export default function RoomsPanel({
  rooms,
  activeRoomId,
  onSelectRoom,
  onCreateRoom,
  onDeleteRoom,
  onStopRoom,
  onResumeRoom,
  user,
  onOpenSettings,
  onCollapse,
}: RoomsPanelProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const hasHover = useHasHover();

  const liveCount = rooms.filter((r) => r.isRunning).length;

  // A stray tap on the bin should not leave a live Confirm button behind.
  function askDelete(roomId: string) {
    setConfirmDelete(roomId);
    window.setTimeout(() => {
      setConfirmDelete((current) => (current === roomId ? null : current));
    }, 4000);
  }

  return (
    <aside
      // Fills its drawer below lg; pins to its docked width from lg up.
      className="flex w-full flex-col border-r overflow-hidden lg:w-[220px] lg:min-w-[220px] lg:flex-shrink-0"
      style={{ background: "var(--background)", borderColor: "var(--border)" }}
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-4 border-b" style={{ borderColor: "var(--border)" }}>
        <div className="flex-1 min-w-0">
          <div className="text-base font-semibold" style={{ fontFamily: "'Outfit', sans-serif", color: "var(--foreground)" }}>
            Debate Rooms
          </div>
          <div className="text-sm mt-0.5 flex items-center gap-1.5" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
            {liveCount > 0 && (
              <span className="flex items-center gap-1">
                <span className="rounded-full status-active" style={{ display: "inline-block", width: 5, height: 5, background: "#10b981" }} />
                {liveCount} live ·{" "}
              </span>
            )}
            {rooms.length} room{rooms.length !== 1 ? "s" : ""}
          </div>
        </div>
        <button
          onClick={onCreateRoom}
          title="New room"
          className="flex items-center justify-center rounded-lg transition-all hover:opacity-80"
          style={{ width: 30, height: 30, background: "var(--primary)", color: "#fff", border: "none", cursor: "pointer", fontSize: 18, fontWeight: 600 }}
        >
          +
        </button>
        <button
          onClick={onCollapse}
          title="Hide rooms panel"
          className="flex items-center justify-center rounded-lg transition-all hover:bg-white/10"
          style={{ width: 28, height: 28, background: "transparent", border: "none", cursor: "pointer", color: "var(--muted-foreground)", fontSize: 15 }}
        >
          ◀
        </button>
      </div>

      {/* Room list */}
      <div className="flex-1 overflow-y-auto py-2">
        {rooms.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
            <div className="text-3xl mb-3">🗂️</div>
            <p className="text-sm leading-relaxed" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
              No rooms yet. Hit + to create your first debate room.
            </p>
          </div>
        )}

        {rooms.map((room) => {
          const isActive = room.id === activeRoomId;
          const isHovered = hoveredId === room.id;
          const isConfirming = confirmDelete === room.id;
          const msgCount = room.messages.filter((m) => m.agentId !== "__user__").length;
          const timeAgo = formatTimeAgo(room.createdAt);

          return (
            <div
              key={room.id}
              className="mx-2 mb-1 rounded-lg overflow-hidden transition-all duration-150"
              style={{
                background: isActive ? "var(--muted)" : "transparent",
                border: isActive ? "1px solid var(--border)" : "1px solid transparent",
              }}
              onMouseEnter={() => setHoveredId(room.id)}
              onMouseLeave={() => { setHoveredId(null); setConfirmDelete(null); }}
            >
              <button
                onClick={() => onSelectRoom(room.id)}
                className="w-full text-left px-3 py-2.5 transition-colors"
                style={{ background: "transparent", border: "none", cursor: "pointer" }}
              >
                {/* Title row */}
                <div className="flex items-start justify-between gap-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {room.isRunning && (
                      <span
                        className="rounded-full flex-shrink-0 status-active"
                        style={{ width: 6, height: 6, background: "#10b981", display: "inline-block" }}
                      />
                    )}
                    <span
                      className="text-sm font-medium leading-snug line-clamp-2"
                      style={{
                        color: room.topic ? (isActive ? "var(--foreground)" : "var(--muted-foreground)") : "var(--muted-foreground)",
                        fontFamily: "'Outfit', sans-serif",
                        fontStyle: room.topic ? "normal" : "italic",
                      }}
                    >
                      {room.topic ? room.topic.title : "No topic yet"}
                    </span>
                  </div>
                  {room.unread > 0 && !isActive && (
                    <span
                      className="flex-shrink-0 rounded-full text-sm px-1.5 py-0.5"
                      style={{ background: "var(--primary)", color: "#fff", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
                    >
                      {room.unread}
                    </span>
                  )}
                </div>

                {/* Meta row */}
                <div className="flex items-center justify-between mt-1.5">
                  {room.topic && (
                    <span
                      className="text-sm px-1.5 py-0.5 rounded"
                      style={{ background: "var(--secondary)", color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
                    >
                      {room.topic.category}
                    </span>
                  )}
                  <span
                    className="text-sm"
                    style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
                  >
                    {msgCount} msg
                  </span>
                </div>

                <div
                  className="text-sm mt-1"
                  style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11, opacity: 0.7 }}
                >
                  {timeAgo}
                </div>
              </button>

              {/* Room controls — hover-revealed with a pointer, always visible
                  on touch where hover never fires. */}
              {(isHovered || isActive || !hasHover) && (
                <div
                  className="flex items-center gap-1 px-2 pb-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  {room.isRunning ? (
                    <button
                      onClick={() => onStopRoom(room.id)}
                      className="flex items-center gap-1 rounded px-2 py-0.5 text-sm transition-all hover:opacity-80"
                      style={{ background: "#f43f5e18", color: "#f43f5e", border: "1px solid #f43f5e30", cursor: "pointer", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
                    >
                      ⏹ Stop
                    </button>
                  ) : room.topic ? (
                    <button
                      onClick={() => onResumeRoom(room)}
                      className="flex items-center gap-1 rounded px-2 py-0.5 text-sm transition-all hover:opacity-80"
                      style={{ background: "#10b98118", color: "#10b981", border: "1px solid #10b98130", cursor: "pointer", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
                    >
                      ▶ Start
                    </button>
                  ) : (
                    <span
                      className="text-sm px-2 py-0.5 rounded"
                      style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11, fontStyle: "italic" }}
                    >
                      pick topic first
                    </span>
                  )}

                  {isConfirming ? (
                    <button
                      onClick={() => onDeleteRoom(room.id)}
                      className="flex items-center gap-1 rounded px-2 py-0.5 text-sm transition-all"
                      style={{ background: "#f43f5e", color: "#fff", border: "none", cursor: "pointer", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
                    >
                      Confirm
                    </button>
                  ) : (
                    <button
                      onClick={() => askDelete(room.id)}
                      className="flex items-center justify-center rounded px-1.5 py-0.5 text-sm transition-all hover:opacity-80"
                      style={{ background: "var(--secondary)", color: "var(--muted-foreground)", border: "1px solid var(--border)", cursor: "pointer", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}
                      title="Delete room"
                    >
                      🗑
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* User profile */}
      <div
        className="border-t"
        style={{ borderColor: "var(--border)" }}
      >
        <button
          onClick={onOpenSettings}
          className="w-full flex items-center gap-2.5 px-3 py-3 hover:bg-white/5 transition-colors"
          style={{ background: "transparent", border: "none", cursor: "pointer", textAlign: "left" }}
        >
          <div
            className="flex-shrink-0 flex items-center justify-center rounded-lg text-xl"
            style={{ width: 36, height: 36, background: "var(--muted)", border: "1px solid var(--border)" }}
          >
            {user.avatar}
          </div>
          <div className="flex-1 min-w-0">
            <div
              className="text-sm font-medium truncate"
              style={{ color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
            >
              {user.name}
            </div>
            <div
              className="text-sm truncate"
              style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
            >
              {user.plan.toUpperCase()} · Settings
            </div>
          </div>
          <span style={{ color: "var(--muted-foreground)", fontSize: 15 }}>⚙</span>
        </button>
      </div>

      {/* Bottom hint */}
      <div
        className="px-3 py-3 border-t text-sm text-center"
        style={{ borderColor: "var(--border)", color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
      >
        Rooms run independently
      </div>
    </aside>
  );
}

function formatTimeAgo(date: Date): string {
  const diff = Date.now() - date.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

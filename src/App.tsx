"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { AGENTS, Agent } from "./data/agents";
import { Topic } from "./data/topics";
import Sidebar from "./components/Sidebar";
import TopicBar, { PanelVisibility } from "./components/TopicBar";
import InsightsPanel from "./components/InsightsPanel";
import MessageBubble, { Message } from "./components/MessageBubble";
import RoomsPanel from "./components/RoomsPanel";
import AuthModal from "./components/AuthModal";
import SettingsModal from "./components/SettingsModal";
import ContextBar, { compactMessages, DEFAULT_LIMIT } from "./components/ContextBar";
import ShareModal, { encodeShare, decodeShare } from "./components/ShareModal";
import SharedView from "./components/SharedView";
import { getCurrentUser, logout, User } from "./store/auth";
import { estimateTokens, loadProviders, MODEL_CONTEXT_LIMITS, Provider } from "./store/providers";
import { AgentBinding, loadBindings } from "./store/agent-config";
import {
  computeScores,
  countMessages,
  fetchServerKeys,
  parseAddressee,
  resolveAgent,
  streamAgentTurn,
  SYSTEM_ID,
  USER_ID,
  type AgentEndpoint,
} from "./lib/debate";

let msgIdCounter = 0;
function newId() {
  return `msg-${++msgIdCounter}-${Date.now()}`;
}

/** Breathing room between turns so a live debate stays readable. */
const TURN_GAP_MIN = 900;
const TURN_GAP_MAX = 2400;

function randomDelay(min = TURN_GAP_MIN, max = TURN_GAP_MAX) {
  return Math.floor(Math.random() * (max - min) + min);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
}

export interface Room {
  id: string;
  topic: Topic | null;
  messages: Message[];
  isRunning: boolean;
  createdAt: Date;
  unread: number;
  contextLimit: number;
  autoCompact: boolean;
}

function emptyScores() {
  return Object.fromEntries(AGENTS.map((a) => [a.id, 0]));
}

function createRoom(topic: Topic | null = null): Room {
  return {
    id: `room-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    topic,
    messages: [],
    isRunning: false,
    createdAt: new Date(),
    unread: 0,
    contextLimit: DEFAULT_LIMIT,
    autoCompact: true,
  };
}

type SharedData = ReturnType<typeof decodeShare>;

export default function App() {
  // Browser-only state must be read after mount, never during render — reading
  // window/localStorage while rendering desyncs the server-prerendered HTML
  // from the first client render and triggers a hydration error.
  const [mounted, setMounted] = useState(false);
  const [sharedData, setSharedData] = useState<SharedData>(null);
  const [viewingShared, setViewingShared] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  // Provider credentials and per-agent model bindings, re-read whenever the
  // settings modal closes so edits take effect on the next turn.
  const [providers, setProviders] = useState<Provider[]>([]);
  const [bindings, setBindings] = useState<Record<string, AgentBinding>>({});
  const [serverKeys, setServerKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      const hash = window.location.hash;
      if (hash.startsWith("#share=")) {
        const decoded = decodeShare(hash.slice(7));
        setSharedData(decoded);
        setViewingShared(!!decoded);
      }
    } catch {
      /* malformed share payload — fall through to the normal app */
    }
    setUser(getCurrentUser());
    setProviders(loadProviders());
    setBindings(loadBindings());
    fetchServerKeys().then(setServerKeys);
    setMounted(true);
  }, []);

  const [showSettings, setShowSettings] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [panels, setPanels] = useState<PanelVisibility>({ rooms: true, agents: true, insights: true });

  const [rooms, setRooms] = useState<Room[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [typingAgents, setTypingAgents] = useState<Set<string>>(new Set());
  const [activeAgents, setActiveAgents] = useState<Set<string>>(
    new Set(AGENTS.map((a) => a.id))
  );
  const [userInput, setUserInput] = useState("");

  const chatEndRef = useRef<HTMLDivElement>(null);
  // One controller per room aborts that room's in-flight model call and the
  // pause between turns the moment the user stops it.
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  // The debate loop reads history between turns, long after the closure that
  // started it captured `rooms` — a ref keeps it looking at current state.
  const roomsRef = useRef<Room[]>([]);
  const configRef = useRef({ providers, bindings, serverKeys });

  const activeRoom = rooms.find((r) => r.id === activeRoomId) ?? null;

  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  useEffect(() => {
    configRef.current = { providers, bindings, serverKeys };
  }, [providers, bindings, serverKeys]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeRoom?.messages.length]);

  useEffect(() => {
    if (!activeRoomId) return;
    setRooms((prev) =>
      prev.map((r) => (r.id === activeRoomId ? { ...r, unread: 0 } : r))
    );
  }, [activeRoomId]);

  // Auto-compact when context is over 85%
  useEffect(() => {
    if (!activeRoom || !activeRoom.autoCompact) return;
    const used = activeRoom.messages.reduce((s, m) => s + estimateTokens(m.text), 0);
    if (used / activeRoom.contextLimit > 0.85) {
      handleCompactRoom(activeRoom.id);
    }
  }, [activeRoom?.messages.length]);

  // Abort every live request when the app unmounts.
  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      controllers.forEach((c) => c.abort());
      controllers.clear();
    };
  }, []);

  function isRunning(roomId: string) {
    return controllersRef.current.has(roomId);
  }

  function updateRoom(roomId: string, updater: (r: Room) => Room) {
    setRooms((prev) => prev.map((r) => (r.id === roomId ? updater(r) : r)));
  }

  function handleCompactRoom(roomId: string) {
    setRooms((prev) =>
      prev.map((r) => (r.id === roomId ? { ...r, messages: compactMessages(r.messages) } : r))
    );
  }

  function appendMessage(roomId: string, msg: Message) {
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id !== roomId) return r;
        const unread = activeRoomId === roomId ? 0 : r.unread + 1;
        return { ...r, messages: [...r.messages, msg], unread };
      })
    );
  }

  function patchMessage(roomId: string, msgId: string, patch: Partial<Message>) {
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id !== roomId) return r;
        return {
          ...r,
          messages: r.messages.map((m) => (m.id === msgId ? { ...m, ...patch } : m)),
        };
      })
    );
  }

  function postSystemMessage(roomId: string, text: string) {
    appendMessage(roomId, {
      id: newId(),
      agentId: SYSTEM_ID,
      text,
      timestamp: new Date(),
      reactions: {},
      isPinned: false,
    });
  }

  function setTyping(agentId: string, on: boolean) {
    setTypingAgents((prev) => {
      const next = new Set(prev);
      if (on) next.add(agentId);
      else next.delete(agentId);
      return next;
    });
  }

  /**
   * Runs one agent's turn against its live provider, writing tokens into the
   * message as they arrive. Returns false when the room should stop.
   */
  const runAgentTurn = useCallback(
    async (roomId: string, endpoint: AgentEndpoint, topic: Topic, roster: Agent[], signal: AbortSignal) => {
      const agent = endpoint.agent;
      const room = roomsRef.current.find((r) => r.id === roomId);
      if (!room) return;

      const msgId = newId();
      let placed = false;

      setTyping(agent.id, true);
      try {
        const final = await streamAgentTurn(
          { endpoint, topic, roster, messages: room.messages, signal },
          (fullText) => {
            const { replyTo, body } = parseAddressee(fullText, roster);
            if (!placed) {
              // Hold the typing indicator until the first token lands, then
              // swap it for the real message bubble.
              placed = true;
              setTyping(agent.id, false);
              appendMessage(roomId, {
                id: msgId,
                agentId: agent.id,
                text: body,
                timestamp: new Date(),
                isStreaming: true,
                reactions: {},
                isPinned: false,
                replyTo,
              });
              return;
            }
            patchMessage(roomId, msgId, { text: body, replyTo, isStreaming: true });
          }
        );

        const { replyTo, body } = parseAddressee(final, roster);
        if (placed) {
          patchMessage(roomId, msgId, { text: body.trim(), replyTo, isStreaming: false });
        } else {
          // The whole reply arrived in a single chunk.
          appendMessage(roomId, {
            id: msgId,
            agentId: agent.id,
            text: body.trim(),
            timestamp: new Date(),
            isStreaming: false,
            reactions: {},
            isPinned: false,
            replyTo,
          });
        }
      } finally {
        setTyping(agent.id, false);
      }
    },
    [activeRoomId]
  );

  /**
   * The debate loop: agents take turns calling their real models until the
   * user stops the room or a provider error interrupts it.
   */
  const runDebate = useCallback(
    async (roomId: string, topic: Topic, roster: Agent[], signal: AbortSignal) => {
      let turn = 0;
      let consecutiveFailures = 0;

      while (!signal.aborted) {
        const agent = roster[turn % roster.length];
        turn++;

        const { providers: ps, bindings: bs, serverKeys: sk } = configRef.current;
        const resolved = resolveAgent(agent, ps, bs, sk);
        if ("error" in resolved) {
          postSystemMessage(roomId, `⚠ ${resolved.error}`);
          stopRoom(roomId);
          return;
        }

        try {
          await runAgentTurn(roomId, resolved.endpoint, topic, roster, signal);
          consecutiveFailures = 0;
        } catch (err) {
          if (signal.aborted) return;
          const detail = err instanceof Error ? err.message : String(err);
          postSystemMessage(roomId, `⚠ ${agent.name} could not respond — ${detail}`);
          consecutiveFailures++;
          // One flaky provider shouldn't end the debate, but a run of failures
          // means the configuration is wrong; stop rather than loop on errors.
          if (consecutiveFailures >= roster.length) {
            postSystemMessage(roomId, "Debate stopped: every agent failed to respond. Check Settings › Providers.");
            stopRoom(roomId);
            return;
          }
        }

        if (signal.aborted) return;
        await sleep(randomDelay(), signal);
      }
    },
    [runAgentTurn]
  );

  function startDebateInRoom(room: Room) {
    if (!room.topic || isRunning(room.id)) return;
    const topic = room.topic;

    const roster = AGENTS.filter((a) => activeAgents.has(a.id));
    if (roster.length === 0) {
      postSystemMessage(room.id, "⚠ No agents are enabled. Turn at least one on in the agents panel.");
      return;
    }

    // Surface a misconfigured provider before any request goes out.
    const { providers: ps, bindings: bs, serverKeys: sk } = configRef.current;
    const blocked = roster
      .map((a) => resolveAgent(a, ps, bs, sk))
      .filter((r): r is { error: string } => "error" in r);
    if (blocked.length === roster.length) {
      postSystemMessage(
        room.id,
        `⚠ No agent can run yet:\n${blocked.map((b) => `• ${b.error}`).join("\n")}`
      );
      return;
    }

    // The usable context is whatever the narrowest model in the roster allows.
    const windows = roster
      .map((a) => resolveAgent(a, ps, bs, sk))
      .flatMap((r) => {
        if (!("endpoint" in r)) return [];
        const { provider, model } = r.endpoint;
        // Prefer the window the provider itself reported for this model.
        const known = provider.models.find((m) => m.id === model)?.contextWindow;
        return [known || MODEL_CONTEXT_LIMITS[model] || DEFAULT_LIMIT];
      });
    const contextLimit = windows.length > 0 ? Math.min(...windows) : DEFAULT_LIMIT;

    const controller = new AbortController();
    controllersRef.current.set(room.id, controller);
    updateRoom(room.id, (r) => ({ ...r, isRunning: true, contextLimit }));

    runDebate(room.id, topic, roster, controller.signal).finally(() => {
      if (controllersRef.current.get(room.id) === controller) {
        controllersRef.current.delete(room.id);
        updateRoom(room.id, (r) => ({ ...r, isRunning: false }));
      }
    });
  }

  function stopRoom(roomId: string) {
    controllersRef.current.get(roomId)?.abort();
    controllersRef.current.delete(roomId);
    setTypingAgents(new Set());
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id !== roomId) return r;
        return {
          ...r,
          isRunning: false,
          messages: r.messages
            // A turn aborted before its first token leaves an empty bubble.
            .filter((m) => !(m.isStreaming && m.text.trim() === ""))
            .map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
        };
      })
    );
  }

  function createEmptyRoom() {
    const room = createRoom(null);
    setRooms((prev) => [...prev, room]);
    setActiveRoomId(room.id);
  }

  function handleStartTopic(topic: Topic) {
    if (activeRoom && (activeRoom.messages.length === 0 || activeRoom.topic === null)) {
      const updatedRoom: Room = { ...activeRoom, topic };
      setRooms((prev) => prev.map((r) => (r.id === activeRoom.id ? updatedRoom : r)));
      setTimeout(() => startDebateInRoom(updatedRoom), 50);
    } else {
      const room = createRoom(topic);
      setRooms((prev) => [...prev, room]);
      setActiveRoomId(room.id);
      setTimeout(() => startDebateInRoom(room), 50);
    }
  }

  function handleDeleteRoom(roomId: string) {
    stopRoom(roomId);
    setRooms((prev) => {
      const next = prev.filter((r) => r.id !== roomId);
      if (activeRoomId === roomId) setActiveRoomId(next.length > 0 ? next[next.length - 1].id : null);
      return next;
    });
  }

  function handleReact(msgId: string, emoji: string) {
    if (!activeRoomId) return;
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id !== activeRoomId) return r;
        return { ...r, messages: r.messages.map((m) => m.id === msgId ? { ...m, reactions: { ...m.reactions, [emoji]: (m.reactions[emoji] || 0) + 1 } } : m) };
      })
    );
  }

  function handlePin(msgId: string) {
    if (!activeRoomId) return;
    setRooms((prev) =>
      prev.map((r) => {
        if (r.id !== activeRoomId) return r;
        return { ...r, messages: r.messages.map((m) => m.id === msgId ? { ...m, isPinned: !m.isPinned } : m) };
      })
    );
  }

  function handleExport() {
    if (!activeRoom) return;
    const topicTitle = activeRoom.topic?.title ?? "untitled";
    const lines = activeRoom.messages.map((m) => {
      const agent = AGENTS.find((a) => a.id === m.agentId);
      const speaker = agent?.name ?? (m.agentId === SYSTEM_ID ? "System" : "User");
      const model = agent ? ` (${bindings[agent.id]?.model ?? agent.model})` : "";
      return `[${m.timestamp.toLocaleTimeString()}] ${speaker}${model}: ${m.text}`;
    });
    const blob = new Blob([`Topic: ${topicTitle}\n\n${lines.join("\n\n")}`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `debate-${topicTitle.slice(0, 30).replace(/\s+/g, "-")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleClearRoom() {
    if (!activeRoom) return;
    stopRoom(activeRoom.id);
    updateRoom(activeRoom.id, (r) => ({ ...r, messages: [], isRunning: false }));
  }

  function handleUserMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!userInput.trim() || !activeRoomId) return;
    const msg: Message = {
      id: newId(),
      agentId: USER_ID,
      text: userInput.trim(),
      timestamp: new Date(),
      reactions: {},
      isPinned: false,
    };
    setRooms((prev) =>
      prev.map((r) => (r.id === activeRoomId ? { ...r, messages: [...r.messages, msg] } : r))
    );
    setUserInput("");

    // A live debate picks the message up on the next turn; an idle room with a
    // topic starts one so the agents actually answer.
    const room = rooms.find((r) => r.id === activeRoomId);
    if (room?.topic && !isRunning(room.id)) {
      setTimeout(() => {
        const fresh = roomsRef.current.find((r) => r.id === room.id);
        if (fresh) startDebateInRoom(fresh);
      }, 50);
    }
  }

  function handleSettingsClose() {
    // Pick up provider keys and model bindings edited in the modal.
    setProviders(loadProviders());
    setBindings(loadBindings());
    setShowSettings(false);
  }

  function toggleAgent(id: string) {
    setActiveAgents((prev) => {
      const next = new Set(prev);
      if (next.has(id)) { if (next.size > 1) next.delete(id); }
      else next.add(id);
      return next;
    });
  }

  function handleLogout() {
    logout();
    setUser(null);
    rooms.forEach((r) => stopRoom(r.id));
    setRooms([]);
    setActiveRoomId(null);
  }

  const messages = activeRoom?.messages ?? [];
  // Scores and counts are read off the transcript, so they always describe
  // what the models actually said in this room.
  const scores = useMemo(() => (activeRoom ? computeScores(messages) : emptyScores()), [messages, activeRoom]);
  const messageCount = useMemo(() => (activeRoom ? countMessages(messages) : emptyScores()), [messages, activeRoom]);
  const pinnedMessages = messages.filter((m) => m.isPinned);

  // What each agent is actually wired to right now, for the insights panel.
  const agentModels = useMemo(() => {
    const rows: Record<string, { model: string; provider: string; ready: boolean }> = {};
    for (const agent of AGENTS) {
      const binding = bindings[agent.id] ?? { providerId: agent.providerId, model: agent.model };
      const provider = providers.find((p) => p.id === binding.providerId);
      const resolved = resolveAgent(agent, providers, bindings, serverKeys);
      rows[agent.id] = {
        model: binding.model,
        provider: provider?.name ?? binding.providerId,
        ready: !("error" in resolved),
      };
    }
    return rows;
  }, [providers, bindings, serverKeys]);

  function getReplyToInfo(msg: Message) {
    if (!msg.replyTo) return {};
    const replyAgent = AGENTS.find((a) => a.id === msg.replyTo);
    const replyMsg = [...messages].reverse().find((m) => m.agentId === msg.replyTo && m.id !== msg.id);
    return { replyToAgent: replyAgent, replyToText: replyMsg?.text };
  }

  function togglePanel(key: keyof PanelVisibility) {
    setPanels((p) => ({ ...p, [key]: !p[key] }));
  }

  // Until the mount effect has read window/localStorage we cannot know whether
  // to show the share view, the auth gate, or the app — render the neutral
  // shell that the server also produces.
  if (!mounted) {
    return <div className="h-full w-full" style={{ background: "var(--background)" }} />;
  }

  // Show shared chat view (no auth required)
  if (viewingShared && sharedData) {
    return (
      <SharedView
        topic={sharedData.topic}
        messages={sharedData.messages}
        onExit={() => {
          window.location.hash = "";
          setViewingShared(false);
        }}
      />
    );
  }

  if (!user) {
    return <AuthModal onSuccess={setUser} />;
  }

  return (
    <div className="flex h-full w-full overflow-hidden grid-overlay" style={{ background: "var(--background)" }}>
      {showSettings && (
        <SettingsModal user={user} onClose={handleSettingsClose} onLogout={handleLogout} onUserUpdate={setUser} />
      )}
      {showShare && (
        <ShareModal topic={activeRoom?.topic ?? null} messages={messages} onClose={() => setShowShare(false)} />
      )}

      {/* Left panels */}
      {panels.rooms && (
        <RoomsPanel
          rooms={rooms}
          activeRoomId={activeRoomId}
          onSelectRoom={setActiveRoomId}
          onCreateRoom={createEmptyRoom}
          onDeleteRoom={handleDeleteRoom}
          onStopRoom={stopRoom}
          onResumeRoom={(room) => startDebateInRoom(room)}
          onCollapse={() => togglePanel("rooms")}
        />
      )}
      {panels.agents && (
        <Sidebar
          agents={AGENTS}
          typingAgents={typingAgents}
          activeAgents={activeAgents}
          scores={scores}
          onToggleAgent={toggleAgent}
          messageCount={messageCount}
          user={user}
          onOpenSettings={() => setShowSettings(true)}
          onCollapse={() => togglePanel("agents")}
        />
      )}

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopicBar
          currentTopic={activeRoom?.topic ?? null}
          isRunning={activeRoom?.isRunning ?? false}
          onStart={handleStartTopic}
          onStop={() => activeRoom && stopRoom(activeRoom.id)}
          onNewTopic={createEmptyRoom}
          onShare={() => setShowShare(true)}
          panels={panels}
          onTogglePanel={togglePanel}
          hasMessages={messages.length > 0}
        />

        {activeRoom && messages.length > 0 && (
          <ContextBar
            messages={messages}
            contextLimit={activeRoom.contextLimit}
            autoCompact={activeRoom.autoCompact}
            onToggleAutoCompact={() => updateRoom(activeRoom.id, (r) => ({ ...r, autoCompact: !r.autoCompact }))}
            onCompactNow={() => handleCompactRoom(activeRoom.id)}
          />
        )}

        <div className="flex-1 overflow-y-auto py-4">
          {!activeRoom && <NoRoomState onCreate={createEmptyRoom} />}
          {activeRoom && !activeRoom.topic && <PickTopicPrompt />}
          {activeRoom && activeRoom.topic && messages.length === 0 && !activeRoom.isRunning && (
            <EmptyRoom topic={activeRoom.topic} onStart={() => startDebateInRoom(activeRoom)} />
          )}

          {messages.map((msg) => {
            if (msg.agentId === USER_ID) {
              return (
                <div key={msg.id} className="message-in px-4 py-2">
                  <div className="flex items-start gap-3 justify-end">
                    <div className="rounded-xl px-4 py-2.5 max-w-md text-base leading-relaxed" style={{ background: "var(--primary)", color: "#fff", fontFamily: "'Outfit', sans-serif" }}>
                      {msg.text}
                    </div>
                    <div className="flex-shrink-0 flex items-center justify-center rounded-xl text-xl" style={{ width: 40, height: 40, background: "var(--primary)", marginTop: 2 }}>
                      {user.avatar}
                    </div>
                  </div>
                </div>
              );
            }
            if (msg.agentId === SYSTEM_ID) {
              return (
                <div key={msg.id} className="message-in px-6 py-3 mx-4 my-2 rounded-xl" style={{ background: "var(--muted)", border: "1px solid var(--border)" }}>
                  <p className="text-sm leading-relaxed whitespace-pre-line" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}>
                    {msg.text}
                  </p>
                </div>
              );
            }
            const agent = AGENTS.find((a) => a.id === msg.agentId);
            if (!agent) return null;
            const { replyToAgent, replyToText } = getReplyToInfo(msg);
            return (
              <MessageBubble key={msg.id} message={msg} agent={agent} replyToAgent={replyToAgent} replyToText={replyToText} onReact={handleReact} onPin={handlePin} />
            );
          })}

          {Array.from(typingAgents).map((agentId) => {
            const agent = AGENTS.find((a) => a.id === agentId);
            if (!agent) return null;
            return (
              <div key={`typing-${agentId}`} className="flex items-center gap-3 px-4 py-2">
                <div className="flex-shrink-0 flex items-center justify-center rounded-xl" style={{ width: 40, height: 40, background: `${agent.color}18`, border: `1.5px solid ${agent.color}35`, fontSize: 20 }}>
                  {agent.emoji}
                </div>
                <div className="flex items-center gap-1.5 rounded-xl px-3 py-2" style={{ background: "var(--muted)" }}>
                  {[0, 1, 2].map((i) => <div key={i} className="typing-dot rounded-full" style={{ width: 6, height: 6, background: agent.color }} />)}
                </div>
                <span className="text-sm" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
                  {agent.name} is thinking...
                </span>
              </div>
            );
          })}
          <div ref={chatEndRef} />
        </div>

        {/* Input bar */}
        <div className="px-4 py-3 border-t" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
          <form onSubmit={handleUserMessage} className="flex gap-2 items-center">
            <div className="flex-shrink-0 flex items-center justify-center rounded-lg text-lg" style={{ width: 34, height: 34, background: "var(--muted)", flexShrink: 0 }}>
              {user.avatar}
            </div>
            <div className="flex-1 flex items-center rounded-xl px-3 py-2" style={{ background: "var(--muted)", border: "1px solid var(--border)" }}>
              <input
                type="text"
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                placeholder={activeRoom ? "Message the debate..." : "Create a room to start"}
                disabled={!activeRoom}
                className="flex-1 bg-transparent outline-none text-base"
                style={{ color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
              />
            </div>
            <button
              type="submit"
              disabled={!userInput.trim() || !activeRoom}
              className="rounded-xl px-4 py-2 text-base font-medium transition-all flex-shrink-0"
              style={{
                background: userInput.trim() && activeRoom ? "var(--primary)" : "var(--muted)",
                color: userInput.trim() && activeRoom ? "#fff" : "var(--muted-foreground)",
                border: "none",
                cursor: userInput.trim() && activeRoom ? "pointer" : "not-allowed",
                fontFamily: "'Outfit', sans-serif",
              }}
            >
              Send
            </button>
            {activeRoom && !activeRoom.isRunning && activeRoom.topic && (
              <button
                type="button"
                onClick={() => startDebateInRoom(activeRoom)}
                className="rounded-xl px-3 py-2 text-base font-medium flex-shrink-0"
                style={{ background: "#10b98118", color: "#10b981", border: "1px solid #10b98130", cursor: "pointer", fontFamily: "'Outfit', sans-serif" }}
              >
                ▶
              </button>
            )}
          </form>
        </div>
      </div>

      {/* Right panel */}
      {panels.insights && (
        <InsightsPanel
          agents={AGENTS}
          scores={scores}
          messages={messages}
          pinnedMessages={pinnedMessages}
          agentModels={agentModels}
          topic={activeRoom?.topic?.title ?? ""}
          isRunning={activeRoom?.isRunning ?? false}
          onExport={handleExport}
          onClearChat={handleClearRoom}
          onCollapse={() => togglePanel("insights")}
        />
      )}
    </div>
  );
}

function NoRoomState({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center h-full px-8 text-center" style={{ minHeight: 400 }}>
      <div className="text-6xl mb-6" style={{ filter: "drop-shadow(0 0 24px rgba(124,58,237,0.4))" }}>🗂️</div>
      <h2 className="text-2xl font-bold mb-3" style={{ fontFamily: "'Fraunces', serif", fontStyle: "italic", color: "var(--foreground)" }}>No room selected</h2>
      <p className="text-base mb-6 max-w-xs leading-relaxed" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
        Create a new debate room or select one from the panel on the left.
      </p>
      <button
        onClick={onCreate}
        className="rounded-xl px-8 py-3 text-base font-semibold transition-all hover:opacity-90"
        style={{ background: "var(--primary)", color: "#fff", border: "none", cursor: "pointer", fontFamily: "'Outfit', sans-serif", boxShadow: "0 0 24px rgba(124,58,237,0.35)" }}
      >
        + Create Room
      </button>
    </div>
  );
}

function PickTopicPrompt() {
  return (
    <div className="flex flex-col items-center justify-center h-full px-8 text-center" style={{ minHeight: 400 }}>
      <div className="text-5xl mb-5" style={{ filter: "drop-shadow(0 0 20px rgba(6,182,212,0.3))" }}>💬</div>
      <h2 className="text-xl font-bold mb-2" style={{ fontFamily: "'Fraunces', serif", fontStyle: "italic", color: "var(--foreground)" }}>
        Empty room
      </h2>
      <p className="text-base leading-relaxed max-w-xs" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
        Pick a topic from the <strong style={{ color: "var(--accent)" }}>Topics</strong> button above or hit <strong style={{ color: "var(--accent)" }}>🎲 Random</strong> to assign one and start the debate.
      </p>
    </div>
  );
}

function EmptyRoom({ topic, onStart }: { topic: Topic; onStart: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center h-full px-8 text-center" style={{ minHeight: 400 }}>
      <div className="text-6xl mb-5" style={{ filter: "drop-shadow(0 0 20px rgba(124,58,237,0.3))" }}>🤖</div>
      <span className="text-sm px-2 py-0.5 rounded-full mb-3" style={{ background: "var(--primary)", color: "#fff", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
        {topic.category}
      </span>
      <h2 className="text-xl font-bold mb-3" style={{ fontFamily: "'Fraunces', serif", fontStyle: "italic", color: "var(--foreground)", maxWidth: 360 }}>
        {topic.title}
      </h2>
      <p className="text-base mb-6 max-w-sm leading-relaxed" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
        {topic.prompt}
      </p>
      <button
        onClick={onStart}
        className="rounded-xl px-8 py-3 text-base font-semibold transition-all hover:opacity-90"
        style={{ background: "var(--primary)", color: "#fff", border: "none", cursor: "pointer", fontFamily: "'Outfit', sans-serif", boxShadow: "0 0 20px rgba(124,58,237,0.3)" }}
      >
        ▶ Start Debate
      </button>
    </div>
  );
}

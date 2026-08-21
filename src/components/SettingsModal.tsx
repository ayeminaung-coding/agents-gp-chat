"use client";

import { useState, useEffect } from "react";
import { User, updateProfile, changePassword, logout, AVATAR_OPTIONS } from "../store/auth";
import {
  Provider,
  ProviderModel,
  loadProviders,
  saveProviders,
  addProvider,
  updateProvider,
  deleteProvider,
  maskKey,
} from "../store/providers";
import { AGENTS } from "../data/agents";
import { AgentBinding, loadBindings, setBinding } from "../store/agent-config";

/**
 * Asks the server to list the models a provider actually exposes. A successful
 * listing is also the connection test — it proves the key authenticates.
 */
async function fetchLiveModels(
  provider: Provider
): Promise<{ ok: true; models: ProviderModel[] } | { ok: false; error: string }> {
  try {
    const res = await fetch("/api/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: {
          id: provider.id,
          name: provider.name,
          baseUrl: provider.baseUrl,
          apiKey: provider.apiKey,
        },
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) return { ok: false, error: json.error || `Request failed (${res.status})` };
    const models: ProviderModel[] = (json.models ?? []).map(
      (m: { id: string; name: string; contextWindow: number }) => ({
        id: m.id,
        name: m.name,
        contextWindow: m.contextWindow,
        isEnabled: provider.models.find((existing) => existing.id === m.id)?.isEnabled ?? false,
      })
    );
    return { ok: true, models };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not reach the provider" };
  }
}

interface SettingsModalProps {
  user: User;
  onClose: () => void;
  onLogout: () => void;
  onUserUpdate: (u: User) => void;
}

type Tab = "profile" | "providers" | "models" | "account";

export default function SettingsModal({ user, onClose, onLogout, onUserUpdate }: SettingsModalProps) {
  const [tab, setTab] = useState<Tab>("profile");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.8)", backdropFilter: "blur(8px)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full flex overflow-hidden rounded-2xl"
        style={{ maxWidth: 780, height: 560, background: "var(--card)", border: "1px solid var(--border)", boxShadow: "0 0 80px rgba(0,0,0,0.6)" }}
      >
        {/* Left nav */}
        <div className="flex flex-col border-r" style={{ width: 180, minWidth: 180, background: "var(--muted)", borderColor: "var(--border)" }}>
          <div className="p-4 border-b" style={{ borderColor: "var(--border)" }}>
            <div className="text-base font-semibold" style={{ fontFamily: "'Outfit', sans-serif", color: "var(--foreground)" }}>Settings</div>
            <div className="text-sm mt-0.5" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
              Manage your account
            </div>
          </div>

          <nav className="flex-1 p-2 space-y-0.5">
            {([
              ["profile", "👤", "Profile"],
              ["providers", "🔌", "Providers"],
              ["models", "🤖", "Models"],
              ["account", "🔐", "Security"],
            ] as [Tab, string, string][]).map(([t, icon, label]) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-base text-left transition-all"
                style={{
                  background: tab === t ? "var(--card)" : "transparent",
                  color: tab === t ? "var(--foreground)" : "var(--muted-foreground)",
                  border: "none",
                  cursor: "pointer",
                  fontFamily: "'Outfit', sans-serif",
                }}
              >
                <span style={{ fontSize: 15 }}>{icon}</span>
                {label}
              </button>
            ))}
          </nav>

          <div className="p-3 border-t" style={{ borderColor: "var(--border)" }}>
            <button
              onClick={() => { onLogout(); onClose(); }}
              className="w-full rounded-lg py-2 text-sm font-medium transition-all hover:opacity-80"
              style={{ background: "#f43f5e18", color: "#f43f5e", border: "1px solid #f43f5e30", cursor: "pointer", fontFamily: "'Outfit', sans-serif" }}
            >
              Sign Out
            </button>
          </div>
        </div>

        {/* Right content */}
        <div className="flex-1 overflow-y-auto">
          {tab === "profile" && <ProfileTab user={user} onUserUpdate={onUserUpdate} />}
          {tab === "providers" && <ProvidersTab />}
          {tab === "models" && <ModelsTab />}
          {tab === "account" && <SecurityTab user={user} />}
        </div>

        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 rounded-lg w-8 h-8 flex items-center justify-center transition-all hover:bg-white/10"
          style={{ background: "transparent", border: "none", color: "var(--muted-foreground)", cursor: "pointer", position: "absolute" }}
        >
          ✕
        </button>
      </div>
    </div>
  );
}

/* ── Profile Tab ── */
function ProfileTab({ user, onUserUpdate }: { user: User; onUserUpdate: (u: User) => void }) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [avatar, setAvatar] = useState(user.avatar);
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    const res = await updateProfile(user.id, { name, email, avatar });
    setSaving(false);
    if (!res.ok) { setMsg(res.error); return; }
    onUserUpdate({ ...user, name, email, avatar });
    setMsg("Profile saved.");
  }

  return (
    <div className="p-6">
      <h2 className="text-lg font-bold mb-5" style={{ fontFamily: "'Fraunces', serif", color: "var(--foreground)" }}>
        Profile
      </h2>
      <form onSubmit={handleSave} className="space-y-4 max-w-md">
        <div>
          <label className="text-sm block mb-2" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>AVATAR</label>
          <div className="flex gap-1.5 flex-wrap mb-1">
            {AVATAR_OPTIONS.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAvatar(a)}
                className="rounded-lg text-xl transition-all"
                style={{ width: 42, height: 42, background: avatar === a ? "var(--primary)" : "var(--muted)", border: avatar === a ? "2px solid var(--primary)" : "2px solid transparent", cursor: "pointer" }}
              >
                {a}
              </button>
            ))}
          </div>
        </div>

        <Field label="NAME">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full rounded-lg px-3 py-2.5 text-base outline-none"
            style={{ background: "var(--muted)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
          />
        </Field>

        <Field label="EMAIL">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="w-full rounded-lg px-3 py-2.5 text-base outline-none"
            style={{ background: "var(--muted)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
          />
        </Field>

        {msg && (
          <div className="rounded-lg px-3 py-2 text-sm" style={{ background: msg.includes("saved") ? "#10b98118" : "#f43f5e18", color: msg.includes("saved") ? "#10b981" : "#f43f5e", fontFamily: "'Outfit', sans-serif" }}>
            {msg}
          </div>
        )}

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl px-6 py-2 text-base font-medium transition-all"
            style={{ background: "var(--primary)", color: "#fff", border: "none", cursor: "pointer", fontFamily: "'Outfit', sans-serif" }}
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
          <span className="text-sm" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
            Plan: <span style={{ color: "var(--accent)" }}>{user.plan.toUpperCase()}</span>
          </span>
        </div>
      </form>
    </div>
  );
}

/* ── Providers Tab ── */
function ProvidersTab() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [editId, setEditId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [testStatus, setTestStatus] = useState<Record<string, "idle" | "testing" | "ok" | "fail">>({});
  const [testError, setTestError] = useState<Record<string, string>>({});

  useEffect(() => { setProviders(loadProviders()); }, []);

  function save(updated: Provider[]) {
    setProviders(updated);
    saveProviders(updated);
  }

  function toggleEnabled(id: string) {
    save(providers.map((p) => (p.id === id ? { ...p, isEnabled: !p.isEnabled } : p)));
  }

  function setKey(id: string, key: string) {
    save(providers.map((p) => (p.id === id ? { ...p, apiKey: key } : p)));
  }

  function handleDelete(id: string) {
    deleteProvider(id);
    setProviders(loadProviders());
  }

  /**
   * Really calls the provider. On success the model list is refreshed from the
   * response, so the Models tab shows what the account can actually use.
   */
  async function testConnection(provider: Provider) {
    setTestStatus((s) => ({ ...s, [provider.id]: "testing" }));
    setTestError((s) => ({ ...s, [provider.id]: "" }));

    const result = await fetchLiveModels(provider);
    if (!result.ok) {
      setTestStatus((s) => ({ ...s, [provider.id]: "fail" }));
      setTestError((s) => ({ ...s, [provider.id]: result.error }));
      return;
    }

    setTestStatus((s) => ({ ...s, [provider.id]: "ok" }));
    setTestError((s) => ({ ...s, [provider.id]: `${result.models.length} models available` }));
    if (result.models.length > 0) {
      save(providers.map((p) => (p.id === provider.id ? { ...p, models: result.models } : p)));
    }
  }

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-lg font-bold" style={{ fontFamily: "'Fraunces', serif", color: "var(--foreground)" }}>API Providers</h2>
        <button
          onClick={() => setShowAddForm(true)}
          className="rounded-xl px-4 py-2 text-sm font-medium transition-all"
          style={{ background: "var(--primary)", color: "#fff", border: "none", cursor: "pointer", fontFamily: "'Outfit', sans-serif" }}
        >
          + Add Provider
        </button>
      </div>

      {showAddForm && (
        <AddProviderForm
          onAdd={(p) => { addProvider(p); setProviders(loadProviders()); setShowAddForm(false); }}
          onCancel={() => setShowAddForm(false)}
        />
      )}

      <div className="space-y-3">
        {providers.map((p) => {
          const isEditing = editId === p.id;
          const showKey = showKeys[p.id];
          const status = testStatus[p.id];

          return (
            <div
              key={p.id}
              className="rounded-xl overflow-hidden"
              style={{ border: `1px solid ${p.isEnabled ? p.color + "40" : "var(--border)"}`, background: "var(--muted)" }}
            >
              {/* Header */}
              <div className="flex items-center gap-3 px-4 py-3">
                <span style={{ fontSize: 20 }}>{p.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-base font-semibold" style={{ color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}>{p.name}</span>
                    {p.isBuiltIn && (
                      <span className="text-sm px-1.5 py-0.5 rounded" style={{ background: "var(--secondary)", color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>built-in</span>
                    )}
                    {status === "testing" && <span className="text-sm" style={{ color: "var(--muted-foreground)" }}>Testing…</span>}
                    {status === "ok" && <span className="text-sm" style={{ color: "#10b981" }}>✓ Connected</span>}
                    {status === "fail" && <span className="text-sm" style={{ color: "#f43f5e" }}>✗ Failed</span>}
                  </div>
                  <div className="text-sm mt-0.5" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>{p.baseUrl}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Toggle value={p.isEnabled} onChange={() => toggleEnabled(p.id)} color={p.color} />
                  <button
                    onClick={() => setEditId(isEditing ? null : p.id)}
                    className="rounded-lg px-2 py-1 text-sm transition-all"
                    style={{ background: "var(--secondary)", color: "var(--muted-foreground)", border: "none", cursor: "pointer", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}
                  >
                    {isEditing ? "Done" : "Edit"}
                  </button>
                  {!p.isBuiltIn && (
                    <button
                      onClick={() => handleDelete(p.id)}
                      className="rounded-lg px-2 py-1 text-sm"
                      style={{ background: "#f43f5e18", color: "#f43f5e", border: "none", cursor: "pointer", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {/* Edit panel */}
              {isEditing && (
                <div className="px-4 pb-4 border-t space-y-3" style={{ borderColor: "var(--border)" }}>
                  <div className="pt-3">
                    <label className="text-sm block mb-1" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>API KEY</label>
                    <div className="flex gap-2">
                      <input
                        type={showKey ? "text" : "password"}
                        value={p.apiKey}
                        onChange={(e) => setKey(p.id, e.target.value)}
                        placeholder="sk-..."
                        className="flex-1 rounded-lg px-3 py-2 text-base outline-none"
                        style={{ background: "var(--background)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowKeys((s) => ({ ...s, [p.id]: !s[p.id] }))}
                        className="rounded-lg px-3 text-sm"
                        style={{ background: "var(--secondary)", border: "none", color: "var(--muted-foreground)", cursor: "pointer" }}
                      >
                        {showKey ? "🙈" : "👁"}
                      </button>
                      <button
                        onClick={() => testConnection(p)}
                        disabled={status === "testing"}
                        className="rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap"
                        style={{ background: p.color + "22", color: p.color, border: `1px solid ${p.color}40`, cursor: status === "testing" ? "wait" : "pointer", fontFamily: "'Outfit', sans-serif" }}
                        title="Calls the provider and refreshes its model list"
                      >
                        {status === "testing" ? "Testing…" : "Test & sync models"}
                      </button>
                    </div>
                    {p.apiKey && (
                      <p className="text-sm mt-1" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
                        Stored: {maskKey(p.apiKey)}
                      </p>
                    )}
                    {testError[p.id] && (
                      <p className="text-sm mt-1" style={{ color: status === "ok" ? "#10b981" : "#f43f5e", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
                        {testError[p.id]}
                      </p>
                    )}
                    {!p.apiKey && (
                      <p className="text-sm mt-1" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif", fontSize: 12 }}>
                        Leave blank to use the server-side key for this provider, if one is set.
                      </p>
                    )}
                  </div>

                  {!p.isBuiltIn && (
                    <div>
                      <label className="text-sm block mb-1" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>BASE URL</label>
                      <input
                        value={p.baseUrl}
                        onChange={(e) => save(providers.map((pr) => (pr.id === p.id ? { ...pr, baseUrl: e.target.value } : pr)))}
                        className="w-full rounded-lg px-3 py-2 text-base outline-none"
                        style={{ background: "var(--background)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── Add Provider Form ── */
function AddProviderForm({ onAdd, onCancel }: { onAdd: (p: Omit<Provider, "id" | "isBuiltIn">) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [color, setColor] = useState("#7c3aed");
  const COLORS = ["#7c3aed", "#0ea5e9", "#10b981", "#f59e0b", "#f43f5e", "#06b6d4", "#a855f7"];

  function handleAdd() {
    if (!name.trim() || !baseUrl.trim()) return;
    onAdd({
      name: name.trim(),
      baseUrl: baseUrl.trim(),
      apiKey,
      color,
      icon: "🔌",
      isEnabled: true,
      models: [],
    });
  }

  return (
    <div className="rounded-xl p-4 mb-4 space-y-3" style={{ background: "var(--muted)", border: "1px solid var(--primary)40" }}>
      <div className="text-base font-semibold" style={{ fontFamily: "'Outfit', sans-serif", color: "var(--foreground)" }}>New Provider</div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="NAME">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="My Provider" className="w-full rounded-lg px-3 py-2 text-base outline-none" style={{ background: "var(--background)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }} />
        </Field>
        <Field label="COLOR">
          <div className="flex gap-1.5">
            {COLORS.map((c) => (
              <button key={c} type="button" onClick={() => setColor(c)} className="rounded-full transition-all" style={{ width: 24, height: 24, background: c, border: color === c ? "3px solid #fff" : "3px solid transparent", cursor: "pointer" }} />
            ))}
          </div>
        </Field>
      </div>

      <Field label="BASE URL (OpenAI-compatible)">
        <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.example.com/v1" className="w-full rounded-lg px-3 py-2 text-base outline-none" style={{ background: "var(--background)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }} />
      </Field>

      <Field label="API KEY (optional)">
        <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-..." className="w-full rounded-lg px-3 py-2 text-base outline-none" style={{ background: "var(--background)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }} />
      </Field>

      <div className="flex gap-2">
        <button onClick={handleAdd} disabled={!name.trim() || !baseUrl.trim()} className="rounded-xl px-5 py-2 text-sm font-medium" style={{ background: "var(--primary)", color: "#fff", border: "none", cursor: "pointer", fontFamily: "'Outfit', sans-serif" }}>
          Add Provider
        </button>
        <button onClick={onCancel} className="rounded-xl px-5 py-2 text-sm" style={{ background: "transparent", color: "var(--muted-foreground)", border: "1px solid var(--border)", cursor: "pointer", fontFamily: "'Outfit', sans-serif" }}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/* ── Models Tab ── */
function ModelsTab() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [bindings, setBindings] = useState<Record<string, AgentBinding>>({});
  const [syncing, setSyncing] = useState<Record<string, boolean>>({});
  const [syncNote, setSyncNote] = useState<Record<string, string>>({});

  useEffect(() => {
    setProviders(loadProviders());
    setBindings(loadBindings());
  }, []);

  function save(updated: Provider[]) {
    setProviders(updated);
    saveProviders(updated);
  }

  function toggleModel(providerId: string, modelId: string) {
    save(
      providers.map((p) =>
        p.id === providerId
          ? { ...p, models: p.models.map((m) => (m.id === modelId ? { ...m, isEnabled: !m.isEnabled } : m)) }
          : p
      )
    );
  }

  /** Replaces a provider's model list with what its API reports right now. */
  async function syncModels(provider: Provider) {
    setSyncing((s) => ({ ...s, [provider.id]: true }));
    setSyncNote((s) => ({ ...s, [provider.id]: "" }));

    const result = await fetchLiveModels(provider);
    setSyncing((s) => ({ ...s, [provider.id]: false }));

    if (!result.ok) {
      setSyncNote((s) => ({ ...s, [provider.id]: result.error }));
      return;
    }
    setSyncNote((s) => ({ ...s, [provider.id]: `Synced ${result.models.length} models` }));
    if (result.models.length > 0) {
      save(providers.map((p) => (p.id === provider.id ? { ...p, models: result.models } : p)));
    }
  }

  function rebind(agentId: string, updates: Partial<AgentBinding>) {
    setBindings(setBinding(agentId, updates));
  }

  return (
    <div className="p-6">
      <h2 className="text-lg font-bold mb-2" style={{ fontFamily: "'Fraunces', serif", color: "var(--foreground)" }}>Models</h2>
      <p className="text-sm mb-5" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
        Choose the provider and model behind each debater, and sync each provider&apos;s live catalogue.
      </p>

      {/* Per-agent wiring */}
      <div className="mb-7">
        <div className="text-sm font-semibold uppercase tracking-widest mb-3" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
          Agent Assignments
        </div>
        <div className="space-y-2">
          {AGENTS.map((agent) => {
            const binding = bindings[agent.id] ?? { providerId: agent.providerId, model: agent.model };
            const provider = providers.find((p) => p.id === binding.providerId);
            const options = provider?.models ?? [];
            // A model set before a sync (or typed by hand) may not be in the
            // catalogue — keep it selectable rather than silently switching.
            const missing = binding.model && !options.some((m) => m.id === binding.model);

            return (
              <div key={agent.id} className="rounded-lg px-3 py-2.5" style={{ background: "var(--muted)" }}>
                <div className="flex items-center gap-2 mb-2">
                  <span style={{ fontSize: 15 }}>{agent.emoji}</span>
                  <span className="text-base font-medium" style={{ color: agent.color, fontFamily: "'Outfit', sans-serif" }}>{agent.name}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={binding.providerId}
                    onChange={(e) => rebind(agent.id, { providerId: e.target.value })}
                    className="rounded-lg px-2 py-1.5 text-sm outline-none"
                    style={{ background: "var(--background)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
                  >
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <select
                    value={binding.model}
                    onChange={(e) => rebind(agent.id, { model: e.target.value })}
                    className="flex-1 min-w-0 rounded-lg px-2 py-1.5 text-sm outline-none"
                    style={{ background: "var(--background)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}
                  >
                    {missing && <option value={binding.model}>{binding.model} (not in catalogue)</option>}
                    {options.map((m) => (
                      <option key={m.id} value={m.id}>{m.id}</option>
                    ))}
                    {options.length === 0 && !missing && <option value="">No models — sync the provider below</option>}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Provider catalogues */}
      <div className="text-sm font-semibold uppercase tracking-widest mb-3" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
        Provider Catalogues
      </div>
      <div className="space-y-5">
        {providers.map((p) => (
          <div key={p.id}>
            <div className="flex items-center gap-2 mb-2">
              <span style={{ fontSize: 15 }}>{p.icon}</span>
              <span className="text-sm font-semibold" style={{ color: p.color, fontFamily: "'JetBrains Mono', monospace" }}>{p.name}</span>
              <button
                onClick={() => syncModels(p)}
                disabled={syncing[p.id]}
                className="ml-auto rounded-lg px-2.5 py-1 text-sm font-medium"
                style={{ background: p.color + "22", color: p.color, border: `1px solid ${p.color}40`, cursor: syncing[p.id] ? "wait" : "pointer", fontFamily: "'Outfit', sans-serif", fontSize: 12 }}
              >
                {syncing[p.id] ? "Syncing…" : "Sync from API"}
              </button>
            </div>
            {syncNote[p.id] && (
              <div className="pl-5 mb-2 text-sm" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
                {syncNote[p.id]}
              </div>
            )}
            <div className="space-y-1.5 pl-5">
              {p.models.length === 0 && (
                <div className="text-sm" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
                  No models listed yet — add an API key, then sync.
                </div>
              )}
              {p.models.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2" style={{ background: "var(--muted)" }}>
                  <div className="min-w-0">
                    <div className="text-base truncate" style={{ color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}>{m.name}</div>
                    <div className="text-sm truncate" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
                      {m.contextWindow > 0 ? `${(m.contextWindow / 1000).toFixed(0)}k ctx · ` : ""}{m.id}
                    </div>
                  </div>
                  <Toggle value={m.isEnabled} onChange={() => toggleModel(p.id, m.id)} color={p.color} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Security Tab ── */
function SecurityTab({ user }: { user: User }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleChange(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    if (next !== confirm) { setMsg("New passwords do not match."); return; }
    setSaving(true);
    const res = await changePassword(user.id, current, next);
    setSaving(false);
    if (!res.ok) { setMsg(res.error); return; }
    setMsg("Password updated successfully.");
    setCurrent(""); setNext(""); setConfirm("");
  }

  return (
    <div className="p-6">
      <h2 className="text-lg font-bold mb-2" style={{ fontFamily: "'Fraunces', serif", color: "var(--foreground)" }}>Security</h2>
      <div className="mb-6 rounded-xl p-4" style={{ background: "var(--muted)", border: "1px solid var(--border)" }}>
        <div className="text-sm mb-1" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>SIGNED IN AS</div>
        <div className="flex items-center gap-2.5 mt-2">
          <span style={{ fontSize: 28 }}>{user.avatar}</span>
          <div>
            <div className="text-base font-semibold" style={{ color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}>{user.name}</div>
            <div className="text-sm" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>{user.email}</div>
          </div>
        </div>
        <div className="mt-3 text-sm" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
          Member since {new Date(user.createdAt).toLocaleDateString()}
        </div>
      </div>

      <form onSubmit={handleChange} className="space-y-3 max-w-sm">
        <div className="text-base font-semibold mb-3" style={{ fontFamily: "'Outfit', sans-serif", color: "var(--foreground)" }}>Change Password</div>
        {[
          ["Current password", current, setCurrent],
          ["New password", next, setNext],
          ["Confirm new password", confirm, setConfirm],
        ].map(([label, val, setter]) => (
          <Field key={label as string} label={(label as string).toUpperCase()}>
            <input
              type="password"
              value={val as string}
              onChange={(e) => (setter as (v: string) => void)(e.target.value)}
              placeholder={label as string}
              className="w-full rounded-lg px-3 py-2.5 text-base outline-none"
              style={{ background: "var(--muted)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
            />
          </Field>
        ))}

        {msg && (
          <div className="rounded-lg px-3 py-2 text-sm" style={{ background: msg.includes("success") ? "#10b98118" : "#f43f5e18", color: msg.includes("success") ? "#10b981" : "#f43f5e", fontFamily: "'Outfit', sans-serif" }}>
            {msg}
          </div>
        )}

        <button
          type="submit"
          disabled={saving || !current || !next || !confirm}
          className="rounded-xl px-6 py-2 text-base font-medium transition-all"
          style={{ background: "var(--primary)", color: "#fff", border: "none", cursor: "pointer", fontFamily: "'Outfit', sans-serif" }}
        >
          {saving ? "Saving…" : "Update Password"}
        </button>
      </form>
    </div>
  );
}

/* ── Shared helpers ── */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-sm block mb-1" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
        {label}
      </label>
      {children}
    </div>
  );
}

function Toggle({ value, onChange, color }: { value: boolean; onChange: () => void; color: string }) {
  return (
    <button
      type="button"
      onClick={onChange}
      className="rounded-full transition-all flex-shrink-0"
      style={{
        width: 36,
        height: 20,
        background: value ? color : "var(--border)",
        border: "none",
        cursor: "pointer",
        position: "relative",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 2,
          left: value ? 18 : 2,
          width: 16,
          height: 16,
          borderRadius: "50%",
          background: "#fff",
          transition: "left 0.15s ease",
        }}
      />
    </button>
  );
}

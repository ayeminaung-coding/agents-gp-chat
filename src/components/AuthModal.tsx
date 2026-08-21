"use client";

import { useState } from "react";
import { register, login, User, AVATAR_OPTIONS } from "../store/auth";

interface AuthModalProps {
  onSuccess: (user: User) => void;
}

type Tab = "login" | "register";

export default function AuthModal({ onSuccess }: AuthModalProps) {
  const [tab, setTab] = useState<Tab>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [avatar, setAvatar] = useState("🧑‍💻");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (tab === "register") {
        const res = await register(name, email, password, avatar);
        if (!res.ok) { setError(res.error); return; }
        onSuccess(res.user);
      } else {
        const res = await login(email, password);
        if (!res.ok) { setError(res.error); return; }
        onSuccess(res.user);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.85)", backdropFilter: "blur(8px)" }}
    >
      <div
        className="w-full max-w-sm rounded-2xl overflow-y-auto"
        style={{ background: "var(--card)", border: "1px solid var(--border)", boxShadow: "0 0 60px rgba(124,58,237,0.15)", maxHeight: "calc(100dvh - 2rem)" }}
      >
        {/* Header */}
        <div className="px-6 pt-6 pb-4 text-center">
          <div className="text-4xl mb-3" style={{ filter: "drop-shadow(0 0 16px rgba(124,58,237,0.4))" }}>🤖</div>
          <h1 className="text-xl font-bold" style={{ fontFamily: "'Fraunces', serif", fontStyle: "italic", color: "var(--foreground)" }}>
            Agent Council
          </h1>
          <p className="text-sm mt-1" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace" }}>
            AI debate platform
          </p>
        </div>

        {/* Tabs */}
        <div className="flex mx-6 mb-5 rounded-lg p-0.5" style={{ background: "var(--muted)" }}>
          {(["login", "register"] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => { setTab(t); setError(""); }}
              className="flex-1 rounded-md py-1.5 text-sm font-medium transition-all capitalize"
              style={{
                background: tab === t ? "var(--card)" : "transparent",
                color: tab === t ? "var(--foreground)" : "var(--muted-foreground)",
                border: "none",
                cursor: "pointer",
                fontFamily: "'Outfit', sans-serif",
              }}
            >
              {t === "login" ? "Sign In" : "Create Account"}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="px-6 pb-6 space-y-3">
          {/* Avatar picker (register only) */}
          {tab === "register" && (
            <div>
              <label className="block text-sm mb-1.5" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
                AVATAR
              </label>
              <div className="flex gap-1.5 flex-wrap">
                {AVATAR_OPTIONS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setAvatar(a)}
                    className="rounded-lg transition-all text-2xl"
                    style={{
                      width: 40,
                      height: 40,
                      background: avatar === a ? "var(--primary)" : "var(--muted)",
                      border: avatar === a ? "2px solid var(--primary)" : "2px solid transparent",
                      cursor: "pointer",
                    }}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === "register" && (
            <div>
              <label className="block text-sm mb-1" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
                NAME
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                required
                className="w-full rounded-lg px-3 py-2.5 text-base outline-none"
                style={{ background: "var(--muted)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
              />
            </div>
          )}

          <div>
            <label className="block text-sm mb-1" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
              EMAIL
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              className="w-full rounded-lg px-3 py-2.5 text-base outline-none"
              style={{ background: "var(--muted)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
            />
          </div>

          <div>
            <label className="block text-sm mb-1" style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
              PASSWORD
            </label>
            <div className="relative">
              <input
                type={showPass ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={tab === "register" ? "Min. 6 characters" : "Your password"}
                required
                className="w-full rounded-lg px-3 py-2.5 pr-10 text-base outline-none"
                style={{ background: "var(--muted)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-sm"
                style={{ background: "none", border: "none", color: "var(--muted-foreground)", cursor: "pointer" }}
              >
                {showPass ? "🙈" : "👁"}
              </button>
            </div>
          </div>

          {error && (
            <div
              className="rounded-lg px-3 py-2 text-sm"
              style={{ background: "#f43f5e18", border: "1px solid #f43f5e40", color: "#f43f5e", fontFamily: "'Outfit', sans-serif" }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl py-3 text-base font-semibold transition-all hover:opacity-90 mt-1"
            style={{
              background: "var(--primary)",
              color: "#fff",
              border: "none",
              cursor: loading ? "wait" : "pointer",
              fontFamily: "'Outfit', sans-serif",
              opacity: loading ? 0.7 : 1,
              boxShadow: "0 0 20px rgba(124,58,237,0.25)",
            }}
          >
            {loading ? "Please wait…" : tab === "login" ? "Sign In" : "Create Account"}
          </button>

          <p className="text-center text-sm pt-1" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
            {tab === "login" ? "No account? " : "Already have one? "}
            <button
              type="button"
              onClick={() => { setTab(tab === "login" ? "register" : "login"); setError(""); }}
              style={{ color: "var(--accent)", background: "none", border: "none", cursor: "pointer", fontFamily: "'Outfit', sans-serif", fontSize: "inherit" }}
            >
              {tab === "login" ? "Create one" : "Sign in"}
            </button>
          </p>
        </form>
      </div>
    </div>
  );
}

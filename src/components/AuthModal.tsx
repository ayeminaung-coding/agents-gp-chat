"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  register,
  login,
  verifySignupOtp,
  resendSignupOtp,
  signInWithProvider,
  User,
  OAuthProvider,
  AVATAR_OPTIONS,
} from "../store/auth";

interface AuthModalProps {
  onSuccess: (user: User) => void;
}

type Tab = "login" | "register";
/** The tab switcher and the PIN screen are mutually exclusive, but the tab has
 *  to survive the detour so "use a different email" lands somewhere sensible. */
type View = "form" | "verify";

const RESEND_COOLDOWN = 60;

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.28-3.14.76-4.59l-7.97-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.9l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function GitHubMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export default function AuthModal({ onSuccess }: AuthModalProps) {
  const [view, setView] = useState<View>("form");
  const [tab, setTab] = useState<Tab>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [avatar, setAvatar] = useState("🧑‍💻");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<OAuthProvider | null>(null);

  // Verify view
  const [pendingEmail, setPendingEmail] = useState("");
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  // Auto-submit fires from onChange while `loading` is still the previous
  // render's value, so the in-flight guard has to be a ref to be read back
  // synchronously — otherwise a following Enter press submits the same code twice.
  const verifyingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);

  const busy = loading || oauthLoading !== null;

  const stopCooldown = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startCooldown = useCallback(() => {
    stopCooldown();
    setCooldown(RESEND_COOLDOWN);
    timerRef.current = setInterval(() => {
      setCooldown((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
  }, [stopCooldown]);

  // One interval per visit to the verify view; the cleanup covers both leaving
  // the view and unmounting, so it can never tick against a dead component.
  useEffect(() => {
    if (view === "verify") startCooldown();
    return stopCooldown;
  }, [view, startCooldown, stopCooldown]);

  // Drop the timer as soon as it reaches zero rather than letting it spin.
  useEffect(() => {
    if (cooldown === 0) stopCooldown();
  }, [cooldown, stopCooldown]);

  // Set on every mount, not just the first, so StrictMode's mount/unmount/mount
  // in development does not leave this stuck false for the real mount.
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Leaving for an OAuth provider and pressing Back restores this page from the
  // bfcache with `oauthLoading` still set, which would leave every button — the
  // email submit included, via `busy` — disabled until a manual refresh. A
  // bfcache restore is exactly `pageshow` with `persisted: true`.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleRestore = (event: PageTransitionEvent) => {
      if (event.persisted) setOauthLoading(null);
    };
    window.addEventListener("pageshow", handleRestore);
    return () => window.removeEventListener("pageshow", handleRestore);
  }, []);

  // An OAuth round trip that failed comes back as ?auth_error=… from the
  // callback route. Show it once, then scrub it so a refresh does not replay it.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const authError = params.get("auth_error");
    if (!authError) return;
    setError(authError);
    params.delete("auth_error");
    const query = params.toString();
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`
    );
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    setLoading(true);
    let signedIn: User | null = null;
    try {
      if (tab === "register") {
        const res = await register(name, email, password, avatar);
        if (!res.ok) { setError(res.error); return; }
        // `ok` is `true | "pending" | false`, so a truthiness check is not
        // enough to reach `res.user` — the pending arm has to be split off first.
        if (res.ok === "pending") {
          setPendingEmail(res.email);
          setCode("");
          setView("verify");
          return;
        }
        signedIn = res.user;
      } else {
        const res = await login(email, password);
        if (!res.ok) { setError(res.error); return; }
        signedIn = res.user;
      }
    } finally {
      setLoading(false);
    }
    // Outside the try: `onSuccess` unmounts this modal, so nothing may set
    // state after it.
    if (signedIn) onSuccess(signedIn);
  }

  async function handleOAuth(provider: OAuthProvider) {
    if (busy) return;
    setError("");
    setNotice("");
    setOauthLoading(provider);
    const res = await signInWithProvider(provider);
    // On success the browser is already leaving for the provider — keep the
    // pending state so the buttons stay inert during the hand-off.
    if (!res.ok) {
      setError(res.error);
      setOauthLoading(null);
    }
  }

  async function runVerify(value: string) {
    if (verifyingRef.current) return;
    verifyingRef.current = true;
    setError("");
    setNotice("");
    setLoading(true);
    let signedIn: User | null = null;
    try {
      const res = await verifySignupOtp(pendingEmail, value);
      if (!res.ok) { setError(res.error); return; }
      signedIn = res.user;
    } finally {
      verifyingRef.current = false;
      setLoading(false);
    }
    if (signedIn) onSuccess(signedIn);
  }

  function handleCodeChange(e: React.ChangeEvent<HTMLInputElement>) {
    const next = e.target.value.replace(/\D/g, "").slice(0, 6);
    setCode(next);
    if (next.length === 6) void runVerify(next);
  }

  async function handleResend() {
    if (cooldown > 0 || resending || busy) return;
    setError("");
    setNotice("");
    setResending(true);
    try {
      const res = await resendSignupOtp(pendingEmail);
      // A verify can succeed while this request is still in flight, and
      // `onSuccess` unmounts the modal. Everything below would then write to a
      // dead component — and `startCooldown` would create an interval *after*
      // the cleanup meant to stop it had already run, leaking a ticker forever.
      if (!mountedRef.current) return;
      if (!res.ok) { setError(res.error); return; }
      setNotice(`A new code is on its way to ${pendingEmail}.`);
      startCooldown();
    } finally {
      if (mountedRef.current) setResending(false);
    }
  }

  function handleUseDifferentEmail() {
    setView("form");
    setTab("register");
    setPendingEmail("");
    setCode("");
    setError("");
    setNotice("");
    // Without this the next visit to the verify view paints one frame of the
    // stale count before `startCooldown` resets it.
    setCooldown(0);
  }

  const errorBox = error ? (
    <div
      role="alert"
      className="rounded-lg px-3 py-2 text-sm"
      style={{ background: "#f43f5e18", border: "1px solid #f43f5e40", color: "#f43f5e", fontFamily: "'Outfit', sans-serif" }}
    >
      {error}
    </div>
  ) : null;

  const noticeBox = notice ? (
    <div
      role="status"
      className="rounded-lg px-3 py-2 text-sm"
      style={{ background: "#22c55e18", border: "1px solid #22c55e40", color: "#22c55e", fontFamily: "'Outfit', sans-serif" }}
    >
      {notice}
    </div>
  ) : null;

  const providerButtonStyle = {
    background: "var(--muted)",
    border: "1px solid var(--border)",
    color: "var(--foreground)",
    fontFamily: "'Outfit', sans-serif",
  } as const;

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-4"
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

        {view === "verify" ? (
          <div className="px-6 pb-6">
            <div className="text-center mb-4">
              <h2 className="text-lg font-semibold" style={{ color: "var(--foreground)", fontFamily: "'Outfit', sans-serif" }}>
                Check your email
              </h2>
              <p className="text-sm mt-1.5" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
                We sent a 6-digit code to <span style={{ color: "var(--foreground)" }}>{pendingEmail}</span>. Enter it below to finish setting up your account.
              </p>
            </div>

            <form
              onSubmit={(e) => { e.preventDefault(); void runVerify(code); }}
              className="space-y-3"
            >
              <div>
                <label
                  htmlFor="signup-otp"
                  className="block text-sm mb-1"
                  style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}
                >
                  VERIFICATION CODE
                </label>
                <input
                  id="signup-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={code}
                  onChange={handleCodeChange}
                  placeholder="000000"
                  autoFocus
                  // Editing mid-flight would let the displayed code drift away
                  // from the one actually being verified.
                  disabled={loading}
                  className="w-full rounded-lg px-3 py-3 outline-none text-center"
                  style={{
                    background: "var(--muted)",
                    border: "1px solid var(--border)",
                    color: "var(--foreground)",
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: 26,
                    opacity: loading ? 0.7 : 1,
                    letterSpacing: "0.4em",
                    // Centred text with trailing letter-spacing sits half a gap
                    // to the left; nudge it back so the digits look centred.
                    textIndent: "0.4em",
                  }}
                />
              </div>

              {errorBox}
              {noticeBox}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl py-3 text-base font-semibold transition-all hover:opacity-90 mt-1"
                style={{
                  background: "var(--primary)",
                  color: "#fff",
                  border: "none",
                  cursor: busy ? "wait" : "pointer",
                  fontFamily: "'Outfit', sans-serif",
                  opacity: busy ? 0.7 : 1,
                  boxShadow: "0 0 20px rgba(124,58,237,0.25)",
                }}
              >
                {loading ? "Verifying…" : "Verify & Continue"}
              </button>

              <p className="text-center text-sm pt-1" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
                Didn&apos;t get it?{" "}
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={cooldown > 0 || resending || busy}
                  style={{
                    color: cooldown > 0 || resending || busy ? "var(--muted-foreground)" : "var(--accent)",
                    background: "none",
                    border: "none",
                    cursor: cooldown > 0 || resending || busy ? "default" : "pointer",
                    fontFamily: "'Outfit', sans-serif",
                    fontSize: "inherit",
                  }}
                >
                  {resending ? "Sending…" : cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
                </button>
              </p>

              <button
                type="button"
                onClick={handleUseDifferentEmail}
                disabled={busy}
                className="w-full rounded-xl py-2.5 text-sm transition-all hover:opacity-90"
                style={{ ...providerButtonStyle, cursor: busy ? "default" : "pointer", opacity: busy ? 0.7 : 1 }}
              >
                Use a different email
              </button>
            </form>
          </div>
        ) : (
          <>
            {/* Tabs */}
            <div className="flex mx-6 mb-5 rounded-lg p-0.5" style={{ background: "var(--muted)" }}>
              {(["login", "register"] as Tab[]).map((t) => (
                <button
                  key={t}
                  onClick={() => { setTab(t); setError(""); setNotice(""); }}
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

            {/* OAuth */}
            <div className="px-6 space-y-2.5">
              {([
                { id: "google" as const, label: "Continue with Google", mark: <GoogleMark /> },
                { id: "github" as const, label: "Continue with GitHub", mark: <GitHubMark /> },
              ]).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void handleOAuth(p.id)}
                  disabled={busy}
                  className="w-full rounded-xl py-3 text-base font-medium transition-all hover:opacity-90 flex items-center justify-center gap-2.5"
                  style={{
                    ...providerButtonStyle,
                    cursor: busy ? "wait" : "pointer",
                    opacity: busy ? 0.7 : 1,
                  }}
                >
                  {p.mark}
                  {oauthLoading === p.id ? "Redirecting…" : p.label}
                </button>
              ))}
            </div>

            {/* Divider */}
            <div className="px-6 flex items-center gap-3 my-4">
              <span className="flex-1" style={{ height: 1, background: "var(--border)" }} />
              <span style={{ color: "var(--muted-foreground)", fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>or</span>
              <span className="flex-1" style={{ height: 1, background: "var(--border)" }} />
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

              {errorBox}
              {noticeBox}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl py-3 text-base font-semibold transition-all hover:opacity-90 mt-1"
                style={{
                  background: "var(--primary)",
                  color: "#fff",
                  border: "none",
                  cursor: busy ? "wait" : "pointer",
                  fontFamily: "'Outfit', sans-serif",
                  opacity: busy ? 0.7 : 1,
                  boxShadow: "0 0 20px rgba(124,58,237,0.25)",
                }}
              >
                {loading ? "Please wait…" : tab === "login" ? "Sign In" : "Create Account"}
              </button>

              <p className="text-center text-sm pt-1" style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
                {tab === "login" ? "No account? " : "Already have one? "}
                <button
                  type="button"
                  onClick={() => { setTab(tab === "login" ? "register" : "login"); setError(""); setNotice(""); }}
                  style={{ color: "var(--accent)", background: "none", border: "none", cursor: "pointer", fontFamily: "'Outfit', sans-serif", fontSize: "inherit" }}
                >
                  {tab === "login" ? "Create one" : "Sign in"}
                </button>
              </p>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

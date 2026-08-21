"use client";

import type { AuthChangeEvent, Session, User as SupabaseUser } from "@supabase/supabase-js";
import { supabaseBrowser } from "../lib/supabase/client";

/** App-level user: an auth.users row joined with its public.profiles row. */
export interface User {
  id: string;
  name: string;
  email: string;
  avatar: string;
  createdAt: string;
  plan: "free" | "pro";
}

type Result<T = undefined> = T extends undefined
  ? { ok: true } | { ok: false; error: string }
  : { ok: true; user: User } | { ok: false; error: string };

/**
 * Sign-up has a third outcome the two-way `Result` cannot carry: the account
 * exists but is unconfirmed, so the UI must collect the emailed PIN before
 * anyone is signed in.
 */
export type RegisterResult =
  | { ok: true; user: User }
  | { ok: "pending"; email: string }
  | { ok: false; error: string };

export type OAuthProvider = "google" | "github";

function describe(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return fallback;
}

async function hydrate(authUser: SupabaseUser): Promise<User> {
  const supabase = supabaseBrowser();
  const { data: profile } = await supabase
    .from("profiles")
    .select("name, avatar, plan")
    .eq("id", authUser.id)
    .maybeSingle();

  // The signup trigger creates the profile, but a user created out-of-band (or
  // mid-migration) may not have one yet — fall back to the auth record.
  const metadata = authUser.user_metadata ?? {};
  return {
    id: authUser.id,
    email: authUser.email ?? "",
    name: profile?.name || (metadata.name as string) || (authUser.email ?? "").split("@")[0],
    avatar: profile?.avatar || (metadata.avatar as string) || "🧑‍💻",
    plan: (profile?.plan as User["plan"]) ?? "free",
    createdAt: authUser.created_at,
  };
}

export async function getCurrentUser(): Promise<User | null> {
  try {
    const supabase = supabaseBrowser();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return await hydrate(data.user);
  } catch {
    // Supabase not configured — the app renders its setup notice instead.
    return null;
  }
}

/** Fires whenever the user signs in or out, including in another tab. */
export function onAuthChange(handler: (user: User | null) => void): () => void {
  try {
    const supabase = supabaseBrowser();
    const { data } = supabase.auth.onAuthStateChange(async (_event: AuthChangeEvent, session: Session | null) => {
      handler(session?.user ? await hydrate(session.user) : null);
    });
    return () => data.subscription.unsubscribe();
  } catch {
    return () => {};
  }
}

export async function register(
  name: string,
  email: string,
  password: string,
  avatar = "🧑‍💻"
): Promise<RegisterResult> {
  if (password.length < 6) {
    return { ok: false, error: "Password must be at least 6 characters." };
  }
  // Verifying the PIN has to name the same address the code was minted for,
  // so normalize once here and hand that exact string back to the caller.
  const normalizedEmail = email.trim().toLowerCase();
  try {
    const supabase = supabaseBrowser();
    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: { data: { name: name.trim(), avatar } },
    });
    if (error) return { ok: false, error: error.message };
    if (!data.user) return { ok: false, error: "Sign-up failed. Please try again." };
    // With email confirmation enabled, signUp returns a user but no session —
    // the account is real, it just needs the PIN before it can be used.
    if (!data.session) return { ok: "pending", email: normalizedEmail };
    return { ok: true, user: await hydrate(data.user) };
  } catch (err) {
    return { ok: false, error: describe(err, "Could not reach Supabase.") };
  }
}

/** Confirms a fresh sign-up with the 6-digit PIN from the confirmation email. */
export async function verifySignupOtp(email: string, token: string): Promise<Result<User>> {
  // People paste the code with spaces around (or inside) it; reject only what
  // Supabase would reject anyway, and do it without a round trip.
  const code = token.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, error: "Enter the 6-digit code from your email." };
  }
  try {
    const supabase = supabaseBrowser();
    const { data, error } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token: code,
      type: "signup",
    });
    if (error) return { ok: false, error: error.message };
    if (!data.user) return { ok: false, error: "That code did not work. Request a new one." };
    return { ok: true, user: await hydrate(data.user) };
  } catch (err) {
    return { ok: false, error: describe(err, "Could not reach Supabase.") };
  }
}

/** Mails a new confirmation PIN, invalidating the previous one. */
export async function resendSignupOtp(email: string): Promise<Result> {
  try {
    const supabase = supabaseBrowser();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: email.trim().toLowerCase(),
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describe(err, "Could not reach Supabase.") };
  }
}

/**
 * Starts an OAuth hand-off. On success the browser leaves for the provider,
 * so `{ ok: true }` only ever lands in the gap before navigation.
 *
 * `@supabase/ssr`'s browser client runs the PKCE flow and stores the code
 * verifier in a cookie rather than in this tab's memory. That cookie is what
 * lets `/auth/callback` — a different execution context entirely — finish the
 * exchange server-side and write the session cookies itself.
 */
export async function signInWithProvider(provider: OAuthProvider): Promise<Result> {
  try {
    const supabase = supabaseBrowser();
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describe(err, "Could not reach Supabase.") };
  }
}

export async function login(email: string, password: string): Promise<Result<User>> {
  try {
    const supabase = supabaseBrowser();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) return { ok: false, error: error.message };
    if (!data.user) return { ok: false, error: "Sign-in failed. Please try again." };
    return { ok: true, user: await hydrate(data.user) };
  } catch (err) {
    return { ok: false, error: describe(err, "Could not reach Supabase.") };
  }
}

export async function logout() {
  try {
    await supabaseBrowser().auth.signOut();
  } catch {
    /* already signed out, or Supabase unreachable */
  }
}

/**
 * Deletes the account and all of its data server-side, then signs the
 * (now nonexistent) user out locally.
 */
export async function deleteAccount(): Promise<Result> {
  try {
    const res = await fetch("/api/account", { method: "DELETE" });
    const json = await res.json().catch(() => ({}) as { error?: string });
    if (!res.ok) return { ok: false, error: json.error || "Could not delete the account." };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describe(err, "Could not reach Supabase.") };
  }
}

export async function updateProfile(
  userId: string,
  updates: Partial<Pick<User, "name" | "avatar" | "email">>
): Promise<Result> {
  try {
    const supabase = supabaseBrowser();

    // Email lives on auth.users and changing it goes through the auth server,
    // which may require confirmation depending on project settings.
    if (updates.email) {
      const { error } = await supabase.auth.updateUser({ email: updates.email.trim().toLowerCase() });
      if (error) return { ok: false, error: error.message };
    }

    const profilePatch: Record<string, string> = {};
    if (updates.name !== undefined) profilePatch.name = updates.name.trim();
    if (updates.avatar !== undefined) profilePatch.avatar = updates.avatar;

    if (Object.keys(profilePatch).length > 0) {
      const { error } = await supabase.from("profiles").update(profilePatch).eq("id", userId);
      if (error) return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describe(err, "Could not reach Supabase.") };
  }
}

export async function changePassword(
  userId: string,
  current: string,
  next: string
): Promise<Result> {
  if (next.length < 6) return { ok: false, error: "New password must be at least 6 characters." };
  try {
    const supabase = supabaseBrowser();
    const { data: userData } = await supabase.auth.getUser();
    const email = userData.user?.email;
    if (!email) return { ok: false, error: "You are not signed in." };

    // Supabase does not verify the old password on update, so prove it here
    // before allowing the change.
    const { error: reauthError } = await supabase.auth.signInWithPassword({ email, password: current });
    if (reauthError) return { ok: false, error: "Current password is wrong." };

    const { error } = await supabase.auth.updateUser({ password: next });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describe(err, "Could not reach Supabase.") };
  }
}

export const AVATAR_OPTIONS = ["🧑‍💻", "👩‍🔬", "🧑‍🎓", "👨‍💼", "🧙", "🦸", "🤖", "🎯", "🦊", "🐉", "🌊", "⚡"];

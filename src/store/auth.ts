export interface User {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  avatar: string;
  createdAt: string;
  plan: "free" | "pro";
}

export interface Session {
  userId: string;
  expiresAt: number;
}

const USERS_KEY = "agentchat_users";
const SESSION_KEY = "agentchat_session";

async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password + "agentchat_v1_salt");
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function loadUsers(): User[] {
  try {
    return JSON.parse(localStorage.getItem(USERS_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveUsers(users: User[]) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

export function getSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session: Session = JSON.parse(raw);
    if (session.expiresAt < Date.now()) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function getCurrentUser(): User | null {
  const session = getSession();
  if (!session) return null;
  return loadUsers().find((u) => u.id === session.userId) ?? null;
}

export async function register(
  name: string,
  email: string,
  password: string
): Promise<{ ok: true; user: User } | { ok: false; error: string }> {
  const users = loadUsers();
  if (users.find((u) => u.email.toLowerCase() === email.toLowerCase())) {
    return { ok: false, error: "Email already in use." };
  }
  if (password.length < 6) {
    return { ok: false, error: "Password must be at least 6 characters." };
  }
  const passwordHash = await hashPassword(password);
  const user: User = {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim(),
    email: email.trim().toLowerCase(),
    passwordHash,
    avatar: "🧑‍💻",
    createdAt: new Date().toISOString(),
    plan: "free",
  };
  saveUsers([...users, user]);
  startSession(user.id);
  return { ok: true, user };
}

export async function login(
  email: string,
  password: string
): Promise<{ ok: true; user: User } | { ok: false; error: string }> {
  const users = loadUsers();
  const user = users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  if (!user) return { ok: false, error: "No account found with that email." };
  const hash = await hashPassword(password);
  if (hash !== user.passwordHash) return { ok: false, error: "Incorrect password." };
  startSession(user.id);
  return { ok: true, user };
}

function startSession(userId: string) {
  const session: Session = {
    userId,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function logout() {
  localStorage.removeItem(SESSION_KEY);
}

export async function updateProfile(
  userId: string,
  updates: Partial<Pick<User, "name" | "avatar" | "email">>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) return { ok: false, error: "User not found." };
  if (updates.email) {
    const conflict = users.find(
      (u) => u.email.toLowerCase() === updates.email!.toLowerCase() && u.id !== userId
    );
    if (conflict) return { ok: false, error: "Email already in use." };
  }
  users[idx] = { ...users[idx], ...updates };
  saveUsers(users);
  return { ok: true };
}

export async function changePassword(
  userId: string,
  current: string,
  next: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) return { ok: false, error: "User not found." };
  const currentHash = await hashPassword(current);
  if (currentHash !== users[idx].passwordHash) return { ok: false, error: "Current password is wrong." };
  if (next.length < 6) return { ok: false, error: "New password must be at least 6 characters." };
  users[idx].passwordHash = await hashPassword(next);
  saveUsers(users);
  return { ok: true };
}

export const AVATAR_OPTIONS = ["🧑‍💻", "👩‍🔬", "🧑‍🎓", "👨‍💼", "🧙", "🦸", "🤖", "🎯", "🦊", "🐉", "🌊", "⚡"];

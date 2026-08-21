import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_ANON_KEY, SUPABASE_CONFIGURED, SUPABASE_SETUP_HINT, SUPABASE_URL } from "./config";

/**
 * Request-scoped client that reads the session from cookies. Use this in route
 * handlers to find out *who* is calling — never to hold privileged data.
 */
export async function supabaseServer() {
  if (!SUPABASE_CONFIGURED) throw new Error(SUPABASE_SETUP_HINT);
  const cookieStore = await cookies();

  return createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component, where cookies are read-only. The
          // proxy refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}

/**
 * The authenticated user, verified against the auth server.
 *
 * Always `getUser()`, never `getSession()` — the session comes from a cookie
 * the browser can forge, so it must not be trusted for authorization.
 */
export async function requireUser() {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

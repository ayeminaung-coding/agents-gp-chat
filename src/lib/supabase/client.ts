"use client";

import { createBrowserClient } from "@supabase/ssr";
import { SUPABASE_ANON_KEY, SUPABASE_CONFIGURED, SUPABASE_SETUP_HINT, SUPABASE_URL } from "./config";

let cached: ReturnType<typeof createBrowserClient> | null = null;

/**
 * Browser Supabase client. One instance per tab — a second client would race
 * the first on token refresh and log the user out.
 */
export function supabaseBrowser() {
  if (!SUPABASE_CONFIGURED) throw new Error(SUPABASE_SETUP_HINT);
  if (!cached) cached = createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return cached;
}

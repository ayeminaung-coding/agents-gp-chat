import { supabaseAdmin } from "./supabase/admin";
import { envApiKey } from "./upstream";

/**
 * Finds the API key for one provider on behalf of a verified user.
 *
 * The user's own key lives in Supabase Vault and is only reachable through a
 * definer function granted to the service role, so decryption happens here and
 * the plaintext never leaves this process. A server env var acts as the shared
 * fallback for users who have not brought their own key.
 *
 * `userId` must come from `requireUser()` — never from the request body.
 */
export async function resolveProviderKey(userId: string, providerId: string): Promise<string> {
  try {
    const admin = supabaseAdmin();
    const { data, error } = await admin.rpc("read_provider_key", {
      p_user: userId,
      p_provider_id: providerId,
    });
    if (!error && typeof data === "string" && data.trim()) return data.trim();
  } catch {
    // Service role unavailable — fall through to the env-var key rather than
    // failing outright, so a partially configured deployment still runs.
  }
  return envApiKey(providerId);
}

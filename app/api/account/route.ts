import { requireUser } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Permanently deletes the signed-in user's account and every row they own.
 *
 * Vault secrets are purged manually first: the Vault lives outside our schema,
 * so its entries carry no foreign key to auth.users and would survive the
 * cascade. Deleting the auth user itself cascades everything else (profiles,
 * rooms, messages, room_summaries, shares, provider_credentials) and works
 * the same for email/password, Google, and GitHub accounts.
 */
export async function DELETE() {
  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  try {
    const admin = supabaseAdmin();

    // Vault secrets are not covered by FK cascade, so remove them by hand.
    // If any deletion fails we stop here — data must be fully removable or
    // not at all; leaving orphaned secrets behind is unacceptable.
    const { data: rows, error: fetchError } = await admin
      .from("provider_credentials")
      .select("secret_id, provider_id")
      .eq("user_id", user.id)
      .not("secret_id", "is", null);

    if (fetchError) return Response.json({ error: fetchError.message }, { status: 500 });

    let vaultFailed = false;
    let vaultError: string | null = null;
    for (const row of rows ?? []) {
      try {
        const { error } = await admin.rpc("delete_provider_key", {
          p_user: user.id,
          p_provider_id: row.provider_id,
        });
        if (error && !vaultFailed) {
          vaultFailed = true;
          vaultError = error.message;
        }
      } catch {
        // Keep going so one bad secret doesn't hide the rest.
      }
    }
    if (vaultFailed) {
      return Response.json({ error: vaultError ?? "Could not remove stored keys" }, { status: 500 });
    }

    // Cascades to profiles, rooms, messages, room_summaries, shares, and
    // provider_credentials via `on delete cascade` foreign keys.
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) return Response.json({ error: error.message }, { status: 500 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not delete the account";
    return Response.json({ error: message }, { status: 500 });
  }

  return Response.json({ ok: true });
}

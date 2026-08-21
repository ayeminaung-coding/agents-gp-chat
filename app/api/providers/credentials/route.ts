import { requireUser } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { DEFAULT_PROVIDERS } from "@/data/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stores an API key in Supabase Vault.
 *
 * The key arrives once, over this request, and is handed straight to a definer
 * function that encrypts it. It is never written to a readable column and is
 * never sent back — the UI only ever sees the last four characters.
 */
export async function PUT(request: Request) {
  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  let body: { providerId?: string; apiKey?: string; baseUrl?: string; label?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON" }, { status: 400 });
  }

  const providerId = body.providerId?.trim();
  const apiKey = body.apiKey?.trim();
  if (!providerId) return Response.json({ error: "Missing providerId" }, { status: 400 });
  if (!apiKey) return Response.json({ error: "Missing apiKey" }, { status: 400 });

  const known = DEFAULT_PROVIDERS.find((p) => p.id === providerId);
  const baseUrl = body.baseUrl?.trim() || known?.baseUrl;
  if (!baseUrl) return Response.json({ error: "Missing baseUrl for a new provider" }, { status: 400 });

  try {
    const admin = supabaseAdmin();
    // p_user comes from the verified session, never from the request body.
    const { error } = await admin.rpc("store_provider_key", {
      p_user: user.id,
      p_provider_id: providerId,
      p_base_url: baseUrl,
      p_api_key: apiKey,
      p_label: body.label ?? known?.name ?? providerId,
    });
    if (error) return Response.json({ error: error.message }, { status: 500 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not store the key";
    return Response.json({ error: message }, { status: 500 });
  }

  return Response.json({ ok: true, lastFour: apiKey.slice(-4) });
}

/** Forgets a stored key, leaving the rest of the provider settings intact. */
export async function DELETE(request: Request) {
  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const providerId = new URL(request.url).searchParams.get("providerId");
  if (!providerId) return Response.json({ error: "Missing providerId" }, { status: 400 });

  try {
    const admin = supabaseAdmin();
    const { error } = await admin.rpc("delete_provider_key", {
      p_user: user.id,
      p_provider_id: providerId,
    });
    if (error) return Response.json({ error: error.message }, { status: 500 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not remove the key";
    return Response.json({ error: message }, { status: 500 });
  }

  return Response.json({ ok: true });
}

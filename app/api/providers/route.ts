import { requireUser, supabaseServer } from "@/lib/supabase/server";
import { hasServerKey } from "@/lib/upstream";
import { DEFAULT_PROVIDERS, effectiveBaseUrl, type Provider, type ProviderModel } from "@/data/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CredentialRow {
  provider_id: string;
  label: string;
  base_url: string;
  last_four: string;
  is_enabled: boolean;
  models: ProviderModel[];
}

/**
 * The caller's provider list: the built-in catalogue overlaid with whatever
 * they have saved, plus any custom providers they added.
 *
 * Deliberately never includes an API key — only `hasKey` and `lastFour`. The
 * `secret_id` column is not even granted to the `authenticated` role.
 */
export async function GET() {
  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("provider_credentials")
    .select("provider_id, label, base_url, last_four, is_enabled, models");

  if (error) return Response.json({ error: error.message }, { status: 500 });

  const rows = (data ?? []) as CredentialRow[];
  const byId = new Map(rows.map((r) => [r.provider_id, r]));

  const builtIns: Provider[] = DEFAULT_PROVIDERS.map((def) => {
    const saved = byId.get(def.id);
    return {
      ...def,
      baseUrl: effectiveBaseUrl(def.id, saved?.base_url, def.baseUrl),
      isEnabled: saved?.is_enabled ?? def.isEnabled,
      // A saved catalogue means the user synced from the API; prefer it.
      models: saved?.models?.length ? saved.models : def.models,
      hasKey: Boolean(saved?.last_four),
      lastFour: saved?.last_four ?? "",
      hasServerKey: hasServerKey(def.id),
    };
  });

  const knownIds = new Set(DEFAULT_PROVIDERS.map((p) => p.id));
  const customs: Provider[] = rows
    .filter((r) => !knownIds.has(r.provider_id))
    .map((r) => ({
      id: r.provider_id,
      name: r.label || r.provider_id,
      baseUrl: r.base_url,
      models: r.models ?? [],
      isEnabled: r.is_enabled,
      isBuiltIn: false,
      color: "#64748b",
      icon: "🧩",
      hasKey: Boolean(r.last_four),
      lastFour: r.last_four,
      hasServerKey: hasServerKey(r.provider_id),
    }));

  return Response.json({ providers: [...builtIns, ...customs] });
}

/** Saves the non-secret half of a provider: base URL, enabled flag, catalogue. */
export async function PATCH(request: Request) {
  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  let body: { providerId?: string; baseUrl?: string; label?: string; isEnabled?: boolean; models?: ProviderModel[] };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON" }, { status: 400 });
  }
  if (!body.providerId) return Response.json({ error: "Missing providerId" }, { status: 400 });

  const known = DEFAULT_PROVIDERS.find((p) => p.id === body.providerId);
  const supabase = await supabaseServer();

  const { error } = await supabase.from("provider_credentials").upsert(
    {
      user_id: user.id,
      provider_id: body.providerId,
      base_url: body.baseUrl ?? known?.baseUrl ?? "",
      label: body.label ?? known?.name ?? body.providerId,
      is_enabled: body.isEnabled ?? true,
      models: body.models ?? known?.models ?? [],
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,provider_id" }
  );

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}

/** Removes a custom provider entirely. Built-ins can only be disabled. */
export async function DELETE(request: Request) {
  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const providerId = new URL(request.url).searchParams.get("providerId");
  if (!providerId) return Response.json({ error: "Missing providerId" }, { status: 400 });
  if (DEFAULT_PROVIDERS.some((p) => p.id === providerId)) {
    return Response.json({ error: "Built-in providers cannot be deleted" }, { status: 400 });
  }

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from("provider_credentials")
    .delete()
    .eq("provider_id", providerId);

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}

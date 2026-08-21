import { listUpstreamModels, verifyCredentials, UpstreamError } from "@/lib/upstream";
import { requireUser } from "@/lib/supabase/server";
import { resolveProviderKey } from "@/lib/provider-keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Lists the models a provider actually exposes. Doubles as the connection
 * test in Settings › Providers: a successful listing proves the key works.
 */
export async function POST(request: Request) {
  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ ok: false, error: "Not signed in" }, { status: 401 });

  let body: { provider?: { id?: string; name?: string; baseUrl?: string }; apiKey?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Request body must be JSON" }, { status: 400 });
  }

  const identity = body.provider;
  if (!identity?.baseUrl || !identity.id) {
    return Response.json({ ok: false, error: "Missing provider (id and baseUrl are required)" }, { status: 400 });
  }

  // A key may be supplied inline so a new one can be tested before it is
  // saved; otherwise fall back to what is already stored for this user.
  const apiKey = body.apiKey?.trim() || (await resolveProviderKey(user.id, identity.id));
  if (!apiKey) {
    return Response.json(
      { ok: false, error: `No API key stored for ${identity.name || identity.id}.` },
      { status: 401 }
    );
  }

  const provider = { id: identity.id, name: identity.name, baseUrl: identity.baseUrl, apiKey };

  try {
    // Check the key first — some providers list models without auth, so a
    // listing on its own would report a broken key as working. `verified` is
    // false when the provider offers no way to prove the key before use.
    const { verified } = await verifyCredentials(provider, request.signal);
    const models = await listUpstreamModels(provider, request.signal);
    return Response.json({ ok: true, verified, models });
  } catch (err) {
    const status = err instanceof UpstreamError ? err.status : 502;
    const error = err instanceof Error ? err.message : "Could not reach provider";
    return Response.json({ ok: false, error }, { status: status >= 400 && status < 600 ? status : 502 });
  }
}

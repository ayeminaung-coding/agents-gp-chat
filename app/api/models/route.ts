import { listUpstreamModels, verifyCredentials, UpstreamError, type UpstreamProvider } from "@/lib/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Lists the models a provider actually exposes. Doubles as the connection
 * test in Settings › Providers: a successful listing proves the key works.
 */
export async function POST(request: Request) {
  let provider: UpstreamProvider;
  try {
    provider = (await request.json()).provider;
  } catch {
    return Response.json({ ok: false, error: "Request body must be JSON" }, { status: 400 });
  }

  if (!provider?.baseUrl || !provider.id) {
    return Response.json({ ok: false, error: "Missing provider (id and baseUrl are required)" }, { status: 400 });
  }

  try {
    // Check the key first — some providers list models without auth, so a
    // listing on its own would report a broken key as working.
    await verifyCredentials(provider, request.signal);
    const models = await listUpstreamModels(provider, request.signal);
    return Response.json({ ok: true, models });
  } catch (err) {
    const status = err instanceof UpstreamError ? err.status : 502;
    const error = err instanceof Error ? err.message : "Could not reach provider";
    return Response.json({ ok: false, error }, { status: status >= 400 && status < 600 ? status : 502 });
  }
}

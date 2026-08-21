import { openChatStream, UpstreamError, type ChatTurn } from "@/lib/upstream";
import { requireUser } from "@/lib/supabase/server";
import { resolveProviderKey } from "@/lib/provider-keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ChatBody {
  // Only the provider's identity and endpoint. The key is looked up on the
  // server from the caller's Vault credential — a key in the body is ignored.
  provider?: { id?: string; name?: string; baseUrl?: string };
  model?: string;
  system?: string;
  messages?: ChatTurn[];
  maxTokens?: number;
  temperature?: number;
}

export async function POST(request: Request) {
  let body: ChatBody;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON" }, { status: 400 });
  }

  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { provider, model, system, messages } = body;
  if (!provider?.baseUrl || !provider.id) {
    return Response.json({ error: "Missing provider (id and baseUrl are required)" }, { status: 400 });
  }
  if (!model) {
    return Response.json({ error: "Missing model id" }, { status: 400 });
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    return Response.json({ error: "Missing conversation messages" }, { status: 400 });
  }

  const apiKey = await resolveProviderKey(user.id, provider.id);
  if (!apiKey) {
    return Response.json(
      { error: `No API key stored for ${provider.name || provider.id}. Add one in Settings › Providers.` },
      { status: 401 }
    );
  }

  try {
    const stream = await openChatStream({
      provider: { id: provider.id, name: provider.name, baseUrl: provider.baseUrl, apiKey },
      model,
      system: system ?? "",
      messages,
      maxTokens: body.maxTokens,
      temperature: body.temperature,
      signal: request.signal,
    });

    return new Response(stream, {
      headers: {
        // NDJSON: one `TurnEvent` per line. A plain-text body could not carry
        // a failure that happens after the headers are already sent.
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        // Stops reverse proxies from buffering the token stream.
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    const status = err instanceof UpstreamError ? err.status : 502;
    const message = err instanceof Error ? err.message : "Upstream request failed";
    // `retryable` tells the caller whether waiting and asking again could work,
    // so a busy provider costs a pause rather than the agent's whole turn.
    const retryable = err instanceof UpstreamError ? err.retryable : false;
    return Response.json(
      { error: message, retryable },
      { status: status >= 400 && status < 600 ? status : 502 }
    );
  }
}

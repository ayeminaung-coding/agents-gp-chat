import { openChatStream, UpstreamError, type ChatTurn, type UpstreamProvider } from "@/lib/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ChatBody {
  provider?: UpstreamProvider;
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

  try {
    const stream = await openChatStream({
      provider,
      model,
      system: system ?? "",
      messages,
      maxTokens: body.maxTokens,
      temperature: body.temperature,
      signal: request.signal,
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        // Stops reverse proxies from buffering the token stream.
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    const status = err instanceof UpstreamError ? err.status : 502;
    const message = err instanceof Error ? err.message : "Upstream request failed";
    return Response.json({ error: message }, { status: status >= 400 && status < 600 ? status : 502 });
  }
}

import { hasServerKey } from "@/lib/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KNOWN_PROVIDERS = ["openrouter", "google", "opencode"];

/**
 * Reports which providers the server can already authenticate on its own, so
 * the client knows an agent is runnable without a key pasted in the browser.
 * Only booleans cross the wire — never the keys themselves.
 */
export async function GET() {
  const serverKeys: Record<string, boolean> = {};
  for (const id of KNOWN_PROVIDERS) serverKeys[id] = hasServerKey(id);
  return Response.json({ serverKeys });
}

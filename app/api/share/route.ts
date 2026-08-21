import { requireUser, supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { MAX_SHARED_BYTES, MAX_SHARED_MESSAGES, newShareId, type SharedSnapshot } from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Structural check on a snapshot built by the browser. */
function invalidSnapshot(snapshot: unknown): string | null {
  if (!snapshot || typeof snapshot !== "object") return "Missing snapshot";
  const s = snapshot as Partial<SharedSnapshot>;
  if (typeof s.v !== "number") return "Unrecognised snapshot version";
  if (!Array.isArray(s.messages)) return "Snapshot has no messages";
  if (s.messages.length === 0) return "Nothing to share yet";
  if (s.messages.length > MAX_SHARED_MESSAGES) return `A share holds at most ${MAX_SHARED_MESSAGES} messages`;
  if (!Array.isArray(s.roster)) return "Snapshot has no roster";
  return null;
}

/**
 * Freezes a transcript and hands back a short id.
 *
 * The snapshot is a copy on purpose: the link keeps showing what was shared
 * even after the room carries on, is compacted, or is deleted.
 */
export async function POST(request: Request) {
  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  let body: { roomId?: string | null; snapshot?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON" }, { status: 400 });
  }

  const problem = invalidSnapshot(body.snapshot);
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const snapshot = body.snapshot as SharedSnapshot;
  const size = JSON.stringify(snapshot).length;
  if (size > MAX_SHARED_BYTES) {
    return Response.json({ error: "This transcript is too large to share. Try sharing fewer messages." }, { status: 413 });
  }

  const id = newShareId();
  try {
    const admin = supabaseAdmin();
    const { error } = await admin.from("shares").insert({
      id,
      // From the verified session, never from the request body.
      user_id: user.id,
      room_id: body.roomId ?? null,
      title: snapshot.topic?.title ?? "",
      payload: snapshot,
      message_count: snapshot.messages.length,
    });
    if (error) return Response.json({ error: error.message }, { status: 500 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not create the link";
    return Response.json({ error: message }, { status: 500 });
  }

  return Response.json({ id });
}

/** The caller's own links, for the revoke list. Never includes the payload. */
export async function GET() {
  const user = await requireUser().catch(() => null);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("shares")
    .select("id, title, message_count, views, created_at")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return Response.json({ error: error.message }, { status: 500 });

  return Response.json({
    shares: (data ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      messageCount: row.message_count,
      views: row.views,
      createdAt: row.created_at,
    })),
  });
}

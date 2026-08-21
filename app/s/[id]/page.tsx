import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isShareId, type SharedSnapshot } from "@/lib/share";
import SharedDebate from "./SharedDebate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ShareRow {
  payload: SharedSnapshot;
  title: string;
  message_count: number;
  views: number;
}

/**
 * Resolves a share id.
 *
 * Deliberately uses the service-role client: `public.shares` grants nothing to
 * `anon`, so a viewer never touches the table directly. Knowing the id is the
 * only way to reach a snapshot, which is why the id is ten random characters.
 */
async function loadShare(id: string): Promise<ShareRow | null> {
  if (!isShareId(id)) return null;
  try {
    const { data, error } = await supabaseAdmin()
      .from("shares")
      .select("payload, title, message_count, views")
      .eq("id", id)
      .maybeSingle();
    // A revoked link and a broken deployment both render as "not found" to
    // the viewer, so the difference has to be visible in the server log.
    if (error) {
      console.error("[share] could not resolve", id, error.message);
      return null;
    }
    if (!data) return null;
    return data as ShareRow;
  } catch (err) {
    console.error("[share] share lookup failed", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const share = await loadShare(id);
  if (!share) return { title: "Debate not found" };

  const title = share.title || "Shared debate";
  const description = `An AI debate in ${share.message_count} messages.`;
  return {
    title,
    description,
    // The old `#share=` links could never do this: a fragment never reaches
    // the server, so no crawler ever saw the topic.
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary", title, description },
    robots: { index: false, follow: false },
  };
}

export default async function SharePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const share = await loadShare(id);
  if (!share) notFound();

  // Approximate on purpose: two simultaneous readers can collapse into one
  // count. A view counter is not worth a round trip through a locking RPC.
  void supabaseAdmin()
    .from("shares")
    .update({ views: share.views + 1 })
    .eq("id", id)
    .then(undefined, () => {});

  return <SharedDebate snapshot={share.payload} />;
}

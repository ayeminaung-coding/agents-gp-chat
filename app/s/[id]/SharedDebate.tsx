"use client";

import { useRouter } from "next/navigation";
import SharedView from "@/components/SharedView";
import { hydrate, type SharedSnapshot } from "@/lib/share";

/**
 * Rehydrates a stored snapshot in the browser.
 *
 * The raw snapshot crosses the server/client boundary rather than the
 * rehydrated one, so what travels stays plain JSON — timestamps become `Date`
 * objects only here, where `SharedView` needs them.
 */
export default function SharedDebate({ snapshot }: { snapshot: SharedSnapshot }) {
  const router = useRouter();
  const payload = hydrate(snapshot);

  if (!payload) {
    return (
      <div className="h-full w-full flex items-center justify-center px-6 text-center" style={{ background: "var(--background)" }}>
        <p style={{ color: "var(--muted-foreground)", fontFamily: "'Outfit', sans-serif" }}>
          This debate could not be read.
        </p>
      </div>
    );
  }

  return (
    <SharedView
      topic={payload.topic}
      messages={payload.messages}
      roster={payload.roster}
      onExit={() => router.push("/")}
    />
  );
}

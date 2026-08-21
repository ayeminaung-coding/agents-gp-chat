import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Landing point for an OAuth sign-in.
 *
 * The provider sends the browser back here with a one-time `code`. Trading it
 * for a session has to happen on the server: only a route handler may write
 * the session cookies through `cookies()`, and only cookies survive the full
 * page load the redirect causes.
 *
 * Nothing here renders — every path ends in a redirect to the app, because a
 * failed sign-in should drop the user back on a working page with a message
 * rather than on a Next error screen.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const origin = request.nextUrl.origin;

  const back = (authError?: string) =>
    NextResponse.redirect(
      new URL(authError ? `/?auth_error=${encodeURIComponent(authError)}` : "/", origin)
    );

  // Declining the consent screen sends back an error instead of a code.
  const providerError = params.get("error_description") ?? params.get("error");
  if (providerError) return back(providerError);

  const code = params.get("code");
  if (!code) return back("Sign-in did not complete. Please try again.");

  try {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return back(error.message);
  } catch (err) {
    return back(err instanceof Error ? err.message : "Could not reach Supabase.");
  }

  return back();
}

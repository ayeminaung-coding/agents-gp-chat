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

  // 303 rather than the 307 default: the callback is finished work, and the
  // browser should GET the app afresh instead of replaying this request.
  const home = () => NextResponse.redirect(new URL("/", origin), 303);

  /**
   * Sends the user home with a message the *app* wrote.
   *
   * `message` is never derived from the request. Anyone can point a victim at
   * /auth/callback?error_description=<anything>, so echoing the provider's
   * string into `auth_error` — which the auth modal renders as its own copy —
   * would let a stranger put arbitrary text in our UI. The raw value is worth
   * keeping, so it goes to the server log where only we can read it. The same
   * applies to a thrown error's `message`: also not app-authored copy.
   */
  const fail = (message: string, raw?: unknown) => {
    if (raw !== undefined) console.error("[auth/callback]", raw);
    return NextResponse.redirect(new URL(`/?auth_error=${encodeURIComponent(message)}`, origin), 303);
  };

  // Declining the consent screen sends back an error instead of a code.
  const providerError = params.get("error_description") ?? params.get("error");
  if (providerError) return fail("That sign-in was declined or failed. Please try again.", providerError);

  // Reached by a cancelled consent screen too, when the provider reports the
  // refusal in the URL fragment — which never reaches the server — instead of
  // the query string. The wording has to fit that as well as a malformed call.
  const code = params.get("code");
  if (!code) return fail("Sign-in did not complete. Please try again.");

  try {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return fail("Could not complete sign-in. Please try again.", error.message);
  } catch (err) {
    return fail("Could not complete sign-in. Please try again.", err);
  }

  return home();
}

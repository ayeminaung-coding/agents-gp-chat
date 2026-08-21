# Plan — PIN signup confirmation + Google/GitHub OAuth

## Context

AgentChat (Next.js 16 app router + Supabase). Today `register()` in
`src/store/auth.ts` calls `supabase.auth.signUp`, and when email confirmation
is on it gets a user but no session, so it returns
`{ ok: false, error: "Check your inbox to confirm your email, then sign in." }`
— a success reported as a failure. `src/components/AuthModal.tsx` is a
two-tab (login / register) email+password modal. There is no `app/auth/`
directory and no OAuth of any kind.

Goal: replace the emailed confirmation *link* with a 6-digit PIN entered in
the app, and add Google + GitHub as sign-in/sign-up methods.

## Global Constraints

- Next.js 16 app router. Route handlers follow the `route.ts` convention
  (`export async function GET(request: NextRequest)`). Consult
  `node_modules/next/dist/docs/` before using any Next API — this Next
  version has breaking changes vs. training data.
- Reuse the existing helpers. Browser: `supabaseBrowser()` from
  `src/lib/supabase/client.ts`. Server: `supabaseServer()` from
  `src/lib/supabase/server.ts`. Never construct a new Supabase client.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser; none of this work
  needs the service role.
- `src/store/auth.ts` must keep its existing exports working:
  `getCurrentUser`, `onAuthChange`, `login`, `logout`, `updateProfile`,
  `changePassword`, `AVATAR_OPTIONS`, the `User` interface. `src/App.tsx` and
  `src/components/SettingsModal.tsx` import from it.
- Every Supabase call stays wrapped in the file's existing try/catch +
  `describe(err, fallback)` idiom, so an unconfigured Supabase surfaces the
  setup hint rather than throwing.
- Styling: inline `style={{}}` with CSS custom properties (`var(--card)`,
  `var(--border)`, `var(--foreground)`, `var(--muted)`,
  `var(--muted-foreground)`, `var(--primary)`, `var(--accent)`) plus Tailwind
  utility classes, exactly as `AuthModal.tsx` already does. Fonts:
  `'Outfit', sans-serif` for body/buttons, `'JetBrains Mono', monospace` for
  the small uppercase field labels.
- The avatar decision is settled: OAuth users get the default emoji
  `🧑‍💻`. Do NOT store or render provider photo URLs — avatars are emoji
  strings everywhere in this app.
- OTP scope is settled: signup confirmation only. Do NOT add passwordless
  sign-in or a password-reset flow.
- There is no test framework in this repo (no test script, no vitest/jest).
  Verification is `npx tsc --noEmit` and `npm run build`, both clean.
- Do not reformat or restructure code you were not asked to change.

## Task 1: Auth store OTP + OAuth functions, callback route, profile migration

Files: `src/store/auth.ts` (modify), `app/auth/callback/route.ts` (new),
`supabase/migrations/20260822000000_oauth_profile_names.sql` (new).

### 1a. `register()` returns a three-way result

Replace the fake-error branch. Define and export:

```ts
export type RegisterResult =
  | { ok: true; user: User }
  | { ok: "pending"; email: string }
  | { ok: false; error: string };
```

`register(name, email, password, avatar)` keeps its current signature,
validation (password >= 6 chars), and `options: { data: { name, avatar } }`.
Normalize the email once with `email.trim().toLowerCase()` and return that
exact normalized string in the `pending` result — the verify call must use
the identical address Supabase was given.

- session present → `{ ok: true, user: await hydrate(data.user) }`
- user but no session → `{ ok: "pending", email: <normalized> }`
- no user → `{ ok: false, error: "Sign-up failed. Please try again." }`

Note: `register`'s declared return type is currently `Result<User>`. It
becomes `RegisterResult`. `login` keeps `Result<User>` unchanged.

### 1b. `verifySignupOtp(email, token)`

```ts
export async function verifySignupOtp(email: string, token: string): Promise<Result<User>>
```

- Strip whitespace from `token`. If the result is not exactly 6 digits,
  return `{ ok: false, error: "Enter the 6-digit code from your email." }`
  without calling Supabase.
- Call `supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: "signup" })`.
- On error return `{ ok: false, error: error.message }`. On success with no
  user return `{ ok: false, error: "That code did not work. Request a new one." }`.
- On success return `{ ok: true, user: await hydrate(data.user) }`.

### 1c. `resendSignupOtp(email)`

```ts
export async function resendSignupOtp(email: string): Promise<Result>
```

Calls `supabase.auth.resend({ type: "signup", email: email.trim().toLowerCase() })`.
Returns `{ ok: true }` or `{ ok: false, error: error.message }`.

### 1d. `signInWithProvider(provider)`

```ts
export type OAuthProvider = "google" | "github";
export async function signInWithProvider(provider: OAuthProvider): Promise<Result>
```

Calls `supabase.auth.signInWithOAuth({ provider, options: { redirectTo: `${window.location.origin}/auth/callback` } })`.
On success the browser navigates away, so the `{ ok: true }` return is only
reached if the redirect has not happened yet — that is fine. Return
`{ ok: false, error: error.message }` on error.

Add a short comment explaining that `@supabase/ssr`'s browser client uses the
PKCE flow and writes the code verifier to a cookie, which is what lets the
server-side callback route complete the exchange.

### 1e. `app/auth/callback/route.ts`

A `GET` route handler completing the OAuth redirect:

- Read `code` from `request.nextUrl.searchParams`.
- Supabase may redirect back with `error` / `error_description` params instead
  of a code (user cancelled the consent screen). Handle that first.
- With a code: `const supabase = await supabaseServer();` then
  `await supabase.auth.exchangeCodeForSession(code)`. `supabaseServer()`
  writes refreshed cookies through `cookies()`, which is allowed in a route
  handler, so the session persists.
- Success → redirect to `/`. Failure, missing code, or a provider error →
  redirect to `/?auth_error=<encoded message>`.
- Build redirect targets against `request.nextUrl.origin` so the app works on
  localhost and in deployment. Use `NextResponse.redirect`.
- Set `export const runtime = "nodejs";` and `export const dynamic = "force-dynamic";`
  to match the other route handlers in `app/api/`.
- Wrap the exchange in try/catch so an unconfigured Supabase redirects with an
  error rather than rendering a Next error page.

### 1f. Migration `supabase/migrations/20260822000000_oauth_profile_names.sql`

`public.handle_new_user()` currently falls back to
`split_part(new.email, '@', 1)` for the name. A GitHub account with a private
email can arrive with `new.email` NULL, making the whole expression NULL and
violating `profiles.name`'s NOT NULL — which aborts the trigger and fails the
entire OAuth sign-up.

`create or replace` the function, keeping `security definer` and
`set search_path = ''` exactly as the original has them, and keeping the
`on conflict (id) do nothing`. Widen only the name fallback chain to:
`name` → `full_name` → `user_name` → `split_part(new.email, '@', 1)` →
`'Member'`. Note that `nullif(..., '')` is needed around the `split_part`
result so an empty string does not win the coalesce.

Leave the `avatar` line exactly as it is — OAuth users take the emoji
default on purpose. Do not re-create the trigger; `create or replace
function` is enough, and the existing trigger keeps pointing at it. Open the
file with a comment explaining why the migration exists.

## Task 2: AuthModal — provider buttons and the PIN screen

File: `src/components/AuthModal.tsx` (modify). Depends on Task 1's exports.

### 2a. OAuth buttons

Above the existing form, on BOTH the login and register tabs: a "Continue with
Google" and a "Continue with GitHub" button, stacked, full width, then an
"or" divider rule between them and the email form. Match the existing button
metrics (`rounded-xl`, `py-3`, `'Outfit', sans-serif`). Style them as
secondary — `background: "var(--muted)"`, `border: "1px solid var(--border)"`,
`color: "var(--foreground)"` — so the primary purple submit button stays the
visual anchor. Include each provider's logo as a small inline `<svg>`
(Google's four-colour mark, GitHub's Octocat glyph); do not load remote images,
and do not add an icon dependency.

Clicking sets a `oauthLoading` state to the provider id (so only the clicked
button shows a pending state) and calls `signInWithProvider`. On an error
result, clear `oauthLoading` and show the message in the existing error box.
Disable both provider buttons and the submit button while any auth call is in
flight.

### 2b. The verify view

Add `"verify"` as a third view. Keep the `Tab` type as `"login" | "register"`
for the two-tab switcher and track the view separately, so returning from
verify restores a sensible tab. When `register()` returns `ok: "pending"`,
store the returned email in state and switch to the verify view.

The verify view replaces the tab switcher and the form with:

- A heading, and body text naming the address the code went to.
- A single 6-digit input: `inputMode="numeric"`, `autoComplete="one-time-code"`,
  `maxLength={6}`, `pattern="[0-9]*"`. Strip non-digits on change. Render it
  centred, large, with wide letter-spacing in `'JetBrains Mono', monospace`.
- Auto-submit once six digits are present, without also firing a second submit
  if the user then presses Enter or the button. Guard on the in-flight flag.
- A verify button (primary styling) for manual submit.
- A resend link with a 60-second cooldown counting down in its label, starting
  its cooldown when the verify view is first shown. On success show a
  confirmation message; on failure show the error.
- A "Use a different email" button returning to the register tab, which clears
  the code, the error, and the pending email.
- On successful verification call `onSuccess(res.user)`, same as login.

Clear the countdown interval on unmount and whenever the view changes, so it
cannot tick against an unmounted component.

### 2c. Surface `?auth_error`

On mount, read `auth_error` from `window.location.search`. If present, show it
in the existing error box and strip the parameter from the URL with
`window.history.replaceState` so a refresh does not resurrect it. Guard the
whole thing for SSR (`typeof window === "undefined"`).

## Task 3: SETUP.md

File: `SETUP.md` (modify). No code, no dependency on Tasks 1-2.

Rewrite section `## 3. Email confirmation (optional)` as a section covering
the PIN flow, and add a new section for OAuth. Keep the existing voice:
second person, terse, tables where they earn their place, and the existing
`##`/`###` heading rhythm. Renumber the sections that follow if needed.

The PIN section must say:
- Sign-up confirmation is on by default and the app now asks for a 6-digit
  code instead of telling you to click a link.
- To make the email carry the code, edit **Authentication → Emails → Confirm
  signup** in the Supabase dashboard and use `{{ .Token }}` where the default
  template uses `{{ .ConfirmationURL }}`. Show a minimal example template.
- Both work at once: Supabase mints the token and the link from the same
  signup, so an untouched template still sends a working link while the app
  asks for a PIN — which is the confusing half-state to avoid.
- Token validity is controlled by **Authentication → Sign In / Providers →
  Email OTP Expiration**.
- Turning **Confirm email** off skips the PIN screen entirely; the app signs
  you straight in. Useful while developing.

The OAuth section must cover Google and GitHub:
- The callback URL to register with each provider is Supabase's own:
  `https://<project-ref>.supabase.co/auth/v1/callback` — a common mistake is
  registering the app's `/auth/callback` there instead. The app's
  `/auth/callback` is where Supabase sends the browser afterwards.
- Google: create an OAuth client ID (Web application) in Google Cloud Console
  → APIs & Services → Credentials, add the Supabase callback as an authorized
  redirect URI, then paste the client ID and secret into **Authentication →
  Sign In / Providers → Google** and enable it.
- GitHub: Settings → Developer settings → OAuth Apps → New OAuth App;
  homepage `http://localhost:3000`, authorization callback the Supabase
  callback URL above; paste client ID and secret into **Authentication →
  Sign In / Providers → GitHub** and enable it.
- Add the site URL and redirect allow-list note: **Authentication → URL
  Configuration** needs `http://localhost:3000` as Site URL and
  `http://localhost:3000/**` in Redirect URLs, or the callback bounces.
- Note that a GitHub account with a private email may arrive without one, and
  that the profile trigger falls back to the GitHub username for the display
  name.
- Note that OAuth users get the default emoji avatar and can change it in
  Settings.
- The buttons appear on both tabs regardless; a provider that is not enabled
  in Supabase returns an error when clicked rather than being hidden.

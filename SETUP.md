# Setup

AgentChat needs a Supabase project (accounts, debate history, provider keys)
and at least one model provider key.

## 1. Supabase project

Create a project at [supabase.com](https://supabase.com), then from
**Project Settings → API** copy the project URL, the `anon` key, and the
`service_role` key.

```bash
cp .env.example .env.local
```

Fill in:

```
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>
SUPABASE_SERVICE_ROLE_KEY=<service role key>
```

The service-role key bypasses row level security and is the only route to
Vault. It must stay server-side — never give it a `NEXT_PUBLIC_` prefix.

## 2. Run the migrations

Paste each file in `supabase/migrations/`, oldest first, into the SQL editor in
the Supabase dashboard and run it, or apply them all with the CLI:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

It creates:

| Table | Holds |
| --- | --- |
| `profiles` | display name, avatar, plan, agent→model bindings |
| `rooms` | one debate room per row |
| `messages` | append-only transcript, ordered by a server-assigned `seq` |
| `room_summaries` | compaction summaries; superseded messages are kept |
| `provider_credentials` | base URL, enabled flag, model catalogue, `last_four` |
| `shares` | frozen transcript snapshots behind a short `/s/<id>` link |

Every table is protected by row level security keyed on `auth.uid()`.

`shares` grants nothing to `anon`: opening a share link goes through a route
handler that resolves the id with the service role, so the ten-character id is
the only thing that reaches a snapshot.

## 3. Sign-up confirmation (PIN)

Confirmation is on by default, and the app asks for a 6-digit code rather
than telling you to click a link. To make the confirmation email carry that
code, edit **Authentication → Emails → Confirm signup** in the Supabase
dashboard and swap `{{ .ConfirmationURL }}` for `{{ .Token }}`:

```html
<h2>Confirm your signup</h2>
<p>Enter this code in AgentChat:</p>
<p><strong>{{ .Token }}</strong></p>
```

Both work at once — Supabase mints the token and the link from the same
signup, so leaving the template untouched still sends a working link while
the app asks for a PIN. That's the confusing half-state to avoid: edit the
template so the email matches what the app actually asks for.

Token validity is controlled by **Authentication → Sign In / Providers →
Email OTP Expiration**.

Turning **Confirm email** off skips the PIN screen entirely; the app signs
you straight in. Useful while developing.

## 4. OAuth (Google and GitHub)

The callback URL to register with each provider is Supabase's own:

```
https://<project-ref>.supabase.co/auth/v1/callback
```

A common mistake is registering the app's `/auth/callback` there instead —
that route is where Supabase sends the browser back *after* it handles the
provider callback, not where the provider should redirect to.

**Google**: in Google Cloud Console → APIs & Services → Credentials, create
an OAuth client ID (Web application), add the Supabase callback above as an
authorized redirect URI, then paste the client ID and secret into
**Authentication → Sign In / Providers → Google** and enable it.

**GitHub**: in Settings → Developer settings → OAuth Apps → New OAuth App,
set the homepage to `http://localhost:3000` and the authorization callback
to the Supabase callback URL above; paste the client ID and secret into
**Authentication → Sign In / Providers → GitHub** and enable it.

Either way, **Authentication → URL Configuration** needs
`http://localhost:3000` as Site URL and `http://localhost:3000/**` in
Redirect URLs, or the callback bounces.

A GitHub account with a private email may arrive without one; the profile
trigger falls back through `name` → `full_name` → `user_name` → the email
local-part → `Member`, so a private-email GitHub account still gets a
usable display name from its username.

OAuth users get the default emoji avatar like everyone else, and can change
it in Settings.

The Google and GitHub buttons appear on both tabs regardless of whether
either provider is enabled in Supabase — a disabled provider returns an
error when clicked rather than being hidden.

## 5. Provider keys

Start the app, sign up, then open **Settings → Providers** and paste an
[OpenRouter](https://openrouter.ai/keys) key. One OpenRouter key covers all six
default debaters. Press **Test & sync** to verify it and pull that account's
real model catalogue.

Alternatively set `OPENROUTER_API_KEY` in `.env.local` as a shared fallback for
users who have not brought their own key.

### Built-in providers

Five providers ship configured. Each takes a key in **Settings → Providers**,
or an env var as a shared fallback.

| Provider | Key | Env var | Free models |
| --- | --- | --- | --- |
| [OpenRouter](https://openrouter.ai/keys) | `sk-or-…` | `OPENROUTER_API_KEY` | Every `:free` model, plus [`openrouter/free`](https://openrouter.ai/openrouter/free), which routes to one at random |
| [Google AI](https://aistudio.google.com/apikey) | `AIza…` | `GOOGLE_API_KEY` | All Gemini models have a free tier |
| [OpenCode Zen](https://opencode.ai/docs/zen/) | — | `OPENCODE_API_KEY` | The `-free` models and `big-pickle` |
| [Groq](https://console.groq.com/keys) | `gsk_…` | `GROQ_API_KEY` | All of them — the Free plan rate-limits rather than bills |
| [Mistral](https://console.mistral.ai/api-keys) | — | `MISTRAL_API_KEY` | All of them — the free Experiment plan rate-limits rather than bills |

Only OpenRouter reports a price per model in its API. For the others the free
tier is decided by `freeByPolicy()` in `src/lib/upstream.ts` from what each
provider documents — that flag is what drives the **free only** filter and the
default model an agent gets when you switch it to a new provider.

Groq and Mistral both gate `/models` behind the key, so **Test & sync** there is
a real credential check. OpenRouter and OpenCode serve it publicly, so the test
reports that the key itself is only checked on first use.

### Models that need an opt-in

Some models are listed, and even free, but refuse every call until someone opts
in with the provider directly. Mistral's `labs-` models answer `403 … an admin
must enable them in your organization settings` until they are turned on at
[admin.mistral.ai](https://admin.mistral.ai/plateforme/privacy); OpenCode's
contributor tier behaves the same way.

`gatedByPolicy()` in `src/lib/upstream.ts` marks these. They stay in the picker
tagged **needs opt-in**, but they are never enabled by a sync and never chosen
as an agent's default — otherwise the cheapest-looking model in the catalogue
becomes the one that cannot answer.

## How keys are stored

A key is sent to `PUT /api/providers/credentials` exactly once. The route
verifies the session, then hands the key to `store_provider_key`, a
`SECURITY DEFINER` function granted only to `service_role`, which encrypts it
into Supabase Vault and stores the secret id.

The browser never receives a key back. The `secret_id` column is not granted to
the `authenticated` role at all, so even a direct PostgREST query with the
user's own token cannot read it — only `last_four` is exposed, so you can tell
which key is stored.

## Running

```bash
npm run dev     # http://localhost:3000
npm run build
```

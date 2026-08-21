-- AgentChat schema: profiles, debate rooms, message history, and
-- Vault-backed provider credentials.
--
-- Every table is protected by row level security keyed on auth.uid(), so a
-- user only ever sees their own rooms, messages and credentials.

create extension if not exists "pgcrypto" with schema extensions;
create extension if not exists "supabase_vault" with schema "vault";

/* ──────────────────────────────────────────────────────────────
   Profiles — the app-level half of an auth.users row
   ────────────────────────────────────────────────────────────── */

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text        not null default '',
  avatar      text        not null default '🧑‍💻',
  plan        text        not null default 'free' check (plan in ('free', 'pro')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles are self-readable"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy "profiles are self-writable"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- A profile must exist the moment a user signs up, otherwise the first
-- request after registration has nothing to read.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, name, avatar)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'avatar', '🧑‍💻')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

/* ──────────────────────────────────────────────────────────────
   Rooms
   ────────────────────────────────────────────────────────────── */

create table public.rooms (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid        not null references auth.users (id) on delete cascade,
  topic_id      text,
  title         text,
  category      text,
  prompt        text,
  context_limit integer     not null default 128000,
  auto_compact  boolean     not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index rooms_user_created_idx on public.rooms (user_id, created_at);

alter table public.rooms enable row level security;

create policy "rooms are owner-only"
  on public.rooms for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

/* ──────────────────────────────────────────────────────────────
   Compaction summaries
   ────────────────────────────────────────────────────────────── */

-- Compacting a room shrinks what is sent to the models; it must not destroy
-- the transcript. Superseded messages stay in place and point at the summary
-- that now stands in for them.
create table public.room_summaries (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid        not null references public.rooms (id) on delete cascade,
  content    text        not null,
  from_seq   bigint      not null,
  to_seq     bigint      not null,
  created_at timestamptz not null default now()
);

create index room_summaries_room_idx on public.room_summaries (room_id, from_seq);

alter table public.room_summaries enable row level security;

create policy "summaries follow their room"
  on public.room_summaries for all to authenticated
  using (exists (
    select 1 from public.rooms r
    where r.id = room_id and r.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.rooms r
    where r.id = room_id and r.user_id = (select auth.uid())
  ));

/* ──────────────────────────────────────────────────────────────
   Messages
   ────────────────────────────────────────────────────────────── */

create table public.messages (
  id             uuid primary key default gen_random_uuid(),
  room_id        uuid        not null references public.rooms (id) on delete cascade,
  -- Monotonic per room. Ordering by created_at is unsafe: two agent turns can
  -- land in the same millisecond.
  seq            bigint      not null,
  -- An agent id from src/data/agents.ts, or '__user__' / '__system__'.
  agent_id       text        not null,
  content        text        not null default '',
  -- The agent this message answers, matching how the UI threads replies.
  reply_to_agent text,
  reactions      jsonb       not null default '{}'::jsonb,
  is_pinned      boolean     not null default false,
  -- Captured per message so a transcript stays truthful after an agent is
  -- rebound to a different model.
  model          text,
  provider_id    text,
  superseded_by  uuid references public.room_summaries (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (room_id, seq)
);

create index messages_room_seq_idx on public.messages (room_id, seq);

alter table public.messages enable row level security;

create policy "messages follow their room"
  on public.messages for all to authenticated
  using (exists (
    select 1 from public.rooms r
    where r.id = room_id and r.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.rooms r
    where r.id = room_id and r.user_id = (select auth.uid())
  ));

-- Assign seq server-side. The advisory lock serialises inserts into one room
-- so two agents finishing at once cannot claim the same number.
create or replace function public.assign_message_seq()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.seq is null then
    perform pg_advisory_xact_lock(hashtext(new.room_id::text));
    select coalesce(max(m.seq), 0) + 1
      into new.seq
      from public.messages m
     where m.room_id = new.room_id;
  end if;
  return new;
end;
$$;

create trigger messages_assign_seq
  before insert on public.messages
  for each row execute function public.assign_message_seq();

-- Keep rooms.updated_at meaningful for the room list ordering.
create or replace function public.touch_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.rooms set updated_at = now() where id = new.room_id;
  return new;
end;
$$;

create trigger messages_touch_room
  after insert on public.messages
  for each row execute function public.touch_room();

/* ──────────────────────────────────────────────────────────────
   Provider credentials
   ────────────────────────────────────────────────────────────── */

create table public.provider_credentials (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users (id) on delete cascade,
  provider_id text        not null,
  label       text        not null default '',
  base_url    text        not null,
  -- Points into vault.secrets. Never exposed to the browser; see the column
  -- grants below.
  secret_id   uuid,
  last_four   text        not null default '',
  is_enabled  boolean     not null default true,
  models      jsonb       not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, provider_id)
);

alter table public.provider_credentials enable row level security;

create policy "credentials are owner-only"
  on public.provider_credentials for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- RLS alone would still let the owner read secret_id and walk the vault.
-- Column grants keep that id server-side; the browser sees only last_four.
revoke all on public.provider_credentials from anon, authenticated;

grant select (id, user_id, provider_id, label, base_url, last_four, is_enabled, models, created_at, updated_at)
  on public.provider_credentials to authenticated;

grant insert (user_id, provider_id, label, base_url, is_enabled, models),
      update (label, base_url, is_enabled, models, updated_at),
      delete
  on public.provider_credentials to authenticated;

/* ── Vault access ──
   These run as definer and are granted to service_role only. Route handlers
   authenticate the user with the SSR client first, then call these with the
   verified user id — the anon/authenticated roles can never invoke them. */

create or replace function public.store_provider_key(
  p_user        uuid,
  p_provider_id text,
  p_base_url    text,
  p_api_key     text,
  p_label       text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret_id uuid;
  v_name      text := format('provider_key:%s:%s', p_user, p_provider_id);
begin
  select secret_id into v_secret_id
    from public.provider_credentials
   where user_id = p_user and provider_id = p_provider_id;

  if v_secret_id is null then
    v_secret_id := vault.create_secret(p_api_key, v_name, 'AgentChat provider key');
  else
    perform vault.update_secret(v_secret_id, p_api_key, v_name, 'AgentChat provider key');
  end if;

  insert into public.provider_credentials
    (user_id, provider_id, base_url, label, secret_id, last_four, updated_at)
  values
    (p_user, p_provider_id, p_base_url, p_label, v_secret_id, right(p_api_key, 4), now())
  on conflict (user_id, provider_id) do update
    set base_url  = excluded.base_url,
        label     = case when excluded.label = '' then public.provider_credentials.label else excluded.label end,
        secret_id = excluded.secret_id,
        last_four = excluded.last_four,
        updated_at = now();
end;
$$;

create or replace function public.read_provider_key(p_user uuid, p_provider_id text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  select s.decrypted_secret
    into v_key
    from public.provider_credentials c
    join vault.decrypted_secrets s on s.id = c.secret_id
   where c.user_id = p_user
     and c.provider_id = p_provider_id
     and c.is_enabled;
  return v_key;
end;
$$;

create or replace function public.delete_provider_key(p_user uuid, p_provider_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret_id uuid;
begin
  select secret_id into v_secret_id
    from public.provider_credentials
   where user_id = p_user and provider_id = p_provider_id;

  update public.provider_credentials
     set secret_id = null, last_four = '', updated_at = now()
   where user_id = p_user and provider_id = p_provider_id;

  if v_secret_id is not null then
    delete from vault.secrets where id = v_secret_id;
  end if;
end;
$$;

revoke all on function public.store_provider_key(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.read_provider_key(uuid, text)                     from public, anon, authenticated;
revoke all on function public.delete_provider_key(uuid, text)                   from public, anon, authenticated;

grant execute on function public.store_provider_key(uuid, text, text, text, text) to service_role;
grant execute on function public.read_provider_key(uuid, text)                     to service_role;
grant execute on function public.delete_provider_key(uuid, text)                   to service_role;

/* ──────────────────────────────────────────────────────────────
   Realtime — lets a second tab follow a running debate
   ────────────────────────────────────────────────────────────── */

alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.rooms;

/* ──────────────────────────────────────────────────────────────
   Agent bindings — which provider and model each debater uses.
   Kept on the profile so the setup follows the account, not the browser.
   ────────────────────────────────────────────────────────────── */

alter table public.profiles
  add column if not exists agent_bindings jsonb not null default '{}'::jsonb;

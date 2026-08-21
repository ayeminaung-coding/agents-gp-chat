-- Widen the profile-name fallback so OAuth sign-ups cannot fail.
--
-- The original trigger fell back to `split_part(new.email, '@', 1)`, which is
-- NULL when the email is NULL — and GitHub sends no email at all for accounts
-- that keep theirs private. A NULL name violates profiles.name NOT NULL, the
-- insert aborts, and the aborted trigger takes the whole sign-up down with it.
-- Google and GitHub also spell the display name differently in their claims,
-- so try each of them before falling back at all.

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
    -- Every term is wrapped in nullif: coalesce only skips NULL, and an empty
    -- string would win it and produce a blank name. GitHub really does send
    -- '' for an account with no display name set, so this is not theoretical.
    coalesce(
      nullif(new.raw_user_meta_data ->> 'name', ''),       -- password sign-up, and Google
      nullif(new.raw_user_meta_data ->> 'full_name', ''),  -- Google, when 'name' is absent
      nullif(new.raw_user_meta_data ->> 'user_name', ''),  -- GitHub handle
      nullif(split_part(new.email, '@', 1), ''),
      'Member'
    ),
    -- Left alone on purpose: OAuth users get the emoji default, and we never
    -- store the provider's photo URL.
    coalesce(new.raw_user_meta_data ->> 'avatar', '🧑‍💻')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Friends & social (optional). Everything is private until the user opts in.
--
-- Model
--  * profiles: public face of an account (handle, display name, avatar colour/initials) — visible
--    to yourself, your friends and people in a challenge with you. Nothing else lives here.
--  * social_settings: the owner-only privacy switches. All default to off.
--  * friend_invites → redeem_invite() → friendships (one row per pair, user_a < user_b).
--  * blocks: hide each other completely; block_user() also ends the friendship.
--  * feed_posts: finished-workout summaries and PRs. Typed columns only: there is no column (and
--    no JSON key) that can hold body weight, nutrition, photos or health data.
--  * shared_items (+ recipients): template / program snapshots sent to chosen friends.
--  * challenges (+ members): leaderboards computed from posted workouts only.
-- Writes that need invariants go through SECURITY DEFINER RPCs; simple owner-only writes use RLS.
-- Helpers live in schema `private`, which must not be exposed through the Data API.

-- ───────────── Helpers ─────────────

-- The caller, if signed in with a full (email) account; null for anonymous and signed-out users.
create or replace function private.me() returns uuid
language sql stable set search_path = '' as $$
  select case when coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then null else auth.uid() end
$$;

create or replace function private.require_me() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  u uuid := private.me();
begin
  if u is null then
    raise exception 'sign in with email to use Friends' using errcode = '28000';
  end if;
  return u;
end $$;

-- ───────────── Tables ─────────────

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  handle text not null unique check (handle ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40 and display_name !~ '[[:cntrl:]]'),
  avatar_color text not null default 'lime' check (avatar_color in ('lime', 'blue', 'violet', 'pink', 'orange', 'teal', 'red', 'yellow')),
  avatar_initials text check (avatar_initials is null or avatar_initials ~ '^[[:alnum:]]{1,2}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.social_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  share_workouts boolean not null default false,
  share_prs boolean not null default false,
  auto_post_workouts boolean not null default false,
  auto_share_prs boolean not null default false,
  appear_in_challenges boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.friend_invites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  code text not null unique check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{12}$'),
  max_uses integer not null default 1 check (max_uses between 1 and 10),
  uses integer not null default 0 check (uses >= 0 and uses <= max_uses),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);
create index friend_invites_owner on public.friend_invites (owner_id);

create table public.friendships (
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
create index friendships_b on public.friendships (user_b);

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked on public.blocks (blocked_id);

create table public.feed_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('workout', 'pr')),
  source_id text not null check (char_length(source_id) between 1 and 128),
  title text not null check (char_length(btrim(title)) between 1 and 80 and title !~ '[[:cntrl:]]'),
  performed_on date not null,
  -- workout summary
  duration_sec integer check (duration_sec between 0 and 86400),
  exercise_count integer check (exercise_count between 0 and 100),
  set_count integer check (set_count between 0 and 2000),
  volume_kg numeric(10, 1) check (volume_kg between 0 and 2000000),
  exercises jsonb,
  -- personal record
  pr_kind text check (pr_kind in ('weight', 'e1rm', 'reps_at_weight', 'set_volume', 'session_volume', 'reps', 'duration', 'distance')),
  pr_value numeric(12, 2) check (pr_value between 0 and 10000000),
  pr_weight_kg numeric(8, 2) check (pr_weight_kg between 0 and 2000),
  pr_reps integer check (pr_reps between 0 and 10000),
  created_at timestamptz not null default now(),
  unique (author_id, kind, source_id),
  constraint feed_workout_shape check (kind <> 'workout' or (duration_sec is not null and exercise_count is not null and set_count is not null and volume_kg is not null and exercises is not null
                                                             and pr_kind is null and pr_value is null and pr_weight_kg is null and pr_reps is null)),
  constraint feed_pr_shape check (kind <> 'pr' or (pr_kind is not null and pr_value is not null and exercises is null
                                                   and duration_sec is null and exercise_count is null and set_count is null and volume_kg is null))
);
create index feed_posts_author on public.feed_posts (author_id, created_at desc);
create index feed_posts_challenge on public.feed_posts (author_id, kind, performed_on);

create table public.feed_kudos (
  post_id uuid not null references public.feed_posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index feed_kudos_user on public.feed_kudos (user_id);

create table public.shared_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('template', 'program')),
  title text not null check (char_length(btrim(title)) between 1 and 80 and title !~ '[[:cntrl:]]'),
  snapshot jsonb not null check (octet_length(snapshot::text) <= 262144),
  created_at timestamptz not null default now()
);
create index shared_items_owner on public.shared_items (owner_id, created_at desc);

create table public.shared_item_recipients (
  item_id uuid not null references public.shared_items (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  primary key (item_id, recipient_id)
);
create index shared_item_recipients_recipient on public.shared_item_recipients (recipient_id);

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 60 and title !~ '[[:cntrl:]]'),
  metric text not null check (metric in ('workouts', 'sets', 'volume')),
  starts_on date not null,
  ends_on date not null,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on <= starts_on + 92)
);
create index challenges_owner on public.challenges (owner_id);

create table public.challenge_members (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (challenge_id, user_id)
);
create index challenge_members_user on public.challenge_members (user_id);

create table private.rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  window_start timestamptz not null default now(),
  hits integer not null default 0,
  primary key (user_id, action)
);
alter table private.rate_limits enable row level security;

-- ───────────── Relationship helpers (used by policies; SECURITY DEFINER so they can read
-- tables the caller cannot, but they only ever answer questions about the caller) ─────────────

create or replace function private.blocked(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks b
                 where (b.blocker_id = private.me() and b.blocked_id = other)
                    or (b.blocker_id = other and b.blocked_id = private.me()))
$$;

create or replace function private.is_friend(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.me() is not null and other is not null and other <> private.me()
     and exists (select 1 from public.friendships f where f.user_a = least(private.me(), other) and f.user_b = greatest(private.me(), other))
     and not private.blocked(other)
$$;

create or replace function private.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.challenge_members m where m.challenge_id = cid and m.user_id = private.me())
$$;

create or replace function private.co_member(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.me() is not null and other <> private.me() and not private.blocked(other)
     and exists (select 1 from public.challenge_members a join public.challenge_members b on b.challenge_id = a.challenge_id
                 join public.social_settings s on s.user_id = b.user_id and s.appear_in_challenges
                 where a.user_id = private.me() and b.user_id = other)
$$;

-- Blockers keep seeing the name of people they blocked (so they can unblock); never the reverse.
create or replace function private.can_see_profile(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.me() is not null
     and (target = private.me() or private.is_friend(target) or private.co_member(target)
          or exists (select 1 from public.blocks b where b.blocker_id = private.me() and b.blocked_id = target))
$$;

-- Is `author` currently sharing posts of this kind?
create or replace function private.shares(author uuid, post_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select case post_kind when 'workout' then s.share_workouts when 'pr' then s.share_prs else false end
                   from public.social_settings s where s.user_id = author), false)
$$;

create or replace function private.can_see_post(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.feed_posts p
                 where p.id = pid and (p.author_id = private.me() or (private.is_friend(p.author_id) and private.shares(p.author_id, p.kind))))
$$;

create or replace function private.owns_item(iid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shared_items i where i.id = iid and i.owner_id = private.me())
$$;

create or replace function private.received_item(iid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shared_item_recipients r join public.shared_items i on i.id = r.item_id
                 where r.item_id = iid and r.recipient_id = private.me() and private.is_friend(i.owner_id))
$$;

create or replace function private.can_see_challenge(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.challenges c
                 where c.id = cid and (c.owner_id = private.me() or private.is_member(cid) or private.is_friend(c.owner_id)))
$$;

-- Fixed-window rate limit for the caller; raises when exceeded. Server-side writes (service role,
-- no JWT subject) are not limited.
create or replace function private.rate_hit(p_action text, p_max integer, p_window interval) returns void
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if auth.uid() is null then
    return;
  end if;
  insert into private.rate_limits as r (user_id, action, window_start, hits)
  values (auth.uid(), p_action, now(), 1)
  on conflict (user_id, action) do update
    set hits = case when r.window_start < now() - p_window then 1 else r.hits + 1 end,
        window_start = case when r.window_start < now() - p_window then now() else r.window_start end
  returning hits into n;
  if n > p_max then
    raise exception 'too many requests, try again later' using errcode = '54000';
  end if;
end $$;

-- Workout summary exercises: [{ "name": text(1–80), "sets": 0–100, "reps": 0–10000 }], at most 40.
create or replace function private.valid_exercise_summary(j jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  e jsonb;
  k text;
begin
  if j is null then return true; end if;
  if jsonb_typeof(j) <> 'array' or jsonb_array_length(j) > 40 then return false; end if;
  for e in select value from jsonb_array_elements(j) loop
    if jsonb_typeof(e) <> 'object' then return false; end if;
    for k in select jsonb_object_keys(e) loop
      if k not in ('name', 'sets', 'reps') then return false; end if;
    end loop;
    if jsonb_typeof(e -> 'name') is distinct from 'string' or char_length(e ->> 'name') not between 1 and 80 or (e ->> 'name') ~ '[[:cntrl:]]' then return false; end if;
    if jsonb_typeof(e -> 'sets') is distinct from 'number' or (e ->> 'sets')::numeric not between 0 and 100 then return false; end if;
    if e ? 'reps' then
      if jsonb_typeof(e -> 'reps') <> 'number' or (e ->> 'reps')::numeric not between 0 and 10000 then return false; end if;
    end if;
  end loop;
  return true;
end $$;

alter table public.feed_posts add constraint feed_exercises_shape check (private.valid_exercise_summary(exercises));

-- Shared snapshots: only the keys the app writes (deep validation happens again on import).
create or replace function private.valid_snapshot(p_kind text, j jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  k text;
begin
  if j is null or jsonb_typeof(j) <> 'object' then return false; end if;
  for k in select jsonb_object_keys(j) loop
    if k not in ('format', 'version', 'kind', 'template', 'program', 'templates', 'exercises') then return false; end if;
  end loop;
  return j ->> 'format' = 'forge-share' and j ->> 'kind' = p_kind and jsonb_typeof(j -> 'version') = 'number';
end $$;

alter table public.shared_items add constraint shared_snapshot_shape check (private.valid_snapshot(kind, snapshot));

-- ───────────── Triggers ─────────────

create or replace function private.on_profile_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.social_settings (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger profiles_settings after insert on public.profiles for each row execute function private.on_profile_created();

create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger profiles_touch before update on public.profiles for each row execute function private.touch_updated_at();
create trigger social_settings_touch before update on public.social_settings for each row execute function private.touch_updated_at();

create or replace function private.on_feed_post() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now();
  if new.performed_on < date '2000-01-01' or new.performed_on > (now() at time zone 'utc')::date + 1 then
    raise exception 'performed_on is out of range' using errcode = '22023';
  end if;
  perform private.rate_hit('post', 60, interval '1 day');
  return new;
end $$;
create trigger feed_posts_check before insert on public.feed_posts for each row execute function private.on_feed_post();

create or replace function private.on_kudos() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now();
  perform private.rate_hit('kudos', 300, interval '1 day');
  return new;
end $$;
create trigger feed_kudos_check before insert on public.feed_kudos for each row execute function private.on_kudos();

-- Ending a friendship withdraws what the two shared with each other.
create or replace function private.on_friendship_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.shared_item_recipients r using public.shared_items i
   where i.id = r.item_id and ((i.owner_id = old.user_a and r.recipient_id = old.user_b) or (i.owner_id = old.user_b and r.recipient_id = old.user_a));
  delete from public.feed_kudos k using public.feed_posts p
   where p.id = k.post_id and ((p.author_id = old.user_a and k.user_id = old.user_b) or (p.author_id = old.user_b and k.user_id = old.user_a));
  return old;
end $$;
create trigger friendships_cleanup after delete on public.friendships for each row execute function private.on_friendship_deleted();

-- ───────────── Row-level security ─────────────

alter table public.profiles enable row level security;
alter table public.social_settings enable row level security;
alter table public.friend_invites enable row level security;
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;
alter table public.feed_posts enable row level security;
alter table public.feed_kudos enable row level security;
alter table public.shared_items enable row level security;
alter table public.shared_item_recipients enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_members enable row level security;

create policy "profiles: visible to self, friends, challenge mates" on public.profiles for select to authenticated using (private.can_see_profile(id));
create policy "profiles: create own" on public.profiles for insert to authenticated with check (id = private.me());
create policy "profiles: edit own" on public.profiles for update to authenticated using (id = private.me()) with check (id = private.me());
create policy "profiles: delete own" on public.profiles for delete to authenticated using (id = private.me());

create policy "settings: own" on public.social_settings for select to authenticated using (user_id = private.me());
create policy "settings: edit own" on public.social_settings for update to authenticated using (user_id = private.me()) with check (user_id = private.me());

create policy "invites: own" on public.friend_invites for select to authenticated using (owner_id = private.me());
create policy "invites: revoke own" on public.friend_invites for delete to authenticated using (owner_id = private.me());

create policy "friendships: own" on public.friendships for select to authenticated using (private.me() in (user_a, user_b));
create policy "friendships: remove own" on public.friendships for delete to authenticated using (private.me() in (user_a, user_b));

create policy "blocks: own" on public.blocks for select to authenticated using (blocker_id = private.me());
create policy "blocks: unblock own" on public.blocks for delete to authenticated using (blocker_id = private.me());

create policy "posts: author and sharing friends" on public.feed_posts for select to authenticated
  using (author_id = private.me() or (private.is_friend(author_id) and private.shares(author_id, kind)));
create policy "posts: create own when sharing is on" on public.feed_posts for insert to authenticated
  with check (author_id = private.me() and private.shares(author_id, kind));
create policy "posts: delete own" on public.feed_posts for delete to authenticated using (author_id = private.me());

create policy "kudos: visible with the post" on public.feed_kudos for select to authenticated
  using (private.can_see_post(post_id) and (user_id = private.me() or private.can_see_profile(user_id)));
create policy "kudos: give on friends' posts" on public.feed_kudos for insert to authenticated
  with check (user_id = private.me() and private.can_see_post(post_id) and not exists (select 1 from public.feed_posts p where p.id = post_id and p.author_id = private.me()));
create policy "kudos: take back own" on public.feed_kudos for delete to authenticated using (user_id = private.me());

create policy "shared: owner and recipients" on public.shared_items for select to authenticated using (owner_id = private.me() or private.received_item(id));
create policy "shared: delete own" on public.shared_items for delete to authenticated using (owner_id = private.me());

create policy "recipients: owner and recipient" on public.shared_item_recipients for select to authenticated using (recipient_id = private.me() or private.owns_item(item_id));
create policy "recipients: unshare or dismiss" on public.shared_item_recipients for delete to authenticated using (recipient_id = private.me() or private.owns_item(item_id));

create policy "challenges: owner, members, owner's friends" on public.challenges for select to authenticated using (private.can_see_challenge(id));
create policy "challenges: delete own" on public.challenges for delete to authenticated using (owner_id = private.me());

create policy "members: visible to members" on public.challenge_members for select to authenticated
  using (user_id = private.me() or (private.is_member(challenge_id) and not private.blocked(user_id)));
create policy "members: leave, or owner removes" on public.challenge_members for delete to authenticated
  using (user_id = private.me() or exists (select 1 from public.challenges c where c.id = challenge_id and c.owner_id = private.me()));

-- Column-level write limits on top of RLS.
revoke all on public.profiles, public.social_settings, public.friend_invites, public.friendships, public.blocks, public.feed_posts, public.feed_kudos,
  public.shared_items, public.shared_item_recipients, public.challenges, public.challenge_members from anon, authenticated;
grant select, delete on public.profiles, public.social_settings, public.friend_invites, public.friendships, public.blocks, public.feed_posts, public.feed_kudos,
  public.shared_items, public.shared_item_recipients, public.challenges, public.challenge_members to authenticated;
revoke delete on public.social_settings from authenticated;
grant insert (id, handle, display_name, avatar_color, avatar_initials) on public.profiles to authenticated;
grant update (handle, display_name, avatar_color, avatar_initials) on public.profiles to authenticated;
grant update (share_workouts, share_prs, auto_post_workouts, auto_share_prs, appear_in_challenges) on public.social_settings to authenticated;
grant insert (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises, pr_kind, pr_value, pr_weight_kg, pr_reps) on public.feed_posts to authenticated;
grant insert (post_id, user_id) on public.feed_kudos to authenticated;

-- ───────────── RPCs ─────────────

create or replace function private.require_profile() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.require_me();
begin
  if not exists (select 1 from public.profiles where id = u) then
    raise exception 'create your Friends profile first' using errcode = 'P0001';
  end if;
  return u;
end $$;

create or replace function private.public_profile(p uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'handle', x.handle, 'display_name', x.display_name, 'avatar_color', x.avatar_color, 'avatar_initials', x.avatar_initials)
  from public.profiles x where x.id = p
$$;

create or replace function private.normalize_code(p_code text) returns text
language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

-- Creates an invite code (single- or limited-use, expiring). Returns the invite row.
create or replace function public.create_invite(p_max_uses integer default 1, p_valid_days integer default 7)
returns public.friend_invites
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  b bytea;
  c text;
  inv public.friend_invites;
begin
  if p_max_uses is null or p_max_uses not between 1 and 10 then raise exception 'max uses must be 1–10' using errcode = '22023'; end if;
  if p_valid_days is null or p_valid_days not between 1 and 30 then raise exception 'validity must be 1–30 days' using errcode = '22023'; end if;
  perform private.rate_hit('invite', 20, interval '1 day');
  if (select count(*) from public.friend_invites i where i.owner_id = me and i.expires_at > now() and i.uses < i.max_uses) >= 10 then
    raise exception 'you already have 10 open invites; revoke one first' using errcode = 'P0001';
  end if;
  loop
    b := substring(uuid_send(gen_random_uuid()) from 1 for 6) || substring(uuid_send(gen_random_uuid()) from 11 for 6);
    c := '';
    for i in 0..11 loop
      c := c || substr(alphabet, (get_byte(b, i) % 31) + 1, 1);
    end loop;
    begin
      insert into public.friend_invites (owner_id, code, max_uses, expires_at)
      values (me, c, p_max_uses, now() + make_interval(days => p_valid_days))
      returning * into inv;
      return inv;
    exception when unique_violation then
      -- astronomically unlikely; try another code
    end;
  end loop;
end $$;

-- Who sent this invite? Does not use it. Unknown, expired, used-up and blocked codes all look alike.
create or replace function public.invite_preview(p_code text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_me();
  inv public.friend_invites;
begin
  perform private.rate_hit('invite_lookup', 30, interval '1 hour');
  select * into inv from public.friend_invites where code = private.normalize_code(p_code);
  if inv.id is null or private.blocked(inv.owner_id) then
    return jsonb_build_object('status', 'invalid');
  end if;
  if inv.owner_id = me then
    return jsonb_build_object('status', 'own', 'inviter', private.public_profile(inv.owner_id));
  end if;
  if exists (select 1 from public.friendships f where f.user_a = least(me, inv.owner_id) and f.user_b = greatest(me, inv.owner_id)) then
    return jsonb_build_object('status', 'already_friends', 'inviter', private.public_profile(inv.owner_id));
  end if;
  if inv.expires_at <= now() or inv.uses >= inv.max_uses then
    return jsonb_build_object('status', 'expired');
  end if;
  return jsonb_build_object('status', 'ok', 'inviter', private.public_profile(inv.owner_id), 'expires_at', inv.expires_at);
end $$;

-- Accepts an invite: both people become friends and one use is consumed.
create or replace function public.redeem_invite(p_code text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
  inv public.friend_invites;
begin
  perform private.rate_hit('invite_lookup', 30, interval '1 hour');
  select * into inv from public.friend_invites where code = private.normalize_code(p_code) for update;
  if inv.id is null or private.blocked(inv.owner_id) then
    return jsonb_build_object('status', 'invalid');
  end if;
  if inv.owner_id = me then
    return jsonb_build_object('status', 'own');
  end if;
  if exists (select 1 from public.friendships f where f.user_a = least(me, inv.owner_id) and f.user_b = greatest(me, inv.owner_id)) then
    return jsonb_build_object('status', 'already_friends', 'friend', private.public_profile(inv.owner_id));
  end if;
  if inv.expires_at <= now() or inv.uses >= inv.max_uses then
    return jsonb_build_object('status', 'expired');
  end if;
  if (select count(*) from public.friendships f where me in (f.user_a, f.user_b)) >= 200 then
    raise exception 'friend limit reached' using errcode = 'P0001';
  end if;
  insert into public.friendships (user_a, user_b) values (least(me, inv.owner_id), greatest(me, inv.owner_id));
  update public.friend_invites set uses = uses + 1 where id = inv.id;
  return jsonb_build_object('status', 'ok', 'friend', private.public_profile(inv.owner_id));
end $$;

-- Blocks someone you can see (a friend or challenge mate): ends the friendship, withdraws shares,
-- removes kudos between you and takes them out of your challenges (and you out of theirs).
create or replace function public.block_user(p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
begin
  if p_user is null or p_user = me or not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'unknown user' using errcode = '22023';
  end if;
  if not private.can_see_profile(p_user) and not exists (select 1 from public.blocks where blocker_id = me and blocked_id = p_user) then
    raise exception 'unknown user' using errcode = '22023';
  end if;
  insert into public.blocks (blocker_id, blocked_id) values (me, p_user) on conflict do nothing;
  delete from public.friendships where user_a = least(me, p_user) and user_b = greatest(me, p_user);
  delete from public.shared_item_recipients r using public.shared_items i
   where i.id = r.item_id and ((i.owner_id = me and r.recipient_id = p_user) or (i.owner_id = p_user and r.recipient_id = me));
  delete from public.feed_kudos k using public.feed_posts p
   where p.id = k.post_id and ((p.author_id = me and k.user_id = p_user) or (p.author_id = p_user and k.user_id = me));
  delete from public.challenge_members m using public.challenges c
   where c.id = m.challenge_id and ((c.owner_id = me and m.user_id = p_user) or (c.owner_id = p_user and m.user_id = me));
end $$;

-- Sends a template/program snapshot to chosen friends.
create or replace function public.share_item(p_kind text, p_title text, p_snapshot jsonb, p_recipients uuid[])
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
  rid uuid;
  iid uuid;
begin
  if p_recipients is null or cardinality(p_recipients) not between 1 and 50 then
    raise exception 'choose 1–50 friends' using errcode = '22023';
  end if;
  foreach rid in array p_recipients loop
    if not private.is_friend(rid) then
      raise exception 'you can only share with friends' using errcode = '42501';
    end if;
  end loop;
  perform private.rate_hit('share', 30, interval '1 day');
  if (select count(*) from public.shared_items where owner_id = me) >= 200 then
    raise exception 'you have 200 shared items; delete some first' using errcode = 'P0001';
  end if;
  insert into public.shared_items (owner_id, kind, title, snapshot) values (me, p_kind, btrim(p_title), p_snapshot) returning id into iid;
  insert into public.shared_item_recipients (item_id, recipient_id) select iid, r from unnest(p_recipients) r on conflict do nothing;
  return iid;
end $$;

create or replace function public.create_challenge(p_title text, p_metric text, p_starts date, p_ends date)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
  cid uuid;
begin
  if not coalesce((select appear_in_challenges from public.social_settings where user_id = me), false) then
    raise exception 'turn on "Appear in challenges" first' using errcode = 'P0001';
  end if;
  if p_starts is null or p_ends is null or p_ends < (now() at time zone 'utc')::date - 1 then
    raise exception 'the challenge must end in the future' using errcode = '22023';
  end if;
  perform private.rate_hit('challenge', 10, interval '1 day');
  insert into public.challenges (owner_id, title, metric, starts_on, ends_on) values (me, btrim(p_title), p_metric, p_starts, p_ends) returning id into cid;
  insert into public.challenge_members (challenge_id, user_id) values (cid, me);
  return cid;
end $$;

create or replace function public.join_challenge(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
  c public.challenges;
begin
  select * into c from public.challenges where id = p_id;
  if c.id is null or not (c.owner_id = me or private.is_friend(c.owner_id)) then
    raise exception 'challenge not found' using errcode = '22023';
  end if;
  if not coalesce((select appear_in_challenges from public.social_settings where user_id = me), false) then
    raise exception 'turn on "Appear in challenges" first' using errcode = 'P0001';
  end if;
  if c.ends_on < (now() at time zone 'utc')::date - 1 then
    raise exception 'this challenge has ended' using errcode = 'P0001';
  end if;
  if (select count(*) from public.challenge_members where challenge_id = p_id) >= 50 then
    raise exception 'this challenge is full' using errcode = 'P0001';
  end if;
  insert into public.challenge_members (challenge_id, user_id) values (p_id, me) on conflict do nothing;
end $$;

-- Leaderboard from posted workouts only. Members only; people who blocked you (or you blocked)
-- and people who turned off "Appear in challenges" are left out.
create or replace function public.challenge_leaderboard(p_id uuid)
returns table (user_id uuid, handle text, display_name text, avatar_color text, avatar_initials text, workouts integer, sets integer, volume_kg numeric, is_me boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
  c public.challenges;
begin
  select * into c from public.challenges where id = p_id;
  if c.id is null or not private.is_member(p_id) then
    raise exception 'join the challenge to see its leaderboard' using errcode = '42501';
  end if;
  return query
    select p.id, p.handle, p.display_name, p.avatar_color, p.avatar_initials,
           coalesce(count(f.id), 0)::integer,
           coalesce(sum(f.set_count), 0)::integer,
           coalesce(sum(f.volume_kg), 0)::numeric,
           p.id = me
    from public.challenge_members m
    join public.profiles p on p.id = m.user_id
    join public.social_settings s on s.user_id = m.user_id and s.appear_in_challenges
    left join public.feed_posts f on f.author_id = m.user_id and f.kind = 'workout' and s.share_workouts and f.performed_on between c.starts_on and c.ends_on
    where m.challenge_id = p_id and (m.user_id = me or not private.blocked(m.user_id))
    group by p.id, p.handle, p.display_name, p.avatar_color, p.avatar_initials;
end $$;

revoke all on function public.create_invite(integer, integer), public.invite_preview(text), public.redeem_invite(text), public.block_user(uuid),
  public.share_item(text, text, jsonb, uuid[]), public.create_challenge(text, text, date, date), public.join_challenge(uuid), public.challenge_leaderboard(uuid)
  from public, anon;
grant execute on function public.create_invite(integer, integer), public.invite_preview(text), public.redeem_invite(text), public.block_user(uuid),
  public.share_item(text, text, jsonb, uuid[]), public.create_challenge(text, text, date, date), public.join_challenge(uuid), public.challenge_leaderboard(uuid)
  to authenticated;

-- Helpers are callable (RLS needs that) but only inside the unexposed private schema.
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

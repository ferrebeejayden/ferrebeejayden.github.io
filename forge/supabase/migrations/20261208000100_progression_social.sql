-- Progression on Friends (Forge 1.4, optional). Additive: safe on a project that has the earlier
-- migrations, and safe to run twice. Everything stays private until the owner switches it on.
--
-- What it adds
--  * social_settings: six owner-only switches, all off by default:
--      share_level            overall level and attribute levels
--      share_mastery          top exercise mastery ranks (exercise, rank, mastery level)
--      share_streak           the current weekly streak (number of weeks)
--      share_achievements     pinned achievements (ids and the dates they were earned)
--      share_avatar_figure    the drawn avatar's parts (option ids only; never a photo)
--      appear_on_leaderboards progression leaderboards among friends
--  * progress_profiles: one row per person holding only what they chose to share. Written only
--    through post_progress_profile(), which stores a field only while its switch is on.
--    Turning a switch off clears its field at once (trigger). Readable by the owner and friends.
--  * progress_weeks: small Monday–Sunday counts behind leaderboards and progress challenges:
--    training days, workouts, personal records, beat-last-time, planned sessions done and the
--    weekly target, and running mastery totals. Written only through post_progress_weeks(); the
--    week is the source id, so posting a week again replaces it. Kept only while needed
--    (appear_on_leaderboards, or a progress challenge you are in). Readable by the owner and by
--    friends who also appear on leaderboards; challenge members get totals through
--    challenge_progress() only.
--  * challenges: four more metrics scored from progress_weeks (consistency = training days,
--    improvement = records + beat-last-time, plan = planned sessions completed %, mastery =
--    mastery levels gained). They run whole Monday–Sunday weeks. "workouts", "sets" and
--    "volume" keep scoring from posted workouts.
--  * progress_leaderboard(): opt-in leaderboards among friends, computed here from posted weeks.
-- There is deliberately no column (and no JSON key) for body weight, measurements, nutrition,
-- sleep, health data or photos. The avatar figure's "height" and "build" are drawing proportions
-- of a cartoon, not measurements. No currencies, prizes or penalties exist anywhere.

-- ───────────── Switches ─────────────

alter table public.social_settings
  add column if not exists share_level boolean not null default false,
  add column if not exists share_mastery boolean not null default false,
  add column if not exists share_streak boolean not null default false,
  add column if not exists share_achievements boolean not null default false,
  add column if not exists share_avatar_figure boolean not null default false,
  add column if not exists appear_on_leaderboards boolean not null default false;

grant update (share_level, share_mastery, share_streak, share_achievements, share_avatar_figure, appear_on_leaderboards) on public.social_settings to authenticated;

-- ───────────── Shape checks (used by table constraints) ─────────────

-- Top exercise ranks: [{ "exercise_id": text(1–100), "name": text(1–80), "rank": E…S, "level": 1–1000 }], at most 20.
create or replace function private.valid_shared_mastery(j jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  e jsonb;
  k text;
begin
  if j is null then return true; end if;
  if jsonb_typeof(j) <> 'array' or jsonb_array_length(j) > 20 then return false; end if;
  for e in select value from jsonb_array_elements(j) loop
    if jsonb_typeof(e) <> 'object' then return false; end if;
    for k in select jsonb_object_keys(e) loop
      if k not in ('exercise_id', 'name', 'rank', 'level') then return false; end if;
    end loop;
    if jsonb_typeof(e -> 'exercise_id') is distinct from 'string' or char_length(e ->> 'exercise_id') not between 1 and 100 or (e ->> 'exercise_id') ~ '[[:cntrl:]]' then return false; end if;
    if jsonb_typeof(e -> 'name') is distinct from 'string' or char_length(e ->> 'name') not between 1 and 80 or (e ->> 'name') ~ '[[:cntrl:]]' then return false; end if;
    if jsonb_typeof(e -> 'rank') is distinct from 'string' or (e ->> 'rank') not in ('E', 'D', 'C', 'B', 'A', 'S') then return false; end if;
    if jsonb_typeof(e -> 'level') is distinct from 'number' or (e ->> 'level')::numeric not between 1 and 1000 or (e ->> 'level')::numeric <> trunc((e ->> 'level')::numeric) then return false; end if;
  end loop;
  return true;
end $$;

-- Pinned achievements: [{ "id": [A-Za-z0-9_.:-]{1,64}, "earned_on": "YYYY-MM-DD" }], at most 12.
create or replace function private.valid_shared_achievements(j jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  e jsonb;
  k text;
  d date;
begin
  if j is null then return true; end if;
  if jsonb_typeof(j) <> 'array' or jsonb_array_length(j) > 12 then return false; end if;
  for e in select value from jsonb_array_elements(j) loop
    if jsonb_typeof(e) <> 'object' then return false; end if;
    for k in select jsonb_object_keys(e) loop
      if k not in ('id', 'earned_on') then return false; end if;
    end loop;
    if jsonb_typeof(e -> 'id') is distinct from 'string' or (e ->> 'id') !~ '^[A-Za-z0-9_.:-]{1,64}$' then return false; end if;
    if jsonb_typeof(e -> 'earned_on') is distinct from 'string' or (e ->> 'earned_on') !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
    begin
      d := (e ->> 'earned_on')::date;
    exception when others then
      return false;
    end;
    if d < date '2000-01-01' or d > date '2100-01-01' then return false; end if;
  end loop;
  return true;
end $$;

-- The drawn avatar (AvatarFigure in src/core/avatar/figure.ts): option ids only. No key can hold
-- a URL or a data URI (no ':' '/' '.' ','), so a photo cannot be stored here.
create or replace function private.valid_avatar_figure(j jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  k text;
  a jsonb;
  ids constant text[] := array['skinTone', 'faceShape', 'eyes', 'eyeColor', 'brows', 'mouth', 'hair', 'hairColor', 'facialHair', 'build',
                               'top', 'topColor', 'bottom', 'bottomColor', 'shoes', 'shoesColor', 'pose', 'background'];
  part constant text := '^#?[A-Za-z0-9_-]{1,40}$';
begin
  if j is null then return true; end if;
  if jsonb_typeof(j) <> 'object' or octet_length(j::text) > 2048 then return false; end if;
  if jsonb_typeof(j -> 'v') is distinct from 'number' or (j ->> 'v') <> '1' then return false; end if;
  for k in select jsonb_object_keys(j) loop
    if k = 'v' then continue; end if;
    if k = 'height' then
      if jsonb_typeof(j -> k) <> 'number' or (j ->> k)::numeric not between 0 and 1 then return false; end if;
    elsif k = 'accessories' then
      if jsonb_typeof(j -> k) <> 'array' or jsonb_array_length(j -> k) > 12 then return false; end if;
      for a in select value from jsonb_array_elements(j -> k) loop
        if jsonb_typeof(a) <> 'string' or (a #>> '{}') !~ part then return false; end if;
      end loop;
    elsif k = any (ids) then
      if jsonb_typeof(j -> k) <> 'string' or (j ->> k) !~ part then return false; end if;
    else
      return false;
    end if;
  end loop;
  return true;
end $$;

create or replace function private.progress_metric(m text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(m in ('consistency', 'improvement', 'plan', 'mastery'), false)
$$;

-- ───────────── Tables ─────────────

create table if not exists public.progress_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  as_of date not null,
  level integer check (level between 1 and 1000),
  strength_level integer check (strength_level between 1 and 1000),
  endurance_level integer check (endurance_level between 1 and 1000),
  consistency_level integer check (consistency_level between 1 and 1000),
  mobility_level integer check (mobility_level between 1 and 1000),
  recovery_level integer check (recovery_level between 1 and 1000),
  streak_weeks integer check (streak_weeks between 0 and 1000),
  mastery jsonb constraint progress_mastery_shape check (private.valid_shared_mastery(mastery)),
  achievements jsonb constraint progress_achievements_shape check (private.valid_shared_achievements(achievements)),
  avatar_figure jsonb constraint progress_figure_shape check (private.valid_avatar_figure(avatar_figure)),
  updated_at timestamptz not null default now()
);

create table if not exists public.progress_weeks (
  user_id uuid not null references public.profiles (id) on delete cascade,
  week_start date not null constraint progress_week_monday check (extract(isodow from week_start) = 1),
  training_days integer not null check (training_days between 0 and 7),
  workouts integer not null check (workouts between 0 and 28),
  records integer not null check (records between 0 and 35),
  improvements integer not null check (improvements between 0 and 35),
  planned_done integer not null check (planned_done between 0 and 7),
  planned_target integer not null check (planned_target between 1 and 7),
  -- Running totals at the end of the week (sum of mastery levels above 1, sum of rank steps):
  -- gains in a period are worked out from the difference. Null = not shared that week.
  mastery_levels integer check (mastery_levels between 0 and 1000000),
  mastery_ranks integer check (mastery_ranks between 0 and 100000),
  updated_at timestamptz not null default now(),
  primary key (user_id, week_start)
);

-- ───────────── Challenge metrics ─────────────

alter table public.challenges drop constraint if exists challenges_metric_check;
alter table public.challenges add constraint challenges_metric_check
  check (metric in ('workouts', 'sets', 'volume', 'consistency', 'improvement', 'plan', 'mastery'));
-- Progress challenges run whole weeks (Monday to Sunday), the same weeks members post.
alter table public.challenges drop constraint if exists challenges_progress_weeks;
alter table public.challenges add constraint challenges_progress_weeks
  check (not private.progress_metric(metric) or (extract(isodow from starts_on) = 1 and extract(isodow from ends_on) = 7));

-- ───────────── Helpers ─────────────

create or replace function private.on_leaderboards(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.appear_on_leaderboards from public.social_settings s where s.user_id = u), false)
$$;

-- May `u` keep a progress week starting `wk`? Yes while on leaderboards, or while in a progress
-- challenge covering that week with "Appear in challenges" on.
create or replace function private.may_post_week(u uuid, wk date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.social_settings s
    where s.user_id = u
      and (s.appear_on_leaderboards
           or (s.appear_in_challenges and exists (select 1 from public.challenge_members m join public.challenges c on c.id = m.challenge_id
                                                  where m.user_id = u and private.progress_metric(c.metric) and wk between c.starts_on and c.ends_on))))
$$;

-- Deletes progress weeks that no switch or challenge needs any more.
create or replace function private.prune_progress_weeks(u uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.progress_weeks w where w.user_id = u and not private.may_post_week(u, w.week_start)
$$;

-- Totals for `p_users` over the weeks starting between p_from and p_to. `score` follows p_metric
-- and is null for people with no posted week in the period ("nothing shared"), never 0.
create or replace function private.progress_scores(p_users uuid[], p_metric text, p_from date, p_to date)
returns table (user_id uuid, score numeric, training_days integer, workouts integer, records integer, improvements integer,
               planned_done integer, planned_target integer, mastery_levels integer, rank_ups integer, weeks integer)
language sql stable security definer set search_path = '' as $$
  with users as (
    select distinct u as id from unnest(p_users) u where u is not null
  ), sums as (
    select u.id,
           coalesce(sum(w.training_days), 0)::integer as training_days,
           coalesce(sum(w.workouts), 0)::integer as workouts,
           coalesce(sum(w.records), 0)::integer as records,
           coalesce(sum(w.improvements), 0)::integer as improvements,
           coalesce(sum(least(w.planned_done, w.planned_target)), 0)::integer as planned_done,
           coalesce(sum(w.planned_target), 0)::integer as planned_target,
           count(w.week_start)::integer as weeks
    from users u
    left join public.progress_weeks w on w.user_id = u.id and w.week_start between p_from and p_to
    group by u.id
  ), mastery as (
    -- Gains: the last total in the period minus the total of the week just before it (or, if that
    -- week wasn't posted, the first total in the period). Never negative.
    select u.id,
           (select x.mastery_levels from public.progress_weeks x where x.user_id = u.id and x.week_start between p_from and p_to and x.mastery_levels is not null order by x.week_start desc limit 1) as l_end,
           coalesce((select x.mastery_levels from public.progress_weeks x where x.user_id = u.id and x.week_start = p_from - 7 and x.mastery_levels is not null),
                    (select x.mastery_levels from public.progress_weeks x where x.user_id = u.id and x.week_start between p_from and p_to and x.mastery_levels is not null order by x.week_start asc limit 1)) as l_base,
           (select x.mastery_ranks from public.progress_weeks x where x.user_id = u.id and x.week_start between p_from and p_to and x.mastery_ranks is not null order by x.week_start desc limit 1) as r_end,
           coalesce((select x.mastery_ranks from public.progress_weeks x where x.user_id = u.id and x.week_start = p_from - 7 and x.mastery_ranks is not null),
                    (select x.mastery_ranks from public.progress_weeks x where x.user_id = u.id and x.week_start between p_from and p_to and x.mastery_ranks is not null order by x.week_start asc limit 1)) as r_base
    from users u
  )
  select s.id,
         case when s.weeks = 0 then null
              when p_metric = 'consistency' then s.training_days::numeric
              when p_metric = 'improvement' then (s.records + s.improvements)::numeric
              when p_metric = 'workouts' then s.workouts::numeric
              when p_metric = 'plan' then round(100.0 * s.planned_done / nullif(s.planned_target, 0))
              when p_metric = 'mastery' then case when m.l_end is null then null else greatest(m.l_end - m.l_base, 0)::numeric end
         end,
         s.training_days, s.workouts, s.records, s.improvements, s.planned_done, s.planned_target,
         case when m.l_end is null then null else greatest(m.l_end - m.l_base, 0) end,
         case when m.r_end is null then null else greatest(m.r_end - m.r_base, 0) end,
         s.weeks
  from sums s join mastery m on m.id = s.id
$$;

-- ───────────── Triggers ─────────────

-- Turning a switch off withdraws what it shared, straight away.
create or replace function private.on_progress_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.progress_profiles p
     set level = case when new.share_level then p.level end,
         strength_level = case when new.share_level then p.strength_level end,
         endurance_level = case when new.share_level then p.endurance_level end,
         consistency_level = case when new.share_level then p.consistency_level end,
         mobility_level = case when new.share_level then p.mobility_level end,
         recovery_level = case when new.share_level then p.recovery_level end,
         streak_weeks = case when new.share_streak then p.streak_weeks end,
         mastery = case when new.share_mastery then p.mastery end,
         achievements = case when new.share_achievements then p.achievements end,
         avatar_figure = case when new.share_avatar_figure then p.avatar_figure end
   where p.user_id = new.user_id
     and (not new.share_level or not new.share_streak or not new.share_mastery or not new.share_achievements or not new.share_avatar_figure);
  delete from public.progress_profiles p
   where p.user_id = new.user_id and p.level is null and p.strength_level is null and p.endurance_level is null and p.consistency_level is null
     and p.mobility_level is null and p.recovery_level is null and p.streak_weeks is null and p.mastery is null and p.achievements is null and p.avatar_figure is null;
  perform private.prune_progress_weeks(new.user_id);
  return new;
end $$;
drop trigger if exists social_settings_progress on public.social_settings;
create trigger social_settings_progress after update on public.social_settings for each row execute function private.on_progress_settings();

-- Leaving (or being removed from) a progress challenge drops weeks only it needed.
create or replace function private.on_challenge_member_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.prune_progress_weeks(old.user_id);
  return old;
end $$;
drop trigger if exists challenge_members_progress on public.challenge_members;
create trigger challenge_members_progress after delete on public.challenge_members for each row execute function private.on_challenge_member_removed();

-- ───────────── Row-level security ─────────────

alter table public.progress_profiles enable row level security;
alter table public.progress_weeks enable row level security;

drop policy if exists "progress: owner and friends" on public.progress_profiles;
create policy "progress: owner and friends" on public.progress_profiles for select to authenticated
  using (user_id = private.me() or private.is_friend(user_id));
drop policy if exists "progress: withdraw own" on public.progress_profiles;
create policy "progress: withdraw own" on public.progress_profiles for delete to authenticated using (user_id = private.me());

drop policy if exists "weeks: owner and friends on leaderboards" on public.progress_weeks;
create policy "weeks: owner and friends on leaderboards" on public.progress_weeks for select to authenticated
  using (user_id = private.me() or (private.is_friend(user_id) and private.on_leaderboards(user_id) and private.on_leaderboards(private.me())));
drop policy if exists "weeks: withdraw own" on public.progress_weeks;
create policy "weeks: withdraw own" on public.progress_weeks for delete to authenticated using (user_id = private.me());

-- Writes go through the functions below only.
revoke all on public.progress_profiles, public.progress_weeks from anon, authenticated;
grant select, delete on public.progress_profiles, public.progress_weeks to authenticated;

-- ───────────── RPCs ─────────────

-- Stores what the caller shares. A field is kept only while its switch is on; everything else is
-- dropped, so a stale client can't share more than the owner allows. Returns the stored row, or
-- null when nothing is shared (the row is then deleted).
create or replace function public.post_progress_profile(
  p_as_of date,
  p_level integer default null,
  p_attributes jsonb default null,
  p_streak_weeks integer default null,
  p_mastery jsonb default null,
  p_achievements jsonb default null,
  p_avatar_figure jsonb default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
  s public.social_settings;
  a jsonb := coalesce(p_attributes, '{}'::jsonb);
  today date := (now() at time zone 'utc')::date;
  k text;
  e jsonb;
  r public.progress_profiles;
begin
  select * into s from public.social_settings where user_id = me;
  if p_as_of is null or p_as_of < today - 2 or p_as_of > today + 1 then
    raise exception 'as_of is out of range' using errcode = '22023';
  end if;
  if jsonb_typeof(a) <> 'object' then
    raise exception 'attributes must be an object' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(a) loop
    if k not in ('strength', 'endurance', 'consistency', 'mobility', 'recovery') then
      raise exception 'unknown attribute %', k using errcode = '22023';
    end if;
    if jsonb_typeof(a -> k) <> 'number' or (a ->> k)::numeric not between 1 and 1000 or (a ->> k)::numeric <> trunc((a ->> k)::numeric) then
      raise exception 'attribute levels are whole numbers from 1 to 1000' using errcode = '22023';
    end if;
  end loop;
  if s.share_achievements and p_achievements is not null and jsonb_typeof(p_achievements) = 'array' then
    for e in select value from jsonb_array_elements(p_achievements) loop
      if (e ->> 'earned_on') ~ '^\d{4}-\d{2}-\d{2}$' and (e ->> 'earned_on')::date > today + 1 then
        raise exception 'achievement dates cannot be in the future' using errcode = '22023';
      end if;
    end loop;
  end if;
  perform private.rate_hit('progress_profile', 200, interval '1 day');
  insert into public.progress_profiles as p (user_id, as_of, level, strength_level, endurance_level, consistency_level, mobility_level, recovery_level,
                                            streak_weeks, mastery, achievements, avatar_figure, updated_at)
  values (me, p_as_of,
          case when s.share_level then p_level end,
          case when s.share_level then (a ->> 'strength')::integer end,
          case when s.share_level then (a ->> 'endurance')::integer end,
          case when s.share_level then (a ->> 'consistency')::integer end,
          case when s.share_level then (a ->> 'mobility')::integer end,
          case when s.share_level then (a ->> 'recovery')::integer end,
          case when s.share_streak then p_streak_weeks end,
          case when s.share_mastery then p_mastery end,
          case when s.share_achievements then p_achievements end,
          case when s.share_avatar_figure then p_avatar_figure end,
          now())
  on conflict (user_id) do update
    set as_of = excluded.as_of, level = excluded.level, strength_level = excluded.strength_level, endurance_level = excluded.endurance_level,
        consistency_level = excluded.consistency_level, mobility_level = excluded.mobility_level, recovery_level = excluded.recovery_level,
        streak_weeks = excluded.streak_weeks, mastery = excluded.mastery, achievements = excluded.achievements, avatar_figure = excluded.avatar_figure,
        updated_at = now()
  returning * into r;
  if r.level is null and r.strength_level is null and r.endurance_level is null and r.consistency_level is null and r.mobility_level is null
     and r.recovery_level is null and r.streak_weeks is null and r.mastery is null and r.achievements is null and r.avatar_figure is null then
    delete from public.progress_profiles where user_id = me;
    return null;
  end if;
  return to_jsonb(r);
end $$;

-- Stores 1–4 weekly snapshots: [{ week_start (a Monday), training_days, workouts, records,
-- improvements, planned_done, planned_target, mastery_levels?, mastery_ranks? }]. Posting a week
-- again replaces its counts (mastery totals are kept when the new post has none). Weeks no
-- switch or challenge needs are skipped. Returns how many weeks were stored.
create or replace function public.post_progress_weeks(p_weeks jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
  today date := (now() at time zone 'utc')::date;
  e jsonb;
  k text;
  wk date;
  n integer := 0;
begin
  if p_weeks is null or jsonb_typeof(p_weeks) <> 'array' or jsonb_array_length(p_weeks) not between 1 and 4 then
    raise exception 'send 1–4 weeks' using errcode = '22023';
  end if;
  perform private.rate_hit('progress_weeks', 300, interval '1 day');
  for e in select value from jsonb_array_elements(p_weeks) loop
    if jsonb_typeof(e) <> 'object' then
      raise exception 'each week must be an object' using errcode = '22023';
    end if;
    for k in select jsonb_object_keys(e) loop
      if k not in ('week_start', 'training_days', 'workouts', 'records', 'improvements', 'planned_done', 'planned_target', 'mastery_levels', 'mastery_ranks') then
        raise exception 'unknown field %', k using errcode = '22023';
      end if;
    end loop;
    foreach k in array array['training_days', 'workouts', 'records', 'improvements', 'planned_done', 'planned_target'] loop
      if jsonb_typeof(e -> k) is distinct from 'number' or (e ->> k)::numeric <> trunc((e ->> k)::numeric) then
        raise exception '% must be a whole number', k using errcode = '22023';
      end if;
    end loop;
    foreach k in array array['mastery_levels', 'mastery_ranks'] loop
      if jsonb_typeof(e -> k) is not null and jsonb_typeof(e -> k) <> 'null'
         and (jsonb_typeof(e -> k) <> 'number' or (e ->> k)::numeric <> trunc((e ->> k)::numeric)) then
        raise exception '% must be a whole number', k using errcode = '22023';
      end if;
    end loop;
    if jsonb_typeof(e -> 'week_start') is distinct from 'string' or (e ->> 'week_start') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'week_start must be a date' using errcode = '22023';
    end if;
    wk := (e ->> 'week_start')::date;
    if extract(isodow from wk) <> 1 then
      raise exception 'week_start must be a Monday' using errcode = '22023';
    end if;
    if wk > today + 1 or wk < today - 7 * 13 then
      raise exception 'week_start is out of range' using errcode = '22023';
    end if;
    if not private.may_post_week(me, wk) then
      continue;
    end if;
    insert into public.progress_weeks as w (user_id, week_start, training_days, workouts, records, improvements, planned_done, planned_target, mastery_levels, mastery_ranks, updated_at)
    values (me, wk, (e ->> 'training_days')::integer, (e ->> 'workouts')::integer, (e ->> 'records')::integer, (e ->> 'improvements')::integer,
            (e ->> 'planned_done')::integer, (e ->> 'planned_target')::integer, (e ->> 'mastery_levels')::integer, (e ->> 'mastery_ranks')::integer, now())
    on conflict (user_id, week_start) do update
      set training_days = excluded.training_days, workouts = excluded.workouts, records = excluded.records, improvements = excluded.improvements,
          planned_done = excluded.planned_done, planned_target = excluded.planned_target,
          mastery_levels = coalesce(excluded.mastery_levels, w.mastery_levels), mastery_ranks = coalesce(excluded.mastery_ranks, w.mastery_ranks),
          updated_at = now();
    n := n + 1;
  end loop;
  if n = 0 then
    raise exception 'turn on "Appear on leaderboards" or join a progress challenge first' using errcode = 'P0001';
  end if;
  return n;
end $$;

-- Leaderboard among you and friends who appear on leaderboards, over the `p_weeks` weeks ending
-- with `p_this_week` (the caller's current Monday, within a week of the server's). You must
-- appear on leaderboards yourself to see one.
create or replace function public.progress_leaderboard(p_metric text, p_weeks integer, p_this_week date)
returns table (user_id uuid, handle text, display_name text, avatar_color text, avatar_initials text, score numeric,
               training_days integer, workouts integer, records integer, improvements integer, planned_done integer, planned_target integer,
               mastery_levels integer, rank_ups integer, weeks integer, is_me boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
  monday date := date_trunc('week', (now() at time zone 'utc')::date)::date;
  users uuid[];
begin
  if p_metric is null or p_metric not in ('consistency', 'improvement', 'plan', 'mastery', 'workouts') then
    raise exception 'unknown leaderboard' using errcode = '22023';
  end if;
  if p_weeks is null or p_weeks not between 1 and 12 then
    raise exception 'choose 1–12 weeks' using errcode = '22023';
  end if;
  if p_this_week is null or extract(isodow from p_this_week) <> 1 or p_this_week not between monday - 7 and monday + 7 then
    raise exception 'the week is out of range' using errcode = '22023';
  end if;
  if not private.on_leaderboards(me) then
    raise exception 'turn on "Appear on leaderboards" first' using errcode = 'P0001';
  end if;
  select array_agg(x) into users from (
    select me as x
    union
    select case when f.user_a = me then f.user_b else f.user_a end from public.friendships f where me in (f.user_a, f.user_b)
  ) q where q.x = me or (private.is_friend(q.x) and private.on_leaderboards(q.x));
  return query
    select p.id, p.handle, p.display_name, p.avatar_color, p.avatar_initials, sc.score,
           sc.training_days, sc.workouts, sc.records, sc.improvements, sc.planned_done, sc.planned_target, sc.mastery_levels, sc.rank_ups, sc.weeks,
           p.id = me
    from private.progress_scores(users, p_metric, p_this_week - 7 * (p_weeks - 1), p_this_week) sc
    join public.profiles p on p.id = sc.user_id
    order by sc.score desc nulls last, p.display_name;
end $$;

-- Board for a progress challenge (consistency, improvement, plan, mastery): members who appear in
-- challenges, scored from the weeks they posted inside the challenge's dates. Members only.
create or replace function public.challenge_progress(p_id uuid)
returns table (user_id uuid, handle text, display_name text, avatar_color text, avatar_initials text, score numeric,
               training_days integer, workouts integer, records integer, improvements integer, planned_done integer, planned_target integer,
               mastery_levels integer, rank_ups integer, weeks integer, is_me boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := private.require_profile();
  c public.challenges;
  users uuid[];
begin
  select * into c from public.challenges where id = p_id;
  if c.id is null or not private.is_member(p_id) then
    raise exception 'join the challenge to see its leaderboard' using errcode = '42501';
  end if;
  if not private.progress_metric(c.metric) then
    raise exception 'this challenge is scored from posted workouts' using errcode = '22023';
  end if;
  select array_agg(m.user_id) into users
  from public.challenge_members m
  join public.social_settings s on s.user_id = m.user_id and s.appear_in_challenges
  where m.challenge_id = p_id and (m.user_id = me or not private.blocked(m.user_id));
  return query
    select p.id, p.handle, p.display_name, p.avatar_color, p.avatar_initials, sc.score,
           sc.training_days, sc.workouts, sc.records, sc.improvements, sc.planned_done, sc.planned_target, sc.mastery_levels, sc.rank_ups, sc.weeks,
           p.id = me
    from private.progress_scores(coalesce(users, array[]::uuid[]), c.metric, c.starts_on, c.ends_on) sc
    join public.profiles p on p.id = sc.user_id
    order by sc.score desc nulls last, p.display_name;
end $$;

revoke all on function public.post_progress_profile(date, integer, jsonb, integer, jsonb, jsonb, jsonb), public.post_progress_weeks(jsonb),
  public.progress_leaderboard(text, integer, date), public.challenge_progress(uuid)
  from public, anon;
grant execute on function public.post_progress_profile(date, integer, jsonb, integer, jsonb, jsonb, jsonb), public.post_progress_weeks(jsonb),
  public.progress_leaderboard(text, integer, date), public.challenge_progress(uuid)
  to authenticated;

-- Helpers used by row-level security stay callable inside the unexposed private schema; the ones
-- that read everybody's weeks or delete rows are for the functions above only.
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;
revoke execute on function private.progress_scores(uuid[], text, date, date), private.prune_progress_weeks(uuid) from authenticated;

-- 1.8: account self-service and the Apple Health link for iPhone Shortcuts.
--
-- delete_my_account(): the signed-in person deletes their own account and every server row it
-- owns, from the app, without an edge function. Runs as the function owner (postgres), which may
-- delete from auth.users on a hosted project; the delete-account edge function stays as a fallback.
--
-- Apple Health link: a Shortcut on the person's iPhone reads Health and posts one day's totals to
-- health_ingest() with the project's public (publishable/anon) key and a per-person link token.
-- The token is shown once, stored only as a SHA-256 hash, can be replaced or revoked at any time,
-- and lets its holder do exactly one thing: set that person's Apple Health numbers for a day.
-- Values are written as the person's own synced rows with fixed ids per day and kind, so sending
-- the same day again replaces that day's numbers instead of adding to them, and the next sync
-- brings them to every device (source "apple_health", the same source as the Health file import).

create or replace function public.delete_my_account()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  removed jsonb;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  removed := public.delete_user_data(uid);
  delete from auth.users where id = uid;
  return removed || jsonb_build_object('account', true);
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ───────────── Apple Health link ─────────────

create table if not exists private.health_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  last_summary jsonb,
  uses_day date,
  uses integer not null default 0
);
alter table private.health_links enable row level security;

create or replace function private.health_token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$ select encode(extensions.digest(p_token, 'sha256'), 'hex') $$;

-- A new link token for the signed-in person (replaces any earlier one). Shown once.
create or replace function public.health_link_create()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  token text := 'fhs_' || encode(extensions.gen_random_bytes(24), 'hex');
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'sign in with email to connect Apple Health' using errcode = '28000';
  end if;
  insert into private.health_links as l (user_id, token_hash)
  values (uid, private.health_token_hash(token))
  on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now(), last_used_at = null, last_summary = null, uses_day = null, uses = 0;
  return token;
end;
$$;

create or replace function public.health_link_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object('connected', true, 'created_at', l.created_at, 'last_used_at', l.last_used_at, 'last_summary', l.last_summary)
       from private.health_links l where l.user_id = auth.uid()),
    jsonb_build_object('connected', false))
$$;

create or replace function public.health_link_revoke()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.health_links where user_id = auth.uid();
  return found;
end;
$$;

revoke all on function public.health_link_create(), public.health_link_status(), public.health_link_revoke() from public, anon;
grant execute on function public.health_link_create(), public.health_link_status(), public.health_link_revoke() to authenticated;
revoke all on function private.health_token_hash(text) from public, anon, authenticated;

-- A number from a Shortcut: a JSON number, or text such as "8,412" or "80,5". Integers drop
-- grouping marks; decimals accept one comma as the decimal mark. Null when absent or unreadable.
create or replace function private.health_number(p jsonb, p_integer boolean)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text;
begin
  if p is null or jsonb_typeof(p) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p) = 'number' then
    return (p #>> '{}')::numeric;
  end if;
  if jsonb_typeof(p) <> 'string' then
    raise exception 'expected a number' using errcode = '22023';
  end if;
  t := btrim(p #>> '{}');
  if t = '' then
    return null;
  end if;
  if p_integer then
    t := regexp_replace(t, '[,.'' \u00a0\u202f]', '', 'g');
  elsif t ~ '^[0-9]+,[0-9]+$' then
    t := replace(t, ',', '.');
  end if;
  if t !~ '^[0-9]+(\.[0-9]+)?$' then
    raise exception 'expected a number, got %', left(p #>> '{}', 20) using errcode = '22023';
  end if;
  return t::numeric;
end;
$$;

-- Sets one day's Apple Health numbers for the person who owns the token.
--   p_payload: { "date": "YYYY-MM-DD" (the iPhone's local day; for sleep, the morning you woke),
--                "steps", "distance_km", "active_kcal", "resting_hr",
--                "sleep_minutes" (asleep), "weight_kg" or "weight_lb" }   — at least one value.
-- Called with the public key, so it is open to anyone holding a valid token, and nothing else.
create or replace function public.health_ingest(p_token text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link private.health_links;
  uid uuid;
  day date;
  ms bigint := (extract(epoch from now()) * 1000)::bigint;
  steps numeric;
  dist numeric;
  kcal numeric;
  rhr numeric;
  sleep_min numeric;
  kg numeric;
  saved text[] := '{}';
  ignored text[] := '{}';
  act jsonb := '{}';
  prev jsonb;
  rid text;
begin
  if p_token is null or p_token !~ '^fhs_[0-9a-f]{48}$' then
    raise exception 'invalid Forge link token' using errcode = '28000';
  end if;
  -- Locked: two sends at once (a shortcut retried, two automations) count and save one after the other.
  select * into link from private.health_links where token_hash = private.health_token_hash(p_token) for update;
  if not found then
    raise exception 'this Forge link token is not connected (replaced or disconnected)' using errcode = '28000';
  end if;
  uid := link.user_id;
  if link.uses_day = current_date and link.uses >= 300 then
    raise exception 'too many imports today for this link' using errcode = '54000';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'expected a JSON object' using errcode = '22023';
  end if;
  if coalesce(p_payload ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'date must be YYYY-MM-DD' using errcode = '22023';
  end if;
  day := (p_payload ->> 'date')::date;
  if day < current_date - 62 or day > current_date + 1 then
    raise exception 'date must be within the last 60 days' using errcode = '22023';
  end if;

  steps := private.health_number(p_payload -> 'steps', true);
  dist := private.health_number(p_payload -> 'distance_km', false);
  kcal := private.health_number(p_payload -> 'active_kcal', false);
  rhr := private.health_number(p_payload -> 'resting_hr', false);
  sleep_min := private.health_number(p_payload -> 'sleep_minutes', false);
  kg := coalesce(private.health_number(p_payload -> 'weight_kg', false), private.health_number(p_payload -> 'weight_lb', false) * 0.45359237);

  if steps is not null and (steps < 0 or steps > 200000) then raise exception 'steps out of range' using errcode = '22023'; end if;
  if dist is not null and (dist < 0 or dist > 500) then raise exception 'distance_km out of range' using errcode = '22023'; end if;
  if kcal is not null and (kcal < 0 or kcal > 20000) then raise exception 'active_kcal out of range' using errcode = '22023'; end if;
  if rhr is not null and (rhr < 20 or rhr > 250) then raise exception 'resting_hr out of range' using errcode = '22023'; end if;
  if sleep_min is not null and (sleep_min < 0 or sleep_min > 1440) then raise exception 'sleep_minutes out of range' using errcode = '22023'; end if;
  if kg is not null and (kg < 20 or kg > 400) then raise exception 'weight out of range' using errcode = '22023'; end if;
  if steps is null and dist is null and kcal is null and rhr is null and sleep_min is null and kg is null then
    raise exception 'nothing to save: send steps, distance_km, active_kcal, resting_hr, sleep_minutes or weight' using errcode = '22023';
  end if;
  -- A zero usually means Health had no samples yet (the Watch not synced, sleep not recorded):
  -- saving it would replace the day's real number. Zeros are reported back and not saved.
  if steps = 0 then steps := null; ignored := array_append(ignored, 'steps'); end if;
  if dist = 0 then dist := null; ignored := array_append(ignored, 'distance'); end if;
  if kcal = 0 then kcal := null; ignored := array_append(ignored, 'active energy'); end if;
  if sleep_min = 0 then sleep_min := null; ignored := array_append(ignored, 'sleep'); end if;

  -- Activity: one row per day, merged so steps and distance can come from separate runs.
  if steps is not null then act := act || jsonb_build_object('steps', round(steps)::bigint); saved := array_append(saved, 'steps'); end if;
  if dist is not null then act := act || jsonb_build_object('distance_m', round(dist * 1000, 1)); saved := array_append(saved, 'distance'); end if;
  if kcal is not null then act := act || jsonb_build_object('active_kcal', round(kcal, 1)); saved := array_append(saved, 'active energy'); end if;
  if rhr is not null then act := act || jsonb_build_object('resting_hr', round(rhr, 1)); saved := array_append(saved, 'resting heart rate'); end if;
  if act <> '{}' then
    rid := 'ahs-act-' || day::text;
    select s.data into prev from public.sync_rows s where s.user_id = uid and s.tbl = 'activity_days' and s.row_id = rid and not s.deleted;
    insert into public.sync_rows as s (user_id, tbl, row_id, data, updated_at, deleted, seq)
    values (uid, 'activity_days', rid,
            coalesce(prev, jsonb_build_object('steps', null, 'distance_m', null, 'active_kcal', null, 'resting_hr', null, 'hrv_ms', null, 'flights', null, 'created_at', ms))
              || act || jsonb_build_object('id', rid, 'date', day::text, 'source', 'apple_health', 'updated_at', ms, 'deleted_at', null),
            ms, false, nextval('public.sync_rows_seq'))
    on conflict (user_id, tbl, row_id) do update set data = excluded.data, updated_at = excluded.updated_at, deleted = false, seq = excluded.seq;
  end if;

  if sleep_min is not null then
    rid := 'ahs-sleep-' || day::text;
    insert into public.sync_rows as s (user_id, tbl, row_id, data, updated_at, deleted, seq)
    values (uid, 'sleep_records', rid,
            jsonb_build_object('id', rid, 'date', day::text, 'bed_at', null, 'wake_at', null, 'duration_min', round(sleep_min)::int, 'quality', null, 'awakenings', null,
                               'deep_min', null, 'rem_min', null, 'light_min', null, 'awake_min', null, 'source', 'apple_health', 'source_id', 'shortcut:' || day::text,
                               'notes', null, 'is_nap', 0, 'created_at', ms, 'updated_at', ms, 'deleted_at', null),
            ms, false, nextval('public.sync_rows_seq'))
    on conflict (user_id, tbl, row_id) do update set data = excluded.data, updated_at = excluded.updated_at, deleted = false, seq = excluded.seq;
    saved := array_append(saved, 'sleep');
  end if;

  if kg is not null then
    rid := 'ahs-weight-' || day::text;
    insert into public.sync_rows as s (user_id, tbl, row_id, data, updated_at, deleted, seq)
    values (uid, 'body_measurements', rid,
            jsonb_build_object('id', rid, 'date', day::text, 'measured_at', (extract(epoch from (day::timestamp + interval '12 hours')) * 1000)::bigint, 'kind', 'weight',
                               'value', round(kg, 2), 'side', 'both', 'method', null, 'source', 'apple_health', 'source_id', 'shortcut:' || day::text,
                               'notes', null, 'created_at', ms, 'updated_at', ms, 'deleted_at', null),
            ms, false, nextval('public.sync_rows_seq'))
    on conflict (user_id, tbl, row_id) do update set data = excluded.data, updated_at = excluded.updated_at, deleted = false, seq = excluded.seq;
    saved := array_append(saved, 'weight');
  end if;

  update private.health_links
     set last_used_at = now(),
         last_summary = jsonb_build_object('date', day::text, 'saved', to_jsonb(saved), 'ignored_zero', to_jsonb(ignored), 'steps', round(steps)::bigint, 'sleep_minutes', round(sleep_min)::int, 'weight_kg', round(kg, 2)),
         uses = case when uses_day = current_date then uses + 1 else 1 end,
         uses_day = current_date
   where user_id = uid;
  return jsonb_build_object('ok', true, 'date', day::text, 'saved', to_jsonb(saved), 'ignored_zero', to_jsonb(ignored));
end;
$$;

revoke all on function public.health_ingest(text, jsonb) from public;
grant execute on function public.health_ingest(text, jsonb) to anon, authenticated;
revoke all on function private.health_number(jsonb, boolean) from public, anon, authenticated;

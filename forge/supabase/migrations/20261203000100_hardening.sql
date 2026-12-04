-- Security hardening for the AI-usage and sync migrations (found by supabase/tests, see
-- docs/qa/findings-social-security.md). Additive: existing data and the client API are unchanged.

-- Schema for RLS helpers and internal tables. Never add it to the Data API's exposed schemas.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- ───────────── Privileges ─────────────
-- Supabase grants ALL on new public tables/sequences/functions to the API roles; RLS does not
-- cover TRUNCATE, and nothing here is meant for signed-out visitors.
revoke all on public.ai_usage, public.sync_rows from anon;
revoke truncate, references, trigger on public.ai_usage, public.sync_rows from authenticated;
revoke all on sequence public.sync_rows_seq from anon, authenticated;

-- ───────────── AI usage ─────────────
create index if not exists ai_usage_day on public.ai_usage (day);

create or replace function public.ai_usage_hit(p_user uuid, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if p_user is null or p_limit is null or p_limit < 0 then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  insert into public.ai_usage (user_id, day, requests)
  values (p_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set requests = public.ai_usage.requests + 1
  returning requests into n;
  return n <= p_limit;
end;
$$;

create or replace function public.ai_usage_tokens(p_user uuid, p_input bigint, p_output bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_usage
     set input_tokens = input_tokens + greatest(coalesce(p_input, 0), 0),
         output_tokens = output_tokens + greatest(coalesce(p_output, 0), 0)
   where user_id = p_user and day = (now() at time zone 'utc')::date;
$$;

-- Per-user AND project-wide daily limits in one call. The global cap bounds the cost of a paid
-- AI key even if strangers create accounts. Returns 'ok', 'user_limit' or 'global_limit'.
create or replace function public.ai_quota_hit(p_user uuid, p_limit integer, p_global_limit integer)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
  n integer;
  total bigint;
begin
  if p_user is null or p_limit is null or p_limit < 0 or p_global_limit is null or p_global_limit < 0 then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  -- Serialise the checks so concurrent requests cannot overshoot either limit. Refused requests
  -- are not counted, so someone hammering past their own limit cannot use up everyone's budget.
  perform pg_advisory_xact_lock(hashtext('forge.ai_quota'));
  select coalesce(max(requests), 0) into n from public.ai_usage where user_id = p_user and day = today;
  if n >= p_limit then
    return 'user_limit';
  end if;
  select coalesce(sum(requests), 0) into total from public.ai_usage where day = today;
  if total >= p_global_limit then
    return 'global_limit';
  end if;
  insert into public.ai_usage (user_id, day, requests)
  values (p_user, today, 1)
  on conflict (user_id, day) do update set requests = public.ai_usage.requests + 1;
  return 'ok';
end;
$$;

revoke all on function public.ai_usage_hit(uuid, integer) from public, anon, authenticated;
revoke all on function public.ai_usage_tokens(uuid, bigint, bigint) from public, anon, authenticated;
revoke all on function public.ai_quota_hit(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.ai_usage_hit(uuid, integer), public.ai_usage_tokens(uuid, bigint, bigint), public.ai_quota_hit(uuid, integer, integer) to service_role;

-- ───────────── Sync ─────────────
-- Storage limits per account, so one account (or a buggy client) cannot fill the free-tier
-- database for everyone. The owner can raise them: update private.sync_limits set max_bytes = …;
create table if not exists private.sync_limits (
  id boolean primary key default true check (id),
  max_bytes bigint not null default 52428800, -- 50 MB of stored JSON per account
  max_rows bigint not null default 300000,
  max_row_bytes integer not null default 65536
);
alter table private.sync_limits enable row level security;
insert into private.sync_limits default values on conflict do nothing;

-- Server clock in epoch ms, so clients can warn about a badly set device clock.
create or replace function public.server_time_ms()
returns bigint
language sql
stable
set search_path = ''
as $$ select (extract(epoch from now()) * 1000)::bigint $$;

revoke all on function public.server_time_ms() from public, anon;
grant execute on function public.server_time_ms() to authenticated;

-- sync_push v2: validates every row, tolerates the same key twice in one call (keeps the latest),
-- clamps timestamps from clocks set in the future, and enforces the storage limits.
create or replace function public.sync_push(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  lim private.sync_limits;
  max_ms bigint := (extract(epoch from now()) * 1000)::bigint + 300000;
  incoming_bytes bigint;
  used_bytes bigint;
  used_rows bigint;
  n integer;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'sign in with email to use sync' using errcode = '28000';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'expected an array of at most 500 rows' using errcode = '22023';
  end if;
  select * into lim from private.sync_limits limit 1;

  if exists (
    select 1 from jsonb_array_elements(p_rows) r
    where jsonb_typeof(r) <> 'object'
       or coalesce(r ->> 'tbl', '') !~ '^[a-z][a-z0-9_]{0,63}$'
       or char_length(coalesce(r ->> 'row_id', '')) not between 1 and 128
       or jsonb_typeof(r -> 'updated_at') is distinct from 'number'
       or (r -> 'deleted' is not null and jsonb_typeof(r -> 'deleted') <> 'boolean')
       or (not coalesce((r ->> 'deleted')::boolean, false) and jsonb_typeof(r -> 'data') is distinct from 'object')
       or octet_length(coalesce(r -> 'data', 'null'::jsonb)::text) > lim.max_row_bytes
  ) then
    raise exception 'invalid sync row (needs tbl, row_id, numeric updated_at and an object of at most % bytes)', lim.max_row_bytes using errcode = '22023';
  end if;

  select coalesce(sum(octet_length(coalesce(r -> 'data', 'null'::jsonb)::text)), 0) into incoming_bytes from jsonb_array_elements(p_rows) r;
  select coalesce(sum(pg_column_size(s.data)), 0), count(*) into used_bytes, used_rows from public.sync_rows s where s.user_id = uid;
  if used_bytes + incoming_bytes > lim.max_bytes or used_rows + jsonb_array_length(p_rows) > lim.max_rows then
    raise exception 'cloud storage quota reached for this account' using errcode = '53400';
  end if;

  with input as (
    select distinct on (tbl, row_id) tbl, row_id, data, updated_at, deleted
    from (
      select r ->> 'tbl' as tbl,
             r ->> 'row_id' as row_id,
             case when coalesce((r ->> 'deleted')::boolean, false) then null else r -> 'data' end as data,
             least(floor((r ->> 'updated_at')::numeric), max_ms)::bigint as updated_at,
             coalesce((r ->> 'deleted')::boolean, false) as deleted,
             o as ord
      from jsonb_array_elements(p_rows) with ordinality as e(r, o)
    ) x
    order by tbl, row_id, updated_at desc, ord desc
  ),
  up as (
    insert into public.sync_rows as s (user_id, tbl, row_id, data, updated_at, deleted, seq)
    select uid, tbl, row_id, data, updated_at, deleted, nextval('public.sync_rows_seq') from input
    on conflict (user_id, tbl, row_id) do update
      set data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted, seq = excluded.seq
      where s.updated_at < excluded.updated_at
    returning 1
  )
  select count(*) into n from up;
  return n;
end;
$$;

revoke all on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;

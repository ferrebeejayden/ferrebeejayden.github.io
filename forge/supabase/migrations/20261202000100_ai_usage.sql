-- Per-user daily AI usage counters for the ai-proxy edge function.
-- Only counts are stored: no prompts, replies or health data.

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  requests integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  primary key (user_id, day)
);

alter table public.ai_usage enable row level security;

-- Users may read their own usage; only the service role (the edge function) writes.
create policy "ai_usage: read own" on public.ai_usage for select using (auth.uid() = user_id);

-- Atomically counts one request and returns false when the daily limit is exceeded.
create or replace function public.ai_usage_hit(p_user uuid, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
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
set search_path = public
as $$
  update public.ai_usage
     set input_tokens = input_tokens + greatest(p_input, 0),
         output_tokens = output_tokens + greatest(p_output, 0)
   where user_id = p_user and day = (now() at time zone 'utc')::date;
$$;

revoke all on function public.ai_usage_hit(uuid, integer) from public, anon, authenticated;
revoke all on function public.ai_usage_tokens(uuid, bigint, bigint) from public, anon, authenticated;

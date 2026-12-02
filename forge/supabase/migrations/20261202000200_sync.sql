-- Optional cloud backup & sync. One row per synced local row, stored as JSON, last-writer-wins
-- by the client's updated_at. Readable only by its owner; written only through sync_push so the
-- server applies the LWW rule and assigns a monotonically increasing pull cursor (seq).
-- Anonymous accounts (used only for the AI assistant) cannot store data here.

create sequence if not exists public.sync_rows_seq;

create table if not exists public.sync_rows (
  user_id uuid not null references auth.users (id) on delete cascade,
  tbl text not null check (char_length(tbl) <= 64),
  row_id text not null check (char_length(row_id) <= 128),
  data jsonb check (data is null or octet_length(data::text) <= 262144),
  updated_at bigint not null,
  deleted boolean not null default false,
  seq bigint not null default nextval('public.sync_rows_seq'),
  primary key (user_id, tbl, row_id)
);

create index if not exists sync_rows_user_seq on public.sync_rows (user_id, seq);

alter table public.sync_rows enable row level security;

drop policy if exists "sync rows: owner reads" on public.sync_rows;
create policy "sync rows: owner reads" on public.sync_rows for select to authenticated using (auth.uid() = user_id);

drop policy if exists "sync rows: owner deletes" on public.sync_rows;
create policy "sync rows: owner deletes" on public.sync_rows for delete to authenticated using (auth.uid() = user_id);

-- No insert/update policies: writes go through sync_push.
revoke insert, update on public.sync_rows from anon, authenticated;

create or replace function public.sync_push(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'sign in with email to use sync' using errcode = '28000';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'expected an array of at most 500 rows' using errcode = '22023';
  end if;

  with input as (
    select r ->> 'tbl' as tbl,
           r ->> 'row_id' as row_id,
           case when coalesce((r ->> 'deleted')::boolean, false) then null else r -> 'data' end as data,
           (r ->> 'updated_at')::bigint as updated_at,
           coalesce((r ->> 'deleted')::boolean, false) as deleted
    from jsonb_array_elements(p_rows) as r
  ),
  up as (
    insert into public.sync_rows as s (user_id, tbl, row_id, data, updated_at, deleted, seq)
    select auth.uid(), tbl, row_id, data, updated_at, deleted, nextval('public.sync_rows_seq') from input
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

-- Test helpers (harness only; applied after the migrations, never to a real project).
--
-- Usage inside a *.test.sql file:
--   reset role;                       -- back to the superuser (needed before tests.login)
--   select tests.user('alice');       -- create an email account (idempotent)
--   select tests.user('ghost', true); -- create an anonymous account
--   select tests.login('alice');      -- act as alice: role authenticated + JWT claims, like PostgREST
--   select tests.login_anon();        -- act as a signed-out visitor (role anon)
--   select tests.ok(<bool>, 'description');
--   select tests.is(<actual>, <expected>, 'description');            -- text comparison
--   select tests.throws($$ <sql> $$, 'description' [, 'error regex']);
--   select tests.lives($$ <sql> $$, 'description');
--   select tests.rows($$ <select> $$)                                 -- count(*) of a query
-- Results are emitted as NOTICE lines "ok - …" / "not ok - …" that run.mjs collects.

create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

create table tests.users (name text primary key, id uuid not null unique, anonymous boolean not null);
grant select on tests.users to anon, authenticated, service_role;

create function tests.user(p_name text, p_anonymous boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
begin
  select id into v from tests.users where name = p_name;
  if v is not null then return v; end if;
  insert into auth.users (email, is_anonymous) values (case when p_anonymous then null else p_name || '@example.test' end, p_anonymous) returning id into v;
  insert into tests.users values (p_name, v, p_anonymous);
  return v;
end $$;

create function tests.id(p_name text) returns uuid
language sql stable set search_path = '' as $$ select id from tests.users where name = p_name $$;

-- Sets the same GUCs PostgREST sets for a request, then switches role (like `SET ROLE`).
create function tests.login(p_name text) returns void
language plpgsql set search_path = '' as $$
declare
  u tests.users;
begin
  select * into u from tests.users where name = p_name;
  if u.id is null then raise exception 'unknown test user %', p_name; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u.id, 'role', 'authenticated', 'is_anonymous', u.anonymous, 'email', case when u.anonymous then null else p_name || '@example.test' end)::text, false);
  perform set_config('request.jwt.claim.sub', u.id::text, false);
  perform set_config('role', 'authenticated', false);
end $$;

create function tests.login_anon() returns void
language plpgsql set search_path = '' as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  perform set_config('request.jwt.claim.sub', '', false);
  perform set_config('role', 'anon', false);
end $$;

create function tests.login_service() returns void
language plpgsql set search_path = '' as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', false);
  perform set_config('request.jwt.claim.sub', '', false);
  perform set_config('role', 'service_role', false);
end $$;

create function tests.ok(p_cond boolean, p_desc text) returns void
language plpgsql set search_path = '' as $$
begin
  if coalesce(p_cond, false) then raise notice 'ok - %', p_desc;
  else raise notice 'not ok - %', p_desc;
  end if;
end $$;

create function tests.is(p_actual anyelement, p_expected anyelement, p_desc text) returns void
language plpgsql set search_path = '' as $$
begin
  if p_actual is not distinct from p_expected then raise notice 'ok - %', p_desc;
  else raise notice 'not ok - % (got %, expected %)', p_desc, coalesce(p_actual::text, 'NULL'), coalesce(p_expected::text, 'NULL');
  end if;
end $$;

-- Runs p_sql as the current role; passes when it raises (optionally matching p_pattern).
create function tests.throws(p_sql text, p_desc text, p_pattern text default null) returns void
language plpgsql set search_path = '' as $$
begin
  begin
    execute p_sql;
  exception when others then
    if p_pattern is null or sqlerrm ~* p_pattern then
      raise notice 'ok - %', p_desc;
    else
      raise notice 'not ok - % (raised "%", expected /%/)', p_desc, sqlerrm, p_pattern;
    end if;
    return;
  end;
  raise notice 'not ok - % (no error raised)', p_desc;
end $$;

create function tests.lives(p_sql text, p_desc text) returns void
language plpgsql set search_path = '' as $$
begin
  execute p_sql;
  raise notice 'ok - %', p_desc;
exception when others then
  raise notice 'not ok - % (raised "%")', p_desc, sqlerrm;
end $$;

-- count(*) of an arbitrary query, run as the current role (errors count as -1 so tests fail loudly).
create function tests.rows(p_sql text) returns bigint
language plpgsql set search_path = '' as $$
declare
  n bigint;
begin
  execute 'select count(*) from (' || p_sql || ') q' into n;
  return n;
exception when others then
  raise notice 'note: query failed (%): %', sqlerrm, p_sql;
  return -1;
end $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

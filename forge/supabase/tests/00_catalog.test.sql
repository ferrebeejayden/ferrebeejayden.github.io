-- Schema-wide invariants, checked from the catalogs so new tables and functions are covered
-- automatically.

-- 1. Row-level security is on for every table in the schemas we own (public and private).
select tests.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and not c.relrowsecurity
), 'RLS is enabled on every table in public and private');

select tests.is(
  (select string_agg(n.nspname || '.' || c.relname, ', ' order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and not c.relrowsecurity),
  null, 'list of tables without RLS is empty');

-- 2. Views in public would bypass RLS (they run as their owner) unless security_invoker.
select tests.is(
  (select string_agg(c.relname, ', ') from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('v', 'm') and not coalesce(c.reloptions @> array['security_invoker=true'], false)),
  null, 'no public views that bypass RLS');

-- 3. Every SECURITY DEFINER function pins search_path to an empty (or pg_catalog-only) path.
select tests.is(
  (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prosecdef
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg
                     where cfg in ('search_path=""', 'search_path=', 'search_path=pg_catalog', 'search_path=pg_catalog, pg_temp'))),
  null, 'every SECURITY DEFINER function sets search_path to an empty path');

-- 4. Signed-out visitors (anon) can execute no function in public, except health_ingest: an
--    iPhone Shortcut calls it with the public key and a per-person link token (checked inside).
select tests.is(
  (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
     and p.oid <> 'public.health_ingest(text,jsonb)'::regprocedure),
  null, 'anon cannot execute any public function except health_ingest');

-- 5. Signed-in users can execute only the intended RPCs (everything else is service-role only).
select tests.is(
  (select string_agg(p.proname, ', ' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
     and p.proname not in ('sync_push', 'server_time_ms', 'delete_my_account',
                           'health_link_create', 'health_link_status', 'health_link_revoke', 'health_ingest',
                           'create_invite', 'invite_preview', 'redeem_invite', 'block_user',
                           'share_item', 'create_challenge', 'join_challenge', 'challenge_leaderboard',
                           'post_progress_profile', 'post_progress_weeks', 'progress_leaderboard', 'challenge_progress')),
  null, 'authenticated can execute only the allow-listed RPCs');

select tests.ok(not has_function_privilege('authenticated', 'public.ai_usage_hit(uuid, integer)', 'execute'), 'ai_usage_hit is service-role only');
select tests.ok(not has_function_privilege('authenticated', 'public.ai_usage_tokens(uuid, bigint, bigint)', 'execute'), 'ai_usage_tokens is service-role only');
select tests.ok(not has_function_privilege('authenticated', 'public.delete_user_data(uuid)', 'execute'), 'delete_user_data is service-role only');
select tests.ok(has_function_privilege('service_role', 'public.delete_user_data(uuid)', 'execute'), 'service role can run delete_user_data');

-- 6. API roles have no TRUNCATE / TRIGGER / REFERENCES on any table (RLS does not cover TRUNCATE).
select tests.is(
  (select string_agg(c.relname || ':' || r.rolname || ':' || pr, ', ') from pg_class c join pg_namespace n on n.oid = c.relnamespace
     cross join (values ('anon'), ('authenticated')) r(rolname)
     cross join (values ('truncate'), ('trigger'), ('references')) pv(pr)
   where n.nspname in ('public', 'private') and c.relkind = 'r' and has_table_privilege(r.rolname, c.oid, pr)),
  null, 'anon/authenticated hold no TRUNCATE, TRIGGER or REFERENCES privileges');

-- 7. Signed-out visitors hold no table privileges at all (no feature works signed out).
select tests.is(
  (select string_agg(c.relname, ', ') from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
     and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert') or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete'))),
  null, 'anon has no table privileges in public');

-- 8. Sequences are not directly usable by API roles.
select tests.is(
  (select string_agg(c.relname, ', ') from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'S' and (has_sequence_privilege('anon', c.oid, 'usage') or has_sequence_privilege('authenticated', c.oid, 'usage') or has_sequence_privilege('authenticated', c.oid, 'update'))),
  null, 'API roles cannot use sequences directly');

-- 9. The private schema is for RLS helpers only; it must not be exposed through the Data API.
--    (PostgREST exposes the schemas listed in the project's API settings: keep it to public.)
select tests.ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                            where n.nspname = 'private' and c.relkind = 'r'
                              and (has_table_privilege('authenticated', c.oid, 'select') or has_table_privilege('anon', c.oid, 'select'))),
  'private tables are not readable by API roles');

-- 10. Every column that stores a user id cascades when the auth user is deleted (account deletion).
select tests.is(
  (select string_agg(cl.relname || '.' || a.attname, ', ')
   from pg_attribute a join pg_class cl on cl.oid = a.attrelid join pg_namespace n on n.oid = cl.relnamespace
   where n.nspname in ('public', 'private') and cl.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype
     and a.attname in ('user_id', 'owner_id', 'author_id', 'recipient_id', 'blocker_id', 'blocked_id', 'user_a', 'user_b')
     and not exists (select 1 from pg_constraint k where k.conrelid = cl.oid and k.contype = 'f' and a.attnum = any (k.conkey) and k.confdeltype = 'c')),
  null, 'every user-id column has an ON DELETE CASCADE foreign key');

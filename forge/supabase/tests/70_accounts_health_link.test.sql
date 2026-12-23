-- 1.8: delete_my_account and the Apple Health link (health_link_* and health_ingest).
select tests.user('alice');
select tests.user('bob');
select tests.user('ghost', true);

-- ───── Link tokens ─────
select tests.login_anon();
select tests.throws($$ select public.health_link_create() $$, 'signed-out visitors cannot create a link');
select tests.login('ghost');
select tests.throws($$ select public.health_link_create() $$, 'anonymous sessions cannot create a link', 'sign in with email');

select tests.login('alice');
create temp table t_tok (who text primary key, token text);
grant all on t_tok to anon, authenticated;
insert into t_tok values ('alice1', public.health_link_create());
select tests.ok((select token ~ '^fhs_[0-9a-f]{48}$' from t_tok where who = 'alice1'), 'token has the documented format');
select tests.is((public.health_link_status() ->> 'connected'), 'true', 'status says connected');
select tests.is((public.health_link_status() ->> 'last_used_at'), null, 'never used yet');
select tests.throws($$ select * from private.health_links $$, 'the link table is not readable from the API');

select tests.login('bob');
insert into t_tok values ('bob', public.health_link_create());
select tests.is((public.health_link_status() ->> 'connected'), 'true', 'bob has his own link');

-- ───── Ingest with the public key only (anon) ─────
select tests.login_anon();
select tests.throws($$ select public.health_ingest('fhs_' || repeat('0', 48), '{"date":"2026-12-20","steps":100}') $$, 'an unknown token is refused', 'not connected');
select tests.throws($$ select public.health_ingest('not-a-token', '{"date":"2026-12-20","steps":100}') $$, 'a malformed token is refused', 'invalid');
select tests.throws($$ select public.health_ingest(null, '{"steps":100}') $$, 'a missing token is refused');

select tests.is((public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', current_date::text, 'steps', 8412)) ->> 'ok'), 'true', 'alice''s token saves steps');
-- Same day again: replaces, never adds.
select tests.lives($$ select public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', current_date::text, 'steps', '9,034')) $$, 'a later run for the same day (text with a grouping mark)');
select tests.lives($$ select public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', current_date::text, 'distance_km', '6,2')) $$, 'distance in a separate run, decimal comma');
select tests.lives($$ select public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', (current_date - 1)::text, 'sleep_minutes', 431, 'weight_lb', 180)) $$, 'sleep and weight for yesterday');
-- A run before the Watch synced (or on a night without sleep data) sends zeros: they never replace real numbers.
select tests.is((public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', current_date::text, 'steps', 0, 'distance_km', 0, 'sleep_minutes', 0)) -> 'ignored_zero'), '["steps", "distance", "sleep"]'::jsonb, 'zeros are reported as ignored');
select tests.is((public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', current_date::text, 'steps', 0)) -> 'saved'), '[]'::jsonb, 'a send with only zeros saves nothing');

-- Validation
select tests.throws($$ select public.health_ingest((select token from t_tok where who = 'alice1'), '{"steps":10}') $$, 'date is required', 'YYYY-MM-DD');
select tests.throws($$ select public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', (current_date - 90)::text, 'steps', 10)) $$, 'old dates are refused', 'last 60 days');
select tests.throws($$ select public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', (current_date + 5)::text, 'steps', 10)) $$, 'future dates are refused');
select tests.throws($$ select public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', current_date::text, 'steps', 900000)) $$, 'impossible step counts are refused', 'out of range');
select tests.throws($$ select public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', current_date::text, 'steps', 'lots')) $$, 'text that is not a number is refused', 'expected a number');
select tests.throws($$ select public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', current_date::text)) $$, 'an empty payload is refused', 'nothing to save');
select tests.throws($$ select public.health_ingest((select token from t_tok where who = 'alice1'), '[1,2]') $$, 'a non-object payload is refused');
select tests.throws($$ select public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', current_date::text, 'weight_kg', 5)) $$, 'an impossible weight is refused');

-- ───── What landed in alice's synced rows ─────
select tests.login('alice');
select tests.is(tests.rows($$ select * from public.sync_rows where tbl = 'activity_days' $$), 1::bigint, 'one activity row for today, however often it is sent');
select tests.is((select data ->> 'steps' from public.sync_rows where tbl = 'activity_days'), '9034', 'the latest step total replaced the earlier one');
select tests.is((select data ->> 'distance_m' from public.sync_rows where tbl = 'activity_days'), '6200.0', 'distance merged into the same day');
select tests.is((select data ->> 'source' from public.sync_rows where tbl = 'activity_days'), 'apple_health', 'source is Apple Health');
select tests.is((select row_id from public.sync_rows where tbl = 'activity_days'), 'ahs-act-' || current_date::text, 'fixed id per day');
select tests.is((select data ->> 'duration_min' from public.sync_rows where tbl = 'sleep_records'), '431', 'sleep minutes stored');
select tests.is(tests.rows($$ select * from public.sync_rows where tbl = 'sleep_records' $$), 1::bigint, 'no empty night was saved for today');
select tests.is((select data ->> 'date' from public.sync_rows where tbl = 'sleep_records'), (current_date - 1)::text, 'sleep filed under the day sent');
select tests.is((select data ->> 'value' from public.sync_rows where tbl = 'body_measurements'), '81.65', 'pounds converted to kg');
select tests.is((select data ->> 'kind' from public.sync_rows where tbl = 'body_measurements'), 'weight', 'stored as a weight');
select tests.ok((public.health_link_status() ->> 'last_used_at') is not null, 'last use is recorded');
select tests.is((public.health_link_status() -> 'last_summary' ->> 'date'), current_date::text, 'last summary names the last day received (the zeros-only send)');
select tests.is((public.health_link_status() -> 'last_summary' -> 'ignored_zero'), '["steps"]'::jsonb, 'last summary says what was ignored');

-- Isolation: bob sees none of alice's rows, and his token writes only to him.
select tests.login('bob');
select tests.is(tests.rows($$ select * from public.sync_rows $$), 0::bigint, 'bob sees none of alice''s imports');
select tests.login_anon();
select tests.lives($$ select public.health_ingest((select token from t_tok where who = 'bob'), jsonb_build_object('date', current_date::text, 'steps', 50)) $$, 'bob''s token');
select tests.login('alice');
select tests.is((select data ->> 'steps' from public.sync_rows where tbl = 'activity_days'), '9034', 'bob''s import did not touch alice''s day');

-- ───── Replace and revoke ─────
select tests.login('alice');
insert into t_tok values ('alice2', public.health_link_create());
select tests.login_anon();
select tests.throws($$ select public.health_ingest((select token from t_tok where who = 'alice1'), jsonb_build_object('date', current_date::text, 'steps', 1)) $$, 'a replaced token stops working', 'not connected');
select tests.lives($$ select public.health_ingest((select token from t_tok where who = 'alice2'), jsonb_build_object('date', current_date::text, 'steps', 9500)) $$, 'the new token works');
select tests.login('alice');
select tests.is(public.health_link_revoke(), true, 'disconnect');
select tests.is((public.health_link_status() ->> 'connected'), 'false', 'status says disconnected');
select tests.login_anon();
select tests.throws($$ select public.health_ingest((select token from t_tok where who = 'alice2'), jsonb_build_object('date', current_date::text, 'steps', 1)) $$, 'a revoked token stops working', 'not connected');

-- ───── delete_my_account ─────
select tests.login_anon();
select tests.throws($$ select public.delete_my_account() $$, 'signed-out visitors cannot delete anything');
select tests.login('bob');
select tests.lives($$ select public.delete_my_account() $$, 'bob deletes his own account');
reset role;
select tests.is((select count(*) from auth.users where id = tests.id('bob')), 0::bigint, 'bob''s sign-in is gone');
select tests.is((select count(*) from public.sync_rows where user_id = tests.id('bob')), 0::bigint, 'bob''s synced rows are gone');
select tests.is((select count(*) from private.health_links where user_id = tests.id('bob')), 0::bigint, 'bob''s link is gone');
select tests.ok((select count(*) from public.sync_rows where user_id = tests.id('alice')) > 0, 'alice''s rows are untouched');
select tests.is((select count(*) from auth.users where id = tests.id('alice')), 1::bigint, 'alice''s account is untouched');

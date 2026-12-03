-- Cloud sync: sync_rows + sync_push.
select tests.user('alice');
select tests.user('bob');
select tests.user('ghost', true);

-- alice pushes two rows and a tombstone
select tests.login('alice');
select tests.is(public.sync_push('[
  {"tbl":"workout_sessions","row_id":"s1","data":{"id":"s1","name":"Push"},"updated_at":1000,"deleted":false},
  {"tbl":"sets","row_id":"x1","data":{"id":"x1","reps":5},"updated_at":1000,"deleted":false},
  {"tbl":"sets","row_id":"x0","data":null,"updated_at":900,"deleted":true}
]'::jsonb), 3, 'alice pushes 3 rows');
select tests.is(tests.rows('select * from public.sync_rows'), 3::bigint, 'alice reads her 3 rows');
select tests.is((select data ->> 'name' from public.sync_rows where row_id = 's1'), 'Push', 'alice reads her data');

-- Last-writer-wins: an older write is ignored, a newer one wins.
select tests.is(public.sync_push('[{"tbl":"workout_sessions","row_id":"s1","data":{"id":"s1","name":"Old"},"updated_at":999,"deleted":false}]'), 0, 'older write is skipped');
select tests.is(public.sync_push('[{"tbl":"workout_sessions","row_id":"s1","data":{"id":"s1","name":"New"},"updated_at":2000,"deleted":false}]'), 1, 'newer write wins');
select tests.is((select data ->> 'name' from public.sync_rows where row_id = 's1'), 'New', 'newer data stored');
select tests.ok((select seq from public.sync_rows where row_id = 's1') > (select seq from public.sync_rows where row_id = 'x1'), 'a winning write moves the row past the pull cursor');

-- Direct writes are refused; everything goes through sync_push.
select tests.throws($$ insert into public.sync_rows (user_id, tbl, row_id, data, updated_at) values (auth.uid(), 'sets', 'zz', '{}', 1) $$, 'direct insert refused');
select tests.throws($$ update public.sync_rows set data = '{}' where row_id = 's1' $$, 'direct update refused');
select tests.throws($$ select nextval('public.sync_rows_seq') $$, 'sequence not usable directly');

-- Same key twice in one call (a row re-created after a hard delete) must not break sync.
select tests.lives($$ select public.sync_push('[
  {"tbl":"sets","row_id":"dup","data":null,"updated_at":3000,"deleted":true},
  {"tbl":"sets","row_id":"dup","data":{"id":"dup","reps":8},"updated_at":3001,"deleted":false}
]') $$, 'duplicate keys in one push are accepted');
select tests.is((select deleted from public.sync_rows where row_id = 'dup'), false, 'the later of two duplicates wins');

-- Malformed input is rejected rather than half-applied.
select tests.throws($$ select public.sync_push('{"tbl":"sets"}') $$, 'non-array payload rejected');
select tests.throws($$ select public.sync_push('[{"tbl":"sets","row_id":"a","data":{"id":"a"},"updated_at":"soon"}]') $$, 'non-numeric updated_at rejected');
select tests.throws($$ select public.sync_push('[{"tbl":"Robert''); drop table x;--","row_id":"a","data":{"id":"a"},"updated_at":1}]') $$, 'table names must be identifiers');
select tests.throws($$ select public.sync_push('[{"tbl":"sets","row_id":"a","data":"not an object","updated_at":1}]') $$, 'row data must be a JSON object');
select tests.throws($$ select public.sync_push('[{"tbl":"sets","row_id":"","data":{"id":""},"updated_at":1}]') $$, 'empty row id rejected');
select tests.throws($$ select public.sync_push(null) $$, 'null payload rejected');
select tests.throws(format($$ select public.sync_push(%L::jsonb) $$, (select jsonb_agg(jsonb_build_object('tbl', 'sets', 'row_id', 'r' || g, 'data', jsonb_build_object('id', 'r' || g), 'updated_at', 1)) from generate_series(1, 501) g)), 'more than 500 rows per call rejected');
select tests.throws(format($$ select public.sync_push(%L::jsonb) $$, jsonb_build_array(jsonb_build_object('tbl', 'sets', 'row_id', 'big', 'data', jsonb_build_object('id', 'big', 'blob', repeat('x', 70000)), 'updated_at', 1)))::text, 'rows over 64 KB rejected');

-- A device with a clock far in the future cannot pin a row forever: stored time is clamped to server time.
select public.sync_push('[{"tbl":"goals","row_id":"g1","data":{"id":"g1"},"updated_at":99999999999999,"deleted":false}]');
select tests.ok((select updated_at from public.sync_rows where row_id = 'g1') <= public.server_time_ms() + 300000, 'future timestamps are clamped to server time (+5 min)');
select tests.ok(abs(public.server_time_ms() - (extract(epoch from now()) * 1000)::bigint) < 5000, 'server_time_ms reports server time for clock-skew checks');

-- bob sees none of alice's rows and cannot touch them.
reset role;
select tests.login('bob');
select tests.is(tests.rows('select * from public.sync_rows'), 0::bigint, 'bob cannot read alice''s rows');
select tests.is(tests.rows($$ select * from public.sync_rows where user_id = tests.id('alice') $$), 0::bigint, 'bob cannot read alice''s rows by user_id');
delete from public.sync_rows where user_id = tests.id('alice');
select public.sync_push('[{"tbl":"workout_sessions","row_id":"s1","data":{"id":"s1","name":"Hijack"},"updated_at":5000,"deleted":false}]');
reset role;
select tests.is((select data ->> 'name' from public.sync_rows where user_id = tests.id('alice') and row_id = 's1'), 'New', 'bob''s delete and push did not touch alice''s row');
select tests.is((select data ->> 'name' from public.sync_rows where user_id = tests.id('bob') and row_id = 's1'), 'Hijack', 'bob''s push went to his own namespace');

-- Anonymous (assistant-only) accounts and signed-out visitors cannot sync.
select tests.login('ghost');
select tests.throws($$ select public.sync_push('[{"tbl":"sets","row_id":"a","data":{"id":"a"},"updated_at":1}]') $$, 'anonymous account cannot push', 'sign in with email');
reset role;
select tests.login_anon();
select tests.throws($$ select public.sync_push('[]') $$, 'signed-out visitor cannot call sync_push');
select tests.throws($$ select * from public.sync_rows $$, 'signed-out visitor cannot read sync_rows');
reset role;

-- Owner can delete her own cloud copy (Backup & sync → Delete cloud copy).
select tests.login('alice');
delete from public.sync_rows where user_id = auth.uid();
select tests.is(tests.rows('select * from public.sync_rows'), 0::bigint, 'alice deleted her cloud copy');
reset role;
select tests.ok((select count(*) from public.sync_rows where user_id = tests.id('bob')) > 0, 'bob''s rows survive alice''s delete');

-- Per-account storage quota (protects the shared free-tier database from one account).
select tests.login('alice');
select tests.lives($$ select public.sync_push(jsonb_build_array(jsonb_build_object('tbl', 'sets', 'row_id', 'q1', 'data', jsonb_build_object('id', 'q1', 'pad', (select string_agg(md5(g::text), '') from generate_series(1, 1800) g)), 'updated_at', 1))) $$, 'a 58 KB row is fine');
reset role;
update private.sync_limits set max_bytes = 10000;
select tests.login('alice');
select tests.throws($$ select public.sync_push(jsonb_build_array(jsonb_build_object('tbl', 'sets', 'row_id', 'q2', 'data', jsonb_build_object('id', 'q2', 'pad', (select string_agg(md5((g + 5000)::text), '') from generate_series(1, 1800) g)), 'updated_at', 1))) $$, 'pushes beyond the storage quota are refused', 'quota');
reset role;

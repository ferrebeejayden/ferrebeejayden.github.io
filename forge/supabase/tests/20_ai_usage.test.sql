-- AI usage counters (ai-proxy quota).
select tests.user('alice');
select tests.user('bob');
select tests.user('ghost', true);

-- Only the service role (the edge function) can count usage.
select tests.login_service();
select tests.is(public.ai_usage_hit(tests.id('alice'), 2), true, 'service role counts alice''s first request');
select tests.is(public.ai_usage_hit(tests.id('alice'), 2), true, 'second request within the limit');
select tests.is(public.ai_usage_hit(tests.id('alice'), 2), false, 'third request is over the daily limit');
select tests.lives($$ select public.ai_usage_tokens(tests.id('alice'), 100, 50) $$, 'service role records tokens');
select tests.lives($$ select public.ai_usage_tokens(tests.id('alice'), -100, -50) $$, 'negative token counts are ignored');
select tests.throws($$ select public.ai_usage_hit(null, 10) $$, 'ai_usage_hit validates its user argument');
select tests.throws($$ select public.ai_usage_hit(tests.id('alice'), -1) $$, 'ai_usage_hit validates its limit argument');
select tests.is(public.ai_quota_hit(tests.id('bob'), 5, 100), 'ok', 'ai_quota_hit: ok within both limits');
select tests.is(public.ai_quota_hit(tests.id('bob'), 5, 4), 'global_limit', 'ai_quota_hit: global daily cap applies across all accounts');
select tests.is(public.ai_quota_hit(tests.id('ghost'), 0, 100), 'user_limit', 'ai_quota_hit: per-user limit');
select tests.is(public.ai_quota_hit(tests.id('bob'), 2, 100), 'ok', 'ai_quota_hit: bob''s second request');
select tests.is(public.ai_quota_hit(tests.id('bob'), 2, 100), 'user_limit', 'ai_quota_hit: bob over his limit');
select tests.is(public.ai_quota_hit(tests.id('bob'), 2, 100), 'user_limit', 'ai_quota_hit: still over');
reset role;
select tests.is((select requests from public.ai_usage where user_id = tests.id('bob')), 2, 'refused requests are not counted (cannot drain the global budget)');
select tests.is((select count(*) from public.ai_usage where user_id = tests.id('ghost')), 0::bigint, 'a refused first request creates no row');
select tests.login_service();
select tests.throws($$ select public.ai_quota_hit(tests.id('bob'), -1, 100) $$, 'ai_quota_hit validates its limits');
reset role;
select tests.is((select input_tokens from public.ai_usage where user_id = tests.id('alice')), 100::bigint, 'token counter unchanged by negative values');

-- Users can read only their own counters and cannot change them.
select tests.login('alice');
select tests.is(tests.rows('select * from public.ai_usage'), 1::bigint, 'alice sees only her own usage row');
select tests.throws($$ select public.ai_usage_hit(auth.uid(), 1000000) $$, 'alice cannot call ai_usage_hit');
select tests.throws($$ select public.ai_quota_hit(auth.uid(), 1000000, 1000000) $$, 'alice cannot call ai_quota_hit');
select tests.throws($$ select public.ai_usage_tokens(auth.uid(), 1, 1) $$, 'alice cannot call ai_usage_tokens');
update public.ai_usage set requests = 0;
delete from public.ai_usage;
select tests.throws($$ insert into public.ai_usage (user_id, requests) values (auth.uid(), 0) $$, 'alice cannot insert usage rows');
reset role;
select tests.is((select requests from public.ai_usage where user_id = tests.id('alice')), 3, 'alice''s update/delete attempts changed nothing');

select tests.login('bob');
select tests.is(tests.rows($$ select * from public.ai_usage where user_id = tests.id('alice') $$), 0::bigint, 'bob cannot read alice''s usage');
reset role;

select tests.login_anon();
select tests.throws($$ select * from public.ai_usage $$, 'signed-out visitors cannot read usage');
reset role;

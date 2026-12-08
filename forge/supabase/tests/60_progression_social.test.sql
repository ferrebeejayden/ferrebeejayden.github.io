-- Progression on Friends (supabase/migrations/20261208000100_progression_social.sql): privacy
-- switches, shared progress, weekly counts, leaderboards and progress challenges.

-- The migration is additive and idempotent: applying it a second time raises nothing.
\ir ../migrations/20261208000100_progression_social.sql
select tests.ok(true, 'the progression migration applies a second time without errors');

select tests.user('alice');
select tests.user('bob');
select tests.user('carol');
select tests.user('dave');
select tests.user('erin');
select tests.user('ghost', true);
insert into public.profiles (id, handle, display_name) values
  (tests.id('alice'), 'alice', 'Alice'), (tests.id('bob'), 'bob', 'Bob'), (tests.id('carol'), 'carol', 'Carol'), (tests.id('dave'), 'dave', 'Dave'), (tests.id('erin'), 'erin', 'Erin');
-- alice is friends with bob, carol and erin; bob, carol and erin are not friends with each other; dave is a stranger.
insert into public.friendships (user_a, user_b)
select least(tests.id('alice'), tests.id(x)), greatest(tests.id('alice'), tests.id(x)) from unnest(array['bob', 'carol', 'erin']) x;

create temp table d as select date_trunc('week', (now() at time zone 'utc')::date)::date as mon, (now() at time zone 'utc')::date as today;
grant all on d to public;
create temp table if not exists ids (name text primary key, id uuid);
grant all on ids to public;

-- One weekly snapshot as JSON (mastery totals left out when null).
create function tests.wk(p_week date, td int, wo int, rec int, imp int, pd int, pt int, ml int default null, mr int default null) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('week_start', p_week, 'training_days', td, 'workouts', wo, 'records', rec, 'improvements', imp,
                                              'planned_done', pd, 'planned_target', pt, 'mastery_levels', ml, 'mastery_ranks', mr))
$$;
create function tests.mon(p_weeks_back int default 0) returns date language sql stable set search_path = '' as $$ select mon - 7 * p_weeks_back from pg_temp.d $$;
create function tests.today() returns date language sql stable set search_path = '' as $$ select today from pg_temp.d $$;

-- ── Switches: off by default, owner only ──
select tests.login('alice');
select tests.is((select share_level or share_mastery or share_streak or share_achievements or share_avatar_figure or appear_on_leaderboards from public.social_settings),
                false, 'every progression switch defaults to off');
select tests.lives($$ update public.social_settings set share_streak = true where user_id = auth.uid() $$, 'alice changes her own progression switches');
update public.social_settings set share_streak = false where user_id = auth.uid();
reset role;
select tests.login('bob');
select tests.is(tests.rows($$ select share_level from public.social_settings where user_id = tests.id('alice') $$), 0::bigint, 'friends cannot read each other''s progression switches');
update public.social_settings set appear_on_leaderboards = true, share_level = true where user_id = tests.id('alice');
reset role;
select tests.is((select appear_on_leaderboards or share_level from public.social_settings where user_id = tests.id('alice')), false, 'bob cannot switch alice''s sharing on');

-- ── Nothing leaves while the switches are off ──
select tests.login('alice');
select tests.is(public.post_progress_profile(tests.today(), 12, '{"strength": 8}', 3,
                  '[{"exercise_id":"bench-press-barbell","name":"Bench Press (Barbell)","rank":"C","level":11}]',
                  '[{"id":"workouts_10","earned_on":"2026-11-01"}]', '{"v":1,"hair":"short"}'),
                null::jsonb, 'with every switch off post_progress_profile stores nothing');
select tests.is(tests.rows('select * from public.progress_profiles'), 0::bigint, 'no progress row exists');
select tests.throws($$ insert into public.progress_profiles (user_id, as_of, level) values (auth.uid(), current_date, 99) $$, 'progress rows cannot be written directly', 'permission denied');
select tests.throws($$ update public.progress_profiles set level = 99 $$, 'progress rows cannot be edited directly', 'permission denied');
select tests.throws($$ insert into public.progress_weeks (user_id, week_start, training_days, workouts, records, improvements, planned_done, planned_target)
                      values (auth.uid(), tests.mon(), 9, 0, 0, 0, 0, 1) $$, 'weekly counts cannot be written directly', 'permission denied');
select tests.throws($$ select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(), 3, 3, 1, 1, 2, 3))) $$,
                    'weekly counts need "Appear on leaderboards" or a progress challenge', 'appear on leaderboards');
select tests.is(tests.rows('select * from public.progress_weeks'), 0::bigint, 'no weekly counts stored');

-- ── Each switch stores only its own fields ──
update public.social_settings set share_level = true where user_id = auth.uid();
select tests.is((public.post_progress_profile(tests.today(), 12, '{"strength": 8, "consistency": 6}', 3,
                   '[{"exercise_id":"bench-press-barbell","name":"Bench Press (Barbell)","rank":"C","level":11}]',
                   '[{"id":"workouts_10","earned_on":"2026-11-01"}]', '{"v":1,"hair":"short"}') ->> 'level')::int,
                12, 'with "Share level" on the level is stored');
select tests.is((select strength_level from public.progress_profiles where user_id = auth.uid()), 8, 'attribute levels are stored with the level');
select tests.is((select endurance_level from public.progress_profiles where user_id = auth.uid()), null::int, 'attributes with no data stay empty');
select tests.ok((select streak_weeks is null and mastery is null and achievements is null and avatar_figure is null from public.progress_profiles where user_id = auth.uid()),
                'streak, mastery, achievements and the avatar figure are dropped while their switches are off');
update public.social_settings set share_mastery = true, share_streak = true, share_achievements = true, share_avatar_figure = true where user_id = auth.uid();
select public.post_progress_profile(tests.today(), 12, '{"strength": 8, "consistency": 6}', 3,
         '[{"exercise_id":"bench-press-barbell","name":"Bench Press (Barbell)","rank":"C","level":11},{"exercise_id":"squat-barbell","name":"Squat (Barbell)","rank":"D","level":6}]',
         '[{"id":"workouts_10","earned_on":"2026-11-01"}]', '{"v":1,"hair":"short","hairColor":"#3b2a1a","height":0.6,"accessories":["cap"]}');
select tests.ok((select streak_weeks = 3 and jsonb_array_length(mastery) = 2 and achievements -> 0 ->> 'id' = 'workouts_10' and avatar_figure ->> 'hair' = 'short' from public.progress_profiles where user_id = auth.uid()),
                'with every switch on each field is stored');
reset role;

-- ── Who can read shared progress ──
select tests.login('bob');
select tests.is(tests.rows($$ select * from public.progress_profiles where user_id = tests.id('alice') $$), 1::bigint, 'a friend sees what alice shares');
select tests.is((select mastery -> 0 ->> 'rank' from public.progress_profiles where user_id = tests.id('alice')), 'C', 'a friend sees alice''s mastery ranks');
select tests.is((select avatar_figure ->> 'hair' from public.progress_profiles where user_id = tests.id('alice')), 'short', 'a friend sees alice''s drawn avatar');
reset role;
select tests.login('dave');
select tests.is(tests.rows('select * from public.progress_profiles'), 0::bigint, 'strangers see no shared progress');
reset role;
select tests.login('ghost');
select tests.is(tests.rows('select * from public.progress_profiles'), 0::bigint, 'anonymous accounts see no shared progress');
select tests.throws($$ select public.post_progress_profile(current_date, 1) $$, 'anonymous accounts cannot share progress', 'sign in');
reset role;
select tests.login_anon();
select tests.throws($$ select * from public.progress_profiles $$, 'signed-out visitors cannot read shared progress');
select tests.throws($$ select public.progress_leaderboard('consistency', 4, current_date) $$, 'signed-out visitors cannot open leaderboards');
reset role;

-- Challenge mates who aren't friends see each other's name, never their progress.
select tests.login('bob');
update public.social_settings set share_level = true, appear_in_challenges = true where user_id = auth.uid();
select public.post_progress_profile(tests.today(), 4);
reset role;
select tests.login('alice');
update public.social_settings set appear_in_challenges = true where user_id = auth.uid();
insert into ids select 'workouts', public.create_challenge('Most workouts', 'workouts', current_date, current_date + 13);
reset role;
select tests.login('bob');
select public.join_challenge((select id from ids where name = 'workouts'));
reset role;
select tests.login('carol');
update public.social_settings set appear_in_challenges = true where user_id = auth.uid();
select public.join_challenge((select id from ids where name = 'workouts'));
select tests.is(tests.rows($$ select * from public.profiles where id = tests.id('bob') $$), 1::bigint, 'carol sees bob''s name through their challenge');
select tests.is(tests.rows($$ select * from public.progress_profiles where user_id = tests.id('bob') $$), 0::bigint, '... but not bob''s progress (friends only)');
reset role;

-- ── Turning a switch off withdraws its field at once ──
select tests.login('alice');
update public.social_settings set share_mastery = false where user_id = auth.uid();
reset role;
select tests.login('bob');
select tests.is((select mastery from public.progress_profiles where user_id = tests.id('alice')), null::jsonb, 'switching mastery off clears alice''s ranks for friends');
select tests.is((select level from public.progress_profiles where user_id = tests.id('alice')), 12, '... and leaves the level she still shares');
reset role;
select tests.login('alice');
update public.social_settings set share_avatar_figure = false where user_id = auth.uid();
select tests.is((select avatar_figure from public.progress_profiles where user_id = auth.uid()), null::jsonb, 'switching the avatar off clears the figure');
update public.social_settings set share_level = false, share_streak = false, share_achievements = false where user_id = auth.uid();
select tests.is(tests.rows('select * from public.progress_profiles where user_id = auth.uid()'), 0::bigint, 'with every switch off the progress row is gone');
reset role;

-- ── Input limits ──
select tests.login('alice');
update public.social_settings set share_level = true, share_mastery = true, share_achievements = true, share_avatar_figure = true where user_id = auth.uid();
select tests.throws($$ select public.post_progress_profile(tests.today(), 5000) $$, 'levels above 1000 are rejected', 'progress_profiles_level_check');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, '{"bodyweight": 80}') $$, 'unknown attributes are rejected', 'unknown attribute');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, '{"strength": 2.5}') $$, 'attribute levels must be whole numbers', 'whole numbers');
select tests.throws($$ select public.post_progress_profile(tests.today() - 10, 3) $$, 'stale or future dates are rejected', 'out of range');
select tests.throws(format($$ select public.post_progress_profile(tests.today(), 3, null, null, %L) $$,
                    (select jsonb_agg(jsonb_build_object('exercise_id', 'e' || i, 'name', 'E' || i, 'rank', 'E', 'level', 1)) from generate_series(1, 21) i)),
                    'at most 20 mastery entries', 'progress_mastery_shape');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, null, null, '[{"exercise_id":"squat","name":"Squat","rank":"B","level":15,"weight_kg":140}]') $$,
                    'mastery entries reject extra keys such as weight_kg', 'progress_mastery_shape');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, null, null, '[{"exercise_id":"squat","name":"Squat","rank":"Z","level":15}]') $$,
                    'unknown ranks are rejected', 'progress_mastery_shape');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, null, null, null, '[{"id":"<script>","earned_on":"2026-11-01"}]') $$,
                    'achievement ids are plain identifiers', 'progress_achievements_shape');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, null, null, null, '[{"id":"first","earned_on":"2099-01-01"}]') $$,
                    'achievement dates cannot be in the future', 'future');
select tests.throws(format($$ select public.post_progress_profile(tests.today(), 3, null, null, null, %L) $$,
                    (select jsonb_agg(jsonb_build_object('id', 'a' || i, 'earned_on', '2026-01-01')) from generate_series(1, 13) i)),
                    'at most 12 pinned achievements', 'progress_achievements_shape');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, null, null, null, null, '{"v":1,"photoUri":"file:///me.jpg"}') $$,
                    'the avatar figure has no place for a photo', 'progress_figure_shape');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, null, null, null, null, '{"v":1,"hair":"data:image/png;base64,AAAA"}') $$,
                    'figure parts cannot hold a data URI', 'progress_figure_shape');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, null, null, null, null, '{"v":1,"hair":"https://example.com/x.png"}') $$,
                    'figure parts cannot hold a URL', 'progress_figure_shape');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, null, null, null, null, '{"v":1,"height":180}') $$,
                    'the figure height is a 0–1 drawing proportion, not a measurement', 'progress_figure_shape');
select tests.throws($$ select public.post_progress_profile(tests.today(), 3, null, null, null, null, '{"v":2,"hair":"short"}') $$,
                    'unknown figure versions are rejected', 'progress_figure_shape');
select tests.throws(format($$ select public.post_progress_profile(tests.today(), 3, null, null, null, null, %L) $$,
                    jsonb_build_object('v', 1, 'accessories', (select jsonb_agg('cap' || i) from generate_series(1, 13) i))),
                    'at most 12 accessories', 'progress_figure_shape');
update public.social_settings set share_level = false, share_mastery = false, share_achievements = false, share_avatar_figure = false where user_id = auth.uid();
reset role;

-- ── No place for health data ──
select tests.is((select string_agg(c.table_name || '.' || c.column_name, ', ' order by c.table_name, c.column_name)
                 from information_schema.columns c join pg_tables t on t.schemaname = c.table_schema and t.tablename = c.table_name
                 where c.table_schema = 'public' and c.table_name <> 'sync_rows'
                   and c.column_name ~ '(weight|kcal|calor|protein|carb|fat|sleep|heart|hrv|photo|step|body|water|nutri|health|birth|sex|height|measure|waist|bmi|mood|food|meal|cycle|injur)'
                   and c.column_name not in ('pr_weight_kg')),
                null, 'no Friends table has a column for body, nutrition, sleep, photos or health data');
select tests.is((select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema = 'public' and table_name = 'progress_profiles'),
                'achievements,as_of,avatar_figure,consistency_level,endurance_level,level,mastery,mobility_level,recovery_level,streak_weeks,strength_level,updated_at,user_id',
                'progress_profiles holds only levels, streak, ranks, achievements and the avatar figure');
select tests.is((select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema = 'public' and table_name = 'progress_weeks'),
                'improvements,mastery_levels,mastery_ranks,planned_done,planned_target,records,training_days,updated_at,user_id,week_start,workouts',
                'progress_weeks holds only training counts');
select tests.ok((select relrowsecurity from pg_class where oid = 'public.progress_profiles'::regclass) and (select relrowsecurity from pg_class where oid = 'public.progress_weeks'::regclass),
                'row-level security is on for both progress tables');

-- ── Weekly counts: switches, validation, idempotency ──
select tests.login('alice');
update public.social_settings set appear_on_leaderboards = true where user_id = auth.uid();
select tests.is(public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(1), 3, 3, 1, 1, 2, 3, 10, 2), tests.wk(tests.mon(), 2, 2, 2, 0, 2, 3, 13, 2))), 2,
                'alice posts this week and last week');
select tests.is(public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(), 2, 2, 2, 0, 2, 3, 14, 3))), 1, 'posting a week again is accepted');
select tests.is(tests.rows('select * from public.progress_weeks where user_id = auth.uid()'), 2::bigint, '... and replaces it (one row per week)');
select tests.is(public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(1), 3, 3, 1, 1, 2, 3))), 1, 'a re-post without mastery totals is accepted');
select tests.is((select mastery_levels from public.progress_weeks where user_id = auth.uid() and week_start = tests.mon(1)), 10, '... and keeps the mastery total already stored');
select tests.throws($$ select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon() + 2, 1, 1, 0, 0, 0, 3))) $$, 'weeks start on a Monday', 'monday');
select tests.throws($$ select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(-2), 1, 1, 0, 0, 0, 3))) $$, 'future weeks are rejected', 'out of range');
select tests.throws($$ select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(20), 1, 1, 0, 0, 0, 3))) $$, 'weeks older than 13 weeks are rejected', 'out of range');
select tests.throws($$ select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(), 8, 1, 0, 0, 0, 3))) $$, 'a week has at most 7 training days', 'training_days_check');
select tests.throws($$ select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(), 1, 1, 99, 0, 0, 3))) $$, 'record counts are capped', 'records_check');
select tests.throws($$ select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(), 1, 1, 0, 0, 0, 0))) $$, 'the weekly target is at least 1', 'planned_target_check');
select tests.throws($$ select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(), 1, 1, 0, 0, 0, 3) || '{"calories": 2400}')) $$, 'unknown fields such as calories are rejected', 'unknown field');
select tests.throws($$ select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(), 1, 1, 0, 0, 0, 3) || '{"training_days": 2.5}')) $$, 'counts are whole numbers', 'whole number');
select tests.throws(format($$ select public.post_progress_weeks(%L) $$, (select jsonb_agg(tests.wk(tests.mon(i), 1, 1, 0, 0, 0, 3)) from generate_series(0, 4) i)),
                    'at most 4 weeks per call', '1–4 weeks');
reset role;

select tests.login('bob');
update public.social_settings set appear_on_leaderboards = true where user_id = auth.uid();
select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(), 4, 5, 0, 3, 3, 4, 5, 1)));
reset role;
select tests.login('erin');
update public.social_settings set appear_on_leaderboards = true where user_id = auth.uid();
select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(1), 1, 1, 0, 0, 1, 3)));
reset role;
select tests.login('dave');
update public.social_settings set appear_on_leaderboards = true where user_id = auth.uid();
select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(), 6, 6, 5, 5, 6, 6)));
reset role;
select tests.login('carol');
select tests.throws($$ select public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(), 3, 3, 0, 0, 0, 3))) $$, 'carol (not on leaderboards) cannot post weeks', 'appear on leaderboards');
reset role;

-- ── Who can read weekly counts ──
select tests.login('bob');
select tests.is(tests.rows($$ select * from public.progress_weeks where user_id = tests.id('alice') $$), 2::bigint, 'a friend on leaderboards sees alice''s weeks');
reset role;
select tests.login('carol');
select tests.is(tests.rows($$ select * from public.progress_weeks where user_id = tests.id('alice') $$), 0::bigint, 'a friend who isn''t on leaderboards sees none (both must opt in)');
select tests.throws($$ select * from public.progress_leaderboard('consistency', 4, tests.mon()) $$, 'leaderboards are only for people who appear on them', 'appear on leaderboards');
reset role;
select tests.login('dave');
select tests.is(tests.rows($$ select * from public.progress_weeks where user_id <> auth.uid() $$), 0::bigint, 'strangers see nobody''s weeks');
reset role;

-- ── Leaderboards: computed on the server from posted weeks ──
select tests.login('alice');
select tests.is((select string_agg(handle, ',' order by handle) from public.progress_leaderboard('consistency', 2, tests.mon())), 'alice,bob,erin',
                'the board lists you and friends on leaderboards (not carol who opted out, not strangers)');
select tests.is((select score from public.progress_leaderboard('consistency', 2, tests.mon()) where handle = 'alice'), 5::numeric, 'consistency adds up training days');
select tests.is((select handle from public.progress_leaderboard('consistency', 2, tests.mon()) limit 1), 'alice', 'the board is ordered by score');
select tests.is((select score from public.progress_leaderboard('improvement', 2, tests.mon()) where handle = 'alice'), 4::numeric, 'improvement adds records and beat-last-time');
select tests.is((select score from public.progress_leaderboard('plan', 2, tests.mon()) where handle = 'alice'), 67::numeric, 'plan completion is planned sessions done over planned, as a percentage');
select tests.is((select score from public.progress_leaderboard('plan', 1, tests.mon()) where handle = 'bob'), 75::numeric, 'plan completion for one week');
select tests.is((select score from public.progress_leaderboard('workouts', 2, tests.mon()) where handle = 'bob'), 5::numeric, 'completed workouts');
select tests.is((select score from public.progress_leaderboard('mastery', 2, tests.mon()) where handle = 'alice'), 4::numeric, 'mastery counts levels gained inside the period');
select tests.is((select rank_ups from public.progress_leaderboard('mastery', 2, tests.mon()) where handle = 'alice'), 1, 'rank-ups are counted too');
select tests.is((select score from public.progress_leaderboard('mastery', 1, tests.mon()) where handle = 'alice'), 4::numeric, 'gains this week are measured from last week''s total');
select tests.is((select score from public.progress_leaderboard('mastery', 1, tests.mon()) where handle = 'bob'), 0::numeric, 'a first total gains nothing by itself');
select tests.is((select score from public.progress_leaderboard('consistency', 1, tests.mon()) where handle = 'erin'), null::numeric, 'nothing posted in the period shows as nothing, not as zero');
select tests.throws($$ select * from public.progress_leaderboard('bodyweight', 4, tests.mon()) $$, 'unknown leaderboards are rejected', 'unknown leaderboard');
select tests.throws($$ select * from public.progress_leaderboard('consistency', 13, tests.mon()) $$, 'periods are 1–12 weeks', '1–12');
select tests.throws($$ select * from public.progress_leaderboard('consistency', 4, tests.mon() + 1) $$, 'the week must be a Monday', 'out of range');
select tests.throws($$ select * from public.progress_leaderboard('consistency', 4, tests.mon(5)) $$, 'the week must be this week', 'out of range');
reset role;
select tests.login('bob');
select tests.is((select string_agg(handle, ',' order by handle) from public.progress_leaderboard('consistency', 2, tests.mon())), 'alice,bob', 'bob''s board has only his friends');
reset role;

-- ── Progress challenges ──
select tests.login('alice');
select tests.throws($$ select public.create_challenge('Consistency', 'consistency', current_date - extract(isodow from current_date)::int + 3, current_date + 30) $$,
                    'progress challenges run whole weeks', 'challenges_progress_weeks');
select tests.throws($$ select public.create_challenge('Weigh-ins', 'weight_loss', tests.mon(), tests.mon() + 27) $$, 'there is no body-weight challenge', 'challenges_metric_check');
insert into ids select 'consistency', public.create_challenge('December consistency', 'consistency', tests.mon(), tests.mon() + 27);
insert into ids select 'mastery', public.create_challenge('Practice', 'mastery', tests.mon(1), tests.mon() + 6);
reset role;
select tests.login('carol');
select tests.throws($$ select * from public.challenge_progress((select id from ids where name = 'consistency')) $$, 'non-members cannot see a progress board', 'join the challenge');
select public.join_challenge((select id from ids where name = 'consistency'));
select tests.is(public.post_progress_weeks(jsonb_build_array(tests.wk(tests.mon(2), 2, 2, 0, 0, 0, 3), tests.wk(tests.mon(), 3, 3, 1, 0, 1, 3))), 1,
                'joining a progress challenge lets carol post the weeks it covers (and only those)');
select tests.is((select string_agg(handle || '=' || coalesce(score::text, '-'), ',' order by handle) from public.challenge_progress((select id from ids where name = 'consistency'))),
                'alice=2,carol=3', 'the challenge board scores members from their weeks inside its dates');
select tests.throws($$ select * from public.challenge_progress((select id from ids where name = 'workouts')) $$, 'workout challenges keep their own board', 'posted workouts');
reset role;
select tests.login('alice');
select tests.is((select score from public.challenge_progress((select id from ids where name = 'mastery')) where handle = 'alice'), 4::numeric, 'a mastery challenge counts levels gained');
update public.social_settings set appear_in_challenges = false where user_id = auth.uid();
reset role;
select tests.login('carol');
select tests.is((select string_agg(handle, ',') from public.challenge_progress((select id from ids where name = 'consistency'))), 'carol', 'members who turn off "Appear in challenges" leave the board');
delete from public.challenge_members where user_id = auth.uid() and challenge_id = (select id from ids where name = 'consistency');
select tests.is(tests.rows('select * from public.progress_weeks where user_id = auth.uid()'), 0::bigint, 'leaving the challenge deletes the weeks only it needed');
reset role;

-- ── Turning leaderboards off deletes the weeks; blocking hides everything ──
select tests.login('bob');
update public.social_settings set appear_on_leaderboards = false where user_id = auth.uid();
select tests.is(tests.rows('select * from public.progress_weeks where user_id = auth.uid()'), 0::bigint, 'switching leaderboards off deletes bob''s weeks');
reset role;
select tests.login('alice');
select tests.is((select string_agg(handle, ',' order by handle) from public.progress_leaderboard('consistency', 2, tests.mon())), 'alice,erin', 'bob is off alice''s board');
select public.block_user(tests.id('erin'));
select tests.is((select string_agg(handle, ',' order by handle) from public.progress_leaderboard('consistency', 2, tests.mon())), 'alice', 'blocked people are off the board');
reset role;
select tests.login('erin');
select tests.is(tests.rows($$ select * from public.progress_weeks where user_id = tests.id('alice') $$), 0::bigint, 'a blocked person sees none of the blocker''s weeks');
-- Rate limit: at most 200 profile posts a day.
do $$ begin for i in 1..205 loop begin perform public.post_progress_profile(tests.today(), 1); exception when others then null; end; end loop; end $$;
select tests.throws($$ select public.post_progress_profile(tests.today(), 1) $$, 'posting progress is rate limited', 'too many');
reset role;

-- ── Leaving and account deletion remove everything ──
select tests.login('alice');
update public.social_settings set share_level = true where user_id = auth.uid();
select public.post_progress_profile(tests.today(), 12);
reset role;
select tests.login_service();
select public.delete_user_data(tests.id('alice'));
reset role;
select tests.is((select count(*) from public.progress_profiles where user_id = tests.id('alice')) + (select count(*) from public.progress_weeks where user_id = tests.id('alice')),
                0::bigint, 'account deletion removes shared progress and weekly counts');
select tests.login('dave');
select tests.lives($$ delete from public.profiles where id = auth.uid() $$, 'dave leaves Friends');
reset role;
select tests.is((select count(*) from public.progress_weeks where user_id = tests.id('dave')), 0::bigint, 'leaving Friends removes weekly counts');

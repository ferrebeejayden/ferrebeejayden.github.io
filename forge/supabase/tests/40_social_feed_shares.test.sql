-- Activity feed, kudos and shared templates/programs.
select tests.user('alice');
select tests.user('bob');
select tests.user('carol');
insert into public.profiles (id, handle, display_name) values (tests.id('alice'), 'alice', 'Alice'), (tests.id('bob'), 'bob', 'Bob'), (tests.id('carol'), 'carol', 'Carol');
insert into public.friendships (user_a, user_b) values (least(tests.id('alice'), tests.id('bob')), greatest(tests.id('alice'), tests.id('bob')));
-- carol is nobody's friend.

-- ── Posting needs the matching switch ──
select tests.login('alice');
select tests.throws($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises)
                      values (auth.uid(), 'workout', 's1', 'Push', current_date, 3600, 1, 3, 1500, '[{"name":"Bench Press","sets":3,"reps":24}]') $$,
                    'cannot post workouts while "Share workouts" is off', 'row-level security');
update public.social_settings set share_workouts = true where user_id = auth.uid();
select tests.lives($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises)
                      values (auth.uid(), 'workout', 's1', 'Push', current_date, 3600, 1, 3, 1500, '[{"name":"Bench Press","sets":3,"reps":24}]') $$, 'alice posts a workout summary');
select tests.throws($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises)
                      values (auth.uid(), 'workout', 's1', 'Push again', current_date, 3600, 1, 3, 1500, '[]') $$, 'the same workout cannot be posted twice', 'duplicate|unique');
select tests.throws($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, pr_kind, pr_value) values (auth.uid(), 'pr', 'p1', 'Squat', current_date, 'weight', 140) $$,
                    'cannot post PRs while "Share PRs" is off', 'row-level security');
update public.social_settings set share_prs = true where user_id = auth.uid();
select tests.lives($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, pr_kind, pr_value, pr_weight_kg, pr_reps) values (auth.uid(), 'pr', 'p1', 'Squat', current_date, 'weight', 140, 140, 3) $$, 'alice shares a PR');

-- ── Health data is not representable ──
select tests.throws($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises)
                      values (auth.uid(), 'workout', 's2', 'Legs', current_date, 3600, 1, 3, 1500, '[{"name":"Squat","sets":3,"bodyweight_kg":82}]') $$, 'exercise entries reject unknown keys such as bodyweight_kg', 'feed_exercises_shape');
select tests.throws($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises)
                      values (auth.uid(), 'workout', 's2', 'Legs', current_date, 3600, 1, 3, 1500, '{"kcal": 2400}') $$, 'exercises must be an array of summaries', 'feed_exercises_shape');
select tests.throws($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, bodyweight_kg) values (auth.uid(), 'workout', 's2', 'Legs', current_date, 82) $$, 'there is no body-weight column', 'column');
select tests.is((select string_agg(column_name, ',' order by column_name) from information_schema.columns
                 where table_schema = 'public' and table_name in ('feed_posts', 'shared_items', 'profiles', 'challenges')
                   and column_name ~ '(weight|kcal|calor|protein|carb|fat|sleep|heart|hrv|photo|step|body|water|nutri|health|birth|sex|height)' and column_name not in ('pr_weight_kg')),
                null, 'no social table has a column for nutrition, body, photos or health data');
select tests.throws($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises, pr_kind, pr_value)
                      values (auth.uid(), 'workout', 's3', 'Mixed', current_date, 60, 1, 1, 1, '[]', 'weight', 1) $$, 'a workout post cannot carry PR fields', 'feed_workout_shape');
select tests.throws($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises)
                      values (auth.uid(), 'workout', 's4', 'Future', current_date + 30, 60, 1, 1, 1, '[]') $$, 'performed_on cannot be far in the future', 'out of range');
select tests.throws($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises)
                      values (tests.id('bob'), 'workout', 'forged', 'Forged', current_date, 60, 1, 1, 1, '[]') $$, 'cannot post as somebody else', 'row-level security');
select tests.throws($$ update public.feed_posts set title = 'Edited' $$, 'posts are immutable (delete and repost)');
reset role;

-- ── Who sees what ──
select tests.login('bob');
select tests.is(tests.rows('select * from public.feed_posts'), 2::bigint, 'bob (friend) sees alice''s workout and PR');
select tests.throws($$ insert into public.feed_posts (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises)
                      values (tests.id('alice'), 'workout', 'x', 'Fake', current_date, 60, 1, 1, 1, '[]') $$, 'bob cannot post into alice''s feed', 'row-level security');
delete from public.feed_posts where author_id = tests.id('alice');
select tests.lives($$ insert into public.feed_kudos (post_id, user_id) select id, auth.uid() from public.feed_posts where kind = 'workout' $$, 'bob gives kudos');
select tests.throws($$ insert into public.feed_kudos (post_id, user_id) select id, tests.id('carol') from public.feed_posts where kind = 'pr' $$, 'bob cannot give kudos in carol''s name', 'row-level security');
reset role;
select tests.is((select count(*) from public.feed_posts where author_id = tests.id('alice')), 2::bigint, 'bob could not delete alice''s posts');

select tests.login('carol');
select tests.is(tests.rows('select * from public.feed_posts'), 0::bigint, 'carol (not a friend) sees no posts');
select tests.is(tests.rows('select * from public.feed_kudos'), 0::bigint, 'carol sees no kudos');
select tests.throws($$ insert into public.feed_kudos (post_id, user_id) values ((select id from public.feed_posts limit 1), auth.uid()) $$, 'carol cannot react to posts she cannot see');
reset role;
select tests.throws(format($$ select tests.login('carol'); insert into public.feed_kudos (post_id, user_id) values (%L, auth.uid()) $$, (select id from public.feed_posts where kind = 'workout')), 'carol cannot react even with the post id', 'row-level security');
reset role;

select tests.login('alice');
select tests.is(tests.rows('select * from public.feed_kudos'), 1::bigint, 'alice sees bob''s kudos on her post');
select tests.throws($$ insert into public.feed_kudos (post_id, user_id) select id, auth.uid() from public.feed_posts where kind = 'pr' $$, 'no kudos for your own posts', 'row-level security');
-- Turning a switch off hides what was shared.
update public.social_settings set share_workouts = false where user_id = auth.uid();
reset role;
select tests.login('bob');
select tests.is(tests.rows($$ select * from public.feed_posts where kind = 'workout' $$), 0::bigint, 'turning off "Share workouts" hides alice''s workout posts');
select tests.is(tests.rows($$ select * from public.feed_posts where kind = 'pr' $$), 1::bigint, 'PRs follow their own switch');
reset role;
select tests.login('alice');
select tests.is(tests.rows('select * from public.feed_posts'), 2::bigint, 'alice still sees her own posts');
select tests.lives($$ delete from public.feed_posts where kind = 'pr' $$, 'alice deletes a shared item from the feed');
update public.social_settings set share_workouts = true where user_id = auth.uid();
reset role;

-- ── Shared templates / programs ──
select tests.login('alice');
create temp table if not exists ids (name text primary key, id uuid);
grant all on ids to public;
insert into ids select 'tpl', public.share_item('template', 'Upper A', '{"format":"forge-share","version":1,"kind":"template","template":{"name":"Upper A","exercises":[]},"exercises":[]}', array[tests.id('bob')]);
select tests.ok((select id from ids where name = 'tpl') is not null, 'alice shares a template with bob');
select tests.throws($$ select public.share_item('template', 'Upper A', '{"format":"forge-share","version":1,"kind":"template","template":{}}', array[tests.id('carol')]) $$, 'cannot share with a non-friend', 'only share with friends');
select tests.throws($$ select public.share_item('template', 'Bad', '{"format":"forge-share","version":1,"kind":"template","weights":[80,81]}', array[tests.id('bob')]) $$, 'snapshots accept only the app''s keys', 'shared_snapshot_shape');
select tests.throws($$ select public.share_item('program', 'Mismatch', '{"format":"forge-share","version":1,"kind":"template"}', array[tests.id('bob')]) $$, 'snapshot kind must match', 'shared_snapshot_shape');
select tests.throws($$ select public.share_item('template', 'Nobody', '{"format":"forge-share","version":1,"kind":"template"}', array[]::uuid[]) $$, 'needs at least one recipient');
select tests.throws($$ insert into public.shared_items (owner_id, kind, title, snapshot) values (auth.uid(), 'template', 'x', '{"format":"forge-share","version":1,"kind":"template"}') $$, 'shared items are created through share_item only');
reset role;

select tests.login('bob');
select tests.is(tests.rows('select * from public.shared_items'), 1::bigint, 'bob receives the snapshot');
select tests.is((select snapshot -> 'template' ->> 'name' from public.shared_items), 'Upper A', 'bob can read the snapshot to preview and import it');
select tests.throws($$ insert into public.shared_item_recipients (item_id, recipient_id) select id, tests.id('carol') from public.shared_items $$, 'bob cannot forward alice''s share');
delete from public.shared_items;
reset role;
select tests.is((select count(*) from public.shared_items), 1::bigint, 'bob cannot delete alice''s shared item');

select tests.login('carol');
select tests.is(tests.rows('select * from public.shared_items'), 0::bigint, 'carol cannot see items not shared with her');
select tests.is(tests.rows('select * from public.shared_item_recipients'), 0::bigint, 'carol cannot see who received what');
reset role;

-- Bob dismisses it from his inbox; alice still has it.
select tests.login('bob');
delete from public.shared_item_recipients where recipient_id = auth.uid();
select tests.is(tests.rows('select * from public.shared_items'), 0::bigint, 'dismissed share disappears for bob');
reset role;
select tests.login('alice');
select tests.is(tests.rows('select * from public.shared_items'), 1::bigint, 'alice still has her shared item');
insert into ids select 'tpl2', public.share_item('template', 'Lower A', '{"format":"forge-share","version":1,"kind":"template"}', array[tests.id('bob')]);
reset role;

-- Ending the friendship withdraws shares and kudos between the two.
select tests.login('bob');
delete from public.friendships;
select tests.is(tests.rows('select * from public.shared_items'), 0::bigint, 'after unfriending, bob loses alice''s shares');
select tests.is(tests.rows('select * from public.feed_posts'), 0::bigint, 'after unfriending, bob no longer sees alice''s posts');
reset role;
select tests.is((select count(*) from public.feed_kudos), 0::bigint, 'kudos between ex-friends are removed');
select tests.is((select count(*) from public.shared_item_recipients), 0::bigint, 'share recipients between ex-friends are removed');

-- Challenges, blocking, leaving Friends and account deletion.
select tests.user('alice');
select tests.user('bob');
select tests.user('carol');
select tests.user('dave');
insert into public.profiles (id, handle, display_name) values (tests.id('alice'), 'alice', 'Alice'), (tests.id('bob'), 'bob', 'Bob'), (tests.id('carol'), 'carol', 'Carol'), (tests.id('dave'), 'dave', 'Dave');
-- alice–bob, alice–carol friends; bob and carol are not friends; dave is a stranger.
insert into public.friendships (user_a, user_b) values
  (least(tests.id('alice'), tests.id('bob')), greatest(tests.id('alice'), tests.id('bob'))),
  (least(tests.id('alice'), tests.id('carol')), greatest(tests.id('alice'), tests.id('carol')));
update public.social_settings set share_workouts = true;
-- Two workouts for bob in range, one out of range; one for carol.
insert into public.feed_posts (author_id, kind, source_id, title, performed_on, duration_sec, exercise_count, set_count, volume_kg, exercises) values
  (tests.id('bob'), 'workout', 'b1', 'A', current_date, 3600, 2, 10, 4000, '[]'),
  (tests.id('bob'), 'workout', 'b2', 'B', current_date - 1, 3600, 2, 12, 5000, '[]'),
  (tests.id('bob'), 'workout', 'b0', 'Old', current_date - 40, 3600, 2, 99, 9999, '[]'),
  (tests.id('carol'), 'workout', 'c1', 'C', current_date, 1800, 1, 5, 1000, '[]');

create temp table if not exists ids (name text primary key, id uuid);
grant all on ids to public;

-- ── Challenges ──
select tests.login('alice');
select tests.throws($$ select public.create_challenge('November sets', 'sets', current_date - 7, current_date + 7) $$, 'creating a challenge needs "Appear in challenges"', 'appear in challenges');
update public.social_settings set appear_in_challenges = true where user_id = auth.uid();
insert into ids select 'ch', public.create_challenge('November sets', 'sets', current_date - 7, current_date + 7);
select tests.throws($$ select public.create_challenge('Too long', 'sets', current_date, current_date + 200) $$, 'challenges last at most ~3 months');
select tests.throws($$ select public.create_challenge('Bad metric', 'bodyweight', current_date, current_date + 7) $$, 'unknown metrics are rejected');
reset role;

select tests.login('bob');
select tests.is(tests.rows('select * from public.challenges'), 1::bigint, 'a friend of the owner can see the challenge');
select tests.throws($$ select public.join_challenge((select id from ids where name = 'ch')) $$, 'joining needs "Appear in challenges"', 'appear in challenges');
select tests.throws($$ select * from public.challenge_leaderboard((select id from ids where name = 'ch')) $$, 'non-members cannot see the leaderboard', 'join the challenge');
update public.social_settings set appear_in_challenges = true where user_id = auth.uid();
select tests.lives($$ select public.join_challenge((select id from ids where name = 'ch')) $$, 'bob joins');
select tests.throws($$ insert into public.challenge_members (challenge_id, user_id) values ((select id from ids where name = 'ch'), tests.id('dave')) $$, 'cannot add other people to a challenge');
reset role;

select tests.login('carol');
update public.social_settings set appear_in_challenges = true where user_id = auth.uid();
select public.join_challenge((select id from ids where name = 'ch'));
select tests.is(tests.rows($$ select * from public.profiles where handle = 'bob' $$), 1::bigint, 'challenge mates see each other''s public profile');
select tests.is(tests.rows($$ select * from public.feed_posts where author_id = tests.id('bob') $$), 0::bigint, '... but not each other''s posts (only friends see posts)');
select tests.is((select sets from public.challenge_leaderboard((select id from ids where name = 'ch')) where handle = 'bob'), 22, 'leaderboard sums bob''s posted sets inside the date range only');
select tests.is((select workouts from public.challenge_leaderboard((select id from ids where name = 'ch')) where handle = 'bob'), 2, 'leaderboard counts bob''s posted workouts');
select tests.is((select volume_kg from public.challenge_leaderboard((select id from ids where name = 'ch')) where handle = 'carol'), 1000::numeric, 'leaderboard includes carol''s own volume');
select tests.is((select count(*) from public.challenge_leaderboard((select id from ids where name = 'ch')))::int, 3, 'three members on the board');
reset role;

select tests.login('dave');
select tests.is(tests.rows('select * from public.challenges'), 0::bigint, 'strangers cannot see the challenge');
update public.social_settings set appear_in_challenges = true where user_id = auth.uid();
select tests.throws($$ select public.join_challenge((select id from ids where name = 'ch')) $$, 'strangers cannot join', 'not found');
select tests.is(tests.rows('select * from public.challenge_members'), 0::bigint, 'strangers cannot list members');
reset role;

-- Turning off "Appear in challenges" removes you from boards; leaving removes you entirely.
select tests.login('carol');
update public.social_settings set appear_in_challenges = false where user_id = auth.uid();
select tests.is((select count(*) from public.challenge_leaderboard((select id from ids where name = 'ch')) where handle = 'carol')::int, 0, 'opted-out members are hidden from the leaderboard');
reset role;
select tests.login('bob');
select tests.is(tests.rows($$ select * from public.profiles where handle = 'carol' $$), 0::bigint, 'opted-out challenge mates are no longer visible');
select tests.lives($$ delete from public.challenge_members where user_id = auth.uid() $$, 'bob leaves the challenge');
select tests.is(tests.rows('select * from public.challenge_members where user_id = auth.uid()'), 0::bigint, 'bob is no longer a member');
reset role;

-- ── Blocking ──
select tests.login('alice');
create temp table if not exists codes (code text);
grant all on codes to public;
insert into codes select code from public.create_invite(5, 7);
select tests.throws($$ select public.block_user(tests.id('dave')) $$, 'you can only block people you can see', 'unknown user');
select tests.lives($$ select public.block_user(tests.id('bob')) $$, 'alice blocks bob');
select tests.is(tests.rows($$ select * from public.blocks $$), 1::bigint, 'alice sees her block list');
select tests.is(tests.rows($$ select * from public.friendships where tests.id('bob') in (user_a, user_b) $$), 0::bigint, 'blocking ends the friendship');
select tests.is(tests.rows($$ select * from public.profiles where handle = 'bob' $$), 1::bigint, 'alice still sees the name of the person she blocked (to unblock)');
reset role;

select tests.login('bob');
select tests.is(tests.rows('select * from public.blocks'), 0::bigint, 'bob cannot see that he is blocked');
select tests.is(tests.rows($$ select * from public.profiles where handle = 'alice' $$), 0::bigint, 'blocked user cannot see the blocker''s profile');
select tests.is(tests.rows($$ select * from public.feed_posts where author_id = tests.id('alice') $$), 0::bigint, 'blocked user sees none of the blocker''s posts');
select tests.is(tests.rows('select * from public.challenges'), 0::bigint, 'blocked user cannot see the blocker''s challenges');
select tests.is((select public.invite_preview((select code from codes)) ->> 'status'), 'invalid', 'blocked user''s invite lookup reveals nothing');
select tests.is((select public.redeem_invite((select code from codes)) ->> 'status'), 'invalid', 'blocked user cannot re-friend through an invite');
select tests.throws($$ select public.share_item('template', 'x', '{"format":"forge-share","version":1,"kind":"template"}', array[tests.id('alice')]) $$, 'blocked user cannot share with the blocker', 'only share with friends');
select tests.throws($$ insert into public.blocks (blocker_id, blocked_id) values (tests.id('alice'), auth.uid()) $$, 'blocks cannot be written directly');
reset role;

select tests.login('alice');
select tests.lives($$ delete from public.blocks where blocked_id = tests.id('bob') $$, 'alice unblocks bob');
select tests.is(tests.rows($$ select * from public.profiles where handle = 'bob' $$), 0::bigint, 'after unblocking bob is neither friend nor visible');
select tests.is(tests.rows($$ select * from public.friendships where tests.id('bob') in (user_a, user_b) $$), 0::bigint, 'unblocking does not restore the friendship');
reset role;

-- ── Leaving Friends (deleting your social profile) ──
select tests.login('carol');
update public.social_settings set share_prs = true where user_id = auth.uid();
insert into public.feed_posts (author_id, kind, source_id, title, performed_on, pr_kind, pr_value) values (auth.uid(), 'pr', 'cp', 'Deadlift', current_date, 'weight', 180);
select tests.lives($$ delete from public.profiles where id = auth.uid() $$, 'carol leaves Friends');
reset role;
select tests.is((select count(*) from public.feed_posts where author_id = tests.id('carol')), 0::bigint, 'leaving removes all of carol''s posts');
select tests.is((select count(*) from public.friendships where tests.id('carol') in (user_a, user_b)), 0::bigint, 'leaving removes carol''s friendships');
select tests.is((select count(*) from public.challenge_members where user_id = tests.id('carol')), 0::bigint, 'leaving removes carol from challenges');
select tests.is((select count(*) from public.social_settings where user_id = tests.id('carol')), 0::bigint, 'leaving removes carol''s settings');

-- ── Account deletion ──
-- alice has sync rows, usage, invites, a challenge and posts.
select tests.login('alice');
select public.sync_push('[{"tbl":"sets","row_id":"x","data":{"id":"x"},"updated_at":1}]');
reset role;
select public.ai_usage_hit(tests.id('alice'), 10);
select tests.login('bob');
select tests.throws($$ select public.delete_user_data(tests.id('alice')) $$, 'users cannot delete someone else''s data');
reset role;
select tests.login_service();
select tests.is((public.delete_user_data(tests.id('alice')) ->> 'sync_rows')::int, 1, 'delete_user_data removes sync rows');
reset role;
select tests.is((select count(*) from public.sync_rows where user_id = tests.id('alice')) + (select count(*) from public.ai_usage where user_id = tests.id('alice'))
                + (select count(*) from public.profiles where id = tests.id('alice')) + (select count(*) from public.friend_invites where owner_id = tests.id('alice'))
                + (select count(*) from public.challenges where owner_id = tests.id('alice')) + (select count(*) from public.feed_posts where author_id = tests.id('alice'))
                + (select count(*) from private.rate_limits where user_id = tests.id('alice')), 0::bigint, 'no server row of alice''s remains');
-- Deleting the auth user (what the edge function does next) cascades everything for dave too.
select tests.login('dave');
select public.sync_push('[{"tbl":"sets","row_id":"y","data":{"id":"y"},"updated_at":1}]');
reset role;
delete from auth.users where id = tests.id('dave');
select tests.is((select count(*) from public.sync_rows where user_id = tests.id('dave')) + (select count(*) from public.profiles where id = tests.id('dave'))
                + (select count(*) from public.social_settings where user_id = tests.id('dave')), 0::bigint, 'deleting the auth user cascades to all of dave''s rows');

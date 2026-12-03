-- Profiles, privacy settings, invites and friendships.
select tests.user('alice');
select tests.user('bob');
select tests.user('carol');
select tests.user('dave');
select tests.user('ghost', true);

-- ── Profiles ──
select tests.login('alice');
select tests.throws($$ select public.create_invite() $$, 'no invites before a profile exists', 'profile first');
select tests.lives($$ insert into public.profiles (id, handle, display_name, avatar_color) values (auth.uid(), 'alice', 'Alice A', 'blue') $$, 'alice creates her profile');
select tests.throws($$ insert into public.profiles (id, handle, display_name) values (tests.id('dave'), 'fake_dave', 'Dave?') $$, 'cannot create a profile for someone else');
select tests.is((select share_workouts or share_prs or auto_post_workouts or auto_share_prs or appear_in_challenges from public.social_settings), false, 'every sharing switch defaults to off');
select tests.throws($$ update public.profiles set id = tests.id('dave') where id = auth.uid() $$, 'cannot change the profile id');
select tests.throws($$ insert into public.social_settings (user_id) values (auth.uid()) $$, 'settings rows are created by the server only');
reset role;

select tests.login('bob');
select tests.throws($$ insert into public.profiles (id, handle, display_name) values (auth.uid(), 'alice', 'Not Alice') $$, 'handles are unique', 'unique|duplicate');
select tests.throws($$ insert into public.profiles (id, handle, display_name) values (auth.uid(), 'Bob!', 'Bob') $$, 'handles are lowercase letters, digits, underscore');
select tests.throws($$ insert into public.profiles (id, handle, display_name) values (auth.uid(), 'bob', repeat('b', 41)) $$, 'display name at most 40 characters');
select tests.throws($$ insert into public.profiles (id, handle, display_name, avatar_color) values (auth.uid(), 'bob', 'Bob', 'url(javascript:x)') $$, 'avatar colour must be from the palette');
select tests.lives($$ insert into public.profiles (id, handle, display_name) values (auth.uid(), 'bob', 'Bob B') $$, 'bob creates his profile');
select tests.is(tests.rows($$ select * from public.profiles where handle = 'alice' $$), 0::bigint, 'strangers cannot look each other up');
select tests.is(tests.rows($$ select * from public.social_settings where user_id = tests.id('alice') $$), 0::bigint, 'bob cannot read alice''s privacy settings');
update public.profiles set display_name = 'Hacked' where id = tests.id('alice');
update public.social_settings set share_workouts = true where user_id = tests.id('alice');
reset role;
select tests.is((select display_name from public.profiles where handle = 'alice'), 'Alice A', 'bob cannot edit alice''s profile');
select tests.is((select share_workouts from public.social_settings where user_id = tests.id('alice')), false, 'bob cannot change alice''s settings');

select tests.login('carol');
insert into public.profiles (id, handle, display_name) values (auth.uid(), 'carol', 'Carol C');
reset role;
select tests.login('dave');
insert into public.profiles (id, handle, display_name) values (auth.uid(), 'dave', 'Dave D');
reset role;

-- Anonymous (assistant-only) accounts and signed-out visitors get nothing.
select tests.login('ghost');
select tests.throws($$ insert into public.profiles (id, handle, display_name) values (auth.uid(), 'ghost', 'Ghost') $$, 'anonymous accounts cannot create a profile');
select tests.is(tests.rows('select * from public.profiles'), 0::bigint, 'anonymous accounts see no profiles');
select tests.throws($$ select public.invite_preview('AAAAAAAAAAAA') $$, 'anonymous accounts cannot look up invites', 'sign in');
reset role;
select tests.login_anon();
select tests.throws($$ select * from public.profiles $$, 'signed-out visitors cannot read profiles');
select tests.throws($$ select public.redeem_invite('AAAAAAAAAAAA') $$, 'signed-out visitors cannot redeem invites');
select tests.throws($$ select public.create_invite() $$, 'signed-out visitors cannot create invites');
reset role;

-- ── Invites ──
select tests.login('alice');
create temp table if not exists codes (name text primary key, code text);
grant all on codes to public;
insert into codes select 'single', code from public.create_invite(1, 7);
insert into codes select 'double', code from public.create_invite(2, 7);
insert into codes select 'old', code from public.create_invite(1, 1);
select tests.ok((select bool_and(code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{12}$') from codes), 'codes are 12 unambiguous characters');
select tests.is(tests.rows('select * from public.friend_invites'), 3::bigint, 'alice sees her invites');
select tests.throws($$ select public.create_invite(11, 7) $$, 'at most 10 uses per invite');
select tests.throws($$ select public.create_invite(1, 31) $$, 'at most 30 days validity');
select tests.is((select public.invite_preview((select code from codes where name = 'single')) ->> 'status'), 'own', 'previewing your own invite says so');
select tests.is((select public.redeem_invite((select code from codes where name = 'single')) ->> 'status'), 'own', 'you cannot befriend yourself');
reset role;

select tests.login('bob');
select tests.is(tests.rows('select * from public.friend_invites'), 0::bigint, 'bob cannot see alice''s invites');
delete from public.friend_invites;
select tests.is((select public.invite_preview('not-a-code') ->> 'status'), 'invalid', 'unknown code is invalid');
select tests.is((select public.invite_preview(lower((select code from codes where name = 'single'))) -> 'inviter' ->> 'handle'), 'alice', 'preview shows who invited you (codes are case-insensitive)');
select tests.is((select public.invite_preview((select code from codes where name = 'single')) -> 'inviter' ->> 'id') is not null, true, 'preview includes the inviter id');
select tests.is(tests.rows($$ select * from public.friendships $$), 0::bigint, 'preview alone does not create a friendship');
select tests.throws($$ insert into public.friendships (user_a, user_b) values (least(auth.uid(), tests.id('carol')), greatest(auth.uid(), tests.id('carol'))) $$, 'friendships cannot be inserted directly');
select tests.is((select public.redeem_invite((select regexp_replace(code, '(....)(....)(....)', '\1-\2-\3') from codes where name = 'single')) ->> 'status'), 'ok', 'bob accepts alice''s invite (dashes allowed)');
select tests.is(tests.rows('select * from public.friendships'), 1::bigint, 'bob sees the friendship');
select tests.is(tests.rows($$ select * from public.profiles where handle = 'alice' $$), 1::bigint, 'friends can see each other''s profile');
select tests.is(tests.rows($$ select * from public.social_settings where user_id = tests.id('alice') $$), 0::bigint, 'friends still cannot read each other''s privacy settings');
select tests.is((select public.redeem_invite((select code from codes where name = 'double')) ->> 'status'), 'already_friends', 'redeeming again does not consume a use');
reset role;
select tests.is((select uses from public.friend_invites where code = (select code from codes where name = 'double')), 0, 'already-friends redemption left the invite unused');

select tests.login('carol');
select tests.is((select public.redeem_invite((select code from codes where name = 'single')) ->> 'status'), 'expired', 'single-use invite cannot be used twice');
select tests.is((select public.redeem_invite((select code from codes where name = 'double')) ->> 'status'), 'ok', 'carol uses the two-use invite');
select tests.is(tests.rows($$ select * from public.profiles where handle = 'bob' $$), 0::bigint, 'carol cannot see bob (friend of a friend is not a friend)');
reset role;

select tests.login('dave');
select tests.is((select public.redeem_invite((select code from codes where name = 'double')) ->> 'status'), 'ok', 'dave uses the second use of the two-use invite');
reset role;
select tests.user('erin');
select tests.login('erin');
insert into public.profiles (id, handle, display_name) values (auth.uid(), 'erin', 'Erin E');
select tests.is((select public.redeem_invite((select code from codes where name = 'double')) ->> 'status'), 'expired', 'limited-use invite stops after its uses');
reset role;
-- Make the one-day invite expire.
update public.friend_invites set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where code = (select code from codes where name = 'old');
select tests.login('erin');
select tests.is((select public.invite_preview((select code from codes where name = 'old')) ->> 'status'), 'expired', 'expired invite previews as expired');
select tests.is((select public.redeem_invite((select code from codes where name = 'old')) ->> 'status'), 'expired', 'expired invite cannot be redeemed');
select tests.is(tests.rows($$ select * from public.profiles where handle = 'alice' $$), 0::bigint, 'erin is still not alice''s friend');
-- Guessing codes is rate limited (30 lookups per hour).
do $$ begin for i in 1..35 loop begin perform public.invite_preview('ZZZZZZZZZZZZ'); exception when others then null; end; end loop; end $$;
select tests.throws($$ select public.invite_preview('ZZZZZZZZZZZZ') $$, 'code guessing is rate limited', 'too many');
select tests.throws($$ select public.redeem_invite((select code from codes where name = 'double')) $$, 'redeeming shares the lookup rate limit', 'too many');
reset role;

-- Revoking: owner deletes an invite; nobody else can.
select tests.login('alice');
select tests.lives($$ delete from public.friend_invites where code = (select code from codes where name = 'old') $$, 'alice revokes an invite');
select tests.is(tests.rows('select * from public.friend_invites'), 2::bigint, 'revoked invite is gone');
reset role;

-- Removing a friend: either side can, and visibility ends.
select tests.login('carol');
select tests.lives($$ delete from public.friendships where tests.id('alice') in (user_a, user_b) $$, 'carol removes alice');
select tests.is(tests.rows($$ select * from public.profiles where handle = 'alice' $$), 0::bigint, 'after removal carol cannot see alice');
reset role;
select tests.login('bob');
delete from public.friendships where tests.id('dave') in (user_a, user_b);
reset role;
select tests.is((select count(*) from public.friendships where user_a = tests.id('alice') or user_b = tests.id('alice')), 2::bigint, 'bob cannot delete other people''s friendships');

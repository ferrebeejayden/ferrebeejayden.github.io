-- Account deletion support for the `delete-account` edge function (service role only).
-- Deletes every server row that belongs to the user. Deleting the auth user afterwards cascades
-- too (all user columns reference auth.users or profiles with ON DELETE CASCADE); this function
-- makes the data removal explicit and lets the function report what was removed.

create or replace function public.delete_user_data(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n_sync bigint;
  n_ai bigint;
  n_social bigint;
begin
  if p_user is null then
    raise exception 'user id required' using errcode = '22023';
  end if;
  delete from public.sync_rows where user_id = p_user;
  get diagnostics n_sync = row_count;
  delete from public.ai_usage where user_id = p_user;
  get diagnostics n_ai = row_count;
  -- profiles cascade to settings, invites, friendships, blocks, posts, kudos, shares, challenges.
  delete from public.profiles where id = p_user;
  get diagnostics n_social = row_count;
  delete from private.rate_limits where user_id = p_user;
  return jsonb_build_object('sync_rows', n_sync, 'ai_usage', n_ai, 'profile', n_social);
end;
$$;

revoke all on function public.delete_user_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_user_data(uuid) to service_role;

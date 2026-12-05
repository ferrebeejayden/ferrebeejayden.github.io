-- Cloud sync reads and deletes its own rows in public.sync_rows directly (row-level security
-- limits both to the signed-in user); writes go through public.sync_push(). Until now these two
-- privileges came from Supabase's default grants for new tables, which a project created with
-- "Automatically expose new tables" turned off doesn't have. State them explicitly.
grant select, delete on public.sync_rows to authenticated;

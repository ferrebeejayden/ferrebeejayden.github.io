-- Local test stack only (supabase/local/stack.mjs): the roles and schemas a hosted Supabase
-- project has before Supabase Auth and our migrations run. Never applied to a real project.
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password 'local-authenticator';
grant anon, authenticated, service_role to authenticator;
create role supabase_auth_admin login createrole noinherit password 'local-auth-admin';
create role dashboard_user nologin;
create role supabase_admin nologin;

create schema auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema extensions to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;

-- Supabase's default privileges: objects created in public are granted to the API roles, so
-- row-level security and explicit REVOKEs are the only gate (as on a hosted project).
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

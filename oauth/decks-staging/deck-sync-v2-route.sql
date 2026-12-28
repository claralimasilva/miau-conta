-- Candidate for the existing Conta Miau gateway, OFF. NOT a hosted apply.
-- Exact deployed metadata fingerprints were read for this proposal. Any drift
-- (including a concurrent Miau Apps route change) aborts the transaction.
begin;
do $guard$
declare
  body text := pg_get_functiondef('miau_oauth_private.pre_request()'::regprocedure);
  allowed text := pg_get_functiondef('miau_oauth_private.app_allowed(text)'::regprocedure);
  registry_check text;
begin
  select pg_get_constraintdef(oid) into registry_check
  from pg_constraint
  where conrelid = 'miau_oauth_private.clients'::regclass
    and conname = 'clients_app_id_check';
  if md5(body) is distinct from '6a476dc2dfd422bf9bfc2261c8752fc2'
     or md5(allowed) is distinct from 'bda88cbf97947e5acf1482a01fc826f2'
     or md5(registry_check) is distinct from '6ee4dd6fffbe33dc74aaf55ea30b7ad8' then
    raise exception 'OAuth route guard changed; require fresh scoped review';
  end if;
end
$guard$;

-- No data-plane or user data yet. Private schema reused by the future RPCs.
-- No registry rows, new client IDs, or changes to the existing app_id CHECK.
create schema miau_deck_sync_private;
revoke all on schema miau_deck_sync_private from public, anon, authenticated, service_role;
create table miau_deck_sync_private.route_gate (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false
);
insert into miau_deck_sync_private.route_gate(singleton,enabled) values(true,false);
create table miau_deck_sync_private.route_clients (
  client_id uuid primary key,
  platform text not null unique check(platform in ('miaugic','chromium','obsidian')),
  registry_app_id text not null,
  enabled boolean not null default false,
  check (
    (platform = 'miaugic' and registry_app_id = 'miaugic')
    or (platform = 'chromium' and registry_app_id = 'miau-decks-chromium')
    or (platform = 'obsidian' and registry_app_id = 'miau-decks-obsidian')
  )
);
alter table miau_deck_sync_private.route_gate enable row level security;
alter table miau_deck_sync_private.route_clients enable row level security;
revoke all on all tables in schema miau_deck_sync_private from public, anon, authenticated, service_role;

-- Dedicated role has only a boolean policy lookup and pre-existing app guard.
-- Never grant membership to authenticator, application roles or runtime.
create role miau_deck_sync_route_reader nologin noinherit;
grant usage on schema auth,miau_oauth_private,miau_deck_sync_private to miau_deck_sync_route_reader;
grant execute on function auth.jwt() to miau_deck_sync_route_reader;
grant execute on function miau_oauth_private.app_allowed(text) to miau_deck_sync_route_reader;
grant select on miau_deck_sync_private.route_gate,miau_deck_sync_private.route_clients
  to miau_deck_sync_route_reader;
create policy deck_route_gate_read on miau_deck_sync_private.route_gate
  for select to miau_deck_sync_route_reader using (true);
create policy deck_route_clients_read on miau_deck_sync_private.route_clients
  for select to miau_deck_sync_route_reader using (true);

create function miau_oauth_private.deck_sync_route_allowed()
returns boolean
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $allowed$
  select coalesce(
    (select auth.jwt()->>'role') = 'authenticated'
    and coalesce((select auth.jwt()->>'is_anonymous'),'false') = 'false'
    and exists (
      select 1
      from miau_deck_sync_private.route_gate g
      cross join miau_deck_sync_private.route_clients c
      where g.singleton and g.enabled and c.enabled
        and c.client_id::text = (select auth.jwt()->>'client_id')
        and (select auth.jwt()->>'session_id') is not null
        and miau_oauth_private.app_allowed(c.registry_app_id)
    ),false)
$allowed$;
grant create on schema miau_oauth_private to miau_deck_sync_route_reader;
alter function miau_oauth_private.deck_sync_route_allowed()
  owner to miau_deck_sync_route_reader;
revoke create on schema miau_oauth_private from miau_deck_sync_route_reader;
revoke all on function miau_oauth_private.deck_sync_route_allowed()
  from public, anon, authenticated, service_role;
grant execute on function miau_oauth_private.deck_sync_route_allowed() to authenticated;

do $migration$
declare
  body text := pg_get_functiondef('miau_oauth_private.pre_request()'::regprocedure);
  anchor constant text := '  if auth.jwt()->>''client_id'' is null then return; end if;';
  block constant text := $routes$
  -- MIAU_DECK_SYNC_V2_OAUTH_SCOPE_V1
  if route in (
    '/rpc/deck_sync_bootstrap',
    '/rpc/deck_sync_consent',
    '/rpc/deck_sync_v2_commit',
    '/rpc/deck_sync_v2_pull'
  ) then
    if pg_catalog.current_setting('request.method',true) = 'POST'
       and miau_oauth_private.deck_sync_route_allowed() then
      return;
    end if;
    raise insufficient_privilege using message = 'OAuth deck access not allowed';
  end if;
$routes$;
  p oid := 'miau_oauth_private.pre_request()'::regprocedure;
  old_owner oid;
  old_acl aclitem[];
  old_config text[];
  old_definer boolean;
begin
  if md5(body) is distinct from '6a476dc2dfd422bf9bfc2261c8752fc2'
     or length(body)-length(replace(body,anchor,'')) <> length(anchor)
     or position('MIAU_DECK_SYNC_V2_OAUTH_SCOPE_V1' in body)>0
     or position('/rpc/deck_sync_' in body)>0 then
    raise exception 'Unexpected OAuth pre-request hook; abort';
  end if;
  select proowner,proacl,proconfig,prosecdef
    into old_owner,old_acl,old_config,old_definer from pg_proc where oid=p;
  -- CREATE OR REPLACE retains original function ownership/ACL; assert this.
  -- The new route block precedes the legacy-token bypass. No other route changes.
  execute replace(body,anchor,block||anchor);
  if exists(select 1 from pg_proc where oid=p and
    (proowner is distinct from old_owner or proacl is distinct from old_acl
      or proconfig is distinct from old_config or prosecdef is distinct from old_definer))
  then raise exception 'Unexpected global hook privilege/config change'; end if;
  if replace(pg_get_functiondef('miau_oauth_private.pre_request()'::regprocedure),block,'') is distinct from body then
    raise exception 'Global OAuth hook changed outside the additive route block';
  end if;
end
$migration$;
-- Deliberately no client registration, CHECK relaxation, gate enable,
-- PostgREST reload, or CRUD grant. A separate reviewed deployment must
-- install and validate the actual RPCs and their independent locked guards.
commit;

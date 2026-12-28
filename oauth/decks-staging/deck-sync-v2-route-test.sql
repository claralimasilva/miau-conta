-- Execute ONLY inside a disposable database restored with the exact reviewed
-- account Auth/route metadata baseline; never point psql at a hosted DSN.
\set ON_ERROR_STOP on
create temporary table before_routes as
select pg_get_functiondef('miau_oauth_private.pre_request()'::regprocedure) body,
       pg_get_functiondef('miau_oauth_private.app_allowed(text)'::regprocedure) allowed,
       (select pg_get_constraintdef(oid) from pg_constraint
         where conrelid='miau_oauth_private.clients'::regclass
           and conname='clients_app_id_check') registry_check;
\ir deck-sync-v2-route.sql
do $test$
declare
  new_body text := pg_get_functiondef('miau_oauth_private.pre_request()'::regprocedure);
  r text; m text;
begin
  if (select allowed from before_routes) is distinct from pg_get_functiondef('miau_oauth_private.app_allowed(text)'::regprocedure)
     or (select registry_check from before_routes) is distinct from
      (select pg_get_constraintdef(oid) from pg_constraint where conrelid='miau_oauth_private.clients'::regclass and conname='clients_app_id_check')
     or position('-- MIAU_DECK_SYNC_V2_OAUTH_SCOPE_V1' in new_body)=0
     or exists(select 1 from miau_deck_sync_private.route_gate where enabled)
     or exists(select 1 from miau_deck_sync_private.route_clients)
     or has_table_privilege('authenticated','miau_deck_sync_private.route_gate','SELECT')
     or has_table_privilege('authenticated','miau_deck_sync_private.route_clients','INSERT')
  then raise exception 'Unexpected OAuth route or ACL change'; end if;
  -- Even legacy/no-client JWTs must not get the new routes while OFF.
  perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
  foreach r in array array['/rpc/deck_sync_bootstrap','/rpc/deck_sync_consent',
                           '/rpc/deck_sync_v2_commit','/rpc/deck_sync_v2_pull'] loop
    foreach m in array array['GET','POST','DELETE'] loop
      perform set_config('request.path',r,true);
      perform set_config('request.method',m,true);
      begin
        perform miau_oauth_private.pre_request();
        raise exception 'OFF deck route unexpectedly accepted';
      exception when insufficient_privilege then null;
      end;
    end loop;
  end loop;
  -- Legacy behavior on old paths remains unchanged.
  perform set_config('request.path','/miaugic_victory_backups',true);
  perform set_config('request.method','GET',true);
  perform miau_oauth_private.pre_request();
end
$test$;

-- ONLY EMPTY disposable DB named miau_decks_v2_fixture; no hosted DSN.
-- Tests exercise the actual RPC migration, with synthetic Auth/catalog rows
-- matching the verified table columns. Not proof of managed OAuth or HTTP.
\set ON_ERROR_STOP on
do $$begin
 if current_database()<>'miau_decks_v2_fixture' or to_regnamespace('auth') is not null then
   raise exception 'Use a new disposable miau_decks_v2_fixture database';
 end if;
end$$;
do $$declare r text;begin
 foreach r in array array['anon','authenticated','service_role'] loop
  if not exists(select 1 from pg_roles where rolname=r) then execute format('create role %I nologin',r); end if;
 end loop;
end$$;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
grant usage on schema auth to authenticated;
create table auth.oauth_clients(id uuid primary key,client_type text,deleted_at timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid,oauth_client_id uuid,not_after timestamptz);
alter table auth.sessions enable row level security;
create table auth.oauth_consents(id uuid primary key,user_id uuid,client_id uuid,revoked_at timestamptz);
create schema miau_oauth_private;
create table miau_oauth_private.clients(client_id uuid primary key,app_id text,enabled boolean);
alter table miau_oauth_private.clients enable row level security;
create schema miau_deck_sync_private;
create table miau_deck_sync_private.route_gate(singleton boolean primary key check(singleton),enabled bool not null default false);
insert into miau_deck_sync_private.route_gate values(true,false);
create table miau_deck_sync_private.route_clients(client_id uuid primary key,platform text,registry_app_id text,enabled boolean);
alter table miau_deck_sync_private.route_gate enable row level security;
alter table miau_deck_sync_private.route_clients enable row level security;
\ir deck-sync-v2-rpc.sql

begin;
insert into auth.oauth_clients values
 ('00000000-0000-4000-8000-000000000010','public',null),
 ('00000000-0000-4000-8000-000000000020','public',null);
insert into miau_oauth_private.clients values
 ('00000000-0000-4000-8000-000000000010','miaugic',true),
 ('00000000-0000-4000-8000-000000000020','miauboxd',true);
insert into auth.sessions values
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010',clock_timestamp()+interval '1 hour'),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000010',clock_timestamp()+interval '1 hour'),
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000020',clock_timestamp()+interval '1 hour');
insert into auth.oauth_consents values
 ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010',null),
 ('00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000010',null),
 ('00000000-0000-4000-8000-000000000033','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000020',null);
insert into miau_deck_sync_private.route_clients values
 ('00000000-0000-4000-8000-000000000010','miaugic','miaugic',true);
set local role authenticated;
select set_config('request.method','POST',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001","client_id":"00000000-0000-4000-8000-000000000010","session_id":"00000000-0000-4000-8000-000000000011","exp":4102444800}',true);
do $$begin
 if public.deck_sync_bootstrap('{"supportedSchemas":[2]}') is distinct from '{"error":"denied"}'::jsonb
    or current_setting('response.status',true)<>'403' then raise exception 'OFF not denied'; end if;
 if has_schema_privilege(current_user,'miau_deck_sync_private','USAGE') then raise exception 'private schema exposed'; end if;
end$$;
reset role;
update miau_deck_sync_private.route_gate set enabled=true;
set local role authenticated;
do $fixture$
declare
  a_claims constant text:='{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001","client_id":"00000000-0000-4000-8000-000000000010","session_id":"00000000-0000-4000-8000-000000000011","exp":4102444800}';
  b_claims constant text:='{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000002","client_id":"00000000-0000-4000-8000-000000000010","session_id":"00000000-0000-4000-8000-000000000012","exp":4102444800}';
  other_claims constant text:='{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001","client_id":"00000000-0000-4000-8000-000000000020","session_id":"00000000-0000-4000-8000-000000000021","exp":4102444800}';
  deck constant text:='00000000-0000-4000-8000-000000000100';
  first_row jsonb:='{"id":"00000000-0000-4000-8000-000000000101","name":"Commander A","board":"Commander","count":1,"owned":1,"note":"anotação","functions":["draw"],"oracleId":null,"printingId":"00000000-0000-4000-8000-000000000115","printingRef":{"set":"abc","number":"1","lang":"en"},"artPrintingId":null}';
  second_row jsonb:='{"id":"00000000-0000-4000-8000-000000000102","name":"Commander B","board":"Commander","count":1,"owned":0,"note":"","functions":[],"oracleId":null,"printingId":null,"printingRef":null,"artPrintingId":null}';
  considered jsonb:='{"id":"00000000-0000-4000-8000-000000000103","name":"Carta","board":"Considering","count":1,"owned":1,"note":"🐈\nfixture","functions":null,"oracleId":"00000000-0000-4000-8000-000000000111","printingId":null,"printingRef":null,"artPrintingId":"00000000-0000-4000-8000-000000000112"}';
  generation text; b_generation text; context jsonb; req jsonb; reply jsonb; created jsonb; promoted jsonb; removed jsonb;
begin
  if public.deck_sync_bootstrap('{"supportedSchemas":[1]}')->>'error' is distinct from 'schema_upgrade_required' then raise exception 'V1 downgrade'; end if;
  reply:=public.deck_sync_consent('{"schema":2,"enabled":false,"expectedGeneration":null,"expectedConsentEpoch":null}');
  if reply->'generation' is distinct from 'null'::jsonb then raise exception 'disabled created scope'; end if;
  reply:=public.deck_sync_consent('{"schema":2,"enabled":true,"expectedGeneration":null,"expectedConsentEpoch":null}');
  generation:=reply->>'generation';
  if generation is null or reply->>'consentEpoch' is distinct from '1' then raise exception 'consent failed: %',reply; end if;
  context:=jsonb_build_object('schema',2,'generation',generation,'consentEpoch','1');
  req:=context||jsonb_build_object('opId','00000000-0000-4000-8000-000000000201','deckId',deck,'expectedRevision','0',
        'changes',jsonb_build_array(jsonb_build_object('type','create','name','Deck teste','rows',jsonb_build_array(first_row,second_row,considered))));
  created:=public.deck_sync_v2_commit(req::json);
  if created->>'revision' is distinct from '1' or created->>'cursor' is distinct from '1' then raise exception 'create failed %',created; end if;
  if public.deck_sync_v2_commit(req::json) is distinct from created then raise exception 'receipt replay mismatch'; end if;
  if public.deck_sync_v2_commit((req||'{"expectedRevision":"1"}')::json)->>'error' is distinct from 'operation_conflict' then raise exception 'opId reuse'; end if;
  if public.deck_sync_v2_commit('{"schema":2,"schema":2}')->>'error' is distinct from 'invalid' then raise exception 'duplicate JSON keys accepted'; end if;
  reply:=public.deck_sync_v2_pull((context||'{"cursor":"0","limit":50}')::json);
  if reply->'changes'->0->'deck'->'rows' is distinct from jsonb_build_array(first_row,second_row,considered) then raise exception 'lossy roundtrip %',reply; end if;
  if reply->>'nextCursor' is distinct from '1' then raise exception 'replay advanced cursor'; end if;
  -- Reject both a direct replacement and clearing identity as a bridge.
  req:=context||jsonb_build_object('opId','00000000-0000-4000-8000-000000000211','deckId',deck,'expectedRevision','1',
    'changes',jsonb_build_array(jsonb_build_object('type','putRow','row',considered||'{"oracleId":null}')));
  if public.deck_sync_v2_commit(req::json)->>'error' is distinct from 'identity_conflict' then raise exception 'confirmed Oracle cleared'; end if;
  req:=jsonb_set(req,'{changes,0,row,oracleId}','"00000000-0000-4000-8000-000000000113"'::jsonb);
  if public.deck_sync_v2_commit(req::json)->>'error' is distinct from 'identity_conflict' then raise exception 'same-name Oracle replaced'; end if;
  -- Reject decimal and exponent spellings even when numerically integral.
  req:=jsonb_set(req,'{changes,0,row}',considered);
  if public.deck_sync_v2_commit(replace(req::text,'"count": 1','"count": 1.0')::json)->>'error' is distinct from 'invalid'
     or public.deck_sync_v2_commit(replace(req::text,'"owned": 1','"owned": 1.0')::json)->>'error' is distinct from 'invalid'
     or public.deck_sync_v2_commit(replace(req::text,'"count": 1','"count": 1e0')::json)->>'error' is distinct from 'invalid'
  then raise exception 'noncanonical integer accepted'; end if;
  -- Without prior printing evidence, a name alone cannot prove identity.
  req:=jsonb_set(req,'{changes,0,row}',second_row||'{"oracleId":"00000000-0000-4000-8000-000000000114"}');
  if public.deck_sync_v2_commit(req::json)->>'error' is distinct from 'identity_conflict' then raise exception 'unproven Oracle adopted'; end if;
  req:=jsonb_set(req,'{changes,0,row}',first_row||'{"printingId":"00000000-0000-4000-8000-000000000116"}');
  if public.deck_sync_v2_commit(req::json)->>'error' is distinct from 'identity_conflict' then raise exception 'unconfirmed printing replaced'; end if;
  req:=jsonb_set(req,'{changes,0,row}',first_row||'{"printingId":null,"printingRef":null}');
  if public.deck_sync_v2_commit(req::json)->>'error' is distinct from 'identity_conflict' then raise exception 'printing evidence cleared'; end if;
  promoted:=considered||'{"board":"Main"}';
  req:=context||jsonb_build_object('opId','00000000-0000-4000-8000-000000000202','deckId',deck,'expectedRevision','1',
     'changes',jsonb_build_array(jsonb_build_object('type','putRow','row',promoted),
       jsonb_build_object('type','putRow','row',first_row||'{"oracleId":"00000000-0000-4000-8000-000000000114"}')));
  if public.deck_sync_v2_commit(req::json)->>'revision' is distinct from '2' then raise exception 'promotion failed'; end if;
  reply:=public.deck_sync_v2_pull((context||'{"cursor":"1","limit":1}')::json);
  if reply->'changes'->0->'deck'->'rows'->2 is distinct from promoted or reply->'changes'->0->'rowTombstones' is distinct from '[]'::jsonb
     or reply->'changes'->0->'deck'->'rows'->0 is distinct from (first_row||'{"oracleId":"00000000-0000-4000-8000-000000000114"}'::jsonb)
  then raise exception 'promotion rewrote row identity'; end if;
  if public.deck_sync_v2_commit((req||'{"opId":"00000000-0000-4000-8000-000000000209"}')::json)->>'error' is distinct from 'revision_conflict'
  then raise exception 'stale CAS accepted'; end if;
  req:=context||jsonb_build_object('opId','00000000-0000-4000-8000-000000000203','deckId',deck,'expectedRevision','2',
    'changes',jsonb_build_array(jsonb_build_object('type','removeRow','rowId',considered->>'id')));
  removed:=public.deck_sync_v2_commit(req::json);
  if removed->>'revision' is distinct from '3' then raise exception 'remove failed'; end if;
  req:=context||jsonb_build_object('opId','00000000-0000-4000-8000-000000000204','deckId',deck,'expectedRevision','3',
    'changes',jsonb_build_array(jsonb_build_object('type','putRow','row',considered)));
  if public.deck_sync_v2_commit(req::json)->>'error' is distinct from 'identity_conflict' then raise exception 'tombstone reused'; end if;
  reply:=public.deck_sync_v2_pull((context||'{"cursor":"2","limit":50}')::json);
  if reply->'changes'->0->'rowTombstones' is distinct from jsonb_build_array(considered->>'id') or reply->>'nextCursor' is distinct from '3'
  then raise exception 'tombstone or cursor failed'; end if;
  perform set_config('request.jwt.claims',other_claims,true);
  if public.deck_sync_bootstrap('{"supportedSchemas":[2]}')->>'error' is distinct from 'denied' then raise exception 'wrong app admitted'; end if;
  perform set_config('request.jwt.claims',b_claims,true);
  reply:=public.deck_sync_consent('{"schema":2,"enabled":true,"expectedGeneration":null,"expectedConsentEpoch":null}');
  b_generation:=reply->>'generation';
  if b_generation is null or b_generation is not distinct from generation then raise exception 'owner generation leaked'; end if;
  if public.deck_sync_v2_pull((context||'{"cursor":"0","limit":50}')::json)->>'error' is distinct from 'resync_required'
  then raise exception 'cross-owner generation accepted'; end if;
  reply:=public.deck_sync_v2_pull(jsonb_build_object('schema',2,'generation',b_generation,'consentEpoch','1','cursor','0','limit',50)::json);
  if reply->'changes' is distinct from '[]'::jsonb then raise exception 'owner data leaked'; end if;
  perform set_config('request.jwt.claims',a_claims,true);
  reply:=public.deck_sync_consent(jsonb_build_object('schema',2,'enabled',false,'expectedGeneration',b_generation,'expectedConsentEpoch','1')::json);
  if reply->>'error' is distinct from 'resync_required' then raise exception 'stale generation consent'; end if;
  reply:=public.deck_sync_consent(jsonb_build_object('schema',2,'enabled',false,'expectedGeneration',generation,'expectedConsentEpoch','1')::json);
  if reply->>'consentEpoch' is distinct from '2' then raise exception 'revocation failed'; end if;
  if public.deck_sync_v2_commit(req::json)->>'error' is distinct from 'resync_required' then raise exception 'revoked epoch accepted'; end if;
  reply:=public.deck_sync_consent(jsonb_build_object('schema',2,'enabled',true,'expectedGeneration',generation,'expectedConsentEpoch','2')::json);
  if reply->>'consentEpoch' is distinct from '3' then raise exception 'reconsent failed'; end if;
  req:=context||jsonb_build_object('opId','00000000-0000-4000-8000-000000000203','deckId',deck,'expectedRevision','2',
    'consentEpoch','3','changes',jsonb_build_array(jsonb_build_object('type','removeRow','rowId',considered->>'id')));
  if public.deck_sync_v2_commit(req::json)->>'error' is distinct from 'resync_required' then raise exception 'old receipt replay after reconsent'; end if;
end
$fixture$;
reset role;
update auth.oauth_consents set revoked_at=clock_timestamp() where id='00000000-0000-4000-8000-000000000031';
set local role authenticated;
do $$begin
 if public.deck_sync_bootstrap('{"supportedSchemas":[2]}')->>'error' is distinct from 'denied' then raise exception 'revoked OAuth grant admitted'; end if;
end$$;
reset role;
do $$begin
 if (select count(*) from miau_deck_sync_private.receipts)<>3 or (select count(*) from miau_deck_sync_private.changelog)<>3 then
 raise exception 'failed/replayed requests mutated audit receipts'; end if;
end$$;
rollback;

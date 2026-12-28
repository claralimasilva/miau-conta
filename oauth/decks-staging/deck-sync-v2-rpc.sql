-- Actual RPC migration candidate for SDK schema 2. Apply only after the
-- reviewed deck-sync-v2-route.sql in a disposable/reviewed database.
-- The route gate is false and no clients are configured. Never auto-enable.
begin;
create role miau_deck_sync_rpc_owner nologin noinherit;
grant usage on schema auth,miau_oauth_private,miau_deck_sync_private to miau_deck_sync_rpc_owner;
grant execute on function auth.uid(),auth.jwt() to miau_deck_sync_rpc_owner;
-- Row-lock rights only for the isolated NOLOGIN definer. No application
-- role may assume it. RLS checks apply only to this new role and JWT tuple.
grant select (singleton,enabled),update (singleton) on miau_deck_sync_private.route_gate to miau_deck_sync_rpc_owner;
grant select (client_id,platform,registry_app_id,enabled),update (client_id) on miau_deck_sync_private.route_clients to miau_deck_sync_rpc_owner;
grant select (client_id,app_id,enabled),update (client_id) on miau_oauth_private.clients to miau_deck_sync_rpc_owner;
grant select (id,client_type,deleted_at),update (id) on auth.oauth_clients to miau_deck_sync_rpc_owner;
grant select (id,user_id,oauth_client_id,not_after),update (id) on auth.sessions to miau_deck_sync_rpc_owner;
grant select (id,user_id,client_id,revoked_at),update (id) on auth.oauth_consents to miau_deck_sync_rpc_owner;
create policy deck_rpc_gate_read on miau_deck_sync_private.route_gate for select to miau_deck_sync_rpc_owner using (true);
create policy deck_rpc_gate_lock on miau_deck_sync_private.route_gate for update to miau_deck_sync_rpc_owner using (true) with check (false);
create policy deck_rpc_clients_read on miau_deck_sync_private.route_clients for select to miau_deck_sync_rpc_owner using (client_id::text=auth.jwt()->>'client_id');
create policy deck_rpc_clients_lock on miau_deck_sync_private.route_clients for update to miau_deck_sync_rpc_owner using (client_id::text=auth.jwt()->>'client_id') with check (false);
create policy deck_rpc_registry_read on miau_oauth_private.clients for select to miau_deck_sync_rpc_owner using (client_id::text=auth.jwt()->>'client_id');
create policy deck_rpc_registry_lock on miau_oauth_private.clients for update to miau_deck_sync_rpc_owner using (client_id::text=auth.jwt()->>'client_id') with check (false);
create policy deck_rpc_session_read on auth.sessions for select to miau_deck_sync_rpc_owner
  using (user_id=auth.uid() and id::text=auth.jwt()->>'session_id' and oauth_client_id::text=auth.jwt()->>'client_id');
create policy deck_rpc_session_lock on auth.sessions for update to miau_deck_sync_rpc_owner
  using (user_id=auth.uid() and id::text=auth.jwt()->>'session_id' and oauth_client_id::text=auth.jwt()->>'client_id') with check(false);

create table miau_deck_sync_private.scope (
  owner uuid primary key, generation uuid not null unique,
  consent_epoch bigint not null check(consent_epoch>0), consent boolean not null default false,
  cursor bigint not null default 0 check(cursor>=0), history_bytes bigint not null default 0 check(history_bytes>=0), write_schema integer not null default 2 check(write_schema=2)
);
create table miau_deck_sync_private.decks (
  owner uuid not null references miau_deck_sync_private.scope(owner), id uuid not null,
  revision bigint not null check(revision>0), deleted boolean not null default false,
  name text not null, rows jsonb not null,
  primary key(owner,id), check(jsonb_typeof(rows)='array')
);
create table miau_deck_sync_private.line_ids (
  owner uuid not null, id uuid not null, deck_id uuid not null, deleted boolean not null default false,
  primary key(owner,id), foreign key(owner,deck_id) references miau_deck_sync_private.decks(owner,id)
);
create index deck_sync_line_ids_deck on miau_deck_sync_private.line_ids(owner,deck_id);
create table miau_deck_sync_private.receipts (
  owner uuid not null references miau_deck_sync_private.scope(owner), op_id uuid not null,
  client_id uuid not null, generation uuid not null, consent_epoch bigint not null, schema integer not null check(schema=2),
  request jsonb not null, response jsonb not null, primary key(owner,op_id)
);
create table miau_deck_sync_private.changelog (
  owner uuid not null references miau_deck_sync_private.scope(owner), cursor bigint not null,
  change jsonb not null, primary key(owner,cursor)
);
alter table miau_deck_sync_private.scope enable row level security;
alter table miau_deck_sync_private.decks enable row level security;
alter table miau_deck_sync_private.line_ids enable row level security;
alter table miau_deck_sync_private.receipts enable row level security;
alter table miau_deck_sync_private.changelog enable row level security;
revoke all on all tables in schema miau_deck_sync_private from public, anon, authenticated, service_role;
grant create on schema miau_deck_sync_private to miau_deck_sync_rpc_owner;
alter table miau_deck_sync_private.scope owner to miau_deck_sync_rpc_owner;
alter table miau_deck_sync_private.decks owner to miau_deck_sync_rpc_owner;
alter table miau_deck_sync_private.line_ids owner to miau_deck_sync_rpc_owner;
alter table miau_deck_sync_private.receipts owner to miau_deck_sync_rpc_owner;
alter table miau_deck_sync_private.changelog owner to miau_deck_sync_rpc_owner;

-- Helpers private; raw JSON checked before normalization to jsonb.
create function miau_deck_sync_private.unique_json(input json, depth integer default 0)
returns boolean language plpgsql immutable set search_path=pg_catalog,pg_temp as $$
declare part json;
begin
  if input is null or depth>10 then return false; end if;
  if json_typeof(input)='object' then
    if (select count(*)<>count(distinct key) from json_each(input)) then return false; end if;
    for part in select value from json_each(input) loop
      if not miau_deck_sync_private.unique_json(part,depth+1) then return false; end if;
    end loop;
  elsif json_typeof(input)='number' then
    -- All numeric protocol fields are unsigned integers. Check lexical JSON
    -- before JSONB normalizes exponent notation or receipt equality.
    if input::text !~ '^(0|[1-9][0-9]*)$' then return false; end if;
  elsif json_typeof(input)='array' then
    for part in select value from json_array_elements(input) loop
      if not miau_deck_sync_private.unique_json(part,depth+1) then return false; end if;
    end loop;
  end if;
  return true;
end $$;
create function miau_deck_sync_private.exact_keys(input jsonb, keys text[])
returns boolean language sql immutable set search_path=pg_catalog,pg_temp as $$
  select case when jsonb_typeof(input)='object' then
    (select array_agg(k order by k) from jsonb_object_keys(input) as k)
    is not distinct from (select array_agg(k order by k) from unnest(keys) as k)
  else false end
$$;
create function miau_deck_sync_private.uuid_v4(v text) returns boolean
language sql immutable set search_path=pg_catalog,pg_temp as $$
  select coalesce(v ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',false)
$$;
create function miau_deck_sync_private.catalog_uuid(v text) returns boolean
language sql immutable set search_path=pg_catalog,pg_temp as $$
  select coalesce(v ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and v<>'00000000-0000-0000-0000-000000000000',false)
$$;
create function miau_deck_sync_private.text_ok(v text,max_len integer,note boolean)
returns boolean language sql immutable set search_path=pg_catalog,pg_temp as $$
  select coalesce(v is not null and (note or btrim(v)<>'') and
    (select coalesce(sum(case when ascii(c)>65535 then 2 else 1 end),0)
      from unnest(string_to_array(v,null)) c)<=max_len and
    not exists(select 1 from unnest(string_to_array(v,null)) c
      where (ascii(c)<32 or ascii(c) between 127 and 159)
        and not(note and ascii(c) in (9,10,13))),false)
$$;
create function miau_deck_sync_private.revision(v jsonb) returns bigint
language plpgsql immutable set search_path=pg_catalog,pg_temp as $$
declare t text;
begin
  if jsonb_typeof(v) is distinct from 'string' then raise invalid_parameter_value; end if;
  t:=v#>>'{}';
  if t !~ '^(0|[1-9][0-9]{0,18})$' then raise invalid_parameter_value; end if;
  return t::bigint;
end $$;

create function miau_deck_sync_private.validate_row(r jsonb) returns void
language plpgsql immutable set search_path=pg_catalog,pg_temp as $$
declare k text; f jsonb; pr jsonb; c numeric; o numeric;
begin
  if not miau_deck_sync_private.exact_keys(r,array['id','name','board','count','owned','note','functions','oracleId','printingId','printingRef','artPrintingId'])
     or jsonb_typeof(r->'id') is distinct from 'string'
     or not miau_deck_sync_private.uuid_v4(r->>'id')
     or jsonb_typeof(r->'name') is distinct from 'string'
     or not miau_deck_sync_private.text_ok(r->>'name',250,false)
     or jsonb_typeof(r->'board') is distinct from 'string'
     or r->>'board' not in ('Main','Commander','Sideboard','Considering')
     or jsonb_typeof(r->'count') is distinct from 'number'
     or jsonb_typeof(r->'owned') is distinct from 'number'
     or jsonb_typeof(r->'note') is distinct from 'string'
     or not miau_deck_sync_private.text_ok(r->>'note',4000,true)
  then raise invalid_parameter_value; end if;
  c:=(r->>'count')::numeric; o:=(r->>'owned')::numeric;
  if r->>'count' !~ '^[1-9][0-9]{0,2}$' or r->>'owned' !~ '^(0|[1-9][0-9]{0,2})$'
     or c<1 or c>999 or o<0 or o>c then raise invalid_parameter_value; end if;
  foreach k in array array['oracleId','printingId','artPrintingId'] loop
    if r->k <> 'null'::jsonb and (jsonb_typeof(r->k) is distinct from 'string' or not miau_deck_sync_private.catalog_uuid(r->>k))
    then raise invalid_parameter_value; end if;
  end loop;
  f:=r->'functions';
  if f<>'null'::jsonb then
    if jsonb_typeof(f) is distinct from 'array' or jsonb_array_length(f)>18 then raise invalid_parameter_value; end if;
    if exists(select 1 from jsonb_array_elements(f) x where jsonb_typeof(x)<>'string'
      or x#>>'{}' not in ('ramp','draw','counter','removal','wipe','tutor','protect','recursion','gravehate','discard','tokens','burn','lifegain','wheel','cost','stax','win'))
      or (select count(*)<>count(distinct x) from jsonb_array_elements(f) x) then raise invalid_parameter_value; end if;
  end if;
  pr:=r->'printingRef';
  if pr<>'null'::jsonb then
    if not miau_deck_sync_private.exact_keys(pr,array['set','number','lang'])
      or jsonb_typeof(pr->'set') is distinct from 'string' or pr->>'set' !~ '^[a-z0-9]{2,8}$'
      or jsonb_typeof(pr->'lang') is distinct from 'string' or pr->>'lang' !~ '^[a-z]{2,8}$'
      or jsonb_typeof(pr->'number') is distinct from 'string' or not miau_deck_sync_private.text_ok(pr->>'number',32,false)
      or btrim(pr->>'number')<>pr->>'number'
      or position('/' in pr->>'number')>0 or position(chr(92) in pr->>'number')>0
      or position('?' in pr->>'number')>0 or position('#' in pr->>'number')>0 or position('%' in pr->>'number')>0
    then raise invalid_parameter_value; end if;
  end if;
end $$;
create function miau_deck_sync_private.validate_deck(deck_name text, rows jsonb) returns void
language plpgsql immutable set search_path=pg_catalog,pg_temp as $$
declare r jsonb;
begin
  if not miau_deck_sync_private.text_ok(deck_name,200,false)
     or jsonb_typeof(rows) is distinct from 'array' or jsonb_array_length(rows)>500
     or octet_length(convert_to(jsonb_build_object('name',deck_name,'rows',rows)::text,'UTF8'))>524200
  then raise invalid_parameter_value; end if;
  for r in select value from jsonb_array_elements(rows) loop perform miau_deck_sync_private.validate_row(r); end loop;
  if (select count(*)<>count(distinct x->>'id') from jsonb_array_elements(rows) x)
  then raise invalid_parameter_value; end if;
end $$;

-- Exact authoritative identity; owner advisory lock serializes all space
-- operations, then config/client/session/grant rows are held through commit.
create function miau_deck_sync_private.lock_actor() returns jsonb
language plpgsql volatile set search_path=pg_catalog,pg_temp as $$
declare claims jsonb:=auth.jwt(); u uuid; c uuid; s uuid; app text; e bool; reg_app text; reg_enabled bool;
  expiry timestamptz; deleted_at_value timestamptz; ctype text; g record; active_grants integer:=0;
begin
  if current_setting('request.method',true) is distinct from 'POST'
     or claims->>'role' is distinct from 'authenticated'
     or coalesce(claims->>'is_anonymous','false')<>'false'
     or not miau_deck_sync_private.catalog_uuid(claims->>'sub')
     or not miau_deck_sync_private.catalog_uuid(claims->>'client_id')
     or not miau_deck_sync_private.catalog_uuid(claims->>'session_id')
     or jsonb_typeof(claims->'exp') is distinct from 'number'
  then return null; end if;
  u:=(claims->>'sub')::uuid; c:=(claims->>'client_id')::uuid; s:=(claims->>'session_id')::uuid;
  if auth.uid() is distinct from u then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('miau-deck-sync-v2:'||u::text,0));
  select enabled into e from miau_deck_sync_private.route_gate where singleton for share;
  if not found or e is distinct from true then return null; end if;
  select registry_app_id,enabled into app,e from miau_deck_sync_private.route_clients where client_id=c for share;
  if not found or e is distinct from true then return null; end if;
  select app_id,enabled into reg_app,reg_enabled from miau_oauth_private.clients where client_id=c for share;
  if not found or reg_enabled is distinct from true or reg_app is distinct from app then return null; end if;
  select deleted_at, client_type::text into deleted_at_value,ctype from auth.oauth_clients where id=c for share;
  if not found or deleted_at_value is not null or ctype is distinct from 'public' then return null; end if;
  select not_after into expiry from auth.sessions where id=s and user_id=u and oauth_client_id=c for share;
  if not found or (expiry is not null and expiry<=clock_timestamp()) then return null; end if;
  for g in select revoked_at from auth.oauth_consents where user_id=u and client_id=c for share loop
    if g.revoked_at is null then active_grants:=active_grants+1; end if;
  end loop;
  if active_grants<>1 or (expiry is not null and expiry<=clock_timestamp()) or
      (claims->>'exp')::numeric<=extract(epoch from clock_timestamp()) then return null; end if;
  return jsonb_build_object('owner',u,'client',c);
end $$;

create function miau_deck_sync_private.fail(status integer, error text, additional jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile set search_path=pg_catalog,pg_temp as $$
begin
  perform set_config('response.status',status::text,true);
  return jsonb_build_object('error',error)||additional;
end $$;
create function miau_deck_sync_private.bootstrap_shape(s miau_deck_sync_private.scope)
returns jsonb language sql stable set search_path=pg_catalog,pg_temp as $$
  select jsonb_build_object('schema',2,'generation',(s).generation,'consentEpoch',(s).consent_epoch::text,'consentEnabled',coalesce((s).consent,false))
$$;

create function miau_deck_sync_private.dispatch(operation text, input json)
returns jsonb language plpgsql volatile set search_path=pg_catalog,pg_temp as $$
declare q jsonb; actor jsonb; u uuid; c uuid; scope_row miau_deck_sync_private.scope;
  present boolean; expected bigint; op uuid; v_deck_id uuid; d miau_deck_sync_private.decks;
  rec miau_deck_sync_private.receipts; changes jsonb; change jsonb; typ text;
  n text; rows jsonb; r jsonb; prev jsonb; row_id uuid; idx integer;
  new_ids uuid[]:='{}'; removed uuid[]:='{}'; tombs uuid[]:='{}'; final_ids uuid[]:='{}';
  is_deleted boolean:=false; rev bigint; seq bigint; receipt jsonb; snapshot jsonb; added_bytes bigint;
  cur bigint; page_limit integer; page jsonb:='[]'; entry record; next_cur bigint;
begin
  perform set_config('response.headers','[{"Cache-Control":"no-store"}]',true);
  actor:=miau_deck_sync_private.lock_actor();
  if actor is null then return miau_deck_sync_private.fail(403,'denied'); end if;
  u:=(actor->>'owner')::uuid; c:=(actor->>'client')::uuid;
  if input is null or octet_length(convert_to(input::text,'UTF8'))>524288
     or not miau_deck_sync_private.unique_json(input) then return miau_deck_sync_private.fail(400,'invalid'); end if;
  q:=input::jsonb;
  select * into scope_row from miau_deck_sync_private.scope where owner=u for update;
  present:=found;
  if operation='bootstrap' then
    if not miau_deck_sync_private.exact_keys(q,array['supportedSchemas'])
       or jsonb_typeof(q->'supportedSchemas') is distinct from 'array'
       or jsonb_array_length(q->'supportedSchemas') not between 1 and 16
       or exists(select 1 from jsonb_array_elements(q->'supportedSchemas') x where jsonb_typeof(x)<>'number' or x::text !~ '^[1-9][0-9]{0,8}$')
       or (select count(*)<>count(distinct x) from jsonb_array_elements(q->'supportedSchemas') x)
    then raise invalid_parameter_value; end if;
    if not (q->'supportedSchemas' @> '[2]'::jsonb) then
      return miau_deck_sync_private.fail(409,'schema_upgrade_required','{"requiredSchema":2}');
    end if;
    return miau_deck_sync_private.bootstrap_shape(scope_row);
  end if;

  if jsonb_typeof(q->'schema') is distinct from 'number' or q->>'schema' !~ '^[1-9][0-9]{0,8}$' then raise invalid_parameter_value; end if;
  if q->'schema'<>'2'::jsonb then return miau_deck_sync_private.fail(409,'schema_upgrade_required','{"requiredSchema":2}'); end if;
  if operation='consent' then
    if not miau_deck_sync_private.exact_keys(q,array['schema','enabled','expectedGeneration','expectedConsentEpoch'])
       or jsonb_typeof(q->'enabled') is distinct from 'boolean' then raise invalid_parameter_value; end if;
    if not present then
      if q->'expectedGeneration'<>'null'::jsonb or q->'expectedConsentEpoch'<>'null'::jsonb
      then return miau_deck_sync_private.fail(409,'resync_required'); end if;
      if (q->>'enabled')::boolean then
        insert into miau_deck_sync_private.scope(owner,generation,consent_epoch,consent)
        values(u,gen_random_uuid(),1,true) returning * into scope_row;
      end if;
    else
      if q->>'expectedGeneration' is distinct from scope_row.generation::text or
         q->>'expectedConsentEpoch' is distinct from scope_row.consent_epoch::text or
         jsonb_typeof(q->'expectedConsentEpoch') is distinct from 'string'
      then return miau_deck_sync_private.fail(409,'resync_required'); end if;
      if scope_row.consent is distinct from (q->>'enabled')::boolean then
        if scope_row.consent_epoch=9223372036854775807 then return miau_deck_sync_private.fail(409,'resync_required'); end if;
        update miau_deck_sync_private.scope set consent=(q->>'enabled')::boolean,consent_epoch=consent_epoch+1
          where owner=u returning * into scope_row;
      end if;
    end if;
    return miau_deck_sync_private.bootstrap_shape(scope_row);
  end if;

  if not present then return miau_deck_sync_private.fail(403,'denied'); end if;
  if q->>'generation' is distinct from scope_row.generation::text or q->>'consentEpoch' is distinct from scope_row.consent_epoch::text
     or jsonb_typeof(q->'consentEpoch') is distinct from 'string' then
    return miau_deck_sync_private.fail(409,'resync_required');
  end if;
  if not scope_row.consent then return miau_deck_sync_private.fail(403,'denied'); end if;
  if operation='pull' then
    if not miau_deck_sync_private.exact_keys(q,array['schema','generation','consentEpoch','cursor','limit'])
       or jsonb_typeof(q->'limit') is distinct from 'number' or (q->>'limit') !~ '^[1-9][0-9]?$' then raise invalid_parameter_value; end if;
    cur:=miau_deck_sync_private.revision(q->'cursor');page_limit:=(q->>'limit')::integer;next_cur:=cur;
    if page_limit>50 then raise invalid_parameter_value; end if;
    if cur>scope_row.cursor then return miau_deck_sync_private.fail(409,'resync_required'); end if;
    for entry in select l.cursor,l.change from miau_deck_sync_private.changelog l where l.owner=u and l.cursor>cur order by l.cursor limit page_limit loop
      if entry.cursor<>next_cur+1 then return miau_deck_sync_private.fail(409,'resync_required'); end if;
      if octet_length(convert_to((page||jsonb_build_array(entry.change))::text,'UTF8'))>1048000 then exit; end if;
      page:=page||jsonb_build_array(entry.change);next_cur:=entry.cursor;
    end loop;
    if cur<scope_row.cursor and next_cur=cur then return miau_deck_sync_private.fail(409,'resync_required'); end if;
    return jsonb_build_object('schema',2,'generation',scope_row.generation,'consentEpoch',scope_row.consent_epoch::text,
      'nextCursor',next_cur::text,'hasMore',next_cur<scope_row.cursor,'changes',page);
  end if;
  if operation<>'commit' or not miau_deck_sync_private.exact_keys(q,array['schema','generation','consentEpoch','opId','deckId','expectedRevision','changes'])
     or jsonb_typeof(q->'opId') is distinct from 'string' or jsonb_typeof(q->'deckId') is distinct from 'string'
     or not miau_deck_sync_private.uuid_v4(q->>'opId') or not miau_deck_sync_private.uuid_v4(q->>'deckId')
  then raise invalid_parameter_value; end if;
  op:=(q->>'opId')::uuid; v_deck_id:=(q->>'deckId')::uuid; expected:=miau_deck_sync_private.revision(q->'expectedRevision');
  changes:=q->'changes';
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) not between 1 and 500 then raise invalid_parameter_value; end if;
  select * into rec from miau_deck_sync_private.receipts where owner=u and op_id=op;
  if found then
    if rec.generation is distinct from scope_row.generation or rec.consent_epoch<>scope_row.consent_epoch or rec.schema<>2 then
      return miau_deck_sync_private.fail(409,'resync_required');
    end if;
    if rec.client_id<>c or rec.request is distinct from q then return miau_deck_sync_private.fail(409,'operation_conflict'); end if;
    return rec.response;
  end if;
  select * into d from miau_deck_sync_private.decks x where x.owner=u and x.id=v_deck_id;
  if expected<>coalesce(d.revision,0) or coalesce(d.deleted,false) then
    return miau_deck_sync_private.fail(409,'revision_conflict',jsonb_build_object('actualRevision',coalesce(d.revision,0)::text,'deleted',coalesce(d.deleted,false)));
  end if;
  if (select count(*) from miau_deck_sync_private.receipts where owner=u)>=10000
     or scope_row.cursor=9223372036854775807 or expected=9223372036854775807 then
    return miau_deck_sync_private.fail(409,'quota');
  end if;
  if expected=0 then
    change:=changes->0;
    if jsonb_array_length(changes)<>1 or not miau_deck_sync_private.exact_keys(change,array['type','name','rows'])
       or change->>'type' is distinct from 'create' or jsonb_typeof(change->'name') is distinct from 'string' then raise invalid_parameter_value; end if;
    if (select count(*) from miau_deck_sync_private.decks where owner=u and not deleted)>=100 then return miau_deck_sync_private.fail(409,'quota'); end if;
    n:=change->>'name';rows:=change->'rows';perform miau_deck_sync_private.validate_deck(n,rows);
    for r in select value from jsonb_array_elements(rows) loop
      row_id:=(r->>'id')::uuid;
      if exists(select 1 from miau_deck_sync_private.line_ids x where x.owner=u and x.id=row_id) then return miau_deck_sync_private.fail(409,'identity_conflict'); end if;
      new_ids:=array_append(new_ids,row_id);
    end loop;
  else
    n:=d.name;rows:=d.rows;
    for change in select value from jsonb_array_elements(changes) loop
      typ:=change->>'type';
      if typ='rename' then
        if not miau_deck_sync_private.exact_keys(change,array['type','name']) or jsonb_typeof(change->'name') is distinct from 'string' then raise invalid_parameter_value; end if;
        n:=change->>'name';
      elsif typ='putRow' then
        if not miau_deck_sync_private.exact_keys(change,array['type','row']) then raise invalid_parameter_value; end if;
        r:=change->'row';perform miau_deck_sync_private.validate_row(r);row_id:=(r->>'id')::uuid;
        select (ordinality-1)::integer,value into idx,prev from jsonb_array_elements(rows) with ordinality where value->>'id'=row_id::text;
        if row_id=any(removed) then return miau_deck_sync_private.fail(409,'identity_conflict'); end if;
        if found then
          -- Replacing a card is remove+new UUID, not a silent identity rewrite.
          if prev->>'oracleId' is not null then
            -- A confirmed identity must never be erased or replaced.
            if prev->>'oracleId' is distinct from r->>'oracleId'
            then return miau_deck_sync_private.fail(409,'identity_conflict'); end if;
          else
            -- Unconfirmed identities retain the exact name and every known
            -- printing identifier. Dropping evidence would allow a later
            -- unrelated printing to acquire the existing UUID.
            if prev->>'name' is distinct from r->>'name'
               or (prev->>'printingId' is not null and prev->>'printingId' is distinct from r->>'printingId')
               or (prev->'printingRef' <> 'null'::jsonb and prev->'printingRef' is distinct from r->'printingRef')
               or (r->>'oracleId' is not null and prev->>'printingId' is null and prev->'printingRef' = 'null'::jsonb)
            then return miau_deck_sync_private.fail(409,'identity_conflict'); end if;
          end if;
          rows:=jsonb_set(rows,array[idx::text],r,false);
        else
          if row_id=any(new_ids) or exists(select 1 from miau_deck_sync_private.line_ids x where x.owner=u and x.id=row_id) then return miau_deck_sync_private.fail(409,'identity_conflict'); end if;
          rows:=rows||jsonb_build_array(r);new_ids:=array_append(new_ids,row_id);
        end if;
      elsif typ='removeRow' then
        if not miau_deck_sync_private.exact_keys(change,array['type','rowId']) or jsonb_typeof(change->'rowId') is distinct from 'string'
           or not miau_deck_sync_private.uuid_v4(change->>'rowId') then raise invalid_parameter_value; end if;
        row_id:=(change->>'rowId')::uuid;
        select (ordinality-1)::integer into idx from jsonb_array_elements(rows) with ordinality where value->>'id'=row_id::text;
        if not found then return miau_deck_sync_private.fail(409,'identity_conflict'); end if;
        rows:=rows-idx;removed:=array_append(removed,row_id);
      elsif typ='delete' then
        if jsonb_array_length(changes)<>1 or not miau_deck_sync_private.exact_keys(change,array['type']) then raise invalid_parameter_value; end if;
        select coalesce(array_agg((x->>'id')::uuid),'{}') into removed from jsonb_array_elements(rows) x;
        rows:='[]';is_deleted:=true;
      else raise invalid_parameter_value;
      end if;
    end loop;
    perform miau_deck_sync_private.validate_deck(n,rows);
  end if;
  if (select count(*) from miau_deck_sync_private.line_ids where owner=u)+cardinality(new_ids)>50000 then return miau_deck_sync_private.fail(409,'quota'); end if;
  select coalesce(array_agg(id order by id),'{}') into tombs from
      (select id from miau_deck_sync_private.line_ids x where x.owner=u and x.deck_id=v_deck_id and x.deleted
       union select unnest(removed) id) gone;
  if cardinality(tombs)>5000 then return miau_deck_sync_private.fail(409,'quota'); end if;
  rev:=expected+1;seq:=scope_row.cursor+1;
  snapshot:=jsonb_build_object('cursor',seq::text,'deckId',v_deck_id,'revision',rev::text,'deleted',is_deleted,
      'deck',case when is_deleted then null else jsonb_build_object('id',v_deck_id,'name',n,'rows',rows) end,
      'rowTombstones',to_jsonb(tombs));
  if octet_length(convert_to(snapshot::text,'UTF8'))>1048000 then return miau_deck_sync_private.fail(409,'quota'); end if;
  receipt:=jsonb_build_object('schema',2,'opId',op,'deckId',v_deck_id,'revision',rev::text,'cursor',seq::text,
      'generation',scope_row.generation,'consentEpoch',scope_row.consent_epoch::text,'status','committed');
  added_bytes:=octet_length(convert_to(q::text,'UTF8'))+octet_length(convert_to(receipt::text,'UTF8'))+octet_length(convert_to(snapshot::text,'UTF8'));
  if scope_row.history_bytes>33554432-added_bytes then return miau_deck_sync_private.fail(409,'quota'); end if;
  -- All checks complete; only now mutate within this SQL transaction.
  insert into miau_deck_sync_private.decks(owner,id,revision,deleted,name,rows) values(u,v_deck_id,rev,is_deleted,n,rows)
    on conflict(owner,id) do update set revision=excluded.revision,deleted=excluded.deleted,name=excluded.name,rows=excluded.rows;
  insert into miau_deck_sync_private.line_ids(owner,id,deck_id,deleted)
    select u,x,v_deck_id,x=any(removed) from unnest(new_ids) x;
  update miau_deck_sync_private.line_ids x set deleted=true where x.owner=u and x.deck_id=v_deck_id and x.id=any(removed);
  update miau_deck_sync_private.scope set cursor=seq,history_bytes=history_bytes+added_bytes where owner=u;
  insert into miau_deck_sync_private.changelog(owner,cursor,change) values(u,seq,snapshot);
  insert into miau_deck_sync_private.receipts(owner,op_id,client_id,generation,consent_epoch,schema,request,response)
    values(u,op,c,scope_row.generation,scope_row.consent_epoch,2,q,receipt);
  return receipt;
exception when invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range or untranslatable_character or character_not_in_repertoire then
  return miau_deck_sync_private.fail(400,'invalid');
end $$;

-- Assign all private helpers to the dedicated role before exposing the RPCs.
do $owners$
declare fn record;
begin
  for fn in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='miau_deck_sync_private' and p.proname in
    ('unique_json','exact_keys','uuid_v4','catalog_uuid','text_ok','revision','validate_row','validate_deck','lock_actor','fail','bootstrap_shape','dispatch')
  loop
    execute format('alter function %s owner to miau_deck_sync_rpc_owner',fn.signature);
    execute format('revoke all on function %s from public, anon, authenticated, service_role',fn.signature);
  end loop;
end $owners$;
revoke create on schema miau_deck_sync_private from miau_deck_sync_rpc_owner;

-- Single unnamed JSON parameter keeps the SDK's top-level body (PostgREST).
-- All handlers are POST-only by their independent lock_actor guard.
create function public.deck_sync_bootstrap(json) returns jsonb language sql volatile security definer
set search_path=pg_catalog,pg_temp as $$select miau_deck_sync_private.dispatch('bootstrap',$1)$$;
create function public.deck_sync_consent(json) returns jsonb language sql volatile security definer
set search_path=pg_catalog,pg_temp as $$select miau_deck_sync_private.dispatch('consent',$1)$$;
create function public.deck_sync_v2_commit(json) returns jsonb language sql volatile security definer
set search_path=pg_catalog,pg_temp as $$select miau_deck_sync_private.dispatch('commit',$1)$$;
create function public.deck_sync_v2_pull(json) returns jsonb language sql volatile security definer
set search_path=pg_catalog,pg_temp as $$select miau_deck_sync_private.dispatch('pull',$1)$$;
grant create on schema public to miau_deck_sync_rpc_owner;
alter function public.deck_sync_bootstrap(json) owner to miau_deck_sync_rpc_owner;
alter function public.deck_sync_consent(json) owner to miau_deck_sync_rpc_owner;
alter function public.deck_sync_v2_commit(json) owner to miau_deck_sync_rpc_owner;
alter function public.deck_sync_v2_pull(json) owner to miau_deck_sync_rpc_owner;
revoke create on schema public from miau_deck_sync_rpc_owner;
revoke all on function public.deck_sync_bootstrap(json),public.deck_sync_consent(json),public.deck_sync_v2_commit(json),public.deck_sync_v2_pull(json) from public,anon,authenticated,service_role;
grant execute on function public.deck_sync_bootstrap(json),public.deck_sync_consent(json),public.deck_sync_v2_commit(json),public.deck_sync_v2_pull(json) to authenticated;
-- No activation, schema exposure, route gate mutation or client registration.
commit;

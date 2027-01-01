-- REVIEW CANDIDATE ONLY. Do not execute against hosted Supabase without
-- explicit approval after reviewing current catalog and the isolated test.
-- Existing role pre-request, RLS, rows, grants and OAuth consent stay intact.
begin;
do $review$
declare
  current_hook text := pg_get_functiondef('miau_oauth_private.pre_request()'::regprocedure);
  hook_anchor text := E'begin\n  \n  -- MIAUBOXD_MIAUYOMI_MATCH_CANDIDATE_V1';
  hook_prefix text := $guard$begin
  -- Viagens can obtain only the boolean session/consent proof; no other
  -- PostgREST table or RPC is reachable by this OAuth client.
  if auth.jwt()->>'client_id' = '3bee197a-a755-40b8-aee8-c755012e040e' then
    if route='/rpc/viagens_cover_authorized'
       and current_setting('request.method',true)='POST'
       and auth.uid() is not null
       and auth.jwt()->>'role'='authenticated'
       and miau_oauth_private.app_allowed('miau-viagens') then return; end if;
    raise insufficient_privilege using message='OAuth app access not allowed';
  end if;

  -- Carro's native client uses only these exact routes and methods.
  if auth.jwt()->>'client_id' = '54aff41f-2773-482a-a8e9-16d60c691287' then
    if auth.uid() is not null and auth.jwt()->>'role'='authenticated'
       and miau_oauth_private.app_allowed('miau-carro')
       and ((route='/miau_carro_backups' and current_setting('request.method',true) in ('GET','DELETE'))
         or (route='/rpc/miau_carro_save_backup' and current_setting('request.method',true)='POST')
         or (route='/miau_carro_shared' and current_setting('request.method',true) in ('GET','POST','PATCH','DELETE')))
       then return; end if;
    raise insufficient_privilege using message='OAuth app access not allowed';
  end if;
  
  -- MIAUBOXD_MIAUYOMI_MATCH_CANDIDATE_V1$guard$;
  registry_check text;
begin
  if md5(current_hook) <> '2848ee8d12e95b6db6ce565e7a826c26'
     or md5(pg_get_functiondef('miau_oauth_private.app_allowed(text)'::regprocedure)) <> 'bda88cbf97947e5acf1482a01fc826f2'
     or (select count(*) from unnest(string_to_array(current_hook,hook_anchor)) p)<>2
     or not exists(select 1 from pg_roles where rolname='authenticator' and 'pgrst.db_pre_request=miau_oauth_private.pre_request'=any(rolconfig))
  then raise exception 'OAuth gateway changed; re-review'; end if;
  select pg_get_constraintdef(oid) into registry_check from pg_constraint where conrelid='miau_oauth_private.clients'::regclass and conname='clients_app_id_check';
  if registry_check is distinct from $old$CHECK (((app_id = 'miauboxd'::text) OR ((app_id = 'miau-remedios'::text) AND (client_id = 'f590cad9-3865-4b04-bd93-b539bae0d34f'::uuid)) OR ((app_id = 'miau-treino'::text) AND (client_id = '093ea7f5-4a7c-493a-9030-93d99788a374'::uuid)) OR ((app_id = 'miaugic'::text) AND (client_id = '0b32242d-e75f-4542-b510-eb990b29db16'::uuid)) OR ((app_id = 'miauyomi'::text) AND (client_id = '780bf5b0-7b6e-4b57-bd6a-20c3b1777bf9'::uuid))))$old$
    then raise exception 'OAuth client constraint changed; re-review'; end if;
  if not exists(select 1 from auth.oauth_clients where id='3bee197a-a755-40b8-aee8-c755012e040e' and client_name='Miau Viagens' and client_type::text='public' and token_endpoint_auth_method='none' and redirect_uris='https://miau-conta.vercel.app/callback/miau-viagens' and deleted_at is null)
     or not exists(select 1 from auth.oauth_clients where id='54aff41f-2773-482a-a8e9-16d60c691287' and client_name='Miau Carro' and client_type::text='public' and token_endpoint_auth_method='none' and redirect_uris='https://miau-conta.vercel.app/callback/miau-carro' and deleted_at is null)
     or not exists(select 1 from miau_oauth_private.clients where client_id='780bf5b0-7b6e-4b57-bd6a-20c3b1777bf9' and app_id='miauyomi' and enabled)
     or exists(select 1 from miau_oauth_private.clients where client_id in ('3bee197a-a755-40b8-aee8-c755012e040e','54aff41f-2773-482a-a8e9-16d60c691287'))
     or exists(select 1 from auth.oauth_consents where client_id='3bee197a-a755-40b8-aee8-c755012e040e' and revoked_at is null)
  then raise exception 'OAuth registry changed; re-review'; end if;
  -- Retain every existing branch byte-for-byte and do not replace the role
  -- setting. The hash guard prevents overwriting a concurrent feature.
  execute replace(current_hook,hook_anchor,hook_prefix);
end
$review$;
alter table miau_oauth_private.clients drop constraint clients_app_id_check;
alter table miau_oauth_private.clients add constraint clients_app_id_check check (
 app_id='miauboxd' or
 (app_id='miau-remedios' and client_id='f590cad9-3865-4b04-bd93-b539bae0d34f') or
 (app_id='miau-treino' and client_id='093ea7f5-4a7c-493a-9030-93d99788a374') or
 (app_id='miaugic' and client_id='0b32242d-e75f-4542-b510-eb990b29db16') or
 (app_id='miauyomi' and client_id='780bf5b0-7b6e-4b57-bd6a-20c3b1777bf9') or
 (app_id='miau-carro' and client_id='54aff41f-2773-482a-a8e9-16d60c691287') or
 (app_id='miau-viagens' and client_id='3bee197a-a755-40b8-aee8-c755012e040e')
);
insert into miau_oauth_private.clients(client_id,app_id,enabled) values
 ('54aff41f-2773-482a-a8e9-16d60c691287','miau-carro',true),('3bee197a-a755-40b8-aee8-c755012e040e','miau-viagens',false);
-- No ownership rule is replaced. The existing permissive policy must ALSO
-- approve; legacy non-OAuth sessions keep their prior auth.uid checks.
create policy miau_carro_oauth_scope on public.miau_carro_backups as restrictive for all to authenticated
 using ((select miau_oauth_private.app_allowed('miau-carro')))
 with check ((select miau_oauth_private.app_allowed('miau-carro')));
create policy miau_carro_oauth_scope on public.miau_carro_shared as restrictive for all to authenticated
 using ((select miau_oauth_private.app_allowed('miau-carro')))
 with check ((select miau_oauth_private.app_allowed('miau-carro')));
create policy miauyomi_oauth_scope on public.miauyomi_library_sync as restrictive for all to authenticated
 using ((select miau_oauth_private.app_allowed('miauyomi')))
 with check ((select miau_oauth_private.app_allowed('miauyomi')));
-- The direct token proof is the only Viagens Data API route. Do not expose
-- rows, owner IDs, session details, or service role privileges.
create function public.viagens_cover_authorized() returns boolean language sql stable security invoker set search_path='' as $fn$
 select coalesce(auth.uid() is not null
   and auth.jwt()->>'role'='authenticated'
   and auth.jwt()->>'is_anonymous'='false'
   and auth.jwt()->>'client_id'='3bee197a-a755-40b8-aee8-c755012e040e'
   and miau_oauth_private.app_allowed('miau-viagens'),false)
$fn$;
revoke all on function public.viagens_cover_authorized() from public,anon,authenticated;
grant execute on function public.viagens_cover_authorized() to authenticated;
-- Existing storage policies already reject all OAuth clients except approved
-- Treino routes. Add an explicit Viagens fence, without changing other apps.
create policy viagens_oauth_no_supabase_storage on storage.objects as restrictive for all to authenticated
 using ((select auth.jwt()->>'client_id') is distinct from '3bee197a-a755-40b8-aee8-c755012e040e')
 with check ((select auth.jwt()->>'client_id') is distinct from '3bee197a-a755-40b8-aee8-c755012e040e');
create policy viagens_oauth_no_supabase_storage on storage.buckets as restrictive for all to authenticated
 using ((select auth.jwt()->>'client_id') is distinct from '3bee197a-a755-40b8-aee8-c755012e040e')
 with check ((select auth.jwt()->>'client_id') is distinct from '3bee197a-a755-40b8-aee8-c755012e040e');
notify pgrst,'reload schema';
commit;

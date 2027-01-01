create role authenticated; create role anon; create role authenticator;
alter role authenticator set pgrst.db_pre_request='miau_oauth_private.pre_request';
create schema auth; create schema miau_oauth_private; create schema storage;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select nullif(auth.jwt()->>'sub','')::uuid$$;
create table auth.oauth_clients(id uuid primary key,client_name text,client_type text,token_endpoint_auth_method text,redirect_uris text,deleted_at timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid,oauth_client_id uuid,not_after timestamptz);
create table auth.oauth_consents(client_id uuid,user_id uuid,revoked_at timestamptz);
create table miau_oauth_private.clients (client_id uuid primary key references auth.oauth_clients(id) on delete cascade,app_id text not null,enabled boolean not null default false, constraint clients_app_id_check check (
 app_id='miauboxd' or
 (app_id='miau-remedios' and client_id='f590cad9-3865-4b04-bd93-b539bae0d34f') or
 (app_id='miau-treino' and client_id='093ea7f5-4a7c-493a-9030-93d99788a374') or
 (app_id='miaugic' and client_id='0b32242d-e75f-4542-b510-eb990b29db16') or
 (app_id='miauyomi' and client_id='780bf5b0-7b6e-4b57-bd6a-20c3b1777bf9')));
insert into auth.oauth_clients(id,client_name,client_type,token_endpoint_auth_method,redirect_uris) values
('3bee197a-a755-40b8-aee8-c755012e040e','Miau Viagens','public','none','https://miau-conta.vercel.app/callback/miau-viagens'),
('54aff41f-2773-482a-a8e9-16d60c691287','Miau Carro','public','none','https://miau-conta.vercel.app/callback/miau-carro'),
('780bf5b0-7b6e-4b57-bd6a-20c3b1777bf9','Miauyomi','public','none','app.clarals.mangaswipe.contamiau://auth/callback'),
('47128ba6-85fd-4eae-b1b3-fba54ce7138a','Miauboxd','public','none','https://miau-conta.vercel.app/callback/miauboxd');
insert into miau_oauth_private.clients values ('780bf5b0-7b6e-4b57-bd6a-20c3b1777bf9','miauyomi',true),('47128ba6-85fd-4eae-b1b3-fba54ce7138a','miauboxd',true);
CREATE OR REPLACE FUNCTION miau_oauth_private.app_allowed(required_app text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when (select auth.jwt()->>'client_id') is null then true
    else exists (
      select 1
      from miau_oauth_private.clients c
      join auth.sessions s on s.oauth_client_id = c.client_id
      join auth.oauth_consents g on g.client_id = c.client_id and g.user_id = s.user_id
      where c.enabled and c.app_id = required_app
        and c.client_id::text = (select auth.jwt()->>'client_id')
        and s.id::text = (select auth.jwt()->>'session_id')
        and s.user_id = (select auth.uid())
        and (s.not_after is null or s.not_after > now())
        and g.revoked_at is null
    )
  end
$function$
;
CREATE OR REPLACE FUNCTION miau_oauth_private.pre_request()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  route text := current_setting('request.path', true);
begin
  
  -- MIAUBOXD_MIAUYOMI_MATCH_CANDIDATE_V1
  if route in ('/rpc/miauboxd_miauyomi_match_v1','/rpc/miauboxd_miauyomi_match_consent_v1') then
    if auth.uid() is not null and auth.jwt()->>'client_id' is not null
       and current_setting('request.method', true) = 'POST'
       and ((route='/rpc/miauboxd_miauyomi_match_v1' and miau_oauth_private.app_allowed('miauyomi'))
         or (route='/rpc/miauboxd_miauyomi_match_consent_v1' and miau_oauth_private.app_allowed('miauboxd'))) then
      return;
    end if;
    raise insufficient_privilege using message = 'Monitor permission denied';
  end if;

  -- MIAUBOXD_MIAUYOMI_PROGRESS_CANDIDATE_V1
  if route in ('/rpc/miauboxd_miauyomi_progress_consent_v1',
               '/rpc/miauboxd_miauyomi_confirm_link_v1',
               '/rpc/miauboxd_miauyomi_record_chapter_v1') then
    if auth.uid() is not null and auth.jwt()->>'role' = 'authenticated'
       and auth.jwt()->>'client_id' is not null
       and current_setting('request.method', true) = 'POST'
       and miau_oauth_private.app_allowed(case
         when route = '/rpc/miauboxd_miauyomi_progress_consent_v1' then 'miauboxd'
         else 'miauyomi' end) then
      return;
    end if;
    raise insufficient_privilege using message = 'Monitor permission denied';
  end if;

  -- MIAUBOXD_MIAUYOMI_RECEIPT_CANDIDATE_V1
  if route in ('/rpc/miauboxd_miauyomi_match_v2',
               '/rpc/miauboxd_miauyomi_confirm_link_v2') then
    if auth.uid() is not null and auth.jwt()->>'role' = 'authenticated'
       and auth.jwt()->>'client_id' is not null
       and current_setting('request.method', true) = 'POST'
       and miau_oauth_private.app_allowed('miauyomi') then
      return;
    end if;
    raise insufficient_privilege using message = 'Monitor permission denied';
  end if;

  -- MIAUBOXD_MIAUYOMI_LINK_PROJECTION_CANDIDATE_V1
  if route = '/rpc/miauboxd_miauyomi_read_link_v1' then
    if auth.uid() is not null and auth.jwt()->>'role' = 'authenticated'
       and auth.jwt()->>'client_id' is not null
       and current_setting('request.method', true) = 'POST'
       and miau_oauth_private.app_allowed('miauyomi') then
      return;
    end if;
    raise insufficient_privilege using message = 'Monitor permission denied';
  end if;

 -- MIAUBOXD_MIAUYOMI_HISTORY_CANDIDATE_V1
 if route in ('/rpc/miauboxd_miauyomi_history_v1','/rpc/miauboxd_miauyomi_work_consent_v1','/rpc/miauboxd_miauyomi_diary_v1') then
   if auth.uid() is not null and auth.jwt()->>'role'='authenticated'
      and auth.jwt()->>'client_id' is not null
      and current_setting('request.method',true)='POST'
      and miau_oauth_private.app_allowed('miauboxd') then return; end if;
   raise insufficient_privilege using message='Monitor permission denied';
 end if;
 
 -- MIAUBOXD_MIAUYOMI_CATALOG_UPGRADE_V1
 if route in ('/rpc/miauboxd_miauyomi_chapters_v1','/rpc/miauboxd_miauyomi_chapters_v2') then
   if auth.uid() is not null and auth.jwt()->>'role'='authenticated'
      and auth.jwt()->>'client_id' is not null
      and current_setting('request.method',true)='POST'
      and miau_oauth_private.app_allowed('miauboxd') then return; end if;
   raise insufficient_privilege using message='Monitor permission denied';
 end if;
 if route in ('/rpc/miauboxd_miauyomi_retire_link_v1','/rpc/miauboxd_miauyomi_catalog_state_v1','/rpc/miauboxd_miauyomi_catalog_begin_v1','/rpc/miauboxd_miauyomi_catalog_page_v1','/rpc/miauboxd_miauyomi_catalog_finalize_v1') then
   if auth.uid() is not null and auth.jwt()->>'role'='authenticated'
      and auth.jwt()->>'client_id' is not null
      and current_setting('request.method',true)='POST'
      and miau_oauth_private.app_allowed('miauyomi') then return; end if;
   raise insufficient_privilege using message='Monitor permission denied';
 end if;
 
 -- Lock before direct parent DML acquires a row lock, using the same owner fence.
 -- Keep app_allowed inside route and owner branches: service/anonymous requests
 -- must not plan a function that their role intentionally cannot execute.
 if route='/miau_backups' and current_setting('request.method',true) in ('POST','PATCH','PUT','DELETE') then
   if auth.uid() is not null then
     if miau_oauth_private.app_allowed('miauboxd') then
       perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,2587396104));
     end if;
   end if;
 end if;
 -- Native add: three exact routes only; never the Boxd writer or snapshot.
 if route in ('/rpc/miauboxd_miauyomi_verify_catalog_v1','/rpc/miauboxd_miauyomi_prepare_add_v1','/rpc/miauboxd_miauyomi_commit_add_v1') then
    if auth.uid() is not null and auth.jwt()->>'role'='authenticated'
       and auth.jwt()->>'client_id' is not null and auth.jwt()->>'session_id' is not null
       and current_setting('request.method',true)='POST' and miau_oauth_private.app_allowed('miauyomi') then return; end if;
    raise insufficient_privilege using message='Monitor permission denied';
 end if;

 if route in ('/rpc/miauboxd_books_prepare_native_removals_v1','/rpc/miauboxd_books_backup_upload_v61','/rpc/miauboxd_books_backup_delete_v61') then
    if auth.uid() is not null and auth.jwt()->>'role'='authenticated'
       and auth.jwt()->>'client_id' is not null and auth.jwt()->>'session_id' is not null
       and current_setting('request.method',true)='POST' and miau_oauth_private.app_allowed('miauboxd') then return; end if;
    raise insufficient_privilege using message='Monitor permission denied';
 end if;

 if route in ('/rpc/miauboxd_books_prepare_native_adoption_v1','/rpc/miauboxd_books_backup_upload_v62') then
   if auth.uid() is not null and auth.jwt()->>'role'='authenticated'
      and auth.jwt()->>'client_id' is not null and auth.jwt()->>'session_id' is not null
      and current_setting('request.method',true)='POST' and miau_oauth_private.app_allowed('miauboxd') then return; end if;
   raise insufficient_privilege using message='Monitor permission denied';
 end if;
if auth.jwt()->>'client_id' is null then return; end if;
  if coalesce(route, '') = '/miaugic_victory_backups' and miau_oauth_private.app_allowed('miaugic') then
    return;
  end if;
  -- Miauyomi OAuth: release 2.0.1 library requests only; table RLS still applies.
  if ((route = '/miauyomi_library_sync' and current_setting('request.method', true) = 'GET')
      or (route = '/rpc/miauyomi_save_library' and current_setting('request.method', true) = 'POST'))
     and miau_oauth_private.app_allowed('miauyomi') then
    return;
  end if;
  -- Exact routes used by Miau Treino; ownership/membership checks remain in place.
  if miau_oauth_private.app_allowed('miau-treino') and
      coalesce(route, '') in (
        '/rpc/gymiau_list_notices',
        '/rpc/gymiau_set_android_push',
        '/rpc/gymiau_read_notice',
        '/rpc/gymiau_post_interaction',
        '/miau_backups',
        '/rpc/gymiau_action',
        '/rpc/gymiau_group_view',
        '/rpc/gymiau_group_ranking',
        '/rpc/gymiau_post_action',
        '/rpc/gymiau_group_feed',
        '/rpc/gymiau_moderate_post',
        '/rpc/gymiau_banner_action',
        '/rpc/gymiau_fitness_action'
      ) then
    return;
  end if;

  -- MIAUBOXD_FRIEND_ACTIVITY_OAUTH_SCOPE_V1
  if (
    (route = '/miauboxd_android_push_devices' and current_setting('request.method', true) in ('POST','DELETE'))
    or (current_setting('request.method', true) = 'POST' and route in (
      '/rpc/miauboxd_friendship_status',
      '/rpc/miauboxd_friendship_change',
      '/rpc/miauboxd_my_friends',
      '/rpc/miauboxd_friendship_inbox',
      '/rpc/miauboxd_friend_feed_v1',
      '/rpc/miauboxd_social_feed_v2',
      -- MIAUBOXD_JUNTOS_OAUTH_SCOPE_V1
      '/rpc/miauboxd_friends_work_list',
      '/rpc/miauboxd_friends_work_invited',
      '/rpc/miauboxd_friends_work_invite',
      '/rpc/miauboxd_friends_work_respond',
      '/rpc/miauboxd_friends_work_progress',
      '/rpc/miauboxd_friends_work_auto_progress'
    ))
  ) and miau_oauth_private.app_allowed('miauboxd') then
    return;
  end if;

  -- MIAUBOXD_CURRENT_ROUTES_OAUTH_SCOPE_V1
  if (
    (current_setting('request.method', true) = 'GET' and route in (
      '/miauboxd_award_suggestions',
      '/miauboxd_friendships'
    )) or (current_setting('request.method', true) = 'POST'
      and route = '/rpc/miauboxd_welcome_suggestions')
  ) and miau_oauth_private.app_allowed('miauboxd') then
    return;
  end if;

  -- MIAUBOXD_PUBLIC_FEED_OAUTH_SCOPE_V1
  if current_setting('request.method', true) = 'POST'
    and route = '/rpc/miauboxd_public_feed_v1'
    and miau_oauth_private.app_allowed('miauboxd') then
    return;
  end if;


  -- MIAUBOXD_AWARD_BOOKS_SUPPLEMENT_OAUTH_SCOPE_V1
  if current_setting('request.method', true) = 'POST'
    and route in (
      '/rpc/miauboxd_award_start_books_supplement',
      '/rpc/miauboxd_award_open_books_supplement'
    )
    and miau_oauth_private.app_allowed('miauboxd') then
    return;
  end if;
  -- MIAUBOXD_AWARD_MODERATION_OAUTH_SCOPE_V1
  if current_setting('request.method', true) = 'POST'
    and route in (
      '/rpc/miauboxd_award_is_admin',
      '/rpc/miauboxd_award_pending_suggestions',
      '/rpc/miauboxd_award_moderate_suggestion'
    )
    and miau_oauth_private.app_allowed('miauboxd') then
    return;
  end if;
  if not miau_oauth_private.app_allowed('miauboxd') or
      coalesce(route, '') not in (
        '/miau_backups', '/rpc/miauboxd_books_backup_fetch', '/rpc/miauboxd_books_backup_upload',
        '/miauboxd_credential_backups',
        '/miauboxd_social_activity',
        '/miauboxd_social_activity_likes',
        '/miauboxd_social_activity_replies',
        '/miauboxd_social_blocks',
        '/miauboxd_social_follows',
        '/miauboxd_social_hidden_works',
        '/miauboxd_social_notifications',
        '/miauboxd_social_profiles',
        '/miauboxd_social_progress',
        '/miauboxd_social_replies',
        '/miauboxd_social_reports',
        '/miauboxd_social_review_likes',
        '/miauboxd_social_reviews',
        '/miauboxd_social_works', '/miauboxd_price_watches', '/miauboxd_price_notices',
        '/rpc/miau_backup_revision',
        '/rpc/miauboxd_social_activity_reactions',
        '/rpc/miauboxd_social_counts',
        '/rpc/miauboxd_social_library_summary',
        '/rpc/miauboxd_social_mark_notices_read',
        '/rpc/miauboxd_social_report',
        '/rpc/miauboxd_social_resolve_mention',
        '/rpc/miauboxd_social_review_reactions',
        '/rpc/miauboxd_social_review_summary', '/rpc/miauboxd_social_review_interaction_summary', '/rpc/miauboxd_social_review_interaction_summary_v2', '/miauboxd_community_posts', '/miauboxd_community_likes', '/miauboxd_community_replies', '/miauboxd_community_spoiler_flags', '/rpc/miauboxd_community_interaction_summary', '/rpc/miauboxd_community_reply_reactions', '/rpc/miauboxd_community_set_reply_like', '/rpc/miauboxd_inbox_status', '/rpc/miauboxd_weekly_digest_preference', '/rpc/miauboxd_weekly_digest_read',
        '/rpc/miauboxd_social_revision',
        '/rpc/miauboxd_social_send_activity_reply',
        '/rpc/miauboxd_social_send_review_reply',
        '/rpc/miauboxd_social_set_activity_like',
        '/rpc/miauboxd_social_set_review_like',
        '/rpc/miauboxd_social_sync_v5',
        '/rpc/miauboxd_social_withdraw_reviews', '/miauboxd_award_votes', '/rpc/miauboxd_award_cast_vote', '/rpc/miauboxd_award_suggest'
      ) then
    raise insufficient_privilege using message = 'OAuth app access not allowed';
  end if;
end
$function$
;
grant usage on schema auth,miau_oauth_private,storage to authenticated;
grant execute on function auth.jwt(),auth.uid(),miau_oauth_private.app_allowed(text),miau_oauth_private.pre_request() to authenticated;
create table public.miau_carro_backups(id int primary key,owner_id uuid);
create table public.miau_carro_shared(id int primary key,owner_id uuid);
create table public.miauyomi_library_sync(id int primary key,user_id uuid);
create table storage.objects(id int primary key);
create table storage.buckets(id int primary key);
insert into public.miau_carro_backups values(1,'00000000-0000-0000-0000-000000000001'),(2,'00000000-0000-0000-0000-000000000002');
insert into public.miau_carro_shared select * from public.miau_carro_backups;
insert into public.miauyomi_library_sync select * from public.miau_carro_backups;
insert into storage.objects values(1);insert into storage.buckets values(1);
alter table public.miau_carro_backups enable row level security;alter table public.miau_carro_shared enable row level security;alter table public.miauyomi_library_sync enable row level security;
alter table storage.objects enable row level security;alter table storage.buckets enable row level security;
create policy owned on public.miau_carro_backups to authenticated using(auth.uid()=owner_id) with check(auth.uid()=owner_id);
create policy owned on public.miau_carro_shared to authenticated using(auth.uid()=owner_id) with check(auth.uid()=owner_id);
create policy owned on public.miauyomi_library_sync to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy fixture on storage.objects to authenticated using(true) with check(true);
create policy fixture on storage.buckets to authenticated using(true) with check(true);
grant select,insert,update,delete on public.miau_carro_backups,public.miau_carro_shared,public.miauyomi_library_sync,storage.objects,storage.buckets to authenticated;

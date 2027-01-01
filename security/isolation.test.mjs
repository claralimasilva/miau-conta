import {PGlite} from '@electric-sql/pglite'; import fs from 'node:fs/promises'; import assert from 'node:assert/strict';
const db=new PGlite();const fixture=await fs.readFile('fixture.sql','utf8');const candidate=await fs.readFile('isolation.candidate.sql','utf8');await db.exec(fixture);
const one=async(sql,params=[])=>Object.values((await db.query(sql,params)).rows[0])[0];
const old=await one("select md5(pg_get_functiondef('miau_oauth_private.pre_request()'::regprocedure))");const oldApp=await one("select md5(pg_get_functiondef('miau_oauth_private.app_allowed(text)'::regprocedure))");
console.log('fixture gateway',old,'app',oldApp);
// Reproduce the old gap and the blocked legitimate Carro OAuth route before the fix.
await db.query("insert into auth.sessions values('00000000-0000-0000-0000-000000000099','00000000-0000-0000-0000-000000000001','54aff41f-2773-482a-a8e9-16d60c691287',null)");
await db.query("insert into auth.oauth_consents values('54aff41f-2773-482a-a8e9-16d60c691287','00000000-0000-0000-0000-000000000001',null)");
await db.query("select set_config('request.jwt.claims',$1,false),set_config('request.path','/miau_carro_backups',false),set_config('request.method','GET',false)",[JSON.stringify({sub:'00000000-0000-0000-0000-000000000001',role:'authenticated',is_anonymous:false,client_id:'54aff41f-2773-482a-a8e9-16d60c691287',session_id:'00000000-0000-0000-0000-000000000099'})]);
await db.exec('set role authenticated');
await assert.rejects(db.query('select miau_oauth_private.pre_request()'),e=>e.code==='42501');
assert.equal(Number(await one('select count(*) from public.miauyomi_library_sync')),1); // RLS alone before migration
await db.exec('reset role');await db.query("delete from auth.oauth_consents where client_id='54aff41f-2773-482a-a8e9-16d60c691287'");await db.query("delete from auth.sessions where id='00000000-0000-0000-0000-000000000099'");
await db.exec(candidate);let checks=2;const test=(got,expected)=>{assert.equal(got,expected);checks++};
const clients={carro:'54aff41f-2773-482a-a8e9-16d60c691287',yomi:'780bf5b0-7b6e-4b57-bd6a-20c3b1777bf9',viagens:'3bee197a-a755-40b8-aee8-c755012e040e',boxd:'47128ba6-85fd-4eae-b1b3-fba54ce7138a'};
const owner='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000002';
const sessions={carro:'00000000-0000-0000-0000-000000000011',yomi:'00000000-0000-0000-0000-000000000012',viagens:'00000000-0000-0000-0000-000000000013',boxd:'00000000-0000-0000-0000-000000000014'};
for(const app of Object.keys(clients)){await db.query('insert into auth.sessions values($1,$2,$3,null)',[sessions[app],owner,clients[app]]);await db.query('insert into auth.oauth_consents values($1,$2,null)',[clients[app],owner])}
async function as(app,path,method='GET',sub=owner){await db.exec('reset role');const claims={sub,role:'authenticated',is_anonymous:false,...(app==='legacy'?{}:{client_id:clients[app],session_id:sessions[app]})};await db.query("select set_config('request.jwt.claims',$1,false),set_config('request.path',$2,false),set_config('request.method',$3,false)",[JSON.stringify(claims),path,method]);await db.exec('set role authenticated');}
async function route(allowed){try{await db.query('select miau_oauth_private.pre_request()');test(true,allowed);}catch(e){if(allowed)throw e;test(e.code,'42501');}}
const count=async(t)=>Number(await one('select count(*) from '+t));
await as('carro','/miau_carro_backups'); await route(true);test(await count('public.miau_carro_backups'),1);test(await count('public.miauyomi_library_sync'),0);
await as('carro','/rpc/miau_carro_save_backup','POST');await route(true);await as('carro','/miau_carro_shared','PATCH');await route(true);
await as('carro','/miau_carro_backups','PATCH');await route(false);
await as('carro','/miauyomi_library_sync');await route(false);
await as('yomi','/miauyomi_library_sync');await route(true);test(await count('public.miauyomi_library_sync'),1);test(await count('public.miau_carro_backups'),0);
await as('yomi','/rpc/miauyomi_save_library','POST');await route(true);
await as('yomi','/miau_carro_shared');await route(false);test(await count('public.miau_carro_shared'),0);
await as('boxd','/miauboxd_social_activity');await route(true);test(await count('public.miau_carro_backups'),0);test(await count('public.miauyomi_library_sync'),0);
await as('legacy','/miau_carro_backups');await route(true);test(await count('public.miau_carro_backups'),1);test(await count('public.miauyomi_library_sync'),1);
await as('legacy','/rpc/viagens_cover_authorized','POST');test(await one('select public.viagens_cover_authorized()'),false);
await as('viagens','/rpc/viagens_cover_authorized','POST');await route(false);test(await one('select public.viagens_cover_authorized()'),false);
await db.exec('reset role');await db.query("update miau_oauth_private.clients set enabled=true where app_id='miau-viagens'");
await as('viagens','/rpc/viagens_cover_authorized','POST');await route(true);test(await one('select public.viagens_cover_authorized()'),true);
await as('viagens','/miau_carro_backups');await route(false);test(await count('public.miau_carro_backups'),0);await assert.rejects(db.query("insert into public.miau_carro_backups values(3,'00000000-0000-0000-0000-000000000001')"),e=>e.code==='42501');checks++;test((await db.query('delete from public.miau_carro_backups where id=1 returning id')).rows.length,0);test(await count('public.miauyomi_library_sync'),0);test(await count('storage.objects'),0);test(await count('storage.buckets'),0);
await as('viagens','/rpc/miauboxd_miauyomi_catalog_begin_v1','POST');await route(false);
await as('viagens','/rpc/viagens_cover_authorized','GET');await route(false);
await as('viagens','/rpc/viagens_cover_authorized','POST',other);await route(false);test(await one('select public.viagens_cover_authorized()'),false);
await db.exec('reset role');await db.query('update auth.oauth_consents set revoked_at=now() where client_id=$1',[clients.viagens]);
await as('viagens','/rpc/viagens_cover_authorized','POST');await route(false);test(await one('select public.viagens_cover_authorized()'),false);
await db.exec('reset role');await db.query('update auth.sessions set not_after=now()-interval \'1 second\' where oauth_client_id=$1',[clients.carro]);await as('carro','/miau_carro_backups');await route(false);test(await count('public.miau_carro_backups'),0);
await db.exec('reset role');test(await count('public.miau_carro_backups'),2);test(await count('public.miauyomi_library_sync'),2);test(await one("select has_function_privilege('anon','public.viagens_cover_authorized()','EXECUTE')"),false);test(await one("select has_function_privilege('authenticated','public.viagens_cover_authorized()','EXECUTE')"),true);
await assert.rejects(db.exec(candidate),/OAuth gateway changed/);checks++;await db.exec('rollback');test(await count('public.miau_carro_backups'),2);console.log(checks,'checks passed; data unchanged');await db.close();

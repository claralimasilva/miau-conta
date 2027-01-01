import { cpSync,existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const source = readFileSync(new URL('./portal.js', import.meta.url), 'utf8');
const origin = 'https://conta.example.test';

function harness({enabled = true, grants = [], revokeError = null, listError = null, authorizationId = '', consentEnabled = false, remediosEnabled = false, webClient = '', treinoWebEnabled = false, treinoAndroidEnabled = false, miaugicAndroidEnabled = false, miauyomiClient = '', carroClient = '', viagensClient = '', details = null, decision = null} = {}) {
  const elements = new Map();
  const calls = [];
  class Element {
    children = []; listeners = {}; textContent = ''; hidden = false; disabled = false;
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    addEventListener(event, handler) { this.listeners[event] = handler; }
    setAttribute() {}
  }
  const byId = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const auth = {
    getSession: async () => ({}),
    getUser: async () => ({data:{user:{id:'user-1',email:'a@example.test'}},error:null}),
    signOut: async () => { auth.getUser = async () => ({data:{user:null},error:null}); return {error:null}; },
    oauth:{
      getAuthorizationDetails: async id => { calls.push('details:'+id); return {data:details,error:null}; },
      approveAuthorization: async id => { calls.push('approve:'+id); return {data:decision,error:null}; },
      denyAuthorization: async id => { calls.push('deny:'+id); return {data:decision,error:null}; },
      listGrants: async () => ({data:grants,error:listError}),
      revokeGrant: async options => {
        calls.push(options.clientId);
        if (!revokeError) grants = grants.filter(g => g.client.id !== options.clientId);
        return {error:revokeError};
      }
    }
  };
  const context = {
    URL, URLSearchParams, Date,
    location:{origin,pathname:'/oauth/',protocol:'https:',search:authorizationId ? '?authorization_id='+authorizationId : '',assign:url=>calls.push(url)},
    document:{getElementById:byId,createElement:() => new Element(),querySelectorAll:() => []},
    window:{supabase:{createClient:() => ({auth})},confirm:() => true}
  };
  vm.runInNewContext(enabled ? source.replace("const trustedOrigin = '';", "const trustedOrigin = '"+origin+"';").replace('const consentEnabled = false;', 'const consentEnabled = '+consentEnabled+';').replace('const remediosEnabled = false;', 'const remediosEnabled = '+remediosEnabled+';').replace('const treinoWebEnabled = false;', 'const treinoWebEnabled = '+treinoWebEnabled+';').replace('const treinoAndroidEnabled = false;', 'const treinoAndroidEnabled = '+treinoAndroidEnabled+';').replace('const miaugicAndroidEnabled = false;', 'const miaugicAndroidEnabled = '+miaugicAndroidEnabled+';').replace("const miauyomiClient = '';", 'const miauyomiClient = '+JSON.stringify(miauyomiClient)+';').replace("const viagensClient = '';", 'const viagensClient = '+JSON.stringify(viagensClient)+';').replace("const carroClient = '';", 'const carroClient = '+JSON.stringify(carroClient)+';').replace("const miauboxdWebClient = '';", 'const miauboxdWebClient = '+JSON.stringify(webClient)+';') : source, context);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return {byId,calls,settle};
}
const grant = (id, name) => ({client:{id,name},scopes:['email'],granted_at:'2026-12-16T00:00:00Z'});

test('disabled deployment does not render account controls', async () => {
  const h = harness({enabled:false});
  await h.settle();
  assert.match(h.byId('status').textContent,/preparação/);
  assert.equal(h.calls.length,0);
});
test('lists real grants and revokes only the selected client', async () => {
  const h = harness({grants:[grant('one','Miauboxd'),grant('two','Miau Treino')]});
  await h.settle();
  const list = h.byId('grants');
  assert.equal(list.children.length,2);
  assert.equal(list.children[0].children[0].textContent,'Miauboxd');
  list.children[0].children[3].listeners.click();
  await h.settle();
  assert.deepEqual(h.calls,['one']);
  assert.equal(list.children.length,1);
  assert.equal(list.children[0].children[0].textContent,'Miau Treino');
  assert.match(h.byId('status').textContent,/revogado/);
});
test('failed revoke preserves authorization and shows error', async () => {
  const h = harness({grants:[grant('one','Miauboxd')],revokeError:new Error('denied')});
  await h.settle();
  h.byId('grants').children[0].children[3].listeners.click();
  await h.settle();
  assert.equal(h.byId('grants').children.length,1);
  assert.match(h.byId('grants-status').textContent,/Não foi possível revogar/);
});
test('failed list is distinguished from an empty authorization list', async () => {
  const h = harness({listError:new Error('network')});
  await h.settle();
  assert.match(h.byId('grants-status').textContent,/Não foi possível carregar/);
});
test('sign out clears visible grant data', async () => {
  const h = harness({grants:[grant('one','Miauboxd')]});
  await h.settle();
  h.byId('logout').listeners.click();
  await h.settle();
  assert.equal(h.byId('grants').children.length,0);
  assert.equal(h.byId('account').hidden,true);
});

const pilotClient = '47128ba6-85fd-4eae-b1b3-fba54ce7138a';
const pilotDetails = {authorization_id:'test-auth',user:{id:'user-1'},client:{id:pilotClient,name:'Miauboxd'},scope:'openid email profile'};
test('identity-only pilot never retrieves or approves an app authorization', async () => {
  const h=harness({authorizationId:'test-auth'});
  await h.settle();
  h.byId('approve').listeners.click();
  await h.settle();
  assert.deepEqual(h.calls,[]);
  assert.match(h.byId('status').textContent,/em validação/);
  assert.equal(h.byId('consent').hidden,true);
});
test('consent gate accepts only the registered pilot client', async () => {
  const h=harness({authorizationId:'test-auth',consentEnabled:true,details:pilotDetails,decision:{redirect_url:'https://miau-conta.vercel.app/callback/miauboxd?code=synthetic&state=synthetic'}});
  await h.settle();
  assert.equal(h.byId('consent').hidden,false);
  h.byId('approve').listeners.click();
  await h.settle();
  assert.deepEqual(h.calls,['details:test-auth','approve:test-auth','https://miau-conta.vercel.app/callback/miauboxd?code=synthetic&state=synthetic']);
});
test('rejects an unexpected authorization client or return target', async () => {
  const a=harness({authorizationId:'test-auth',consentEnabled:true,details:{...pilotDetails,client:{id:'another-app'}}});
  await a.settle();
  assert.match(a.byId('status').textContent,/Não foi possível concluir/);
  const b=harness({authorizationId:'test-auth',consentEnabled:true,details:{redirect_url:'https://evil.example.test/callback?code=synthetic'}});
  await b.settle();
  assert.deepEqual(b.calls,['details:test-auth']);
  assert.match(b.byId('status').textContent,/Não foi possível concluir/);
});

const remediosDetails = {...pilotDetails,client:{id:'f590cad9-3865-4b04-bd93-b539bae0d34f',name:'Miau Remédios'}};
const remediosReturn = 'https://miau-conta.vercel.app/callback/miau-remedios?code=synthetic&state=synthetic';
test('Remédios is denied by default, even when Miauboxd consent is enabled', async () => {
  const h = harness({authorizationId:'test-auth',consentEnabled:true,details:remediosDetails});
  await h.settle();
  h.byId('approve').listeners.click();
  await h.settle();
  assert.deepEqual(h.calls,['details:test-auth']);
  assert.match(h.byId('status').textContent,/Não foi possível concluir/);
});
test('Remédios uses only its registered return path when enabled', async () => {
  const h = harness({authorizationId:'test-auth',consentEnabled:true,remediosEnabled:true,details:remediosDetails,decision:{redirect_url:remediosReturn}});
  await h.settle();
  h.byId('approve').listeners.click();
  await h.settle();
  assert.deepEqual(h.calls,['details:test-auth','approve:test-auth',remediosReturn]);
  const wrong = harness({authorizationId:'test-auth',consentEnabled:true,remediosEnabled:true,details:remediosDetails,decision:{redirect_url:'https://miau-conta.vercel.app/callback/miauboxd?code=synthetic'}});
  await wrong.settle();
  wrong.byId('approve').listeners.click();
  await wrong.settle();
  assert.deepEqual(wrong.calls,['details:test-auth','approve:test-auth']);
  assert.match(wrong.byId('status').textContent,/Não foi possível concluir/);
});
test('disabled Remédios rejects even an automatic return', async () => {
  const h = harness({authorizationId:'test-auth',consentEnabled:true,details:{redirect_url:remediosReturn}});
  await h.settle();
  assert.deepEqual(h.calls,['details:test-auth']);
});

const webClient = '11111111-2222-4333-8444-555555555555';
const webDetails = {...pilotDetails,client:{id:webClient,name:'Miauboxd Web'}};
const webReturn = 'https://miauboxd.vercel.app/?code=synthetic&state=synthetic';
test('Miauboxd Web is denied by default and uses only its registered return URL when enabled', async () => {
  const disabled = harness({authorizationId:'test-auth',consentEnabled:true,details:{redirect_url:webReturn}});
  await disabled.settle();
  assert.deepEqual(disabled.calls,['details:test-auth']);
  const enabled = harness({authorizationId:'test-auth',consentEnabled:true,webClient,details:webDetails,decision:{redirect_url:webReturn}});
  await enabled.settle();
  enabled.byId('approve').listeners.click();
  await enabled.settle();
  assert.deepEqual(enabled.calls,['details:test-auth','approve:test-auth',webReturn]);
  const wrong = harness({authorizationId:'test-auth',consentEnabled:true,webClient,details:webDetails,decision:{redirect_url:'https://claralimasilva.github.io/other/?code=synthetic'}});
  await wrong.settle();
  wrong.byId('approve').listeners.click();
  await wrong.settle();
  assert.deepEqual(wrong.calls,['details:test-auth','approve:test-auth']);
});

const treinoDetails = {...pilotDetails,client:{id:'093ea7f5-4a7c-493a-9030-93d99788a374',name:'Miau Treino'}};
const treinoWeb = 'https://miau-treino.vercel.app/?code=synthetic&state=synthetic';
const treinoAndroid = 'https://miau-conta.vercel.app/callback/miau-treino?code=synthetic&state=synthetic';
test('Treino consent is disabled by default', async () => {
  const h=harness({authorizationId:'test-auth',consentEnabled:true,details:treinoDetails});
  await h.settle();
  h.byId('approve').listeners.click();
  await h.settle();
  assert.deepEqual(h.calls,['details:test-auth']);
});
test('Treino single client supports both exact callbacks', async () => {
  for (const redirect_url of [treinoWeb,treinoAndroid]) {
    const h=harness({authorizationId:'test-auth',consentEnabled:true,treinoWebEnabled:true,treinoAndroidEnabled:true,details:treinoDetails,decision:{redirect_url}});
    await h.settle();
    h.byId('approve').listeners.click();
    await h.settle();
    assert.deepEqual(h.calls,['details:test-auth','approve:test-auth',redirect_url]);
  }
});
test('Treino cannot return to another app or a disabled platform', async () => {
  for (const redirect_url of [treinoAndroid, 'https://miau-conta.vercel.app/callback/miauboxd?code=synthetic']) {
    const h=harness({authorizationId:'test-auth',consentEnabled:true,treinoWebEnabled:true,details:treinoDetails,decision:{redirect_url}});
    await h.settle();
    h.byId('approve').listeners.click();
    await h.settle();
    assert.deepEqual(h.calls,['details:test-auth','approve:test-auth']);
    assert.match(h.byId('status').textContent,/Não foi possível concluir/);
  }
});

const miaugicDetails = {...pilotDetails,client:{id:'0b32242d-e75f-4542-b510-eb990b29db16',name:'Miaugic'}};
const miaugicReturn = 'https://miau-conta.vercel.app/callback/miaugic?code=synthetic&state=synthetic';
test('Miaugic requires its own flag and retains the production HTTPS callback', async () => {
  for (const miaugicAndroidEnabled of [false,true]) {
    const h=harness({authorizationId:'test-auth',consentEnabled:true,miaugicAndroidEnabled,details:miaugicDetails,decision:{redirect_url:miaugicReturn}});
    await h.settle();
    h.byId('approve').listeners.click();
    await h.settle();
    assert.deepEqual(h.calls,miaugicAndroidEnabled
      ? ['details:test-auth','approve:test-auth',miaugicReturn]
      : ['details:test-auth']);
  }
});
test('Miaugic rejects redirect lookalikes, another app, fragments and custom schemes', async () => {
  for (const redirect_url of [
    'http://miau-conta.vercel.app/callback/miaugic',
    'https://miau-conta.vercel.app.evil.test/callback/miaugic',
    'https://miau-conta.vercel.app/callback/miaugic/',
    'https://miau-conta.vercel.app/callback/miaugic.html',
    'https://miau-conta.vercel.app/callback/x/../miaugic?code=synthetic',
    'https://miau-conta.vercel.app:443/callback/miaugic?code=synthetic',
    'https://miau-conta.vercel.app/callback/miaugic#code=synthetic',
    'miaugic://callback/miaugic?code=synthetic',
    treinoAndroid,
  ]) {
    const h=harness({authorizationId:'test-auth',consentEnabled:true,miaugicAndroidEnabled:true,treinoAndroidEnabled:true,details:miaugicDetails,decision:{redirect_url}});
    await h.settle();
    h.byId('approve').listeners.click();
    await h.settle();
    assert.deepEqual(h.calls,['details:test-auth','approve:test-auth']);
  }
});
test('Miaugic flag does not change Treino client redirect allowlist', async () => {
  for (const redirect_url of [treinoAndroid,miaugicReturn]) {
    const h=harness({authorizationId:'test-auth',consentEnabled:true,miaugicAndroidEnabled:true,treinoAndroidEnabled:true,details:treinoDetails,decision:{redirect_url}});
    await h.settle();
    h.byId('approve').listeners.click();
    await h.settle();
    assert.deepEqual(h.calls,redirect_url===treinoAndroid?['details:test-auth','approve:test-auth',treinoAndroid]:['details:test-auth','approve:test-auth']);
  }
});

test('Miaugic build flags gate fallback, client and verified production association', t => {
  const temp=mkdtempSync(join(tmpdir(),'miau-bridge-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  for(const name of ['oauth','scripts','index.html','vercel.json']) cpSync(new URL('../'+name,import.meta.url),join(temp,name),{recursive:true});
  const mocked='fixture: no authentication or network';
  writeFileSync(join(temp,'fixture.mjs'),'globalThis.fetch=async()=>new Response('+JSON.stringify(mocked)+');');
  const script=join(temp,'scripts/build-portal.mjs');
  const run=(env={})=>spawnSync(process.execPath,['--import',pathToFileURL(join(temp,'fixture.mjs')).href,script],{cwd:temp,env,encoding:'utf8'});
  const dist=join(temp,'dist-conta');
  const entries=()=>JSON.parse(readFileSync(join(dist,'.well-known/assetlinks.json'),'utf8'));
  const client=()=>readFileSync(join(dist,'oauth/portal.js'),'utf8');
  const callback=join(dist,'callback/miaugic.html');
  assert.equal(run().status,0);
  assert.equal(existsSync(callback),false);
  assert.match(client(),/const miaugicAndroidEnabled = false;/);
  const unchanged=entries();
  assert.deepEqual(unchanged.map(i=>i.target.package_name),['com.clara.miauboxd']);
  const valid={
    MIAU_PORTAL_ENABLED:'true',
    MIAU_PORTAL_CONSENT_ENABLED:'true',
    MIAU_PORTAL_ORIGIN:'https://miau-conta.vercel.app',
    MIAU_PORTAL_SDK_SHA384:createHash('sha384').update(mocked).digest('base64'),
    MIAU_PORTAL_MIAUGIC_ANDROID_ENABLED:'true',
    MIAU_MIAUGIC_CERT_SHA256:Array(32).fill('ab').join(':'),
  };
  for(const bad of [
    {MIAU_PORTAL_ENABLED:'false'},
    {MIAU_PORTAL_CONSENT_ENABLED:'false'},
    {MIAU_MIAUGIC_CERT_SHA256:''},
    {MIAU_MIAUGIC_CERT_SHA256:'abc'},
    {MIAU_PORTAL_ORIGIN:'https://preview.example.test'},
  ]) assert.match(run({...valid,...bad}).stderr,/Miaugic Android requires/);
  const result=run(valid);
  assert.equal(result.status,0,result.stderr);
  assert.match(client(),/const miaugicAndroidEnabled = true;/);
  assert.deepEqual(entries(),[...unchanged,{
    relation:['delegate_permission/common.handle_all_urls'],
    target:{namespace:'android_app',package_name:'com.clara.miaugic.privatebeta',sha256_cert_fingerprints:[valid.MIAU_MIAUGIC_CERT_SHA256.toUpperCase()]},
  }]);
  assert.deepEqual(JSON.parse(readFileSync(join(temp,'vercel.json'),'utf8')).rewrites.filter(r=>r.destination.includes('miaugic')),[
    {source:'/callback/miaugic',destination:'/callback/miaugic.html'},
  ]);
  const fallback=readFileSync(callback,'utf8');
  assert.deepEqual([...fallback.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m=>m[1]),['/callback/clear.js']);
  assert.doesNotMatch(fallback,/href=|intent:|miaugic:\/\//i);
  const calls=[];
  vm.runInNewContext(readFileSync(join(dist,'callback/clear.js'),'utf8'),{
    location:{pathname:'/callback/miaugic',search:'?code=synthetic',hash:'#synthetic'},
    history:{replaceState:(...args)=>calls.push(args)},
  });
  assert.deepEqual(calls,[[null,'','/callback/miaugic']]);
});

const miauyomiClient = '9d49cd5a-45ce-4bb4-94cf-c20eac1566f8';
const miauyomiNative = 'app.clarals.mangaswipe.contamiau://auth/callback';
const miauyomiDetails = {...pilotDetails,client:{id:miauyomiClient,name:'Miauyomi'}};
test('Miauyomi forwards to a fixed manual HTTPS bridge for the shipped APK', async () => {
  const redirect_url = miauyomiNative + '?code=synthetic&state=synthetic';
  const h = harness({authorizationId:'test-auth',consentEnabled:true,miauyomiClient,details:miauyomiDetails,decision:{redirect_url}});
  await h.settle();
  h.byId('approve').listeners.click();
  await h.settle();
  assert.deepEqual(h.calls,['details:test-auth','approve:test-auth',origin+'/callback/miauyomi#state=synthetic&code=synthetic']);
});
test('Miauyomi fails closed without opt-in, on another client or duplicate state', async () => {
  for (const [client, details, query] of [
    ['',miauyomiDetails,'?code=synthetic&state=synthetic'],
    [miauyomiClient,pilotDetails,'?code=synthetic&state=synthetic'],
    [miauyomiClient,miauyomiDetails,'?code=synthetic&state=synthetic&state=duplicate'],
  ]) {
    const h=harness({authorizationId:'test-auth',consentEnabled:true,miauyomiClient:client,details,decision:{redirect_url:miauyomiNative+query}});
    await h.settle();
    h.byId('approve').listeners.click();
    await h.settle();
    assert.equal(h.calls.some(call=>call.includes('/callback/miauyomi')), false);
  }
});

test('Miauyomi bridge scrubs the URL and renders only the fixed native link', () => {
  const bridge = readFileSync(new URL('./miauyomi-return.js', import.meta.url),'utf8');
  for (const [hash, href] of [
    ['#state=fixture&code=fixture',miauyomiNative+'?state=fixture&code=fixture'],
    ['#state=fixture&code=fixture&code=duplicate',undefined],
  ]) {
    const link={hidden:true}, status={}, changes=[];
    vm.runInNewContext(bridge,{URLSearchParams,location:{origin:'https://miau-conta.vercel.app',hash},
      history:{replaceState:(...args)=>changes.push(args)},document:{getElementById:id=>id==='open'?link:status}});
    assert.equal(link.href,href);
    assert.equal(link.hidden,!href);
    assert.deepEqual(changes,[[null,'','/callback/miauyomi']]);
  }
});

test('already-authorized Android client returns through the same Miauyomi bridge', async () => {
  const redirect_url = miauyomiNative + '?code=synthetic&state=synthetic';
  const h=harness({authorizationId:'test-auth',consentEnabled:true,miauyomiClient,details:{redirect_url}});
  await h.settle();
  assert.deepEqual(h.calls,['details:test-auth',origin+'/callback/miauyomi#state=synthetic&code=synthetic']);
});

test('Carro remains disabled until its own public client is configured',async()=>{
  const id='9c000000-0000-4000-8000-000000000001';
  const details={...pilotDetails,client:{id,name:'Miau Carro'}};
  const target='https://miau-conta.vercel.app/callback/miau-carro?code=synthetic&state=synthetic';
  const disabled=harness({authorizationId:'test-auth',consentEnabled:true,details});
  await disabled.settle();
  assert.deepEqual(disabled.calls,['details:test-auth']);
  const enabled=harness({authorizationId:'test-auth',consentEnabled:true,carroClient:id,details,decision:{redirect_url:target}});
  await enabled.settle(); enabled.byId('approve').listeners.click(); await enabled.settle();
  assert.deepEqual(enabled.calls,['details:test-auth','approve:test-auth',target]);
  const wrong=harness({authorizationId:'test-auth',consentEnabled:true,carroClient:id,details,decision:{redirect_url:'https://miau-conta.vercel.app/callback/miauboxd?code=synthetic'}});
  await wrong.settle(); wrong.byId('approve').listeners.click(); await wrong.settle();
  assert.deepEqual(wrong.calls,['details:test-auth','approve:test-auth']);
});

test('Viagens remains disabled until its own public client is configured',async()=>{
  const id='9c000000-0000-4000-8000-000000000002';
  const details={...pilotDetails,client:{id,name:'Miau Viagens'}};
  const target='https://miau-conta.vercel.app/callback/miau-viagens?code=synthetic&state=synthetic';
  const disabled=harness({authorizationId:'test-auth',consentEnabled:true,details});
  await disabled.settle();
  assert.deepEqual(disabled.calls,['details:test-auth']);
  const enabled=harness({authorizationId:'test-auth',consentEnabled:true,viagensClient:id,details,decision:{redirect_url:target}});
  await enabled.settle(); enabled.byId('approve').listeners.click(); await enabled.settle();
  assert.deepEqual(enabled.calls,['details:test-auth','approve:test-auth',target]);
  const wrong=harness({authorizationId:'test-auth',consentEnabled:true,viagensClient:id,details,decision:{redirect_url:'https://miau-conta.vercel.app/callback/miauboxd?code=synthetic'}});
  await wrong.settle(); wrong.byId('approve').listeners.click(); await wrong.settle();
  assert.deepEqual(wrong.calls,['details:test-auth','approve:test-auth']);
});

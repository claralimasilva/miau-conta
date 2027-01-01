import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const source = readFileSync(new URL('./viagens-return.js', import.meta.url),'utf8');
const state = 'a'.repeat(43);
function run(search='', {hash='',origin='https://miau-conta.vercel.app',pathname='/callback/miau-viagens'}={}) {
  const status={textContent:'initial'}, button={hidden:true,removeAttribute(key){delete this[key];}};
  const clears=[], listeners=[];
  vm.runInNewContext(source, {location:{search,hash,origin,pathname}, history:{replaceState:(...args)=>clears.push(args)},
    document:{getElementById:id=>id==='status'?status:button}, URLSearchParams,
    window:{addEventListener:(event,fn)=>listeners.push({event,fn})}});
  return {status,button,clears,listeners};
}
test('valid authorization clears URL and enables only the exact package on user tap',()=>{
  const r=run('?state='+state+'&code=abc-123&unexpected=ignored');
  assert.deepEqual(r.clears,[[null,'','/callback/miau-viagens']]);
  assert.equal(r.button.hidden,false);
  assert.equal(r.button.href,'intent://miau-conta.vercel.app/callback/miau-viagens?state='+state+'&code=abc-123#Intent;scheme=https;package=br.com.miau.viagens;end');
  assert.equal(r.listeners[0].event,'pagehide');
  r.listeners[0].fn(); assert.equal(r.button.hidden,true); assert.equal(r.button.href,undefined);
});
test('denial returns only error and state',()=>{
  const r=run('?error=access_denied&state='+state);
  assert.equal(r.button.hidden,false);
  assert.match(r.button.href,/error=access_denied#Intent;scheme=https;package=br\.com\.miau\.viagens;end$/);
});
test('invalid, duplicated or injected parameters never open another destination',()=>{
  for(const query of ['', '?state=short&code=x', '?state='+state+'&code=x&code=y',
    '?state='+state+'&state='+state+'&code=x', '?state='+state+'&code=x%23Intent%3Bpackage%3Devil',
    '?state='+state+'&code=x&error=access_denied', '?state='+state+'&error=server_error',
    '?state='+state+'&code='+ 'x'.repeat(4097)]) {
    const r=run(query); assert.equal(r.button.hidden,true,query.slice(0,80)); assert.equal(r.button.href,undefined);
    if(query) assert.deepEqual(r.clears,[[null,'','/callback/miau-viagens']]);
  }
});
test('reject wrong origin, path and fragment',()=>{
  for(const options of [{origin:'https://evil.example'}, {pathname:'/callback/miauboxd'}, {hash:'#fragment'}]){
    const r=run('?state='+state+'&code=x',options);
    assert.equal(r.button.hidden,true); assert.equal(r.button.href,undefined);
  }
});

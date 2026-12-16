import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const script=readFileSync('dist-conta/email-return.js','utf8');
function returnPage(search='',hash='') {
  const elements=Object.fromEntries(['heading','message','symbol'].map(id=>[id,{textContent:''}]));
  const cleared=[];
  runInNewContext(script,{
    URLSearchParams,location:{search,hash,pathname:'/'},
    document:{getElementById:id=>elements[id]},
    history:{replaceState:(_state,_title,url)=>cleared.push(url)}
  });
  return {heading:elements.heading.textContent,message:elements.message.textContent,cleared};
}
test('confirmation retains legacy feedback and strips token',()=>{
  const r=returnPage('','#access_token=synthetic&type=signup');
  assert.equal(r.heading,'Confirmação recebida');
  assert.deepEqual(r.cleared,['/']);
});
test('recovery preserves instructions without changing password',()=>{
  const r=returnPage('?type=recovery&code=synthetic');
  assert.equal(r.heading,'Recuperação de senha');
  assert.match(r.message,/não altera sua senha/);
  assert.deepEqual(r.cleared,['/']);
});
test('invalid and expired links do not indicate success',()=>{
  const r=returnPage('?error=access_denied');
  assert.equal(r.heading,'Não foi possível concluir');
  assert.deepEqual(r.cleared,['/']);
});
test('direct landing leaves URL unchanged',()=>{
  assert.deepEqual(returnPage().cleared,[]);
});

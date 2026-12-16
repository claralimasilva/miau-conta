import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const source = readFileSync(new URL('./portal.js', import.meta.url), 'utf8');
const origin = 'https://conta.example.test';

function harness({enabled = true, grants = [], revokeError = null, listError = null} = {}) {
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
    location:{origin,pathname:'/oauth/',protocol:'https:',search:''},
    document:{getElementById:byId,createElement:() => new Element(),querySelectorAll:() => []},
    window:{supabase:{createClient:() => ({auth})},confirm:() => true}
  };
  vm.runInNewContext(enabled ? source.replace("const trustedOrigin = '';", "const trustedOrigin = '"+origin+"';") : source, context);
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

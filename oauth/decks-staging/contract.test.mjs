import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { registration, authorize, callback, verifyPkce } from './contract.mjs';

// Reserved fixture identifiers/hosts, never to be registered in a real OAuth project.
const config = {
  mode: 'fixture',
  portalOrigin: 'https://conta.example.test',
  issuerOrigin: 'https://issuer.example.test',
  chrome: {
    clientId: '10000000-0000-4000-8000-000000000001',
    redirectUri: 'https://chrome-client.example.test/oauth/callback',
  },
  obsidian: {
    clientId: '10000000-0000-4000-8000-000000000002',
    redirectUri: 'https://obsidian-client.example.test/oauth/callback',
  },
};
const registry = registration(config);
const verifier = 'a'.repeat(43);
const state = 'b'.repeat(43);
const digest = createHash('sha256').update(verifier).digest('base64url');
const session = {
  ownerId: '20000000-0000-4000-8000-000000000001',
  sessionId: '30000000-0000-4000-8000-000000000001',
  active: true, expiresAt: 300,
};
const request = (client = registry[0]) => ({
  clientId: client.clientId, redirectUri: client.redirectUri, responseType: 'code', scope: 'email',
  codeChallenge: digest, codeChallengeMethod: 'S256', state,
  ownerId: session.ownerId, sessionId: session.sessionId, expiresAt: 120,
});
const invalid = action => assert.throws(action, /invalid_decks_staging_contract/);

test('registration has two distinct public clients with exact fixture-only redirects', () => {
  assert.deepEqual(registry.map(x => [x.platform, x.type, x.pkce, x.scope]), [
    ['chrome', 'public', 'S256', 'email'], ['obsidian', 'public', 'S256', 'email'],
  ]);
  assert.equal(registry[0].redirectUri, config.chrome.redirectUri);
  assert.equal(registry[1].redirectUri, config.obsidian.redirectUri);
  for (const change of [
    { mode: 'production' },
    { issuerOrigin: 'https://gpdlrimrskohvgcanuod.supabase.co' },
    { portalOrigin: 'https://miau-conta.vercel.app' },
    { chrome: { ...config.chrome, clientSecret: 'not-allowed' } },
    { obsidian: { ...config.obsidian, clientId: config.chrome.clientId } },
    { obsidian: { ...config.obsidian, redirectUri: config.chrome.redirectUri } },
    { chrome: { ...config.chrome, redirectUri: 'https://chrome-client.example.test/oauth/*' } },
    { chrome: { ...config.chrome, redirectUri: config.chrome.redirectUri + '?state=wrong' } },
    { chrome: { ...config.chrome, redirectUri: 'https://chrome-client.example.test/oauth/%63allback' } },
    { chrome: { ...config.chrome, redirectUri: 'obsidian://unproven-callback' } },
  ]) invalid(() => registration({ ...config, ...change }));
});

test('verified authority binds each OAuth request to its own callback, account and session', () => {
  for (const client of registry) {
    const authorized = authorize(registry, request(client), session, 10);
    assert.equal(authorized.clientId, client.clientId);
    verifyPkce(authorized, verifier);
    invalid(() => verifyPkce(authorized, 'z'.repeat(43)));
    const url = client.redirectUri;
    assert.deepEqual(callback(authorized, url + '?code=synthetic&state=' + state, 20),
      { code: 'synthetic', state });
    assert.deepEqual(callback(authorized, url + '?error=access_denied&state=' + state, 20),
      { error: 'access_denied', state });
    for (const bad of [
      url + '?code=synthetic&state=wrong',
      url + '?code=synthetic&state=' + state + '&state=' + state,
      url + '?code=synthetic&code=second&state=' + state,
      url + '?code=synthetic&state=' + state + '#fragment',
      url + '/?code=synthetic&state=' + state,
      registry.find(other => other !== client).redirectUri + '?code=synthetic&state=' + state,
      url + '?code=synthetic&error=access_denied&state=' + state,
      url + '?code=synthetic&state=' + state + '&refresh_token=x',
    ]) invalid(() => callback(authorized, bad, 20));
    invalid(() => callback(authorized, url + '?code=synthetic&state=' + state, 120));
  }
  const r = request();
  for (const changed of [
    { redirectUri: registry[1].redirectUri },
    { clientId: registry[1].clientId },
    { codeChallengeMethod: 'plain' }, { scope: 'email decks' },
    { responseType: 'token' }, { state: '' }, { expiresAt: 10 },
  ]) invalid(() => authorize(registry, { ...r, ...changed }, session, 10));
  for (const changed of [
    { active: false }, { expiresAt: 10 },
    { ownerId: '20000000-0000-4000-8000-000000000002' },
    { sessionId: '30000000-0000-4000-8000-000000000002' },
  ]) invalid(() => authorize(registry, r, { ...session, ...changed }, 10));
});

// Independent synthetic issuer: it deliberately requires a live session and
// current grant for each simulated operation. This is not Supabase evidence.
test('synthetic issuer fixture binds single-use exchange and revocation to one client/session', () => {
  const active = new Map(registry.map(client => [client.clientId, true]));
  let current = { ...session };
  const codeBook = new Map();
  const issued = new Map();
  function issue(client, code) {
    const accepted = authorize(registry, request(client), current, 10);
    assert.equal(active.get(client.clientId), true);
    assert.equal(codeBook.has(code), false);
    codeBook.set(code, { accepted, used: false });
  }
  function redeem(code, client, redirectUri, suppliedVerifier, now) {
    const record = codeBook.get(code);
    if (!record || record.used || record.accepted.clientId !== client.clientId ||
        record.accepted.redirectUri !== redirectUri || active.get(client.clientId) !== true) {
      throw Error('fixture exchange rejected');
    }
    authorize(registry, record.accepted, current, now);
    verifyPkce(record.accepted, suppliedVerifier);
    record.used = true;
    const receipt = 'fixture-' + code;
    issued.set(receipt, record.accepted);
    return receipt;
  }
  function canUse(receipt) {
    const accepted = issued.get(receipt);
    return !!accepted && current.active && current.ownerId === accepted.ownerId &&
      current.sessionId === accepted.sessionId && active.get(accepted.clientId) === true;
  }
  const [chrome, obsidian] = registry;
  issue(chrome, 'first');
  issue(obsidian, 'second');
  assert.throws(() => redeem('first', obsidian, chrome.redirectUri, verifier, 20));
  assert.throws(() => redeem('first', chrome, obsidian.redirectUri, verifier, 20));
  assert.throws(() => redeem('first', chrome, chrome.redirectUri, 'x'.repeat(43), 20));
  const one = redeem('first', chrome, chrome.redirectUri, verifier, 20);
  const two = redeem('second', obsidian, obsidian.redirectUri, verifier, 20);
  assert.throws(() => redeem('first', chrome, chrome.redirectUri, verifier, 21));
  assert.equal(canUse(one), true);
  assert.equal(canUse(two), true);
  issue(chrome, 'pending');
  active.set(chrome.clientId, false);
  assert.equal(canUse(one), false);
  assert.equal(canUse(two), true);
  assert.throws(() => redeem('pending', chrome, chrome.redirectUri, verifier, 21));
  issue(obsidian, 'other-pending');
  // A different session cannot consume a code or keep using a previous grant.
  current = { ...session, sessionId: '30000000-0000-4000-8000-000000000002' };
  assert.equal(canUse(two), false);
  assert.throws(() => redeem('other-pending', obsidian, obsidian.redirectUri, verifier, 21));
});

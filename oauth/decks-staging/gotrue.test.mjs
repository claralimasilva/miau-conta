// Against fresh GoTrue only. No named remote service, redirect following or real account.
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const origin = 'http://127.0.0.1:9999';
const portal = 'http://127.0.0.1:9400/oauth/consent';
const secret = process.env.DECKS_DISPOSABLE_JWT_SECRET;
assert.match(secret ?? '', /^[0-9a-f]{64}$/);
assert.equal(process.env.GITHUB_ACTIONS, 'true');
const enc = data => Buffer.from(JSON.stringify(data)).toString('base64url');
const signed = payload => {
  const head = enc({ alg: 'HS256', typ: 'JWT' }) + '.' + enc(payload);
  return head + '.' + createHmac('sha256', secret).update(head).digest('base64url');
};
const now = () => Math.floor(Date.now() / 1000);
const admin = signed({ role: 'service_role', iss: 'supabase', aud: 'authenticated', iat: now(), exp: now() + 600 });
const callbacks = [
  'http://127.0.0.1:9401/callback',
  'http://127.0.0.1:9402/callback',
];
const uuid = value => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value);
// GoTrue v2.200.0: crypto.SecureAlphanumeric(32), lowercase unpadded base32 (not a UUID).
const authorizationId = value => typeof value === 'string' && /^[a-z2-7]{32}$/.test(value);
const b64 = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('base64url');

async function call(route, { method = 'GET', bearer, json, form } = {}) {
  // Closed route list and fixed loopback origin; never follow provider callbacks.
  assert.match(route, /^\/(health|admin\/users|admin\/oauth\/clients|token|logout|oauth\/(authorize|token|userinfo|authorizations\/[a-z2-7]{32}(?:\/consent)?)|user\/oauth\/grants)(?:\?.*)?$/);
  const url = new URL(route, origin);
  assert.equal(url.origin, origin);
  const headers = {};
  if (bearer) headers.Authorization = 'Bearer ' + bearer;
  let body;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form !== undefined) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form);
  }
  const response = await fetch(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(10000) });
  const data = await response.json().catch(() => null);
  return { status: response.status, location: response.headers.get('location'), data };
}
function expectStatus(result, status, step) {
  // Do not print provider bodies, tokens, codes or headers in CI logs.
  assert.equal(result.status, status, step);
  return result.data;
}
function requireDenied(result, step) {
  assert.ok(result.status >= 400 && result.status < 500, step + ': expected 4xx, got ' + result.status);
  assert.equal(!!result.data?.access_token, false, step + ': no token issued');
}
function validClaims(token, owner, client) {
  const parts = token.split('.');
  assert.equal(parts.length, 3, 'signed JWT');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url'));
  assert.equal(header.alg, 'HS256', 'disposable issuer signing algorithm');
  const expected = createHmac('sha256', secret).update(parts[0] + '.' + parts[1]).digest();
  const actual = Buffer.from(parts[2], 'base64url');
  assert.ok(expected.length === actual.length && timingSafeEqual(expected, actual), 'JWT signature');
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url'));
  assert.equal(payload.sub === owner, true, 'verified subject');
  assert.equal(payload.client_id === client, true, 'verified client');
  assert.equal(payload.role === 'authenticated', true, 'authenticated role');
  assert.ok(uuid(payload.session_id) && payload.exp > now(), 'verified live token claims');
  return payload.session_id;
}

const health = expectStatus(await call('/health'), 200, 'GoTrue health');
assert.match(health.version, /^v?2\.200\.0$/, 'exact Auth version');
const clients = [];
for (let i = 0; i < 2; i++) {
  const data = expectStatus(await call('/admin/oauth/clients', { method: 'POST', bearer: admin, json: {
    client_name: i === 0 ? 'Disposable Decks Chromium' : 'Disposable Decks Obsidian',
    redirect_uris: [callbacks[i]], client_type: 'public', token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: 'email',
  } }), 201, 'public client registration');
  assert.ok(uuid(data.client_id), 'issuer-assigned client ID');
  assert.equal(data.client_type, 'public');
  assert.equal(data.token_endpoint_auth_method, 'none');
  assert.deepEqual(data.redirect_uris, [callbacks[i]]);
  assert.equal(!!data.client_secret, false, 'no secret for public client');
  clients.push({ id: data.client_id, redirect: callbacks[i] });
}
assert.ok(clients[0].id !== clients[1].id, 'separate registered clients');
const [chrome, obsidian] = clients;

const email = 'decks-fixture@example.test';
const pass = b64();
const user = expectStatus(await call('/admin/users', { method: 'POST', bearer: admin, json: {
  email, password: pass, email_confirm: true,
} }), 200, 'synthetic user creation');
assert.ok(uuid(user.id));
const portalSession = expectStatus(await call('/token?grant_type=password', { method: 'POST', json: {
  email, password: pass,
} }), 200, 'synthetic portal password login');
assert.ok(portalSession.access_token && portalSession.refresh_token);
const portalToken = portalSession.access_token;

function authorizeRoute(client, verifier, state, extra = {}) {
  return '/oauth/authorize?' + new URLSearchParams({
    response_type: 'code', client_id: client.id, redirect_uri: client.redirect, scope: 'email',
    code_challenge: digest(verifier), code_challenge_method: 'S256', state, ...extra,
  });
}
async function getCode(client) {
  const verifier = b64(), state = b64();
  const start = await call(authorizeRoute(client, verifier, state));
  assert.equal(start.status, 302, 'authorization starts with redirect');
  const page = new URL(start.location);
  assert.equal(page.origin + page.pathname, portal, 'exact disposable consent page');
  assert.equal(page.hash, '');
  const id = page.searchParams.get('authorization_id');
  assert.ok(authorizationId(id) && page.searchParams.getAll('authorization_id').length === 1);
  const details = expectStatus(await call('/oauth/authorizations/' + id, { bearer: portalToken }), 200,
    'authorization details');
  let returned = details.redirect_url;
  if (!returned) {
    assert.equal(details.authorization_id === id, true, 'same authorization');
    assert.equal(details.client.id === client.id, true, 'same client');
    assert.equal(details.user.id === user.id, true, 'same verified user');
    assert.equal(details.redirect_uri === client.redirect, true, 'same redirect');
    assert.equal(details.scope, 'email');
    const approved = expectStatus(await call('/oauth/authorizations/' + id + '/consent', {
      method: 'POST', bearer: portalToken, json: { action: 'approve' },
    }), 200, 'explicit consent');
    returned = approved.redirect_url;
  }
  assert.ok(typeof returned === 'string' && returned.startsWith(client.redirect + '?'), 'exact returned callback');
  const result = new URL(returned);
  assert.equal(result.origin + result.pathname === client.redirect, true);
  assert.equal(result.hash, '');
  assert.deepEqual([...result.searchParams.keys()].sort(), ['code', 'state']);
  assert.equal(result.searchParams.get('state') === state, true, 'state preserved');
  const code = result.searchParams.get('code');
  assert.ok(code, 'authorization code returned');
  return { code, verifier };
}
async function exchange(client, authorization, extra = {}) {
  return call('/oauth/token', { method: 'POST', form: {
    grant_type: 'authorization_code', client_id: client.id, redirect_uri: client.redirect,
    code: authorization.code, code_verifier: authorization.verifier, ...extra,
  } });
}
async function refresh(client, refreshToken) {
  return call('/oauth/token', { method: 'POST', form: {
    grant_type: 'refresh_token', client_id: client.id, refresh_token: refreshToken,
  } });
}
async function verifiedTokens(client, authorization) {
  const tokens = expectStatus(await exchange(client, authorization), 200, 'PKCE code exchange');
  assert.ok(tokens.access_token && tokens.refresh_token, 'access and refresh');
  assert.equal(tokens.token_type.toLowerCase(), 'bearer');
  const sessionId = validClaims(tokens.access_token, user.id, client.id);
  const info = expectStatus(await call('/oauth/userinfo', { bearer: tokens.access_token }), 200, 'OAuth UserInfo');
  assert.equal(info.sub === user.id && info.email === email && info.email_verified === true, true,
    'verified OAuth identity');
  return { ...tokens, sessionId };
}

// Registered URI belongs to exactly one client. The mismatched path may not
// reach the consent page or the wrong registered callback.
for (const uri of [obsidian.redirect, chrome.redirect + '/']) {
  const denied = await call(authorizeRoute(chrome, b64(), b64(), { redirect_uri: uri }));
  requireDenied(denied, 'unregistered redirect');
  assert.equal(denied.location, null, 'no redirect to unregistered URI');
}
const plain = await call(authorizeRoute(chrome, b64(), b64(), { code_challenge_method: 'plain' }));
if (plain.status >= 400) requireDenied(plain, 'plain PKCE rejected');
else {
  assert.equal(plain.status, 302, 'PKCE error redirect');
  const url = new URL(plain.location);
  assert.equal(url.origin + url.pathname === chrome.redirect, true, 'error only to registered redirect');
  assert.ok(url.searchParams.has('error') && !url.searchParams.has('code'), 'no plain PKCE code');
}
const candidate = await getCode(chrome);
requireDenied(await exchange(obsidian, candidate, { redirect_uri: chrome.redirect }), 'wrong OAuth client');
requireDenied(await exchange(chrome, candidate, { redirect_uri: obsidian.redirect }), 'wrong exchange redirect');
requireDenied(await exchange(chrome, candidate, { code_verifier: b64() }), 'wrong verifier');
await verifiedTokens(chrome, candidate);
requireDenied(await exchange(chrome, candidate), 'authorization code replay');

// New sessions for the revoke test, independent of any replay protection
// applied to the first session by the actual Auth server.
const one = await verifiedTokens(chrome, await getCode(chrome));
const two = await verifiedTokens(obsidian, await getCode(obsidian));
assert.ok(one.sessionId !== two.sessionId, 'distinct OAuth sessions');
const list = async () => expectStatus(await call('/user/oauth/grants', { bearer: portalToken }), 200, 'list grants')
  .map(grant => grant.client.id);
assert.ok((await list()).includes(chrome.id) && (await list()).includes(obsidian.id), 'both grants');
async function revoke(client) {
  expectStatus(await call('/user/oauth/grants?client_id=' + client.id, { method: 'DELETE', bearer: portalToken }),
    204, 'targeted grant revocation');
}
await revoke(chrome);
const remaining = await list();
assert.ok(!remaining.includes(chrome.id) && remaining.includes(obsidian.id), 'only requested grant removed');
requireDenied(await refresh(chrome, one.refresh_token), 'revoked refresh');
const surviving = expectStatus(await refresh(obsidian, two.refresh_token), 200, 'other client refresh survives');
assert.ok(surviving.refresh_token);
validClaims(surviving.access_token, user.id, obsidian.id);

// GoTrue's ordinary logout endpoint may forbid an OAuth client token.
// Measure the actual boundary; never assume an OAuth logout worked remotely.
const oauthLogout = await call('/logout?scope=local', { method: 'POST', bearer: surviving.access_token });
if (oauthLogout.status === 204) {
  requireDenied(await refresh(obsidian, surviving.refresh_token), 'OAuth local logout invalidates refresh');
  console.log('OAuth client local logout accepted; refresh rejected.');
} else {
  assert.ok([401, 403].includes(oauthLogout.status), 'expected OAuth logout restriction');
  console.log('OAuth client local logout restricted (HTTP ' + oauthLogout.status + '); portal revocation required.');
}
await revoke(obsidian);
requireDenied(await refresh(obsidian, surviving.refresh_token), 'Obsidian grant revoked');
assert.equal((await list()).length, 0, 'all fixture grants removed');
expectStatus(await call('/logout?scope=local', { method: 'POST', bearer: portalToken }), 204, 'portal local logout');
requireDenied(await call('/token?grant_type=refresh_token', { method: 'POST', json: {
  refresh_token: portalSession.refresh_token,
} }), 'portal refresh after logout');
console.log('Disposable GoTrue: two public clients, exact redirects, password+PKCE, JWT identity, replay and targeted revoke verified.');

// Local/disposable registration contract. Not a production OAuth implementation.
// No network, environment variables, real client IDs, secrets or deployment hooks.
import { createHash } from 'node:crypto';

const fail = () => { throw new Error('invalid_decks_staging_contract'); };
const fields = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const fixtureHost = host => host.endsWith('.example.test') && host !== 'example.test';
const uuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const token = (value, min, max) => typeof value === 'string' && value.length >= min &&
  value.length <= max && /^[A-Za-z0-9._~-]+$/.test(value);
const challenge = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

function fixtureUrl(raw, originOnly = false) {
  if (typeof raw !== 'string' || raw.includes('?') || raw.includes('#') || raw.includes('%')) fail();
  const url = new URL(raw);
  if (url.protocol !== 'https:' || !fixtureHost(url.hostname) || url.port ||
      url.username || url.password || url.search || url.hash) fail();
  if (originOnly ? raw !== url.origin :
    raw !== url.origin + url.pathname || !/^\/(?:[a-z0-9-]+\/)*[a-z0-9-]+$/.test(url.pathname)) fail();
  return url;
}

export function registration(config) {
  if (!fields(config, ['mode', 'portalOrigin', 'issuerOrigin', 'chrome', 'obsidian']) ||
      config.mode !== 'fixture') fail();
  const portal = fixtureUrl(config.portalOrigin, true);
  const issuer = fixtureUrl(config.issuerOrigin, true);
  if (portal.origin === issuer.origin) fail();
  const registrations = ['chrome', 'obsidian'].map(platform => {
    const entry = config[platform];
    if (!fields(entry, ['clientId', 'redirectUri']) || !uuid(entry.clientId)) fail();
    const callback = fixtureUrl(entry.redirectUri);
    if ([portal.origin, issuer.origin].includes(callback.origin)) fail();
    return Object.freeze({
      platform, clientId: entry.clientId, type: 'public', pkce: 'S256',
      redirectUri: entry.redirectUri, responseType: 'code', scope: 'email',
    });
  });
  if (registrations[0].clientId === registrations[1].clientId ||
      new URL(registrations[0].redirectUri).origin === new URL(registrations[1].redirectUri).origin) fail();
  return Object.freeze(registrations);
}

// These are normalized records obtained from a VERIFIED issuer in a future
// adapter, NOT fields that a webpage can assert as user/session authority.
export function authorize(registry, request, session, now) {
  if (!fields(request, ['clientId', 'redirectUri', 'responseType', 'scope', 'codeChallenge',
    'codeChallengeMethod', 'state', 'ownerId', 'sessionId', 'expiresAt']) ||
    !fields(session, ['ownerId', 'sessionId', 'active', 'expiresAt']) ||
    !registry.some(client => client.clientId === request.clientId && client.redirectUri === request.redirectUri) ||
    request.responseType !== 'code' || request.scope !== 'email' ||
    request.codeChallengeMethod !== 'S256' || !challenge(request.codeChallenge) ||
    !token(request.state, 32, 512) || !uuid(request.ownerId) || !uuid(request.sessionId) ||
    !Number.isSafeInteger(now) || !Number.isSafeInteger(request.expiresAt) ||
    !Number.isSafeInteger(session.expiresAt) || request.expiresAt <= now || request.expiresAt - now > 600 ||
    session.expiresAt <= now || !session.active || session.active !== true ||
    session.ownerId !== request.ownerId || session.sessionId !== request.sessionId) fail();
  return Object.freeze({ ...request });
}

export function callback(request, returned, now) {
  if (typeof returned !== 'string' || returned.includes('#') ||
      !returned.startsWith(request.redirectUri + '?') || !Number.isSafeInteger(now) || now >= request.expiresAt) fail();
  const url = new URL(returned);
  if (url.origin + url.pathname !== request.redirectUri || url.username || url.password) fail();
  const params = url.searchParams;
  const keys = [...params.keys()].sort().join(',');
  if (params.get('state') !== request.state) fail();
  if (keys === 'code,state' && token(params.get('code'), 1, 4096)) {
    return Object.freeze({ code: params.get('code'), state: request.state });
  }
  if (keys === 'error,state' && params.get('error') === 'access_denied') {
    return Object.freeze({ error: 'access_denied', state: request.state });
  }
  fail();
}

export function verifyPkce(request, verifier) {
  if (!token(verifier, 43, 128) || !challenge(request.codeChallenge) ||
      createHash('sha256').update(verifier).digest('base64url') !== request.codeChallenge) fail();
}

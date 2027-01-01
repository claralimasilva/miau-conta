'use strict';
(() => {
  // Keep only the exact return in memory, never in the address bar or storage.
  const query = location.search, fragment = location.hash;
  if (query || fragment) history.replaceState(null, '', location.pathname);
  const status = document.getElementById('status');
  const button = document.getElementById('open-app');
  if (location.origin !== 'https://miau-conta.vercel.app' ||
      location.pathname !== '/callback/miau-viagens' || fragment || !query) return;
  const params = new URLSearchParams(query);
  const only = key => params.getAll(key).length === 1 ? params.get(key) : '';
  const state = only('state'), code = only('code'), error = only('error');
  // The production APK generates a 32-byte base64url state and keeps the
  // PKCE verifier on the device. It independently validates the callback.
  const validState = typeof state === 'string' && /^[A-Za-z0-9_-]{43}$/.test(state);
  const validCode = typeof code === 'string' && code.length <= 4096 && /^[A-Za-z0-9._~-]+$/.test(code);
  if (!validState || (params.has('error')
      ? error !== 'access_denied' || params.has('code')
      : !validCode)) return;
  const safe = new URLSearchParams(error ? {state, error} : {state, code});
  // Fixed HTTPS destination and Android package, with a user gesture.
  button.href = 'intent://miau-conta.vercel.app/callback/miau-viagens?' +
    safe.toString() + '#Intent;scheme=https;package=br.com.miau.viagens;end';
  status.textContent = error ? 'O acesso foi cancelado. Volte ao aplicativo.'
    : 'A autorização chegou. Toque abaixo para concluir no aplicativo.';
  button.hidden = false;
  window.addEventListener('pagehide', () => {
    button.removeAttribute('href');
    button.hidden = true;
  }, {once:true});
})();

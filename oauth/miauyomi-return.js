'use strict';
(() => {
  const fragment = location.hash.slice(1);
  history.replaceState(null, '', '/callback/miauyomi');
  const params = new URLSearchParams(fragment);
  const only = key => params.getAll(key).length === 1 ? params.get(key) : '';
  const state = only('state'), code = only('code'), error = only('error');
  const safe = (value, max) => value.length <= max && /^[A-Za-z0-9._~-]+$/.test(value);
  if (location.origin !== 'https://miau-conta.vercel.app' || !safe(state, 512) ||
      (error ? error !== 'access_denied' || params.has('code') : params.has('error') || !safe(code, 4096))) return;
  const link = document.getElementById('open');
  link.href = 'app.clarals.mangaswipe.contamiau://auth/callback?' + new URLSearchParams(error ? {state, error} : {state, code});
  link.hidden = false;
  document.getElementById('status').textContent = 'Toque abaixo para voltar ao Miauyomi.';
})();

'use strict';
const params = new URLSearchParams(location.search);
const target = document.getElementById('target');
const message = document.getElementById('message');
const open = document.getElementById('open');
const browser = document.getElementById('browser');
const web = 'https://claralimasilva.github.io/Miauboxd/';
function showBrowser(values) {
  browser.href = web + '?' + new URLSearchParams(values).toString();
  browser.hidden = false;
}
const one = key => params.getAll(key).length === 1;
const username = params.get('u') || '';
const id = params.get('w') || '';
const kind = params.get('k') || '';
const title = (params.get('t') || '').trim();
const patterns = {
  series: /^(tmdb:tv:[0-9]{1,12}|imdb:tt[0-9]{1,12}|tvmaze:[0-9]{1,12})$/,
  film: /^(tmdb:movie:[0-9]{1,12}|imdb:tt[0-9]{1,12})$/,
  anime: /^(mal|anilist):[0-9]{1,12}$/,
  game: /^rawg:[0-9]{1,12}$/,
};
if (!location.hash && params.size === 1 && one('u') && /^[a-z0-9_]{3,24}$/.test(username)) {
  target.textContent = '@' + username;
  open.href = 'miauboxd://profile/' + username;
  showBrowser({u:username});
  open.hidden = false;
} else if (!location.hash && params.size === 3 && ['w','k','t'].every(one) &&
    Object.hasOwn(patterns, kind) && patterns[kind].test(id) && title &&
    [...title].length <= 160 && !/[\x00-\x1f\x7f]/.test(title)) {
  target.textContent = title;
  open.href = 'miauboxd://work?' + new URLSearchParams({w:id,k:kind,t:title}).toString();
  showBrowser({w:id,k:kind,t:title});
  open.hidden = false;
} else {
  message.textContent = 'Link inválido ou incompleto.';
}

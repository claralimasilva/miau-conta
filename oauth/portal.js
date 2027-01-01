'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const status = message => { byId('status').textContent = message; };
  // Deployment gate: set only after security review, using an isolated HTTPS origin.
  // Do not use a github.io origin shared with other project pages for production sessions.
  const trustedOrigin = '';
  const consentEnabled = false;
  const remediosEnabled = false;
  const miauboxdWebClient = '';
  const treinoWebEnabled = false;
  const treinoAndroidEnabled = false;
  const miaugicAndroidEnabled = false;
  const miauyomiClient = '';
  const viagensClient = '';
  const viagensReturn = 'https://miau-conta.vercel.app/callback/miau-viagens';
  const carroClient = '';
  const carroReturn = 'https://miau-conta.vercel.app/callback/miau-carro';
  const miauyomiReturn = 'app.clarals.mangaswipe.contamiau://auth/callback';
  const miaugicReturn = 'https://miau-conta.vercel.app/callback/miaugic';
  const treinoClient = '093ea7f5-4a7c-493a-9030-93d99788a374';
  const clients = new Map([
    ['47128ba6-85fd-4eae-b1b3-fba54ce7138a', ['https://miau-conta.vercel.app/callback/miauboxd']],
    ...(remediosEnabled ? [['f590cad9-3865-4b04-bd93-b539bae0d34f', ['https://miau-conta.vercel.app/callback/miau-remedios']]] : []),
    ...(miauboxdWebClient ? [[miauboxdWebClient, ['https://miauboxd.vercel.app/']]] : []),
    ...(miauyomiClient ? [[miauyomiClient, [miauyomiReturn]]] : []),
    ...(carroClient ? [[carroClient, [carroReturn]]] : []),
    ...(viagensClient ? [[viagensClient, [viagensReturn]]] : []),
    ...(miaugicAndroidEnabled ? [['0b32242d-e75f-4542-b510-eb990b29db16', [miaugicReturn]]] : []),
    ...(treinoWebEnabled || treinoAndroidEnabled ? [[treinoClient, [
      ...(treinoWebEnabled ? ['https://miau-treino.vercel.app/'] : []),
      ...(treinoAndroidEnabled ? ['https://miau-conta.vercel.app/callback/miau-treino'] : []),
    ]]] : []),
  ]);
  let approvedPaths = null;
  const project = 'https://gpdlrimrskohvgcanuod.supabase.co';
  const key = 'sb_publishable_s_rss8MaInl5RhnhbaltRQ_ey0oqBMM';
  const page = location.origin + location.pathname;
  if (!trustedOrigin || location.origin !== trustedOrigin || location.protocol !== 'https:') {
    status('O novo acesso central está em preparação. Continue usando seu aplicativo Miau.');
    return;
  }
  if (!window.supabase) {
    status('Não foi possível carregar a autenticação. Recarregue a página.');
    return;
  }
  const auth = window.supabase.createClient(project, key, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true,
      detectSessionInUrl: true, storageKey: 'miau-central-session-v1' }
  }).auth;
  const params = new URLSearchParams(location.search);
  const authorizationId = params.get('authorization_id');
  const callback = new URL(page);
  if (authorizationId) callback.searchParams.set('authorization_id', authorizationId);
  let busy = false, pendingEmail = '', lastSent = 0;
  function show(id) {
    for (const name of ['login','verification','consent','account']) byId(name).hidden = name !== id;
  }
  function redirect(result) {
    if (!result || typeof result.redirect_url !== 'string') throw Error('invalid_redirect');
    const raw = result.redirect_url;
    if (miauyomiClient && raw.startsWith(miauyomiReturn + '?')) {
      if ((approvedPaths !== null && !approvedPaths.includes(miauyomiReturn)) || raw.includes('#')) {
        throw Error('invalid_redirect');
      }
      const rawParams = new URLSearchParams(raw.slice(miauyomiReturn.length + 1));
      const only = key => rawParams.getAll(key).length === 1 ? rawParams.get(key) : '';
      const state = only('state'), code = only('code'), error = only('error');
      const safe = (value, max) => value.length <= max && /^[A-Za-z0-9._~-]+$/.test(value);
      if (!safe(state, 512) || (error ? error !== 'access_denied' || rawParams.has('code') :
          rawParams.has('error') || !safe(code, 4096))) throw Error('invalid_redirect');
      const fragment = new URLSearchParams(error ? {state, error} : {state, code});
      location.assign(location.origin + '/callback/miauyomi#' + fragment);
      return;
    }
    // Destination is returned by the Supabase authorization endpoint after client validation.
    const target = new URL(result.redirect_url);
    const destination = target.origin + target.pathname;
    if (target.protocol !== 'https:' ||
        ![...clients.values()].flat().includes(destination) ||
        (approvedPaths !== null && !approvedPaths.includes(destination)) ||
        target.username || target.password || target.hash) throw Error('invalid_redirect');
    if ([miaugicReturn,carroReturn,viagensReturn].includes(destination) &&
        (result.redirect_url.split('?')[0] !== destination || result.redirect_url.includes('#'))) {
      throw Error('invalid_redirect');
    }
    location.assign(target.href);
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    document.querySelectorAll('button').forEach(b => b.disabled = true);
    try { await action(); }
    catch (_) { status('Não foi possível concluir. Confira os dados ou tente novamente.'); }
    finally { busy = false; document.querySelectorAll('button').forEach(b => b.disabled = false); }
  }
  const scopeNames = {email:'E-mail', profile:'Perfil', openid:'Identidade', phone:'Telefone'};
  function clearGrants() {
    byId('grants').replaceChildren();
    byId('grants-status').textContent = '';
  }
  async function loadGrants() {
    clearGrants();
    byId('grants-status').textContent = 'Carregando aplicativos…';
    const {data, error} = await auth.oauth.listGrants();
    if (error || !Array.isArray(data)) {
      byId('grants-status').textContent = 'Não foi possível carregar os aplicativos. Tente atualizar.';
      return;
    }
    const rows = [];
    const seen = new Set();
    for (const grant of data) {
      // Shape from the pinned supabase-js 2.89.0 OAuthGrant type.
      const clientId = grant?.client?.id;
      if (typeof clientId !== 'string' || !clientId || seen.has(clientId)) continue;
      seen.add(clientId);
      const name = typeof grant.client.name === 'string' && grant.client.name
        ? grant.client.name : 'Aplicativo sem nome';
      const item = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = name;
      const scope = document.createElement('p');
      scope.className = 'muted';
      const scopes = Array.isArray(grant.scopes)
        ? grant.scopes.filter(s => typeof s === 'string').map(s => scopeNames[s] || s) : [];
      scope.textContent = 'Permissões: ' + (scopes.join(', ') || 'Não informadas');
      const date = document.createElement('p');
      date.className = 'muted';
      const granted = new Date(grant.granted_at);
      date.textContent = Number.isFinite(granted.getTime())
        ? 'Autorizado em ' + granted.toLocaleDateString('pt-BR') : 'Data não informada';
      const revoke = document.createElement('button');
      revoke.type = 'button';
      revoke.textContent = 'Revogar acesso';
      revoke.setAttribute('aria-label', 'Revogar acesso de ' + name);
      revoke.addEventListener('click', () => {
        if (busy || !window.confirm('Revogar o acesso de ' + name + '? Será necessário autorizar novamente. Seus backups permanecem na nuvem.')) return;
        run(async () => {
          const {error: revokeError} = await auth.oauth.revokeGrant({clientId});
          if (revokeError) {
            byId('grants-status').textContent = 'Não foi possível revogar. Tente novamente.';
            return;
          }
          await loadGrants();
          status('Acesso revogado. Tokens de acesso já emitidos podem continuar válidos até expirarem.');
        });
      });
      item.append(title, scope, date, revoke);
      rows.push(item);
    }
    byId('grants').replaceChildren(...rows);
    byId('grants-status').textContent = rows.length
      ? rows.length + ' aplicativo(s) autorizado(s).' : 'Nenhum aplicativo autorizado.';
  }
  async function render() {
    approvedPaths = null;
    clearGrants();
    const {data: {user}, error} = await auth.getUser();
    if (error && error.name !== 'AuthSessionMissingError') {
      status('Não foi possível verificar a sessão. Tente novamente.');
      show('login'); return;
    }
    if (!user) { show('login'); status('Entre ou crie sua Conta Miau.'); return; }
    byId('identity').textContent = user.email || 'Conta autenticada';
    if (!authorizationId) { show('account'); status('Você está na sua Conta Miau.'); await loadGrants(); return; }
    if (!consentEnabled) {
      show('account');
      status('Conta autenticada. A autorização de aplicativos está em validação.');
      await loadGrants();
      return;
    }
    const {data, error: detailsError} = await auth.oauth.getAuthorizationDetails(authorizationId);
    if (detailsError || !data) { show('account'); status('Solicitação inválida ou expirada. Volte ao aplicativo.'); await loadGrants(); return; }
    if (typeof data.redirect_url === 'string') { redirect(data); return; }
    if (data.authorization_id !== authorizationId || data.user?.id !== user.id ||
        !clients.has(data.client?.id)) throw Error('invalid_authorization');
    approvedPaths = clients.get(data.client.id);
    byId('client').textContent = (data.client?.name || 'Aplicativo') + ' solicita acesso à sua Conta Miau.';
    byId('redirect').textContent = typeof data.client?.uri === 'string' && data.client.uri ? 'Aplicativo: ' + data.client.uri : '';
    byId('scope').textContent = 'Permissões de identidade: ' + (data.scope || 'email') + '. Os dados dos apps seguem as políticas de acesso do servidor.';
    show('consent'); status('Conectada como ' + (user.email || 'Conta Miau') + '.');
  }
  function verification(email, sent) {
    pendingEmail = email; lastSent = sent ? Date.now() : 0;
    byId('password').value = ''; byId('otp').value = '';
    show('verification'); status('Confira seu e-mail para confirmar o cadastro.');
  }
  byId('form').addEventListener('submit', e => {
    e.preventDefault(); run(async () => {
      const email = byId('email').value.trim();
      const {error} = await auth.signInWithPassword({email, password:byId('password').value});
      if (error?.code === 'email_not_confirmed') { verification(email, false); return; }
      if (error) throw error;
      byId('password').value = ''; await render();
    });
  });
  byId('signup').addEventListener('click', () => {
    if (!byId('form').reportValidity()) return;
    run(async () => {
      const email = byId('email').value.trim(), password = byId('password').value;
      if (password.length < 8) { status('Use pelo menos 8 caracteres.'); return; }
      const {data, error} = await auth.signUp({email,password});
      if (error) throw error;
      if (data.session) { byId('password').value = ''; await render(); }
      else verification(email, true);
    });
  });
  byId('google').addEventListener('click', () => run(async () => {
    const {error} = await auth.signInWithOAuth({provider:'google',options:{redirectTo:callback.href,scopes:'openid email profile'}});
    if (error) throw error;
  }));
  byId('verification').addEventListener('submit', e => {
    e.preventDefault(); run(async () => {
      const {error} = await auth.verifyOtp({email:pendingEmail,token:byId('otp').value.trim(),type:'email'});
      if (error) { status('Código inválido ou expirado. Solicite outro.'); return; }
      byId('otp').value = ''; pendingEmail = ''; await render();
    });
  });
  byId('resend').addEventListener('click', () => run(async () => {
    if (Date.now()-lastSent < 60000) { status('Aguarde um minuto antes de reenviar.'); return; }
    const {error} = await auth.resend({email:pendingEmail,type:'signup'});
    if (error) throw error;
    lastSent = Date.now(); status('Novo código solicitado. Confira sua caixa de entrada.');
  }));
  byId('back').addEventListener('click', () => { pendingEmail = ''; byId('otp').value = ''; show('login'); status('Entre na sua conta.'); });
  for (const [id,method] of [['approve','approveAuthorization'],['deny','denyAuthorization']]) {
    byId(id).addEventListener('click', () => run(async () => {
      if (!authorizationId || !consentEnabled || approvedPaths === null) return;
      const {data,error} = await auth.oauth[method](authorizationId,{skipBrowserRedirect:true});
      if (error) throw error;
      redirect(data);
    }));
  }
  byId('refresh-grants').addEventListener('click', () => run(loadGrants));
  byId('logout').addEventListener('click', () => run(async () => {
    const {error} = await auth.signOut({scope:'local'});
    if (error) throw error;
    await render();
  }));
  run(async () => {
    // Wait for SDK initialization / PKCE callback before fetching the user.
    await auth.getSession();
    if (params.has('code') || params.has('error')) history.replaceState(null,'',callback.href);
    await render();
  });
})();

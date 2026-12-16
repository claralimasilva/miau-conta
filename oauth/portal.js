'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const status = message => { byId('status').textContent = message; };
  // Deployment gate: set only after security review, using an isolated HTTPS origin.
  // Do not use a github.io origin shared with other project pages for production sessions.
  const trustedOrigin = '';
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
    // Destination is returned by the Supabase authorization endpoint after client validation.
    const target = new URL(result.redirect_url);
    if (['javascript:', 'data:', 'file:', 'http:'].includes(target.protocol)) throw Error('invalid_redirect');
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
  async function render() {
    const {data: {user}, error} = await auth.getUser();
    if (error && error.name !== 'AuthSessionMissingError') {
      status('Não foi possível verificar a sessão. Tente novamente.');
      show('login'); return;
    }
    if (!user) { show('login'); status('Entre ou crie sua Conta Miau.'); return; }
    byId('identity').textContent = user.email || 'Conta autenticada';
    if (!authorizationId) { show('account'); status('Você está na sua Conta Miau.'); return; }
    const {data, error: detailsError} = await auth.oauth.getAuthorizationDetails(authorizationId);
    if (detailsError || !data) { show('account'); status('Solicitação inválida ou expirada. Volte ao aplicativo.'); return; }
    if (!('authorization_id' in data)) { redirect(data); return; }
    byId('client').textContent = (data.client?.name || 'Aplicativo') + ' solicita acesso à sua Conta Miau.';
    byId('redirect').textContent = 'Destino: ' + data.redirect_uri;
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
      if (!authorizationId) return;
      const {data,error} = await auth.oauth[method](authorizationId,{skipBrowserRedirect:true});
      if (error) throw error;
      redirect(data);
    }));
  }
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

# Batch 52 · Conta Miau 2.0 · Etapa 1

Portal central separado de index.html, que continua sendo a página de confirmação antiga.

## Antes de ativar
- Hospedar a página OAuth em uma origem HTTPS dedicada à Conta Miau. Páginas de projetos GitHub Pages do mesmo usuário compartilham uma origem e o armazenamento local; não usar essa origem compartilhada para sessões de produção.
- Substituir a origem vazia trustedOrigin em portal.js por essa origem após revisão. A página permanece desativada por padrão.
- Empacotar o SDK JS em versão exata e auditada com lockfile, ou validar integridade do bundle antes de ativar. Não publicar chaves secretas.
- Revisar RLS, funções RPC, Storage e Edge Functions para tokens com client_id. A auditoria inicial encontrou políticas sem client_id em miau_backups, miauboxd_credential_backups, tabelas sociais e storage.objects. Manter sessões tradicionais e restringir clientes OAuth por app. Não habilitar registro dinâmico.
- Verificar configuração de assinatura JWT antes de solicitar openid. Não rotacionar chaves sem testar compatibilidade.
- Registrar clientes públicos com PKCE e redirecionamentos exatos, depois implementar callbacks, troca e refresh de tokens nos apps.
- Validar o caminho de autorização em relação à Site URL existente e preservar a página de confirmação de e-mail.

## Google
No Google Cloud Console: configurar tela de consentimento, público e cliente OAuth do tipo Web.
Adicionar URI de redirecionamento autorizada:
https://gpdlrimrskohvgcanuod.supabase.co/auth/v1/callback

No Supabase: Authentication > Sign In / Providers > Google. Inserir Client ID e Client Secret somente no painel. Adicionar URL do portal dedicado aos Redirect URLs; preservar URLs existentes. Manter confirmação de e-mail e template com Token para cadastro tradicional. Testar conta nova e vinculação de conta existente com e-mail verificado.

OAuth Server: após revisão de segurança, Authentication > OAuth Server. Configurar Authorization Path compatível com Site URL e desativar registro dinâmico. Não habilitar ainda em produção.

## Testes de aceitação
- Login com senha, cadastro com código, erro de código, reenvio, Google PKCE e retorno.
- Conta existente mantém UUID e backups; login comum e recuperação nos apps não mudam.
- Solicitação OAuth expirada, autorização, recusa, consentimento já existente.
- Sessão de navegador reaproveitada entre apps; logout local; revogação por app.
- Cliente desconhecido e cliente de outro app não acessam backups, credenciais, funções ou Storage indevidos.
- Callback Android/web valida state e PKCE; refresh OAuth usa endpoint correto; logout não confunde sessão de navegador com a do app.
- Nenhum token em URL de log, analytics ou console. Não inserir segredos no GitHub.

Referências: https://supabase.com/docs/guides/auth/oauth-server/getting-started e https://supabase.com/docs/guides/auth/social-login/auth-google

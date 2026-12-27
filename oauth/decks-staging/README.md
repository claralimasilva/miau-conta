# Miau Decks · preparação isolada dos dois clientes Conta Miau

Este diretório não faz parte do build `scripts/build-portal.mjs`, da hospedagem
Vercel nem da página OAuth publicada. Não registra clientes, não usa um
projeto Supabase, não chama o emissor e não contém credenciais reais. Os
hosts de `*.example.test`, IDs e usuários do ensaio são reservados/sintéticos.
Não se deve registrá-los no Supabase. O candidato não altera a extensão,
o plugin, os dados locais nem ativa sincronização de decks.

## Cadastros a preparar em staging real

A fonte oficial `oauth/hosting.md` descreve o registro de clientes públicos
separados; `oauth/portal.js` mantém allowlist fechada e ainda não contém
os clientes Decks. O projeto e a CSP do portal existente apontam ao ambiente
publicado. Não foi identificado nos arquivos um projeto de staging verificado
e autorizado para este ensaio. Antes de cadastrar:

| Campo | Chromium/Brave | Obsidian |
| --- | --- | --- |
| Nome | Miau Decks Chromium | Miau Decks Obsidian |
| Tipo | Cliente público, sem segredo | Cliente público, sem segredo |
| Grant e proteção | Authorization Code + PKCE S256 obrigatório | Authorization Code + PKCE S256 obrigatório |
| ID de cliente | Atribuído pelo emissor de staging, exclusivo | Atribuído pelo emissor de staging, exclusivo |
| Redirect | URI exata gerada pelo mecanismo nativo e vinculada ao ID da extensão efetiva de staging | URI exata do callback nativo/bridge comprovado com o plugin de staging |
| Escopo inicial | `email` | `email` |
| Decks | Desativado | Desativado |

Os dois IDs e redirects reais ainda não foram comprovados. Não use clientes
Android/Web já registrados, nem ID inferido da loja, nem esquema Obsidian
inventado. Verifique o retorno real antes de inserir os redirects no
emissor. Sem wildcard, parâmetros de retorno fixos na URI base, fragmento
ou URI fornecida pelo usuário da extensão; não aceite certificados ou
IDs de outra configuração. Cliente público não carrega client_secret.

O ambiente gerenciado deve ter origem HTTPS exclusiva, emissor e conta
de staging confirmados; registrar os dois clientes pelo painel/serviço
autorizado, inicialmente com autorização desativada. Registrar também os
IDs no controle de cliente/app do backend, sem conceder acesso a dados.
Adicionar apenas o par cliente/redirect verificado ao allowlist do portal
de staging, com gate específico e SDK revisado. Não copiar a configuração
para produção. Preservar clientes e callbacks atuais.

## Ensaio local

`contract.mjs` valida a configuração de fixture explicitamente, sem aceitar
origens públicas ou uma escolha de URI em runtime. Modela os dados
normalizados de uma autorização e sessão **já verificadas pelo emissor**:
identidade e sessão ativas, cliente, redirect, response type, scope,
expiração, challenge S256 e state. Não é um parser de JWT, um registro
dinâmico OAuth, nem a API real do Supabase. O adapter futuro deve obter
essas identidades por chamadas autenticadas, nunca do corpo de um pedido
da página. O callback exige URI exata, state único e código ou cancelamento
sem campos extras. O cliente guarda o verifier e a tentativa em sua
autoridade única até consumo.

`node --test oauth/decks-staging/contract.test.mjs` cobre registro separado,
configuração inválida, redirecionamentos entre clientes, troca de
titular/sessão, validade, state duplicado, PKCE incorreto, troca de código
uma vez e revogação isolada. O servidor sintético valida grant e sessão
para cada uso; isso não comprova que o emissor real invalida tokens já
emitidos. O backend oficial deverá verificar autorização de cliente/sessão
em cada operação protegida e negar uso após revogação, mesmo que o access
token ainda não tenha expirado. O teste não usa conta, rede ou base real.

## Gate de staging nativo, antes de habilitar login

- Obter IDs públicos e redirects reais dos dois clientes de teste e
  confirmar que a allowlist não aceita o callback de um cliente para outro.
- Testar extensão Chromium/Brave com ID efetivo, callback nativo, CSP e
  permissões mínimas revisadas. Centralizar credenciais/operações no broker
  real do service worker; validar origem, documento/frame e runtime do
  remetente. Testar duas abas/janelas, cancelamento, refresh, logout,
  falha dupla do cofre e suspensão/reinício.
- Testar Obsidian com callback realmente entregue à tentativa ativa e
  autoridade única entre janelas; cofre seguro ou sessão efêmera. Repetir
  os testes de sessão, revoke e restart. Não restaurar sessão automaticamente
  quando não há prova durável ou do emissor.
- Usar exclusivamente contas descartáveis. Verificar código/state/PKCE,
  usuário errado, token expirado, cliente desconhecido, revogação e
  isolamento entre os dois clientes. Confirmar ausência de acessos
  a backups, biblioteca e chaves MYP/ReefAPI pelas duas sessões.
- Se todos os gates de autenticação passarem, pedir revisão específica
  para ativar login opcional. A sincronização exige outro gate (RPCs
  oficiais, consentimento, geração, CAS, outbox e armazenamento
  compartilhado); permanece OFF neste candidato.

Nenhum ID, callback ou staging real foi cadastrado a partir deste diretório.

## Ensaio adicional com GoTrue real (candidato de CI)

O workflow `.github/workflows/decks-oauth-disposable.yml` chama somente
`run-gotrue.sh` em runner Linux descartável. Usa `supabase/gotrue:v2.200.0`
(a versão publicada no [Compose oficial](https://github.com/supabase/supabase/blob/master/docker/docker-compose.yml))
e PostgreSQL 15 conforme o [ambiente dev da tag Auth v2.200.0](https://github.com/supabase/auth/blob/v2.200.0/docker-compose-dev.yml).
O Auth tem versão fixa por tag e o gate exige essa versão em `/health`;
as imagens não foram resolvidas a digest neste ambiente. O runner cria
segredos locais aleatórios, banco e rede interna, vincula Auth apenas
ao loopback do namespace isolado **sem publicar porta no host** e encerra os containers ao terminar. Não recebe secrets do
repositório, não usa URL de projeto hospedado, não segue redirects e não
reutiliza banco. O ensaio usa apenas escopo `email` (não pede ID token
OIDC com assinatura assimétrica).

O contrato de registro e autorização de código vem do
[OpenAPI da tag](https://github.com/supabase/auth/blob/v2.200.0/openapi.yaml)
e o roteamento de UserInfo e grants do
[código oficial Auth](https://github.com/supabase/auth/blob/v2.200.0/internal/api/api.go).
O gate registra clientes públicos via API admin da instância descartável
(com segredo de serviço apenas local e efêmero), usando IDs retornados pelo
emissor e dois callbacks loopback exatos. Cria um usuário sintético,
autentica senha e executa autorização, consentimento, PKCE, troca de código,
assinatura e claims JWT, UserInfo, tentativa de replay, mismatch de cliente,
redirect e verifier. Testa revogação de um grant sem revogar o outro e
rejeição de refresh após revogação/saída do portal.

O endpoint ordinário de logout pode restringir tokens OAuth de cliente:
o gate registra apenas o status observado, verifica a rejeição de refresh
se aceito ou usa revogação da conta do portal para garantir remoção do grant
se o servidor não autorizar. Isso não elimina a necessidade do logout
local seguro, da autoridade durável ou da verificação de consentimento em
operações protegidas; access tokens já emitidos podem continuar válidos
até expirar. Nenhuma emissão de token/autorização real de usuário é usada.

A primeira execução do candidato anterior não obteve resposta em `127.0.0.1:9999` no host. Essa falha não distingue processo Auth morto de problema de publicação da porta em rede interna. O runner atualizado consulta o health dentro do próprio container (com o wget já usado pelo Compose oficial), verifica o PID e executa o mesmo teste com o Node do runner no namespace de rede do Auth via `nsenter`. Em falha de startup, imprime estado/exit/OOM e somente logs iniciais limitados e redigidos antes de remover containers. Depois da primeira operação OAuth, não imprime logs de servidor. O teste OAuth e a configuração do emissor permanecem os mesmos.

O runner corrigido foi executado no HEAD `b7127f9d` e falhou no gate de PKCE
`plain` descrito abaixo. Os passos seguintes do teste ainda não foram
comprovados. Não é teste do portal publicado,
proxy gerenciado, callback nativo de Chromium/Obsidian, IPC real, RLS da
Conta Miau ou serviço de decks. O callback loopback é somente a prova do
servidor OAuth e não afirma um redirect nativo registrado. A autorização
de staging real, os clientes de loja/plugin e a sincronização seguem
bloqueados. Qualquer falha no runner deve ser reportada sem nova tentativa
automática.

## Bloqueio conhecido: PKCE `plain` no `/authorize`

**Requisito mantido:** o emissor deve rejeitar `code_challenge_method=plain`
já no `/oauth/authorize`, antes do consentimento e sem emitir código. Rejeitar
somente na emissão do token não atende a este gate.

O GoTrue v2.200.0 é incompatível com o requisito:
[`validatePKCEParams`](https://github.com/supabase/auth/blob/v2.200.0/internal/api/oauthserver/authorize.go#L478-L496)
aceita `S256` e `plain`, sem opção para restringir. A configuração hospedada
documentada também não oferece essa opção. O portal não consegue suprir a
falta: os detalhes da autorização não informam o método, e um consentimento
anterior pode aprovar o pedido já na consulta. O gate falha corretamente e
deve continuar vermelho; não remover nem relaxar a asserção.

A referência oficial é o
[PR supabase/auth#2669](https://github.com/supabase/auth/pull/2669), que rejeita
`plain` no `/authorize`. Em 27/12/2026 estava aberto, aguardando revisão. O
desbloqueio exige essa correção, ou equivalente oficial, em uma versão
publicada e presente no emissor de staging, com este gate aprovado nela.

### Custom Access Token Hook: não adotado

Um hook poderia negar tokens obtidos com `plain`, mas não será implementado:

- age na troca do código, depois do `/authorize`, e não cumpre o requisito;
- é global: roda em toda emissão e renovação de token do projeto. Erro, lentidão
  ou permissão incorreta pode interromper o login e a renovação de sessão dos
  demais Miau Apps, mesmo que a regra cite só os clientes Decks;
- pode substituir ou conflitar com um hook já configurado no projeto;
- não recebe o código nem o método PKCE. Teria de ler
  `auth.oauth_authorizations`, tabela interna que pode mudar entre versões;
- sem o código, a correlação por usuário e cliente permitiria que um pedido
  `plain` recente bloqueasse também um login S256 legítimo.

Login e sincronização do Miau Decks permanecem **desativados**. Nenhum cliente
hospedado deve ser cadastrado enquanto este bloqueio existir.

O `authorization_id` desta versão não é UUID: são 32 caracteres base32
minúsculos (`[a-z2-7]`), gerados por
[`SecureAlphanumeric(32)`](https://github.com/supabase/auth/blob/v2.200.0/internal/crypto/crypto.go#L170-L184).
O teste valida esse formato exato. IDs de cliente, usuário e sessão continuam
validados como UUID.

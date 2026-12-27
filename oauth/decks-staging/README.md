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

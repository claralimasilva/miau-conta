# Isolamento de OAuth: Viagens, Carro e Miauyomi

**Candidato para revisão, não executar automaticamente.** Nenhuma migração de produção aplicada. O cliente Viagens foi cadastrado como público, PKCE, retorno HTTPS exato e sem consentimentos ativos. O portal e o S3 permanecem desligados.

## Evidência e escopo

O Supabase já possui `miau_oauth_private.pre_request` configurado no autenticador, que nega rotas não aprovadas. Não substituir esse mecanismo: o hash da função e da política atual é conferido antes de modificar, e os demais ramos continuam intactos. Em leitura da configuração de 01/01/2027, as políticas de RLS de `miau_carro_backups`, `miau_carro_shared` e `miauyomi_library_sync` não verificavam a identidade do cliente OAuth; o Carro também não constava na lista central de clientes/rotas. Não foi demonstrado vazamento em produção. O candidato adiciona defesa em profundidade nas tabelas e permite somente GET/DELETE de backup, POST do RPC de salvamento, e GET/POST/PATCH/DELETE da tabela compartilhada para o cliente Carro autorizado. A integração nativa Boxd/Yomi continua com as verificações de sessão e de consentimento próprias. O Viagens, ainda desabilitado no registro, só pode consultar a prova booleana de sessão vigente; nenhum outro caminho PostgREST ou Storage.

## Validação e ativação

`cd security && npm ci --ignore-scripts --no-audit --no-fund && node isolation.test.mjs`. PGlite PostgreSQL 17, fixture fictícia, reprodução da falha anterior, 47 verificações de isolamento, sessão/consentimento, regressão de Carro/Yomi, legacy, regras de armazenamento e CAS de migração. O snapshot das funções contém apenas regras de roteamento e IDs públicos; nenhuma conta real, token, foto, segredo ou dado de produção. Os testes não equivalem a autorização OAuth real.

Antes de qualquer ativação: revalidar o hash, ACLs e dependências do servidor; executar testes de consentimento e revogação com duas contas de teste em ambiente autorizado; revisar Edge Functions existentes que possam aceitar tokens OAuth fora do PostgREST; validar o cliente real, login Google e retorno Android com assinatura permanente. A migração candidata só pode ser aplicada mediante autorização específica. A flag Viagens permanece false, sem geração de APK em PR. O Carro/Yomi não precisam de reinstalação para proteção do servidor, mas seu login, backup e integração devem ser retestados antes de concluir.

# Hospedagem isolada — Batch 52.8

## Vercel (ou host estático equivalente)
O projeto deve estar em uma conta pessoal/equipe autorizada da proprietária, com origem HTTPS exclusiva. Não reutilize claralimasilva.github.io: todas as páginas de projetos nessa origem compartilham armazenamento de navegador. Não é necessário comprar domínio se o host fornecer um subdomínio exclusivo.

Importe claralimasilva/miau-conta em https://vercel.com/new após revisar o PR. O vercel.json define build com Node, diretório dist-conta, CSP, no-store, no-referrer e proteção contra frames. O GitHub Pages original continua servindo a confirmação de e-mail.

O build inicia desabilitado. Antes de ativar, configure apenas na implantação de produção:
- MIAU_PORTAL_ENABLED=true (somente após aceite de segurança)
- MIAU_PORTAL_ORIGIN: origem HTTPS exata do projeto, sem caminho/barra final.
- MIAU_PORTAL_SDK_SHA384: digest SHA-384 em Base64 calculado sobre o bundle exato, após revisão independente da versão 2.89.0 e de suas dependências. Não preencher com valor arbitrário. O build verifica integridade e hospeda o SDK na própria origem, sem scripts remotos em runtime.

## Registro OAuth (Supabase)
A conexão disponível não oferece ferramenta para configurar OAuth Server ou registrar clientes. Não habilitar antes da validação integrada das políticas, funções e redirecionamentos. Depois:
1. Definir Site URL e Authorization Path conforme documentação, preservando URL de confirmação antiga e demais redirects autorizados.
2. Registrar um cliente público para Miauboxd Android, sem segredo, com PKCE obrigatório e HTTPS callback exclusivo. Não reutilizar o Google Client ID.
3. Publicar assetlinks.json com com.clara.miauboxd e fingerprint SHA-256 do certificado APK real; validar App Links no dispositivo. Registrar cliente web separado quando o port web estiver pronto.
4. Inserir o ID real no registro privado de clientes, inicialmente desabilitado. Testar o ambiente de staging antes de publicar.
5. Configurar MIAU_OAUTH_CLIENT_ID e MIAU_OAUTH_REDIRECT no build Android e MIAU_OAUTH_ANDROID_REDIRECT no bootstrap; habilitar somente após verificação final. Não guardar segredos no GitHub.

O projeto Vercel ainda não foi criado: a conta conectada apresentou uma equipe sem vínculo Miau confirmado. Não foi feita publicação nem alteração do Supabase em produção.

## Miau Remédios
Cliente público registrado: f590cad9-3865-4b04-bd93-b539bae0d34f, callback https://miau-conta.vercel.app/callback/miau-remedios. O portal preserva o gate geral e exige MIAU_PORTAL_REMEDIOS_ENABLED=true e MIAU_REMEDIOS_CERT_SHA256 (32 bytes hexadecimais separados por dois-pontos) para aceitar o novo cliente e publicar sua associação Android. O package é com.example.remedios_da_clara. Conferir SHA-256 do APK assinado real; não copiar o do Miauboxd. Deixar ambas as variáveis ausentes até validar isolamento, App Links e consentimento. Não habilitar por este PR.

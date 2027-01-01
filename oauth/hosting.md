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

## Miaugic Android
- Cliente público separado, sem segredo: `0b32242d-e75f-4542-b510-eb990b29db16`.
- Callback OAuth e Android App Link exatos: `https://miau-conta.vercel.app/callback/miaugic`, sem barra final ou wildcard. Exigir PKCE no app.
- Pacote da variante estável instalada: `com.clara.miaugic.privatebeta`. O manifesto Android deve restringir o App Link a HTTPS, host `miau-conta.vercel.app` e caminho exato `/callback/miaugic` com verificação automática.
- Só no ambiente **Production** do projeto Vercel: manter as variáveis gerais do portal e do consentimento já aprovadas, configurar `MIAU_PORTAL_MIAUGIC_ANDROID_ENABLED=true` e `MIAU_MIAUGIC_CERT_SHA256` com os 32 bytes hexadecimais do **certificado público do APK estável assinado**, separados por dois-pontos. Verificar o APK com `apksigner verify --print-certs` e conferir pacote/release; nunca usar uma chave de teste ou a assinatura de outro app.
- Sem esse gate o cliente, a página de retorno e a associação do Miaugic ficam desativados. O fallback limpo não troca nem repassa o código; abrir o app e reiniciar o login se o Android não entregar o App Link.
- Validar a associação e o login no Android real antes de distribuir. Este PR sozinho não altera Vercel, Supabase ou o APK.

### Miauyomi estável (Android 2.0.1+)

Confirme que o cliente OAuth **público** dedicado do Miauyomi no Supabase mantém exatamente `app.clarals.mangaswipe.contamiau://auth/callback` como redirect do APK estável e usa PKCE. Sem autorização separada, não altere clientes, não use wildcard e não inclua esquemas dev/beta. No ambiente **Production** da Vercel, configure `MIAU_MIAUYOMI_ANDROID_CLIENT_ID` com o mesmo identificador público do APK estável e `MIAU_PORTAL_MIAUYOMI_ANDROID_ENABLED=true`, mantendo o consentimento e a origem HTTPS de produção já aprovados. Nenhum segredo de cliente é usado.

O portal aceita o retorno exato do provedor, envia somente código e estado (ou cancelamento e estado) no fragmento da página HTTPS e limpa esse fragmento antes de oferecer **Abrir o Miauyomi**. O token é trocado dentro do app com o redirect nativo original, verificador PKCE e estado local; não registre a ponte HTTPS como redirect do cliente OAuth.

### Miau Carro Android

Registrar um cliente OAuth Server público exclusivo no projeto existente, com PKCE S256, authorization_code e refresh_token, callback HTTPS exato https://miau-conta.vercel.app/callback/miau-carro e sem segredo. Não reutilizar clientes existentes. O build só inclui o cliente, callback e associação Android se MIAU_PORTAL_CARRO_ANDROID_ENABLED=true e MIAU_CARRO_OAUTH_CLIENT_ID for um UUID exclusivo, com consentimento e origem de produção já aprovados. Fingerprint confirmado no feed da release oficial 0.4.11: ED:0B:B8:49:30:9E:95:CC:A0:DF:4C:C2:BA:F2:4A:3F:EF:55:A9:48:F3:07:FD:99:AA:4E:34:2D:ED:17:DB:A1, pacote br.com.miau.carro. Não habilitar enquanto o cliente não for registrado e o fluxo real validado. Configurar o mesmo ID público no build Android do Miau Carro e verificar App Links em aparelho físico.

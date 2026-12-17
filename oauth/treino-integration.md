# Integração Miau Treino

Cliente público único: 093ea7f5-4a7c-493a-9030-93d99788a374.

- `MIAU_PORTAL_TREINO_WEB_ENABLED=true`: habilita exclusivamente o retorno https://miau-treino.vercel.app/ após aprovação das regras de acesso.
- `MIAU_PORTAL_TREINO_ANDROID_ENABLED=true`: habilita exclusivamente https://miau-conta.vercel.app/callback/miau-treino; requer `MIAU_TREINO_CERT_SHA256` com impressão digital do certificado APK publicado, validada independentemente.
- Ambas dependem do consentimento global já configurado. Por padrão, as duas ficam desligadas. Não alterar as configurações dos demais aplicativos.
- Antes da publicação: testar App Links em aparelho, confirmar isolamento dos dados e fluxo OAuth completo. O cliente compartilhado não autoriza acesso a dados dos demais apps.

import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const output = resolve('dist-conta');
const enabled = process.env.MIAU_PORTAL_ENABLED === 'true';
const consentEnabled = enabled && process.env.MIAU_PORTAL_CONSENT_ENABLED === 'true';
const remediosRequested = process.env.MIAU_PORTAL_REMEDIOS_ENABLED === 'true';
const remediosFingerprint = (process.env.MIAU_REMEDIOS_CERT_SHA256 ?? '').toUpperCase();
const remediosEnabled = consentEnabled && remediosRequested;
const treinoWebRequested = process.env.MIAU_PORTAL_TREINO_WEB_ENABLED === 'true';
const treinoAndroidRequested = process.env.MIAU_PORTAL_TREINO_ANDROID_ENABLED === 'true';
const treinoFingerprint = (process.env.MIAU_TREINO_CERT_SHA256 ?? '').toUpperCase();
if (treinoWebRequested && !consentEnabled) throw new Error('Treino Web requires approved consent');
if (treinoAndroidRequested && (!consentEnabled || !/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(treinoFingerprint))) {
  throw new Error('Treino Android requires approved consent and verified signing certificate');
}
const miaugicAndroidRequested = process.env.MIAU_PORTAL_MIAUGIC_ANDROID_ENABLED === 'true';
const miaugicFingerprint = (process.env.MIAU_MIAUGIC_CERT_SHA256 ?? '').toUpperCase();
if (miaugicAndroidRequested && (!consentEnabled ||
    process.env.MIAU_PORTAL_ORIGIN !== 'https://miau-conta.vercel.app' ||
    !/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(miaugicFingerprint))) {
  throw new Error('Miaugic Android requires approved consent, its exact production origin and verified signing certificate');
}
const miauyomiRequested = process.env.MIAU_PORTAL_MIAUYOMI_ANDROID_ENABLED === 'true';
const miauyomiClient = (process.env.MIAU_MIAUYOMI_ANDROID_CLIENT_ID ?? '').toLowerCase();
const knownClients = ['47128ba6-85fd-4eae-b1b3-fba54ce7138a','f590cad9-3865-4b04-bd93-b539bae0d34f','093ea7f5-4a7c-493a-9030-93d99788a374','0b32242d-e75f-4542-b510-eb990b29db16',(process.env.MIAU_MIAUBOXD_WEB_CLIENT_ID ?? '').toLowerCase()];
if (miauyomiRequested && (!consentEnabled || process.env.MIAU_PORTAL_ORIGIN !== 'https://miau-conta.vercel.app' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(miauyomiClient) || knownClients.includes(miauyomiClient))) {
  throw new Error('Miauyomi requires approved production consent and a separate public client');
}
const carroRequested = process.env.MIAU_PORTAL_CARRO_ANDROID_ENABLED === 'true';
const carroClient = (process.env.MIAU_CARRO_OAUTH_CLIENT_ID ?? '').toLowerCase();
const carroFingerprint = 'ED:0B:B8:49:30:9E:95:CC:A0:DF:4C:C2:BA:F2:4A:3F:EF:55:A9:48:F3:07:FD:99:AA:4E:34:2D:ED:17:DB:A1';
if (carroRequested && (!consentEnabled || process.env.MIAU_PORTAL_ORIGIN !== 'https://miau-conta.vercel.app' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(carroClient) ||
    [...knownClients,miauyomiClient].includes(carroClient))) {
  throw new Error('Miau Carro requires approved production consent and a separate public client');
}
const viagensRequested = process.env.MIAU_PORTAL_VIAGENS_ANDROID_ENABLED === 'true';
const viagensClient = (process.env.MIAU_VIAGENS_OAUTH_CLIENT_ID ?? '').toLowerCase();
const viagensFingerprint = '35:48:D0:D1:9F:A7:E1:06:1F:EB:70:02:81:D8:D9:6D:8B:2F:C2:53:D8:FB:FA:65:A8:4D:2C:DC:F0:C2:83:4E';
if (viagensRequested && (!consentEnabled || process.env.MIAU_PORTAL_ORIGIN !== 'https://miau-conta.vercel.app' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(viagensClient) ||
    [...knownClients,miauyomiClient,carroClient].includes(viagensClient))) {
  throw new Error('Miau Viagens requires approved production consent and a separate public client');
}
const webRequested = process.env.MIAU_PORTAL_MIAUBOXD_WEB_ENABLED === 'true';
const webClient = process.env.MIAU_MIAUBOXD_WEB_CLIENT_ID ?? '';
if (webRequested && (!consentEnabled || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(webClient) || ['47128ba6-85fd-4eae-b1b3-fba54ce7138a','f590cad9-3865-4b04-bd93-b539bae0d34f','093ea7f5-4a7c-493a-9030-93d99788a374','0b32242d-e75f-4542-b510-eb990b29db16'].includes(webClient.toLowerCase()))) {
  throw new Error('Miauboxd Web requires approved consent and a separate public client');
}
if (remediosRequested && (!consentEnabled || !/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(remediosFingerprint))) {
  throw new Error('Remédios requires approved consent and verified signing certificate');
}
const sdkUrl = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/dist/umd/supabase.js';
const configuredOrigin = process.env.MIAU_PORTAL_ORIGIN ?? '';
const approvedDigest = process.env.MIAU_PORTAL_SDK_SHA384 ?? '';
let origin = '';
let sdk = null;
if (enabled) {
  const parsed = new URL(configuredOrigin);
  if (parsed.protocol !== 'https:' || parsed.origin !== configuredOrigin ||
      parsed.hostname.endsWith('.github.io') || parsed.hostname === 'github.io') {
    throw new Error('A dedicated HTTPS origin is required');
  }
  if (!/^[A-Za-z0-9+/]{64}$/.test(approvedDigest)) {
    throw new Error('An independently reviewed SHA-384 SDK digest is required');
  }
  const result = await fetch(sdkUrl, { redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!result.ok) throw new Error('SDK download failed');
  sdk = Buffer.from(await result.arrayBuffer());
  if (sdk.length > 2_000_000 ||
      createHash('sha384').update(sdk).digest('base64') !== approvedDigest) {
    throw new Error('SDK integrity check failed');
  }
  origin = parsed.origin;
}
await rm(output, {recursive:true,force:true});
await mkdir(resolve(output,'oauth'),{recursive:true});
await mkdir(resolve(output,'.well-known'),{recursive:true});
await mkdir(resolve(output,'callback'),{recursive:true});
await mkdir(resolve(output,'miauboxd'),{recursive:true});
await writeFile(resolve(output,'miauboxd/abrir.html'), await readFile('oauth/miauboxd-share.html'));
await writeFile(resolve(output,'miauboxd/share.js'), await readFile('oauth/miauboxd-share.js'));
const assetlinks = JSON.parse(await readFile('oauth/assetlinks.json','utf8'));
if (remediosEnabled) assetlinks.push({
  relation: ['delegate_permission/common.handle_all_urls'],
  target: {
    namespace: 'android_app',
    package_name: 'com.example.remedios_da_clara',
    sha256_cert_fingerprints: [remediosFingerprint],
  },
});
if (treinoAndroidRequested) assetlinks.push({
  relation: ['delegate_permission/common.handle_all_urls'],
  target: {
    namespace: 'android_app',
    package_name: 'com.clara.miautreino',
    sha256_cert_fingerprints: [treinoFingerprint],
  },
});
if (miaugicAndroidRequested) assetlinks.push({
  relation: ['delegate_permission/common.handle_all_urls'],
  target: {
    namespace: 'android_app',
    package_name: 'com.clara.miaugic.privatebeta',
    sha256_cert_fingerprints: [miaugicFingerprint],
  },
});
if (carroRequested) assetlinks.push({
  relation:['delegate_permission/common.handle_all_urls'],
  target:{namespace:'android_app',package_name:'br.com.miau.carro',sha256_cert_fingerprints:[carroFingerprint]},
});
if (viagensRequested) assetlinks.push({
  relation:['delegate_permission/common.handle_all_urls'],
  target:{namespace:'android_app',package_name:'br.com.miau.viagens',sha256_cert_fingerprints:[viagensFingerprint]},
});
await writeFile(resolve(output,'.well-known/assetlinks.json'), JSON.stringify(assetlinks,null,2)+'\n');
await writeFile(resolve(output,'callback/miauboxd.html'), await readFile('oauth/android-return.html'));
await writeFile(resolve(output,'callback/miau-remedios.html'), await readFile('oauth/remedios-return.html'));
await writeFile(resolve(output,'callback/miau-treino.html'), await readFile('oauth/treino-return.html'));
if (miaugicAndroidRequested) await writeFile(resolve(output,'callback/miaugic.html'), await readFile('oauth/miaugic-return.html'));
if (carroRequested) {
  await writeFile(resolve(output,'callback/miau-carro.html'), await readFile('oauth/carro-return.html'));
  await writeFile(resolve(output,'callback/carro-return.js'), await readFile('oauth/carro-return.js'));
}
if (viagensRequested) {
  await writeFile(resolve(output,'callback/miau-viagens.html'), await readFile('oauth/viagens-return.html'));
  await writeFile(resolve(output,'callback/viagens-return.js'), await readFile('oauth/viagens-return.js'));
}
if (miauyomiRequested) {
  await writeFile(resolve(output,'callback/miauyomi.html'), await readFile('oauth/miauyomi-return.html'));
  await writeFile(resolve(output,'callback/miauyomi.js'), await readFile('oauth/miauyomi-return.js'));
}
await writeFile(resolve(output,'callback/clear.js'), await readFile('oauth/clear-callback.js'));
const html = await readFile('oauth/index.html','utf8');
const js = await readFile('oauth/portal.js','utf8');
const marker = "const trustedOrigin = '';";
if (!js.includes(marker)) throw new Error('Missing deployment gate');
const sdkTag = '<script defer src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0"></script>';
if (!html.includes(sdkTag)) throw new Error('SDK reference changed; review build');
const page = html.replace(sdkTag, enabled ? '<script defer src="supabase.js"></script>' : '')
  .replace("script-src 'self' https://cdn.jsdelivr.net", "script-src 'self'");
await writeFile(resolve(output,'oauth/index.html'),page);
if (!js.includes('const remediosEnabled = false;')) throw new Error('Missing Remédios deployment gate');
if (!js.includes('const treinoWebEnabled = false;') || !js.includes('const treinoAndroidEnabled = false;')) throw new Error('Missing Treino deployment gates');
if (!js.includes('const miaugicAndroidEnabled = false;')) throw new Error('Missing Miaugic deployment gate');
if (!js.includes('const consentEnabled = false;')) throw new Error('Missing consent gate');
await writeFile(resolve(output,'oauth/portal.js'),js.replace(marker, 'const trustedOrigin = '+JSON.stringify(origin)+';')
  .replace('const consentEnabled = false;', 'const consentEnabled = '+JSON.stringify(consentEnabled)+';')
  .replace('const remediosEnabled = false;', 'const remediosEnabled = '+JSON.stringify(remediosEnabled)+';')
  .replace('const treinoWebEnabled = false;', 'const treinoWebEnabled = '+JSON.stringify(treinoWebRequested)+';')
  .replace('const treinoAndroidEnabled = false;', 'const treinoAndroidEnabled = '+JSON.stringify(treinoAndroidRequested)+';')
  .replace('const miaugicAndroidEnabled = false;', 'const miaugicAndroidEnabled = '+JSON.stringify(miaugicAndroidRequested)+';')
  .replace("const viagensClient = '';", 'const viagensClient = '+JSON.stringify(viagensRequested ? viagensClient : '')+';')
  .replace("const carroClient = '';", 'const carroClient = '+JSON.stringify(carroRequested ? carroClient : '')+';')
  .replace("const miauyomiClient = '';", 'const miauyomiClient = '+JSON.stringify(miauyomiRequested ? miauyomiClient : '')+';')
  .replace("const miauboxdWebClient = '';", 'const miauboxdWebClient = '+JSON.stringify(webRequested ? webClient : '')+';'));
if (sdk) await writeFile(resolve(output,'oauth/supabase.js'),sdk);
// Preserve the existing confirmation/recovery page as the new Site URL fallback.
// Extract its existing script for the stricter Vercel CSP; do not modify GitHub Pages.
const legacy = await readFile('index.html','utf8');
const scripts = [...legacy.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (scripts.length !== 1) throw new Error('Review legacy email return script');
const legacyPage = legacy
  .replace(scripts[0][0], '<script defer src="/email-return.js"></script>')
  .replace("script-src 'unsafe-inline'", "script-src 'self'")
  .replace('</section><footer>', '</section><p><a href="/oauth/">Acessar a Conta Miau</a></p><footer>');
await writeFile(resolve(output,'index.html'),legacyPage);
await writeFile(resolve(output,'email-return.js'),scripts[0][1]);
console.log(enabled ? 'Portal build: reviewed SDK and configured origin.' : 'Portal build: authentication disabled.');

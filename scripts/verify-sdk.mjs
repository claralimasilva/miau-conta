import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const version='2.89.0';
const pkg='@supabase/supabase-js@'+version;
const dir=mkdtempSync(join(tmpdir(),'miau-sdk-'));
try {
  const registry='https://registry.npmjs.org';
  const result=JSON.parse(execFileSync('npm',['pack',pkg,'--ignore-scripts','--json','--registry',registry],{cwd:dir,encoding:'utf8'}))[0];
  if(result.version!==version || result.name!=='@supabase/supabase-js' || !result.filename || !result.integrity) throw Error('Unexpected npm package metadata');
  const archive=await readFile(join(dir,result.filename));
  const integrity='sha512-'+createHash('sha512').update(archive).digest('base64');
  const official=execFileSync('npm',['view',pkg,'dist.integrity','--registry',registry],{encoding:'utf8'}).trim();
  if(integrity!==official || integrity!==result.integrity) throw Error('Registry tarball integrity mismatch');
  const bundled=execFileSync('tar',['-xOf',join(dir,result.filename),'package/dist/umd/supabase.js'],{maxBuffer:2_000_000});
  const response=await fetch('https://cdn.jsdelivr.net/npm/'+pkg+'/dist/umd/supabase.js',{redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok) throw Error('CDN unavailable');
  const served=Buffer.from(await response.arrayBuffer());
  if(!bundled.equals(served)) throw Error('CDN bundle differs from official npm tarball');
  const digest=createHash('sha384').update(bundled).digest('base64');
  console.log('MIAU_PORTAL_SDK_SHA384='+digest);
  console.log('Verified pinned npm archive integrity and exact CDN bytes. This is not a security audit of all upstream code.');
  if(process.env.MIAU_VERIFY_BUILD==='true'){
    execFileSync(process.execPath,['scripts/build-portal.mjs'],{stdio:'inherit',env:{...process.env,MIAU_PORTAL_ENABLED:'true',MIAU_PORTAL_CONSENT_ENABLED:'false',MIAU_PORTAL_ORIGIN:'https://miau-conta.vercel.app',MIAU_PORTAL_SDK_SHA384:digest}});
    const js=await readFile('dist-conta/oauth/portal.js','utf8');
    if(!js.includes('const consentEnabled = false;')||!js.includes('const trustedOrigin = "https://miau-conta.vercel.app";')) throw Error('Identity-only build gate failed');
    const built=await readFile('dist-conta/oauth/supabase.js');
    if(!bundled.equals(built)) throw Error('Deployed bundle differs from registry');
  }
} finally { rmSync(dir,{recursive:true,force:true}); }

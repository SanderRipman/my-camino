import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,access,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

for(const domain of ['demo.aidme.no','my.aidme.no','deploy-preview-a6--mycamino-demo.netlify.app']){
  test(domain+' excludes disposable code and the A3 prototype from the portal artifact',async()=>{
    const root=await mkdtemp(join(tmpdir(),'a6-release-'));
    try{
      for(const folder of ['portal/participant-ux-a3','scripts/uat/a6-readiness'])await mkdir(join(root,folder),{recursive:true});
      await writeFile(join(root,'portal/index.html'),'<head></head>');
      await writeFile(join(root,'portal/build-app.mjs'),"import {writeFileSync} from 'node:fs'; writeFileSync('portal/app.js','synthetic');");
      await writeFile(join(root,'portal/participant-ux-a3/index.html'),'synthetic prototype');
      await writeFile(join(root,'scripts/uat/a6-readiness/seed.sql'),'synthetic fixture');
      await copyFile(new URL('../../../netlify-build-router.mjs',import.meta.url),join(root,'netlify-build-router.mjs'));
      const env={...process.env,URL:'https://'+domain};
      for(const name of ['SITE_ID','NETLIFY_SITE_ID','SITE_NAME'])delete env[name];
      const child=spawnSync(process.execPath,['netlify-build-router.mjs'],{cwd:root,env,encoding:'utf8'});
      assert.equal(child.status,0,child.stderr);
      const out=join(root,'_netlify_publish');
      for(const path of ['portal/participant-ux-a3','scripts/uat/a6-readiness'])await assert.rejects(access(join(out,path)),{code:'ENOENT'});
      await access(join(out,'portal/app.js'));
    }finally{await rm(root,{recursive:true,force:true})}
  });
}

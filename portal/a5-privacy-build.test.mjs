import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, access, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';

const candidate=new URL('../netlify-build-router.mjs',import.meta.url);
for(const host of ['demo.aidme.no','my.aidme.no','deploy-preview-fixture--mycamino-demo.netlify.app']){
  test(host+' has no static comparison route in the new release output',async()=>{
    const root=await mkdtemp(join(tmpdir(),'a5-privacy-'));
    try{
      const payload='synthetic comparison fixture';
      for(const folder of ['portal','archive','_netlify_publish/portal'])await mkdir(join(root,folder),{recursive:true});
      for(const folder of ['portal','archive','_netlify_publish/portal']){
        await writeFile(join(root,folder,'measurement-comparison-preview.html'),payload);
      }
      await writeFile(join(root,'portal/index.html'),'<head></head><canvas id="analysisChart"></canvas>');
      await writeFile(join(root,'portal/build-app.mjs'),"import {writeFileSync} from 'node:fs'; writeFileSync('portal/app.js', 'operational mock');");
      await copyFile(candidate,join(root,'netlify-build-router.mjs'));
      const env={...process.env,URL:'https://'+host};
      for(const key of ['SITE_ID','NETLIFY_SITE_ID','SITE_NAME'])delete env[key];
      const result=spawnSync(process.execPath,['netlify-build-router.mjs'],{cwd:root,env,encoding:'utf8'});
      assert.equal(result.status,0,result.stderr);
      const out=join(root,'_netlify_publish');
      for(const path of ['/portal/measurement-comparison-preview.html','/portal/measurement-comparison-preview.html?embedded=1','/archive/measurement-comparison-preview.html']){
        const pathname=new URL(path,'https://'+host).pathname;
        await assert.rejects(access(join(out,pathname)),{code:'ENOENT'});
      }
      assert.match(await readFile(join(out,'portal/index.html'),'utf8'),/id="analysisChart"/);
      assert.match(await readFile(join(out,'portal/app.js'),'utf8'),/operational mock/);
      assert.equal(await readFile(join(root,'portal/measurement-comparison-preview.html'),'utf8'),payload);
    }finally{await rm(root,{recursive:true,force:true})}
  });
}

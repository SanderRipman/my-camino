import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const repo=fileURLToPath(new URL('../../../',import.meta.url));
const readable=target=>readFile(new URL('../../../_netlify_publish/'+target,import.meta.url),'utf8');
const run=host=>spawnSync(process.execPath,['netlify-build-router.mjs'],{cwd:repo,env:{...process.env,URL:'https://'+host},encoding:'utf8'});

for(const host of ['demo.aidme.no','my.aidme.no','deploy-preview-a7--mycamino-demo.netlify.app']){
  await test(host+' built portal preserves the staff chart and denies retired static content',async()=>{
    const p=run(host);
    assert.equal(p.status,0,p.stderr||p.stdout);
    const html=await readable('portal/index.html');
    assert.match(html,/id="analysisChart"/);
    assert.doesNotMatch(html,/measurement-comparison-preview|analysisEmbeddedFrame|analysisHubReport/);
    assert.doesNotMatch(await readable('portal/uat-start-20261102.html'),/measurement-comparison-preview/);
    const redirects=await readable('_redirects');
    assert.match(redirects,/^\/portal\/measurement-comparison-preview\.html \/portal\/404\.html 404/m);
    assert.match(redirects,/^\/portal\/participant-ux-a3\/\* \/portal\/404\.html 404/m);
    assert.match(await readable('portal/404.html'),/Til AidMe-portalen/);
    assert.doesNotMatch(await readable('portal/service-worker.js'),/respondWith|caches\.open/);
    for(const p of ['portal/measurement-comparison-preview.html','portal/participant-ux-a3/index.html','scripts/uat/a7-frontend/browser.test.mjs']){
      await assert.rejects(access(new URL('../../../_netlify_publish/'+p,import.meta.url)),{code:'ENOENT'});
    }
    assert.match(await readable('portal/via-submitted-readonly.html'),/VÍA-veikart/);
  });
}
for(const host of ['dev.aidme.no','aidme.no']){
  await test(host+' builds the public site without portal artifacts',async()=>{
    const p=run(host);
    assert.equal(p.status,0,p.stderr||p.stdout);
    assert.match(await readable('index.html'),/AidMe/);
    await assert.rejects(access(new URL('../../../_netlify_publish/portal/app.js',import.meta.url)),{code:'ENOENT'});
  });
}

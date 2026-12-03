import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {chromium,webkit} from 'playwright';

const api='http://127.0.0.1:54321';
const mail='http://127.0.0.1:54324';
const portal='http://127.0.0.1:4173';
if(process.env.A7_DISPOSABLE!=='1')throw new Error('Disposable Auth is required');
// The CI browser container has no Docker socket. Use a read-only status snapshot
// from the same disposable host stack, or the CLI when running locally.
const local=JSON.parse(process.env.A7_LOCAL_STATUS_FILE
  ?await readFile(process.env.A7_LOCAL_STATUS_FILE,'utf8')
  :execFileSync('supabase',['status','-o','json'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));
assert.match(local.API_URL,/^http:\/\/(127\.0\.0\.1|localhost):54321$/);
const anon=local.ANON_KEY;
const service=local.SERVICE_ROLE_KEY;
assert.ok(anon&&service);
const password='Fixture!'+randomBytes(12).toString('hex');
const change='Changed!'+randomBytes(12).toString('hex');
const authKey='aidme:return-intent:v1';

async function request(path,{body,key=anon,token,method=body===undefined?'GET':'POST'}={}){
  const res=await fetch(api+path,{method,redirect:'manual',signal:AbortSignal.timeout(10000),
    headers:{apikey:key,authorization:'Bearer '+(token??key),'content-type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body)});
  return {status:res.status,data:await res.json().catch(()=>null)};
}
function response(result,expected=200){
  assert.equal(result.status,expected,'Local endpoint status');
  return result.data;
}

async function newUser(label,{participant=false,staff=false}={}){
  const email=label+'-'+randomBytes(3).toString('hex')+'@example.test';
  const u=await request('/auth/v1/admin/users',{key:service,body:{email,password,email_confirm:true}});
  assert.ok([200,201].includes(u.status),'Local user created');
  if(participant)response(await request('/rest/v1/participants',{key:service,body:{id:randomUUID(),user_id:u.data.id}}),201);
  if(staff)response(await request('/rest/v1/role_grants',{key:service,body:{user_id:u.data.id}}),201);
  return {email,id:u.data.id};
}
async function login(user,secret=password){
  return response(await request('/auth/v1/token?grant_type=password',{body:{email:user.email,password:secret}}));
}
async function emailLink(user,type='recovery',send=true){
  if(send)response(await request('/auth/v1/'+(type==='recovery'?'recover':'otp')+'?redirect_to='+encodeURIComponent(portal+'/portal/'),
    {body:{email:user.email,...(type==='recovery'?{}:{create_user:false})}}));
  for(let i=0;i<30;i++){
    const inbox=await fetch(mail+'/api/v1/messages',{signal:AbortSignal.timeout(5000)}).then(r=>r.json());
    const m=inbox.messages?.find(row=>row.To?.some(t=>t.Address===user.email)&&
      (type==='recovery'?/reset|recovery/i.test(row.Subject):/login|log in|magic/i.test(row.Subject)));
    if(m){
      const raw=await fetch(mail+'/api/v1/message/'+m.ID).then(r=>r.json());
      for(const candidate of (raw.Text+'\n'+raw.HTML).replaceAll('&amp;','&').match(/https?:\/\/[^\s<"']+/g)??[]){
        try{
          const u=new URL(candidate);
          if(['localhost','127.0.0.1'].includes(u.hostname)&&u.port==='54321'&&
              u.pathname==='/auth/v1/verify'&&u.searchParams.get('type')===type)return api+u.pathname+u.search;
        }catch{}
      }
    }
    await delay(500);
  }
  throw new Error('Local mail did not contain an eligible link');
}

function totp(secret){
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let acc=0,bits=0;
  const bytes=[];
  for(const c of secret.replace(/=+$/,'').toUpperCase()){
    const n=alphabet.indexOf(c);
    assert.ok(n>=0);
    acc=(acc<<5)|n;bits+=5;
    if(bits>=8){bits-=8;bytes.push((acc>>bits)&255);}
  }
  const count=Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const h=createHmac('sha1',Buffer.from(bytes)).update(count).digest();
  return String((h.readUInt32BE(h[h.length-1]&15)&0x7fffffff)%1000000).padStart(6,'0');
}
async function enrolled(user){
  const session=await login(user);
  const options={token:session.access_token};
  const factor=response(await request('/auth/v1/factors',{...options,body:{factor_type:'totp',friendly_name:'Fixture'}}));
  const prefix='/auth/v1/factors/'+factor.id;
  const challenge=response(await request(prefix+'/challenge',{...options,body:{}}));
  response(await request(prefix+'/verify',{...options,body:{challenge_id:challenge.id,code:totp(factor.totp.secret)}}));
  return factor.totp.secret;
}

const html='<!doctype html><html lang="nb"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'+
 '<title>AidMe testportal</title><link rel="stylesheet" href="./styles.css"><main id="appView"><form id="loginForm"><input id="email" type="email"><p id="authMessage"></p></form><section id="view-security"></section></main>'+
 '<script src="./sdk.js"></script><script src="./bootstrap.js"></script></html>';
const bootstrap='const SUPABASE_URL='+JSON.stringify(api)+';const SUPABASE_PUBLISHABLE_KEY='+JSON.stringify(anon)+';'+
 'const client=supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);window.fixtureClient=client;'+
 // Match the real portal app.js initial empty task collection used by updateMobileAttention.
 'let tasks=[];let drawChart=()=>{},openTask=()=>{},renderAll=()=>{},verifyExistingFactor=async()=>{},verifyEnrollment=async()=>{},show=()=>{};let isStaff=()=>false;';
const source=filename=>new URL('../../../portal/'+filename,import.meta.url);
const assets={'/portal/sdk.js':new URL('./node_modules/@supabase/supabase-js/dist/umd/supabase.js',import.meta.url)};
for(const name of ['app-ux.js','app-auth-return.js','styles.css','ux.css','form-review.css','via-submitted-readonly.js'])assets['/portal/'+name]=source(name);
const site=createServer(async(req,res)=>{
  const path=new URL(req.url,portal).pathname;
  const reply=(type,data)=>res.writeHead(200,{'content-type':type,'cache-control':'no-store'}).end(data);
  try{
    if(path==='/portal/')return reply('text/html; charset=utf-8',html);
    if(path==='/portal/bootstrap.js'){
      const modules=await Promise.all(['app-ux.js','app-auth-return.js'].map(name=>readFile(source(name),'utf8')));
      // Fixture only: retain production origin checks in source; substitute isolated local origin here.
      modules[0]=modules[0].replace("const origins=['https://demo.aidme.no','https://my.aidme.no'];",'const origins=['+JSON.stringify(portal)+",'https://my.aidme.no'];");
      return reply('text/javascript; charset=utf-8',[bootstrap,...modules].join('\n'));
    }
    if(path==='/portal/form-runner.html')return reply('text/html; charset=utf-8','<!doctype html><title>Synthetic target</title><h1>Skjema testmål</h1>');
    if(path==='/portal/via-submitted-readonly.html'){
      const page=await readFile(source('via-submitted-readonly.html'),'utf8');
      return reply('text/html; charset=utf-8',page.replace('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2','./sdk.js'));
    }
    if(path==='/portal/via-submitted-readonly.js'){
      const src=await readFile(assets[path],'utf8');
      const localSrc=src.replace(/const SUPABASE_URL='[^']+';/,'const SUPABASE_URL='+JSON.stringify(api)+';')
        .replace(/const SUPABASE_PUBLISHABLE_KEY='[^']+';/,'const SUPABASE_PUBLISHABLE_KEY='+JSON.stringify(anon)+';');
      return reply('text/javascript; charset=utf-8',localSrc);
    }
    if(Object.hasOwn(assets,path))return reply(path.endsWith('.css')?'text/css':'text/javascript',await readFile(assets[path]));
    // Full built-portal fixture: only local, known flat portal assets; never proxy a live endpoint.
    if(path==='/portal/app.js'){
      let code=await readFile(source('app.js'),'utf8');
      const swap=(before,after)=>{assert.ok(typeof before==='string'?code.includes(before):before.test(code),'Expected full build fixture anchor');code=code.replace(before,()=>after)};
      swap(/const SUPABASE_URL='[^']+';/, 'const SUPABASE_URL='+JSON.stringify(api)+';');
      swap(/const SUPABASE_PUBLISHABLE_KEY='[^']+';/, 'const SUPABASE_PUBLISHABLE_KEY='+JSON.stringify(anon)+';');
      swap("const origins=['https://demo.aidme.no','https://my.aidme.no'];",'const origins=['+JSON.stringify(portal)+",'https://my.aidme.no'];");
      swap("return ['https://demo.aidme.no','https://my.aidme.no'].includes(origin)?origin+'/portal/':null;","return ["+JSON.stringify(portal)+",'https://my.aidme.no'].includes(origin)?origin+'/portal/':null;");
      return reply('text/javascript; charset=utf-8',code);
    }
    if(/^\/portal\/[a-zA-Z0-9_-]+\.(js|css)$/.test(path)){
      return reply(path.endsWith('.css')?'text/css':'text/javascript',await readFile(source(path.split('/').pop())));
    }
    res.writeHead(404).end();
  }catch{res.writeHead(500).end();}
});
await new Promise((resolve,reject)=>site.once('error',reject).listen(4173,'127.0.0.1',resolve));

async function ready(page,state){
  await page.locator('#passwordRecoveryDialog[data-recovery-state="'+state+'"]').waitFor({state:'visible',timeout:12000});
}
async function passwordForm(page,{double=false}={}){
  await page.locator('#recoveryPassword').fill(change);
  await page.locator('#recoveryPassword2').fill(change);
  if(double){
    await page.locator('#passwordRecoveryForm').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
  }else await page.getByRole('button',{name:'Lagre nytt passord'}).click();
}
async function clearPortalHash(page){
  await page.waitForFunction(()=>location.hash==='',{timeout:8000});
}
async function mobileCheck(page){
  for(const [width,height] of [[320,568],[390,844],[768,1024],[844,390],[1280,800]]){
    await page.setViewportSize({width,height});
    const bounds=await page.locator('#passwordRecoveryDialog').evaluate(dialog=>{
      const button=dialog.querySelector('#passwordRecoveryForm button');
      return {width:dialog.getBoundingClientRect().width,overflow:document.documentElement.scrollWidth>innerWidth,
        height:button.getBoundingClientRect().height,scroll:dialog.scrollWidth>dialog.clientWidth+2};
    });
    assert.ok(bounds.width<=width+.5&&!bounds.overflow&&!bounds.scroll,'No horizontal overflow at '+width);
    assert.ok(bounds.height>=43.5,'Primary touch target at '+width);
  }
  await page.locator('#recoveryPassword').focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('id'),'recoveryPassword2');
}

await test('real Chrome SDK/Mailpit: no-factor participant, responsive modal, one write, explicit return and replay denial',async()=>{
  const user=await newUser('participant',{participant:true});
  const link=await emailLink(user);
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    let puts=0;
    page.on('request',r=>{if(r.method()==='PUT'&&r.url()===api+'/auth/v1/user')puts++;});
    await page.goto(link);
    await ready(page,'confirm');
    await page.locator('#recoveryExpectedEmail').fill(user.email);
    await page.locator('#recoveryExpectedOrigin').evaluate((s,origin)=>{s.add(new Option('Isolert fixture',origin));s.value=origin},portal);
    await page.getByRole('button',{name:'Bekreft konto og miljø'}).click();
    await ready(page,'idle');
    await mobileCheck(page);
    await passwordForm(page,{double:true});
    await ready(page,'success');
    assert.equal(puts,1);
    await clearPortalHash(page);
    await page.getByRole('button',{name:'Fortsett til portalen'}).click();
    await page.locator('#passwordRecoveryDialog').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>location.pathname),'/portal/');
    assert.equal((await login(user,change)).user.id,user.id);
    const replay=await browser.newPage();
    await replay.goto(link);
    await replay.waitForFunction(async()=>!(await fixtureClient.auth.getSession()).data.session);
    assert.equal(await replay.locator('#passwordRecoveryForm').isVisible(),false);
    assert.equal(await replay.evaluate(async()=>Boolean((await fixtureClient.auth.getSession()).data.session)),false);
  }finally{await browser.close();}
});

await test('real WebKit SDK/Mailpit: enrolled factor, rejected TOTP, step-up and normal password change',async()=>{
  const user=await newUser('enrolled',{participant:true});
  const secret=await enrolled(user);
  const link=await emailLink(user);
  const browser=await webkit.launch();
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    await page.goto(link);
    await ready(page,'confirm');
    await page.locator('#recoveryExpectedEmail').fill(user.email);
    await page.locator('#recoveryExpectedOrigin').evaluate((s,origin)=>{s.add(new Option('Isolert fixture',origin));s.value=origin},portal);
    await page.getByRole('button',{name:'Bekreft konto og miljø'}).click();
    await ready(page,'mfa');
    assert.equal(await page.locator('#passwordRecoveryForm').isVisible(),false);
    const bad=totp(secret)==='000000'?'999999':'000000';
    await page.locator('#recoveryMfaCode').fill(bad);
    await page.getByRole('button',{name:'Bekreft kode'}).click();
    await page.getByText(/Koden ble ikke godkjent eller er utløpt/).waitFor();
    await page.locator('#recoveryMfaCode').fill(totp(secret));
    await page.getByRole('button',{name:'Bekreft kode'}).click();
    await ready(page,'idle');
    await passwordForm(page);
    await ready(page,'success');
    await page.getByRole('button',{name:'Fortsett til portalen'}).click();
    await page.locator('#passwordRecoveryDialog').waitFor({state:'hidden'});
    assert.equal((await login(user,change)).user.id,user.id);
    const normal='Normal!'+randomBytes(12).toString('hex');
    assert.equal(await page.evaluate(async p=>!(await fixtureClient.auth.updateUser({password:p})).error,normal),true);
    assert.equal((await login(user,normal)).user.id,user.id);
  }finally{await browser.close();}
});

await test('real Chrome SDK: AAL1 staff denied for no-factor recovery, OTP works, switched account cannot resume old return',async()=>{
  const staff=await newUser('staff',{staff:true,participant:true});
  const other=await newUser('switch',{participant:true});
  const denied=await emailLink(staff);
  const otp=await emailLink(other,'magiclink');
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage();
    await page.goto(denied);
    await ready(page,'blocked');
    assert.equal(await page.locator('#passwordRecoveryForm').isVisible(),false);
    const otpPage=await browser.newPage();
    await otpPage.goto(otp);
    await otpPage.waitForFunction(async()=>Boolean((await fixtureClient.auth.getSession()).data.session));
    assert.equal(await otpPage.evaluate(async()=> (await fixtureClient.auth.getUser()).data.user.id),other.id);
    const next=await newUser('return');
    const secret=await enrolled(next);
    const current=await login(next);
    const target='/portal/form-runner.html?key=fixture';
    await otpPage.evaluate(async ({sid,key,target})=>{
      const {error}=await fixtureClient.auth.setSession(sid);
      if(error)throw Error('Synthetic current session rejected');
      sessionStorage.setItem(key,JSON.stringify({target,createdAt:Date.now()}));
      renderAll();
    },{sid:{access_token:current.access_token,refresh_token:current.refresh_token},key:authKey,target});
    await otpPage.waitForFunction(key=>Boolean(JSON.parse(sessionStorage.getItem(key)||'{}').sessionId),authKey);
    const challenge=response(await request('/auth/v1/factors/'+(await request('/auth/v1/user',{token:current.access_token})).data.factors[0].id+'/challenge',
      {token:current.access_token,body:{}}));
    assert.ok(challenge.id&&secret,'Real enrolled account remained at AAL1 before switching');
    const otherCurrent=await login(other);
    await otpPage.evaluate(async session=>{await fixtureClient.auth.setSession(session);renderAll();},
      {access_token:otherCurrent.access_token,refresh_token:otherCurrent.refresh_token});
    await otpPage.waitForFunction(key=>sessionStorage.getItem(key)===null,authKey);
    assert.equal(await otpPage.evaluate(()=>location.pathname),'/portal/');
  }finally{await browser.close();}
});


async function useBrowserSession(page,session){
  await page.goto(portal+'/portal/');
  const result=await page.evaluate(async current=>!(await fixtureClient.auth.setSession(current)).error,
    {access_token:session.access_token,refresh_token:session.refresh_token});
  assert.equal(result,true);
}
async function stepUp(user,secret){
  const s=await login(user);
  const info=response(await request('/auth/v1/user',{token:s.access_token}));
  const path='/auth/v1/factors/'+info.factors.find(f=>f.factor_type==='totp').id;
  const c=response(await request(path+'/challenge',{token:s.access_token,body:{}}));
  return response(await request(path+'/verify',{token:s.access_token,body:{challenge_id:c.id,code:totp(secret)}}));
}
await test('real browser SDK: scoped VÍA and clinical accounts see the same SUBMITTED v2, warm and task-origin returns',async()=>{
  const participant=await newUser('via-participant');
  const via=await newUser('via-staff'),fag=await newUser('via-clinical'),other=await newUser('via-expired');
  const viaSecret=await enrolled(via),fagSecret=await enrolled(fag),otherSecret=await enrolled(other);
  const org=randomUUID(),pid=randomUUID(),draft=randomUUID(),form=randomUUID(),version=randomUUID();
  const expected='Syntetisk kontrollpunkt';
  const put=async(table,body)=>response(await request('/rest/v1/'+table,{key:service,body}),201);
  await put('participants',[{id:pid,user_id:participant.id,organization_id:org,code_name:'Øvelse VÍA'},
    {id:draft,user_id:randomUUID(),organization_id:org,code_name:'Øvelse kladd'}]);
  await put('role_grants',[
    {user_id:via.id,role_code:'via_owner',organization_id:org,participant_id:pid,valid_until:null},
    {user_id:via.id,role_code:'via_owner',organization_id:org,participant_id:draft,valid_until:null},
    {user_id:fag.id,role_code:'clinical_professional',organization_id:org,participant_id:pid,valid_until:null},
    {user_id:other.id,role_code:'via_owner',organization_id:org,participant_id:pid,valid_until:'2000-01-01T00:00:00Z'}
  ]);
  await put('form_definitions',{id:form,key:'via_roadmap',title_no:'VÍA-veikart'});
  await put('form_versions',{id:version,form_definition_id:form,version:2,schema_json:{sections:[{title:'Neste steg',fields:[{key:'next',label:'Hensikt'}]}]}});
  await put('form_submissions',[{id:randomUUID(),participant_id:pid,form_version_id:version,status:'SUBMITTED',submitted_at:new Date().toISOString(),payload:{next:expected}},
    {id:randomUUID(),participant_id:draft,form_version_id:version,status:'DRAFT',submitted_at:null,payload:{next:'Syntetisk kladd'}}]);
  const view=(id,extra='returnView=participants')=>portal+'/portal/via-submitted-readonly.html?key=via_roadmap&latest=1&participant='+id+'&'+extra;
  const ready=page=>page.locator('#viaStatus[data-state="ready"]').waitFor({timeout:12000});
  const denied=page=>page.locator('#viaStatus[data-state="error"]').waitFor({timeout:16000});
  const browser=await chromium.launch();
  try{
    const a=await browser.newPage({viewport:{width:320,height:568}});
    await useBrowserSession(a,await stepUp(via,viaSecret));
    await a.goto(view(pid));await ready(a);
    assert.equal(await a.locator('#viaReview').getByText(expected).count(),1);
    assert.match(await a.locator('#viaReview').innerText(),/mal v2/);
    assert.equal(await a.locator('#viaBackBottom').getAttribute('href'),'./?returnParticipant='+pid);
    const task=randomUUID();
    await a.goto(view(pid,'returnTask='+task+'&returnView=tasks'));await ready(a);
    assert.equal(await a.locator('#viaBackTop').getAttribute('href'),'./?returnTask='+task+'&returnView=tasks');
    await a.reload();await ready(a);
    assert.equal(await a.locator('#viaReview').getByText(expected).count(),1);
    assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.equal(await a.locator('#viaReview input, #viaReview textarea, #viaReview button').count(),0);
    await a.goto(view(draft));await denied(a);
    assert.equal(await a.locator('#viaReview').isVisible(),false);
    const clinical=await browser.newPage();
    await useBrowserSession(clinical,await stepUp(fag,fagSecret));
    await clinical.goto(view(pid));await ready(clinical);
    assert.equal(await clinical.locator('#viaReview').getByText(expected).count(),1);
    await clinical.goto(view(draft));await denied(clinical);
    const expired=await browser.newPage();
    await useBrowserSession(expired,await stepUp(other,otherSecret));
    await expired.goto(view(pid));await denied(expired);
    const aal1=await browser.newPage();
    await useBrowserSession(aal1,await login(via));
    await aal1.goto(view(pid));await denied(aal1);
    assert.match(await aal1.locator('#viaStatus').innerText(),/AAL2/);
  }finally{await browser.close();}
});


await test('real SDK: account changes while the verified AAL2 return awaits Auth',async()=>{
  const staff=await newUser('aal2-return'),other=await newUser('aal1-return');
  const factor=await enrolled(staff);
  const strong=await stepUp(staff,factor),weak=await login(other);
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage();
    await useBrowserSession(page,strong);
    let release,seen,captured=false;
    const gate=new Promise(resolve=>{release=resolve;});
    const entered=new Promise(resolve=>{seen=resolve;});
    await page.route(api+'/auth/v1/user',async route=>{
      if(!captured&&route.request().method()==='GET'){
        captured=true;seen();await gate;
      }
      await route.continue();
    });
    await page.evaluate(key=>{
      sessionStorage.setItem(key,JSON.stringify({target:'/portal/form-runner.html?key=fixture',createdAt:Date.now()}));
      renderAll();
    },authKey);
    try{
      await Promise.race([entered,delay(8000).then(()=>{throw Error('Expected the real Auth verification request');})]);
      const switched=await page.evaluate(async session=>!(await fixtureClient.auth.setSession(session)).error,
        {access_token:weak.access_token,refresh_token:weak.refresh_token});
      assert.equal(switched,true);
    }finally{release();}
    await page.waitForFunction(async id=>(await fixtureClient.auth.getUser()).data.user?.id===id,other.id);
    assert.equal(await page.evaluate(()=>location.pathname),'/portal/');
    assert.equal(await page.getByRole('heading',{name:'Skjema testmål'}).count(),0);
  }finally{await browser.close();}
});

// The five existing tests above retain the narrow fixture for focused A7 regressions.
 // The tests below boot the actual generated app.js, real HTML, late runtime layers and pinned SDK.
 // Fixture schema is deliberately synthetic; this is not a production-schema/authorization proof.
async function fullContext(browser){
  const context=await browser.newContext({serviceWorkers:'block'});
  const actualHtml=(await readFile(source('index.html'),'utf8')).replace('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2','./sdk.js');
  assert.ok(actualHtml.includes('./sdk.js')&&actualHtml.includes('./app.js?'));
  await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==portal&&u.origin!==api)return route.abort('blockedbyclient');
    if(u.origin===portal&&u.pathname==='/portal/'&&route.request().isNavigationRequest()){
      return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:actualHtml});
    }
    return route.continue();
  });
  return context;
}
async function confirmFullRecovery(page,user,origin=portal){
  await ready(page,'confirm');
  assert.ok((await page.locator('#recoveryAccount').innerText()).includes(user.email));
  await page.locator('#recoveryExpectedEmail').fill(user.email);
  await page.locator('#recoveryExpectedOrigin').evaluate((select,value)=>{select.add(new Option('Disposable fixture',value));select.value=value},origin);
  await page.getByRole('button',{name:'Bekreft konto og miljø'}).click();
}
await test('REV2 full generated portal: exact plus alias, actual recovery request, new tab, one write, expired exit and new login',async()=>{
  const user=await newUser('rev2+participant',{participant:true});
  const browser=await chromium.launch();
  try{
    const context=await fullContext(browser),requestPage=await context.newPage();
    await requestPage.goto(portal+'/portal/');
    await requestPage.locator('#authView').waitFor({state:'visible',timeout:15000});
    await requestPage.locator('#email').fill(user.email);
    requestPage.once('dialog',async d=>{assert.ok(d.message().includes(user.email));await d.accept()});
    const sent=requestPage.waitForResponse(r=>r.url().startsWith(api+'/auth/v1/recover')&&r.request().method()==='POST');
    await requestPage.getByRole('button',{name:'Glemt passord?'}).click();
    const response=await sent;assert.equal(response.status(),200);
    assert.equal(response.request().postDataJSON().email,user.email);
    assert.equal(new URL(response.url()).searchParams.get('redirect_to'),portal+'/portal/');
    const link=await emailLink(user,'recovery',false);
    const page=await context.newPage();let puts=0;
    page.on('request',r=>{if(r.method()==='PUT'&&r.url()===api+'/auth/v1/user')puts++});
    await page.goto(link);
    await confirmFullRecovery(page,user);
    await ready(page,'idle');
    await passwordForm(page,{double:true});
    await ready(page,'success');assert.equal(puts,1);
    await page.getByRole('button',{name:'Fortsett til portalen'}).click();
    await page.locator('#passwordRecoveryDialog').waitFor({state:'hidden'});
    assert.equal((await login(user,change)).user.id,user.id);
    const isolated=await fullContext(browser),expired=await isolated.newPage();
    await expired.goto(portal+'/portal/');
    await expired.locator('#authView').waitFor({state:'visible'});
    await expired.evaluate(()=>sessionStorage.setItem('aidme:recovery-hold:a7r','1'));
    await expired.reload();await ready(expired,'blocked');
    assert.equal(await expired.locator('#passwordRecoveryForm').isVisible(),false);
    await expired.locator('#recoveryCancel').click();
    await expired.locator('#authView').waitFor({state:'visible',timeout:15000});
    assert.equal(await expired.evaluate(()=>sessionStorage.getItem('aidme:recovery-hold:a7r')),null);
    await expired.locator('#email').fill(user.email);await expired.locator('#password').fill(change);
    await expired.locator('#loginForm button[type=submit]').click();
    await expired.waitForFunction(async id=>(await client.auth.getUser()).data.user?.id===id,user.id);
  }finally{await browser.close()}
});
await test('REV2 full generated portal: recovery identity mismatch prevents any write and signout clears a real dialog',async()=>{
  const user=await newUser('rev2+identity',{participant:true});
  const browser=await chromium.launch();
  try{
    const context=await fullContext(browser),page=await context.newPage();
    const current=await login(user);
    await page.goto(portal+'/portal/');
    await page.locator('#authView').waitFor({state:'visible'});
    await page.evaluate(async s=>{const r=await client.auth.setSession(s);if(r.error)throw Error('Local session rejected')},{access_token:current.access_token,refresh_token:current.refresh_token});
    await page.waitForFunction(id=>typeof a7rPortalOwner!=='undefined'&&a7rPortalOwner?.userId===id,user.id);
    await page.evaluate(()=>{const d=document.querySelector('#taskDialog');d.querySelector('#taskDialogTitle').textContent='synthetic old dialog';d.querySelector('#taskDialogBody').textContent='synthetic old body';d.showModal()});
    await page.evaluate(()=>{void client.auth.signOut({scope:'local'})});
    await page.locator('#authView').waitFor({state:'visible',timeout:15000});
    assert.equal(await page.locator('#taskDialog').isVisible(),false);
    assert.doesNotMatch(await page.locator('#taskDialog').innerText(),/synthetic old/);
    const link=await emailLink(user),fresh=await fullContext(browser),recovery=await fresh.newPage();
    let writes=0;recovery.on('request',r=>{if(r.method()==='PUT'&&r.url()===api+'/auth/v1/user')writes++});
    await recovery.goto(link);await ready(recovery,'confirm');
    await recovery.locator('#recoveryExpectedEmail').fill('wrong@example.test');
    await recovery.locator('#recoveryExpectedOrigin').evaluate((select,value)=>{select.add(new Option('Disposable fixture',value));select.value=value},portal);
    await recovery.getByRole('button',{name:'Bekreft konto og miljø'}).click();
    await ready(recovery,'blocked');assert.equal(writes,0);
    assert.equal(await recovery.locator('#passwordRecoveryForm').isVisible(),false);
    assert.equal((await login(user)).user.id,user.id);
  }finally{await browser.close()}
});

await new Promise(resolve=>site.close(resolve));

import assert from 'node:assert/strict';
import {createHmac, randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync,spawn} from 'node:child_process';
import test from 'node:test';
import vm from 'node:vm';

const origin='http://127.0.0.1:54321';
const mailpit='http://127.0.0.1:54324';
if(process.env.A6_DISPOSABLE!=='1')throw Error('Run only through the A6 disposable workflow');
const status=JSON.parse(execFileSync('supabase',['status','-o','json'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));
assert.ok(status.API_URL==='http://127.0.0.1:54321'||status.API_URL==='http://localhost:54321','Disposable API required');
const anon=status.ANON_KEY,service=status.SERVICE_ROLE_KEY;
assert.ok(anon&&service,'Disposable JWT keys required');
const initial='Fixture!'+randomBytes(12).toString('hex');
const updated='Changed!'+randomBytes(12).toString('hex');
const revisionKey=id=>'40000000-0000-4000-8000-'+String(id).padStart(12,'0');
const grantId='30000000-0000-4000-8000-000000000001';
const email=key=>key+'@example.test';
const retries=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function api(path,{method='GET',body,token,key=anon}={}){
  assert.ok(path.startsWith('/')&&!path.startsWith('//'));
  const res=await fetch(origin+path,{
    method,redirect:'manual',signal:AbortSignal.timeout(15000),
    headers:{apikey:key,authorization:'Bearer '+(token??key),'content-type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  const raw=await res.text();
  let data=null;try{data=raw?JSON.parse(raw):null}catch{}
  return {status:res.status,data,location:res.headers.get('location')};
}
function checked(result,status=200){
  const code=result.data?.error_code??result.data?.code;
  const detail=typeof code==='string'&&/^[a-z][a-z0-9_]{1,60}$/.test(code)?' ('+code+')':'';
  assert.equal(result.status,status,'Expected HTTP status'+detail);
  return result.data;
}
const auth=(path,opts)=>api('/auth/v1'+path,opts);
const rest=(path,opts)=>api('/rest/v1'+path,opts);
const privileged=(method,body)=>({method,body,key:service});
function sql(input,args=[]){
  execFileSync('docker',['exec','-i','supabase_db_a6_readiness','psql','-U','postgres','-d','postgres','-X','-v','ON_ERROR_STOP=1',...args],
    {input,stdio:['pipe','ignore','inherit']});
}
function tokenInfo(token){
  const x=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));
  return {aal:x.aal,id:x.session_id};
}
function totp(secret){
  const alpha='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const chars=secret.toUpperCase().replace(/=+$/,'');
  let acc=0,bits=0;const bytes=[];
  for(const c of chars){
    const v=alpha.indexOf(c);if(v<0)throw Error('Invalid fixture factor');
    acc=(acc<<5)|v;bits+=5;if(bits>=8){bits-=8;bytes.push((acc>>bits)&255)}
  }
  const count=Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const mac=createHmac('sha1',Buffer.from(bytes)).update(count).digest();
  return String((mac.readUInt32BE(mac[mac.length-1]&15)&0x7fffffff)%1000000).padStart(6,'0');
}
async function signIn(key,password=initial){
  return checked(await auth('/token?grant_type=password',{method:'POST',body:{email:email(key),password}}));
}
async function challenge(s,id){
  return checked(await auth('/factors/'+id+'/challenge',{method:'POST',token:s.access_token,body:{}}));
}
async function verify(s,id,c,code){
  return auth('/factors/'+id+'/verify',{method:'POST',token:s.access_token,body:{challenge_id:c,code}});
}
async function enroll(s){
  const f=checked(await auth('/factors',{method:'POST',token:s.access_token,body:{factor_type:'totp',friendly_name:'Fixture'}}),200);
  const c=await challenge(s,f.id);
  const verified=checked(await verify(s,f.id,c.id,totp(f.totp.secret)));
  assert.equal(tokenInfo(verified.access_token).aal,'aal2');
  return {factor:f.id,secret:f.totp.secret,session:verified};
}
async function stepUp(s,f){
  const c=await challenge(s,f.factor);
  const response=checked(await verify(s,f.factor,c.id,totp(f.secret)));
  assert.equal(tokenInfo(response.access_token).id,tokenInfo(s.access_token).id);
  return response;
}
const edge=(s,input)=>api('/functions/v1/a6-task',{method:'POST',body:input,token:s.access_token});
const context=(s,id)=>edge(s,{action:'CONTEXT',taskId:revisionKey(id)});
const getTask=async id=>checked(await rest('/tasks?id=eq.'+revisionKey(id)+'&select=status,updated_at',{key:service}))[0];

let actors,workerAal1,workerAal2,traveler,outsider,workerFactor;
test('initialize isolated Auth principals, verify actual TOTP, and seed only synthetic rows',async()=>{
  actors={};
  for(const key of ['worker','outsider','traveler','other']){
    const r=await auth('/admin/users',privileged('POST',{email:email(key),password:initial,email_confirm:true}));
    assert.ok([200,201].includes(r.status),'Fixture account creation');
    actors[key]=r.data.id;
    assert.match(actors[key],/^[0-9a-f-]{36}$/i);
  }
  workerAal1=await signIn('worker');
  assert.equal(tokenInfo(workerAal1.access_token).aal,'aal1');
  workerFactor=await enroll(workerAal1);workerAal2=workerFactor.session;
  outsider=(await enroll(await signIn('outsider'))).session;
  traveler=await signIn('traveler');
  sql(readFileSync(new URL('./seed.sql',import.meta.url),'utf8'),Object.entries(actors).flatMap(([k,v])=>['-v',k+'='+v]));
  for(let i=0;i<15;i++){
    try{const res=await api('/functions/v1/a6-task');if(res.status===405)return}catch{}
    await retries(1000);
  }
  throw Error('Disposable Edge handler did not become ready');
});

test('authenticated RLS, exact tenant and separate participant/BOTH projection',async()=>{
  const data=async s=>checked(await rest('/tasks?select=id',{token:s.access_token})).map(x=>x.id).sort();
  assert.deepEqual(await data(workerAal1),[]);
  assert.deepEqual(await data(workerAal2),[1,2,4,6].map(revisionKey));
  assert.deepEqual(await data(outsider),[revisionKey(5)]);
  assert.deepEqual(await data(traveler),[]);
  const projected=checked(await rest('/rpc/a6_my_tasks',{method:'POST',body:{},token:traveler.access_token}));
  assert.deepEqual(projected.map(x=>x.task_id).sort(),[3,4].map(revisionKey));
  assert.deepEqual(Object.keys(projected[0]).sort(),['due_at','label','state','task_id']);
  const other=await signIn('other');
  assert.deepEqual(checked(await rest('/rpc/a6_my_tasks',{method:'POST',body:{},token:other.access_token})),[]);
});

test('public table writes and direct privileged RPC fail for authenticated callers',async()=>{
  const token=workerAal2.access_token;
  for(const [path,method,body] of [
    ['/tasks','POST',{id:revisionKey(8)}],
    ['/tasks?id=eq.'+revisionKey(1),'PATCH',{status:'DONE'}],
    ['/workflow_events','POST',{event_type:'NONE'}],
    ['/rpc/a6_task_command','POST',{p_actor:actors.worker,p_aal:'aal2',p_task:revisionKey(1),p_action:'CONTEXT'}],
  ]){
    const result=await rest(path,{method,body,token});
    assert.ok([401,403,404].includes(result.status),'Access is denied outside the authorized command');
  }
  assert.equal((await getTask(1)).status,'OPEN');
});

test('Edge checks assurance, grants, queue versus assignment, tenant, and minimal context',async()=>{
  const missing=await fetch(origin+'/functions/v1/a6-task',{
    method:'POST',headers:{apikey:anon,'content-type':'application/json'},
    body:JSON.stringify({action:'CONTEXT',taskId:revisionKey(1)})
  });
  assert.equal(missing.status,401);
  assert.deepEqual(await missing.json(),{error:'AUTH_REQUIRED'});
  const invalid=await context({access_token:'invalid-fixture-session'},1);
  assert.equal(invalid.status,401);
  assert.deepEqual(invalid.data,{error:'AUTH_REQUIRED'});
  const ok=checked(await context(workerAal2,1));
  assert.deepEqual(Object.keys(ok.task).sort(),['id','severity','status','title','updated_at']);
  for(const [actor,id] of [[workerAal1,1],[workerAal2,2],[workerAal2,5],[workerAal2,7],[outsider,1],[traveler,3]]){
    const res=await context(actor,id);
    assert.equal(res.status,403);
    assert.deepEqual(res.data,{error:'FORBIDDEN'});
  }
});

test('real parallel requests commit exactly one status and decision audit; audit failure rolls back',async()=>{
  const t=await getTask(1);
  const update=(n,note,target=t)=>edge(workerAal2,{action:'STATUS',taskId:revisionKey(n),expected:target.updated_at,status:'DONE',note});
  assert.equal((await update(1,'')).status,422);
  const [a,b]=await Promise.all([update(1,'Synthetic decision'),update(1,'Synthetic decision')]);
  assert.deepEqual([a.status,b.status].sort(),[200,409]);
  const events=checked(await rest('/workflow_events?source_id=eq.'+revisionKey(1)+'&select=event_type,metadata',{key:service}));
  assert.equal(events.length,1);
  assert.equal(events[0].metadata.decision_note,'Synthetic decision');
  const original=await getTask(6);
  assert.equal((await update(6,'Synthetic audit rollback',original)).status,503);
  assert.deepEqual(await getTask(6),original);
  assert.deepEqual(checked(await rest('/workflow_events?source_id=eq.'+revisionKey(6)+'&select=id',{key:service})),[]);
});

test('Pilot scope and current server attestation are required for the same grant',async()=>{
  sql(`
    INSERT INTO public.role_grants(id,organization_id,user_id,role_code,participant_id,pilot_id,valid_from)
    VALUES ('30000000-0000-4000-8000-000000000008','20000000-0000-4000-8000-000000000001',
      :'worker','ser_lead','10000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001',clock_timestamp());
    INSERT INTO public.pilots VALUES
      ('60000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','ACTIVE'),
      ('60000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','ACTIVE');
    INSERT INTO public.pilot_participants VALUES
      ('60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','ACTIVE');
    INSERT INTO public.tasks(id,organization_id,participant_id,pilot_id,title,assignee_user_id,audience,task_type,workflow_key)
    VALUES
      ('40000000-0000-4000-8000-000000000008','20000000-0000-4000-8000-000000000001',
       '10000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','Pilot fixture',:'worker','STAFF','SER','ser_test_critical'),
      ('40000000-0000-4000-8000-000000000009','20000000-0000-4000-8000-000000000001',
       '10000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000002','Other pilot fixture',:'worker','STAFF','SER','ser_test_critical');
  `,['-v','worker='+actors.worker]);
  assert.equal((await context(workerAal2,8)).status,403);
  sql("INSERT INTO a6_task_private.attestations VALUES ('30000000-0000-4000-8000-000000000008','a6-example',NULL);");
  assert.equal((await context(workerAal2,8)).status,200);
  assert.equal((await context(workerAal2,9)).status,403);
  sql("UPDATE a6_task_private.attestations SET revoked_at=clock_timestamp() WHERE grant_id='30000000-0000-4000-8000-000000000008';");
  assert.equal((await context(workerAal2,8)).status,403);
});

test('A7: membership and active pilot are required for broad and participant-only critical grants on SELECT, CONTEXT and STATUS',async t=>{
  const org='20000000-0000-4000-8000-000000000001';
  const participant='10000000-0000-4000-8000-000000000001';
  const pilot='60000000-0000-4000-8000-000000000001';
  const otherPilot='60000000-0000-4000-8000-000000000002';
  sql(`
    INSERT INTO public.role_grants(id,organization_id,user_id,role_code,participant_id,valid_from)
    VALUES ('30000000-0000-4000-8000-000000000021','${org}',:'worker','ser_lead',NULL,clock_timestamp()),
           ('30000000-0000-4000-8000-000000000022','${org}',:'worker','ser_lead','${participant}',clock_timestamp());
    INSERT INTO a6_task_private.attestations VALUES
      ('30000000-0000-4000-8000-000000000021','a6-example',NULL),
      ('30000000-0000-4000-8000-000000000022','a6-example',NULL);
    INSERT INTO public.tasks(id,organization_id,participant_id,pilot_id,title,assignee_user_id,audience,task_type,workflow_key)
    VALUES ('40000000-0000-4000-8000-000000000021','${org}','${participant}','${otherPilot}','A7 fixture',:'worker','STAFF','SER','ser_test_critical'),
           ('40000000-0000-4000-8000-000000000022','${org}','${participant}',NULL,'A7 missing pilot',:'worker','STAFF','SER','ser_test_critical');
  `,['-v','worker='+actors.worker]);
  t.after(()=>{
    sql("DELETE FROM public.tasks WHERE id IN ('"+revisionKey(21)+"','"+revisionKey(22)+"'); "+
      "DELETE FROM public.role_grants WHERE id IN ('30000000-0000-4000-8000-000000000021','30000000-0000-4000-8000-000000000022');");
  });
  const revision=(await getTask(21)).updated_at;
  async function check(id,allowed,applyStatus=false){
    const row=await rest('/tasks?select=id&id=eq.'+revisionKey(id),{token:workerAal2.access_token});
    assert.equal(row.status,200);
    assert.equal(row.data.length,allowed?1:0);
    assert.equal((await context(workerAal2,id)).status,allowed?200:403);
    if(!allowed||applyStatus){
      const status=await edge(workerAal2,{action:'STATUS',taskId:revisionKey(id),expected:revision,status:'DONE',note:'Synthetic A7'});
      assert.equal(status.status,allowed?200:403);
    }
  }
  await check(21,false);
  await check(22,false);
  sql(`UPDATE public.role_grants SET revoked_at=clock_timestamp() WHERE id='30000000-0000-4000-8000-000000000021';`);
  await check(21,false);
  sql(`INSERT INTO public.pilot_participants VALUES ('${otherPilot}','${participant}','ACTIVE');
       UPDATE public.pilots SET status='CLOSED' WHERE id='${otherPilot}';`);
  await check(21,false);
  sql(`UPDATE public.pilots SET status='ACTIVE' WHERE id='${otherPilot}';`);
  await check(21,true);
  const lock=spawn('docker',['exec','-i','supabase_db_a6_readiness','psql','-U','postgres','-d','postgres','-X','-v','ON_ERROR_STOP=1'],{stdio:['pipe','pipe','inherit']});
  let output='';
  const ready=new Promise(resolve=>{lock.stdout.on('data',chunk=>{output+=chunk;if(output.includes('A7_MEMBERSHIP_LOCKED'))resolve(true)})});
  const closed=new Promise(resolve=>{lock.on('close',resolve);lock.on('error',()=>resolve(-1))});
  lock.stdin.end("BEGIN;\nUPDATE public.pilot_participants SET status='INACTIVE' WHERE pilot_id='"+otherPilot+"' AND participant_id='"+participant+"';\n"+
    "\\echo A7_MEMBERSHIP_LOCKED\nSELECT pg_sleep(1.5);\nCOMMIT;\n");
  assert.equal(await Promise.race([ready,closed.then(()=>false),retries(4000).then(()=>false)]),true);
  assert.equal((await edge(workerAal2,{action:'STATUS',taskId:revisionKey(21),expected:revision,status:'DONE',note:'Synthetic A7 race'})).status,403);
  assert.equal(await closed,0);
  assert.equal((await getTask(21)).updated_at,revision);
  await check(21,false);
  sql(`UPDATE public.pilot_participants SET status='ACTIVE' WHERE pilot_id='${otherPilot}' AND participant_id='${participant}';`);
  await check(21,true,true);
  sql(`UPDATE public.role_grants SET valid_until=clock_timestamp() WHERE id='30000000-0000-4000-8000-000000000022';`);
  await check(21,false);
  assert.equal((await context(workerAal2,6)).status,200,'Unrelated VÍA without a pilot stays available');
});

test('Concurrent grant revocation wins before an already-started status request',async()=>{
  const original=await getTask(6);
  const worker=spawn('docker',['exec','-i','supabase_db_a6_readiness','psql','-U','postgres','-d','postgres','-X','-v','ON_ERROR_STOP=1'],
    {stdio:['pipe','pipe','inherit']});
  let marker='',markReady,exitCode;
  const ready=new Promise(resolve=>{markReady=resolve});
  const close=new Promise(resolve=>{worker.on('close',code=>{exitCode=code;resolve()});worker.on('error',()=>{exitCode=-1;resolve()})});
  worker.stdout.on('data',chunk=>{marker+=chunk;if(marker.includes('A6_REVOCATION_READY'))markReady(true)});
  worker.stdin.end(
    "BEGIN;\nUPDATE public.role_grants SET revoked_at=clock_timestamp() WHERE id='30000000-0000-4000-8000-000000000001';\n"+
    "\\echo A6_REVOCATION_READY\nSELECT pg_sleep(1.5);\nCOMMIT;\n");
  const locked=await Promise.race([ready,close.then(()=>false),retries(4000).then(()=>false)]);
  assert.equal(locked,true,'Synthetic grant update has acquired the database row lock');
  const result=await edge(workerAal2,{action:'STATUS',taskId:revisionKey(6),expected:original.updated_at,status:'DONE',note:'Synthetic parallel decision'});
  await close;
  assert.equal(exitCode,0);
  assert.equal(result.status,403);
  assert.deepEqual(await getTask(6),original);
  assert.equal((await rest('/role_grants?id=eq.'+grantId,privileged('PATCH',{revoked_at:null}))).status,204);
});

test('A7: VÍA transfer requires separately authorized recipient, remains atomic, and grants no clinical access',async t=>{
  const p='10000000-0000-4000-8000-000000000001',org='20000000-0000-4000-8000-000000000001';
  const admin='30000000-0000-4000-8000-000000000031';
  const target='30000000-0000-4000-8000-000000000032';
  const row=revisionKey(31);
  t.after(()=>sql("DELETE FROM public.tasks WHERE id='"+row+"'; DELETE FROM public.role_grants WHERE id IN ('"+admin+"','"+target+"');"));
  sql(`
    INSERT INTO public.role_permissions VALUES ('via_owner','edit_via');
    INSERT INTO public.staff_profiles VALUES (:'other','${org}',true);
    INSERT INTO public.role_grants(id,organization_id,user_id,role_code,participant_id,valid_from) VALUES
      ('${admin}','${org}',:'other','system_admin',NULL,clock_timestamp()),
      ('${target}','${org}',:'worker','via_owner','${p}',clock_timestamp());
    INSERT INTO public.tasks(id,organization_id,participant_id,title,assignee_user_id,audience,task_type,workflow_key)
      VALUES ('${row}','${org}','${p}','Synthetic VÍA review',NULL,'STAFF','VIA','via_go_review');
    CREATE FUNCTION public.a7_fixture_fail_transfer() RETURNS trigger LANGUAGE plpgsql AS $proof$
    BEGIN
      IF NEW.metadata->>'reason'='Synthetic audit fault' THEN RAISE EXCEPTION 'Synthetic audit failure';END IF;
      RETURN NEW;
    END $proof$;
    CREATE TRIGGER a7_fixture_transfer_audit BEFORE INSERT ON public.workflow_events
      FOR EACH ROW EXECUTE FUNCTION public.a7_fixture_fail_transfer();
  `,['-v','other='+actors.other,'-v','worker='+actors.worker]);
  const elevatedAdmin=(await enroll(await signIn('other'))).session;
  const before=(await getTask(31)).updated_at;
  const payload={action:'REASSIGN_VIA_REVIEW',taskId:row,expected:before,targetUserId:actors.worker,reason:'Synthetic authorized review'};
  assert.equal((await context(elevatedAdmin,31)).status,403);
  assert.equal((await edge(outsider,payload)).status,403);
  assert.equal((await edge(elevatedAdmin,{...payload,targetUserId:actors.outsider})).status,403);
  assert.equal((await edge(elevatedAdmin,{...payload,reason:'Synthetic audit fault'})).status,503);
  assert.equal((await getTask(31)).updated_at,before);
  const moved=checked(await edge(elevatedAdmin,payload));
  assert.equal(moved.task.assignee_user_id,actors.worker);
  assert.equal((await context(elevatedAdmin,31)).status,403);
  assert.equal((await context(workerAal2,31)).status,200);
  assert.equal((await edge(elevatedAdmin,payload)).status,409);
  const events=checked(await rest('/workflow_events?source_id=eq.'+row+'&select=id,event_type',{key:service}));
  assert.deepEqual(events.map(x=>x.event_type),['VIA_REVIEW_REASSIGNED']);
});

test('expiry, profile deactivation and revoke apply to the same still-authenticated session',async()=>{
  const use=async(patch,path='/role_grants?id=eq.'+grantId)=>assert.equal((await rest(path,privileged('PATCH',patch))).status,204);
  await use({valid_until:new Date(Date.now()-1000).toISOString()});
  assert.equal((await context(workerAal2,1)).status,403);
  await use({valid_until:null});
  await use({active:false},'/staff_profiles?user_id=eq.'+actors.worker);
  assert.equal((await context(workerAal2,1)).status,403);
  await use({active:true},'/staff_profiles?user_id=eq.'+actors.worker);
  assert.equal((await context(workerAal2,1)).status,200);
  await use({revoked_at:new Date().toISOString()});
  assert.equal((await context(workerAal2,1)).status,403);
  assert.deepEqual(checked(await rest('/tasks?select=id',{token:workerAal2.access_token})),[]);
});

async function emailToken(key,type){
  const sent=await auth('/'+(type==='recovery'?'recover':'otp')+'?redirect_to='+encodeURIComponent(origin+'/portal/'),
    {method:'POST',body:{email:email(key),...(type==='recovery'?{}:{create_user:false})}});
  checked(sent);
  let link=null;
  for(let i=0;i<25&&!link;i++){
    const inbox=await fetch(mailpit+'/api/v1/messages',{signal:AbortSignal.timeout(5000)}).then(x=>x.json());
    const entry=inbox.messages?.find(x=>x.To?.some(t=>t.Address===email(key)) &&
      (type==='recovery'?/reset|recovery/i.test(x.Subject):/login|log in|magic/i.test(x.Subject)));
    if(entry){
      const message=await fetch(mailpit+'/api/v1/message/'+entry.ID,{signal:AbortSignal.timeout(5000)}).then(x=>x.json());
      const urls=(message.Text+'\n'+message.HTML).replaceAll('&amp;','&').match(/https?:\/\/[^\s<"']+/g)??[];
      for(const raw of urls){
        try{
          const u=new URL(raw);if(['localhost','127.0.0.1'].includes(u.hostname)&&u.port==='54321'&&
            u.pathname==='/auth/v1/verify'&&u.searchParams.get('type')===type){
            link=origin+u.pathname+u.search;break;
          }
        }catch{}
      }
    }
    if(!link)await retries(500);
  }
  assert.ok(link,'Expected local test email without displaying its contents');
  const verifyUrl=new URL(link);
  const verification=await api(verifyUrl.pathname+verifyUrl.search);
  assert.ok([302,303].includes(verification.status),'Auth link redirects');
  const returned=new URL(verification.location);
  assert.equal(returned.origin,origin);
  assert.equal(returned.pathname,'/portal/');
  const parts=new URLSearchParams(returned.hash.slice(1));
  const access_token=parts.get('access_token');
  assert.ok(access_token,'Expected local Auth bearer after valid link');
  const user=checked(await auth('/user',{token:access_token}));
  return {session:{user,access_token},verifyPath:verifyUrl.pathname+verifyUrl.search};
}

class Element {
  nodes=new Map();events=new Map();value='';style={};dataset={};open=false;isConnected=true;
  querySelector(k){if(!this.nodes.has(k))this.nodes.set(k,new Element());return this.nodes.get(k)}
  addEventListener(k,fn){this.events.set(k,fn)}
  setAttribute(){} focus(){} appendChild(){} showModal(){this.open=true} close(){this.open=false}
  fire(k){return this.events.get(k)?.({preventDefault(){}})}
}
async function recoveryUi(initialSession,factor) {
  let shared=initialSession;
  const src=readFileSync(new URL('../../../portal/app-ux.js',import.meta.url),'utf8');
  const start=src.indexOf('let recoveryDialogInstance=null;'), end=src.indexOf('function installRecoveryControls',start);
  assert.ok(start>=0&&end>start);
  const authenticated={
    onAuthStateChange(){},
    async getSession(){return {data:{session:shared},error:null}},
    async getUser(token){
      const res=await auth('/user',{token});
      return {data:{user:res.data},error:res.status===200?null:{status:res.status}};
    },
    mfa:{
      async listFactors(){
        const row=checked(await auth('/user',{token:shared.access_token}));
        return {data:{totp:row.factors?.filter(f=>f.factor_type==='totp')??[]},error:null};
      },
      async challenge({factorId}){return {data:await challenge(shared,factorId),error:null}},
      async verify({factorId,challengeId,code}){
        const res=await verify(shared,factorId,challengeId,code);
        if(res.status!==200)return {data:null,error:{status:res.status}};
        shared=res.data;return {data:res.data,error:null};
      }
    },
  };
  const location={replace(path){location.returnTo=path}};
  const ctx=vm.createContext({URL,atob,setTimeout,clearTimeout,fetch,document:{body:new Element(),createElement:()=>new Element()},
    location,SUPABASE_URL:origin,SUPABASE_PUBLISHABLE_KEY:anon,client:{auth:authenticated}});
  const dialog=vm.runInContext(src.slice(start,end)+'\nensureRecoveryDialog()',ctx);
  await dialog.beginRecovery(initialSession);
  assert.equal(dialog.dataset.recoveryState,'mfa');
  if(!factor){
    dialog.querySelector('#recoveryMfaCode').value='000000';
    await dialog.querySelector('#recoveryMfaForm').fire('submit');
    assert.equal(dialog.dataset.recoveryState,'blocked');
    return null;
  }
  dialog.querySelector('#recoveryMfaCode').value=totp(factor.secret);
  await dialog.querySelector('#recoveryMfaForm').fire('submit');
  assert.equal(dialog.dataset.recoveryState,'idle');
  assert.equal(tokenInfo(shared.access_token).aal,'aal2');
  dialog.querySelector('#recoveryPassword').value=updated;
  dialog.querySelector('#recoveryPassword2').value=updated;
  await dialog.querySelector('#passwordRecoveryForm').fire('submit');
  assert.equal(dialog.dataset.recoveryState,'success');
  assert.equal(location.returnTo,undefined);
  await dialog.querySelector('#recoveryContinue').fire('click');
  assert.equal(location.returnTo,'/portal/');
  return shared;
}

test('local SMTP recovery, real existing TOTP, bearer password update, explicit return and verified login',async()=>{
  const {session:recover,verifyPath}=await emailToken('worker','recovery');
  assert.equal(recover.user.id,actors.worker);
  assert.equal(tokenInfo(recover.access_token).aal,'aal1');
  const wrong=await challenge(recover,workerFactor.factor);
  const invalid=await verify(recover,workerFactor.factor,wrong.id,'invalid');
  assert.ok([400,422].includes(invalid.status),'Malformed code refused');
  // A verified TOTP interval can only be consumed once. Wait for the next interval before reuse.
  const currentCode=totp(workerFactor.secret);
  for(let i=0;i<32&&totp(workerFactor.secret)===currentCode;i++)await retries(1000);
  await recoveryUi(recover,workerFactor);
  const login=await signIn('worker',updated);
  assert.equal(login.user.id,actors.worker);
  const replay=await api(verifyPath);
  const dest=replay.location&&new URL(replay.location);
  assert.ok(replay.status>=400 || (dest && !new URLSearchParams(dest.hash.slice(1)).has('access_token')),'Used recovery link does not create another session');
});

test('non-enrolled recovery and OTP: upstream behavior is independently observed, candidate remains fail closed',async()=>{
  const own=await emailToken('traveler','recovery');
  assert.equal(own.session.user.id,actors.traveler);
  await recoveryUi(own.session,null);
  const probe=await auth('/user',{method:'PUT',token:own.session.access_token,body:{password:updated}});
  assert.ok([200,401,403,422].includes(probe.status),'Local Auth returns a defined result for a permitted non-enrolled test account');
  if(probe.status===200)assert.equal(probe.data.id,actors.traveler);
  console.log('Disposable Auth non-enrolled authenticated PUT status:',probe.status);
  const otp=await emailToken('other','magiclink');
  assert.equal(otp.session.user.id,actors.other);
});

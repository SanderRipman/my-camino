import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8');
const ops=read('./app-ops.js');
const bridge=read('./app-form-workflow-bridge.js');
const fast=read('./form-runner-task-fastpath.js');
for(const [name,source] of [['app-ops.js',ops],['app-form-workflow-bridge.js',bridge],['form-runner-task-fastpath.js',fast]])new vm.Script(source,{filename:name});
const MINA='29caf6ad-e7a4-4dbd-82bc-138d28300396';
const STAFF='fag-user';

async function card({assignee=null,stage='VIA',role='clinical_professional'}={}){
 const cardEl={dataset:{participantId:MINA}};
 const detail={querySelector(){return null},appendChild(b){this.html=b.innerHTML}};
 const client={
  auth:{getSession:async()=>({data:{session:{user:{id:STAFF}}}})},
  from:table=>({
   select(){return this},
   eq(){if(table==='role_grants')return Promise.resolve({data:[{role_code:role,participant_id:MINA,pilot_id:null,valid_until:null,revoked_at:null}]});return this},
   maybeSingle:async()=>({data:{id:MINA,stage}})
  })
 };
 const document={querySelector:s=>s==='.participant-card.active'?cardEl:s==='#participantDetail'?detail:null,createElement:()=>({style:{},querySelector:()=>null})};
 const context=vm.createContext({document,opsClient:client,opsBusy:false,lastEnhancedParticipant:null,
    pilotParticipants:[],tasks:assignee?[{participant_id:MINA,assignee_user_id:assignee,status:'OPEN',workflow_key:'via_go_review'}]:[],Date,setTimeout:()=>{}});
 const start=ops.indexOf('async function enhanceParticipantDetail(){'),end=ops.indexOf('\nsetTimeout(installOpsUi,50);',start);
 assert.ok(start>=0&&end>start,'extract actual production implementation');
 await vm.runInContext(ops.slice(start,end)+'\nenhanceParticipantDetail()',context);
 return detail.html||'';
}
const noTask=await card();
assert.match(noTask,/VÍA-avklaringen følges opp av ansvarlig/);
assert.doesNotMatch(noTask,/href="\.\/form-runner\.html\?key=individual_go_no_go/);
assert.doesNotMatch(noTask,/id="workflowGateButton"/);
const otherTask=await card({assignee:'another-via-owner'});
assert.doesNotMatch(otherTask,/href="\.\/form-runner\.html\?key=individual_go_no_go/);
assert.doesNotMatch(otherTask,/Åpne tildelt oppgave/);
const ownTask=await card({assignee:STAFF});
assert.match(ownTask,/Åpne tildelt oppgave/);
assert.match(ownTask,/href="\.\/#tasks"/);
assert.doesNotMatch(ownTask,/href="\.\/form-runner\.html\?key=individual_go_no_go/);
const postponed=await card({stage:'POSTPONED'});
assert.doesNotMatch(postponed,/href="\.\/form-runner\.html\?key=individual_go_no_go/);
const serGate=await card({stage:'GO'});
assert.match(serGate,/id="workflowGateButton"/,'existing server-owned SER gate remains');

const start=bridge.indexOf('function decisionTaskOpen(p)'),end=bridge.indexOf('function participantActions(p)',start);
assert.ok(start>=0&&end>start);
const context={session:{user:{id:STAFF}},DECISION_TASKS:new Set(['via_go_review']),
 currentTasks:()=>[{participant_id:MINA,assignee_user_id:'via-owner',status:'OPEN',workflow_key:'via_go_review'}]};
const fn=vm.runInNewContext(bridge.slice(start,end)+'\ndecisionTaskOpen',context);
assert.equal(fn({id:MINA}),false,'another worker review cannot become this staff next action');
context.currentTasks=()=>[{participant_id:MINA,assignee_user_id:STAFF,status:'OPEN',workflow_key:'via_go_review'}];
assert.equal(fn({id:MINA}),true);
assert.match(bridge,/href:'\.\/#tasks'/);
assert.match(bridge,/a\.href\|\|returnFormHref\(a\.key,p,null\)/);

assert.match(fast,/scopedDecisionRead=requestedKey==='individual_go_no_go'/);
assert.match(fast,/scopedRlsParticipantRead=scopedViaReadOnly\|\|scopedDecisionRead/);
assert.match(fast,/retryFormRead\(\(\)=>client\.from\('participants'\)/);
assert.match(fast,/client\.functions\.invoke\('case-command'/,'other sensitive context operations remain gated');
assert.match(fast,/if\(scopedRlsParticipantRead&&!grants\.some/,'RLS participant read never bypasses exact clinical/VIA role check');
assert.match(fast,/if\(scopedViaReadOnly\)\{/,'submitted roadmap still read-only');

let invoked=0,selected=false;
const elem=()=>({textContent:'',classList:{add(){},remove(){},toggle(){}}});
const ui=new Map([['#securityPill',elem()],['#runner',elem()],['#blocked',elem()]]);
const db={
 role_grants:[{role_code:'clinical_professional',participant_id:MINA,pilot_id:null,organization_id:'org',valid_until:null,revoked_at:null}],
 form_definitions:[{id:'def',key:'individual_go_no_go'}],
 form_versions:[{id:'ver',form_definition_id:'def',version:1}],
 pilots:[],pilot_participants:[],
 participants:{id:MINA,code_name:'Mina-UAT-01',organization_id:'org',stage:'VIA',active:true}
};
const client={
 auth:{getSession:async()=>({data:{session:{user:{id:STAFF}}}}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal2'}})}},
 functions:{invoke:async()=>{invoked++;throw Error('Case-command must not be invoked for ordinary individual GO form preflight')}},
 from:table=>{
   const query={select(){return this},eq(){return this},order(){return this},
     maybeSingle:async()=>({data:db[table],error:null}),
     then(onSuccess,onFailure){return Promise.resolve({data:db[table],error:null}).then(onSuccess,onFailure)}};
   return query;
 }
};
const workspace={insertBefore(){}};
const document={createElement:()=>({id:'',classList:{add(){}}}),querySelector:sel=>sel==='.workspace'?workspace:ui.get(sel)||null};
const route=vm.createContext({location:{search:'?key=individual_go_no_go&participant='+MINA,replace(){}},document,client,
  session:null,grants:[],participants:[],pilots:[],pilotParticipants:[],definitions:[],versions:[],
  initPromise:null,initSeq:0,active:g=>!g.revoked_at,retryFormRead:async fn=>await fn(),Date,Promise,setTimeout,clearTimeout,
  URLSearchParams,$:s=>ui.get(s),fillParticipants(){},fillPilots(){},fillForms(){},applyQuery:()=>true,syncPilotFromParticipant(){},
  chooseForm:async()=>{selected=true},requestedContextReturnHref:()=> './'});
vm.runInContext(fast,route);
await new Promise(resolve=>setTimeout(resolve,40));
assert.equal(invoked,0,'direct individual form avoids unrelated case-command staff roster');
assert.equal(route.participants[0]?.id,MINA,'participant came from exact caller-RLS query');
assert.equal(selected,true,'form selection is reached');
console.log('UAT 5L PASS: no premature GO shortcut, task ownership respected, direct individual form caller-RLS path, existing SER gate preserved.');

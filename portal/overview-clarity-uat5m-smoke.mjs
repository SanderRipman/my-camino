import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8');
const js=read('./app-overview-clarity-uat5m.js'),css=read('./overview-clarity-uat5m.css'),html=read('./index.html');
new vm.Script(js,{filename:'app-overview-clarity-uat5m.js'});
assert.match(html,/app-overview-clarity-uat5m\.js\?v=20261129m/);
assert.match(html,/overview-clarity-uat5m\.css\?v=20261129m/);
assert.ok(html.indexOf('app-overview-clarity-uat5m.js')>html.indexOf('<script src="./app.js'),'feature runs after portal + role/phase scripts');
assert.match(css,/container-type:inline-size/);
assert.match(css,/@container \(max-width:570px\)/);
assert.match(css,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important/);
assert.match(css,/white-space:normal!important/);
assert.match(css,/\.phase-count/);
assert.match(css,/\.phase-selected|process-step/);
assert.doesNotMatch(js,/\b(update|insert|upsert|delete)\s*\(/,'no table writes');
assert.doesNotMatch(js,/functions\.invoke|fetch\s*\(/,'no privileged Edge access');
assert.match(js,/view_sensitive_via/);
assert.match(js,/activeGrant\(g\)/);
assert.match(js,/assurance\?\.currentLevel!=='aal2'/);

const id='mina',outOfScope='other',owner='staff-owner';
function scenario({aal='aal2',scope=id,role='clinical_professional',active=true,
  uid=owner,staffActive=true,visible=[id],responseId=id,supabaseError=false}={}){
  let count=0,queryIds=null,note=null;
  const child={appendChild(n){note=n}};
  const row={
    querySelector(selector){
      if(selector==='b')return{textContent:'Mina-UAT-01'};
      if(selector==='div')return child;
      if(selector==='.aidme-via-owner-contact')return note;
      return null;
    }
  };
  const document={
    querySelectorAll:selector=>selector==='#groupPulse .pulse-row'?[row]:[],
    querySelector:()=>null,
    createElement:tag=>({
      tagName:tag.toUpperCase(),className:'',textContent:'',
      remove(){note=null}
    }),
    getElementById:selector=>['groupPulse','participantDetail'].includes(selector)?{}:null,
    addEventListener(){}
  };
  const client={
    from(table){
      assert.equal(table,'via_assessments');
      return{
        select(columns){assert.equal(columns,'participant_id,owner_user_id,updated_at');return this},
        in(field,ids){assert.equal(field,'participant_id');count++;queryIds=[...ids];return this},
        order(){return Promise.resolve(supabaseError?{error:{code:'42501'}}:
          {error:null,data:[{participant_id:responseId,owner_user_id:uid,updated_at:'2026-11-29T11:00:00Z'}]})}
      };
    }
  };
  const env={
    session:{user:{id:'clinical-user'}},assurance:{currentLevel:aal},
    participants:visible.map(p=>({id:p,code_name:p===id?'Mina-UAT-01':'Other',stage:'VIA'})),
    pilotParticipants:[],staffProfiles:[{user_id:owner,full_name:'VIA-ansvarlig',active:staffActive}],
    accessGrants:[{role_code:role,participant_id:scope,revoked_at:active?null:'2026-11-29T00:00:00Z'}],
    activeGrant:g=>!g.revoked_at,
    client,document,MutationObserver:class{observe(){}},window:{},
    renderAll:()=>{},selectedParticipantId:id,Set,Map,Promise
  };
  vm.createContext(env);
  vm.runInContext(js,env);
  return {
    env,
    async render(){env.renderAll();await new Promise(resolve=>setTimeout(resolve,10));return note?.textContent||''},
    label(){return note?.textContent||''},
    count:()=>count,ids:()=>queryIds
  };
}
{
 const s=scenario();assert.equal(await s.render(),'VÍA-eier: VIA-ansvarlig');
 assert.equal(s.count(),1);assert.deepEqual(s.ids(),[id]);
 s.env.assurance.currentLevel='aal1';s.env.window.AidMeOverviewClarity.paint();assert.equal(s.label(),'','name removed on step-down');
}
for(const args of [
  {aal:'aal1'}, {scope:outOfScope}, {active:false},
  {role:'ser_lead'}, {visible:[outOfScope]}
]){
 const s=scenario(args);assert.equal(await s.render(),'');
 assert.equal(s.count(),0,'no owner data query without correct role, participant scope and AAL2');
}
for(const args of [{uid:null},{staffActive:false},{responseId:outOfScope},{supabaseError:true}]){
 const s=scenario(args);assert.equal(await s.render(),'','do not invent owner or accept unrelated RLS data');
}
console.log('UAT 5M: AAL2 scoped owner label, AAL1/foreign/revoked/other role fail closed, no owner when missing, mobile 2-column CSS contract PASS');

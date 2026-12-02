import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const bridge=read('./app-form-workflow-bridge.js');
const viewer=read('./via-submitted-readonly.js');
const id='11111111-1111-4111-8111-111111111111';
const taskId='22222222-2222-4222-8222-222222222222';
const person={id,organization_id:'organization-fixture',code_name:'Synthetic person',active:true,stage:'VIA'};
const grant={organization_id:person.organization_id,role_code:'clinical_professional',participant_id:id};
const card='?key=via_roadmap&participant='+id+'&latest=1&returnView=participants';

function bridgeHarness(href='https://fixture.invalid/portal/', options={}){
  const views=[],replacements=[];
  const ctx=vm.createContext({window:{addEventListener(){}},document:{addEventListener(){},
    querySelector(){return {classList:{contains(){return false}}}}},
    URLSearchParams,URL,location:{href},history:{replaceState(_a,_b,url){replacements.push(String(url))}},
    setTimeout(){},hasRole:name=>name===(options.role??'clinical_professional'),isStaff:()=>true,
    assurance:{currentLevel:options.aal??'aal2'},participantById:key=>key===id&&options.visible!==false?person:null,
    selectedParticipantId:null,show:view=>views.push(view),renderParticipants:()=>views.push('rendered')
  });
  vm.runInContext(bridge.replace(/\}\)\(\);\s*$/,"window.contract={participantActions,returnFormHref,resumeParticipantCard};})();"),ctx);
  return {ctx,contract:ctx.window.contract,views,replacements};
}
test('staff participant card opens the dedicated SUBMITTED viewer without a fabricated task',()=>{
  const {contract}=bridgeHarness();
  const link=contract.participantActions(person).find(item=>item.label==='Se innsendt VÍA-veikart');
  assert.equal(link.href,'./via-submitted-readonly.html'+card);
  assert.ok(!link.href.includes('returnTask'));
  assert.ok(!bridgeHarness(undefined,{role:'program_lead'}).contract.participantActions(person).length);
  assert.equal(contract.returnFormHref('via_roadmap',person,{id:taskId},{latest:true}),
    './form-runner.html?key=via_roadmap&participant='+id+'&latest=1&returnTask='+taskId+'&returnView=tasks');
});
test('participant return only restores the exact currently visible, AAL2-scoped card',()=>{
  for(const flags of [{},{visible:false},{aal:'aal1'}]){
    const f=bridgeHarness('https://fixture.invalid/portal/?returnParticipant='+id,flags);
    f.contract.resumeParticipantCard();
    assert.deepEqual(f.views,flags.aal?[]:flags.visible===false?['overview']:['participants','rendered']);
    assert.equal(f.ctx.selectedParticipantId,!flags.aal&&flags.visible!==false?id:null);
    if(!flags.aal)assert.deepEqual(f.replacements,['https://fixture.invalid/portal/']);
  }
});
class Element{
  children=[];dataset={};hidden=true;attributes={};
  append(...values){this.children.push(...values)}
  replaceChildren(...values){this.children=values}
  setAttribute(key,value){this.attributes[key]=value}
}
async function viewerHarness(opts={}){
  const nodes=new Map(),tableReads=[],filters=[];
  const get=k=>{if(!nodes.has(k))nodes.set(k,new Element());return nodes.get(k)};
  const data={
    participants:person,
    role_grants:opts.grants??[grant],
    form_definitions:{id:'definition',title_no:'VÍA-veikart'},
    form_versions:[{id:'submitted-version',version:2,schema_json:{sections:[]}}],
    form_submissions:opts.missing?null:{participant_id:id,status:opts.formStatus??'SUBMITTED',form_version_id:'submitted-version',payload:{}},
  };
  const db={auth:{async getSession(){return {data:{session:{user:{id:'staff-fixture'},access_token:'fixture-token'}}}},
    onAuthStateChange(){},async getUser(){return {data:{user:{id:'staff-fixture'}}}},
    mfa:{async getAuthenticatorAssuranceLevel(){return {data:{currentLevel:opts.aal??'aal2'}}}}},
    from(table){
      tableReads.push(table);
      const q={select:()=>q,eq:(...args)=>{filters.push([table,...args]);return q},in:()=>q,order:()=>q,limit:()=>q,maybeSingle:()=>q,
        then(resolve){if(!opts.hang||table!=='participants')resolve(opts.forbidden&&table==='form_submissions'?{status:403,error:{code:'forbidden'}}:{data:data[table]})}};
      return q;
    }
  };
  const timers=new Map();let timer=0;
  const document={getElementById:get,querySelector:get,createElement:()=>new Element()};
  vm.runInNewContext(viewer,{URLSearchParams,window:{supabase:{createClient:()=>db}},document,
    location:{search:opts.query??card},setTimeout:(fn,ms)=>{timers.set(++timer,{fn,ms});return timer},clearTimeout:key=>timers.delete(key)});
  for(let i=0;i<130;i++)await Promise.resolve();
  return {get,tableReads,filters,timers};
}
test('both AAL2 staff roles see the same authorized SUBMITTED version and return independently',async()=>{
  const via=await viewerHarness({query:card.replace('returnView=participants','returnTask='+taskId+'&returnView=tasks'),
    grants:[{...grant,role_code:'via_owner'}]});
  const fag=await viewerHarness();
  for(const v of [via,fag]){
    assert.equal(v.get('viaStatus').dataset.state,'ready');
    assert.equal(v.get('viaReview').hidden,false);
    assert.ok(v.filters.some(x=>x.join(':')==='form_submissions:status:SUBMITTED'));
  }
  assert.equal(via.get('viaBackTop').href,'./?returnTask='+taskId+'&returnView=tasks');
  assert.equal(fag.get('viaBackTop').href,'./?returnParticipant='+id);
});
test('AAL1, wrong scope, revoked role, absent submission, denied response and DRAFT stop safely',async()=>{
  for(const options of [{aal:'aal1'},{grants:[{...grant,participant_id:'different-person'}]},
    {grants:[{...grant,revoked_at:'past'}]},{missing:true},{forbidden:true},{formStatus:'DRAFT'}]){
    const f=await viewerHarness(options);
    assert.equal(f.get('viaStatus').dataset.state,'error');
    assert.equal(f.get('viaReview').hidden,true);
    assert.equal(f.get('viaBackBottom').href,'./?returnParticipant='+id);
    if(options.aal||options.grants)assert.ok(!f.tableReads.includes('form_submissions'));
  }
});
test('viewer global timeout exits the spinner and keeps the exact card return',async()=>{
  const f=await viewerHarness({hang:true});
  [...f.timers.values()].find(x=>x.ms===15000).fn();
  assert.equal(f.get('viaStatus').dataset.state,'error');assert.match(f.get('viaStatus').textContent,/lang tid/);
  assert.equal(f.get('.via-view').attributes['aria-busy'],'false');
  assert.equal(f.get('viaReview').hidden,true);
  assert.equal(f.get('viaBackTop').href,'./?returnParticipant='+id);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {fieldAccess,intakeRoute,transferIntake} from './field-readiness.mjs';

const license={organization:'A',pilot:'april',status:'approved',starts:10,ends:20,seats:[{subject:'worker',kind:'staff',active:true}],modules:['team-log']};
const input={license,staff:{subject:'worker',organization:'A',active:true},
  grant:{subject:'worker',organization:'A',pilot:'april',revoked:false,starts:0,ends:20,modules:['team-log']},
  request:{subject:'worker',organization:'A',pilot:'april',aal:'aal2',module:'team-log',syntheticParticipants:true},now:15};

test('field license is time-, pilot-, role- and tenant-bound',()=>{
  assert.equal(fieldAccess(input),true);
  for(const patch of [{now:20},{grant:{...input.grant,revoked:true}},{staff:{...input.staff,active:false}},
    {request:{...input.request,organization:'B'}},{request:{...input.request,aal:'aal1'}},
    {request:{...input.request,module:'formal-go'}},{request:{...input.request,syntheticParticipants:false}},
    {license:{...license,seats:[]}}]){
    assert.equal(fieldAccess({...input,...patch}),false);
  }
});
test('tenant B is explicit even when the same identity also belongs to tenant A',()=>{
  const two={...input,license:{...license,organization:'B'},grant:{...input.grant,organization:'B'},
    staff:{...input.staff,organization:'B'},request:{...input.request,organization:'B'}};
  assert.equal(fieldAccess(two),true);
  assert.equal(fieldAccess({...two,grant:input.grant}),false);
});
test('interests route to N2, owner-reviewed CRM, or clarification only',()=>{
  const categories=['PARTICIPANT','PARTNER','FINANCIER','PROFESSIONAL','REFERRAL','OTHER','UNRECOGNIZED'];
  assert.deepEqual(categories.map(intakeRoute),['N2','CRM_REVIEW','CRM_REVIEW','CRM_REVIEW','CLARIFY','CLARIFY',null]);
});
function fixture(failAudit=false){
  const source={ref:'receipt-a',organization:'A',category:'PARTNER',route:'CRM_REVIEW',ownerApproved:true,
    email:'fiction@example.test',name:'Synthetic contact',interestText:'Not for CRM',sensitiveContext:'Not for CRM'};
  const db={leads:new Map(),events:[]};
  return {source,db,store:{async transaction(work){
    const leads=new Map(db.leads),events=[...db.events];
    const result=await work({
      async findIntake(org,ref){return org===source.organization&&ref===source.ref?source:null},
      async insertOnce(lead){
        const key=JSON.stringify([lead.organization_id,lead.source_type,lead.source_ref]);
        if(leads.has(key))return {created:false};
        leads.set(key,lead);return {created:true};
      },
      async audit(event){if(failAudit)throw Error('synthetic audit failure');events.push(event)},
    });
    db.leads=leads;db.events=events;return result;
  }}};
}
const owner={user:'owner',organization:'A',aal:'aal2',activeProjectOwner:true};
test('CRM transfer is owner-approved, same-tenant, deduplicated and data-minimized',async()=>{
  const {db,store,source}=fixture();
  const request={actor:owner,sourceRef:source.ref};
  assert.deepEqual(await transferIntake({...request,actor:{...owner,organization:'B'}},store),{status:'denied'});
  assert.deepEqual(await transferIntake({...request,actor:{...owner,aal:'aal1'}},store),{status:'denied'});
  source.ownerApproved=false;
  assert.deepEqual(await transferIntake(request,store),{status:'denied'});
  source.ownerApproved=true;
  assert.deepEqual(await transferIntake(request,store),{status:'created'});
  assert.deepEqual(await transferIntake(request,store),{status:'existing'});
  assert.equal(db.events.length,1);
  assert.equal(db.leads.size,1);
  assert.ok(!JSON.stringify([...db.leads.values()]).includes('Not for CRM'));
});
test('audit failure rolls back a proposed lead in the transaction fixture',async()=>{
  const {db,store,source}=fixture(true);
  await assert.rejects(transferIntake({actor:owner,sourceRef:source.ref},store),/synthetic audit failure/);
  assert.equal(db.events.length,0);assert.equal(db.leads.size,0);
});

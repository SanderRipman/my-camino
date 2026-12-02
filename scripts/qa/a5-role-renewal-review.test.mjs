import assert from 'node:assert/strict';
import test from 'node:test';

const approvedOrigins=new Set(['https://demo.aidme.no','https://my.aidme.no']);
const now=0, week=7*24*60*60*1000;
const frozen={id:'fictional-grant',principal:'fictional-principal',organization:'fixture-org',
  role:'clinical_professional',participant:'fixture-person',pilot:null,revokedAt:null,validUntil:week/2};
const mandate={organization:frozen.organization,active:true,role:'system_admin',aal:'aal2'};

function proposedExpiry({origin,actor,row,approved,confirmed,previousExpiry}){
  if(!approvedOrigins.has(origin)||actor?.active!==true||actor.aal!=='aal2'||actor.role!=='system_admin'||
     actor.organization!==approved?.organization||confirmed!==true||!row||row.revokedAt!==null||
     !Number.isFinite(row.validUntil)||row.validUntil<=now||row.validUntil!==previousExpiry)return null;
  for(const key of ['id','principal','organization','role','participant','pilot']){
    if(row[key]!==approved[key])return null;
  }
  return row.validUntil<now+week?now+week:null;
}
const input={origin:'https://demo.aidme.no',actor:mandate,row:frozen,approved:frozen,confirmed:true,previousExpiry:frozen.validUntil};
test('explicit active synthetic grant in exact organization and scope can be proposed for one week',()=>{
  assert.equal(proposedExpiry(input),week);
});
test('unknown origin and missing independent authorization are denied',()=>{
  for(const patch of [{origin:'https://preview.invalid'},{actor:{...mandate,aal:'aal1'}},{actor:{...mandate,active:false}},
    {actor:{...mandate,organization:'elsewhere'}},{confirmed:false}]){
    assert.equal(proposedExpiry({...input,...patch}),null);
  }
});
test('a revoked, expired, altered or concurrently changed grant is denied',()=>{
  for(const patch of [{revokedAt:now},{validUntil:now},{id:'other'},{pilot:'other'},{participant:null},
    {role:'system_admin'},{validUntil:week/3}]){
    assert.equal(proposedExpiry({...input,row:{...frozen,...patch}}),null);
  }
});
test('candidate never shortens an already longer expiry',()=>{
  assert.equal(proposedExpiry({...input,row:{...frozen,validUntil:week*2},previousExpiry:week*2}),null);
});

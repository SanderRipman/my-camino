(()=>{
'use strict';
// UAT 5M: readonly role-scoped VÍA owner presentation. Never a GO authority.
const VERSION='2026-11-29m',VIA_ROLES=new Set(['via_owner','clinical_professional']);
let ownerByParticipant=new Map(),seq=0;

function canView(p){
  if(!p||!session?.user?.id||assurance?.currentLevel!=='aal2')return false;
  if(!Array.isArray(participants)||!participants.some(row=>row.id===p.id))return false;
  return (accessGrants||[]).some(g=>activeGrant(g)&&VIA_ROLES.has(g.role_code)
    &&(!g.participant_id||g.participant_id===p.id)
    &&(!g.pilot_id||(pilotParticipants||[]).some(pp=>pp.participant_id===p.id&&pp.pilot_id===g.pilot_id&&pp.status==='ACTIVE')));
}
function nameFor(participantId){
  const p=(participants||[]).find(x=>x.id===participantId);
  if(!canView(p))return'';
  const uid=ownerByParticipant.get(participantId);
  if(!uid)return'';
  const profile=(staffProfiles||[]).find(s=>s.user_id===uid&&s.active===true);
  return typeof profile?.full_name==='string'?profile.full_name.trim().slice(0,110):'';
}
function paint(){
  document.querySelectorAll('#groupPulse .pulse-row').forEach(row=>{
    const code=row.querySelector('b')?.textContent?.trim();
    const p=(participants||[]).find(x=>x.code_name===code);
    const name=p?nameFor(p.id):'',body=row.querySelector('div');
    const existing=row.querySelector('.aidme-via-owner-contact');
    if(!body||!name){existing?.remove();return}
    let note=existing;
    if(!note){note=document.createElement('small');note.className='aidme-via-owner-contact';body.appendChild(note)}
    const message='VÍA-eier: '+name;
    if(note.textContent!==message)note.textContent=message;
  });
  const card=document.querySelector('#participantDetail #workflowGateCard');
  const p=(participants||[]).find(x=>x.id===selectedParticipantId);
  const name=p?nameFor(p.id):'';
  const existing=card?.querySelector('.aidme-via-owner-contact');
  if(!card||!name||!['VIA','READY_FOR_GO','POSTPONED'].includes(p?.stage)){existing?.remove();return}
  let note=existing;
  if(!note){
    note=document.createElement('p');note.className='aidme-via-owner-contact';
    const h=card.querySelector('h3');if(h)h.insertAdjacentElement('afterend',note);else card.appendChild(note);
  }
  const message='Registrert VÍA-eier: '+name;
  if(note.textContent!==message)note.textContent=message;
}
async function load(){
  const request=++seq;
  if(!session?.user?.id||assurance?.currentLevel!=='aal2'){
    ownerByParticipant=new Map();paint();return;
  }
  const scoped=(participants||[]).filter(canView).map(p=>p.id);
  if(!scoped.length){ownerByParticipant=new Map();paint();return}
  // Caller-RLS via_read + view_sensitive_via grants; no staff-roster service key
  // or task-assignee inference. A missing RLS result never becomes an owner.
  let result;
  try{
    result=await client.from('via_assessments')
      .select('participant_id,owner_user_id,updated_at')
      .in('participant_id',scoped)
      .order('updated_at',{ascending:false});
  }catch{return}
  if(request!==seq||!session?.user?.id||assurance?.currentLevel!=='aal2')return;
  if(result?.error){ownerByParticipant=new Map();paint();return}
  const rows=new Map();
  for(const record of result?.data||[]){
    if(!scoped.includes(record.participant_id)||rows.has(record.participant_id))continue;
    if(record.owner_user_id)rows.set(record.participant_id,record.owner_user_id);
  }
  ownerByParticipant=rows;paint();
}
const before=renderAll;
renderAll=function(...args){const result=before.apply(this,args);load();return result};
for(const id of ['groupPulse','participantDetail']){
  const node=document.getElementById(id);
  if(node)new MutationObserver(()=>paint()).observe(node,{subtree:true,childList:true});
}
document.addEventListener('aidme:phase-workspace-changed',paint);
window.AidMeOverviewClarity=Object.freeze({version:VERSION,refresh:load,paint});
})();

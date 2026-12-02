const staffSeats = new Set(['staff','partner','admin']);
const crmKinds = new Map([['PARTNER','PARTNER'],['FINANCIER','FINANCIER'],['PROFESSIONAL','PROFESSIONAL']]);
const knownModules = new Set(['route','team-log','training-checkin']);

export function fieldAccess({license,staff,grant,request,now}){
  if(!license||!grant||!staff||!request||!Number.isFinite(now))return false;
  return typeof request.organization==='string'&&request.organization.length>0&&
    typeof request.pilot==='string'&&request.pilot.length>0&&
    request.aal==='aal2'&&staff.active===true&&staff.subject===request.subject&&
    staff.organization===request.organization&&grant.organization===request.organization&&
    license.organization===request.organization&&license.status==='approved'&&
    Number.isFinite(license.starts)&&Number.isFinite(license.ends)&&license.starts<=now&&now<license.ends&&
    Array.isArray(license.seats)&&license.seats.filter(x=>x.kind!=='admin').length<=5&&
    license.seats.filter(x=>x.kind==='admin').length<=1&&
    license.seats.some(x=>x.subject===request.subject&&staffSeats.has(x.kind)&&x.active===true)&&
    license.pilot===request.pilot&&grant.pilot===request.pilot&&grant.subject===request.subject&&
    grant.revoked===false&&Number.isFinite(grant.starts)&&grant.starts<=now&&
    (grant.ends===null||(Number.isFinite(grant.ends)&&now<grant.ends))&&
    knownModules.has(request.module)&&Array.isArray(license.modules)&&license.modules.includes(request.module)&&
    Array.isArray(grant.modules)&&grant.modules.includes(request.module)&&request.syntheticParticipants===true;
}

export function intakeRoute(category){
  if(category==='PARTICIPANT')return 'N2';
  if(crmKinds.has(category))return 'CRM_REVIEW';
  if(category==='REFERRAL'||category==='OTHER')return 'CLARIFY';
  return null;
}

export async function transferIntake({actor,sourceRef}, store){
  if(!actor?.user||!actor?.organization||actor.aal!=='aal2'||actor.activeProjectOwner!==true||
     !sourceRef||typeof sourceRef!=='string')return {status:'denied'};
  return store.transaction(async tx=>{
    const source=await tx.findIntake(actor.organization,sourceRef);
    if(!source||source.ref!==sourceRef||source.organization!==actor.organization||source.route!=='CRM_REVIEW'||
       source.ownerApproved!==true||!crmKinds.has(source.category)||
       typeof source.name!=='string'||!source.name.trim()||
       typeof source.email!=='string'||!source.email.includes('@'))return {status:'denied'};

    // The adapter must enforce uniqueness on organization + source_type + source_ref.
    const lead=await tx.insertOnce({
      organization_id:source.organization,owner_user_id:actor.user,display_name:source.name,
      email:source.email,relationship_type:crmKinds.get(source.category),status:'NEW',
      source_type:'PUBLIC_INTAKE',source_ref:source.ref,data_class:'BUSINESS_CONTACT',
    });
    if(lead.created)await tx.audit({actor:actor.user,organization:source.organization,sourceRef:source.ref,kind:'CRM_TRANSFER'});
    return {status:lead.created?'created':'existing'};
  });
}

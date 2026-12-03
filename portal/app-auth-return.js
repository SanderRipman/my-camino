(()=>{
'use strict';

const AUTH_RETURN_KEY='aidme:return-intent:v1';
const AUTH_RETURN_MAX_AGE_MS=30*60*1000;
let authReturnBusy=false;
let authReturnEpoch=0;
let lastObservedSession=null;

function authReturnIdentity(session){
  try{
    const payload=session?.access_token?.split('.')[1];
    const claims=JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/')));
    if(claims.sub!==session?.user?.id||!claims.sub||!claims.session_id||!(claims.exp*1000>Date.now()))return null;
    return {userId:claims.sub,sessionId:claims.session_id,aal:claims.aal};
  }catch{return null}
}
function sameAuthReturnSession(a,b){
  return !!a&&!!b&&a.userId===b.userId&&a.sessionId===b.sessionId;
}
function ownsRecoveryReturn(){return window.aidmeRecoveryBootstrapPending?.()===true||window.aidmeRecoveryOwnsReturn?.()===true}

function readAuthReturnIntent(){
  try{
    const raw=sessionStorage.getItem(AUTH_RETURN_KEY);if(!raw)return null;
    const value=JSON.parse(raw),target=String(value?.target||''),createdAt=Number(value?.createdAt||0);
    const url=new URL(target,location.origin);
    const age=Date.now()-createdAt;
    if(!target.startsWith('/portal/')||url.origin!==location.origin||!url.pathname.startsWith('/portal/')||
        !Number.isFinite(createdAt)||!createdAt||age<0||age>AUTH_RETURN_MAX_AGE_MS){clearAuthReturnIntent();return null}
    const binding=value.userId&&value.sessionId?{userId:value.userId,sessionId:value.sessionId}:null;
    return{target,createdAt,binding};
  }catch{try{sessionStorage.removeItem(AUTH_RETURN_KEY)}catch{}return null}
}
function clearAuthReturnIntent(){try{sessionStorage.removeItem(AUTH_RETURN_KEY)}catch{}}
function ensureAuthReturnNotice(){
  const host=document.querySelector('#view-security');if(!host||host.querySelector('#authReturnNotice'))return;
  const box=document.createElement('article');box.id='authReturnNotice';box.className='preview-strip';
  box.innerHTML='<strong>Fortsett der du slapp.</strong> Bekreft Authenticator. Når tofaktor er godkjent, går du tilbake til oppgaven/skjemaet du åpnet.<div class="form-actions"><button id="cancelAuthReturn" class="ghost" type="button">Avbryt og bli her</button></div>';
  host.prepend(box);
  box.querySelector('#cancelAuthReturn')?.addEventListener('click',()=>{clearAuthReturnIntent();box.remove()});
}
async function maybeResumeAuthReturn({routeToSecurity=true}={}){
  if(authReturnBusy||ownsRecoveryReturn())return false;
  const intent=readAuthReturnIntent();if(!intent)return false;
  authReturnBusy=true;
  try{
    const epoch=authReturnEpoch;
    const before=await client.auth.getSession();
    const currentSession=before.data?.session,identity=authReturnIdentity(currentSession);
    if(before.error||!identity)return false;
    if(intent.binding&&!sameAuthReturnSession(intent.binding,identity)){clearAuthReturnIntent();return false}
    const verified=await client.auth.getUser(currentSession.access_token);
    if(verified.error||verified.data?.user?.id!==identity.userId)return false;
    const assurance=await client.auth.mfa.getAuthenticatorAssuranceLevel(currentSession.access_token);
    const after=await client.auth.getSession();
    const latest=readAuthReturnIntent();
    if(ownsRecoveryReturn()||epoch!==authReturnEpoch||!latest||latest.target!==intent.target||
        latest.createdAt!==intent.createdAt||after.error||assurance.error||
        !sameAuthReturnSession(identity,authReturnIdentity(after.data?.session))||
        after.data.session.access_token!==currentSession.access_token||
        (latest.binding&&!sameAuthReturnSession(latest.binding,identity)))return false;
    if(!latest.binding)sessionStorage.setItem(AUTH_RETURN_KEY,JSON.stringify({
      target:intent.target,createdAt:intent.createdAt,userId:identity.userId,sessionId:identity.sessionId
    }));
    if(identity.aal==='aal2'&&assurance.data?.currentLevel==='aal2'){
      clearAuthReturnIntent();
      location.replace(intent.target);
      return true;
    }
    if(routeToSecurity&&document.querySelector('#appView')&&!document.querySelector('#appView')?.classList.contains('hidden')){
      show('security');
      ensureAuthReturnNotice();
    }
    return false;
  }catch{return false}finally{authReturnBusy=false}
}

const authReturnRenderAll=renderAll;
renderAll=function(){
  authReturnRenderAll();
  setTimeout(()=>maybeResumeAuthReturn(),0);
};

const authReturnVerifyExistingFactor=verifyExistingFactor;
verifyExistingFactor=async function(code){
  await authReturnVerifyExistingFactor(code);
  await maybeResumeAuthReturn({routeToSecurity:false});
};

const authReturnVerifyEnrollment=verifyEnrollment;
verifyEnrollment=async function(code){
  await authReturnVerifyEnrollment(code);
  await maybeResumeAuthReturn({routeToSecurity:false});
};

client.auth.onAuthStateChange((event,value)=>{
  const observed=authReturnIdentity(value);
  if(event==='SIGNED_OUT'||event==='PASSWORD_RECOVERY'||
      (lastObservedSession&&!sameAuthReturnSession(lastObservedSession,observed)))authReturnEpoch++;
  lastObservedSession=observed;
  setTimeout(()=>maybeResumeAuthReturn(),80);
});
setTimeout(()=>maybeResumeAuthReturn(),250);
})();

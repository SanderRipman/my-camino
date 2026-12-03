(()=>{
'use strict';

const UX_VERSION='2026-12-02-a7';

function addUxStyles(){
  if(document.querySelector('link[data-aidme-ux]'))return;
  const link=document.createElement('link');
  link.rel='stylesheet';link.href=`./ux.css?v=${UX_VERSION}`;link.dataset.aidmeUx='1';
  document.head.appendChild(link);
}

function setAuthMessage(text,type='info'){
  const el=document.querySelector('#authMessage');if(!el)return;
  el.textContent=text;el.classList.remove('auth-error','auth-success','auth-info');
  el.classList.add(type==='error'?'auth-error':type==='success'?'auth-success':'auth-info');
  if(type==='error'){el.setAttribute('role','alert');el.setAttribute('aria-live','assertive');}
}

function installAuthFeedback(){
  const msg=document.querySelector('#authMessage');if(!msg)return;
  const classify=()=>{
    const t=(msg.textContent||'').toLowerCase();
    msg.classList.remove('auth-error','auth-success','auth-info');
    if(!t)return;
    if(t.includes('ikke godkjent')||t.includes('kunne ikke')||t.includes('feil')){msg.classList.add('auth-error');msg.setAttribute('role','alert');msg.setAttribute('aria-live','assertive');}
    else if(t.includes('sjekk e-posten')||t.includes('sendt')||t.includes('endret'))msg.classList.add('auth-success');
    else msg.classList.add('auth-info');
  };
  new MutationObserver(classify).observe(msg,{childList:true,characterData:true,subtree:true});classify();
}

let recoveryDialogInstance=null;
/* A7R: UI/session continuity guard only; server Auth/RLS remains authoritative. */
const AidMeAuthA7R=(()=>{
  'use strict';
  const origins=['https://demo.aidme.no','https://my.aidme.no'];
  const intentKey='aidme:recovery-intent:a7r';
  const normalizeEmail=value=>String(value??'').trim().toLowerCase();
  const validEmail=value=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  const environment=origin=>origins.includes(origin)?(origin===origins[0]?'Demo':'Produksjon'):null;
  function identity(value){
    try{
      const payload=value?.access_token?.split('.')[1];
      const c=JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/')));
      if(!c.sub||c.sub!==value?.user?.id||!c.session_id||!['aal1','aal2'].includes(c.aal)||!(c.exp*1000>Date.now()))return null;
      return {userId:c.sub,sessionId:c.session_id,aal:c.aal};
    }catch{return null}
  }
  const same=(a,b)=>!!a&&!!b&&a.userId===b.userId&&a.sessionId===b.sessionId;
  async function bound(auth,expected=null,exactToken=null){
    const first=await auth.getSession(),s=first.data?.session,i=identity(s);
    if(first.error||!i||(expected&&!same(expected,i))||(exactToken&&s.access_token!==exactToken))return null;
    const verified=await auth.getUser(s.access_token),u=verified.data?.user;
    const last=await auth.getSession();
    if(verified.error||u?.id!==i.userId||last.error||last.data?.session?.access_token!==s.access_token||!same(i,identity(last.data?.session)))return null;
    const email=normalizeEmail(u.email);if(!validEmail(email))return null;
    return {identity:i,accessToken:s.access_token,email};
  }
  function classify(result,aal){
    const all=result?.data?.all;
    if(result?.error||!Array.isArray(all)||all.some(f=>!f?.id||!['verified','unverified'].includes(f.status)||!f.factor_type)||!['aal1','aal2'].includes(aal))return {kind:'unknown',verified:[],pending:[]};
    const verified=all.filter(f=>f.status==='verified'),pending=all.filter(f=>f.status==='unverified');
    const totp=verified.filter(f=>f.factor_type==='totp');
    if(verified.length)return {kind:aal==='aal2'?'verified-aal2':totp.length?'verified-aal1':'unsupported',verified:totp,pending};
    if(aal==='aal2')return {kind:'unknown',verified:[],pending};
    if(pending.length)return {kind:pending.length===1&&pending[0].factor_type==='totp'?'pending':'unsupported',verified:[],pending};
    return {kind:'none',verified:[],pending:[]};
  }
  async function snapshot(auth,expected=null,exactToken=null){
    const b=await bound(auth,expected,exactToken);if(!b)return null;
    const [factors,assurance]=await Promise.all([auth.mfa.listFactors(),auth.mfa.getAuthenticatorAssuranceLevel(b.accessToken)]);
    const after=await bound(auth,b.identity,b.accessToken);
    if(!after||assurance.error||assurance.data?.currentLevel!==b.identity.aal)return null;
    return {...b,...classify(factors,b.identity.aal),assurance:assurance.data};
  }
  function selectFactor(s,choice,mode){
    const list=mode==='pending'&&s?.kind==='pending'?s.pending:mode==='verified'&&s?.kind==='verified-aal1'?s.verified:[];
    return list.find(f=>f.id===choice)||(list.length===1&&!choice?list[0]:null);
  }
  async function digest(email){const data=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalizeEmail(email)));return Array.from(new Uint8Array(data),x=>x.toString(16).padStart(2,'0')).join('')}
  async function rememberIntent(storage,email,origin,now=Date.now()){
    if(!environment(origin)||!validEmail(email))return false;
    try{storage.setItem(intentKey,JSON.stringify({origin,emailHash:await digest(email),createdAt:now}));return true}catch{return false}
  }
  async function checkIntent(storage,email,origin,now=Date.now()){
    try{
      const raw=storage.getItem(intentKey);if(!raw)return 'missing';
      const x=JSON.parse(raw),age=now-x.createdAt;
      if(!Number.isFinite(age)||age<0||age>30*60*1000){storage.removeItem(intentKey);return 'missing'}
      if(x.origin!==origin||!environment(origin)||x.emailHash!==await digest(email))return 'mismatch';
      return 'matched';
    }catch{return 'unknown'}
  }
  async function confirmRecovery({storage,email,typedEmail,origin,expectedOrigin}){
    if(!environment(origin)||origin!==expectedOrigin||!validEmail(email)||normalizeEmail(typedEmail)!==normalizeEmail(email))return false;
    const intent=await checkIntent(storage,email,origin);
    return intent==='matched'||intent==='missing';
  }
  function createFlight(){let busy=false;return {get busy(){return busy},async run(fn){if(busy)return {skipped:true};busy=true;try{return await fn()}finally{busy=false}}}}
  return {normalizeEmail,validEmail,environment,identity,same,bound,classify,snapshot,selectFactor,rememberIntent,checkIntent,confirmRecovery,intentKey,createFlight};
})();

window.AidMeAuthA7R=AidMeAuthA7R;
let recoveryOwnsReturn=false;
window.aidmeRecoveryOwnsReturn=()=>recoveryOwnsReturn;

function recoveryIdentity(value){
  try{
    const payload=value?.access_token?.split('.')[1];
    if(!payload)return null;
    const claims=JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/')));
    if(typeof claims.sub!=='string'||!claims.sub||claims.sub!==value.user?.id||
       typeof claims.session_id!=='string'||!claims.session_id||
       !['aal1','aal2'].includes(claims.aal)||!Number.isFinite(claims.exp))return null;
    return {userId:claims.sub,sessionId:claims.session_id,aal:claims.aal,expiresAt:claims.exp*1000};
  }catch{return null}
}

function sameRecoverySession(expected,actual){
  return !!expected&&!!actual&&expected.userId===actual.userId&&expected.sessionId===actual.sessionId;
}

async function verifiedRecoverySession(expected){
  const {data,error}=await client.auth.getSession();
  const current=data?.session, identity=recoveryIdentity(current);
  if(error||!sameRecoverySession(expected,identity)||identity.expiresAt<=Date.now())return null;
  const checked=await client.auth.getUser(current.access_token);
  if(checked?.error||checked?.data?.user?.id!==identity.userId)return null;
  const latest=await client.auth.getSession();
  if(latest?.error||latest?.data?.session?.access_token!==current.access_token||identity.expiresAt<=Date.now())return null;
  const email=AidMeAuthA7R.normalizeEmail(checked.data.user.email);if(!AidMeAuthA7R.validEmail(email))return null;
  return {identity,accessToken:current.access_token,email};
}

async function recoveryParticipantOnly(bound){
  const headers={apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:`Bearer ${bound.accessToken}`};
  async function read(table,columns){
    const url=new URL('/rest/v1/'+table,SUPABASE_URL);
    url.searchParams.set('select',columns);
    url.searchParams.set('user_id','eq.'+bound.identity.userId);
    if(table==='participants')url.searchParams.set('active','eq.true');
    const response=await fetch(url,{headers,redirect:'error',credentials:'omit',cache:'no-store'});
    if(!response.ok)return null;
    const rows=await response.json();
    return Array.isArray(rows)?rows:null;
  }
  const [participants,grants]=await Promise.all([
    read('participants','id'),read('role_grants','valid_from,valid_until,revoked_at')
  ]);
  const now=Date.now();
  return participants?.length===1&&Array.isArray(grants)&&grants.every(grant=>
    !!grant.revoked_at||Date.parse(grant.valid_from)>now||
    (grant.valid_until!==null&&Date.parse(grant.valid_until)<=now));
}

async function checkRecoveryAccess(expected){
  const bound=await verifiedRecoverySession(expected);
  if(!bound)return null;
  const {data,error}=await client.auth.mfa.listFactors();
  const factors=data?.all;
  if(error||!Array.isArray(factors)||factors.some(f=>!['verified','unverified'].includes(f?.status)))return null;
  const verified=factors.filter(f=>f.status==='verified');
  let mode;
  if(verified.length){
    if(bound.identity.aal==='aal2')mode='password';
    else if(verified.some(f=>f.factor_type==='totp'&&f.id))mode='mfa';
  }else if(factors.length===0&&bound.identity.aal==='aal1'&&await recoveryParticipantOnly(bound)){
    mode='password';
  }
  const latest=await client.auth.getSession();
  return mode&&!latest.error&&latest.data?.session?.access_token===bound.accessToken&&
    bound.identity.expiresAt>Date.now()?{...bound,mode,verifiedTotp:verified.filter(f=>f.factor_type==='totp'&&f.id)}:null;
}

async function updateRecoveryPassword(password,accessToken){
  // Same Auth operation as updateUser, bound to the verified bearer rather than a later storage read.
  const response=await fetch(new URL('/auth/v1/user',SUPABASE_URL),{
    method:'PUT',redirect:'error',credentials:'omit',cache:'no-store',
    headers:{apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json','X-Supabase-Api-Version':'2024-01-01'},
    body:JSON.stringify({password})
  });
  const body=await response.json();
  return {ok:response.ok,status:response.status,code:body?.code??body?.error_code,userId:body?.id};
}

window.aidmeA7rPasswordUpdate=updateRecoveryPassword;
function ensureRecoveryDialog(){
  if(recoveryDialogInstance){
    if(!recoveryDialogInstance.isConnected)document.body.appendChild(recoveryDialogInstance);
    return recoveryDialogInstance;
  }
  const dialog=document.createElement('dialog');dialog.id='passwordRecoveryDialog';dialog.className='task-dialog recovery-dialog';
  dialog.innerHTML=`<div class="dialog-shell"><div class="dialog-head"><div><p class="eyebrow">Kontogjenoppretting</p><h2>Velg nytt passord</h2></div></div>
    <p id="recoveryAccount" class="privacy-note" role="status" aria-live="polite">Kontrollerer konto…</p><form id="recoveryIdentityForm" hidden><p>Bekreft hvilken konto og hvilket miljø du ba om lenken fra.</p><label><span>Full e-postadresse (inkludert eventuell +tag)</span><input id="recoveryExpectedEmail" type="email" autocomplete="off" required></label><label><span>Miljø du ba om lenken fra</span><select id="recoveryExpectedOrigin" required><option value="">Velg miljø</option><option value="https://demo.aidme.no">Demo · demo.aidme.no</option><option value="https://my.aidme.no">Produksjon · my.aidme.no</option></select></label><button class="primary" type="submit">Bekreft konto og miljø</button></form><form id="recoveryMfaForm" hidden><label><span>Velg Authenticator</span><select id="recoveryFactorChoice"></select></label><p>Bekreft med Authenticator før du velger nytt passord.</p><label><span>Kode fra Authenticator</span><input id="recoveryMfaCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label><button id="recoveryVerify" class="primary" type="submit">Bekreft kode</button><p id="recoveryMfaHelp" class="privacy-note">Mistet tilgang til Authenticator? Kontakt din AidMe-ansvarlige for trygg hjelp.</p></form>
    <form id="passwordRecoveryForm" hidden><p>Bruk minst 12 tegn. Begge feltene må være like.</p><label><span>Nytt passord</span><input id="recoveryPassword" type="password" minlength="12" autocomplete="new-password" required></label><label><span>Gjenta nytt passord</span><input id="recoveryPassword2" type="password" minlength="12" autocomplete="new-password" required></label><button class="primary" type="submit">Lagre nytt passord</button></form>
    <p id="passwordRecoveryMessage" class="message" role="status" aria-live="polite"></p><div class="dialog-actions"><button id="recoveryContinue" class="primary" type="button" hidden>Fortsett til portalen</button><button id="recoveryCancel" class="ghost" type="button">Lukk</button></div></div>`;
  document.body.appendChild(dialog);recoveryDialogInstance=dialog;
  const form=dialog.querySelector('#passwordRecoveryForm'),first=dialog.querySelector('#recoveryPassword'),second=dialog.querySelector('#recoveryPassword2');
  const submit=form.querySelector('button[type="submit"]'),next=dialog.querySelector('#recoveryContinue'),message=dialog.querySelector('#passwordRecoveryMessage');
  const mfa=dialog.querySelector('#recoveryMfaForm'),mfaCode=dialog.querySelector('#recoveryMfaCode'),verify=dialog.querySelector('#recoveryVerify'),cancel=dialog.querySelector('#recoveryCancel');
  const unknown='Vi fikk ikke bekreftet om passordet ble oppdatert. Prøv å logge inn med det nye passordet i et separat privat vindu. Hvis det ikke fungerer, be om en ny lenke.';
  const inactive='Gjenopprettingsøkten kan ikke bekreftes. Be om en ny lenke for riktig konto.';
  let state='closed',expected=null,timer=null,started=false,dispatched=false,recoveryOwner=null;
  const confirmForm=dialog.querySelector('#recoveryIdentityForm'),accountText=dialog.querySelector('#recoveryAccount'),typedEmail=dialog.querySelector('#recoveryExpectedEmail'),expectedOrigin=dialog.querySelector('#recoveryExpectedOrigin');
  const factorChoice=dialog.querySelector('#recoveryFactorChoice');
  let confirmedEmail=null,confirmedOrigin=null;
  function showVerifiedAccount(bound){accountText.textContent=bound.email+' · '+(AidMeAuthA7R.environment(location.origin)||'Ukjent miljø')+' ('+location.origin+')'}
  function populateFactors(factors){
    factorChoice.replaceChildren();
    if(factors.length>1){const o=document.createElement('option');o.value='';o.textContent='Velg riktig Authenticator';factorChoice.append(o)}
    for(const f of factors){const o=document.createElement('option');o.value=f.id;o.textContent=f.friendly_name||'Authenticator '+(factors.indexOf(f)+1);factorChoice.append(o)}
    factorChoice.parentElement.hidden=factors.length<2;factorChoice.required=factors.length>1;
  }
  async function confirmed(bound){
    return !!bound&&confirmedEmail===bound.email&&confirmedOrigin===location.origin&&await AidMeAuthA7R.confirmRecovery({storage:localStorage,email:bound.email,typedEmail:confirmedEmail,origin:location.origin,expectedOrigin:confirmedOrigin});
  }
  confirmForm.addEventListener('submit',async event=>{
    event.preventDefault();if(state!=='confirm')return;
    const email=AidMeAuthA7R.normalizeEmail(typedEmail.value),origin=expectedOrigin.value;
    wait('checking','Kontrollerer konto og miljø…',()=>feedback('blocked',inactive));
    try{
      const bound=await checkRecoveryAccess(expected);
      if(state!=='checking')return;
      const ok=bound&&await AidMeAuthA7R.confirmRecovery({storage:localStorage,email:bound.email,typedEmail:email,origin:location.origin,expectedOrigin:origin});
      if(state!=='checking')return;
      if(!ok){feedback('blocked','Konto eller miljø samsvarer ikke med forventet gjenoppretting. Ingen passordendring er utført. Lukk og kontakt AidMe ved behov.');return}
      confirmedEmail=bound.email;confirmedOrigin=origin;typedEmail.value='';expectedOrigin.value='';
      if(bound.mode==='mfa'){populateFactors(bound.verifiedTotp);feedback('mfa','Bekreft eksisterende Authenticator for denne kontoen.')}else feedback('idle','Konto og miljø bekreftet. Velg nytt passord.');
    }catch{if(state==='checking')feedback('blocked',inactive)}
  });


  function clearInputs(){first.value='';second.value='';mfaCode.value=''}
  function feedback(value,text){
    clearTimeout(timer);timer=null;state=value;dialog.dataset.recoveryState=value;message.textContent=text;
    const pending=['checking','verifying','pending'].includes(value);
    dialog.setAttribute('aria-busy',String(pending));
    confirmForm.hidden=value!=='confirm';confirmForm.style.display=confirmForm.hidden?'none':'';
    form.hidden=value!=='idle';form.style.display=value==='idle'?'':'none';
    mfa.hidden=!['mfa','verifying'].includes(value);mfa.style.display=mfa.hidden?'none':'';
    next.hidden=value!=='success';next.style.display=next.hidden?'none':'';
    submit.disabled=value!=='idle';first.disabled=submit.disabled;second.disabled=submit.disabled;
    verify.disabled=value!=='mfa';mfaCode.disabled=verify.disabled;
    cancel.hidden=value==='pending'||value==='success';cancel.style.display=cancel.hidden?'none':'';
    if(['closed','blocked','unknown'].includes(value)){expected=null;confirmedEmail=null;confirmedOrigin=null;typedEmail.value='';expectedOrigin.value='';accountText.textContent='Konto ikke bekreftet';clearInputs()}
    if(value==='mfa')mfaCode.focus();
    if(value==='success')next.focus();
  }

  function stop(){
    if(state==='pending'&&dispatched)feedback('unknown',unknown);
    else if(state==='success')feedback('blocked','Passordet ble endret. Logg inn på nytt med riktig konto for å fortsette.');
    else if(!['closed','unknown','blocked'].includes(state))feedback('blocked',inactive);
  }
  function wait(value,text,onTimeout){
    feedback(value,text);timer=setTimeout(()=>{if(state===value)onTimeout()},20000);
  }
  async function begin(value){
    if(started)return;
    started=true;expected=recoveryIdentity(value);recoveryOwner=expected;
    if(!dialog.open)dialog.showModal();
    if(!expected){feedback('blocked',inactive);return}
    wait('checking','Kontrollerer gjenopprettingsøkten…',()=>feedback('blocked',inactive));
    try{
      const bound=await checkRecoveryAccess(expected);
      if(state!=='checking')return;
      if(!bound){feedback('blocked','Kontotilgangen kunne ikke bekreftes. Kontakt din AidMe-ansvarlige for trygg hjelp.');return}
      showVerifiedAccount(bound);feedback('confirm','Kontroller at dette er riktig konto og miljø.');
    }catch{if(state==='checking')feedback('blocked',inactive)}
  }

  client.auth.onAuthStateChange((event,value)=>{
    if(expected&&(event==='SIGNED_OUT'||(value&&!sameRecoverySession(expected,recoveryIdentity(value)))))stop();
  });
  // Closing is a terminal recovery action, never an implicit sign-out of an unknown account.
  let recoveryClosing=false;
  async function close(){
    if(state==='pending'||state==='success'||state==='closed'||recoveryClosing)return;
    recoveryClosing=true;
    feedback('blocked','Avslutter gjenoppretting sikkert…');
    cancel.disabled=true;
    const safeExit='En annen eller ukjent økt kan være aktiv. Ingen annen konto logges ut. Lukk denne fanen og åpne portalen i et separat privat vindu.';
    try{
      const first=await client.auth.getSession();
      if(first.error||!first.data||!Object.hasOwn(first.data,'session')){feedback('blocked',safeExit);return}
      const current=first.data.session;
      if(current!==null){
        if(!sameRecoverySession(recoveryOwner,recoveryIdentity(current))){feedback('blocked',safeExit);return}
        const verified=await verifiedRecoverySession(recoveryOwner);
        if(!verified||verified.accessToken!==current.access_token){feedback('blocked',safeExit);return}
        const last=await client.auth.getSession();
        if(last.error||last.data?.session?.access_token!==verified.accessToken||!sameRecoverySession(recoveryOwner,recoveryIdentity(last.data?.session))){feedback('blocked',safeExit);return}
        const result=await client.auth.signOut({scope:'local'});
        if(result.error){feedback('blocked',safeExit);return}
      }
      // A known signed-out state is safe even when no recoveryOwner exists (expired link/reload).
      // Recheck after any sign-out/await. A newly active or unreadable account must not be resumed.
      const final=await client.auth.getSession();
      if(final.error||final.data?.session!==null){feedback('blocked',safeExit);return}
      window.aidmeClearRecoveryHold?.();
      feedback('closed','');dialog.close();location.replace('/portal/');
    }catch{feedback('blocked',safeExit)}finally{recoveryClosing=false;cancel.disabled=false}
  }
  dialog.addEventListener('cancel',event=>{event.preventDefault();close()});
  dialog.addEventListener('close',stop);
  cancel.addEventListener('click',close);
  next.addEventListener('click',async()=>{
    if(state!=='success'||!dialog.isConnected||next.disabled)return;
    next.disabled=true;
    try{
      const result=await client.auth.getSession();
      if(state!=='success')return;
      if(result?.error||!sameRecoverySession(expected,recoveryIdentity(result?.data?.session))){stop();return}
      window.aidmeClearRecoveryHold?.();feedback('closed','');dialog.close();location.replace('/portal/');
    }catch{if(state==='success')stop()}
  });
  mfa.addEventListener('submit',async event=>{
    event.preventDefault();if(state!=='mfa')return;
    const code=mfaCode.value.trim();mfaCode.value='';
    if(!/^\d{6}$/.test(code)){feedback('mfa','Skriv inn seks sifre fra Authenticator.');return}
    wait('verifying','Kontrollerer koden…',()=>feedback('blocked','Sikkerhetskontrollen tok for lang tid. Be om en ny lenke.'));
    try{
      if(!await verifiedRecoverySession(expected)){if(state==='verifying')feedback('blocked',inactive);return}
      if(state!=='verifying')return;
      const factors=await client.auth.mfa.listFactors();
      if(state!=='verifying')return;
      if(factors?.error){feedback('mfa','Kunne ikke kontrollere Authenticator. Prøv igjen.');return}
      const list=factors?.data?.all?.filter(item=>item.status==='verified'&&item.factor_type==='totp'&&item.id)||[];
      const factor=list.find(item=>item.id===factorChoice.value)||(list.length===1&&!factorChoice.value?list[0]:null);
      if(!factor){feedback('blocked','Ingen verifisert Authenticator er tilgjengelig. Kontakt din AidMe-ansvarlige for trygg hjelp.');return}
      const challenge=await client.auth.mfa.challenge({factorId:factor.id});
      if(state!=='verifying')return;
      if(challenge?.error||!challenge?.data?.id){feedback('mfa','Kunne ikke starte sikkerhetsbekreftelsen. Prøv igjen.');return}
      const current=await verifiedRecoverySession(expected);
      if(state!=='verifying')return;
      if(!current||!await confirmed(current)||state!=='verifying'||(await verifiedRecoverySession(expected))?.accessToken!==current.accessToken){feedback('blocked',inactive);return}
      const result=await client.auth.mfa.verify({factorId:factor.id,challengeId:challenge.data.id,code});
      if(state!=='verifying')return;
      if(result?.error||!result?.data?.access_token){feedback('mfa','Koden ble ikke godkjent eller er utløpt. Prøv med en ny kode.');return}
      const elevated=await verifiedRecoverySession(expected);
      if(state!=='verifying')return;
      const verified=recoveryIdentity({access_token:result.data.access_token,user:{id:expected?.userId}});
      if(!elevated||elevated.identity.aal!=='aal2'||!sameRecoverySession(expected,verified)||verified.aal!=='aal2'){
        feedback('blocked',inactive);return;
      }
      feedback('idle','Authenticator er bekreftet. Du kan velge nytt passord.');first.focus();
    }catch{if(state==='verifying')feedback('blocked',inactive)}
  });

  form.addEventListener('submit',async event=>{
    event.preventDefault();if(state!=='idle')return;
    const password=first.value;
    if(password!==second.value){message.textContent='Passordene er ikke like.';return}
    if(password.length<12){message.textContent='Bruk minst 12 tegn.';return}
    clearInputs();dispatched=false;
    wait('pending','Kontrollerer økten og lagrer…',()=>feedback(dispatched?'unknown':'blocked',dispatched?unknown:inactive));
    try{
      const bound=await checkRecoveryAccess(expected);
      if(state!=='pending')return;
      if(!bound||!await confirmed(bound)){feedback('blocked',inactive);return}
      if(state!=='pending')return;
      if((await verifiedRecoverySession(expected))?.accessToken!==bound.accessToken||state!=='pending'){feedback('blocked',inactive);return}
      if(bound.mode==='mfa'){populateFactors(bound.verifiedTotp);feedback('mfa','Bekreft Authenticator før passordet lagres.');return}
      dispatched=true;
      const result=await updateRecoveryPassword(password,bound.accessToken);
      if(state!=='pending')return;
      if(!dialog.isConnected){feedback('unknown',unknown);return}
      if(result.status===401&&result.code==='insufficient_aal'){
        feedback('blocked','Passordet ble ikke endret. Kontoen krever en sterkere sikkerhetsbekreftelse. Be om en ny lenke eller kontakt din AidMe-ansvarlige.');return;
      }
      if(result.status===401&&['session_expired','session_not_found','bad_jwt'].includes(result.code)){feedback('blocked',inactive);return}
      if([400,422].includes(result.status)&&result.code==='weak_password'){feedback('idle','Passordet oppfyller ikke sikkerhetskravene. Velg et annet passord.');return}
      if([400,422].includes(result.status)&&result.code==='same_password'){feedback('idle','Velg et passord som er forskjellig fra det du bruker nå.');return}
      if(result.ok&&result.userId===expected?.userId){feedback('success','Passordet er endret for '+bound.email+' · '+AidMeAuthA7R.environment(location.origin)+'.');return}
      feedback('unknown',unknown);
    }catch{if(state==='pending')feedback(dispatched?'unknown':'blocked',dispatched?unknown:inactive)}
  });

  dialog.beginRecovery=begin;dialog.blockRecovery=()=>{started=true;if(!dialog.open)dialog.showModal();feedback('blocked','Gjenopprettingslenken kunne ikke bekreftes. Ingen passordendring er utført. Velg Lukk for trygg avslutning. Hvis en annen eller ukjent konto er aktiv, må du bruke et separat privat vindu.')};
  feedback('closed','');
  return dialog;
}

function recoveryRedirectTarget(origin){
  return ['https://demo.aidme.no','https://my.aidme.no'].includes(origin)?origin+'/portal/':null;
}

function installRecoveryControls(){
  const form=document.querySelector('#loginForm');if(!form||document.querySelector('#forgotPasswordButton'))return;
  const row=document.createElement('div');row.className='auth-help-row';
  row.innerHTML=`<button id="forgotPasswordButton" class="auth-link" type="button">Glemt passord?</button><button id="forgotUsernameButton" class="auth-link" type="button">Glemt e-post?</button>`;
  form.appendChild(row);
  const note=document.createElement('div');note.id='usernameHelp';note.className='auth-inline-help hidden';note.textContent='AidMe bruker hele e-postadressen du ble invitert med, inkludert eventuell +tag. Kontakt AidMe hvis du ikke husker adressen.';form.appendChild(note);
  row.querySelector('#forgotUsernameButton').addEventListener('click',()=>note.classList.toggle('hidden'));
  const button=row.querySelector('#forgotPasswordButton'),flight=AidMeAuthA7R.createFlight();
  button.addEventListener('click',async()=>{
    if(flight.busy)return;
    const email=AidMeAuthA7R.normalizeEmail(document.querySelector('#email')?.value);
    const redirectTo=recoveryRedirectTarget(location.origin);
    if(!AidMeAuthA7R.validEmail(email)){setAuthMessage('Skriv inn hele e-postadressen først.','error');document.querySelector('#email')?.focus();return}
    if(!redirectTo){setAuthMessage('Åpne demo.aidme.no eller my.aidme.no for å be om en ny lenke.','error');return}
    if(!window.confirm('Send lenke for nytt passord til '+email+' på '+AidMeAuthA7R.environment(location.origin)+'?'))return;
    await flight.run(async()=>{
      button.disabled=true;setAuthMessage('Sender sikker lenke for '+email+'…','info');
      try{
        await AidMeAuthA7R.rememberIntent(localStorage,email,location.origin);
        await client.auth.resetPasswordForEmail(email,{redirectTo});
      }catch{/* Same result text for provider/network errors; never disclose account existence. */}
      finally{button.disabled=false;setAuthMessage('Hvis '+email+' er registrert og forespørselen ble mottatt, får du en lenke. Sjekk riktig mottaker og miljø.','info')}
    });
  });
  function onRecovery(recoverySession){
    recoveryOwnsReturn=true;
    try{sessionStorage.removeItem('aidme:return-intent:v1');sessionStorage.removeItem('aidme:participant-protected-target:v1')}catch{}
    const dialog=ensureRecoveryDialog();
    setTimeout(()=>dialog.beginRecovery(recoverySession),0);
  }
  client.auth.onAuthStateChange((event,recoverySession)=>{if(event==='PASSWORD_RECOVERY'){window.aidmeTakeRecoverySession?.();onRecovery(recoverySession)}});
  const early=window.aidmeTakeRecoverySession?.();if(early)onRecovery(early);
  // A malformed/expired recovery URL must not silently open an ordinary existing account.
  if(window.aidmeRecoveryBootstrapPending?.()&&!early)setTimeout(async()=>{
    if(recoveryOwnsReturn)return;
    try{await client.auth.getSession()}catch{}
    if(!recoveryOwnsReturn&&window.aidmeRecoveryBootstrapPending?.()){
      recoveryOwnsReturn=true;ensureRecoveryDialog().blockRecovery();
    }
  },0);
}

function ensureSevenDayOption(){
  const select=document.querySelector('#analysisPeriod');if(!select||select.querySelector('option[value="7"]'))return;
  const o=document.createElement('option');o.value='7';o.textContent='7 dager';select.insertBefore(o,select.firstChild);
}

function formatChartDate(dateString){
  const d=new Date(`${dateString}T12:00:00`);return new Intl.DateTimeFormat('nb-NO',{day:'2-digit',month:'2-digit'}).format(d);
}

function installChartReadout(canvas){
  if(!canvas||canvas.dataset.readoutInstalled)return;canvas.dataset.readoutInstalled='1';
  let readout=canvas.parentElement?.querySelector('.chart-readout');if(!readout){readout=document.createElement('div');readout.className='chart-readout';readout.textContent='Trykk eller pek på et punkt for eksakt dato og verdi.';canvas.insertAdjacentElement('afterend',readout)}
  const handle=evt=>{
    const points=canvas.__aidmeChartPoints||[];if(!points.length)return;
    const rect=canvas.getBoundingClientRect();const touch=evt.touches?.[0];const cx=(touch?.clientX??evt.clientX)-rect.left,cy=(touch?.clientY??evt.clientY)-rect.top;
    let best=null,dist=Infinity;for(const p of points){const d=(p.x-cx)**2+(p.y-cy)**2;if(d<dist){dist=d;best=p}}
    if(best&&Math.sqrt(dist)<34)readout.textContent=`${best.label} · ${formatChartDate(best.date)} · ${Number(best.value).toFixed(1).replace('.0','')}/10`;
  };
  canvas.addEventListener('pointermove',handle);canvas.addEventListener('pointerdown',handle);canvas.addEventListener('touchstart',handle,{passive:true});
}

function installImprovedCharts(){
  // Override the original canvas renderer while preserving the existing series/data model.
  drawChart=function(canvas,series){
    if(!canvas)return;const rect=canvas.getBoundingClientRect();if(rect.width<40){setTimeout(()=>drawChart(canvas,series),80);return}
    const dpr=Math.max(1,Math.min(2,window.devicePixelRatio||1)),cssW=Math.max(280,rect.width),cssH=Math.max(260,parseInt(canvas.getAttribute('height'))||300);
    canvas.width=Math.round(cssW*dpr);canvas.height=Math.round(cssH*dpr);const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,cssW,cssH);
    const pad={l:38,r:14,t:18,b:42},cw=cssW-pad.l-pad.r,ch=cssH-pad.t-pad.b;
    ctx.strokeStyle='#d8d7d0';ctx.fillStyle='#66737b';ctx.font='11px system-ui';ctx.lineWidth=1;
    for(let yv=0;yv<=10;yv+=2){const py=pad.t+ch*(1-yv/10);ctx.beginPath();ctx.moveTo(pad.l,py);ctx.lineTo(cssW-pad.r,py);ctx.stroke();ctx.fillText(String(yv),8,py+4)}
    const allDates=[...new Set(series.flatMap(s=>s.values.map(v=>v.date)))].sort();
    if(!allDates.length){ctx.fillText('Ingen målinger i valgt periode.',pad.l,pad.t+30);canvas.__aidmeChartPoints=[];installChartReadout(canvas);return}
    const x=d=>pad.l+(allDates.length===1?cw/2:cw*allDates.indexOf(d)/(allDates.length-1)),y=v=>pad.t+ch*(1-Number(v)/10),points=[];
    series.forEach((s,i)=>{ctx.strokeStyle=s.color||CHART_COLORS[i%CHART_COLORS.length];ctx.lineWidth=s.dashed?2:2.5;ctx.setLineDash(s.dashed?[6,5]:[]);ctx.beginPath();s.values.forEach((v,j)=>{const px=x(v.date),py=y(v.value);if(j===0)ctx.moveTo(px,py);else ctx.lineTo(px,py)});ctx.stroke();ctx.setLineDash([]);s.values.forEach(v=>{const px=x(v.date),py=y(v.value);ctx.fillStyle=s.color||CHART_COLORS[i%CHART_COLORS.length];ctx.beginPath();ctx.arc(px,py,3.5,0,Math.PI*2);ctx.fill();points.push({x:px,y:py,date:v.date,value:v.value,label:s.label})})});
    const days=Number(document.querySelector('#analysisPeriod')?.value||30),maxTicks=days<=14?14:days<=30?8:7,step=Math.max(1,Math.ceil(allDates.length/maxTicks));ctx.fillStyle='#66737b';ctx.font='10px system-ui';
    allDates.forEach((d,i)=>{if(i%step!==0&&i!==allDates.length-1)return;const px=x(d);ctx.save();ctx.translate(px,cssH-10);ctx.rotate(allDates.length>10?-0.45:0);ctx.fillText(formatChartDate(d),allDates.length>10?-22:-12,0);ctx.restore()});
    canvas.__aidmeChartPoints=points;installChartReadout(canvas);
  };
  const redraw=()=>{if(document.querySelector('#view-analysis')?.classList.contains('active'))renderAnalysis();if(document.querySelector('#view-overview')?.classList.contains('active'))renderOverviewChart()};
  let timer;window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(redraw,120)});
}

function taskAttention(t){const open=['OPEN','IN_PROGRESS','WAITING'].includes(t.status),overdue=open&&t.due_at&&new Date(t.due_at)<new Date();return overdue||severity(t)==='RED'?'RED':severity(t)==='YELLOW'?'YELLOW':'GREEN'}
function updateMobileAttention(){
  let bar=document.querySelector('#mobileAttentionBar');if(!bar){bar=document.createElement('div');bar.id='mobileAttentionBar';bar.className='mobile-attention-bar';document.querySelector('.preview-strip')?.insertAdjacentElement('afterend',bar)}if(!bar)return;
  const open=(tasks||[]).filter(t=>['OPEN','IN_PROGRESS','WAITING'].includes(t.status)),red=open.filter(t=>taskAttention(t)==='RED').length,yellow=open.filter(t=>taskAttention(t)==='YELLOW').length;
  bar.innerHTML=`<button type="button" data-attention="RED" class="attention-chip red"><b>${red}</b> kritisk/forfalt</button><button type="button" data-attention="YELLOW" class="attention-chip yellow"><b>${yellow}</b> trenger avklaring</button><button type="button" data-attention="ALL" class="attention-chip neutral"><b>${open.length}</b> åpne</button>`;
  bar.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>openTaskFocus(b.dataset.attention)));
}

function openTaskFocus(focus='ALL'){
  taskFilter='OPEN';show('tasks');renderTaskLists();
  const heading=document.querySelector('#tasksHeading');if(heading)heading.textContent=focus==='RED'?'Kritiske / forfalte oppgaver':focus==='YELLOW'?'Oppgaver som trenger avklaring':'Tildelte oppgaver';
  document.querySelectorAll('#taskList .task-row').forEach(row=>{const t=tasks.find(x=>x.id===row.dataset.taskId);if(!t)return;const att=taskAttention(t);row.classList.toggle('ux-filter-hidden',focus!=='ALL'&&att!==focus)});
}

function makeCardInteractive(el,label,handler){if(!el||el.dataset.uxInteractive)return;el.dataset.uxInteractive='1';el.tabIndex=0;el.setAttribute('role','button');el.setAttribute('aria-label',label);el.addEventListener('click',handler);el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();handler()}})}
function installDrilldowns(){
  makeCardInteractive(document.querySelector('#metricOpen')?.closest('.metric'),'Åpne alle oppgaver',()=>openTaskFocus('ALL'));
  makeCardInteractive(document.querySelector('#metricRed')?.closest('.metric'),'Åpne kritiske og forfalte oppgaver',()=>openTaskFocus('RED'));
  makeCardInteractive(document.querySelector('#metricYellow')?.closest('.metric'),'Åpne oppgaver som trenger avklaring',()=>openTaskFocus('YELLOW'));
  makeCardInteractive(document.querySelector('#metricParticipants')?.closest('.metric'),isStaff()?'Åpne aktive deltakere':'Se frivillig informasjon og skjemaer',()=>show(isStaff()?'participants':'forms'));
}

function logicalGateFor(p){
  if(!p)return null;
  if(['VIA','READY_FOR_GO','INTEREST'].includes(p.stage))return{label:'Åpne individuell GO / NO-GO',href:`./form-runner.html?key=individual_go_no_go&participant=${encodeURIComponent(p.id)}`,hint:'GO / NO-GO må avklares før SER-plass kan bekreftes.'};
  if(['GO','GO_WITH_CONDITIONS'].includes(p.stage))return{label:'Kontroller Pilot-GO',href:`./form-runner.html?key=pilot_go&participant=${encodeURIComponent(p.id)}`,hint:'Pilot-GO og navngitt VIDA-eier må være lukket før SER starter.'};
  if(p.stage==='SER')return{label:'Åpne SER-arbeidsflate',href:'./pilot-ops.html',hint:'Operativ dag, rute, gruppe og sikkerhet håndteres i SER-arbeidsflaten.'};
  if(p.stage==='VIDA')return{label:'Åpne VIDA-plan',href:`./form-runner.html?key=vida_plan&participant=${encodeURIComponent(p.id)}`,hint:'VIDA er én levende plan med navngitt eier og neste konkrete handling.'};
  return null;
}

function enhanceTaskDialog(id){
  const body=document.querySelector('#taskDialogBody');if(!body||body.querySelector('.task-crosslinks'))return;const t=tasks.find(x=>x.id===id),p=participantById(t?.participant_id),pilot=pilotById(t?.pilot_id),gate=logicalGateFor(p);if(!t)return;
  const box=document.createElement('div');box.className='task-crosslinks';
  box.innerHTML=`<p class="eyebrow">Snarveier og neste logiske steg</p><div class="crosslink-grid">${p?`<button type="button" data-cross="participant">Deltaker · ${escapeHtml(p.code_name)}</button><a href="./owners.html?participant=${encodeURIComponent(p.id)}">Ansvar / eiere</a>`:''}${pilot?`<a href="./pilot-ops.html?pilot=${encodeURIComponent(pilot.id)}">Gruppe / pilot · ${escapeHtml(pilot.name)}</a>`:''}${gate?`<a class="gate-link" href="${gate.href}">${escapeHtml(gate.label)}</a>`:''}</div>${gate?`<p class="gate-hint">${escapeHtml(gate.hint)}</p>`:''}<p class="privacy-note">Felter som krever formell beslutning endres via riktig gate/skjema – ikke ved å omgå prosessen i oppgavekortet.</p>`;
  body.appendChild(box);box.querySelector('[data-cross="participant"]')?.addEventListener('click',()=>{selectedParticipantId=p.id;document.querySelector('#taskDialog')?.close();show('participants');renderParticipants()});
}

function installTaskDialogEnhancement(){
  const original=openTask;openTask=function(id){original(id);enhanceTaskDialog(id)};
}

function installUxRefresh(){
  const original=renderAll;renderAll=function(){original();updateMobileAttention();installDrilldowns();ensureSevenDayOption()};
  // If data is already on screen when this extension loads.
  setTimeout(()=>{updateMobileAttention();installDrilldowns();ensureSevenDayOption()},100);
}

addUxStyles();installAuthFeedback();installRecoveryControls();ensureRecoveryDialog();ensureSevenDayOption();installImprovedCharts();installTaskDialogEnhancement();installUxRefresh();
})();

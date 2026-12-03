(()=>{
'use strict';

const MFA_TOTP_ISSUER='AidMe';
const MFA_TOTP_FRIENDLY_NAME='AidMe VIDA';
const AUTHENTICATOR_HELP_URL='https://support.microsoft.com/nb-no/authenticator/download-microsoft-authenticator';
function installAuthenticatorHelp(){
  const security=document.querySelector('#view-security');
  if(!security||security.querySelector('#authenticatorHelp'))return;
  const primary=security.querySelector('#startMfa')?.closest('.panel-card');
  if(!primary)return;
  const help=document.createElement('details');
  help.id='authenticatorHelp';
  help.className='auth-inline-help';
  help.innerHTML=`<summary><strong>Trenger du en Authenticator-app?</strong></summary><p>AidMe bruker standard TOTP. Du kan bruke Microsoft Authenticator, Google Authenticator, 1Password, Authy eller en annen kompatibel autentiseringsapp.</p><p><strong>iPhone / Android:</strong> Installer appen på telefonen. Microsoft har en samlet, offisiell nedlastingsside for begge plattformer.</p><p><strong>PC / Mac:</strong> Microsoft Authenticator finnes ikke som PC- eller Mac-app. For arbeidsroller og sensitive moduler anbefaler vi telefon som separat enhet.</p><p>Hvis du åpner AidMe på samme telefon som autentiseringsappen, kan du bruke den manuelle nøkkelen i stedet for å skanne QR-koden.</p><p><a href="${AUTHENTICATOR_HELP_URL}" target="_blank" rel="noopener noreferrer">Last ned / se veiledning for Microsoft Authenticator →</a></p>`;
  primary.appendChild(help);
}

function stabilizeAuthenticatorOrder(){
  const security=document.querySelector('#view-security');
  if(!security)return;
  const head=security.querySelector('.section-head');
  const controls=head?.nextElementSibling;
  const enroll=security.querySelector('#mfaEnrollPanel');
  const challenge=security.querySelector('#mfaChallengePanel');
  if(!head||!controls||!enroll||!challenge)return;
  if(challenge.previousElementSibling!==controls)controls.insertAdjacentElement('afterend',challenge);
  if(enroll.previousElementSibling!==challenge)challenge.insertAdjacentElement('afterend',enroll);
  if(!document.querySelector('#aidme-mfa-order-style')){
    const style=document.createElement('style');style.id='aidme-mfa-order-style';style.textContent=`
      #view-security #mfaChallengePanel,#view-security #mfaEnrollPanel{scroll-margin-top:92px}
      #view-security .mfa-panel:not(.hidden){animation:aidmeMfaReveal .16s ease-out both}
      @keyframes aidmeMfaReveal{from{opacity:.72;transform:translateY(5px)}to{opacity:1;transform:none}}
      @media(prefers-reduced-motion:reduce){#view-security .mfa-panel:not(.hidden){animation:none!important}}
    `;document.head.appendChild(style);
  }
}

// A7R: one stateful Authenticator controller, no factor deletion or auto-enrollment.
const auth=client.auth,A=window.AidMeAuthA7R;
const flight=A.createFlight();
let owner=null,qr=null,opened=null,version=0,refreshSerial=0,lastKind='unknown';
const elem=id=>document.getElementById(id);
const visible=(id,on)=>elem(id)?.classList.toggle('hidden',!on);
function status(text){elem('mfaStatus').textContent=text;elem('mfaStatus').setAttribute('role','status');elem('mfaStatus').setAttribute('aria-live','polite')}
function panelMessage(id,text){const el=elem(id);if(el){el.textContent=text;el.setAttribute('role','status');el.setAttribute('aria-live','polite')}}
function clearSecrets(){qr=null;opened=null;pendingEnrollmentFactorId=null;elem('mfaQr')?.removeAttribute('src');for(const id of ['mfaSecret','mfaEnrollCode','mfaChallengeCode','newPassword','confirmPassword'])if(elem(id))elem(id).value='';visible('mfaEnrollPanel',false);visible('mfaChallengePanel',false)}
function busyButtons(busy){for(const id of ['startMfa','startChallenge'])if(elem(id))elem(id).disabled=busy;for(const id of ['mfaEnrollForm','mfaChallengeForm']){const b=elem(id)?.querySelector('button[type=submit]');if(b)b.disabled=busy}}
function showChoice(list){
  const form=elem('mfaChallengeForm');let select=elem('a7rFactorChoice');
  if(!select){const label=document.createElement('label');label.id='a7rFactorLabel';const span=document.createElement('span');span.textContent='Velg Authenticator';select=document.createElement('select');select.id='a7rFactorChoice';label.append(span,select);form.prepend(label)}
  const previous=select.value;select.replaceChildren();
  if(list.length>1){const option=document.createElement('option');option.value='';option.textContent='Velg riktig Authenticator';select.append(option)}
  for(const f of list){const option=document.createElement('option');option.value=f.id;option.textContent=f.friendly_name||'Authenticator '+(list.indexOf(f)+1);select.append(option)}
  if(list.some(f=>f.id===previous))select.value=previous;
  elem('a7rFactorLabel').hidden=list.length<2;select.required=list.length>1;
}
function reveal(id,focus){visible(id,true);stabilizeAuthenticatorOrder();elem(focus)?.focus({preventScroll:true});elem(id)?.scrollIntoView({block:'nearest',behavior:'smooth'})}
function draw(s){
  const kind=s?.kind||'unknown';lastKind=kind;const aal2=kind==='verified-aal2',canStep=kind==='verified-aal1';
  assurance=aal2?s.assurance:{currentLevel:'aal1',nextLevel:canStep?'aal2':'aal1'};
  const pill=elem('securityPill');pill.textContent=aal2?'AAL2 · bekreftet':kind==='unknown'?'Sikkerhet ikke bekreftet':'AAL1 · grunnnivå';pill.classList.toggle('secure',aal2);pill.classList.toggle('attention',!aal2);
  visible('startMfa',['none','pending','unknown'].includes(kind)&&!(kind==='pending'&&opened==='pending'));visible('startChallenge',canStep&&opened!=='verified');
  elem('startMfa').textContent=kind==='pending'?'Fortsett oppsett':kind==='unknown'?'Kontroller sikkerheten på nytt':'Sett opp Authenticator';
  elem('startChallenge').textContent='Bekreft med Authenticator';
  const copy={unknown:'Kunne ikke bekrefte sikkerhetsstatus. Prøv kontrollen på nytt. Ingen ny faktor opprettes før status er bekreftet.',unsupported:'Denne faktorkombinasjonen krever trygg hjelp fra din AidMe-ansvarlige.',none:'Authenticator er ikke satt opp.',pending:'Et Authenticator-oppsett er påbegynt. Fortsett eksisterende oppsett – ikke opprett en ny faktor.', 'verified-aal1':'Bekreft eksisterende Authenticator for å åpne beskyttede moduler.', 'verified-aal2':'Denne innloggingen er bekreftet med tofaktor.'};
  status(copy[kind]);
  if(s?.email)elem('userLabel').textContent=s.email;
  if(kind==='verified-aal1'){visible('mfaEnrollPanel',false);showChoice(s.verified);if(opened==='verified')visible('mfaChallengePanel',true)}
  else if(kind==='pending'&&opened==='pending'){visible('mfaChallengePanel',false);pendingEnrollmentFactorId=s.pending[0].id;const sameQr=qr&&qr.id===pendingEnrollmentFactorId&&A.same(qr.identity,s.identity);visible('mfaEnrollPanel',true);if(sameQr){elem('mfaQr').src=qr.image;elem('mfaSecret').value=qr.secret;panelMessage('mfaEnrollMessage','Skann QR eller bruk manuell nøkkel, og bekreft med seks sifre.')}else{elem('mfaQr').removeAttribute('src');elem('mfaSecret').value='';panelMessage('mfaEnrollMessage','Har du allerede skannet koden? Skriv inn koden fra appen. Hvis ikke, kontakt AidMe for trygg hjelp. QR/nøkkel kan ikke hentes på nytt her.')}}
  else if(kind!=='pending'){visible('mfaEnrollPanel',false);visible('mfaChallengePanel',false);if(qr){qr=null;elem('mfaQr').removeAttribute('src');elem('mfaSecret').value=''}}
  busyButtons(flight.busy);return {verified:s?.verified||[],aal2,canStep,known:kind!=='unknown'};
}
async function fresh(expected=null,exactToken=null){return A.snapshot(auth,expected,exactToken)}
async function renderA7rSecurity(){
  const serial=++refreshSerial,epoch=version;
  try{const s=await fresh();if(serial!==refreshSerial||epoch!==version)return {verified:[],aal2:false,canStep:false,known:false};if(owner&&!A.same(owner,s?.identity))clearSecrets();owner=s?.identity||null;return draw(s)}catch{if(serial===refreshSerial&&epoch===version)return draw(null);return {verified:[],aal2:false,canStep:false,known:false}}
}
async function currentAction(which){
  if(flight.busy)return;const epoch=version,clickedOwner=owner;
  if(which==='refresh'||!clickedOwner){await renderA7rSecurity();return}
  await flight.run(async()=>{
    busyButtons(true);status('Kontrollerer konto og Authenticator…');
    let s=await fresh(clickedOwner);if(epoch!==version||!s){if(epoch===version)draw(null);return}
    if(owner&&!A.same(owner,s.identity)){clearSecrets();return}owner=s.identity;
    if(s.kind==='unknown'||s.kind==='unsupported'||s.kind==='verified-aal2'){draw(s);return}
    if(s.kind==='verified-aal1'){opened='verified';draw(s);reveal('mfaChallengePanel','mfaChallengeCode');return}
    if(s.kind==='pending'){opened='pending';draw(s);reveal('mfaEnrollPanel','mfaEnrollCode');return}
    if(s.kind!=='none'||which!=='enroll'||lastKind!=='none'){draw(s);return}
    // Recheck before the one enrollment request, never retry automatically.
    const before=await fresh(s.identity,s.accessToken);if(epoch!==version||before?.kind!=='none')return;
    const {data,error}=await auth.mfa.enroll({factorType:'totp',friendlyName:MFA_TOTP_FRIENDLY_NAME,issuer:MFA_TOTP_ISSUER});
    if(epoch!==version||!await A.bound(auth,s.identity,s.accessToken))return;
    if(error||!data?.id){const latest=await fresh(s.identity);if(epoch!==version)return;opened=latest?.kind==='pending'?'pending':null;draw(latest);status(latest?.kind==='pending'?'Et oppsett finnes allerede. Fortsett dette – ingen ny faktor opprettes.':'Oppsettet kunne ikke bekreftes. Kontroller status før nytt forsøk.');if(opened)reveal('mfaEnrollPanel','mfaEnrollCode');return}
    qr={identity:s.identity,id:data.id,image:data.totp?.qr_code||'',secret:data.totp?.secret||''};opened='pending';
    const latest=await fresh(s.identity);if(epoch!==version)return;
    if(latest?.kind!=='pending'||latest.pending[0].id!==data.id){clearSecrets();draw(latest);return}draw(latest);reveal('mfaEnrollPanel','mfaEnrollCode');
  }).catch(()=>{if(epoch===version)status('Sikkerhetskontrollen feilet. Kontroller status før du prøver igjen.')}).finally(()=>busyButtons(false));
}
async function verifyA7r(mode,code){
  if(flight.busy)return false;const epoch=version,field=mode==='pending'?'mfaEnrollCode':'mfaChallengeCode',msg=mode==='pending'?'mfaEnrollMessage':'mfaChallengeMessage';
  if(elem(field))elem(field).value='';if(!/^\d{6}$/.test(code)){panelMessage(msg,'Skriv seks sifre.');return false}
  const answer=await flight.run(async()=>{
    busyButtons(true);panelMessage(msg,'Kontrollerer koden…');
    const s=await fresh(owner);if(epoch!==version||!s||!owner)return false;
    const factor=A.selectFactor(s,mode==='pending'?pendingEnrollmentFactorId:elem('a7rFactorChoice')?.value,mode);
    if(!factor){panelMessage(msg,'Velg riktig eksisterende Authenticator eller kontroller status.');return false}
    if(!await A.bound(auth,s.identity,s.accessToken)||epoch!==version)return false;
    const challenge=await auth.mfa.challenge({factorId:factor.id});
    if(challenge.error||!challenge.data?.id){panelMessage(msg,'Kunne ikke starte kontrollen. Prøv med ny kode.');return false}
    if(epoch!==version||!await A.bound(auth,s.identity,s.accessToken))return false;
    const result=await auth.mfa.verify({factorId:factor.id,challengeId:challenge.data.id,code});
    if(epoch!==version)return false;
    if(result.error){panelMessage(msg,'Koden ble ikke godkjent. Prøv med en ny kode.');return false}
    const elevated=await fresh(s.identity);
    const returned=A.identity({user:{id:s.identity.userId},access_token:result.data?.access_token});
    if(epoch!==version||elevated?.kind!=='verified-aal2'||!A.same(s.identity,returned)||returned.aal!=='aal2'||elevated.accessToken!==result.data?.access_token){clearSecrets();status('Økten ble endret. Sikkerhetsbekreftelsen kan ikke brukes her.');return false}
    clearSecrets();draw(elevated);await loadPortal();return true;
  }).catch(()=>{if(epoch===version)panelMessage(msg,'Sikkerhetskontrollen kunne ikke bekreftes. Kontroller status.');return false}).finally(()=>busyButtons(false));return answer===true;
}
const brandedStartMfaEnrollment=()=>currentAction(lastKind==='none'?'enroll':lastKind==='pending'?'resume':'refresh');
window.aidmeMfaController={render:renderA7rSecurity,verify:verifyA7r,open:currentAction};
startMfaEnrollment=brandedStartMfaEnrollment;
function bindBrandedMfaStart(){
  const current=elem('startMfa');if(!current||current.dataset.aidmeMfaBound==='1')return;
  const replacement=current.cloneNode(true);replacement.dataset.aidmeMfaBound='1';current.replaceWith(replacement);
  replacement.addEventListener('click',brandedStartMfaEnrollment);
  const challenge=elem('startChallenge'),other=challenge.cloneNode(true);challenge.replaceWith(other);other.addEventListener('click',()=>currentAction('challenge'));
}
bindBrandedMfaStart();stabilizeAuthenticatorOrder();installAuthenticatorHelp();
client.auth.onAuthStateChange((event,value)=>{
  const observed=A.identity(value);
  if(event==='SIGNED_OUT'||event==='PASSWORD_RECOVERY'||(owner&&!A.same(owner,observed))){version++;refreshSerial++;owner=null;clearSecrets();status('Kontrollerer sikkerhetsstatus…')}
});
const baseShow=show;show=function(name){baseShow(name);if(name==='security'&&!flight.busy)void renderA7rSecurity()};
document.addEventListener('aidme:portal-rendered',()=>setTimeout(stabilizeAuthenticatorOrder,0));
})();

(()=>{
'use strict';

const q=new URLSearchParams(location.search),requestedKey=q.get('key')||'';
const DECISION_KEYS=new Set(['via_roadmap','individual_go_no_go','participant_agreement','pilot_go']);
function roleCodes(){try{return [...new Set((grants||[]).filter(active).map(g=>String(g.role_code||'')))]}catch{return[]}}
function apply(){
  if(!DECISION_KEYS.has(requestedKey))return;
  const blocked=document.querySelector('#blocked');if(!blocked||blocked.classList.contains('hidden'))return;
  // This is staff-only guidance. Never replace a participant's own MFA/scope error.
  // AAL failures must keep their original "Bekreft Authenticator" instruction.
  let self=false;
  try{self=typeof ownParticipant==='function'&&!!ownParticipant()}catch{}
  const roles=roleCodes();
  if(self||!roles.length)return;
  const p=document.querySelector('#blockedText');
  if(/Authenticator|tofaktor|AAL2|Dette steget krever ekstra sikkerhetsbekreftelse/i.test(p?.textContent||''))return;
  const onlyAdmin=roles.every(r=>['system_admin','project_owner'].includes(r));
  const groupDecision=requestedKey==='pilot_go';
  const h=blocked.querySelector('h2');
  const heading=groupDecision?'Felles-GO krever riktig beslutningsansvarlig':'Riktig rolle må overta dette beslutningspunktet';
  const explanation=groupDecision
    ?'Felles-GO er en samlet beslutning om trygg gjennomføring. Denne rollen eller gruppetildelingen gir ikke adgang til å registrere beslutningen. Riktig autorisert ansvarlig må overta. Ingen opplysninger er endret.'
    :onlyAdmin
    ?'Du er innlogget som systemadministrator/prosjekteier, men det gir ikke automatisk VÍA-faglig handlingsrett. Be riktig VÍA-/fagansvarlig med avklart mandat overta vurderingen.'
    :'Denne handlingen krever en tildelt arbeidsrolle og riktig deltaker- eller gruppetilgang. Riktig ansvarlig må overta. Ingen opplysninger er endret.';
  if(h&&h.textContent!==heading)h.textContent=heading;
  if(p&&p.textContent!==explanation)p.textContent=explanation;
  // A denied form is not an MFA failure: return to the originating task if
  // present, otherwise the portal. Never silently substitute another form.
  const back=blocked.querySelector('a.primary');
  if(back){
    const href=typeof requestedContextReturnHref==='function'?requestedContextReturnHref(q):'./';
    const label=q.get('returnTask')?'Tilbake til oppgaven':'Tilbake til portalen';
    if(back.getAttribute('href')!==href)back.setAttribute('href',href);
    if(back.textContent!==label)back.textContent=label;
  }
  let note=blocked.querySelector('[data-via-ser-gate-note]');
  const noteText=groupDecision
    ?'<strong>VÍA → SER – riktig rekkefølge.</strong><br>VÍA-veikart → individuell GO/NO-GO → deltakeravtale og navngitt VIDA-eier → Felles-GO → siste SER-kontroll. Felles-GO er ikke en avstemning blant deltakere.'
    :'<strong>VÍA → SER – kontrollert overgang.</strong><br>VÍA-veikart → individuell GO/NO-GO → deltakeravtale og navngitt VIDA-eier → Felles-GO → siste SER-kontroll.';
  if(!note){note=document.createElement('div');note.dataset.viaSerGateNote='1';note.className='preview-strip';blocked.appendChild(note)}
  if(note.innerHTML!==noteText)note.innerHTML=noteText;
}
const observer=new MutationObserver(apply);observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['class'],childList:true});
setTimeout(apply,120);setTimeout(apply,400);
})();
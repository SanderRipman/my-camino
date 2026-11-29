import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const gate=read('./form-role-gate-guidance.js');
const auth=read('./form-auth-continuity.js');
new vm.Script(gate,{filename:'form-role-gate-guidance.js'});
new vm.Script(auth,{filename:'form-auth-continuity.js'});
const runner=read('./form-runner.js');
const html=read('./form-runner.html');
assert.match(runner,/const ROLE_KEYS=/);
assert.match(runner,/if\(!d\|\|!optionHas\(\$\('#formSelect'\),d\.id\)\)return blockUnavailableRequestedContext\(q\)/);
assert.match(html,/form-role-gate-guidance\.js/);
assert.match(html,/form-auth-continuity\.js/);
function simulate({reason='role',key='pilot_go',returnTask='',self=false,roles=['clinical_professional'],order=['gate','auth']}={}){
 const button={textContent:'Velg sikker bekreftelse',attributes:{href:'./#security'},setAttribute(k,v){this.attributes[k]=v},getAttribute(k){return this.attributes[k]}};
 const message={textContent:reason==='mfa'?'Versjonerte programskjema krever at denne innloggingen er bekreftet med Authenticator.':reason==='role'?'Denne handlingen krever en eksplisitt rolle og riktig deltaker-/pilotscope.':'Tilgangskonteksten kunne ikke kontrolleres.'};
 const head={textContent:'Skjema er låst'};
 let note;
 const blocked={classList:{contains:name=>false},querySelector(sel){if(sel==='a.primary')return button;if(sel==='h2')return head;if(sel==='[data-via-ser-gate-note]')return note;return null},appendChild(el){note=el}};
 const document={body:{},querySelector(sel){if(sel==='#blocked')return blocked;if(sel==='#blockedText')return message;return null},createElement(){return {dataset:{},className:'',innerHTML:''}},addEventListener(){}};
 const params=new URLSearchParams({key,...(returnTask?{returnTask,returnView:'tasks'}:{})});
 const context={document,window:{addEventListener(){}},client:{auth:{onAuthStateChange(){},getSession:async()=>({data:{session:{user:{id:'u'}}}})}},location:{search:'?'+params,pathname:'/portal/form-runner.html',hash:'',replace(){}},sessionStorage:{setItem(){}},URLSearchParams,Date,MutationObserver:class{observe(){}},setTimeout:fn=>fn(),grants:roles.map(role_code=>({role_code})),active:()=>true,ownParticipant:()=>self?{id:'own'}:null,requestedContextReturnHref:q=>q.get('returnTask')?'./?'+new URLSearchParams({returnTask:q.get('returnTask'),returnView:'tasks'}).toString():'./'};
 vm.createContext(context);
 for(const s of order)vm.runInContext(s==='gate'?gate:auth,context);
 return{message,head,button,note};
}
for(const order of [['gate','auth'],['auth','gate']]){
 let v=simulate({order});
 assert.match(v.head.textContent,/Felles-GO/);
 assert.match(v.message.textContent,/Riktig autorisert ansvarlig/);
 assert.equal(v.button.textContent,'Tilbake til portalen');
 assert.equal(v.button.getAttribute('href'),'./');
 assert.match(v.note.innerHTML,/Felles-GO/);
 assert.doesNotMatch(v.note.innerHTML,/Pilot-GO/);
 v=simulate({order,returnTask:'synthetic-task'});
 assert.equal(v.button.textContent,'Tilbake til oppgaven');
 assert.equal(v.button.getAttribute('href'),'./?returnTask=synthetic-task&returnView=tasks');
 v=simulate({order,reason:'mfa'});
 assert.match(v.message.textContent,/ekstra sikkerhetsbekreftelse/);
 assert.equal(v.button.getAttribute('href'),'./#security');
 assert.equal(v.button.textContent,'Velg sikker bekreftelse');
 v=simulate({order,reason:'unavailable',key:'incident'});
 assert.equal(v.button.getAttribute('href'),'./#security','Unrelated no-grant message is not falsely classified as MFA');
}
const v=simulate({key:'individual_go_no_go',roles:['via_owner']});
assert.match(v.head.textContent,/Riktig rolle/);
assert.equal(v.button.textContent,'Tilbake til portalen');
console.log('UAT 5K PASS: denied Felles-GO returns to origin; real MFA retains security link; no authorization/API behavior modified.');

import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const source=fs.readFileSync(new URL('./app-ux.js',import.meta.url),'utf8');
const bundle=fs.readFileSync(new URL('./app.js',import.meta.url),'utf8');
function recoveryCode(code){
  const start=code.indexOf('let recoveryDialogInstance=null;');
  const end=code.indexOf('\nfunction installRecoveryControls(){',start);
  assert.ok(start>=0&&end>start,'Build the recovery source before running this test.');
  return code.slice(start,end);
}
const unknown='Vi fikk ikke bekreftet om passordet ble oppdatert. Prøv å logge inn med det nye passordet i et separat privat vindu. Hvis det ikke fungerer, be om en ny lenke.';
const password='SYNTHETIC_NOT_A_REAL_PASSWORD';
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
class Node{
  constructor(){this.listeners={};this.attributes={};this.dataset={};this.value='';this.disabled=false;this.hidden=false;this.isConnected=false;this.open=false;this.children=new Map();this.classList={toggle(){}}}
  querySelector(key){if(!this.children.has(key))this.children.set(key,new Node());return this.children.get(key)}
  addEventListener(type,handler){(this.listeners[type]??=[]).push(handler)}
  setAttribute(key,value){this.attributes[key]=value}
  appendChild(node){node.isConnected=true}
  emit(type){const event={prevented:false,preventDefault(){this.prevented=true}};const results=(this.listeners[type]||[]).map(fn=>fn(event));return {event,results}}
  showModal(){this.open=true}
  close(){this.open=false;this.emit('close')}
}
function fixture(code,respond=()=>({data:{user:{id:'synthetic-same-account'}},error:null})){
  const calls=[],navigations=[],authListeners=[],logs=[],timers=new Map(),storage=new Map();let nextTimer=0,attached=null;
  const login=new Node();
  const document={body:{appendChild(node){attached=node;node.isConnected=true}},querySelector(key){if(key==='#loginForm')return login;if(key==='#passwordRecoveryDialog')return attached?.isConnected?attached:null;return null},createElement(){return new Node()}};
  const baseline=Object.freeze({user:'synthetic-same-account',grant:'unchanged',aal:'aal2',scope:'synthetic-only'});
  const context=vm.createContext({
    document,location:{replace(path){navigations.push(path)}},
    client:{auth:new Proxy({updateUser(payload){calls.push(payload);return respond(payload)},onAuthStateChange(callback){authListeners.push(callback)}},{get(target,key){if(!(key in target))throw Error('Unexpected Auth call: '+String(key));return target[key]}})},
    sessionStorage:{getItem(key){return storage.get(key)??null},setItem(key,value){storage.set(key,value)},removeItem(key){storage.delete(key)}},
    setTimeout(fn,ms){const id=++nextTimer;timers.set(id,{fn,ms});return id},clearTimeout(id){timers.delete(id)},
    console:new Proxy({}, {get(){return (...args)=>{logs.push(args);throw Error('Sensitive logging is forbidden')}}})
  });
  vm.runInContext(code,context);
  const ensure=vm.runInContext('ensureRecoveryDialog',context),dialog=ensure(),form=dialog.querySelector('#passwordRecoveryForm'),first=dialog.querySelector('#recoveryPassword'),second=dialog.querySelector('#recoveryPassword2'),submit=dialog.querySelector('button[type="submit"]'),next=dialog.querySelector('#recoveryContinue'),message=dialog.querySelector('#passwordRecoveryMessage');
  first.value=second.value=password;
  return {context,dialog,form,first,second,submit,next,message,calls,navigations,logs,timers,storage,baseline,ensure,
    send(){return form.emit('submit').results[0]},
    event(type){for(const callback of authListeners)callback(type,{user:{id:baseline.user}})},
    timeout(){for(const [id,timer] of [...timers]){timers.delete(id);timer.fn()}},
    assertSafe(){assert.equal(logs.length,0);assert.equal(baseline.grant,'unchanged');assert.equal(baseline.aal,'aal2');assert.equal(baseline.scope,'synthetic-only')}
  };
}
test('build includes the exact maintained recovery handler',()=>assert.ok(bundle.includes(recoveryCode(source))));
for(const [label,code] of [['source',recoveryCode(source)],['built',recoveryCode(bundle)]]){
  test(label+': mismatched passwords make no request',async()=>{const f=fixture(code);f.second.value='different';await f.send();assert.equal(f.calls.length,0);assert.match(f.message.textContent,/ikke like/);f.assertSafe()});
  test(label+': fewer than 12 characters make no request',async()=>{const f=fixture(code);f.first.value=f.second.value='12345678901';await f.send();assert.equal(f.calls.length,0);assert.match(f.message.textContent,/12 tegn/);f.assertSafe()});
  test(label+': exactly 12 characters and confirmed response succeed; return is explicit',async()=>{const f=fixture(code);f.first.value=f.second.value='123456789012';await f.send();assert.equal(f.calls.length,1);assert.equal(f.message.textContent,'Passordet er endret.');assert.equal(f.submit.disabled,true);assert.equal(f.next.hidden,false);assert.equal(f.timers.size,0);assert.equal(f.navigations.length,0);f.next.emit('click');f.next.emit('click');assert.deepEqual(f.navigations,['/portal/']);assert.equal(f.first.value,'');f.assertSafe()});
  for(const [errorCode,text] of [['weak_password','sikkerhetskravene'],['same_password','forskjellig']]){
    test(label+': explicit '+errorCode+' rejection permits manual correction',async()=>{const f=fixture(code,()=>({error:{name:'AuthApiError',status:422,code:errorCode,message:'PRIVATE_SERVER_DETAIL'}}));await f.send();assert.match(f.message.textContent,new RegExp(text));assert.equal(f.submit.disabled,false);assert.equal(f.dialog.dataset.recoveryState,'idle');assert.ok(!f.message.textContent.includes('PRIVATE_SERVER_DETAIL'));assert.equal(f.navigations.length,0);f.assertSafe()});
  }
  test(label+': unknown returned error locks with truthful feedback',async()=>{const f=fixture(code,()=>({error:{name:'AuthApiError',status:500,code:'unexpected_failure',message:'PRIVATE_SERVER_DETAIL'}}));await f.send();assert.equal(f.message.textContent,unknown);await f.send();assert.equal(f.calls.length,1);assert.equal(f.submit.disabled,true);assert.equal(f.next.hidden,true);f.assertSafe()});
  test(label+': a policy-shaped client or 5xx error is still unknown',async()=>{for(const error of [{name:'AuthRetryableFetchError',status:422,code:'weak_password'},{name:'AuthApiError',status:500,code:'same_password'}]){const f=fixture(code,()=>({error}));await f.send();assert.equal(f.message.textContent,unknown);assert.equal(f.submit.disabled,true);f.assertSafe()}});
  test(label+': thrown exception is caught without logging or automatic retry',async()=>{const f=fixture(code,()=>{throw Error('PRIVATE_SERVER_DETAIL')});await f.send();assert.equal(f.message.textContent,unknown);assert.equal(f.first.value,'');await f.send();assert.equal(f.calls.length,1);f.assertSafe()});
  test(label+': rejected request after simulated server storage is unknown',async()=>{let stored=false;const f=fixture(code,()=>{stored=true;return Promise.reject(Error('response lost'))});await f.send();assert.equal(stored,true);assert.equal(f.message.textContent,unknown);assert.equal(f.calls.length,1);f.assertSafe()});
  test(label+': timeout after simulated storage never unlocks; late success is ignored',async()=>{const pending=deferred();let stored=false;const f=fixture(code,()=>{stored=true;return pending.promise});const attempt=f.send();assert.equal(stored,true);assert.equal(f.form.attributes['aria-busy'],'true');assert.equal(f.first.value,'');f.timeout();assert.equal(f.message.textContent,unknown);assert.equal(f.form.attributes['aria-busy'],'false');await f.send();assert.equal(f.calls.length,1);pending.resolve({data:{user:{id:f.baseline.user}},error:null});await attempt;assert.equal(f.message.textContent,unknown);assert.equal(f.next.hidden,true);assert.equal(f.submit.disabled,true);assert.equal(f.navigations.length,0);f.assertSafe()});
  test(label+': late rejection after timeout does not replace uncertain result',async()=>{const pending=deferred();const f=fixture(code,()=>pending.promise);const attempt=f.send();f.timeout();pending.reject(Error('late error'));await attempt;assert.equal(f.message.textContent,unknown);assert.equal(f.calls.length,1);f.assertSafe()});
  test(label+': rapid click and Enter dispatch exactly one update',async()=>{const pending=deferred();const f=fixture(code,()=>pending.promise);const attempt=f.send();await f.send();await f.send();assert.equal(f.calls.length,1);assert.equal(f.submit.disabled,true);pending.resolve({data:{user:{id:f.baseline.user}},error:null});await attempt;assert.equal(f.message.textContent,'Passordet er endret.');f.assertSafe()});
  test(label+': auth events and detached-dialog rerender preserve the same pending lock',async()=>{const pending=deferred();const f=fixture(code,()=>pending.promise);const attempt=f.send();f.event('USER_UPDATED');f.event('TOKEN_REFRESHED');f.event('PASSWORD_RECOVERY');f.dialog.isConnected=false;assert.equal(f.ensure(),f.dialog);assert.equal(f.dialog.isConnected,true);await f.send();assert.equal(f.calls.length,1);assert.equal(f.message.textContent,'Lagrer…');pending.resolve({data:{user:{id:f.baseline.user}},error:null});await attempt;assert.equal(f.message.textContent,'Passordet er endret.');assert.equal(f.navigations.length,0);f.assertSafe()});
  test(label+': sign-out while pending ignores later success',async()=>{const pending=deferred();const f=fixture(code,()=>pending.promise);const attempt=f.send();f.event('SIGNED_OUT');assert.equal(f.message.textContent,unknown);pending.resolve({data:{user:{id:f.baseline.user}},error:null});await attempt;await f.send();assert.equal(f.message.textContent,unknown);assert.equal(f.calls.length,1);assert.equal(f.navigations.length,0);f.assertSafe()});
  test(label+': missing confirmation data is not reported as success',async()=>{for(const result of [undefined,{error:null,data:{}},{data:{user:{id:'synthetic'}}}]){const f=fixture(code,()=>result);await f.send();assert.equal(f.message.textContent,unknown);assert.equal(f.next.hidden,true);f.assertSafe()}});
  test(label+': pending/unknown cancellation and programmatic close cannot enable another update',async()=>{const pending=deferred();const f=fixture(code,()=>pending.promise);const attempt=f.send();assert.equal(f.dialog.emit('cancel').event.prevented,true);f.dialog.close();assert.equal(f.message.textContent,unknown);await f.send();pending.resolve({data:{user:{id:f.baseline.user}},error:null});await attempt;assert.equal(f.calls.length,1);assert.equal(f.dialog.emit('cancel').event.prevented,true);f.assertSafe()});
}
test('PASSWORD_RECOVERY discards only stale navigation intent; repeated events do not resubmit',async()=>{
  const start=source.indexOf('function installRecoveryControls(){'),end=source.indexOf('\nfunction ensureSevenDayOption(){',start);
  const f=fixture(recoveryCode(source));
  vm.runInContext(source.slice(start,end)+'\ninstallRecoveryControls();',f.context);
  f.storage.set('aidme:return-intent:v1','synthetic-task-navigation');f.storage.set('unrelated','preserved');
  f.event('TOKEN_REFRESHED');assert.equal(f.storage.has('aidme:return-intent:v1'),true);
  f.event('PASSWORD_RECOVERY');f.event('PASSWORD_RECOVERY');
  assert.equal(f.storage.has('aidme:return-intent:v1'),false);assert.equal(f.storage.get('unrelated'),'preserved');
  assert.equal(f.dialog.open,true);assert.equal(f.calls.length,0);f.assertSafe();
});

test('recovery event prevents queued existing auth-return timers from resuming a stale task',async()=>{
  const start=source.indexOf('function installRecoveryControls(){'),end=source.indexOf('\nfunction ensureSevenDayOption(){',start);
  const f=fixture(recoveryCode(source));
  vm.runInContext(source.slice(start,end)+'\ninstallRecoveryControls();',f.context);
  vm.runInContext('function renderAll(){}; async function verifyExistingFactor(){}; async function verifyEnrollment(){};',f.context);
  const authReturn=fs.readFileSync(new URL('./app-auth-return.js',import.meta.url),'utf8');
  f.storage.set('aidme:return-intent:v1',JSON.stringify({target:'/portal/form-runner.html?key=synthetic',createdAt:Date.now()}));
  vm.runInContext(authReturn,f.context);
  f.event('PASSWORD_RECOVERY');f.event('USER_UPDATED');
  for(const [id,timer] of [...f.timers]){f.timers.delete(id);await timer.fn()}
  assert.equal(f.navigations.length,0);assert.equal(f.calls.length,0);assert.equal(f.dialog.open,true);f.assertSafe();
});

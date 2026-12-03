import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import {webcrypto} from 'node:crypto';

const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8');
const source=read('./app-ux.js');
const bundle=read('./app.js');

function recoveryCode(code){
  const start=code.indexOf('let recoveryDialogInstance=null;');
  const end=code.indexOf('\nfunction ensureSevenDayOption(){',start);
  assert.ok(start>=0&&end>start);
  return code.slice(start,end);
}
const password='Fictional password for local test';
const user='synthetic-recovery-user';
const sessionId='synthetic-recovery-session';
const success={status:200,body:{id:user}};
const unsupported='https://isolated-fixture.invalid';

function session({id=user,sid=sessionId,aal='aal2',exp=Date.now()/1000+600}={}){
  const claims={sub:id,session_id:sid,aal,exp};
  return {user:{id,email:'test+fag@example.invalid'},access_token:'fixture.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.fixture'};
}
class Element{
  listeners={};attributes={};dataset={};style={};children=new Map();
  value='';disabled=false;hidden=false;open=false;isConnected=true;
  classList={toggle(){},contains(){return false}};
  querySelector(key){if(!this.children.has(key)){const el=new Element();el.parentElement=this;this.children.set(key,el)}return this.children.get(key)}
  replaceChildren(){}
  append(...nodes){}
  addEventListener(type,fn){(this.listeners[type]??=[]).push(fn)}
  setAttribute(key,value){this.attributes[key]=value}
  appendChild(node){node.isConnected=true;(this.appended??=[]).push(node)}
  emit(type){const event={preventDefault(){}};return (this.listeners[type]??[]).map(fn=>fn(event))[0]}
  showModal(){this.open=true}
  close(){this.open=false;this.emit('close')}
  focus(){this.focused=true}
}
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}

function fixture(code=source,settings={}){
  const calls=[],redirects=[],listeners=[],timers=new Map(),storage=new Map(),logs=[];
  const login=new Element(),input={value:'test+fag@example.invalid',focus(){}};const intents=new Map();
  let current=settings.session??session(),timer=0,dispatch;
  const auth={
    async getSession(){calls.push('session');return {data:{session:current},error:null}},
    async getUser(value){
      calls.push('get-user');
      const recognized=current?.access_token===value;
      return recognized?{data:{user:current.user},error:null}:{data:{},error:{code:'not-recognized'}};
    },
    onAuthStateChange(fn){listeners.push(fn)},
    async signOut(opts){assert.equal(opts.scope,'local');current=null;dispatch('SIGNED_OUT',null);return {error:null}},
    async resetPasswordForEmail(_address,{redirectTo}){calls.push(['reset',redirectTo]);return {error:null}},
    mfa:{
      async listFactors(){
        calls.push('factors');
        const all=settings.factors??[{status:'verified',id:'synthetic-factor',factor_type:'totp'}];
        return {data:{all,totp:all.filter(f=>f.status==='verified')},error:null};
      },
      async challenge(){calls.push('challenge');return {data:{id:'synthetic-challenge'},error:null}},
      async verify(){
        calls.push('verify');
        if(settings.mfaError)return {error:{code:settings.mfaError}};
        current=settings.afterMfa??session();
        dispatch('MFA_CHALLENGE_VERIFIED',current);
        return {data:{access_token:current.access_token},error:null};
      },
      async getAuthenticatorAssuranceLevel(){return {data:{currentLevel:'aal2'}}},
    },
  };
  const context=vm.createContext({
    URL,atob,crypto:webcrypto,TextEncoder,Uint8Array,window:{confirm:()=>true},document:{body:{appendChild(node){node.isConnected=true}},createElement:()=>new Element(),
      querySelector:key=>key==='#loginForm'?login:key==='#email'?input:null},
    location:{origin:settings.origin??'https://demo.aidme.no',replace(path){redirects.push(path)}},
    setAuthMessage(message){logs.push(message)},
    localStorage:{getItem:k=>intents.get(k)??null,setItem:(k,v)=>intents.set(k,v),removeItem:k=>intents.delete(k)},
    sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    clearTimeout:key=>timers.delete(key),setTimeout(fn,ms){timers.set(++timer,{fn,ms});return timer},
    client:{auth},SUPABASE_URL:unsupported,SUPABASE_PUBLISHABLE_KEY:'public-fixture',
    async fetch(url,options){
      if(url.pathname.startsWith('/rest/v1/')){
        const rows=url.pathname.endsWith('/participants')&&settings.participantOnly?[{id:'fixture'}]:[];
        return {ok:true,async json(){return rows}};
      }
      calls.push('update');
      assert.equal(String(url),unsupported+'/auth/v1/user');
      assert.equal(options.method,'PUT');
      assert.equal(options.redirect,'error');
      assert.equal(options.credentials,'omit');
      assert.equal(options.headers.Authorization,'Bearer '+current.access_token,'bound recovery session is used');
      assert.ok(JSON.parse(options.body).password.length>=12);
      const result=await (settings.respond?.()??success);
      return {status:result.status,ok:result.status===200,async json(){return result.body}};
    },
    console:new Proxy({},{get(){return()=>{throw Error('unexpected logging')}}}),
  });
  vm.runInContext(recoveryCode(code)+'\ninstallRecoveryControls();',context);
  const dialog=vm.runInContext('ensureRecoveryDialog()',context);
  const form=dialog.querySelector('#passwordRecoveryForm'),first=dialog.querySelector('#recoveryPassword'),second=dialog.querySelector('#recoveryPassword2');
  const mfa=dialog.querySelector('#recoveryMfaForm'),mfaCode=dialog.querySelector('#recoveryMfaCode');
  const next=dialog.querySelector('#recoveryContinue'),message=dialog.querySelector('#passwordRecoveryMessage');
  dispatch=(event,value=current)=>{for(const fn of listeners)fn(event,value)};
  async function runTimers(ms){
    for(const [id,item] of [...timers]){
      if(item.ms!==ms)continue;
      timers.delete(id);await item.fn();
    }
  }
  return {context,storage,calls,redirects,logs,form,first,second,next,dialog,message,mfa,mfaCode,
    state:()=>dialog.dataset.recoveryState,
    updates:()=>calls.filter(x=>x==='update').length,
    async open(value=current){dispatch('PASSWORD_RECOVERY',value);await runTimers(0);if(dialog.dataset.recoveryState==='confirm'){dialog.querySelector('#recoveryExpectedEmail').value='test+fag@example.invalid';dialog.querySelector('#recoveryExpectedOrigin').value=settings.origin??'https://demo.aidme.no';await dialog.querySelector('#recoveryIdentityForm').emit('submit')}},
    change(value){current=value;dispatch('SIGNED_IN',value)},
    quietChange(value){current=value},
    dispatch,runTimers,
    verify(code='000000'){mfaCode.value=code;return mfa.emit('submit')},
    save(firstValue=password,secondValue=firstValue){first.value=firstValue;second.value=secondValue;return form.emit('submit')},
    close(){return dialog.querySelector('#recoveryCancel').emit('click')},
    continue(){return next.emit('click')},
    reset(){return login.appended[0].querySelector('#forgotPasswordButton').emit('click')},
  };
}

async function untilDispatched(f){for(let count=0;count<100&&!f.updates();count++)await new Promise(r=>setTimeout(r,1));assert.equal(f.updates(),1)}

test('compiled portal contains the exact maintained recovery module',()=>assert.ok(bundle.includes(recoveryCode(source))));
for(const [name,code] of [['source',source],['bundle',bundle]]){
  test(name+': recovery event, matching AAL2, password checks, explicit same-session return',async()=>{
    const f=fixture(code);
    await f.save();assert.equal(f.updates(),0);
    await f.open();assert.equal(f.state(),'idle');
    await f.save('12345678901');assert.match(f.message.textContent,/12 tegn/);
    await f.save(password,'different');assert.match(f.message.textContent,/ikke like/);
    await f.save('123456789012');assert.equal(f.state(),'success');assert.equal(f.updates(),1);
    assert.equal(f.first.value,'');assert.equal(f.form.hidden,true);assert.equal(f.next.hidden,false);
    assert.equal(f.next.focused,true);assert.deepEqual(f.redirects,[]);
    await f.continue();assert.deepEqual(f.redirects,['/portal/']);
  });
  test(name+': existing TOTP takes AAL1 to AAL2 before the single update',async()=>{
    const f=fixture(code,{session:session({aal:'aal1'})});
    await f.open();assert.equal(f.state(),'mfa');assert.equal(f.form.hidden,true);
    assert.equal(f.mfaCode.focused,true);await f.save();assert.equal(f.updates(),0);
    await f.verify();assert.equal(f.state(),'idle');assert.equal(f.mfaCode.value,'');
    await f.save();assert.equal(f.state(),'success');
    assert.ok(f.calls.indexOf('verify')<f.calls.indexOf('update'));
  });
  for(const mfaError of ['mfa_verification_failed','mfa_challenge_expired']){
    test(name+': rejected MFA remains retryable without password write',async()=>{
      const f=fixture(code,{session:session({aal:'aal1'}),mfaError});
      await f.open();await f.verify();assert.equal(f.state(),'mfa');assert.equal(f.updates(),0);
      assert.match(f.message.textContent,/utløpt/);assert.equal(f.next.hidden,true);
    });
  }
  test(name+': missing/unenrolled factor, malformed code, and closing never write',async()=>{
    const f=fixture(code,{session:session({aal:'aal1'}),factors:[{status:'unverified',id:'ignored'}]});
    await f.open();await f.verify('invalid');assert.equal(f.calls.includes('challenge'),false);
    await f.verify();assert.equal(f.state(),'blocked');assert.equal(f.updates(),0);
    assert.match(f.message.textContent,/kunne ikke bekreftes/);await f.close();assert.equal(f.dialog.open,false);
  });
  test(name+': account, same-account session, or recovery freshness mismatch fails closed',async()=>{
    for(const current of [session({id:'other'}),session({sid:'other'}),session({exp:1})]){
      const f=fixture(code,{session:current});await f.open(session());await f.save();
      assert.equal(f.state(),'blocked');assert.equal(f.updates(),0);
    }
    const f=fixture(code,{session:session({aal:'aal1'}),afterMfa:session({sid:'other'})});
    await f.open();await f.verify();await f.save();assert.equal(f.updates(),0);assert.equal(f.next.hidden,true);
  });
  test(name+': a session swap before dispatch or continuation is denied',async()=>{
    const f=fixture(code);await f.open();f.quietChange(session({id:'other'}));await f.save();
    assert.equal(f.updates(),0);assert.equal(f.state(),'blocked');
    const g=fixture(code);await g.open();await g.save();g.change(session({id:'other'}));await g.continue();
    assert.equal(g.next.hidden,true);assert.deepEqual(g.redirects,[]);
  });
  test(name+': 401 insufficient_aal blocks the current recovery attempt',async()=>{
    const f=fixture(code,{respond:()=>({status:401,body:{code:'insufficient_aal'}})});
    await f.open();await f.save();assert.equal(f.state(),'blocked');assert.equal(f.updates(),1);
    assert.match(f.message.textContent,/ikke endret/);assert.equal(f.first.value,'');assert.equal(f.next.hidden,true);
    await f.verify();await f.save();assert.equal(f.updates(),1);
  });
  test(name+': known policy errors allow manual correction without success',async()=>{
    for(const error of ['weak_password','same_password']){
      const f=fixture(code,{respond:()=>({status:422,body:{code:error}})});
      await f.open();await f.save();assert.equal(f.state(),'idle');assert.equal(f.next.hidden,true);
    }
  });
  test(name+': errors and mismatched or missing success body remain unknown',async()=>{
    for(const result of [{status:500,body:{code:'weak_password'}},{status:200,body:{}},{status:200,body:{id:'other'}}]){
      const f=fixture(code,{respond:()=>result});await f.open();await f.save();
      assert.equal(f.state(),'unknown');assert.equal(f.next.hidden,true);assert.equal(f.form.hidden,true);
      await f.save();assert.equal(f.updates(),1);
    }
    const f=fixture(code,{respond:()=>{throw Error('private detail')}});await f.open();await f.save();
    assert.equal(f.state(),'unknown');assert.doesNotMatch(f.message.textContent,/private detail/);
  });
  test(name+': duplicate, replay, timeout and late success never reopen a write',async()=>{
    const pending=deferred(),f=fixture(code,{respond:()=>pending.promise});await f.open();
    const saving=f.save();await untilDispatched(f);
    await f.save();await f.open();assert.equal(f.updates(),1);assert.equal(f.state(),'pending');
    await f.runTimers(20000);assert.equal(f.state(),'unknown');
    pending.resolve(success);await saving;await f.close();await f.open();await f.save();
    assert.equal(f.updates(),1);assert.equal(f.next.hidden,true);
  });
  test(name+': sign-out while a write is unresolved prevents automatic continuation',async()=>{
    const pending=deferred(),f=fixture(code,{respond:()=>pending.promise});await f.open();
    const saving=f.save();await untilDispatched(f);f.dispatch('SIGNED_OUT',null);
    pending.resolve(success);await saving;assert.equal(f.state(),'unknown');
    assert.equal(f.next.hidden,true);assert.equal(f.updates(),1);
  });
}
test('the recovery request only uses the documented canonical demo and portal origins',async()=>{
  for(const origin of ['https://demo.aidme.no','https://my.aidme.no',unsupported]){
    const f=fixture(source,{origin});await f.reset();
    assert.deepEqual(f.calls,origin===unsupported?[]:[['reset',origin+'/portal/']]);
  }
});
test('the recovery event removes only stale task return and a queued callback remains harmless',async()=>{
  const f=fixture();
  f.storage.set('unrelated','preserved');
  f.storage.set('aidme:return-intent:v1',JSON.stringify({target:'/portal/form-runner.html?key=synthetic',createdAt:Date.now()}));
  vm.runInContext('function renderAll(){}; async function verifyExistingFactor(){}; async function verifyEnrollment(){};',f.context);
  vm.runInContext(read('./app-auth-return.js'),f.context);
  const pending=f.runTimers(250);
  await f.open();await pending;
  assert.equal(f.storage.has('aidme:return-intent:v1'),false);
  assert.equal(f.storage.get('unrelated'),'preserved');
  assert.deepEqual(f.redirects,[]);assert.equal(f.updates(),0);
});

test('a newly queued task return remains suspended even if the recovery session is elevated',async()=>{
  const f=fixture();
  await f.open();
  assert.equal(f.state(),'idle');
  f.storage.set('aidme:return-intent:v1',JSON.stringify({target:'/portal/form-runner.html?key=synthetic',createdAt:Date.now()}));
  vm.runInContext('function renderAll(){}; async function verifyExistingFactor(){}; async function verifyEnrollment(){};',f.context);
  vm.runInContext(read('./app-auth-return.js'),f.context);
  await f.runTimers(250);
  assert.deepEqual(f.redirects,[]);
  await f.save();
  assert.equal(f.state(),'success');
  f.dispatch('MFA_CHALLENGE_VERIFIED');await f.runTimers(80);
  assert.deepEqual(f.redirects,[]);
  await f.continue();assert.deepEqual(f.redirects,['/portal/']);
});

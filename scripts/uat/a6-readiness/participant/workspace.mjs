import {participantJourney, journeyRoute} from './journey.mjs';

const phaseNames = {via:'VÍA',ser:'SER',vida:'VIDA'};
const validStates = new Set(['OPEN','IN_PROGRESS','WAITING','DONE']);
const routes = {
  overview:'Oversikt',journey:'Min reise',tasks:'Oppgaver',help:'Hjelp & SOS',contact:'Kontakt',
  documents:'Dokumenter',privacy:'Personvern og rettigheter',security:'Kontosikkerhet',
  day:'Operativ dag',checkin:'Innsjekk',sos:'SOS',roadmap:'VÍA-veikart','vida-plan':'VIDA-plan',
};
const presentation = {
  loading:['Et lite øyeblikk','Vi henter oppgavene dine, slik at du får se hva som er neste steg på reisen din.'],
  unknown:['Vi får ikke hentet oppgavene dine','Prøv igjen eller kontakt din ansvarlige.'],
  submitted:['Alt gjort for nå!','Du har sendt inn VÍA-veikartet. Din VÍA-ansvarlige følger deg opp videre.'],
  quiet:['Ingen oppgaver akkurat nå','Du finner informasjon om fasen din under Min reise.'],
  waiting:['Du avventer oppfølging','Du finner status under Oppgaver.'],
  closed:['Veien videre er din.','Du kan se tilbake på reisen og finne dokumentene dine.'],
  'closed-contact':['Veien videre er din.','Dersom du senere ønsker støtte til et nytt veivalg, kan du kontakte oss.'],
};

export function workspaceModel(snapshot) {
  if(snapshot?.releaseGate!=='approved' || snapshot.audience!=='participant-only'||snapshot.selfScope!==true)return null;
  const inventory=Array.isArray(snapshot.tasks)?snapshot.tasks:null;
  const own=inventory?.filter(row=>row.scope==='self'&&row.authorized===true);
  const complete=own?.every(row=>validStates.has(row.status)&&typeof row.id==='string'&&row.id&&
    (row.status==='DONE'||typeof row.requiredFromParticipant==='boolean')&&
    (row.status!=='WAITING'||['participant','owner'].includes(row.waitingOn)));
  const dataStatus=snapshot.loading===true?'loading':
    snapshot.inventoryConfirmed===true&&complete?'ready':'unknown';
  const actions=dataStatus==='ready'?own.filter(row=>row.status!=='WAITING'||row.waitingOn==='participant')
    .map(row=>({...row,own:true,visible:true})):[];
  const model=participantJourney({...snapshot,dataStatus,actions});
  if(!model)return null;
  const waiting=dataStatus==='ready'?own.filter(row=>row.status==='WAITING'&&row.waitingOn==='owner'):[];
  const requiredIds=new Set(model.required.map(row=>row.id));
  const priority=dataStatus==='ready'?new Set(own.filter(row=>requiredIds.has(row.id)&&row.priority==='critical')
    .map(row=>row.id)):null;
  const state=model.state==='quiet'&&waiting.length?'waiting':model.state;
  return {...model,state,waiting,criticalCount:priority?.size??null,copy:presentation[state],
    nextLabel:own?.find(row=>row.id===model.next?.id)?.title??null};
}

function element(doc,name,text){
  const el=doc.createElement(name);
  if(text!==undefined)el.textContent=text;
  return el;
}
export function mountWorkspace(host,snapshot,{open,retry,view='overview'}){
  const model=workspaceModel(snapshot);
  if(!model)return false;
  const doc=host.ownerDocument;
  const route=journeyRoute(model,view);
  const section=element(doc,'section');section.className='a6-participant';
  const brand=element(doc,'header');
  const logo=element(doc,'img');logo.src='/vida/assets/AIDME_Logo-original-web.webp';logo.alt='AidMe';
  logo.width=48;logo.height=48;
  brand.append(logo,element(doc,'span','VÍA · SER · VIDA'));section.append(brand);
  const nav=element(doc,'nav');nav.setAttribute('aria-label','Hovedmeny');
  const link=(label,target,{filter}={})=>{
    const a=element(doc,'button',label);a.type='button';
    a.addEventListener('click',()=>open(target,{from:route.view,filter}));return a;
  };
  for(const key of model.navigation){
    const button=link(routes[key],key);
    if(route.section===key)button.setAttribute('aria-current','page');
    nav.append(button);
  }
  nav.append(link('SOS','sos'));
  section.append(nav);
  const headline=element(doc,'section');headline.className='a6-next';
  if(model.next){
    headline.append(element(doc,'h2',model.nextLabel??'Neste steg'),link(routes[model.next.target]??'Oppgaver',model.next.target));
  }else{
    const [title,detail]=model.copy??presentation.unknown;
    headline.append(element(doc,'h2',title),element(doc,'p',detail));
    if(model.state==='unknown'){
      const button=element(doc,'button','Prøv igjen');button.type='button';button.addEventListener('click',retry);headline.append(button);
    }
  }
  section.append(headline);
  if(model.openCount!==null){
    const actions=element(doc,'div');
    actions.append(link(`Åpne oppgaver · ${model.openCount}`,'tasks',{filter:'required'}));
    if(model.criticalCount>0)actions.append(link(`Kritisk eller forfalt · ${model.criticalCount}`,'tasks',{filter:'critical'}));
    section.append(actions);
  }
  const journey=element(doc,'div');journey.className='a6-journey';
  for(const phase of model.phases){
    const tag=element(doc,'span',phaseNames[phase]);
    if(model.stage===phase)tag.setAttribute('aria-current','step');
    journey.append(tag);
  }
  if(model.newVia)journey.append(element(doc,'span','Ny VÍA er aktiv'));
  for(const key of ['journey','contact','documents','day','checkin','privacy','security']){
    if(model.availableViews.includes(key))journey.append(link(routes[key],key));
  }
  section.append(journey);
  let pointer=null;
  section.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='touch'||!event.isPrimary)return;
    pointer={
      id:event.pointerId,x:event.clientX,y:event.clientY,
      control:!!event.target?.closest?.('button,a,input,textarea,select,[contenteditable]'),
      edge:event.clientX<28||event.clientX>doc.documentElement.clientWidth-28,
    };
  });
  section.addEventListener('pointercancel',()=>{pointer=null});
  section.addEventListener('pointerup',event=>{
    if(pointer?.id!==event.pointerId)return;
    const target=swipeDestination({
      dx:event.clientX-pointer.x,dy:event.clientY-pointer.y,startedOnControl:pointer.control,
      startedAtEdge:pointer.edge,view:route.section,
    },model);
    pointer=null;
    if(target)open(target,{from:route.view});
  });
  host.replaceChildren(section);
  return true;
}

export function swipeDestination({dx,dy,startedOnControl,startedAtEdge,view}, model){
  if(!model||startedOnControl||startedAtEdge||Math.abs(dx)<72||Math.abs(dx)<2*Math.abs(dy))return null;
  const pages=model.navigation.filter(key=>key!=='help');
  const index=pages.indexOf(view);
  if(index<0)return null;
  return pages[index+(dx<0?1:-1)]??null;
}

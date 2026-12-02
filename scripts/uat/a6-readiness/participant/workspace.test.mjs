import assert from 'node:assert/strict';
import test from 'node:test';
import {workspaceModel,swipeDestination} from './workspace.mjs';

const base={releaseGate:'approved',selfScope:true,audience:'participant-only',stage:'via',inventoryConfirmed:true,tasks:[]};
const task={id:'own',title:'VÍA-veikart',status:'OPEN',scope:'self',authorized:true,requiredFromParticipant:true,priority:'critical'};
test('feature, confirmed role and own scope are mandatory before rendering',()=>{
  for(const patch of [{releaseGate:'unknown'},{audience:'staff'},{audience:'mixed'},{selfScope:false}]){
    assert.equal(workspaceModel({...base,...patch}),null);
  }
});
test('counts use only required and confirmed own rows, with an approved critical label',()=>{
  const m=workspaceModel({...base,tasks:[task,{...task,id:'another',scope:'other'},
    {...task,id:'not-authorized',authorized:false},{...task,id:'optional',requiredFromParticipant:false}]});
  assert.equal(m.openCount,1);assert.equal(m.criticalCount,1);
});
test('loading, unknown, waiting, quiet and confirmed SUBMITTED stay distinct',()=>{
  const waiting={...task,status:'WAITING',waitingOn:'owner'};
  const cases=[
    [{loading:true},'loading'],[{tasks:null},'unknown'],[{tasks:[{...waiting,waitingOn:null}]},'unknown'],
    [{tasks:[waiting]},'waiting'],[{},'quiet'],[{roadmap:'SUBMITTED'},'submitted'],
    [{roadmap:'SUBMITTED',tasks:[task]},'action'],
  ];
  for(const [patch,state] of cases)assert.equal(workspaceModel({...base,...patch}).state,state);
});
test('new VÍA, SER day and check-in are contextual; never assumed from another phase',()=>{
  assert.equal(workspaceModel({...base,stage:'new-via'}).newVia,false);
  assert.equal(workspaceModel({...base,stage:'new-via',newViaAuthorized:true}).newVia,true);
  assert.equal(workspaceModel({...base,canCheckIn:true}).availableViews.includes('checkin'),false);
  assert.equal(workspaceModel({...base,stage:'ser',canCheckIn:true}).availableViews.includes('checkin'),true);
});
test('swipe respects device edges, upright scrolling and controls; it only targets visible pages',()=>{
  const m=workspaceModel(base), swipe={dx:-95,dy:5,view:'overview'};
  assert.equal(swipeDestination(swipe,m),'journey');
  assert.equal(swipeDestination({...swipe,dy:90},m),null);
  assert.equal(swipeDestination({...swipe,startedAtEdge:true},m),null);
  assert.equal(swipeDestination({...swipe,startedOnControl:true},m),null);
  assert.equal(swipeDestination({...swipe,view:'tasks'},m),null);
});

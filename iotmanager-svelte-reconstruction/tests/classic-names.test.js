import test from 'node:test';
import assert from 'node:assert/strict';
import {CLASSIC_PROFILE_KEY,saveClassicProfile,readClassicProfiles,rememberClassicDevices,
 rememberClassicHeartbeat,nameClassicDevice,forgetClassicDevice,seedClassicFleet,deleteClassicProfile} from '../src/lib/classicProfiles.js';
import {classicDiscoveryOptions,classicDiscoveryPacket,classicNameView,classicBrokerLost,
 reduceClassicFleet,classicOptions,classicControllableIds,classicPacket} from '../src/lib/mqttClassic.js';

const base={name:'Home',url:'ws://127.0.0.1:9002/mqtt',prefix:'/Lab',username:'viewer',discovery:true};
const opts=classicDiscoveryOptions(base.url,base.prefix);
const meta=(name,id='A')=>({name,id,protocol:1,capabilities:['info','heartbeat'],platform:'ESP32',secret:'omit'});
const frame=(name,retained=false,id='A')=>classicDiscoveryPacket(opts,'/Lab/'+id+'/info',Buffer.from(JSON.stringify(meta(name,id))),retained);

function fixture(){
 let raw='',writes=0;
 const store={getItem:k=>k===CLASSIC_PROFILE_KEY?raw:null,setItem:(k,v)=>{raw=v;writes++}};
 const profile=()=>readClassicProfiles(store).profiles[0];
 const row=()=>profile().devices[0];
 saveClassicProfile(store,{...base,devices:[{id:'A',name:'Alias'}]});
 const scope=profile();
 const accept=fleet=>rememberClassicDevices(store,'Home',scope,[...fleet.keys()],fleet);
 return {store,profile,row,scope,accept,writes:()=>writes,seed:()=>seedClassicFleet(profile())};
}

test('live rename survives reload as a timestamped label without metadata or authority',()=>{
 const f=fixture();
 let fleet=reduceClassicFleet(f.seed(),frame('Имя'),1000);
 f.accept(fleet);
 fleet=reduceClassicFleet(fleet,frame('Сад 🌱'),1010);
 f.accept(fleet);
 const count=f.writes();
 f.accept(reduceClassicFleet(fleet,frame('Сад 🌱'),1100));
 assert.equal(f.writes(),count);
 assert.deepEqual(f.row(),{id:'A',name:'Alias',lastName:{value:'Сад 🌱',at:1010}});
 assert.doesNotMatch(f.store.getItem(CLASSIC_PROFILE_KEY),/ESP32|secret|capabilities|protocol|heartbeat|omit/);
 const e=f.seed().get('A');
 const view=classicNameView(e,f.row(),'A',false);
 assert.equal(view.name,'Сад 🌱');assert.equal(view.at,1010);assert.ok(view.cached);
 assert.equal(e.info,undefined);assert.equal(e.lastSeen,null);assert.equal(e.data.state,'unknown');
 assert.deepEqual(classicControllableIds(classicOptions(base.url,base.prefix,'A'),e.data),[]);
});

test('retained mismatch after reconnect is visible until a fresh publication resolves it',()=>{
 const f=fixture();
 f.accept(reduceClassicFleet(f.seed(),frame('B'),100));
 let fleet=reduceClassicFleet(f.seed(),frame('A',true),200);
 f.accept(fleet);
 const view=()=>classicNameView(fleet.get('A'),f.row(),'A',true);
 assert.equal(view().name,'B');assert.equal(view().brokerName,'A');assert.equal(view().at,100);
 assert.equal(classicNameView(classicBrokerLost(fleet).get('A'),f.row(),'A',false).name,'B');
 fleet=reduceClassicFleet(fleet,frame('A'),250);
 f.accept(fleet);
 assert.equal(view().name,'A');assert.equal(view().brokerName,null);assert.equal(view().cached,false);
 assert.equal(f.row().lastName.at,250);
 assert.equal(reduceClassicFleet(fleet,frame('B',true),300),fleet);
 assert.equal(fleet.get('A').lastSeen,null);
});

test('a stale tab saving an older observation cannot undo the latest label',()=>{
 const f=fixture();
 const first=reduceClassicFleet(f.seed(),frame('First'),100);
 f.accept(first);
 f.accept(reduceClassicFleet(first,frame('Second'),200));
 f.accept(first);
 saveClassicProfile(f.store,{...f.scope,devices:undefined});
 assert.equal(f.row().lastName.value,'Second');
 assert.equal(f.row().name,'Alias');
});

test('exact-ID profile accepts its own live name and a full roster still updates in place',()=>{
 const f=fixture();
 const fleet=reduceClassicFleet(f.seed(),frame('Device A'),100);
 const scope=saveClassicProfile(f.store,{...base,discovery:false,id:'A'}).profiles[0];
 rememberClassicDevices(f.store,'Home',scope,['A','B'],fleet);
 assert.deepEqual(f.profile().devices,[{id:'A',name:'',lastName:{value:'Device A',at:100}}]);
 const devices=Array.from({length:99},(_,i)=>({id:'id'+i})).concat({id:'A'});
 const full=saveClassicProfile(f.store,{...base,devices}).profiles[0];
 rememberClassicDevices(f.store,'Home',full,['B','A'],fleet);
 assert.equal(f.profile().devices.length,100);
 assert.equal(f.profile().devices.at(-1).lastName.value,'Device A');
});

test('retained only, disconnected and cross-device metadata cannot supply a saved name',()=>{
 const f=fixture();
 const fleet=reduceClassicFleet(f.seed(),frame('B',true),100);
 f.accept(fleet);
 assert.equal(classicNameView(fleet.get('A'),f.row(),'A',true).name,'B');
 assert.equal(f.row().lastName,undefined);
 const live=reduceClassicFleet(fleet,frame('Live'),110);
 f.accept(classicBrokerLost(live));
 f.accept(new Map([['A',{...live.get('A'),info:meta('Other','B')}]]));
 assert.equal(f.row().lastName,undefined);
 f.accept(reduceClassicFleet(live,frame('Other',false,'B'),120));
 assert.equal(f.row().lastName.value,'Live');
 assert.equal(f.profile().devices[1].lastName.value,'Other');
 assert.equal(classicNameView(null,f.row(),'B',false).name,'B');
});

test('saved names are isolated by profile, endpoint, mode, account, prefix and device id',()=>{
 const f=fixture();
 const fleet=reduceClassicFleet(f.seed(),frame('Live'),100);
 for(const change of [{prefix:'/Other'},{url:'wss://other.example/'},{username:'other'},{discovery:false,id:'A'}])
  rememberClassicDevices(f.store,'Home',{...f.scope,...change},['A'],fleet);
 assert.equal(f.row().lastName,undefined);
 f.accept(fleet);
 const original=f.profile();
 saveClassicProfile(f.store,{...original,name:'Copy'});
 assert.equal(f.row().lastName,undefined);
 saveClassicProfile(f.store,{...original,devices:[{id:'A',lastName:{value:'injected',at:123}}]});
 assert.equal(f.row().lastName.value,'Live');
 saveClassicProfile(f.store,{...original,prefix:'/Other'});
 assert.equal(f.row().lastName,undefined);
 deleteClassicProfile(f.store,'Home');
 assert.equal(f.profile().name,'Copy');
});

test('legacy alias changes and forgetting a device clear its label, heartbeat preview stays independent',()=>{
 const f=fixture();
 rememberClassicHeartbeat(f.store,'Home',f.scope,'A',{uptime:123},90);
 f.accept(reduceClassicFleet(f.seed(),frame('Live'),100));
 nameClassicDevice(f.store,'Home',f.scope,'A','Legacy');
 assert.equal(f.row().lastName,undefined);assert.equal(f.row().preview.uptime,123);
 assert.equal(classicNameView(null,f.row(),'A',true).name,'Legacy');
 f.accept(reduceClassicFleet(f.seed(),frame('New'),110));
 forgetClassicDevice(f.store,'Home','A');
 assert.equal(f.row(),undefined);
 assert.doesNotMatch(f.store.getItem(CLASSIC_PROFILE_KEY),/lastName|New|Legacy|preview/);
});

test('validate exact UTF-8 and discard damaged labels on storage read',()=>{
 const f=fixture();
 const single=classicOptions(base.url,base.prefix,'A');
 const packet=bytes=>classicPacket(single,'/Lab/A/info',bytes);
 for(const name of ['🌱'.repeat(24),'Я'.repeat(48),'Котёл  2','<img>'])
  assert.equal(packet(new TextEncoder().encode(JSON.stringify(meta(name)))).value.name,name);
 const invalid=Buffer.from(JSON.stringify(meta('good')));
 invalid[invalid.indexOf('good')]=0xff;
 assert.equal(packet(invalid),null);
 for(const name of ['',' invalid','Я'.repeat(49),'a\nb','\u0000','\u202e','\ud800']){
  assert.equal(frame(name),null);
  const device={id:'A',lastName:{value:name,at:123}};
  f.store.setItem(CLASSIC_PROFILE_KEY,JSON.stringify({profiles:[{...base,devices:[device]}]}));
  assert.equal(f.row().lastName,undefined);
 }
});

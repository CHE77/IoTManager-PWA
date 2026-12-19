import test from 'node:test';
import {seedClassicFleet} from '../src/lib/classicProfiles.js';
import assert from 'node:assert/strict';
import {classicOptions,classicDiscoveryOptions,classicDiscoveryPacket,emptyClassicFleet,reduceClassicFleet,classicDeviceName,tickClassicHeartbeat,classicNeedsProbe,beginClassicProbe,finishClassicProbe,classicControlAllowed,classicAvailability,classicBrokerLost,classicInfoSource} from '../src/lib/mqttClassic.js';
const opts=classicOptions('ws://127.0.0.1:9002/mqtt','/IoTmanager','ESP1');
const discovery=classicDiscoveryOptions(opts.endpoint,opts.prefix);
const root=opts.root, info={id:'ESP1',name:'МК тест',platform:'ESP32',build:'esp32_4mb',firmware:500,protocol:1,capabilities:['info','heartbeat']};
const hb={session:7,seq:1,uptime:100,heap:28000};
function pkt(suffix,data,retained=false,id='ESP1'){return classicDiscoveryPacket(discovery,opts.prefix+'/'+id+'/'+suffix,JSON.stringify(data),retained);}
function add(f,suffix,data,now=100,retained=false,id='ESP1'){return reduceClassicFleet(f,pkt(suffix,data,retained,id),now);}
function live(){let f=add(emptyClassicFleet(),'config',{topic:root+'/vbtn34',name:'toggle',widget:'toggle'});return add(f,'vbtn34/status',{status:'0'});}
test('Extended subscriptions are scoped separately from mandatory Classic ACL',()=>{assert.deepEqual(opts.extendedTopics,[root+'/info',root+'/heartbeat']);assert.deepEqual(discovery.extendedTopics,[opts.prefix+'/+/info',opts.prefix+'/+/heartbeat']);});
test('retained info supplies device name but is not live evidence',()=>{const f=add(emptyClassicFleet(),'info',info,100,true);const e=f.get('ESP1');assert.equal(e.lastSeen,null);assert.equal(e.data.state,'unknown');assert.equal(classicDeviceName(e,'alias','ESP1'),'МК тест');assert.equal(classicDeviceName(null,'alias','ESP1'),'alias');assert.equal(classicNeedsProbe(f),true);});
test('invalid or cross-device metadata is rejected and unneeded fields omitted',()=>{assert.equal(pkt('info',{...info,id:'ESP2'},true),null);assert.equal(pkt('info',{...info,name:'я'.repeat(49)},true),null);assert.equal(pkt('info',{...info,protocol:99},true),null);assert.equal(pkt('info',{...info,mqttPass:'secret'},true).packet.value.mqttPass,undefined);});
test('retained and invalid heartbeat never authorize live presence',()=>{assert.equal(pkt('heartbeat',hb,true),null);for(const p of [{...hb,session:0},{...hb,seq:-1},{...hb,uptime:2.5},{...hb,heap:'3'}])assert.equal(pkt('heartbeat',p),null);});
test('heartbeat alone is live presence but cannot authorize any widget command',()=>{const f=add(emptyClassicFleet(),'heartbeat',hb);const e=f.get('ESP1');assert.equal(e.data.state,'observed');assert.equal(classicControlAllowed(opts,e.data),false);assert.equal(e.needsSync,true);assert.equal(classicNeedsProbe(beginClassicProbe(f)),false);});
test('heartbeat thresholds are per device and stale values are discarded',()=>{let f=add(live(),'heartbeat',hb,100);f=add(f,'heartbeat',{...hb,session:8},20000,false,'ESP2');f=tickClassicHeartbeat(f,35100);assert.equal(f.get('ESP1').data.state,'suspect');assert.equal(f.get('ESP2').data.state,'observed');assert.equal(classicControlAllowed(opts,f.get('ESP1').data),false);f=tickClassicHeartbeat(f,50100);assert.equal(f.get('ESP1').data.state,'stale');assert.deepEqual(Object.keys(f.get('ESP1').data.values),[]);assert.equal(classicAvailability(f.get('ESP1'),true),'Нет heartbeat');});
test('duplicates and old sequence do not refresh last seen; wrap accepted',()=>{let f=add(live(),'heartbeat',{...hb,seq:2},100);assert.equal(add(f,'heartbeat',{...hb,seq:2},999),f);assert.equal(add(f,'heartbeat',hb,999),f);f=add(f,'heartbeat',{...hb,session:8,seq:0xffffffff},1000);assert.equal(add(f,'heartbeat',{...hb,session:8,seq:0},1010).get('ESP1').heartbeatAt,1010);});
test('new session clears previous values and requests a fresh snapshot',()=>{let f=add(live(),'heartbeat',hb);assert.equal(classicControlAllowed(opts,f.get('ESP1').data),true);f=add(f,'heartbeat',{...hb,session:8},1000);assert.equal(f.get('ESP1').needsSync,true);assert.equal(classicControlAllowed(opts,f.get('ESP1').data),false);f=add(f,'vbtn34/status',{status:'0'},1001);assert.equal(classicControlAllowed(opts,f.get('ESP1').data),true);});
test('live LWT takes precedence; retained stale LWT after live heartbeat is ignored',()=>{let f=add(live(),'heartbeat',hb);assert.equal(add(f,'state',{status:'offline'},101,true),f);f=add(f,'state',{status:'offline'},102);assert.equal(f.get('ESP1').data.state,'offline');f=add(f,'vbtn34/status',{status:'0'},103);assert.equal(f.get('ESP1').data.state,'offline');f=add(f,'heartbeat',{...hb,seq:2},200);assert.equal(f.get('ESP1').data.state,'observed');assert.equal(f.get('ESP1').needsSync,true);assert.equal(classicControlAllowed(opts,f.get('ESP1').data),false);});
test('heartbeat recovery after stale requires fresh values, not stale unsolicited status',()=>{let f=add(live(),'heartbeat',hb);f=tickClassicHeartbeat(f,50100);f=add(f,'vbtn34/status',{status:'0'},51000);assert.equal(f.get('ESP1').data.state,'stale');f=add(f,'heartbeat',{...hb,seq:2},52000);assert.equal(f.get('ESP1').needsSync,true);assert.equal(classicControlAllowed(opts,f.get('ESP1').data),false);});
test('periodic HELLO remains for mixed fleet and does not mark heartbeat device stale',()=>{let f=add(live(),'heartbeat',hb);assert.equal(classicNeedsProbe(f),false);f=add(f,'x/status',{status:'1'},120,false,'ESP2');assert.equal(classicNeedsProbe(f),true);f=finishClassicProbe(f,1000,new Set());assert.equal(f.get('ESP1').data.state,'observed');assert.equal(f.get('ESP2').data.state,'stale');});
test('broker loss is independent of heartbeat and blocks control',()=>{let f=add(live(),'heartbeat',hb);f=classicBrokerLost(f);assert.equal(tickClassicHeartbeat(f,100000).get('ESP1').data.state,'broker_lost');assert.equal(classicControlAllowed(opts,f.get('ESP1').data),false);});

test('build metadata is optional and constrained',()=>{
 const value=pkt('info',{...info,extendedVersion:'0.15.2-alpha.1',gitRevision:'2451e0a3aa1e-dirty'},true).packet.value;
 assert.equal(value.extendedVersion,'0.15.2-alpha.1');assert.equal(value.gitRevision,'2451e0a3aa1e-dirty');
 const bad=pkt('info',{...info,extendedVersion:'<bad>',gitRevision:'untrusted'},true).packet.value;
 assert.equal(bad.extendedVersion,undefined);assert.equal(bad.gitRevision,undefined);
 assert.equal(pkt('info',info,true).packet.value.extendedVersion,undefined);
});
test('metadata name update preserves heartbeat and widget values',()=>{
 let f=add(live(),'heartbeat',hb,100);f=add(f,'info',info,110,true);f=add(f,'info',{...info,name:'Новое имя'},120);
 const e=f.get('ESP1');assert.equal(classicDeviceName(e,'alias','ESP1'),'Новое имя');assert.equal(e.heartbeatAt,100);assert.equal(e.data.values.vbtn34,'0');assert.equal(e.lastSeen,100);
});

test('management metadata never grants write capabilities',()=>{
 const p=pkt('info',{...info,capabilities:['info','heartbeat','rpc-disabled','rename','admin']},true);
 assert.deepEqual(p.packet.value.capabilities,['info','heartbeat','rpc-disabled']);
 const f=reduceClassicFleet(emptyClassicFleet(),p,100);
 assert.equal(classicControlAllowed(opts,f.get('ESP1').data),false);
});


test('key proof advertisement is metadata only, never write authority',()=>{
 const f=add(emptyClassicFleet(),'info',{...info,capabilities:['info','rpc-disabled','rpc-key-proof','rename']},100,true);
 const e=f.get('ESP1');assert.deepEqual(e.info.capabilities,['info','rpc-disabled','rpc-key-proof']);
 assert.equal(classicControlAllowed(opts,e.data),false);assert.equal(e.lastSeen,null);
});
test('name update distinguishes retained and live publications without granting authority',()=>{
 let f=add(emptyClassicFleet(),'info',info,100,true);
 assert.equal(classicInfoSource(f.get('ESP1'),true),'Retained · сохранено брокером');
 f=add(f,'info',{...info,name:'Новое имя'},200);
 const e=f.get('ESP1');assert.equal(e.infoAt,200);assert.equal(e.infoSource,'live');
 assert.equal(e.info.name,'Новое имя');assert.equal(e.info.id,'ESP1');assert.equal(e.lastSeen,null);
 assert.equal(classicControlAllowed(opts,e.data),false);
 assert.equal(add(f,'info',info,300,true),f);
});
test('broker loss marks cached info as previous rather than live',()=>{
 const f=classicBrokerLost(add(emptyClassicFleet(),'info',info,100));
 const e=f.get('ESP1');assert.equal(e.info.name,info.name);assert.equal(e.infoSource,'previous');
 assert.equal(classicInfoSource(e,false),'Из предыдущего подключения');
 assert.equal(classicInfoSource(e,true),'Из предыдущего подключения');
});
test('live info state is independent across controllers',()=>{
 let f=add(emptyClassicFleet(),'info',info,100);
 f=add(f,'info',{...info,id:'ESP2'},200,true,'ESP2');
 assert.equal(f.get('ESP1').infoSource,'live');assert.equal(f.get('ESP2').infoSource,'retained');
 assert.equal(classicInfoSource(null,true),'Нет сведений');
});

const pre9='0.15.2-beta.1-pre.9+testing.1',pre10='0.15.2-beta.1-pre.10';
const buildInfo={...info,extendedVersion:pre9,gitRevision:'abcdef012345-dirty'};
test('Extended version survives MQTT bytes, discovery and a version-only publication',()=>{
 const event=classicDiscoveryPacket(discovery,root+'/info',Buffer.from(JSON.stringify(buildInfo)),true);
 let fleet=reduceClassicFleet(add(live(),'heartbeat',hb,100),event,110);
 const before=fleet.get('ESP1');
 assert.deepEqual(before.info,buildInfo);
 assert.equal(before.infoSource,'retained');
 fleet=add(fleet,'info',{...buildInfo,extendedVersion:pre10},120);
 const after=fleet.get('ESP1');
 assert.deepEqual(after.info,{...before.info,extendedVersion:pre10});
 assert.equal(after.infoAt,120);
 assert.equal(after.infoSource,'live');
 assert.equal(after.data,before.data);
 assert.equal(after.heartbeat,before.heartbeat);
 assert.equal(after.lastSeen,100);
 assert.equal(add(fleet,'info',buildInfo,130,true),fleet);
});
test('invalid or absent version clears the old version and preserves independent metadata',()=>{
 const fleet=add(emptyClassicFleet(),'info',buildInfo);
 for(const extendedVersion of [undefined,null,500,{},[pre9],'',pre9+' ', ' '+pre10,pre10+'\n',
  '1.2','1.2.3+','1.2.3+a+b','1.2.3+test..1','1.2.3+<tag>','1.2.3+'+'x'.repeat(43)]){
  const e=add(fleet,'info',{...buildInfo,extendedVersion},200).get('ESP1');
  assert.deepEqual(e.info,{...info,gitRevision:buildInfo.gitRevision});
  assert.equal(e.infoAt,200);
 }
 for(const extendedVersion of ['1.2.3+build.42','1.2.3+'+'x'.repeat(42)]){
  assert.equal(pkt('info',{...info,extendedVersion}).packet.value.extendedVersion,extendedVersion);
 }
});
test('cached version is marked previous on broker loss and replaced on reconnect',()=>{
 const lost=classicBrokerLost(add(emptyClassicFleet(),'info',buildInfo));
 const previous=lost.get('ESP1');
 assert.equal(previous.infoSource,'previous');
 assert.equal(previous.info.extendedVersion,pre9);
 const seeded=seedClassicFleet({devices:[{id:'ESP1',name:'alias'}]});
 assert.equal(seeded.get('ESP1').info,undefined);
 assert.equal(classicDeviceName(seeded.get('ESP1'),'alias','ESP1'),'alias');
 const retained=add(seeded,'info',{...buildInfo,extendedVersion:pre10},200,true);
 assert.equal(retained.get('ESP1').infoSource,'retained');
 assert.equal(retained.get('ESP1').info.extendedVersion,pre10);
 const current=add(retained,'info',info,300).get('ESP1');
 assert.equal(current.infoSource,'live');
 assert.equal(current.info.extendedVersion,undefined);
 assert.equal(current.lastSeen,null);
});

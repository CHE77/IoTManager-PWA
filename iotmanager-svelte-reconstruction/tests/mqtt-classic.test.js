import test from 'node:test';import assert from 'node:assert/strict';
import {classicOptions,classicPacket,reduceClassic,emptyClassic} from '../src/lib/mqttClassic.js';
const o=classicOptions('ws://127.0.0.1:9002/mqtt','/IoTmanager','10995488-1458208');
const topic=o.root+'/vbtn34';const widget={topic,name:'toggle',widget:'toggle',order:1};
test('subscribes only to target device',()=>assert.deepEqual(o.topics,[o.root+'/config',o.root+'/+/status',o.root+'/state']));
test('rejects unsafe URLs and topic wildcard',()=>{assert.throws(()=>classicOptions('ws://example.com','/IoTmanager','x'));assert.throws(()=>classicOptions(o.endpoint,'/IoTmanager','#'));});
test('accepts original MQTT widget and status',()=>{let d=reduceClassic(emptyClassic(),classicPacket(o,o.root+'/config',JSON.stringify(widget)));d=reduceClassic(d,classicPacket(o,topic+'/status','{"status":"1.00"}'));assert.equal(d.layout.length,1);assert.equal(d.values.vbtn34,'1.00');assert.equal(d.state,'observed')});
test('rejects other device and spoofed widget topic',()=>{assert.equal(classicPacket(o,'/IoTmanager/another/config',JSON.stringify(widget)),null);assert.equal(classicPacket(o,o.root+'/config',JSON.stringify({...widget,topic:'/IoTmanager/another/vbtn34'})),null)});
test('ignores retained status and accepts offline last will',()=>{assert.equal(classicPacket(o,topic+'/status','{"status":"0"}',true),null);assert.equal(classicPacket(o,o.root+'/state','{"status":"offline"}',true).value,'offline')});
test('deduplicates config; rejects malformed or unsupported chart payloads',()=>{let p=classicPacket(o,o.root+'/config',JSON.stringify(widget));let d=reduceClassic(reduceClassic(emptyClassic(),p),p);assert.equal(d.layout.length,1);assert.equal(classicPacket(o,topic+'/status','bad'),null);assert.equal(classicPacket(o,topic+'/status','{"status":[]}'),null)});
import {classicBinary,classicControlAllowed,classicControllableIds,classicControlCommand,classicControlObserved} from '../src/lib/mqttClassic.js';
const observed=()=>reduceClassic(reduceClassic(emptyClassic(),classicPacket(o,o.root+'/config',JSON.stringify(widget))),classicPacket(o,topic+'/status','{"status":"0"}'));
test('classic sends only non-retained single QoS0 control',()=>assert.deepEqual(classicControlCommand(o,observed(),'vbtn34','1'),{topic:topic+'/control',payload:'1',options:{qos:0,retain:false}}));
test('classic rejects different device, prefix and element',()=>{for(const opts of [{...o,id:'other'},{...o,prefix:'/other'}])assert.equal(classicControlAllowed(opts,observed()),false);assert.throws(()=>classicControlCommand(o,observed(),'runtime1873','1'));});
test('classic requires observed binary state and unique matching toggle',()=>{const d=observed();assert.equal(classicControlAllowed(o,{...d,state:'offline'}),false);assert.equal(classicControlAllowed(o,{...d,values:{}}),false);assert.equal(classicControlAllowed(o,{...d,layout:[...d.layout,{...widget,widget:'input'}]}),false);assert.equal(classicControlAllowed(o,{...d,layout:[{...widget,widget:'anydata'}]}),false)});
test('classic rejects invalid and already observed values',()=>{for(const v of ['0','2','true',1])assert.throws(()=>classicControlCommand(o,observed(),'vbtn34',v));});
test('classic confirms only exact fresh matching status',()=>{assert.equal(classicControlObserved(classicPacket(o,topic+'/status','{"status":"1.00"}'),'1'),true);assert.equal(classicControlObserved(classicPacket(o,topic+'/status','{"status":"1"}',true),'1'),false);assert.equal(classicControlObserved(classicPacket(o,o.root+'/vout43/status','{"status":"1"}'),'1'),false);assert.equal(classicControlObserved(classicPacket(o,topic+'/status','{"status":"0"}'),'1'),false);});

import {classicDiscoveryOptions,classicDiscoveryPacket,emptyClassicFleet,reduceClassicFleet} from '../src/lib/mqttClassic.js';
const discovery=classicDiscoveryOptions(o.endpoint,o.prefix);
const second=o.prefix+'/LAB-CLASSIC';
const fleetPacket=(topic,value,retained=false)=>classicDiscoveryPacket(discovery,topic,JSON.stringify(value),retained);
test('discovery scopes wildcard subscription to one validated prefix',()=>{assert.deepEqual(discovery.topics,['/IoTmanager/+/config','/IoTmanager/+/+/status','/IoTmanager/+/state']);assert.throws(()=>classicDiscoveryOptions(o.endpoint,'/IoTmanager/#'));});
test('discovery isolates same widget IDs and values by controller',()=>{let f=emptyClassicFleet();for(const [root,v] of [[o.root,'0'],[second,'1']]){f=reduceClassicFleet(f,fleetPacket(root+'/config',{...widget,topic:root+'/vbtn34'}),100);f=reduceClassicFleet(f,fleetPacket(root+'/vbtn34/status',{status:v}),200);}assert.equal(f.size,2);assert.equal(f.get(o.id).data.values.vbtn34,'0');assert.equal(f.get('LAB-CLASSIC').data.values.vbtn34,'1');assert.equal(f.get('LAB-CLASSIC').data.layout[0].topic,second+'/vbtn34');assert.equal(f.get(o.id).lastSeen,200);assert.equal(classicControlAllowed({...discovery,id:'LAB-CLASSIC',root:second},f.get('LAB-CLASSIC').data),true);});
test('discovery rejects foreign prefix, malformed paths and cross-device layout',()=>{for(const [t,w] of [['/Other/X/config',widget],[second+'/config',widget],[second+'/x/y/status',{status:'1'}],['/IoTmanager/+/config',widget]])assert.equal(fleetPacket(t,w),null);});
test('discovery does not accept retained status or layouts as live evidence',()=>{assert.equal(fleetPacket(second+'/vbtn34/status',{status:'1'},true),null);assert.equal(fleetPacket(second+'/config',{...widget,topic:second+'/vbtn34'},true),null);let f=reduceClassicFleet(emptyClassicFleet(),fleetPacket(second+'/state',{status:'offline'},true),100);assert.equal(f.get('LAB-CLASSIC').lastSeen,null);assert.equal(f.get('LAB-CLASSIC').data.received,false);assert.equal(f.get('LAB-CLASSIC').data.state,'offline');});
test('discovery is bounded and does not mutate previous snapshots',()=>{let f=emptyClassicFleet();const initial=f;for(let i=0;i<101;i++)f=reduceClassicFleet(f,fleetPacket('/IoTmanager/dev'+i+'/x/status',{status:i}));assert.equal(f.size,100);assert.equal(initial.size,0);assert.equal(f.has('dev100'),false);});

 test('arbitrary device toggle uses its own exact root and ID',()=>{const opts=classicOptions(o.endpoint,o.prefix,'ESP32-demo');const id='btn12',root=opts.root;const w={name:'custom',widget:'toggle',topic:root+'/'+id};let d=reduceClassic(emptyClassic(),classicPacket(opts,root+'/config',JSON.stringify(w)));d=reduceClassic(d,classicPacket(opts,root+'/'+id+'/status','{"status":"0"}'));assert.deepEqual(classicControllableIds(opts,d),[id]);assert.deepEqual(classicControlCommand(opts,d,id,'1'),{topic:root+'/'+id+'/control',payload:'1',options:{qos:0,retain:false}});assert.throws(()=>classicControlCommand(o,d,id,'1'));assert.equal(classicControlObserved({kind:'status',id,value:'1'},'1',id),true);assert.equal(classicControlObserved({kind:'status',id:'vbtn34',value:'1'},'1',id),false);});
 test('offline discards old values; unrelated live status cannot re-enable stale toggle',()=>{let d=reduceClassic(observed(),{kind:'state',value:'offline',retained:false});assert.equal(classicControlAllowed(o,d),false);assert.deepEqual(Object.keys(d.values),[]);d=reduceClassic(d,{kind:'status',id:'other',value:'1'});assert.equal(classicControlAllowed(o,d),false);d=reduceClassic(d,{kind:'status',id:'vbtn34',value:'0'});assert.equal(classicControlAllowed(o,d),true);});
 test('multiple toggles require their own received binary values',()=>{const d=observed();const t={name:'toggle',widget:'toggle',topic:o.root+'/second'};let next=reduceClassic(d,{kind:'widget',id:'second',value:t});assert.deepEqual(classicControllableIds(o,next),['vbtn34']);next=reduceClassic(next,{kind:'status',id:'second',value:'1'});assert.deepEqual(classicControllableIds(o,next).sort(),['second','vbtn34']);assert.throws(()=>classicControlCommand(o,next,'second','1'));assert.equal(classicControlCommand(o,next,'second','0').topic,t.topic+'/control');});
 test('non-toggle and cross-device layouts are not controllable',()=>{const d=observed();const w={...widget,widget:'input',topic:o.root+'/input'};const next={...d,layout:[...d.layout,w,{...widget,topic:second+'/other'}],values:{...d.values,input:'0',other:'0'}};assert.deepEqual(classicControllableIds(o,next),['vbtn34']);assert.throws(()=>classicControlCommand(o,next,'input','1'));assert.throws(()=>classicControlCommand(o,next,'other','1'));assert.deepEqual(classicControllableIds(null,next),[]);});

import {classicControlMode} from '../src/lib/mqttClassic.js';
function withWidget(w,value='0',opts=o,id='control1'){
 const layout={name:w.name||w.widget,topic:opts.root+'/'+id,...w};
 return reduceClassic(reduceClassic(emptyClassic(),classicPacket(opts,opts.root+'/config',JSON.stringify(layout))),classicPacket(opts,opts.root+'/'+id+'/status',JSON.stringify({status:value})));
}
test('classic buttons send configured action, not an assumed state acknowledgement',()=>{
 const d=withWidget({widget:'btn',send:'test'},'0');
 assert.deepEqual(classicControllableIds(o,d),['control1']);assert.equal(classicControlMode(o,d,'control1'),'action');
 assert.equal(classicControlCommand(o,d,'control1','test').payload,'test');
 assert.throws(()=>classicControlCommand(o,d,'control1','1'));
 assert.equal(classicControlObserved({kind:'status',id:'control1',value:'test'},'test','control1','action'),false);
});
test('classic range sends integer raw units and rejects out of range values',()=>{
 const d=withWidget({widget:'range',k:.0977,min:0,max:100},'0');
 assert.equal(classicControlCommand(o,d,'control1','512').payload,'512');
 for(const v of ['1024','-1','1.2','NaN','0x10'])assert.throws(()=>classicControlCommand(o,d,'control1',v));
 assert.equal(classicControlObserved({kind:'status',id:'control1',value:'512.00'},'512','control1','range'),true);
});
test('classic select uses option values or array indices',()=>{
 const d=withWidget({widget:'select',options:['Off','On']},'0');assert.equal(classicControlCommand(o,d,'control1','1').payload,'1');
 assert.throws(()=>classicControlCommand(o,d,'control1','2'));
 const custom=withWidget({widget:'select',options:[{label:'Quiet',value:'quiet'},{label:'Fast',value:'fast'}]},'quiet');
 assert.equal(classicControlCommand(o,custom,'control1','fast').payload,'fast');
});
test('classic input number supports fractions, rejects invalid numbers, compares numerical statuses',()=>{
 const d=withWidget({widget:'input',type:'number'},'0');assert.equal(classicControlCommand(o,d,'control1','12.5').payload,'12.5');
 for(const v of ['','Infinity','0x10','NaN','1e999','0.00'])assert.throws(()=>classicControlCommand(o,d,'control1',v));
 assert.equal(classicControlObserved({kind:'status',id:'control1',value:'12.500'},'12.5','control1','number'),true);
});
test('classic text preserves UTF-8 and limits ambiguous or excessive payloads',()=>{
 const d=withWidget({widget:'input',type:'text'},'старое');
 for(const v of ['Привет / MQTT','', '1.00'])assert.equal(classicControlCommand(o,d,'control1',v).payload,v);
 for(const v of ['HELLO','HELLO world','a\0b','{"status":"1"}','я'.repeat(65)])assert.throws(()=>classicControlCommand(o,d,'control1',v));
 assert.equal(classicControlObserved({kind:'status',id:'control1',value:'1'},'1.00','control1','text'),false);
});
test('classic time and date validate real values',()=>{
 const t=withWidget({widget:'input',type:'time'},'02:00'),d=withWidget({widget:'input',type:'date'},'2026-12-01');
 assert.equal(classicControlCommand(o,t,'control1','18:25').payload,'18:25');
 assert.equal(classicControlCommand(o,d,'control1','2028-02-29').payload,'2028-02-29');
 for(const v of ['24:00','12:60','1:00'])assert.throws(()=>classicControlCommand(o,t,'control1',v));
 for(const v of ['2026-02-29','2026-13-01','2026-04-31','01.12.2026'])assert.throws(()=>classicControlCommand(o,d,'control1',v));
});
test('all new controls require their own live status, unique layout and exact controller root',()=>{
 const opts=classicOptions(o.endpoint,o.prefix,'1113900-1458208');
 const d=withWidget({widget:'input',type:'text'},'old',opts,'x');
 assert.equal(classicControlCommand(opts,d,'x','new').topic,opts.root+'/x/control');
 for(const bad of [{...d,values:{}},{...d,state:'offline'},{...d,layout:[...d.layout,...d.layout]}])assert.throws(()=>classicControlCommand(opts,bad,'x','new'));
 assert.throws(()=>classicControlCommand(o,d,'x','new'));
 assert.equal(classicControlObserved({kind:'status',id:'other',value:'new'},'new','x','text'),false);
});

test('classic date compares legacy dotted status with native ISO date',()=>{const d=withWidget({widget:'input',type:'date'},'13.12.2026');assert.throws(()=>classicControlCommand(o,d,'control1','2026-12-13'));assert.equal(classicControlObserved({kind:'status',id:'control1',value:'14.12.2026'},'2026-12-14','control1','date'),true);});

import {classicLivePacket,finishClassicProbe,classicBrokerLost,classicAvailability} from '../src/lib/mqttClassic.js';
function twoLive(){let f=emptyClassicFleet();for(const root of [o.root,second]){f=reduceClassicFleet(f,fleetPacket(root+'/config',{...widget,topic:root+'/vbtn34'}),10);f=reduceClassicFleet(f,fleetPacket(root+'/vbtn34/status',{status:'0'}),20);}return f;}
test('HELLO timeout marks only silent controller stale and preserves layout/list',()=>{let f=twoLive();f=reduceClassicFleet(f,fleetPacket(o.root+'/vbtn34/status',{status:'1'}),110);const n=finishClassicProbe(f,100,new Set([o.id]));assert.equal(n.size,2);assert.equal(n.get(o.id).data.state,'observed');assert.equal(n.get('LAB-CLASSIC').data.state,'stale');assert.equal(n.get('LAB-CLASSIC').data.layout.length,1);assert.deepEqual(Object.keys(n.get('LAB-CLASSIC').data.values),[]);assert.equal(f.get('LAB-CLASSIC').data.state,'observed');});
test('stale device cannot send command, fresh own status restores it',()=>{let f=finishClassicProbe(twoLive(),100,new Set());let opt={...discovery,id:'LAB-CLASSIC',root:second};assert.equal(classicControlAllowed(opt,f.get(opt.id).data),false);f=reduceClassicFleet(f,fleetPacket(second+'/vbtn34/status',{status:'0'}),200);assert.equal(classicControlAllowed(opt,f.get(opt.id).data),true);assert.equal(f.get(o.id).data.state,'stale');});
test('LWT offline preserved during timeout and not counted as last live message',()=>{let f=twoLive();f=reduceClassicFleet(f,fleetPacket(second+'/state',{status:'offline'}),120);f=finishClassicProbe(f,100,new Set());assert.equal(f.get('LAB-CLASSIC').data.state,'offline');assert.equal(f.get('LAB-CLASSIC').lastSeen,20);assert.equal(classicLivePacket({kind:'state',value:'offline'}),false);});
test('retained online cannot restore offline state or old values',()=>{let f=twoLive();f=reduceClassicFleet(f,fleetPacket(second+'/state',{status:'offline'},true),100);f=reduceClassicFleet(f,fleetPacket(second+'/state',{status:'online'},true),110);assert.equal(f.get('LAB-CLASSIC').data.state,'offline');assert.equal(f.get('LAB-CLASSIC').lastSeen,20);assert.deepEqual(Object.keys(f.get('LAB-CLASSIC').data.values),[]);});
test('broker loss retains both device layouts but invalidates values and commands',()=>{let f=classicBrokerLost(twoLive());assert.equal(f.size,2);for(const entry of f.values()){assert.equal(entry.data.state,'broker_lost');assert.equal(entry.data.layout.length,1);assert.deepEqual(Object.keys(entry.data.values),[]);assert.equal(classicAvailability(entry,false),'Брокер недоступен');}assert.equal(classicControlAllowed(o,f.get(o.id).data),false);});
test('fresh layout alone after timeout does not allow control until status arrives',()=>{let f=finishClassicProbe(twoLive(),100,new Set());f=reduceClassicFleet(f,fleetPacket(o.root+'/config',widget),200);assert.equal(f.get(o.id).data.state,'observed');assert.equal(classicControlAllowed(o,f.get(o.id).data),false);});

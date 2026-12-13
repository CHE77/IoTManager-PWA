import test from 'node:test';
import assert from 'node:assert/strict';
import {LabTransport} from '../src/lib/transport.js';
import {TEST_DEVICE,TEST_BUTTON,validateVirtualButton,buttonValue} from '../src/lib/virtualButtonTest.js';
import {sanitizeTrace} from '../scripts/trace.mjs';
const model=()=>({settings:{id:TEST_DEVICE,mqttPrefix:'/IoTmanager'},config:[{id:TEST_BUTTON,subtype:'VButton',widget:'toggle',type:'Reading'}],scenario:' '});
function setup(initial='0'){
 const t=new LabTransport('unused',null,true),sent=[];let state=initial;
 const ws={readyState:1,send(w){sent.push(w);state=w.endsWith('/1')?'1':'0'},close(){this.readyState=3}};
 Object.assign(t,{socket:ws,authSocket:ws,allowVirtualButtonTest:true,loadConfig:async()=>model(),request:async(cmd,headers)=>{assert.equal(cmd,'/params');assert.deepEqual(headers,['params']);return {params:{[TEST_BUTTON]:state}}}});
 return {t,ws,sent};
}
test('exact physical-device identity, VButton and blank scenario required',()=>{
 assert.doesNotThrow(()=>validateVirtualButton(model()));for(const change of [m=>m.settings.id='other',m=>m.config[0].subtype='ButtonOut',m=>m.config.push({...m.config[0]}),m=>m.scenario='rule',m=>delete m.scenario]){const m=model();change(m);assert.throws(()=>validateVirtualButton(m))}
});
test('binary button values accept decimal strings without treating missing values as zero',()=>{for(const x of [0,'0','0.00'])assert.equal(buttonValue({[TEST_BUTTON]:x}),'0');for(const x of [1,'1','1.00'])assert.equal(buttonValue({[TEST_BUTTON]:x}),'1');for(const x of [undefined,null,'',false,'2','abc'])assert.equal(buttonValue({[TEST_BUTTON]:x}),null)});
test('read-only transport rejects generic control, configuration, and system writes',()=>{const {t,sent}=setup();for(const cmd of ['/control','/sgnittes','/txcommit','/gifnoc','/tuoyal','/oiranecs','/reboot','/order'])assert.throws(()=>t.send(cmd,'anything'),/запись отключена/);assert.deepEqual(sent,[])});
test('disabled test mode or invalid values cannot send',async()=>{const {t,sent}=setup();await assert.rejects(t.testVirtualButton('1/other'));t.allowVirtualButtonTest=false;await assert.rejects(t.testVirtualButton('1'));assert.deepEqual(sent,[])});
test('one explicit command with verified readback',async()=>{const {t,sent}=setup();const r=await t.testVirtualButton('1');assert.equal(r.confirmed,true);assert.equal(r.value,'1');assert.equal(r.before,'0');assert.deepEqual(sent,['/control|vbtn34/1']);assert.equal(t.buttonTestBusy,false)});
test('already matching state is not sent again',async()=>{const {t,sent}=setup('1.00');const r=await t.testVirtualButton('1');assert.equal(r.already,true);assert.deepEqual(sent,[])});
test('new or unauthenticated socket cannot send',async()=>{const {t,sent}=setup();t.authSocket=null;await assert.rejects(t.testVirtualButton('1'),/авторизация/);assert.deepEqual(sent,[])});
test('lost connection after send is unknown, never replayed',async()=>{const {t,ws,sent}=setup();ws.send=w=>{sent.push(w);ws.readyState=3};const r=await t.testVirtualButton('1');assert.equal(r.confirmed,false);assert.deepEqual(sent,['/control|vbtn34/1']);assert.equal(t.buttonTestBusy,false)});
test('readback with no target state is unknown, no retries of command',async()=>{const {t,sent}=setup();t.request=async()=>({params:{}});assert.equal((await t.testVirtualButton('1')).confirmed,false);assert.deepEqual(sent,['/control|vbtn34/1'])});
test('control result log excludes payload and secrets',()=>assert.deepEqual(sanitizeTrace({event:'control_result',kind:'confirmed',code:1,token:'secret',data:'secret'}),{event:'control_result',kind:'confirmed',code:1}));

const topic='/IoTmanager/'+TEST_DEVICE+'/'+TEST_BUTTON;
const statusFrame=(topic,status)=>new TextEncoder().encode('status|0012|'+JSON.stringify({topic,status}));
test('actual binary status confirms when /params omits the virtual button',async()=>{
 const {t,ws,sent}=setup();t.request=async()=>({params:{onStart:'1'}});
 ws.send=w=>{sent.push(w);t.receive(statusFrame(topic,'1.00'))};
 const r=await t.testVirtualButton('1');assert.equal(r.confirmed,true);assert.equal(r.source,'status');assert.equal(r.value,'1');assert.equal(r.before,null);assert.deepEqual(sent,['/control|vbtn34/1']);assert.equal(t.listeners.size,0);
});
test('event from different device with same button ID cannot confirm',async()=>{
 const {t,ws,sent}=setup();t.request=async()=>({params:{}});
 ws.send=w=>{sent.push(w);t.receive(statusFrame('/IoTmanager/another/'+TEST_BUTTON,'1'))};
 const r=await t.testVirtualButton('1');assert.equal(r.confirmed,false);assert.equal(r.reason,'missing');assert.equal(sent.length,1);assert.equal(t.listeners.size,0);
});
test('event from correct device with wrong value does not confirm',async()=>{
 const {t,ws,sent}=setup();t.request=async()=>({params:{}});ws.send=w=>{sent.push(w);t.receive(statusFrame(topic,'0'))};
 const r=await t.testVirtualButton('1');assert.equal(r.confirmed,false);assert.equal(r.reason,'mismatch');assert.equal(sent.length,1);
});
test('matching status during control read is accepted when params has no button',async()=>{
 const {t,ws,sent}=setup();let reads=0;t.request=async()=>{if(++reads===2)t.receive(statusFrame(topic,'1'));return {params:{}}};ws.send=w=>sent.push(w);
 const r=await t.testVirtualButton('1');assert.equal(r.confirmed,true);assert.equal(r.source,'status');assert.equal(sent.length,1);
});
test('successful params fallback reports its own source',async()=>{const {t,sent}=setup();const r=await t.testVirtualButton('1');assert.equal(r.source,'params');assert.equal(sent.length,1)});
test('observation trace accepts only metadata',()=>assert.deepEqual(sanitizeTrace({event:'control_observation',kind:'status',code:1,topic,data:'secret'}),{event:'control_observation',kind:'status',code:1}));

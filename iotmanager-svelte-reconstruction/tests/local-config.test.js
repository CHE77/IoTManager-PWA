import test from 'node:test';
import assert from 'node:assert/strict';
import {LocalTransport,localRows} from '../src/lib/localConfig.js';

const root='/home/unit';
const layout=[{topic:root+'/a',w:3},{topic:root+'/b',w:1}];
const frames={
 itemsj:[{subtype:'Variable',extra:'private'}],
 widget:[{name:'text',widget:'anydata',options:['private']}],
 config:[{id:'a',subtype:'Variable',widget:'text',other:'private'},
         {id:'b',subtype:'Variable',widget:'text',order:0,descr:'B'},
         {id:'c',subtype:'Variable',widget:'nil',order:2}],
 settin:{id:'unit',mqttPrefix:'/home',extra:'private'}
};
const packet=(header,value)=>new TextEncoder().encode(header+'|0012|'+
 (header==='scenar'?value:JSON.stringify(value))).buffer;

async function fixture(t){
 class Socket{
  commands=[];
  constructor(){queueMicrotask(()=>{this.readyState=1;this.onopen()})}
  send(message){this.commands.push(message.split('|')[0])}
  close(){if(this.readyState===3)return;this.readyState=3;this.onclose({code:1000})}
  receive(data){this.onmessage({data})}
  snapshot(){for(const [header,value] of Object.entries(frames))this.receive(packet(header,value))}
 }
 const transport=new LocalTransport('unused',Socket);
 t.after(()=>transport.close());
 await transport.connect();
 return {transport,socket:transport.socket};
}
const next=()=>new Promise(resolve=>setImmediate(resolve));

test('LAN projection uses explicit zero, falls back to saved weight and excludes private fields',()=>{
 const snapshot=localRows(frames,layout);
 assert.equal(snapshot.root,root);
 assert.deepEqual(snapshot.rows.map(row=>[row.id,row.order]),[['b',0],['c',2],['a',3]]);
 assert.equal(snapshot.rows[1].widget,'');
 assert.equal(snapshot.rows[0].renderer,'anydata');
 assert.ok(!JSON.stringify(snapshot).includes('private'));
 assert.throws(()=>localRows(frames,[{topic:'/home/other/a'}]));
 assert.throws(()=>localRows({...frames,config:[{id:'a'},{id:'a'}]},layout));
 assert.throws(()=>localRows({...frames,itemsj:null},layout));
 assert.deepEqual(localRows({...frames,config:[]},[]).rows,[]);
});

test('open device works without credentials or empty scenario frame, no private frames emitted',async t=>{
 const {transport,socket}=await fixture(t);
 const messages=[];
 transport.subscribe(msg=>messages.push(msg));
 const result=transport.readElements(layout);
 await next();
 // An ordinary elements read ignores even a malformed, unused scenario.
 const malformed=new Uint8Array(packet('scenar','x'));
 malformed[12]=255;
 socket.receive(malformed.buffer);
 socket.snapshot();
 assert.equal((await result).rows.length,3);
 socket.receive(packet('scenar','private'));
 assert.deepEqual(messages,[]);
 assert.deepEqual(socket.commands,['/config']);
 for(const cmd of ['/control','/gifnoc','/tuoyal','/sgnittes','/system','/connection','/list'])
  assert.throws(()=>transport.send(cmd));
});

test('login occurs only on request and only on the original open connection',async t=>{
 const {transport,socket}=await fixture(t);
 await assert.rejects(transport.login('fixture','fixture'));
 const first=transport.readElements(layout);
 await next();
 socket.receive('/authreq|');
 assert.equal(await first,null);
 assert.equal(await transport.readElements(layout),null);
 await assert.rejects(transport.login('bad:format','fixture'));
 assert.deepEqual(socket.commands,['/config']);
 const pending=transport.login('fixture','fixture');
 await next();
 socket.close();
 await assert.rejects(pending);
 socket.receive('/authok|');
 await assert.rejects(transport.readElements(layout));
 assert.deepEqual(socket.commands,['/config','/auth']);
 assert.equal(transport.authSocket,null);
});

test('partial configuration never renders after disconnect',async t=>{
 const {transport,socket}=await fixture(t);
 const result=transport.readElements(layout);
 await next();
 socket.receive(packet('config',frames.config));
 socket.receive(packet('settin',frames.settin));
 assert.ok(transport.pending);
 socket.close();
 await assert.rejects(result);
 assert.equal(transport.pending,null);
});

test('an explicit access challenge after successful login requires fresh approval',async t=>{
 const {transport,socket}=await fixture(t);
 const first=transport.readElements(layout);
 await next();
 socket.receive('/authreq|');
 assert.equal(await first,null);
 const login=transport.login('fixture','fixture');
 await next();
 socket.receive('/authok|');
 await login;
 const second=transport.readElements(layout);
 await next();
 socket.receive('/authreq|');
 assert.equal(await second,null);
 assert.equal(transport.authSocket,null);
 assert.deepEqual(socket.commands,['/config','/auth','/config']);
});

test('incomplete replies time out and cannot contribute frames to a later read',async t=>{
 const {transport,socket}=await fixture(t);
 transport.requestTimeout=30;
 const read=transport.readElements(layout);
 await next();
 socket.receive(packet('itemsj',frames.itemsj));
 await assert.rejects(read,/Тайм-аут/);
 assert.equal(transport.closed,true);
 socket.snapshot();
 await assert.rejects(transport.readElements(layout));
 assert.deepEqual(socket.commands,['/config']);
});

function respond(socket,scenarios,config=frames.config){
 socket.receive(packet('itemsj',frames.itemsj));
 socket.receive(packet('widget',frames.widget));
 socket.receive(packet('config',config));
 for(const text of scenarios)socket.receive(packet('scenar',text));
 socket.receive(packet('settin',frames.settin));
}

test('explicit LAN scenario read uses a fresh snapshot, preserves bytes and stays private',async t=>{
 const {transport,socket}=await fixture(t);
 const messages=[];
 transport.subscribe(msg=>messages.push(msg));
 const snapshot=localRows(frames,layout);
 socket.receive(packet('scenar','old'));
 const result=transport.readScenario(layout,snapshot);
 await assert.rejects(transport.readScenario(layout,snapshot));
 await next();
 const original='\uFEFF# 🌡️\r\nif a then b=1\r\n';
 respond(socket,[original]);
 const file=await result;
 assert.deepEqual(new Uint8Array(await file.arrayBuffer()),new TextEncoder().encode(original));
 assert.equal(transport.configRead,null);
 assert.equal(transport.pending,null);
 assert.deepEqual(messages,[]);
 assert.deepEqual(socket.commands,['/config']);
 assert.deepEqual(snapshot,localRows(frames,layout));
});

test('missing, empty, oversized, duplicate, out-of-order or changed scenarios never replace the source',async t=>{
 const {transport,socket}=await fixture(t);
 const snapshot=localRows(frames,layout);
 for(const [texts,error] of [[[],/пуст/],[[''],/пуст/],[['a','b'],/формат/],[['я'.repeat(262145)],/512/]]){
  const result=transport.readScenario(layout,snapshot);
  await next();
  respond(socket,texts);
  await assert.rejects(result,error);
 }
 const early=transport.readScenario(layout,snapshot);
 await next();
 socket.receive(packet('scenar','private'));
 socket.snapshot();
 await assert.rejects(early,/порядок/);
 const changed=transport.readScenario(layout,snapshot);
 await next();
 respond(socket,['private'],frames.config.slice(1));
 await assert.rejects(changed,/изменились/);
 const wrong=transport.readScenario(layout,{...snapshot,root:'/home/other'});
 await next();
 respond(socket,['private']);
 await assert.rejects(wrong,/изменились/);
 assert.ok(socket.commands.every(cmd=>cmd==='/config'));
});

test('scenario requires final settings on the same socket and cannot survive an auth challenge',async t=>{
 for(const action of ['auth','close','timeout']){
  const {transport,socket}=await fixture(t);
  if(action==='timeout')transport.requestTimeout=30;
  const result=transport.readScenario(layout,localRows(frames,layout));
  await next();
  for(const name of ['itemsj','widget','config'])socket.receive(packet(name,frames[name]));
  socket.receive(packet('scenar','private'));
  assert.ok(transport.pending);
  if(action==='auth')socket.receive('/authreq|');
  if(action==='close')socket.close();
  await assert.rejects(result,action==='auth'?/вход/:/полный ответ/);
  socket.receive(packet('settin',frames.settin));
  assert.equal(transport.configRead,null);
  assert.equal(transport.pending,null);
  assert.deepEqual(socket.commands,['/config']);
 }
});

async function previewSource(t,{auth=true,cap=true}={}){
 const {transport,socket}=await fixture(t);
 if(auth){
  transport.authRequired=true;
  const login=transport.login('local','fixture');
  await next();
  socket.receive('/authok|');
  await login;
 }
 const read=transport.readScenario(layout,localRows(frames,layout));
 await next();
 if(cap)socket.receive('/scncap|1');
 const original='\uFEFF# test\r\nif a then b=1';
 respond(socket,[original]);
 const file=await read;
 return {transport,socket,original,check:transport.previewSources.get(file)};
}

test('preview is absent on older or open controllers and generic sends stay denied',async t=>{
 for(const options of [{auth:false},{cap:false}]){
  const {check,transport,socket}=await previewSource(t,options);
  assert.equal(check,undefined);
  assert.throws(()=>transport.send('/scncheck','draft'));
  assert.ok(!socket.commands.includes('/scncheck'));
 }
});

test('authenticated preview binds exact original, config and draft and accepts only its own reply',async t=>{
 const {check,transport,socket,original}=await previewSource(t);
 const {createHash}=await import('node:crypto');
 const sha=s=>createHash('sha256').update(s).digest('hex');
 const text='\uFEFF# 🌡|draft\r\nif a b=3';
 let sent;
 const ready=new Promise(resolve=>{socket.send=msg=>{sent=msg;resolve()}});
 const messages=[];
 transport.subscribe(msg=>messages.push(msg));
 const report=check(text,()=>true);
 await ready;
 const [,id]=sent.split('|');
 assert.match(id,/^[0-9a-f]{16}$/);
 assert.equal(sent,['/scncheck',id,sha(JSON.stringify(frames.config)),sha(original),sha(text),text].join('|'));
 await assert.rejects(check(text,()=>true));
 socket.receive('/scncheck|wrong|valid|0');
 socket.receive('/scncheck|'+id+'|unknown|0');
 socket.receive('/scncheck|'+id+'|then|4');
 socket.receive('/scncheck|'+id+'|valid|1');
 assert.ok(transport.pending);
 socket.receive('/scncheck|'+id+'|then|2');
 assert.deepEqual(await report,{ok:false,message:'После условия ожидается then.',line:2});
 assert.deepEqual(messages,[]);
 assert.equal(transport.pending,null);
});

test('oversize, stale draft, disconnect or lost authentication prevent preview',async t=>{
 const {check,transport,socket}=await previewSource(t);
 await assert.rejects(check('я'.repeat(4097),()=>true));
 let current=true;
 const draft=check('if a then b=3',()=>current);
 current=false;
 await assert.rejects(draft);
 socket.receive('/authreq|');
 await assert.rejects(check('if a then b=3',()=>true));
 assert.ok(!socket.commands.includes('/scncheck'));
 transport.close();
 await assert.rejects(check('if a then b=3',()=>true));
});

test('preview timeout never resends the draft',async t=>{
 const {check,transport,socket}=await previewSource(t);
 transport.requestTimeout=20;
 await assert.rejects(check('if a then b=3',()=>true),/Нет ответа/);
 assert.equal(transport.pending,null);
 assert.equal(socket.commands.filter(c=>c==='/scncheck').length,1);
});

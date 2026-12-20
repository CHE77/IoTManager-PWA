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

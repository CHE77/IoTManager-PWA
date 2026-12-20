import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createSettingsSafeReader,createConfigIndexReader} from '../src/lib/mqttSettingsSafe.js';

const session=Object.freeze({root:'/Lab/Board',principal:'reader_1',document:'configIndex'});
const topic='/Lab/Board/rpc/v1/reader_1/configIndex/';
const sample={generation:1,items:35,widgets:36,config:50,layout:191,scenario:23};
function reply(data=sample) {
 const json=Buffer.from(typeof data==='string'?data:JSON.stringify(data));
 const header=Buffer.from([1,0x82,0,0,0,1]);
 const revision=createHash('sha256').update(json).digest();
 return {session,topic:topic+'reply',qos:0,retain:false,dup:false,verified:true,
  bytes:Buffer.concat([header,revision,json])};
}
function ready(){
 const reader=createConfigIndexReader(()=>session);
 const request=reader.begin(1);
 assert.equal(request.topic,topic+'get');
 assert.deepEqual([...request.bytes],[1,2,0,0,0,1]);
 return reader;
}

test('I5 explicit scope, canonical revision, single pending read and monotonic sequence',async()=>{
 const settings=Object.freeze({...session,document:'settingsSafe'});
 assert.equal(createSettingsSafeReader(()=>session),null);
 assert.equal(createConfigIndexReader(()=>settings),null);
 assert.equal(createConfigIndexReader(()=>Object.freeze({...session,document:undefined})),null);
 const reader=ready();
 assert.equal(reader.begin(2),null);
 const frame=reply();
 const result=await reader.accept(frame);
 assert.deepEqual(result,{...sample,length:frame.bytes.length-38,revision:frame.bytes.subarray(6,38).toString('hex')});
 assert.ok(Object.isFrozen(result));
 assert.equal(await reader.accept(frame),null);
 assert.equal(reader.begin(1),null);
 assert.ok(reader.begin(2));
 reader.close();
 assert.equal(reader.begin(3),null);
});

test('I5 exact JSON schema, unsigned size limits, optional empty scenario and aggregate limit',async()=>{
 const max={generation:0xffffffff,items:524288,widgets:524288,config:524288,layout:524288,scenario:0};
 assert.equal((await ready().accept(reply(max))).generation,0xffffffff);
 for(const value of [{...max,scenario:1},{...sample,scenario:524289},{...sample,layout:1},
  {...sample,config:1.5},{...sample,items:-1},{...sample,widgets:'36'},{...sample,scenario:null},
  {...sample,generation:0},{...sample,generation:0x100000000},{...sample,name:'unrelated'},
  {...sample,items:undefined},JSON.stringify(sample)+' ',JSON.stringify(sample).replace('{','{"items":1,'),
  ' '.repeat(129),'null']){
  assert.equal(await ready().accept(reply(value)),null);
 }
});

test('I5 rejects a crossed session, wrong opcode, delivery, revision and mid-read closure',async()=>{
 for(const patch of [{topic:topic+'get'},{topic:topic+'reply/'},{session:{...session}},{retain:true},
   {dup:true},{qos:1},{verified:false}]){
  assert.equal(await ready().accept({...reply(),...patch}),null);
 }
 for(const offset of [0,1,5,6]){
  const frame=reply();
  frame.bytes[offset]^=3;
  assert.equal(await ready().accept(frame),null);
 }
 const reader=ready();
 const pending=reader.accept(reply());
 reader.close();
 assert.equal(await pending,null);
});

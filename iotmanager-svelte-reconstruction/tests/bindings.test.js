import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createBindingsReader,createCatalogReader} from '../src/lib/mqttSettingsSafe.js';
import {readBindings} from '../src/lib/mqttBindings.js';

const session=Object.freeze({root:'/Lab/Board',principal:'reader_1',document:'bindings'});
const topic='/Lab/Board/rpc/v1/reader_1/bindings/';
const item={id:'trend',subtype:'Loging',widget:'chart1'};
const chart={id:'trend',name:'chart1',widget:'chart',tab:'Дом',date:true};
const date={id:'trend-date',name:'inputDate',widget:'input',tab:'Дом',date:false};
const hidden={id:'internal',subtype:'Variable',widget:'nil'};
const plain={id:'lamp',subtype:'VButton',widget:'toggle'};
const toggle={id:'lamp',name:'toggle',widget:'toggle',tab:'',date:false};

function frame(data,sequence){
 const json=Buffer.from(JSON.stringify(data));
 const bytes=Buffer.alloc(38+json.length);
 bytes.set([1,0x84]);
 bytes.writeUInt32BE(sequence,2);
 bytes.set(createHash('sha256').update(json).digest(),6);
 bytes.set(json,38);
 return {session,topic:topic+'reply',qos:0,retain:false,dup:false,verified:true,bytes};
}

function load(items,widgets,modify=()=>{},active=()=>true){
 const reader=createBindingsReader(()=>session);
 const entries=[...items,...widgets];
 let seq=0;
 return readBindings(async(page,generation)=>{
  const request=reader.begin(++seq,page,generation);
  assert.equal(request.topic,topic+'get');
  assert.deepEqual([...request.bytes],[1,4,0,0,0,seq,0,0,0,page?17:0,0,page]);
  const data={generation:17,page,items:items.length,widgets:widgets.length};
  if(page)data.entry=entries[page-1];
  const response=frame(data,seq);
  modify(response,seq,data);
  return reader.accept(response);
 },active);
}

test('I7 binds by exact ID independent of order and keeps hidden rows and chart dates',async()=>{
 const result=await load([item,hidden,plain],[toggle,date,chart]);
 assert.deepEqual(result,{generation:17,widgetCount:3,rows:[
  {id:'trend',subtype:'Loging',view:chart},
  {id:'internal',subtype:'Variable',view:null},
  {id:'lamp',subtype:'VButton',view:toggle}
 ]});
 assert.ok(Object.isFrozen(result.rows)&&Object.isFrozen(result.rows[0].view));
 assert.deepEqual(await load([],[]),{generation:17,widgetCount:0,rows:[]});
 assert.ok(await load([item],[{...chart,date:false}]));
});

test('I7 rejects missing, orphan, duplicate and conflicting bindings',async()=>{
 for(const [items,widgets] of [
  [[plain],[]],[[],[toggle]],[[hidden],[{...toggle,id:hidden.id}]],
  [[plain,plain],[toggle]],[[plain],[toggle,toggle]],
  [[plain],[{...toggle,name:'other'}]],[[plain],[{...toggle,id:'other'}]],
  [[item],[chart]],[[item],[chart,{...date,tab:'Elsewhere'}]],
  [[item],[chart,{...date,name:'wrong'}]],[[item],[chart,{...date,widget:'toggle'}]],
  [[item,{...hidden,id:'trend-date'}],[chart,date]],[[item],[{...chart,date:false},date]]
 ])assert.equal(await load(items,widgets),null);
});

test('I7 exact schema rejects private fields, oversized tab names and invalid IDs',async()=>{
 for(const row of [{...plain,val:23},{...plain,logid:'other'},{...plain,id:'a/b'},{...plain,subtype:''}])
  assert.equal(await load([row],[toggle]),null);
 for(const view of [{...toggle,topic:'/Lab/Board/lamp'},{...toggle,status:1},{...toggle,tab:'я'.repeat(25)},
  {...toggle,tab:' bad'},{...toggle,tab:'a\u202eb'},{...toggle,date:true},{...toggle,date:0},
  {...toggle,widget:'nil'},{...toggle,tab:null}])
  assert.equal(await load([plain],[view]),null);
 assert.ok(await load([plain],[{...toggle,tab:'я'.repeat(24)}]));
});

test('I7 isolates catalog scope and rejects wrong routing, integrity and generation changes',async()=>{
 assert.equal(createCatalogReader(()=>session),null);
 assert.equal(createBindingsReader(()=>Object.freeze({...session,document:'catalog'})),null);
 for(const change of [
  r=>r.topic=topic.replace('bindings','catalog')+'reply',r=>r.retain=true,
  r=>r.bytes[1]=0x83,r=>r.bytes[6]^=1,
  (r,n,d)=>Object.assign(r,frame({...d,generation:18},n)),
  (r,n,d)=>Object.assign(r,frame({...d,widgets:3},n))
 ])assert.equal(await load([plain],[toggle],(r,n,d)=>{if(n===3)change(r,n,d)}),null);
 assert.equal(await load([plain],[toggle],(r,n,d)=>{
  if(n===4)Object.assign(r,frame({...d,generation:18},n));
 }),null);
 let live=true;
 assert.equal(await load([plain],[toggle],(_,n)=>{if(n===2)live=false},()=>live),null);
});

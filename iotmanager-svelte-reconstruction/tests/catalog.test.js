import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCatalogReader,createConfigIndexReader} from '../src/lib/mqttSettingsSafe.js';
import {readCatalog} from '../src/lib/mqttCatalog.js';

const session=Object.freeze({root:'/Lab/Board',principal:'reader_1',document:'catalog'});
const topic='/Lab/Board/rpc/v1/reader_1/catalog/';
const header={generation:9,page:0,items:1,widgets:1};
const item={...header,page:1,entry:{id:'var',subtype:'Variable',type:'Reading'}};
const view={...header,page:2,entry:{name:'text',widget:'anydata'}};
function frame(data,sequence=1){
 const json=Buffer.from(typeof data==='string'?data:JSON.stringify(data));
 const bytes=Buffer.alloc(38+json.length);
 bytes.set([1,0x83]);
 bytes.writeUInt32BE(sequence,2);
 bytes.set(createHash('sha256').update(json).digest(),6);
 bytes.set(json,38);
 return {session,topic:topic+'reply',qos:0,retain:false,dup:false,verified:true,bytes};
}
function reader(){return createCatalogReader(()=>session)}

test('I6 exact scope, big-endian generation and page, no unbound requests',()=>{
 assert.equal(createConfigIndexReader(()=>session),null);
 assert.equal(createCatalogReader(()=>Object.freeze({...session,document:'settingsSafe'})),null);
 const r=reader();
 for(const params of [[],[0,9],[1,0],[257,1],[-1,1],[2,0x100000000],[1.5,1]])
  assert.equal(r.begin(1,...params),null);
 const request=r.begin(0x01020304,256,0x10203040);
 assert.equal(request.topic,topic+'get');
 assert.deepEqual([...request.bytes],[1,3,1,2,3,4,16,32,48,64,1,0]);
 assert.equal(r.begin(0x01020305,0,0),null);
});

test('I6 schema rejects extra fields, bad labels, counters and crossed or altered replies',async()=>{
 for(const data of [view,{...item,generation:10},{...item,items:129},{...item,widgets:-1},
  {...item,entry:{...item.entry,value:0}},{...item,entry:{...item.entry,id:'x/y'}},
  {...item,entry:{...item.entry,type:'v'.repeat(17)}},{...item,entry:view.entry},
  {...item,extra:0},JSON.stringify(item)+' ',JSON.stringify(item).replace('{','{"page":1,'),' '.repeat(224)]){
  const r=reader();r.begin(1,1,9);
  assert.equal(await r.accept(frame(data)),null);
 }
 for(const patch of [{topic:topic+'get'},{session:{...session}},{retain:true},{dup:true},{verified:false},{qos:1}]){
  const r=reader();r.begin(1,1,9);
  assert.equal(await r.accept({...frame(item),...patch}),null);
 }
 for(const offset of [1,5,6]){
  const r=reader();r.begin(1,1,9);
  const f=frame(item);f.bytes[offset]^=1;
  assert.equal(await r.accept(f),null);
 }
});

function load(pages,active=()=>true){
 const r=reader();
 let seq=0;
 return readCatalog(async(page,generation)=>{
  const data=pages[seq];
  assert.ok(r.begin(++seq,page,generation));
  return data ? r.accept(frame(data,seq)) : null;
 },active);
}

test('I6 publishes both catalogs only after verifying the final header',async()=>{
 const result=await load([header,item,view,header]);
 assert.deepEqual(result,{generation:9,items:[item.entry],widgets:[view.entry]});
 assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.items)&&Object.isFrozen(result.widgets[0]));
 const empty={...header,items:0,widgets:0};
 assert.deepEqual(await load([empty,empty]),{generation:9,items:[],widgets:[]});
});

test('I6 discards partial, reordered, duplicate and mixed-generation results and mid-read revocation',async()=>{
 for(const pages of [[header],[header,view,item,header],[header,item,item,header],[header,item,view],
  [header,{...item,widgets:2},view,header],[header,item,{...view,generation:10},header],
  [header,item,view,{...header,generation:10}],[header,item,view,{...header,items:0}]]){
  assert.equal(await load(pages),null);
 }
 const two={...header,items:0,widgets:2};
 assert.equal(await load([two,{...two,page:1,entry:view.entry},{...two,page:2,entry:view.entry},two]),null);
 let calls=0;
 assert.equal(await load([header,item,view,header],()=>++calls<4),null);
});

test('I6 maximum catalog size is bounded and final page 256 is addressable',async()=>{
 const max={...header,items:128,widgets:128,generation:0xffffffff};
 const pages=[max];
 for(let page=1;page<=256;page++){
  const entry=page<=128?{...item.entry,id:'var'+page}:{...view.entry,name:'text'+page};
  pages.push({...max,page,entry});
 }
 pages.push(max);
 const result=await load(pages);
 assert.equal(result.items.length,128);
 assert.equal(result.widgets.at(-1).name,'text256');
});

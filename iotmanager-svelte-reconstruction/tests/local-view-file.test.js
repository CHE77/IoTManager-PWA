import test from 'node:test';
import assert from 'node:assert/strict';
import {compareViews,exportView,importView,maxViewBytes} from '../src/lib/localViewFile.js';

const snapshot={id:'esp01',root:'/private/esp01',rows:[
 {id:'a',widget:'text',descr:'Свет',page:'Дом',status:'omit-me'},
 {id:'b',widget:'relay',descr:'Реле',page:'Сад',send:'omit-me'},
 {id:'hidden',widget:'',descr:'Служебный',page:'Дом'}
]};
const empty={ids:[],fields:new Map(),pages:[]};
const local={ids:['b','hidden','a'],pages:['Зал','Сад'],fields:new Map([
 ['a',{widget:'text',descr:'Ночник',page:'Зал'}],['hidden',{widget:'',page:'Зал'}]
])};
const blob=data=>new Blob([JSON.stringify(data)]);

test('LAN view file round trip only includes current typed overrides and order',async()=>{
 const text=exportView(snapshot,{
  ids:['old',...local.ids],pages:['Прежняя',...local.pages],
  fields:new Map([...local.fields,['old',{widget:'text',descr:'omit-me'}],
   ['b',{widget:'stale',descr:'omit-me'}],['a',{...local.fields.get('a'),options:['omit-me']}]])
 });
 assert.doesNotMatch(text,/private|omit-me|send|status|old|Прежняя|Служебный|Свет|Реле/);
 const next=await importView(snapshot,new Blob([text]));
 assert.deepEqual(next,local);
 assert.equal(compareViews(snapshot,local,next).same,true);
 const diff=compareViews(snapshot,empty,next);
 assert.deepEqual(diff.tabs,['Зал','Сад']);
 assert.deepEqual(diff.changes.map(change=>change.after.id),['b','hidden','a']);
 assert.equal(diff.changes[1].after.page,'Зал');
 assert.equal(snapshot.rows[0].descr,'Свет');
});

test('file checks controller, membership, allowed properties, captions and both orders',async()=>{
 for(const edit of [
  d=>d.version++,d=>d.format='other',d=>d.controller='esp02',d=>d.settings={},
  d=>d.items.pop(),d=>d.items[0].widget='relay',d=>d.items[1].id='a',d=>d.items[1].id='other',
  d=>d.items[0].topic='other',d=>d.items[1].descr=null,d=>d.items[1].page=' я',
  d=>d.items[1].descr='я'.repeat(49),d=>d.items[1].page='a\nb',
  d=>d.order=['unknown'],d=>d.order=['a','a'],d=>d.order=null,d=>d.tabs=['Дом'],d=>d.tabs=['Зал','Зал']
 ]){
  const data=JSON.parse(exportView(snapshot,local));
  edit(data);
  await assert.rejects(importView(snapshot,blob(data)));
 }
});

test('invalid JSON, invalid UTF-8 and oversize files are rejected without echoing content',async()=>{
 await assert.rejects(importView(snapshot,new Blob(['omit-me'])),/Нужен JSON/);
 const text=exportView(snapshot,local).split('Ночник');
 await assert.rejects(importView(snapshot,new Blob([text[0],new Uint8Array([255]),text[1]])),/Нужен JSON/);
 let read=false;
 await assert.rejects(importView(snapshot,{size:maxViewBytes+1,arrayBuffer(){read=true}}),/2 МБ/);
 assert.equal(read,false);
});

test('defaults and explicit blank captions remain distinct from a manual sort',async()=>{
 const current={...empty,fields:new Map([['a',{widget:'text',descr:'',page:''}]])};
 assert.deepEqual(await importView(snapshot,new Blob([exportView(snapshot,current)])),current);
 const tabs=compareViews(snapshot,empty,{...empty,pages:['Сад','Дом']});
 assert.equal(tabs.same,false);
 assert.equal(tabs.changes.length,0);
 assert.deepEqual(tabs.previousTabs,['Дом','Сад']);
 assert.deepEqual(tabs.tabs,['Сад','Дом']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readPanelFile,reviewCopy} from '../src/lib/panelConfigCopy.js';
import {compareItems} from '../src/lib/config.js';

const raw=[
 {id:'b',widget:'text',subtype:'Variable',order:1,descr:'Свет',page:'Дом'},
 {id:'hidden',widget:'nil',subtype:'Logic',order:2,descr:'Реле',page:'Дом'},
 {id:'a',widget:'text',subtype:'Variable',order:3,descr:'Ночь',page:'Дом'}
];
const snapshot={rows:raw.map(r=>({...r,widget:r.widget==='nil'?'':r.widget}))};
const fields=new Map([['a',{widget:'text',descr:'Датчик "A"',page:'Двор'}],['hidden',{widget:'',page:'Двор'}]]);
const load=(text,patches=fields,ids=['a','b'])=>readPanelFile(new Blob([text]),snapshot,patches,ids);

test('config copy keeps source array order, hidden slots, literal numbers, nested values and formatting',async()=>{
 const extra=String.raw`,"meta":{"a":[1,{"descr":"a\"},:[]","order":-7}],"large":123456789012345678901,"float":3.14000}`;
 const text='\uFEFF'+JSON.stringify(raw,null,2).replace('  }',extra+'\n  }').replaceAll('\n','\r\n');
 const file=await load(text);
 assert.equal(file.renumber,true);
 assert.equal(file.render([]),text);
 const changes=reviewCopy(file,new Map());
 const result=file.render(changes);
 assert.equal(result,text.replace('"order": 1','"order": 7').replace('"order": 3','"order": 1')
  .replace('"order": 7','"order": 3').replace('"Ночь"','"Датчик \\"A\\""')
  .replace(/"Дом"/g,(s,i)=>i>text.indexOf('"hidden"')?'"Двор"':s));
 const rows=JSON.parse(result.slice(1));
 assert.deepEqual(rows.map(x=>x.id),['b','hidden','a']);
 assert.deepEqual(rows.sort(compareItems).map(x=>x.id),['a','hidden','b']);
 assert.ok(result.includes(extra));
 assert.equal(reviewCopy(file,new Map(),false).some(c=>c.field==='order'),false);
});

test('missing fields are appended only when edited, preserving older implicit weights',async()=>{
 const data=raw.map(({order,...row})=>row);
 const copy=await load(JSON.stringify(data),new Map(),[]);
 assert.deepEqual(reviewCopy(copy,new Map()),[]);
 const rows=JSON.parse(copy.render(reviewCopy(copy,new Map(),true)));
 assert.deepEqual(rows,raw);
 const tied=raw.map(r=>({...r,order:1}));
 const source={rows:tied.map(row=>({...row,widget:row.widget==='nil'?'':row.widget})).sort(compareItems)};
 const file=await readPanelFile(new Blob([JSON.stringify(tied)]),source,new Map([['a',{widget:'text',descr:'Я'}]]),[]);
 assert.equal(file.renumber,true);
});

test('catalog with repeated IDs changes only explicitly selected templates',async()=>{
 const template={...raw[0],num:1,name:'Первый'};
 const data=[{num:0,name:'Выберите'},{header:'Тест'},template,{...template,num:2,name:'Второй'}];
 delete data[3].order;
 const file=await load(JSON.stringify(data));
 assert.equal(file.catalog,true);
 assert.deepEqual(reviewCopy(file,new Map()),[]);
 const edits=new Map([[3,{...file.targets.get('a'),order:'-1,25'}]]);
 const changes=reviewCopy(file,edits);
 assert.deepEqual(changes.map(c=>c.index),[3,3,3]);
 assert.deepEqual(JSON.parse(file.render(changes)),[...data.slice(0,3),{...data[3],page:'Двор',descr:'Датчик "A"',order:-1.25}]);
 for(const bad of [{order:'NaN'},{order:'1e-900'},{page:' x'},{descr:'я'.repeat(49)}])
  assert.throws(()=>reviewCopy(file,new Map([[3,bad]])));
});

test('mismatches and ambiguous JSON fail before producing a download',async()=>{
 const text=JSON.stringify(raw);
 for(const bad of ['{}','[null]','[','[]',text.replace('"b"','"a"'),text.replace('"b"','"unknown"'),
  text.replace('Свет','Иное'),text.replace('Variable','Other'),text.replace('text','toggle'),text.replace('"order":1','"order":99'),
  text.replace('"order":1','"ord\\u0065r":1,"order":1'),JSON.stringify([{...raw[0],num:1,name:'a'},{...raw[1],num:1,name:'b'}])])
  await assert.rejects(load(bad));
 await assert.rejects(readPanelFile({size:2097153},snapshot,new Map(),[]),/2 МБ/);
 await assert.rejects(load(new Uint8Array([255])),/UTF-8/);
});

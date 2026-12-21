import test from 'node:test';
import assert from 'node:assert/strict';
import {makeLayout} from '../src/lib/config.js';
import {localRows} from '../src/lib/localConfig.js';
import {readPanelFile,reviewCopy} from '../src/lib/panelConfigCopy.js';
import {readLayoutFile,planLayoutCopy} from '../src/lib/panelLayoutCopy.js';

const settings={id:'esp',mqttPrefix:'/room'};
const widgets=[
 {name:'text',widget:'anydata'},
 {name:'trend',widget:'chart',type:'line'},
 {name:'bar',widget:'chart',type:'bar'}
];
const config=[
 {id:'a',subtype:'Variable',widget:'text',descr:'A',page:'Дом',order:1},
 {id:'hidden',subtype:'Logic',widget:'nil',descr:'B',page:'Дом',order:2},
 {id:'chart',subtype:'History',widget:'trend',descr:'График',page:'Дом',order:7},
 {id:'bars',subtype:'History',widget:'bar',descr:'Столбцы',page:'Дом',order:4}
];
const file=data=>new Blob([JSON.stringify(data)]);
const live=makeLayout(config,widgets,settings);
const local=(items=config,layout=live)=>localRows({config:items,settin:settings,widget:widgets,itemsj:[]},layout);
const snapshot=local();
const decode=text=>JSON.parse(text.replace(/^\uFEFF/,''));

test('layout and config stay paired, preserving chart dates, hidden ranks and object literals',async()=>{
 const fields=new Map([['chart',{widget:'trend',descr:'Зал "1"',page:'Этаж'}]]);
 const source=await readPanelFile(file(config),snapshot,fields,['chart','hidden','bars','a']);
 const changes=reviewCopy(source,new Map());
 const extra=String.raw`,"extra":{"value":123456789012345678901,"nested":[{"order":90,"w":3.14000}],"text":"a\"},:"}`;
 const text='\uFEFF'+JSON.stringify(live,null,2).replace('"order": 2','"order": 2'+extra).replaceAll('\n','\r\n');
 const input=await readLayoutFile(new Blob([text]),snapshot,live);
 const plan=planLayoutCopy(input,source,changes,snapshot);
 const rendered=plan.render(),result=decode(rendered);
 assert.ok(rendered.startsWith('\uFEFF[\r\n'));
 assert.ok(rendered.includes(extra));
 assert.equal(result[0].extra.nested[0].order,90);
 delete result[0].extra;
 assert.deepEqual(result,makeLayout(decode(source.render(changes)),widgets,settings,live));
 assert.deepEqual(result.map(row=>row.w),[1,1,3,4]);
 assert.deepEqual(result.map(row=>row.order),[0,1,2,3]);
 assert.deepEqual(result.map(row=>row.topic.split('/').pop()),['chart','chart-date','bars','a']);
 assert.equal(plan.preview.draft.hidden[0],'hidden');
 assert.deepEqual(plan.preview.draft.pages.find(page=>page.name==='Этаж').rows.map(r=>r.date),[false,true]);
 assert.doesNotMatch(JSON.stringify(plan.preview),/extra|\/room/);
 const keep=planLayoutCopy(input,source,reviewCopy(source,new Map(),false),snapshot);
 assert.deepEqual(decode(keep.render()).map(r=>r.w),[1,4,7,7]);
 assert.equal(live[2].page,'Дом');
});

test('unweighted configs keep legacy w, with no changes to already correct files',async()=>{
 const old=config.map(({order,...row})=>row);
 const source=await readPanelFile(file(old),snapshot,new Map(),[]);
 const input=await readLayoutFile(file(live),snapshot,live);
 const plan=planLayoutCopy(input,source,[],snapshot);
 assert.deepEqual(plan.summary,[]);
 assert.equal(plan.render(),JSON.stringify(live));
});

test('zero weight drops w even at object boundaries and repairs stale positional indices',async()=>{
 const items=config.map(row=>({...row,order:0}));
 const layout=makeLayout(items,widgets,settings);
 const rows=layout.map((row,i)=>i===0?{w:0,...row}:i===1?{...row,w:0}:{...row,w:0,order:55});
 const current=local(items,layout);
 const input=await readLayoutFile(file(rows.reverse()),current,layout);
 const source=await readPanelFile(file(items),current,new Map(),[]);
 assert.deepEqual(decode(planLayoutCopy(input,source,[],current).render()),layout);
});

test('foreign, duplicate, stale and split bindings cannot generate a layout',async()=>{
 for(const rows of [
  live.slice(1),[live[0],...live.slice(0,3)],
  ...[{topic:'/other/esp/a'},{name:'stale'},{widget:'toggle'},{descr:'old'},{page:'other'},{w:9}]
   .map(patch=>[{...live[0],...patch},...live.slice(1)]),
  [...live.slice(0,3),{...live[3],type:'time'}]
 ])await assert.rejects(readLayoutFile(file(rows),snapshot,live));
 await assert.rejects(readLayoutFile(new Blob([JSON.stringify(live).replace('"order":0','"order":0,"order":1')]),snapshot,live),/повторяется/);
 await assert.rejects(readLayoutFile(file(live.slice(0,3)),snapshot,live.slice(0,3)));
 await assert.rejects(readLayoutFile({size:2097153},snapshot,live),/2 МБ/);
});

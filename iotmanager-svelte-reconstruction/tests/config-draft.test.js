import test from 'node:test';
import assert from 'node:assert/strict';
import {makeLayout} from '../src/lib/config.js';
import {baseline,makeBackup} from '../src/lib/diagnostics.js';
import {newDraft,previewDraft,reviewDraft,readLabSnapshot,modifierValue,labFrameLimit,preparePayload} from '../src/lib/configDraft.js';
import {LabTransport} from '../src/lib/transport.js';
import {message} from '../src/lib/protocol.js';

function fixture(){
 const items=[{header:'Virtual'},{num:1,id:'var',subtype:'Variable',type:'Reading',global:0},
  {num:2,id:'log',subtype:'Loging',type:'Reading',logid:''}];
 const widgets=[{name:'text',widget:'anydata',extra:{format:1}},{name:'trend',widget:'chart'}];
 const settings={id:'LAB',mqttPrefix:'/Test'};
 const config=[
  {id:'a',type:'Reading',subtype:'Variable',page:'Дом',descr:'A',widget:'text',global:0,extension:{nested:[1,2]}},
  {id:'b',type:'Reading',subtype:'Loging',page:'Дом',descr:'B',widget:'trend',logid:'a'}];
 const layout=makeLayout(config,widgets,settings);
 layout[0].vendor={key:'keep'};
 return {items,widgets,settings,config,layout,revision:7,scenario:'// sample\r\n'};
}

test('review and backup keep the source isolated, including extensions and the original scenario',()=>{
 const source=fixture(),original=structuredClone(source);
 const draft=newDraft(source);
 draft.config[0].descr='Я';
 draft.config[0].extension.nested.push(3);
 draft.config[0].custom='private-value';
 draft.scenario='// другой текст\n';
 const review=reviewDraft(source,draft);
 assert.deepEqual(source,original);
 assert.equal(review.layout.find(w=>w.topic.endsWith('/a')).vendor.key,'keep');
 assert.equal(review.changes[0].modifiers,2);
 assert.equal(review.changes[0].fields[0].before,'A');
 assert.equal(review.changes[0].fields[0].after,'Я');
 assert.doesNotMatch(JSON.stringify(review.changes),/private-value|extension/);
 assert.equal(review.scenarioChanged,true);
 assert.equal(review.newSize,Buffer.byteLength(draft.scenario));
 const backup=makeBackup(source,source.layout);
 assert.deepEqual(backup.files['config.json'],original.config);
 assert.equal(backup.files['scenario.txt'],original.scenario);
 draft.config[0].extension.nested.push(4);
 assert.deepEqual(review.config[0].extension.nested,[1,2,3]);
 const payload=preparePayload(source,review,'1'.repeat(36));
 assert.equal(review.length,Buffer.byteLength(message('/txprepare',payload)));
 assert.equal(payload.expectedRevision,7);
});

test('diff distinguishes reordering, removal and addition, including derived chart dates',()=>{
 const source=fixture(),draft=newDraft(source);
 draft.config.reverse();
 assert.equal(reviewDraft(source,draft).reordered,true);
 draft.config.shift();
 draft.config.push({...draft.config[0],id:'z',widget:'nil'});
 const review=reviewDraft(source,draft);
 assert.deepEqual(review.changes.map(row=>row.action),['Добавлен','Удалён']);
 assert.equal(review.widgets.extra,2);
 assert.equal(review.layout.length,1);
});

test('invalid or lossy configurations never reach review',()=>{
 const source=fixture();
 for(const [patch,reason] of [
  [{id:'b'},/Повторяющийся/],[{id:'invalid/ID'},/ID/],
  [{subtype:'Unknown'},/Модуль/],[{type:'Writing'},/Модуль/],
  [{moduleName:'Wrong'},/Модуль/],[{widget:'missing'},/Виджет/],
  [{global:'1'},/Тип параметра/],[{descr:23},/текстовое поле/],
  [{id:'renamed'},/logid/]
 ]){
  const draft=newDraft(source);
  Object.assign(draft.config[0],patch);
  assert.throws(()=>reviewDraft(source,draft),reason);
 }
 const draft=newDraft(source);
 assert.throws(()=>reviewDraft(source,draft),/Изменений нет/);
 draft.config.push({...draft.config[0],id:'b-date'});
 assert.throws(()=>reviewDraft(source,draft),/адреса/);
 draft.config.pop();
 draft.config[0].page='Дача';
 source.layout[0].descr='Changed separately';
 assert.throws(()=>reviewDraft(source,draft),/раскладка/);
});

test('preview is disconnected, omits private fields and permits an unchanged layout',()=>{
 const source=fixture();
 Object.assign(source.layout[0],{status:'private',send:'private',options:['private']});
 const draft=newDraft(source);
 draft.scenario='private';
 const snapshot=structuredClone({source,draft});
 const result=previewDraft(source,draft);
 assert.equal(result.original,null);
 assert.equal(result.draft.count,3);
 const rows=result.draft.pages[0].rows;
 assert.deepEqual(rows.map(r=>[r.id,r.date,r.widget.topic]),[['a',false,'a'],['b',false,'b'],['b',true,'b-date']]);
 assert.doesNotMatch(JSON.stringify(result),/private|vendor|extra|extension|Test|LAB/);
 rows[0].widget.descr='Changed';
 assert.deepEqual({source,draft},snapshot);
 assert.throws(()=>reviewDraft(source,newDraft(source)),/Изменений нет/);
});

test('preview follows review order, preserves metadata and groups moved widgets by page',()=>{
 const source=fixture(),draft=newDraft(source);
 draft.config[0].page='';
 draft.config[1].page='Дача';
 draft.config[1].descr='History';
 const {draft:panel,original}=previewDraft(source,draft);
 const review=reviewDraft(source,draft);
 assert.deepEqual(original.pages.map(p=>p.name),['Дом']);
 assert.deepEqual(panel.pages.map(p=>p.name),['Без вкладки','Дача']);
 assert.deepEqual(panel.pages[1].rows.map(r=>r.widget.descr),['History','History']);
 assert.deepEqual(panel.pages.flatMap(p=>p.rows.map(r=>r.widget.topic)),review.layout.map(w=>w.topic.split('/').pop()));
 assert.equal(review.layout[0].vendor.key,'keep');
});

test('empty and hidden items are distinct and a normal ID ending in -date is not a chart date',()=>{
 const source=fixture(),draft=newDraft(source);
 draft.config=[];
 assert.deepEqual(previewDraft(source,draft).draft,{pages:[],count:0,hidden:[]});
 draft.config=[{...source.config[0],widget:'nil'},{...source.config[0],id:'new-date'}];
 const panel=previewDraft(source,draft).draft;
 assert.deepEqual(panel.hidden,['a']);
 assert.equal(panel.pages[0].rows[0].date,false);
 assert.equal(panel.pages[0].rows[0].id,'new-date');
 draft.config[1].widget='';
 assert.equal(previewDraft(source,draft).draft.count,0);
});

test('preview and review reject broken references and reserved date IDs even on hidden rows',()=>{
 const source=fixture(),draft=newDraft(source);
 for(const build of [previewDraft,reviewDraft]){
  draft.config=[...source.config,{...source.config[0],id:'b-date',widget:'nil'}];
  assert.throws(()=>build(source,draft),/адреса/);
  draft.config=[source.config[1]];
  assert.throws(()=>build(source,draft),/logid/);
  draft.config=[{...source.config[0],widget:'missing'}];
  assert.throws(()=>build(source,draft),/Виджет/);
 }
 draft.config=[...source.config,{...source.config[0],id:'b-date',widget:'nil'}];
 source.widgets[1].type='bar';
 source.layout=makeLayout(source.config,source.widgets,source.settings);
 assert.equal(previewDraft(source,draft).draft.count,2);
 assert.equal(reviewDraft(source,draft).layout.length,2);
});

test('modifier parsing preserves primitive types and nested JSON',()=>{
 assert.equal(modifierValue(1,'2.5'),2.5);
 assert.equal(modifierValue(false,'true'),true);
 assert.equal(modifierValue('01','02'),'02');
 assert.deepEqual(modifierValue({a:1},'{"a":2}'),{a:2});
 for(const [old,text] of [[0,'1e999'],[false,'0'],[{},'[]'],[[],'oops'],[0,'"1"']])
  assert.throws(()=>modifierValue(old,text));
});

test('encoded transaction limit includes the original snapshot and multibyte text',()=>{
 const source=fixture(),draft=newDraft(source);
 draft.scenario='Я'.repeat(labFrameLimit/2);
 assert.throws(()=>reviewDraft(source,draft),/2 МиБ/);
});

test('snapshot uses one stable revision and stores only the controller identity from settings',async()=>{
 const model=fixture();
 let rev=7;
 const t={txInfo:async()=>({revision:rev}),loadConfig:async()=>({...model,settings:{...model.settings,webpass:'omit'}}),
  request:async()=>({layout:model.layout})};
 assert.deepEqual(await readLabSnapshot(t),model);
 t.request=async()=>{rev++;return {layout:model.layout}};
 await assert.rejects(readLabSnapshot(t),/Ревизия/);
});

function mock(){
 const source=fixture(),draft=newDraft(source);
 draft.config[0].descr='New';
 const t=new LabTransport('unused',null);
 const current=structuredClone(source),sent=[];
 t.connect=async()=>{};
 t.txInfo=async()=>({revision:current.revision});
 t.loadConfig=async()=>structuredClone(current);
 t.request=async()=>({layout:structuredClone(current.layout)});
 let plan;
 t.tx=async(cmd,p)=>{
  sent.push(cmd);
  if(cmd==='/txprepare'){
   plan=p;
   assert.equal(plan.expectedRevision,source.revision);
   return {state:'prepared',revision:current.revision,id:p.id};
  }
  assert.equal(cmd,'/txcommit');
  current.revision++;
  for(const k of ['config','layout','scenario'])current[k]=plan[k];
  return {state:'committed',revision:current.revision,id:p.id};
 };
 const save=()=>t.saveConfig(draft.config,draft.scenario,source.widgets,source.settings,baseline(source),source);
 return {t,save,current,sent};
}

test('unchanged contents after an intervening commit and independent layout changes block prepare',async()=>{
 for(const change of [c=>c.revision+=2,c=>c.layout[0].w=3,c=>c.widgets.pop()]){
  const {save,current,sent}=mock();
  change(current);
  await assert.rejects(save(),/ревизия|Запись отменена/);
  assert.deepEqual(sent,[]);
 }
});

test('a legacy server returning a different prepared revision is aborted before commit',async()=>{
 const {save,t}=mock(),commands=[];
 t.tx=async(cmd,p)=>{commands.push(cmd);return {state:'prepared',revision:9,id:p.id}};
 await assert.rejects(save(),/при подготовке/);
 assert.deepEqual(commands,['/txprepare','/txabort']);
 assert.equal(t.busy,false);
});

test('successful reviewed commit checks all documents and returns the new snapshot',async()=>{
 const {save,sent,current}=mock();
 const result=await save();
 assert.deepEqual(sent,['/txprepare','/txcommit']);
 assert.equal(result.revision,8);
 assert.deepEqual(result,current);
 assert.equal(result.config[0].descr,'New');
});

test('a confirmed write followed by a failed read is never reported as an uncommitted draft',async()=>{
 const {t,save,sent,current}=mock();
 t.loadConfig=async()=>{
  if(current.revision>7)throw Error('Disconnected');
  return structuredClone(current);
 };
 await assert.rejects(save(),/подтверждена.+Контрольное чтение не удалось/);
 assert.equal(t.lastTransaction.revision,8);
 assert.deepEqual(sent,['/txprepare','/txcommit']);
 assert.equal(t.busy,false);
});

test('physical read-only transports never start the Web Lab transaction workflow',async()=>{
 const {t,save,sent}=mock();
 t.readOnly=true;
 t.connect=()=>assert.fail('Unexpected connection');
 await assert.rejects(save(),/отключена/);
 assert.deepEqual(sent,[]);
});

test('explicit order overrides saved weight including zero in reviewed draft and chart preview',()=>{
 const source=fixture();
 source.config[0].order=1;
 source.config[1].order=5;
 source.layout=makeLayout(source.config,source.widgets,source.settings);
 const draft=newDraft(source);
 draft.config[1].order=0;
 const review=reviewDraft(source,draft);
 assert.equal(review.reordered,false);
 assert.deepEqual(review.layout.map(w=>[w.topic.split('/').pop(),w.w,w.order]),[['b',undefined,0],['b-date',undefined,1],['a',1,2]]);
 assert.deepEqual(review.changes[0].fields,[{label:'Порядок',before:5,after:0}]);
 assert.deepEqual(previewDraft(source,draft).draft.pages[0].rows.map(r=>r.id),['b','b','a']);
 assert.deepEqual(source.layout.map(w=>w.w),[1,5,5]);
});

test('old unweighted Web Lab layouts require exact legacy match before upgrade',()=>{
 const source=fixture();
 source.config[0].order=4;
 source.config[1].order=1;
 const draft=newDraft(source);
 draft.config[0].descr='Updated';
 assert.deepEqual(reviewDraft(source,draft).layout.map(row=>row.w),[1,1,4]);
 source.layout[0].descr='unrelated change';
 assert.throws(()=>reviewDraft(source,draft),/Исходная раскладка/);
});

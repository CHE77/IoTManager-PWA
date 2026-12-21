import test from 'node:test';
import assert from 'node:assert/strict';
import {displayLayout,displayRow,readPageOrder,readPresentation,saveDisplayOrder,savePageOrder} from '../src/lib/displayOrder.js';
import {localRows} from '../src/lib/localConfig.js';
import {orderSource,orderPreview,planTabMove,planTabRename,reviewOrder} from '../src/lib/localOrderDraft.js';

function fixture(){
 const root='/local/test';
 const config=[
  {id:'graph',descr:'График',widget:'trend',order:5,page:'Дом'},
  {id:'value',descr:'Значение',widget:'text',order:1,page:'Дом'},
  {id:'aux',descr:'Датчик',widget:'nil',order:0},
  {id:'switch',descr:'Свет',widget:'relay',order:3,page:'Сад'}
 ];
 const widget=[{name:'text',widget:'anydata'},{name:'trend',widget:'chart'},{name:'relay',widget:'toggle'}];
 const layout=config.filter(c=>c.widget!=='nil').map(c=>({
  ...widget.find(w=>w.name===c.widget),topic:root+'/'+c.id,page:c.page,descr:c.descr,w:c.order,
  status:'omit-me',options:['omit-me'],send:'omit-me'
 }));
 layout.push({topic:root+'/graph-date',name:'inputDate',type:'date',widget:'input',page:'Дом',w:5});
 const snapshot=localRows({itemsj:[],widget,config,settin:{mqttPrefix:'/local',id:'test'}},layout);
 return {layout,snapshot};
}

test('weights move the chart with its date and leave the ESP projection intact',()=>{
 const {snapshot,layout}=fixture();
 const before=structuredClone({snapshot,layout});
 const source=orderSource(snapshot,layout);
 const review=reviewOrder(source,new Map([['graph','-1,5'],['aux','10']]));
 assert.deepEqual(review.ids,['graph','value','switch','aux']);
 assert.deepEqual(review.changes,[{id:'aux',before:0,after:10},{id:'graph',before:5,after:-1.5}]);
 const {original,draft}=orderPreview(source,review);
 assert.deepEqual(original.pages[0].rows.map(r=>r.id),['value','graph','graph']);
 assert.deepEqual(draft.pages[0].rows.map(r=>r.widget.topic),['graph','graph-date','value']);
 assert.equal(draft.pages[0].rows[1].date,true);
 assert.deepEqual(original.pages[1],draft.pages[1]);
 assert.deepEqual(draft.hidden,['aux']);
 assert.equal(draft.count,4);
 assert.doesNotMatch(JSON.stringify({original,draft}),/omit-me|\/local/);
 assert.deepEqual({snapshot,layout},before);
});

test('weight ties use the label and then original config position',()=>{
 const {snapshot,layout}=fixture();
 const source=orderSource(snapshot,layout);
 const changes=new Map([['graph','1']]);
 assert.deepEqual(reviewOrder(source,changes).ids,['aux','graph','value','switch']);
 const same=source.rows.map(r=>({...r,descr:'X'}));
 assert.deepEqual(reviewOrder({rows:same},changes).ids,['aux','graph','value','switch']);
 assert.equal(reviewOrder(source,new Map([['aux','-0'],['value','1.0']])).changes.length,0);
});

test('invalid field keeps the entire preview and apply action unavailable',()=>{
 const {snapshot,layout}=fixture();
 const source=orderSource(snapshot,layout);
 for(const value of ['','  ','NaN','2px','0x10','1e999','1e-500','9007199254740992','1,2.3']){
  const review=reviewOrder(source,new Map([['graph',value],['switch','2']]));
  assert.deepEqual([...review.invalid],['graph']);
  assert.equal(review.ids,null);
  assert.throws(()=>orderPreview(source,review));
 }
});

test('unmatched, duplicate, stale and split chart bindings are rejected',()=>{
 for(const change of [
  l=>l.pop(),l=>l.push({...l[0]}),l=>l[0].page='other',
  l=>l[1].topic='/other/test/value',l=>l[3].type='text',l=>l[3].page='other',
  l=>l[1].name='relay',l=>l[1].widget='toggle',l=>l[1].descr='updated',
  (l,s)=>s.rows[0].id='graph-date'
 ]){
  const {snapshot,layout}=fixture();
  change(layout,snapshot);
  assert.throws(()=>orderSource(snapshot,layout));
 }
});

test('a chart with type bar needs no date and a hidden-only layout is valid',()=>{
 const {snapshot,layout}=fixture();
 layout.pop();
 layout[0].type='bar';
 assert.equal(orderSource(snapshot,layout).original.count,3);
 snapshot.rows=snapshot.rows.filter(row=>!row.widget);
 assert.deepEqual(orderSource(snapshot,[]).original.hidden,['aux']);
});

test('local captions regroup chart and date without changing bindings or source',()=>{
 const {snapshot,layout}=fixture();
 const before=structuredClone(layout);
 const source=orderSource(snapshot,layout);
 const fields=new Map([['graph',{widget:'trend',descr:'Динамика',page:'Сад'}],
  ['value',{widget:'text',page:''}],['aux',{widget:'',descr:'Скрытый'}]]);
 const review=reviewOrder(source,new Map(),fields,['graph','switch','value','aux']);
 assert.deepEqual(review.ids,['graph','switch','value','aux']);
 const {draft,original}=orderPreview(source,review);
 assert.deepEqual(draft.pages.map(p=>p.name),['Без вкладки','Сад']);
 assert.deepEqual(draft.pages[1].rows.map(row=>row.widget.topic),['graph','graph-date','switch']);
 assert.equal(draft.pages[1].rows[0].widget.descr,'Динамика');
 assert.equal(original.pages[0].name,'Дом');
 assert.deepEqual(draft.hidden,['aux']);
 assert.equal(displayRow(snapshot.rows[0],fields).label,'Скрытый');
 const displayed=displayLayout(layout,review.overrides);
 assert.deepEqual(displayed.map(w=>w.topic),layout.map(w=>w.topic));
 assert.equal(displayed[3].page,'Сад');
 assert.equal(displayed[0].descr,'Динамика');
 assert.equal(displayed[1].page,'');
 assert.deepEqual(layout,before);
});

test('caption validation, UTF-8 boundaries and stable weight tie breaking',()=>{
 const {snapshot,layout}=fixture(),source=orderSource(snapshot,layout);
 const review=descr=>reviewOrder(source,new Map([['value','5']]),new Map([['value',{widget:'text',descr}]]));
 for(const text of [' Датчик','Поле ','\u202eabc','\n','Ж'.repeat(49)]){
  assert.equal(review(text).ids,null);
  assert.throws(()=>orderPreview(source,review(text)));
 }
 assert.ok(review('Ж'.repeat(48)).ids);
 assert.deepEqual(review('А').ids,['aux','switch','value','graph']);
 const stale=new Map([['value',{widget:'another',descr:'Ignored',page:'Other'}]]);
 assert.deepEqual(displayLayout(layout,stale),layout);
 assert.equal(reviewOrder(source,new Map(),stale).overrides.size,0);
});

test('order changes preserve scoped local captions without storing raw widget data',t=>{
 const store=new Map();
 globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 t.after(()=>delete globalThis.localStorage);
 const fields=new Map([['a',{widget:'text',descr:'Мой датчик',page:'Дом',send:'private'}]]);
 saveDisplayOrder('one',['a','b'],fields);
 saveDisplayOrder('one',['b','a']);
 assert.deepEqual(readPresentation('one').ids,['b','a']);
 assert.equal(readPresentation('one').fields.get('a').page,'Дом');
 assert.doesNotMatch(store.get('one'),/private|send/);
 assert.equal(readPresentation('two').fields.size,0);
 saveDisplayOrder('one',[]);
 assert.equal(readPresentation('one').fields.size,1);
 saveDisplayOrder('one',[],new Map());
 assert.equal(store.has('one'),false);
 store.set('one','["a","b"]');
 assert.deepEqual(readPresentation('one').ids,['a','b']);
 store.set('one',JSON.stringify({ids:['a'],fields:[{id:'a',widget:'text',page:' malformed'}]}));
 assert.equal(readPresentation('one').fields.size,0);
});

test('tab drafts reorder only their original slots and retain other pages and hidden items',()=>{
 const {snapshot,layout}=fixture();
 const source=orderSource(snapshot,layout);
 const members=new Set(['graph','value']);
 const before=['switch','value','aux','graph'];
 const fields=new Map([['switch',{widget:'relay',descr:'Лампа'}],['graph',{widget:'trend',page:'Сад'}]]);
 const review=reviewOrder(source,new Map([['graph','-7'],['switch','99']]),fields,before,members);
 assert.deepEqual(review.ids,['switch','graph','aux','value']);
 assert.deepEqual(review.overrides.get('switch'),fields.get('switch'));
 assert.deepEqual(orderPreview(source,review).draft.pages[1].rows.map(row=>row.widget.topic),['switch','graph','graph-date']);
 assert.deepEqual(reviewOrder(source,new Map(),fields,before,members).ids,before);
 assert.deepEqual(reviewOrder(source,new Map([['graph','-7']]),fields,[],members).ids,['aux','graph','switch','value']);
});

test('tab rename follows effective membership, including hidden rows and chart dates',()=>{
 const {snapshot,layout}=fixture();
 const source=orderSource(snapshot,layout);
 const fields=new Map([
  ['aux',{widget:'',page:'Дом'}],
  ['graph',{widget:'trend',descr:'Мой график'}],
  ['value',{widget:'text',page:'Сад'}]
 ]);
 const plan=planTabRename(source,fields,['Сад','Старая','Дом'],'Дом','Балкон');
 assert.deepEqual(plan.affected.map(row=>row.id),['aux','graph']);
 assert.deepEqual(plan.pages,['Сад','Старая','Балкон']);
 assert.equal(plan.position,2);
 assert.deepEqual(plan.overrides.get('graph'),{widget:'trend',descr:'Мой график',page:'Балкон'});
 assert.equal(plan.overrides.get('aux').page,'Балкон');
 assert.deepEqual(plan.overrides.get('value'),fields.get('value'));
 assert.deepEqual(reviewOrder(source,new Map(),plan.overrides).overrides,plan.overrides);
 const rendered=displayLayout(layout,plan.overrides);
 assert.deepEqual(rendered.filter(w=>w.page==='Балкон').map(w=>w.topic),['/local/test/graph','/local/test/graph-date']);
 assert.equal(layout[0].page,'Дом');
 assert.equal(fields.get('aux').page,'Дом');
 assert.deepEqual(planTabRename(source,plan.overrides,plan.pages,'Балкон','Дом').overrides,fields);
});

test('tab rename preserves default position, rejects merges and allows renaming the unassigned group',()=>{
 const {snapshot,layout}=fixture();
 const source=orderSource(snapshot,layout);
 const rename=name=>planTabRename(source,new Map(),[],'Дом',name);
 for(const name of ['','Дом','Сад','Все вкладки','Без вкладки',' Зал','Зал ','а'.repeat(49),'x\ny']){
  assert.equal(rename(name).overrides,undefined);
 }
 assert.deepEqual(rename('Я').pages,['Без вкладки','Я','Сад']);
 const stale=new Map([['switch',{widget:'text',page:'Дом'}]]);
 const review=planTabRename(source,stale,[],'Дом','Я');
 const preview=orderPreview(source,{...review,ids:[]},review.pages);
 assert.deepEqual(preview.draft.pages.map(p=>p.name),['Я','Сад']);
 const hidden=planTabRename(source,new Map(),['Кладовая','Сад'],'Без вкладки','Кладовая');
 assert.deepEqual(hidden.pages,['Сад','Кладовая','Дом']);
 assert.deepEqual(hidden.overrides.get('aux'),{widget:'',page:'Кладовая'});
});

test('renamed tab positions and item patches commit together and survive independent sorts',t=>{
 const store=new Map();
 globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 t.after(()=>delete globalThis.localStorage);
 const fields=new Map([['a',{widget:'text',page:'Зал'}]]);
 saveDisplayOrder('key',['x','a']);
 savePageOrder('key',['Дом','Сад']);
 const {setItem}=localStorage;
 localStorage.setItem=()=>{throw Error('quota')};
 assert.throws(()=>saveDisplayOrder('key',['x','a'],fields,['Зал','Сад']),/quota/);
 assert.deepEqual(readPageOrder('key'),['Дом','Сад']);
 assert.equal(readPresentation('key').fields.size,0);
 localStorage.setItem=setItem;
 saveDisplayOrder('key',['x','a'],fields,['Зал','Сад']);
 saveDisplayOrder('key',['a','x']);
 assert.deepEqual(readPageOrder('key'),['Зал','Сад']);
 savePageOrder('key',['Сад','Зал']);
 assert.deepEqual(readPresentation('key'),{ids:['a','x'],fields,pages:['Сад','Зал']});
 savePageOrder('key',[]);
 assert.deepEqual(readPageOrder('key'),[]);
 assert.deepEqual(readPresentation('key').fields,fields);
});

test('multi-tab move respects weights, browser order, chart dates and existing aliases',()=>{
 const {snapshot,layout}=fixture();
 const source=orderSource(snapshot,layout);
 const fields=new Map([['graph',{widget:'trend',descr:'Тренд'}],['aux',{widget:'',page:'Дом'}]]);
 const members=new Set(['graph','aux','switch','value']);
 const pages=['Сад','Прежняя','Дом'];
 const plan=planTabMove(source,fields,pages,members,'Сад');
 assert.deepEqual(plan.affected.map(row=>row.id),['aux','value','graph']);
 assert.deepEqual(plan.pages,pages);
 assert.equal(plan.overrides.has('switch'),false);
 assert.deepEqual(plan.overrides.get('graph'),{widget:'trend',descr:'Тренд',page:'Сад'});
 assert.deepEqual(plan.overrides.get('aux'),{widget:'',page:'Сад'});
 const preview=ids=>orderPreview(source,{ids,overrides:plan.overrides},plan.pages).draft.pages;
 assert.deepEqual(preview([]).map(p=>p.name),['Сад']);
 assert.deepEqual(preview([])[0].rows.map(r=>r.widget.topic),['value','switch','graph','graph-date']);
 assert.deepEqual(preview(['graph'])[0].rows.map(r=>r.widget.topic),['graph','graph-date','value','switch']);
 assert.ok(displayLayout(layout,plan.overrides).every(w=>w.page==='Сад'));
 assert.equal(fields.get('aux').page,'Дом');
 assert.equal(layout[0].page,'Дом');
 assert.deepEqual(planTabMove(source,plan.overrides,pages,new Set(['graph','value']),'Дом',true).overrides.get('graph'),{widget:'trend',descr:'Тренд'});
});

test('moving to a new tab appends it, rejects stale selection and preserves unrelated fields',()=>{
 const {snapshot,layout}=fixture();
 const source=orderSource(snapshot,layout);
 const fields=new Map([['switch',{widget:'relay',descr:'Свет 2'}]]);
 const move=(target,create=false,ids=['graph','aux'])=>planTabMove(source,fields,['Сад','Прошлая'],new Set(ids),target,create);
 const plan=move('Балкон',true);
 assert.deepEqual(plan.pages,['Сад','Прошлая','Без вкладки','Дом','Балкон']);
 assert.deepEqual(plan.overrides.get('switch'),fields.get('switch'));
 assert.equal(plan.overrides.get('value'),undefined);
 assert.equal(move('Без вкладки').overrides.get('graph').page,'');
 assert.equal(move('Без вкладки').overrides.has('aux'),false);
 for(const name of ['','Дом',' Сад','Все вкладки','Без вкладки','я'.repeat(49)])assert.equal(move(name,true).overrides,undefined);
 for(const error of [move('Прошлая'),move(null),move('Сад',false,[]),move('Сад',false,['graph','missing']),move('Дом',false,['graph'])]){
  assert.equal(error.overrides,undefined);
 }
});

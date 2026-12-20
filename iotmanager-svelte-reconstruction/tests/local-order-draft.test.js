import test from 'node:test';
import assert from 'node:assert/strict';
import {localRows} from '../src/lib/localConfig.js';
import {orderSource,orderPreview,reviewOrder} from '../src/lib/localOrderDraft.js';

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

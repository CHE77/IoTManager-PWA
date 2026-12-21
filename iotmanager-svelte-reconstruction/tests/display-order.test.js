import test from 'node:test';
import assert from 'node:assert/strict';
import {captureChange,undoChange} from '../src/lib/localViewHistory.js';
import {orderKey,pageOrderKey,orderedPages,layoutRoot,validOrder,ordered,mergeOrder,dashboardItems,tabOrder,presentationOrder} from '../src/lib/displayOrder.js';

test('display order belongs to one endpoint, principal, prefix and controller',()=>{
 const profile={url:'wss://example.invalid/mqtt',username:'reader',password:'unused'};
 const key=orderKey('classic','/test/unit',profile);
 assert.ok(key&&!key.includes('unused'));
 for(const other of [{url:'wss://example.invalid/other'},{username:'owner'},{target:'lab'}]){
  assert.notEqual(key,orderKey('classic','/test/unit',{...profile,...other}));
 }
 assert.notEqual(key,orderKey('classic','/test/other',profile));
 assert.notEqual(key,orderKey('classic','/Test/unit',profile));
 assert.notEqual(key,orderKey('lab','/test/unit',profile));
 assert.equal(orderKey('mqtt','/test/unit',{url:'wss://example.invalid/?query'}),'');
 assert.equal(layoutRoot([{topic:'/test/unit/x'},{topic:'/test/other/y'}]),'');
 assert.equal(layoutRoot([{topic:'/test/unit/x'},{topic:'/test/unit/y'}]),'/test/unit');
});

test('invalid preferences and ambiguous IDs cannot order unrelated rows',()=>{
 for(const ids of [{},null,[3],[''],['x','x'],['x'.repeat(129)],Array.from({length:1025},(_,i)=>String(i))])
  assert.equal(validOrder(ids),false);
 assert.ok(validOrder(['__proto__','toString','x']));
});

test('order is a projection, new items follow and hidden and pending IDs keep their slots',()=>{
 const rows=Object.freeze(['a','hidden','b','later','new'].map(id=>Object.freeze({id})));
 const original=Object.freeze(['a','hidden','b','later']);
 const preference=mergeOrder(original,['b','a']);
 assert.deepEqual(preference,['b','hidden','a','later']);
 assert.deepEqual(ordered(rows,preference).map(x=>x.id),['b','hidden','a','later','new']);
 assert.deepEqual(ordered(rows,[]),rows);
 assert.deepEqual(mergeOrder(preference,['new','a','b']),['new','hidden','a','later','b']);
 assert.deepEqual(ordered(rows,['later','gone']).map(x=>x.id),['later','a','hidden','b','new']);
});

test('chart and date move as one without consuming independent date fields',()=>{
 const chart={topic:'/test/unit/c',page:'Дом',widget:'chart'};
 const date={topic:chart.topic+'-date',page:'Дом',widget:'input',name:'inputDate'};
 const separate={...date,topic:'/test/unit/a-date'};
 const layout=Object.freeze([chart,separate,date,{widget:'nil'}]);
 const rows=ordered(dashboardItems(layout),['a-date','c']);
 assert.equal(rows.length,2);
 assert.equal(rows[0].widget,separate);
 assert.equal(rows[1].widget,chart);
 assert.equal(rows[1].date,date);
 assert.equal(dashboardItems([chart,{...date,page:'Дача'}]).length,2);
 assert.equal(dashboardItems([chart,{...date,name:'other'}]).length,2);
});

test('LAN uses controller weight and description, and final indices for legacy rows',()=>{
 const row=(topic,descr,w,order)=>({topic,descr,w,order,widget:'anydata'});
 const layout=[row('a','A',4,2),row('b','B',1,1),row('c','A',1,0),row('d','D',undefined,3)];
 assert.deepEqual(dashboardItems(layout).map(x=>x.id),['d','c','b','a']);
 assert.deepEqual(dashboardItems(layout.map(({w,...rest})=>rest)).map(x=>x.id),['c','b','a','d']);
 assert.equal(layout[0].topic,'a');
});

test('manual tab sort fills existing slots, retaining absent, hidden and other tab IDs',()=>{
 const items=['a','b','c','d','e'].map((id,i)=>({id,page:i%2?'B':'A'}));
 const previous=Object.freeze(['d','a','missing','b','e','c']);
 const next=tabOrder(items,previous,'A',['e','c','a']);
 assert.deepEqual(tabOrder(items,['d'],'A',null),['d']);
 assert.deepEqual(next,['d','e','missing','b','c','a']);
 assert.deepEqual(tabOrder(items,next,'A',null),['d','a','missing','b','c','e']);
 assert.deepEqual(tabOrder(items,[],'B',['d','b']),['a','d','c','b','e']);
 assert.deepEqual(tabOrder(items,['a','d','c','b','e'],'B',null),[]);
 assert.deepEqual(tabOrder(items,['b','a'],'A',['c','e','a']),['b','c','e','d','a']);
 for(const bad of [['a'],['a','a','c'],['a','b','e']])assert.throws(()=>tabOrder(items,previous,'A',bad));
});

test('newly discovered non-widget rows keep their slots when opening configuration',()=>{
 const items=['a','hidden','b','other'].map(id=>({id,widget:id==='hidden'?'':'text',page:id==='other'?'B':''}));
 const visible=tabOrder(items.filter(row=>row.widget),[],'Без вкладки',['b','a']);
 assert.deepEqual(presentationOrder(items,visible).map(row=>row.id),['b','hidden','a','other']);
 const saved=tabOrder(items,visible,'Без вкладки',['hidden','b','a']);
 assert.deepEqual(saved,['hidden','b','a','other']);
 assert.deepEqual(tabOrder(items,saved,'Без вкладки',null),[]);
});

test('tab order keeps a chart date attached and refuses to discard excess pending IDs',()=>{
 const chart={topic:'/test/unit/c',page:'Дом',widget:'chart'};
 const date={topic:chart.topic+'-date',page:'Дом',widget:'input',name:'inputDate'};
 const items=dashboardItems([chart,date,{topic:'/test/unit/a',page:'Дом',widget:'text'}]);
 const order=tabOrder(items,[],'Дом',['a','c']);
 assert.deepEqual(order,['a','c']);
 assert.equal(ordered(items,order)[1].date,date);
 assert.throws(()=>tabOrder(items,Array.from({length:1024},(_,i)=>String(i)),'Дом',['a','c']));
});

test('page order follows the controller scope independently of item IDs',()=>{
 const profile={url:'wss://example.invalid/mqtt',username:'reader'};
 const key=orderKey('classic','/test/unit',profile);
 const pages=pageOrderKey(key);
 assert.notEqual(pages,key);
 assert.equal(pageOrderKey(''),'');
 assert.notEqual(pages,pageOrderKey(orderKey('classic','/test/unit2',profile)));
 assert.notEqual(pages,pageOrderKey(orderKey('classic','/test/unit',{...profile,username:'owner'})));
 assert.notEqual(pages,pageOrderKey(orderKey('esp','/test/unit')));
 assert.equal(pageOrderKey(orderKey('esp','/test/unit')),pageOrderKey(orderKey('esp-proxy','/test/unit')));
});

test('page order ignores missing tabs and appends new ones without losing hidden slots',()=>{
 const saved=Object.freeze(['Сад','Кухня','Дом']);
 const live=Object.freeze(['Дом','Сад','Дом','Ящик','Балкон']);
 assert.deepEqual(orderedPages(live,saved),['Сад','Дом','Балкон','Ящик']);
 const updated=mergeOrder(saved,['Дом','Сад']);
 assert.deepEqual(orderedPages(['Дом','Кухня','Сад'],updated),['Дом','Кухня','Сад']);
 assert.deepEqual(orderedPages(live,[]),['Балкон','Дом','Сад','Ящик']);
});

function viewStorage(t){
 const data=new Map();
 globalThis.localStorage={
  getItem:key=>data.get(key)??null,
  setItem:(key,value)=>data.set(key,value),
  removeItem:key=>data.delete(key)
 };
 t.after(()=>delete globalThis.localStorage);
 return data;
}

test('undo restores the exact old presentation including a separate tab key',t=>{
 const data=viewStorage(t);
 const key=orderKey('esp','/test/controller'),tabs=pageOrderKey(key);
 data.set(key,'["a","b"]');
 data.set(tabs,'["Сад","Дом"]');
 const previous=new Map(data);
 assert.equal(captureChange(key,()=>data.set(key,data.get(key))),null);
 const changed=captureChange(key,()=>data.set(key,'{"ids":["b","a"],"fields":[],"pages":["Зал"]}'));
 assert.equal(undoChange(key,changed),true);
 assert.deepEqual(data,previous);
 assert.equal(undoChange(key,changed),false);
 const reset=captureChange(key,()=>data.clear());
 assert.equal(undoChange(key,reset),true);
 assert.deepEqual(data,previous);
});

test('undo refuses another controller or a more recent change in either entry',t=>{
 const data=viewStorage(t);
 const key=orderKey('esp','/test/id'),other=orderKey('esp','/test/other');
 const first=captureChange(key,()=>data.set(key,'["a"]'));
 assert.equal(undoChange(other,first),false);
 data.set(pageOrderKey(key),'["Дом"]');
 assert.equal(undoChange(key,first),false);
 data.delete(pageOrderKey(key));
 data.set(key,'["b"]');
 assert.equal(undoChange(key,first),false);
 assert.equal(data.get(key),'["b"]');
 assert.throws(()=>captureChange(key,()=>{throw Error('quota')}),/quota/);
 assert.equal(data.get(key),'["b"]');
});

test('quota error on the second restore rolls back the first key and permits retry',t=>{
 const data=viewStorage(t);
 const key=orderKey('esp','/test/id'),tabs=pageOrderKey(key);
 data.set(key,'["a"]');
 data.set(tabs,'["Дом"]');
 const reset=captureChange(key,()=>data.clear());
 const {setItem}=localStorage;
 localStorage.setItem=(k,v)=>{if(k===tabs)throw Error('quota');setItem(k,v)};
 assert.throws(()=>undoChange(key,reset),/quota/);
 assert.equal(data.size,0);
 localStorage.setItem=setItem;
 assert.equal(undoChange(key,reset),true);
 assert.equal(data.get(key),'["a"]');
 assert.equal(data.get(tabs),'["Дом"]');
});

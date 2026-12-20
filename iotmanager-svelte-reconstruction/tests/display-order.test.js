import test from 'node:test';
import assert from 'node:assert/strict';
import {orderKey,layoutRoot,validOrder,ordered,mergeOrder,dashboardItems} from '../src/lib/displayOrder.js';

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

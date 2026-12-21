import test from 'node:test';
import assert from 'node:assert/strict';
import {readLocalScenario,filterReferences,maxScenarioBytes} from '../src/lib/localScenario.js';

const rows=[
 {id:'temp',label:'Датчик',page:'Дом',widget:'text',subtype:'Variable',other:'omit-this'},
 {id:'relay',label:'Свет',page:'Зал',widget:'toggle',subtype:'Relay'},
 {id:'timer',label:'Таймер',page:'',widget:'',subtype:'Timer'}
];
const read=text=>readLocalScenario(new Blob([text]),rows);

test('LAN scenario links exact IDs, commands and hidden items, distinguishes network and event tokens',async()=>{
 const result=await read('if onStart then { relay.pulse(timer); log("remote"); temp++ }\nif remote > temp then relay=1');
 assert.equal(result.complete,true);
 assert.equal(result.rules,2);
 assert.equal(result.references,7);
 assert.deepEqual(result.counts,{local:3,unknown:1,event:1});
 const {entries}=result;
 assert.deepEqual(entries.map(r=>r.id),['remote','relay','timer','temp','onStart']);
 assert.equal(entries[2].hidden,true);
 assert.equal(entries[2].page,'Без вкладки');
 assert.equal(entries[3].hits.length,2);
 assert.doesNotMatch(JSON.stringify(entries),/omit-this|pulse|log/);
 assert.deepEqual(filterReferences(entries,'unknown',''),[entries[0]]);
 for(const term of [' ДАТЧИК ','temp','дом','variable'])
  assert.deepEqual(filterReferences(entries,'all',term),[entries[3]]);
 assert.equal(filterReferences(entries,'event','temp').length,0);
});

test('BOM, UTF-16 offsets, escaped literals, comments and mixed line endings preserve exact jumps',async()=>{
 const result=await read('\uFEFF# 🌡️ missing\r\nif temp then {\rmqttPub("omit-me\\" #skip", "значение")\nrelay=temp }');
 assert.equal(result.complete,true);
 assert.equal(result.issues.length,0);
 assert.ok(!result.text.includes('\r')&&!result.text.startsWith('\uFEFF'));
 assert.deepEqual(result.entries.map(group=>group.id),['temp','relay']);
 for(const group of result.entries){
  for(const hit of group.hits){
   assert.equal(result.text.slice(hit.start,hit.end),group.id);
   assert.equal(result.text.slice(0,hit.start).split('\n').length,hit.line);
  }
 }
});

test('syntax failures mark partial results, empty and comment-only files are harmless',async()=>{
 const result=await read('if temp then relay=1\nif timer relay=2\nif missing then temp=3');
 assert.equal(result.complete,false);
 assert.equal(result.issues[0].line,2);
 assert.equal(result.rules,1);
 assert.equal(result.counts.unknown,0);
 for(const text of ['',' \r\n','# if x then y']){
  const empty=await read(text);
  assert.equal(empty.complete,true);
  assert.equal(empty.entries.length,0);
 }
});

test('rejects oversize, binary and invalid UTF-8 files; unknown ID groups do not truncate later matches',async()=>{
 let called=false;
 await assert.rejects(readLocalScenario({size:maxScenarioBytes+1,arrayBuffer(){called=true}},rows),/512/);
 assert.equal(called,false);
 for(const value of [new Uint8Array([255]),'bad\0text'])await assert.rejects(read(value),/UTF-8/);
 const result=await read(Array.from({length:60},(_,i)=>'if remote'+i+' then temp++').join('\n'));
 assert.equal(result.complete,true);
 assert.equal(result.counts.unknown,60);
 assert.equal(result.entries.at(-1).hits.length,60);
});

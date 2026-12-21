import test from 'node:test';
import assert from 'node:assert/strict';
import {readLocalScenario,maxScenarioBytes} from '../src/lib/localScenario.js';
import {planScenarioCopy,scenarioTargets} from '../src/lib/scenarioCopy.js';

const rows=['a','b','hidden','longer','onStart','exit','then','a.1','dup','dup'].map(id=>({id}));
const read=text=>readLocalScenario(new Blob([text]),rows);
const plan=(report,...pairs)=>planScenarioCopy(report,rows,new Map(pairs));

test('scenario copy retains BOM, mixed endings, literals, comments and non-item names',async()=>{
 const source='\uFEFF# 🌡️ old\r\nif onStart then old.old(old)\rif old2 then old("old \\"old\\"",old)\nif old then old.exit() # old';
 const report=await read(source);
 const result=plan(report,['old','hidden']);
 assert.equal(result.text,'\uFEFF# 🌡️ old\r\nif onStart then hidden.old(hidden)\rif old2 then old("old \\"old\\"",hidden)\nif hidden then old.exit() # old');
 assert.equal(result.count,4);
 assert.deepEqual(result.changes.map(row=>row.line),[2,3,4]);
 assert.deepEqual(result.changes[0],{line:2,before:'if onStart then old.old(old)',after:'if onStart then hidden.old(hidden)'});
 assert.equal(report.original,source);
 assert.equal(report.text,source.slice(1).replace(/\r\n?/g,'\n'));
 assert.deepEqual((await read(result.text)).issues,[]);
});

test('simultaneous replacements and merges use original references only',async()=>{
 const report=await read('if old then a=b\n');
 const copy=plan(report,['old','a'],['a','b']);
 assert.equal(copy.text,'if a then b=b\n');
 assert.deepEqual(copy.merged,['b']);
 assert.equal(copy.changes.length,1);
 const swap=plan(report,['a','b'],['b','a']);
 assert.equal(swap.text,'if old then b=a\n');
 assert.deepEqual(swap.merged,[]);
});

test('scenario copy rejects partial and skipped syntax, missing, duplicate and reserved identifiers',async()=>{
 for(const text of ['if a then b=1\nif a b','skipped\nif a then b=1']){
  const partial=await read(text);
  assert.throws(()=>plan(partial,['a','b']),/ошибки разбора/);
 }
 assert.deepEqual(scenarioTargets(rows).map(row=>row.id),['a','b','hidden','longer']);
 const report=await read('if onStart then a=b');
 assert.throws(()=>plan(report),/Выберите/);
 for(const pair of [['onStart','b'],['missing','a'],...['a','dup','onStart','then','exit','missing','a.1'].map(id=>['a',id])]){
  assert.throws(()=>plan(report,pair),/ID/);
 }
});

test('copy size limit counts UTF-8 bytes including BOM and each replacement',async()=>{
 const prefix='\uFEFFif a then a=1 # 🌡️';
 const input=prefix+' '.repeat(maxScenarioBytes-Buffer.byteLength(prefix)-10);
 assert.equal(Buffer.byteLength(plan(await read(input),['a','longer']).text),maxScenarioBytes);
 const report=await read(input+' ');
 assert.throws(()=>plan(report,['a','longer']),/512/);
});

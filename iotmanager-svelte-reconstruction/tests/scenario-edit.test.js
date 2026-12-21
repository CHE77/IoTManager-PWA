import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectScenario,readLocalScenario,maxScenarioBytes} from '../src/lib/localScenario.js';
import {planScenarioEdit} from '../src/lib/scenarioEdit.js';

const rows=[{id:'a'},{id:'b'}];
const inspect=text=>inspectScenario(text,rows);
const read=text=>readLocalScenario(new Blob([text]),rows);
const plan=async(original,draft)=>planScenarioEdit(await read(original),inspect(draft));

test('fixing an invalid source preserves BOM, mixed line endings and comments',async()=>{
 const source=await read('\uFEFF# 🏠\r\nif a b=1\rif b then a=0\n');
 const draft=inspect('# 🏠\nif a then b=1\nif b then a=0\n');
 assert.equal(source.complete,false);
 const preview=planScenarioEdit(source,draft);
 assert.equal(preview.text,'\uFEFF# 🏠\r\nif a then b=1\rif b then a=0\n');
 assert.deepEqual(preview.changes,[{before:'if a b=1',after:'if a then b=1',beforeLine:'2',afterLine:'2'}]);
 assert.equal(source.text,'# 🏠\nif a b=1\nif b then a=0\n');
 assert.equal(draft.counts.local,2);
});

test('insertions and deletions keep aligned source lines and correct ranges',async()=>{
 const result=await plan('# first\r\n# drop\r# keep\n# last','# first\n# keep\n# add 1\n# add 2\n# last');
 assert.equal(result.text,'# first\r\n# keep\n# add 1\r\n# add 2\r\n# last');
 assert.deepEqual(result.changes,[
  {before:'# drop',beforeLine:'2',after:null,afterLine:null},
  {before:null,beforeLine:null,after:'# add 1\n# add 2',afterLine:'3–4'}
 ]);
 const blank=await plan('# one\r# two\n\n# three','# one\n\n# three');
 assert.equal((await read(blank.text)).text,'# one\n\n# three');
});

test('new scenarios, network IDs, final newline and escaped text',async()=>{
 const draft='if onStart then log("🌡️ <tag>")\nif remote then b=1';
 const created=await plan('',draft);
 assert.equal(created.text,draft);
 assert.equal(created.changes[0].before,null);
 assert.equal(created.changes[0].afterLine,'1–2');
 assert.equal(inspect(draft).counts.unknown,1);
 assert.equal((await plan(draft,draft+'\n')).changes[0].after,'');
 assert.equal((await plan(draft+'\n',draft)).changes[0].before,'');
});

test('invalid or unchanged drafts cannot produce downloads',async()=>{
 const source=await read('if a then b=1');
 for(const draft of ['','  ',source.text,'if a then b=1\nif b a=2','bad\nif b then a=2']){
  assert.throws(()=>planScenarioEdit(source,inspect(draft)));
 }
 assert.throws(()=>inspect('# bad\0'),/нулевой/);
 assert.throws(()=>inspect('#'+'я'.repeat(maxScenarioBytes/2)),/512/);
 const crlf=await read('# first\r\n# next');
 const full=inspect('# first\n#'.padEnd(maxScenarioBytes,'x'));
 assert.throws(()=>planScenarioEdit(crlf,full),/512/);
});

test('large rewrites keep full before/after text without a quadratic diff',async()=>{
 const source='# old\r\n'.repeat(12000);
 const draft='# new\n'.repeat(12000);
 const copy=await plan(source,draft);
 assert.equal(copy.text,source.replaceAll('old','new'));
 assert.equal(copy.changes.length,1);
 assert.equal(copy.changes[0].afterLine,'1–12000');
 assert.equal(copy.changes[0].after,draft.slice(0,-1));
});

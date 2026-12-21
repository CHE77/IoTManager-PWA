import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectScenario,readLocalScenario,maxScenarioBytes} from '../src/lib/localScenario.js';
import {planScenarioEdit,reviewScenario} from '../src/lib/scenarioEdit.js';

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

test('scenario review distinguishes unchanged controller, external edits and convergent versions',async()=>{
 const source=await read('if a then b=1\n');
 const report=inspect('if a then b=2\n');
 const copy=await read(report.text);
 const other=await read('if a then b=3\n');
 assert.equal(reviewScenario(source,report,source).state,'unchanged');
 const match=reviewScenario(source,report,copy);
 assert.equal(match.state,'identical');
 assert.equal(match.views[1].sameBytes,true);
 assert.deepEqual(match.views[1].changes,[]);
 assert.equal(reviewScenario(source,source,other).state,'remote');
 const conflict=reviewScenario(source,report,other);
 assert.equal(conflict.state,'conflict');
 assert.deepEqual(conflict.views.map(view=>view.changes.map(c=>[c.before,c.after])),[
  [['if a then b=1','if a then b=3']],
  [['if a then b=3','if a then b=2']]
 ]);
 assert.equal(conflict.current,other.original);
 assert.equal(planScenarioEdit(source,report).text,copy.original);
});

test('comparison uses original bytes including BOM and CRLF, not just normalized text',async()=>{
 const source=await read('\uFEFFif a then b=1\r\n');
 const report=inspect('if a then b=2\n');
 for(const original of ['if a then b=1\r\n','\uFEFFif a then b=1\n']){
  const review=reviewScenario(source,report,await read(original));
  assert.equal(review.state,'format');
  assert.equal(review.views[0].sameBytes,false);
  assert.deepEqual(review.views[0].changes,[]);
  assert.equal(review.current,original);
 }
 const different=reviewScenario(source,report,await read(report.text));
 assert.equal(different.state,'draft-format');
 assert.equal(different.views[1].sameBytes,false);
 assert.deepEqual(different.views[1].changes,[]);
 const same=reviewScenario(source,report,await read('\uFEFFif a then b=2\r\n'));
 assert.equal(same.state,'identical');
 assert.equal(same.views[1].sameBytes,true);
});

test('broken remote syntax and unfinished drafts remain comparable without enabling export of invalid edits',async()=>{
 const source=await read('if a then b=1');
 const remote=await read('if a b=2');
 const report=inspect('');
 const result=reviewScenario(source,report,remote);
 assert.equal(result.issues,true);
 assert.equal(result.views[1].changes[0].after,null);
 assert.equal(result.views[1].changes[0].before,remote.text);
 assert.throws(()=>planScenarioEdit(source,report));
});

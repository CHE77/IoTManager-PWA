import test from 'node:test';
import assert from 'node:assert/strict';
import {planRepairs} from '../src/lib/referenceRepair.js';
import {checkScenario} from '../src/lib/scenarioDiagnostics.js';
import {reviewDraft} from '../src/lib/configDraft.js';

const variable=id=>({id,subtype:'Variable',widget:'nil'});
const logger=(id,logid)=>({id,subtype:'Loging',logid,widget:'nil',extra:{logid}});
const ids=new Map([['k1','a'],['k2','b'],['k3','log']]);
const keys=['k1','k2','k3'];
const config=[variable('aa'),variable('bb'),logger('log','a')];
const plan=(scenario,rows=config)=>planRepairs({config:rows,scenario},ids,keys);

test('preview and partial confirmation preserve CRLF, lone CR, strings, comments, metadata and unselected IDs',()=>{
 const scenario='# a 🌡\r\nif b then {\r  a.a(a, "a\\" # b")\n  b := a + abc\r\n  a(); exit.a(a); a.exit(b)\n}';
 const draft={config,scenario},snapshot=structuredClone(draft);
 const p=plan(scenario);
 assert.deepEqual(p.groups.map(g=>[g.from,g.to,g.count,g.lines,g.loggers]),[
  ['a','aa',4,[3,4,5],['log']],['b','bb',3,[2,4,5],[]]]);
 assert.doesNotMatch(JSON.stringify(p),/🌡|extra|abc/);
 assert.deepEqual(draft,snapshot);
 const r=p.apply(draft,['a']);
 assert.equal(r.count,5);
 assert.equal(r.draft.scenario,'# a 🌡\r\nif b then {\r  aa.a(aa, "a\\" # b")\n  b := aa + abc\r\n  a(); exit.a(aa); a.exit(b)\n}');
 assert.deepEqual(r.draft.config[2],{...logger('log','a'),logid:'aa'});
 assert.equal(r.ids.get('k1'),'aa');
 assert.equal(r.ids.get('k2'),'b');
 assert.deepEqual(draft,snapshot);
 assert.equal(ids.get('k1'),'a');
});

test('repairs match stable row identity and can be reviewed, followed by a second rename',()=>{
 const original=[variable('a'),variable('b'),logger('log','a')];
 const source={config:original,items:original,settings:{id:'LAB',mqttPrefix:'/Test'},widgets:[],layout:[],revision:0,scenario:'if b then a++'};
 const draft={config:[config[2],config[1],config[0]],scenario:source.scenario};
 const rowKeys=['k3','k2','k1'];
 assert.throws(()=>reviewDraft(source,draft),/logid/);
 const r=planRepairs(draft,ids,rowKeys).apply(draft,['a','b']);
 const reviewed=reviewDraft(source,r.draft);
 assert.equal(reviewed.scenario,'if bb then aa++');
 assert.equal(reviewed.config[0].logid,'aa');
 assert.deepEqual(checkScenario(r.draft,source.config,r.ids,rowKeys).issues,[]);
 const next={...r.draft,config:[r.draft.config[0],variable('bb'),variable('a')]};
 const again=planRepairs(next,r.ids,rowKeys).apply(next,['aa']);
 assert.equal(again.draft.scenario,'if bb then a++');
 assert.equal(again.draft.config[0].logid,'a');
 assert.deepEqual(checkScenario(again.draft,source.config,again.ids,rowKeys).issues,[]);
 assert.equal(source.config[2].logid,'a');
});

test('skips swaps, chains, ID reuse, events, exit dispatch and reserved or invalid identifiers',()=>{
 for(const [a,b] of [['b','a'],['b','c'],['onInit','b'],['onWifi','b'],['onStart','b'],['exit','b'],['if','b'],['then','b'],['room-1','b']]){
  const p=plan('if b then a++',[variable(a),variable(b),logger('log','a')]);
  assert.equal(p.groups.length,0);
  assert.ok(p.skipped.length>0);
 }
 const draft={scenario:'if onStart then {}',config:[variable('boot')]};
 assert.equal(planRepairs(draft,new Map([['k','onStart']]),['k']).groups.length,0);
 assert.throws(()=>plan('if a then {}',[variable('b'),variable('b'),config[2]]),/Повторяющийся/);
});

test('no inferred links after import, deletion or unrelated additions',()=>{
 const draft={scenario:'if a then b++',config};
 for(const map of [ids,new Map(),new Map([['i','aa'],['j','bb'],['l','log']])])
  assert.deepEqual(planRepairs(draft,map,['i','j','l']).groups,[]);
 const p=planRepairs({scenario:'if a then {}',config:[variable('a')]},ids,['new']);
 assert.deepEqual(p.groups,[]);
});

test('only exact Loging.logid values change, even without scenario references',()=>{
 const rows=[config[0],{...config[1],logid:'a'},logger('log','a'),logger('log2','a'),logger('log3','ab')];
 const draft={scenario:' # a',config:rows};
 const p=planRepairs(draft,ids,[...keys,'k4','k5']);
 assert.deepEqual(p.groups[0].loggers,['log','log2']);
 const r=p.apply(draft,['a']);
 assert.deepEqual(r.draft.config.map(x=>x.logid),[undefined,'a','aa','aa','ab']);
 assert.equal(r.draft.scenario,draft.scenario);
 assert.equal(r.count,2);
});

test('incomplete syntax, stale preview and empty selection cannot apply partial edits',()=>{
 for(const s of ['if a then {b++','if a then "bad','ignored\nif a then b++'])assert.throws(()=>plan(s),/Строка/);
 const draft={config,scenario:'if a then b++'};
 const p=plan(draft.scenario);
 assert.throws(()=>p.apply(draft,[]),/Выберите/);
 assert.throws(()=>p.apply({...draft,scenario:draft.scenario+' '},['a']),/изменился/);
 assert.throws(()=>p.apply({...draft,config:[config[0],config[1],logger('log','b')]},['a']),/изменился/);
});

test('repair scans past the diagnostics display limit and bounds expansion',()=>{
 const scenario='if onStart then {'+'a++;'.repeat(100)+'}';
 const p=plan(scenario);
 assert.equal(p.groups[0].count,100);
 assert.deepEqual(p.groups[0].lines,[1]);
 const rows=[variable('z'.repeat(22000)),config[1],config[2]];
 assert.throws(()=>plan(scenario,rows).apply({config:rows,scenario},['a']),/2 МиБ/);
});

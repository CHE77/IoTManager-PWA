import test from 'node:test';
import assert from 'node:assert/strict';
import {checkScenario} from '../src/lib/scenarioDiagnostics.js';
import {TEST_SCENARIO} from '../src/lib/scenarioTest.js';
import {exportConfig,importConfig} from '../src/lib/config.js';

const config=(...ids)=>ids.map(id=>({id,subtype:'Variable'}));
const check=(scenario,...ids)=>checkScenario({scenario,config:config(...ids)});
const selected=(scenario,{issues})=>issues.map(({start,end})=>scenario.replace(/\r\n?/g,'\n').slice(start,end));

test('original acceptance scenario and firmware startup events resolve without hardware',()=>{
 assert.deepEqual(check(TEST_SCENARIO,'vbtn34','vout43'),{issues:[],rules:1,complete:true,references:3});
 const r=check('if onStart then {} if onInit then reboot() if onWifi then mqttPub("x","y")');
 assert.equal(r.rules,3);
 assert.deepEqual(r.issues,[]);
 assert.equal(check(' \n# only comments\n').rules,0);
});

test('nested conditions, unary, binary and update operators and module calls',()=>{
 const s='if !(a != 2.5) & (getHours() >= 1) then { if a then {b++; b -= -1} else b := a / 2; b.run(a, getTime()) } else b--';
 const r=check(s,'a','b');
 assert.equal(r.rules,1);
 assert.deepEqual(r.issues,[]);
 assert.equal(r.references,9);
 const bad=check(s,'a');
 assert.deepEqual(selected(s,bad),['b','b','b','b','b']);
});

test('only item references are checked, including call arguments and special exit handling',()=>{
 const s='if onStart then {missing.pulse(pin); exit.now(arg); sys.exit(code); f(name); target.setInterval(a); _x++}';
 assert.deepEqual(selected(s,check(s)),['missing','pin','arg','code','name','target','a','_x']);
});

test('comments and escaped or multiline strings keep secrets out of messages and preserve UTF-16 positions',()=>{
 const s='# 🌡️ hidden\r\nif onStart then {\r\nmqttPub("private\\" #skip", "line\nnext\\\\")\r# ignored\r temp = Missing\r\n}';
 const r=check(s,'temp');
 assert.deepEqual(selected(s,r),['Missing']);
 assert.equal(r.issues[0].line,6);
 assert.doesNotMatch(JSON.stringify(r),/private|hidden|skip|ignored|next/);
});

test('rename hints follow editor identity through removals, reorder and ID reuse',()=>{
 const source=config('a','b','c'),keys=new Map([['one','a'],['two','b'],['three','c']]);
 const draft={scenario:'if b then a=c',config:config('a','sensor')};
 const before=structuredClone(draft);
 const result=checkScenario(draft,source,keys,['three','two']);
 assert.match(result.issues[0].message,/«b» изменён на «sensor»/);
 assert.match(result.issues[1].message,/«a» теперь у другого/);
 assert.match(result.issues[2].message,/«c» изменён на «a»/);
 const swap=checkScenario({scenario:'if a then {}',config:config('b','a')},source,keys,['one','two']);
 assert.match(swap.issues[0].message,/Старый ID теперь у другого/);
 assert.deepEqual(draft,before);
 const invalid=checkScenario({scenario:'if a then {}',config:config('if')},source,keys,['one']);
 assert.match(invalid.issues[0].message,/нельзя/);
});

test('an import or delete plus add cannot imply a rename and network IDs stay advisory',()=>{
 const source=config('old'),draft=importConfig(exportConfig(config('new'),'if old then new=remote'));
 const r=checkScenario(draft,source,new Map([['k','old']]),['new-key']);
 assert.equal(r.complete,true);
 assert.match(r.issues[0].message,/больше нет элемента/);
 assert.match(r.issues[1].message,/сетевые/);
 assert.doesNotMatch(JSON.stringify(r),/изменён на/);
 assert.match(check('if val then {}','val','val').issues[0].message,/Несколько/);
 assert.deepEqual(check('if __proto__ then constructor++','__proto__','constructor').issues,[]);
});

test('structural problems stop the check at the unexpected token',()=>{
 for(const [s,error] of [
  ['if onStart {a=1}',/then/],['if onStart then "secret',/кавычку/],
  ['if onStart then {',/блок/],['if onStart then (1',/скобку/],
  ['if onStart then fun(1 2)',/аргументов/],['if onStart then obj.()',/команду/],
  ['if onStart then',/выражение/]
 ]){
  const r=check(s);
  assert.equal(r.complete,false);
  assert.match(r.issues.at(-1).message,error);
  assert.doesNotMatch(JSON.stringify(r),/secret/);
 }
 const r=check('a=0\nif onStart then {}');
 assert.equal(r.rules,1);
 assert.match(r.issues[0].message,/Вне блока/);
});

test('bounds deep nesting, flat expressions and repeated missing references',()=>{
 assert.equal(check('if onStart then '+'('.repeat(10000)).complete,false);
 assert.equal(check('if onStart then '+'1+'.repeat(10000)+'1').complete,true);
 const r=check('if onStart then {'+'missing++;'.repeat(1000)+'}');
 assert.equal(r.complete,false);
 assert.equal(r.issues.length,40);
});

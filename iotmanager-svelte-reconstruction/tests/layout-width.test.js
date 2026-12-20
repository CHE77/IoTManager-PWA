import test from 'node:test';
import assert from 'node:assert/strict';
import {makeLayout} from '../src/lib/config.js';
import {inspectLayout} from '../src/lib/layoutComparison.js';
const settings={id:'ESP',mqttPrefix:'/IoTmanager'};
const config=[{id:'runtime',subtype:'Runtime',widget:'anydataMin',page:'Статистика',descr:'Общая наработка'},{id:'button',subtype:'VButton',widget:'toggle',page:'Кнопки',descr:'Кнопка'},{id:'output',subtype:'Variable',widget:'anydataDef',page:'Вывод',descr:'Значение'}];
const widgets=[{name:'anydataDef',label:'Текст',widget:'anydata',after:'',icon:''},{name:'toggle',label:'Переключатель',widget:'toggle',icon:'',iconOff:''},{name:'anydataMin',label:'Минуты',widget:'anydata',after:'min',icon:'speedometer'}];
const saved=[{...widgets[0],page:'Вывод',descr:'Значение',w:1,topic:'/IoTmanager/ESP/output',order:0},{...widgets[1],page:'Кнопки',descr:'Кнопка',w:1,topic:'/IoTmanager/ESP/button',order:1},{...widgets[2],page:'Статистика',descr:'Общая наработка',w:1,topic:'/IoTmanager/ESP/runtime',order:2}];
test('physical ESP regression: all three widget weights match',()=>{const r=inspectLayout({config,widgets,settings},saved);assert.equal(r.ok,true);assert.deepEqual(r.generated,saved);assert.equal(r.summary.changed,0)});
test('preserve non-default weight by topic despite reordered descriptions',()=>{const old=structuredClone(saved);old[0].w=2;old[1].w=3;const draft=structuredClone(config);draft[2].descr='Я';draft[2].page='Другая';const result=makeLayout(draft,widgets,settings,old);assert.equal(result.find(w=>w.topic.endsWith('/output')).w,2);assert.equal(result.find(w=>w.topic.endsWith('/button')).w,3);assert.equal(result.find(w=>w.topic.endsWith('/output')).page,'Другая');assert.equal(old[0].descr,'Значение')});
test('new widget receives legacy fallback 1; explicit template weight wins for new widget',()=>{const draft=[...config,{id:'new',subtype:'Variable',widget:'anydataDef',descr:'Новый'}];assert.equal(makeLayout(draft,widgets,settings,saved).find(w=>w.topic.endsWith('/new')).w,1);const catalog=structuredClone(widgets);catalog[0].w=4;assert.equal(makeLayout(draft,catalog,settings,saved).find(w=>w.topic.endsWith('/new')).w,4)});
test('changed template or duplicate topic never inherits old weight',()=>{const old=structuredClone(saved);old[0].w=5;const draft=structuredClone(config);draft[2].widget='toggle';assert.equal(makeLayout(draft,widgets,settings,old).find(w=>w.topic.endsWith('/output')).w,1);old.push({...old[0],w:9});assert.equal(makeLayout(config,widgets,settings,old).find(w=>w.topic.endsWith('/output')).w,1)});
test('legacy layout without weights remains unchanged',()=>{const raw=makeLayout(config,widgets,settings);assert.ok(raw.every(w=>!Object.hasOwn(w,'w')));assert.deepEqual(makeLayout(config,widgets,settings,raw),raw)});
test('invalid weights and unrelated differences still fail strict comparison',()=>{const invalid=structuredClone(saved);invalid[0].w=0;assert.equal(inspectLayout({config,widgets,settings},invalid).ok,false);const bad=structuredClone(saved);bad[0].label='different';assert.deepEqual(inspectLayout({config,widgets,settings},bad).summary.fieldCounts,{label:1});const missing=structuredClone(saved);delete missing[0].w;assert.deepEqual(inspectLayout({config,widgets,settings},missing).summary.fieldCounts,{w:1})});

test('transaction candidate preserves weight read immediately before prepare',async()=>{
 const {LabTransport}=await import('../src/lib/transport.js');
 const t=new LabTransport('unused',null,false),model={config,widgets,settings,scenario:' ',items:[]};
 const old=structuredClone(saved);old[0].w=3;
 const draft=structuredClone(config);draft[2].descr='Новое значение';let candidate,committed=false;
 t.connect=async()=>{};
 t.loadConfig=async()=>structuredClone({...model,config:committed?draft:config});
 t.request=async cmd=>{assert.equal(cmd,'/');return {layout:structuredClone(committed?candidate.layout:old)}};
 t.tx=async(cmd,value)=>{if(cmd==='/txprepare'){candidate=value;assert.deepEqual(value.expectedLayout,old);assert.equal(value.layout.find(w=>w.topic.endsWith('/output')).w,3);return {state:'prepared',id:value.id}}assert.equal(cmd,'/txcommit');committed=true;return {state:'committed',id:value.id,revision:1}};
 await t.saveConfig(draft,' ',widgets,settings);assert.ok(committed);assert.equal(t.busy,false);
});

test('items.json default is copied to config and becomes w, with a separate final order',async()=>{
 const {createItem}=await import('../src/lib/config.js');
 const template={id:'sensor',name:'Sensor',num:1,widget:'anydataDef',subtype:'Variable',order:1,descr:'Z'};
 const a=createItem(template,[]);
 const b=createItem(template,[a]);b.order='20';b.descr='A';
 const c=createItem(template,[a,b]);c.order=0;c.descr='Z';
 const cfg=[b,a,c];
 const result=makeLayout(cfg,widgets,settings);
 assert.deepEqual(result.map(w=>[w.topic.split('/').pop(),w.w,w.order]),[[c.id,undefined,0],[a.id,1,1],[b.id,20,2]]);
 assert.equal(Object.hasOwn(result[0],'w'),false);
 assert.equal(template.order,1);
 assert.deepEqual(cfg.map(x=>x.id),[b.id,a.id,c.id]);
});

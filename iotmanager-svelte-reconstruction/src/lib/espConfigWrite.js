// Bounded physical-write acceptance test. NOT a general-purpose ESP writer.
import {canonical,clone,cleanConfig,makeLayout} from './config.js';
import {baseline,assertUnchanged,makeBackup} from './diagnostics.js';
import {validateVirtualButton,TEST_BUTTON} from './virtualButtonTest.js';
import {isBlankScenario,isTestScenario} from './scenarioTest.js';
import {message} from './protocol.js';
import {trace} from './trace.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const equal=(a,b)=>canonical(a)===canonical(b);
const fail=msg=>{throw Error(msg)};
const allowedModules={runtime1873:'Runtime',vbtn34:'VButton',vout43:'Variable'};
export const isTestBase=id=>Object.hasOwn(allowedModules,id);
// Only the two known virtual templates, with their default parameters.
export function isTestTemplate(x){return !!x&&((x.subtype==='VButton'&&x.id==='vbtn'&&x.widget==='toggle')||(x.subtype==='Variable'&&x.id==='vout'&&x.widget==='anydataDef'))&&x.type==='Reading'&&Number(x.global)===0&&Number(x.needSave)===0;}
function extraValid(x,items){
 const template=items.find(t=>isTestTemplate(t)&&x.id===t.id+'0'&&x.subtype===t.subtype);
 if(!template)return false;
 const expected=clone(template);delete expected.num;delete expected.name;delete expected.show;expected.id=x.id;
 return equal(x,expected);
}
function checkModel(m){
 validateVirtualButton(m);const config=cleanConfig(m.config);
 if(![3,4].includes(config.length)||Object.entries(allowedModules).some(([id,subtype])=>!config.some(x=>x.id===id&&x.subtype===subtype&&Number(x.global)===0))||config.some(x=>!isTestBase(x.id)&&!extraValid(x,m.items)))fail('Допустимы три исходных элемента и не более одного тестового VButton или Variable с параметрами каталога.');
 if(!m.scenario.length)fail('Пустой файл сценария не поддерживается в испытании.');
}
function sameSocket(t,ws){if(!t.readOnly||!t.allowEspConfigTest||t.closed||!ws||t.socket!==ws||ws.readyState!==1||t.authSocket!==ws)fail('Требуется авторизация на том же WebSocket.');}
async function snapshot(t,files,ws){
 sameSocket(t,ws);const model=await t.loadConfig();sameSocket(t,ws);const {layout}=await t.request('/',['layout']);sameSocket(t,ws);checkModel(model);
 const backup=makeBackup(model,layout);
 for(const [name,expected] of Object.entries(backup.files)){const raw=dec.decode(await files.read('/'+name));sameSocket(t,ws);if(typeof expected==='string'?raw!==expected:!equal(JSON.parse(raw),expected))fail('HTTP и WebSocket не совпадают: '+name);}
 assertUnchanged(baseline(model),await t.loadConfig());sameSocket(t,ws);const again=await t.request('/',['layout']);sameSocket(t,ws);if(!equal(layout,again.layout))fail('Layout изменился во время чтения.');
 return {model,layout,backup};
}
export function candidateFor(current,layout,draft){
 checkModel(current);const config=cleanConfig(draft.config);
 if(draft.scenario!==current.scenario){
  if(!equal(config,current.config))fail('Сценарий и состав элементов изменяйте отдельно.');
  if(!((isBlankScenario(current.scenario)&&isTestScenario(draft.scenario))||(isTestScenario(current.scenario)&&isBlankScenario(draft.scenario)&&draft.scenario.length>0)))fail('Разрешено установить тестовый сценарий или восстановить непустой пробельный файл.');
  checkModel({...current,config,scenario:draft.scenario});
  if(!equal(makeLayout(current.config,current.widgets,current.settings,layout),layout))fail('Исходный layout не совпадает с генератором.');
  if(enc.encode(message('/oiranecs',draft.scenario)).length>4096)fail('Пакет превышает испытательный лимит 4096 Б.');
  return {config,layout:clone(layout),scenario:draft.scenario,action:'scenario',summary:isTestScenario(draft.scenario)?'Установка тестового сценария vbtn34 → vout43':'Удаление тестового сценария'};
 }
 if(!isBlankScenario(current.scenario))fail('Сначала удалите тестовый сценарий; затем изменяйте элементы.');
 checkModel({...current,config});
 const old=current.config.find(x=>x.id===TEST_BUTTON),next=config.find(x=>x.id===TEST_BUTTON);
 if(typeof next?.descr!=='string'||!next.descr.trim()||enc.encode(next.descr).length>96||/[\u0000-\u001f]/.test(next.descr))fail('Название кнопки: от 1 до 96 байт UTF-8, без управляющих символов.');
 const oldBase=current.config.filter(x=>isTestBase(x.id)),newBase=config.filter(x=>isTestBase(x.id));
 const allowed=clone(oldBase);allowed.find(x=>x.id===TEST_BUTTON).descr=next.descr;
 if(!equal(newBase,allowed))fail('Исходные элементы менять нельзя, кроме названия vbtn34.');
 const oldExtra=current.config.find(x=>!isTestBase(x.id)),newExtra=config.find(x=>!isTestBase(x.id));
 let action,summary;
 if(!oldExtra&&newExtra){action='add';summary='Добавление '+newExtra.id+' ('+newExtra.subtype+')';}
 else if(oldExtra&&!newExtra){action='remove';summary='Удаление '+oldExtra.id+' ('+oldExtra.subtype+')';}
 else if(equal(oldExtra,newExtra)&&next.descr!==old.descr){action='rename';summary='Название: '+old.descr+' → '+next.descr;}
 else fail('Разрешено одно изменение: добавить или удалить тестовый элемент либо переименовать vbtn34.');
 if(action!=='rename'&&next.descr!==old.descr)fail('Добавление/удаление и переименование выполняются отдельно.');
 if(!equal(makeLayout(current.config,current.widgets,current.settings,layout),layout))fail('Исходный layout не совпадает с генератором.');
 const generated=makeLayout(config,current.widgets,current.settings,layout);
 for(const [cmd,data] of [['/gifnoc',config],['/tuoyal',generated],['/oiranecs',current.scenario]])if(enc.encode(message(cmd,data)).length>4096)fail('Пакет превышает испытательный лимит 4096 Б.');
 return {config,layout:generated,scenario:current.scenario,oldName:old.descr,newName:next.descr,action,summary};
}
// Restore only a complete backup from the same device, under the existing
// bounded write policy. A backup is not trusted merely because it is JSON.
export const MAX_RESTORE_BYTES=1024*1024;
export function parseEspBackup(raw){
 if(typeof raw!=='string'||enc.encode(raw).length>MAX_RESTORE_BYTES)fail('Резервная копия превышает 1 МиБ.');
 const b=JSON.parse(raw);const names=['config.json','layout.json','scenario.txt','items.json','widgets.json'];
 if(!b||b.schema!==1||b.format!=='iotmanager-config-backup'||!b.device||typeof b.device.id!=='string'||typeof b.device.mqttPrefix!=='string'||!b.files||Object.keys(b.files).length!==names.length||names.some(n=>!Object.hasOwn(b.files,n)))fail('Нужна полная резервная копия iotmanager-config-backup (schema 1).');
 for(const n of names.filter(n=>n!=='scenario.txt'))if(!Array.isArray(b.files[n]))fail('Неверный формат '+n);
 if(typeof b.files['scenario.txt']!=='string'||!b.files['scenario.txt'].length)fail('Недопустимый файл сценария.');
 return clone(b);
}
export function restoreCandidate(current,layout,source){
 const b=parseEspBackup(JSON.stringify(source)),f=b.files;
 if(!equal(b.device,baseline(current).identity))fail('Резервная копия принадлежит другому устройству или MQTT-префиксу.');
 if(!equal(f['items.json'],current.items)||!equal(f['widgets.json'],current.widgets))fail('Каталоги устройства изменились; восстановление отменено.');
 const draft={config:f['config.json'],scenario:f['scenario.txt']};
 if(!equal(cleanConfig(draft.config),draft.config))fail('Резервная копия содержит служебные поля редактора.');
 if(equal(draft.config,current.config)&&draft.scenario===current.scenario&&equal(f['layout.json'],layout))fail('Устройство уже соответствует резервной копии. Запись не требуется.');
 const candidate=candidateFor(current,layout,draft);
 if(!equal(candidate.layout,f['layout.json']))fail('Сохранённый layout не соответствует допустимой генерации. Восстановление отменено.');
 return {...candidate,summary:'Восстановление из копии: '+candidate.summary};
}
export async function prepareEspRestore(t,files,previous,previousLayout,source){
 if(t.busy||t.pending||t.buttonTestBusy)fail('Другой запрос выполняется.');if(!previous||!Array.isArray(previousLayout))fail('Перечитайте конфигурацию.');t.busy=true;
 try{const ws=t.socket;const current=await snapshot(t,files,ws);assertUnchanged(previous,current.model);if(!equal(previousLayout,current.layout))fail('Layout изменился после открытия редактора.');
 const restoreSource=clone(source);const candidate=restoreCandidate(current.model,current.layout,restoreSource);
 return {before:baseline(current.model),beforeLayout:clone(current.layout),backup:current.backup,candidate,restoreSource};}finally{t.busy=false}
}
export async function prepareEspConfig(t,files,previous,previousLayout,draft){
 if(t.busy||t.pending||t.buttonTestBusy)fail('Другой запрос выполняется.');if(!previous||!Array.isArray(previousLayout))fail('Перечитайте конфигурацию.');t.busy=true;
 try{const ws=t.socket;const current=await snapshot(t,files,ws);assertUnchanged(previous,current.model);if(!equal(previousLayout,current.layout))fail('Layout изменился после открытия редактора.');
 const candidate=candidateFor(current.model,current.layout,draft);return {before:baseline(current.model),beforeLayout:clone(current.layout),backup:current.backup,candidate};}finally{t.busy=false}
}
export async function commitEspConfig(t,files,plan,draft){
 if(t.busy||t.pending||t.buttonTestBusy||!plan)fail('Нет подготовленной записи или выполняется другой запрос.');t.busy=true;let stage='preflight',attempted=false;
 const progress=data=>t.emit({header:'saveProgress',data});
 try{const ws=t.socket;const current=await snapshot(t,files,ws);assertUnchanged(plan.before,current.model);if(!equal(plan.beforeLayout,current.layout))fail('Layout изменился после резервного копирования.');
 const candidate=plan.restoreSource?restoreCandidate(current.model,current.layout,plan.restoreSource):candidateFor(current.model,current.layout,draft);if(!equal(candidate,plan.candidate))fail('Черновик изменился после подготовки.');
 const send=(cmd,data)=>{sameSocket(t,ws);if(t.pending||t.authWait)fail('Другой запрос выполняется.');stage=cmd;attempted=true;const wire=message(cmd,data);trace('command',{cmd,bytes:enc.encode(wire).length});ws.send(wire);};
 if(candidate.action!=='scenario'){
 progress('Запись config.json и контрольное чтение…');send('/gifnoc',candidate.config);
 const read1=await t.loadConfig();sameSocket(t,ws);if(!equal(read1.config,candidate.config)||read1.scenario!==current.model.scenario||!equal(baseline({...read1,config:current.model.config}),baseline(current.model)))fail('config.json не подтверждён.');
 if(!equal(JSON.parse(dec.decode(await files.read('/config.json'))),candidate.config))fail('HTTP: config.json не подтверждён.');sameSocket(t,ws);
 progress('Запись layout.json и контрольное чтение…');send('/tuoyal',candidate.layout);
 const read2=await t.request('/',['layout']);sameSocket(t,ws);if(!equal(read2.layout,candidate.layout))fail('layout.json не подтверждён.');
 if(!equal(JSON.parse(dec.decode(await files.read('/layout.json'))),candidate.layout))fail('HTTP: layout.json не подтверждён.');sameSocket(t,ws);
 }
 progress('Повторное применение конфигурации штатной командой сценария…');send('/oiranecs',candidate.scenario);
 stage='verify';const actual=await snapshot(t,files,ws);if(!equal(actual.model.config,candidate.config)||actual.model.scenario!==candidate.scenario||!equal(actual.layout,candidate.layout)||!equal(baseline({...actual.model,config:current.model.config,scenario:current.model.scenario}),baseline(current.model)))fail('Итоговое чтение не совпало.');
 trace('esp_save_result',{kind:'verified'});return {model:actual.model,layout:actual.layout};
 }catch(e){trace('esp_save_result',{kind:attempted?'unknown':'blocked'});if(attempted){const error=Error('Запись могла быть частичной (этап '+stage+'). Автоматического повтора и отката нет. Сохраните резервную копию, перечитайте устройство и проверьте диагностику.');error.partial=true;throw error;}throw e;}finally{t.busy=false}
}

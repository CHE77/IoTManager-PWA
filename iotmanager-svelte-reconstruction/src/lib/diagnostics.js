import {protocolError} from './protocol.js';
import {canonical,clone,validateConfig} from './config.js';
import {inspectLayout} from './layoutComparison.js';
const fields=['id','mqttPrefix'];
export function identity(settings){return Object.fromEntries(fields.map(k=>[k,settings?.[k]]))}
export function baseline(model){return clone({config:model.config,scenario:model.scenario,items:model.items,widgets:model.widgets,identity:identity(model.settings)})}
export function assertUnchanged(previous,current){if(canonical(previous)!==canonical(baseline(current)))throw Error('Конфигурация, каталог модулей/виджетов или идентификатор изменились с момента чтения. Экспортируйте свои правки и перечитайте устройство. Запись отменена.');}
export function makeBackup(model,layout){validateConfig(model.config);if(typeof model.scenario!=='string'||!Array.isArray(layout)||!Array.isArray(model.items)||!Array.isArray(model.widgets))throw Error('Неполный снимок конфигурации');return clone({schema:1,format:'iotmanager-config-backup',createdAt:new Date().toISOString(),device:identity(model.settings),files:{'config.json':model.config,'layout.json':layout,'scenario.txt':model.scenario,'items.json':model.items,'widgets.json':model.widgets}})}
const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
export async function inspectDevice(transport,files){
 const checks=[];let snapshot=null,filesMatch=false,stable=false,comparison=null;const report=(name,ok,detail)=>checks.push({name,ok,detail});
 async function check(name,fn){try{const detail=await fn();report(name,true,detail);return true}catch(e){report(name,false,e?.diagnostic||'Ошибка или несовпадение; проверьте соединение и авторизацию.');return false}}
 let model,layout,wsInterrupted=false;
 async function wsCheck(name,fn){if(wsInterrupted){report(name,false,'Пропущено: предыдущая проверка потеряла WebSocket. Повторите после восстановления связи.');return false}const ok=await check(name,fn);if(!ok&&transport.readOnly&&transport.socket&&transport.socket.readyState!==1)wsInterrupted=true;return ok}
 await wsCheck('WebSocket /config',async()=>{model=await transport.loadConfig();try{validateConfig(model.config)}catch{throw protocolError('config: неподдерживаемая структура элементов');}if(typeof model.scenario!=='string')throw protocolError('scenar: ожидался текст');if(!Array.isArray(model.items))throw protocolError('itemsj: ожидался массив');if(!Array.isArray(model.widgets))throw protocolError('widget: ожидался массив');return `${model.config.length} элементов, ${model.widgets.length} шаблонов виджетов`});
 await wsCheck('WebSocket /layout и /params',async()=>{const d=await transport.loadDashboard();if(!Array.isArray(d.layout)||!d.params||typeof d.params!=='object'||Array.isArray(d.params))throw Error();layout=d.layout;return `${layout.length} виджетов, ${Object.keys(d.params).length} значений`});
 await wsCheck('WebSocket /system',async()=>{const d=await transport.loadSystem();if(!d.errors||typeof d.errors!=='object'||Array.isArray(d.errors)||!d.settin||typeof d.settin!=='object'||Array.isArray(d.settin))throw protocolError('errors/settin: ожидались JSON-объекты');if(typeof d.errors.rst==='undefined')return 'Пакеты получены; поле rst отсутствует';return 'Системные данные получены'});
 if(transport.readOnly)await wsCheck('WebSocket /list (settin)',async()=>{const d=await transport.request('/list',['settin']);if(!d.settin||typeof d.settin!=='object'||Array.isArray(d.settin))throw protocolError('settin: ожидался объект');return 'Настройки получены'});
 await check('HTTP /list',async()=>`${(await files.list('/')).length} записей в корне LittleFS`);
 if(model&&layout){try{snapshot=makeBackup(model,layout)}catch{} }
 if(snapshot){filesMatch=true;for(const [name,expected] of Object.entries(snapshot.files)){if(!await check(`HTTP ↔ WS: ${name}`,async()=>{const bytes=await files.read('/'+name);const raw=text.decode(bytes);const equal=typeof expected==='string'?raw===expected:canonical(JSON.parse(raw))===canonical(expected);if(!equal)throw Error();return `${bytes.length} Б, совпадает`}))filesMatch=false;}
 const generation=inspectLayout(model,layout);report('Генерация layout из config',generation.ok,generation.detail);if(generation.summary)checks.at(-1).comparison=generation.summary;comparison={schema:1,format:'iotmanager-layout-comparison',summary:generation.summary,generated:generation.generated,saved:clone(layout)};
 stable=await check('Повторное чтение /config и layout',async()=>{assertUnchanged(baseline(model),await transport.loadConfig());const d=await transport.request('/',['layout']);if(canonical(d.layout)!==canonical(layout))throw Error();return 'Конфигурация не изменилась во время диагностики'});
 }else report('Сравнение файлов и создание копии',false,'Недостаточно данных WebSocket');
 const result={schema:1,createdAt:new Date().toISOString(),checks,ok:checks.every(c=>c.ok)};
 return {report:result,backup:filesMatch&&stable?snapshot:null,layoutComparison:filesMatch&&stable?comparison:null};
}

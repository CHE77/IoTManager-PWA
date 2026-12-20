import {canonical,cleanConfig,clone,makeLayout} from './config.js';
import {baseline,identity} from './diagnostics.js';
import {compareLayouts} from './layoutComparison.js';
import {message} from './protocol.js';

// Web Lab's WebSocket limit, including the command, snapshots and transaction ID.
export const labFrameLimit=2*1024*1024;
const bytes=value=>new TextEncoder().encode(value).length;
const same=(a,b)=>canonical(a)===canonical(b);
const kind=v=>v===null?'null':Array.isArray(v)?'array':typeof v;
export const newDraft=source=>({config:clone(source.config),scenario:source.scenario});

export async function readLabSnapshot(transport){
 const {revision}=await transport.txInfo();
 const model=await transport.loadConfig();
 const {layout}=await transport.request('/',['layout']);
 const end=await transport.txInfo();
 if(!Number.isSafeInteger(revision)||revision<0||end.revision!==revision)
  throw Error('Ревизия изменилась во время чтения. Перечитайте конфигурацию.');
 if(![layout,model.items,model.widgets,model.config].every(Array.isArray)||typeof model.scenario!=='string')
  throw Error('Не получен полный снимок конфигурации.');
 return {...model,settings:identity(model.settings),layout,revision};
}

export function modifierValue(old,text){
 if(typeof old==='string')return text;
 let value;
 try{value=JSON.parse(text)}catch{throw Error('Проверьте формат JSON')}
 if(kind(old)!==kind(value)||typeof value==='number'&&!Number.isFinite(value))
  throw Error('Сохраните исходный тип значения');
 return value;
}

function validateRows(source,config){
 const ids=new Set(config.map(x=>x.id));
 const originals=new Map(source.config.map(x=>[x.id,x]));
 for(const [index,row] of config.entries()){
  const fail=reason=>{throw Error('Строка '+(index+1)+' · '+reason)};
  const templates=source.items.filter(t=>t.subtype===row.subtype&&t.id&&
   (!t.type||row.type===t.type)&&(!row.moduleName||row.moduleName===t.moduleName));
  if(!templates.length)fail('Модуль или его тип отсутствует в каталоге устройства.');
  const old=originals.get(row.id);
  if(/[\u0000-\u001f\u007f]/.test(row.id))fail('Недопустимый ID.');
  for(const key of ['page','descr','widget']){
   if(Object.hasOwn(row,key)&&typeof row[key]!=='string')fail('Ожидается текстовое поле «'+key+'».');
  }
  for(const [key,value] of Object.entries(row)){
   if(old&&old.subtype===row.subtype&&Object.hasOwn(old,key)&&same(old[key],value))continue;
   const allowed=templates.filter(t=>Object.hasOwn(t,key));
   if(allowed.length&&!allowed.some(t=>kind(t[key])===kind(value)))fail('Тип параметра «'+key+'» не совпадает с каталогом.');
  }
  if(row.widget&&row.widget!=='nil'){
   const matches=source.widgets.filter(w=>w.name===row.widget);
   if(matches.length!==1||typeof matches[0].widget!=='string'||!matches[0].widget||matches[0].widget==='nil')
    fail('Виджет отсутствует или неоднозначен в каталоге.');
   if(matches[0].widget==='chart'&&matches[0].type!=='bar'&&ids.has(row.id+'-date'))
    fail('Совпадают адреса поля даты графика и другого элемента.');
  }
  if(row.subtype==='Loging'&&Object.hasOwn(row,'logid')&&(!ids.has(row.logid)||row.id===row.logid))
   fail('Укажите другой существующий элемент в logid.');
 }
}

// Keep extensions on an unambiguous, unchanged widget binding. Rebuilding
// a different widget must never inherit a previous template's parameters.
function labLayout(source,config){
 const old=new Map();
 for(const row of source.layout){
  if(!row?.topic||old.has(row.topic))throw Error('Неоднозначная привязка в исходной раскладке.');
  old.set(row.topic,row);
 }
 const rows=config.map(x=>({page:'',descr:'',series1:'',series2:'',series3:'',...x}));
 const layout=makeLayout(rows.filter(x=>x.widget),source.widgets,source.settings,source.layout);
 const seen=new Set();
 return layout.map(row=>{
  if(seen.has(row.topic))throw Error('Совпадают адреса виджетов. Проверьте ID и поля даты графиков.');
  seen.add(row.topic);
  const previous=old.get(row.topic);
  if(!previous||previous.name!==row.name||previous.widget!==row.widget)return row;
  const metadata=clone(previous);
  delete metadata.w;
  return {...metadata,...row};
 });
}

const labels={order:'Порядок',subtype:'Модуль',type:'Тип',widget:'Виджет',descr:'Название',page:'Вкладка'};
function diffRows(before,after){
 const old=new Map(before.map(row=>[row.id,row]));
 const changes=[];
 for(const row of after){
  const prior=old.get(row.id);
  old.delete(row.id);
  const fields=[];
  let modifiers=0;
  for(const key of new Set([...Object.keys(prior||{}),...Object.keys(row)])){
   if(key==='id'||(prior&&Object.hasOwn(prior,key)===Object.hasOwn(row,key)&&same(prior[key],row[key])))continue;
   if(Object.hasOwn(labels,key))fields.push({label:labels[key],before:prior?.[key],after:row[key]});
   else modifiers++;
  }
  if(!prior||fields.length||modifiers)changes.push({id:row.id,action:prior?'Изменён':'Добавлен',fields,modifiers});
 }
 for(const row of old.values())changes.push({id:row.id,action:'Удалён',fields:[{label:'Модуль',before:row.subtype}],modifiers:0});
 return changes;
}

export function preparePayload(source,candidate,id){
 return {id,expectedRevision:source.revision,baseline:baseline(source),expectedLayout:source.layout,
  config:candidate.config,layout:candidate.layout,scenario:candidate.scenario};
}

function draftLayout(source,draft){
 if(!Number.isSafeInteger(source.revision)||source.revision<0||!Array.isArray(source.layout))
  throw Error('Для записи необходим исходный снимок с ревизией.');
 if(typeof draft.scenario!=='string')throw Error('Сценарий должен быть текстом.');
 const config=cleanConfig(draft.config),scenario=draft.scenario;
 const previous=cleanConfig(source.config);
 validateRows(source,config);
 // Older Web Lab versions omitted all weights and sorted by description.
 const legacy=!source.layout.some(row=>Object.hasOwn(row,'w'))&&previous.some(row=>Object.hasOwn(row,'order'));
 if(!same(labLayout(source,previous),source.layout)&&
    !(legacy&&same(labLayout(source,previous.map(({order,...row})=>row)),source.layout)))
  throw Error('Исходная раскладка отличается от каталога. Автоматическая перезапись отменена.');
 const layout=labLayout(source,config);
 return {config,scenario,layout,previous};
}

// Only the presentation fields needed by an empty, disconnected Widget.
// Never pass the live topic, status, send payload, options or extension bag.
export function previewPanel(config,layout){
 const ids=new Set(config.filter(item=>item.widget&&item.widget!=='nil').map(item=>item.id));
 const dates=new Map(layout.filter(w=>w.widget==='chart'&&w.type!=='bar').map(w=>[w.topic+'-date',w.topic.split('/').pop()]));
 const pages=new Map();
 for(const row of layout){
  const id=row.topic.split('/').pop();
  const page=row.page||'Без вкладки';
  if(!pages.has(page))pages.set(page,[]);
  const widget={topic:id};
  for(const key of ['widget','name','descr','label','type','after','min','max','k','semicircle']){
   if(['string','number','boolean'].includes(typeof row[key]))widget[key]=row[key];
  }
  // A chart date is the only generated control without its own config ID.
  const date=dates.has(row.topic);
  if(date?ids.has(id)||row.type!=='date':!ids.has(id))throw Error('Неоднозначная привязка виджета.');
  pages.get(page).push({id:date?dates.get(row.topic):id,date,widget});
 }
 return {pages:[...pages.keys()].sort().map(name=>({name,rows:pages.get(name)})),
  count:layout.length,hidden:config.filter(item=>!item.widget||item.widget==='nil').map(item=>item.id)};
}

export function previewDraft(source,draft){
 const {config,layout,previous}=draftLayout(source,draft);
 const panel=previewPanel(config,layout),original=previewPanel(previous,source.layout);
 return {draft:panel,original:same(panel,original)?null:original};
}

export function reviewDraft(source,draft){
 const {config,scenario,layout,previous}=draftLayout(source,draft);
 if(same(previous,config)&&source.scenario===scenario)throw Error('Изменений нет. Запись не требуется.');
 const candidate={config,scenario,layout};
 const length=bytes(message('/txprepare',preparePayload(source,candidate,'0'.repeat(36))));
 if(length>labFrameLimit)throw Error('Снимок и изменения превышают лимит Web Lab в 2 МиБ.');
 const now=new Set(config.map(row=>row.id)),prior=new Set(previous.map(row=>row.id));
 const reordered=!same(previous.map(x=>x.id).filter(id=>now.has(id)),config.map(x=>x.id).filter(id=>prior.has(id)));
 return {...candidate,revision:source.revision,length,reordered,changes:diffRows(previous,config),
  scenarioChanged:scenario!==source.scenario,oldSize:bytes(source.scenario),newSize:bytes(scenario),
  widgets:compareLayouts(layout,source.layout)};
}

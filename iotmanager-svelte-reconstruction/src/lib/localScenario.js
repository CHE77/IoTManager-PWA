import {isScenarioEvent,scanScenario} from './scenarioDiagnostics.js';
import {displayTab} from './displayOrder.js';

export const maxScenarioBytes=512*1024;

// Offsets must match the textarea. Do not pass the controller
// configuration, string literals or source lines to the reference list.
export async function readLocalScenario(file,rows){
 if(file.size>maxScenarioBytes)throw Error('Файл больше 512 КБ.');
 let text,original;
 try{
  original=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
  text=original.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  if(text.includes('\0'))throw Error();
 }catch{throw Error('Выберите текстовый файл сценария в кодировке UTF-8.')}
 return {...inspectScenario(text,rows),original};
}

export function inspectScenario(text,rows){
 if(text.includes('\0'))throw Error('Удалите нулевой символ из текста.');
 if(text.length>maxScenarioBytes||new TextEncoder().encode(text).length>maxScenarioBytes)
  throw Error('Сценарий больше 512 КБ.');
 const elements=new Map(rows.map(row=>[row.id,row]));
 const groups=new Map();
 const counts={local:0,unknown:0,event:0};
 const scan=scanScenario(text,({raw:id,start,end,line})=>{
  let group=groups.get(id);
  if(!group){
   const row=elements.get(id);
   const kind=row?'local':isScenarioEvent(id)?'event':'unknown';
   group={id,kind,hits:[]};
   if(row){
    group.label=row.label;
    group.page=displayTab(row);
    group.subtype=row.subtype;
    group.hidden=!row.widget;
   }
   groups.set(id,group);
   counts[kind]++;
  }
  group.hits.push({line,start,end});
 });
 const priority={unknown:0,local:1,event:2};
 const entries=[...groups.values()].sort((a,b)=>priority[a.kind]-priority[b.kind]);
 return {text,...scan,entries,counts};
}

export function filterReferences(entries,kind,query){
 const term=query.trim().toLowerCase();
 return entries.filter(row=>(kind==='all'||row.kind===kind)&&
  (!term||[row.id,row.label,row.page,row.subtype].some(value=>value?.toLowerCase().includes(term))));
}

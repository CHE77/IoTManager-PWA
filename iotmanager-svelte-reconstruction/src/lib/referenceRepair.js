import {validateConfig} from './config.js';
import {labFrameLimit} from './configDraft.js';
import {canRenameReference,scanScenario} from './scenarioDiagnostics.js';

// The editor replaces rows on input. Snapshot only binding fields and script
// text so a confirmation can never be replayed against different references.
export function planRepairs({config,scenario},originalIds,rowKeys){
 validateConfig(config);
 const bindings=config.map(({id,subtype,logid})=>({id,subtype,logid}));
 const current=new Set(config.map(row=>row.id));
 const previous=new Set(originalIds.values());
 if(previous.size!==originalIds.size||rowKeys.length!==config.length||new Set(rowKeys).size!==rowKeys.length)
  throw Error('Не удалось однозначно сопоставить строки черновика.');
 const changes=new Map(),skipped=[];
 for(const [i,{id:to}] of config.entries()){
  const key=rowKeys[i],from=originalIds.get(key);
  if(!from||from===to)continue;
  // Reject swaps, chains, reused IDs and names with special parser semantics.
  if(current.has(from)||previous.has(to)||!canRenameReference(from)||!canRenameReference(to)){
   skipped.push({from,to});
   continue;
  }
  changes.set(from,{from,to,key,lines:[],count:0,loggers:[]});
 }
 const offsets=[];
 const scan=scanScenario(scenario,({raw,start,line})=>{
  const change=changes.get(raw);
  if(!change)return;
  offsets.push({start,change});
  change.count++;
  if(change.lines.at(-1)!==line)change.lines.push(line);
 });
 // No partial edit if any expression was skipped or parsing stopped.
 if(scan.issues.length){
  const first=scan.issues[0];
  throw Error('Сначала проверьте сценарий. Строка '+first.line+' · '+first.message);
 }
 for(const row of config){
  if(row.subtype!=='Loging')continue;
  const change=changes.get(row.logid);
  if(change&&row.id!==change.to)change.loggers.push(row.id);
 }
 const groups=[...changes.values()].filter(c=>c.count||c.loggers.length);
 function apply(draft,selected){
  if(draft.scenario!==scenario||draft.config.length!==bindings.length||bindings.some((b,i)=>{
   const row=draft.config[i];
   return row.id!==b.id||row.subtype!==b.subtype||row.logid!==b.logid;
  }))throw Error('Черновик изменился. Проверьте замены заново.');
  const chosen=groups.filter(c=>selected.includes(c.from));
  if(!chosen.length)throw Error('Выберите хотя бы одну замену.');
  const accepted=new Set(chosen);
  let size=new TextEncoder().encode(scenario).length;
  for(const c of chosen)size+=(c.to.length-c.from.length)*c.count;
  if(size>labFrameLimit)throw Error('После замены сценарий превысит лимит Web Lab в 2 МиБ.');
  const pieces=[];
  let pos=0;
  for(const {start,change} of offsets){
   if(!accepted.has(change))continue;
   pieces.push(scenario.slice(pos,start),change.to);
   pos=start+change.from.length;
  }
  pieces.push(scenario.slice(pos));
  const config=draft.config.map(row=>{
   const c=changes.get(row.logid);
   return row.subtype==='Loging'&&accepted.has(c)&&row.id!==c.to?{...row,logid:c.to}:row;
  });
  // A later rename starts from the last explicitly accepted spelling.
  const ids=new Map(originalIds);
  for(const c of chosen)ids.set(c.key,c.to);
  return {draft:{...draft,config,scenario:pieces.join('')},ids,
   count:chosen.reduce((sum,c)=>sum+c.count+c.loggers.length,0)};
 }
 return {groups,skipped,apply};
}

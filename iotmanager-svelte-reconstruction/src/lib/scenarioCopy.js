import {canRenameReference,scanScenario} from './scenarioDiagnostics.js';
import {maxScenarioBytes} from './localScenario.js';

export function scenarioTargets(rows){
 const ids=new Map();
 for(const row of rows){
  if(canRenameReference(row.id))ids.set(row.id,ids.has(row.id)?null:row);
 }
 return [...ids.values()].filter(Boolean);
}

export function planScenarioCopy(report,rows,replacements){
 if(!report.complete||report.issues.length)throw Error('Сначала исправьте ошибки разбора сценария.');
 if(!replacements.size)throw Error('Выберите замену.');
 const targets=new Set(scenarioTargets(rows).map(row=>row.id));
 const entries=new Map(report.entries.map(group=>[group.id,group]));
 let expected=0,bytes=new TextEncoder().encode(report.original).length;
 for(const [from,to] of replacements){
  const hits=entries.get(from)?.hits.length;
  if(!hits||!canRenameReference(from)||!targets.has(to)||from===to)
   throw Error('Проверьте исходный и новый ID. Новый ID должен быть уникальным на ESP.');
  expected+=hits;
  // Both IDs are restricted to ASCII. Bound expansion before allocating the copy.
  bytes+=hits*(to.length-from.length);
 }
 if(bytes>maxScenarioBytes)throw Error('После замены размер файла превысит 512 КБ.');

 // Textarea offsets omit the BOM and normalize CRLF. Scan the original once
 // so that chained substitutions never rewrite newly inserted identifiers.
 const bom=report.original.startsWith('\uFEFF')?'\uFEFF':'';
 const raw=report.original.slice(bom.length);
 const parts=[bom],lines=new Set();
 let pos=0,count=0;
 const scan=scanScenario(raw,token=>{
  const to=replacements.get(token.raw);
  if(to===undefined)return;
  parts.push(raw.slice(pos,token.start),to);
  pos=token.end;
  lines.add(token.line);
  count++;
 });
 if(!scan.complete||scan.issues.length||count!==expected)throw Error('Не удалось проверить все замены.');
 parts.push(raw.slice(pos));
 const text=parts.join('');
 const before=report.text.split('\n'),after=text.slice(bom.length).split(/\r\n?|\n/);
 const changes=[...lines].map(line=>({line,before:before[line-1],after:after[line-1]}));
 const seen=new Set(),merged=new Set();
 for(const {id} of report.entries){
  const target=replacements.get(id)??id;
  if(seen.has(target))merged.add(target);
  seen.add(target);
 }
 return {text,count,changes,merged:[...merged]};
}

// Static subset of src/classes/IoTScenario.cpp. No evaluation or I/O.
// Diagnostics use textarea offsets. Repairs scan the original line endings.
const events=new Set(['onInit','onStart','onWifi']);
export const isScenarioEvent=id=>events.has(id);
const binary=new Set([':=','=','+=','-=','*=','/=','|','&','==','!=','<=','>=','<','>','+','-','/','*']);
const keywords=new Set(['if','then','else']);
const identifier=/^[A-Za-z_][A-Za-z_0-9]*$/;
const maxIssues=40;
export const canRenameReference=id=>typeof id==='string'&&identifier.test(id)&&
 !keywords.has(id)&&!events.has(id)&&id!=='exit';

function* tokens(text){
 const pattern=/[\t\v\f ;]+|\r\n?|\n|#[^\r\n]*|[A-Za-z_][A-Za-z_0-9]*|[0-9][0-9.]*|==|:=|!=|<=|>=|\+\+|--|\+=|-=|\*=|\/=|./gsy;
 let line=1;
 while(pattern.lastIndex<text.length){
  const start=pattern.lastIndex;
  const raw=pattern.exec(text)[0];
  if(raw[0]==='#')continue;
  if(raw[0]==='\n'||raw[0]==='\r'){line++;continue}
  if(/^[\t\v\f ;]/.test(raw))continue;
  let kind=raw;
  const at={line,start,end:pattern.lastIndex};
  if(raw==='"'){
   // Skip literal contents without copying them into diagnostics.
   let i=at.end,closed=false;
   while(i<text.length){
    let c=text[i++];
    if(c==='"'){closed=true;break}
    if(c==='\\'&&i<text.length)c=text[i++];
    if(c==='\n'||(c==='\r'&&text[i]!=='\n'))line++;
   }
   pattern.lastIndex=i;
   kind=closed?'string':'unclosed';
  }else if(identifier.test(raw)&&!keywords.has(raw))kind='id';
  else if(/^[0-9]/.test(raw))kind='number';
  yield {kind,raw,...at};
 }
 yield {kind:'eof',line,start:text.length,end:text.length};
}

// originalIds is keyed by editor row identity. Imports have new keys,
// so a removed item and an unrelated addition never imply a rename.
export function checkScenario(draft,sourceConfig=[],originalIds=new Map(),rowKeys=[]){
 const text=draft.scenario.replace(/\r\n?/g,'\n');
 const ids=new Map(),renamed=new Map(),reassigned=new Set();
 const previous=new Set(sourceConfig.map(row=>row.id));
 const tracked=new Set(originalIds.values());
 for(const [i,row] of draft.config.entries()){
  const old=originalIds.get(rowKeys[i]);
  if(old&&old!==row.id)renamed.set(old,row.id);
  if(tracked.has(row.id)&&old!==row.id)reassigned.add(row.id);
  ids.set(row.id,(ids.get(row.id)||0)+1);
 }
 return scanScenario(text,(t,report)=>{
  const id=t.raw,count=ids.get(id),replacement=renamed.get(id);
  if(count>1)report(t,'Несколько элементов с ID «'+id+'».');
  else if(replacement&&identifier.test(replacement)&&!keywords.has(replacement))
   report(t,'ID «'+id+'» изменён на «'+replacement+'».'+(count?' Старый ID теперь у другого элемента.':''));
  else if(reassigned.has(id))report(t,'ID «'+id+'» теперь у другого элемента.');
  else if(!count&&!events.has(id)){
   if(renamed.has(id))report(t,'ID «'+id+'» изменён. Новый ID нельзя использовать в сценарии.');
   else if(previous.has(id)||tracked.has(id))report(t,'В черновике больше нет элемента «'+id+'».');
   else report(t,'ID «'+id+'» не найден в черновике. Проверьте сетевые элементы.');
  }
 });
}

export function scanScenario(text,visit){
 const issues=[];
 let references=0,rules=0,complete=true;
 const stream=tokens(text);
 let token=stream.next().value;
 const stop=Symbol();
 function report({line,start,end},message){
  issues.push({line,start,end,message});
  if(issues.length>=maxIssues)throw stop;
 }
 function fail(message){
  report(token,token.kind==='unclosed'?'Закройте двойную кавычку.':message);
  throw stop;
 }
 function next(){
  const last=token;
  token=stream.next().value;
  return last;
 }
 function expect(kind,message){
  if(token.kind!==kind)fail(message);
  return next();
 }
 function reference(t){
  references++;
  visit(t,report);
 }
 function primary(depth){
  if(depth>96)fail('Слишком глубокая вложенность для локальной проверки.');
  if(token.kind==='if'){
   next();
   expression(depth+1);
   expect('then','После условия ожидается then.');
   expression(depth+1);
   if(token.kind==='else'){next();expression(depth+1)}
  }else if(token.kind==='{'){
   next();
   while(token.kind!=='}'){
    if(token.kind==='eof')fail('Закройте блок символом }.');
    expression(depth+1);
   }
   next();
  }else if(token.kind==='('){
   next();expression(depth+1);expect(')','Закройте круглую скобку.');
  }else if(token.kind==='!'||token.kind==='-'){
   next();primary(depth+1);
  }else if(token.kind==='string'||token.kind==='number'){
   next();
  }else if(token.kind==='id'){
   const name=next();
   let method;
   if(token.kind==='.'){
    next();method=expect('id','Укажите команду после точки.').raw;
   }
   if(token.kind!=='('){
    reference(name);
    if(token.kind==='++'||token.kind==='--')next();
    return;
   }
   // Bare calls use the system dispatcher. The special exit operation
   // also bypasses item lookup. Arguments can still contain references.
   if(method&&method!=='exit'&&name.raw!=='exit')reference(name);
   next();
   if(token.kind!==')'){
    expression(depth+1);
    while(token.kind===','){next();expression(depth+1)}
   }
   expect(')','В списке аргументов ожидается запятая или закрывающая скобка.');
  }else fail('Ожидается выражение.');
 }
 function expression(depth){
  // Precedence affects evaluation, not the set of referenced items.
  primary(depth);
  while(binary.has(token.kind)){next();primary(depth)}
 }
 try{
  while(token.kind!=='eof'){
   if(token.kind==='unclosed')fail();
   if(token.kind==='if'){
    expression(0);rules++;
   }else{
    report(token,'Вне блока if прошивка пропускает текст. Для комментария используйте #.');
    while(!['if','eof','unclosed'].includes(token.kind))next();
   }
  }
 }catch(error){
  if(error!==stop)throw error;
  complete=false;
 }
 return {issues,complete,references,rules};
}

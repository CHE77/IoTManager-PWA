import {compareItems} from './config.js';
import {displayRow,presentationOrder,validCaption,validOrder} from './displayOrder.js';
import {parseOrderWeight} from './localOrderDraft.js';

const invalid='Нужен массив элементов config.json или каталог шаблонов items.json.';
const mismatch='Файл не совпадает с конфигурацией ESP. Проверьте исходный файл.';
const props=['descr','page','order'];

// JSON.parse validates the document. Index only direct members of the array's
// objects, skipping string contents and nested structures. Never stringify the
// whole file: unknown numbers may exceed JS precision.
function indexRows(text){
 const rows=[];
 let depth=0,keys,key,start,member;
 for(const {0:token,index} of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\],:]/g)){
  if(token==='{'&&depth===1){
   keys=new Set();
   rows.push({start:index,spans:new Map()});
   member=index+1;
  }
  if(depth===2&&token===':'){
   key=JSON.parse(text.slice(member,index));
   if(keys.has(key))throw Error('В записи повторяется ключ JSON.');
   keys.add(key);
   start=index+1;
  }
  if(depth===2&&(token===','||token==='}')){
   const row=rows.at(-1);
   let end=index;
   while(end>start&&/\s/.test(text[end-1]))end--;
   if(props.includes(key)||key==='w'){
    while(start<end&&/\s/.test(text[start]))start++;
    row.spans.set(key,{member,start,end});
   }
   if(token==='}')row.stop=index+1;
   row.end=end;
   member=index+1;
  }
  if(token==='{'||token==='[')depth++;
  if(token==='}'||token===']')depth--;
 }
 return rows;
}

function readItem(item,index,catalog){
 const {id,subtype,descr='',page='',widget='',order}=item;
 if(!validOrder([id])||!subtype||![subtype,descr,page,widget].every(s=>typeof s==='string'))throw Error(invalid);
 if(order!==undefined&&(!['number','string'].includes(typeof order)||parseOrderWeight(order)===null))
  throw Error('Проверьте исходные значения order.');
 if(catalog&&(!Number.isSafeInteger(item.num)||item.num<1||typeof item.name!=='string'))throw Error(invalid);
 return {index,id,subtype,descr,page,widget:widget==='nil'?'':widget,order,
  title:catalog?item.name:id};
}

export async function readRowFile(file,message){
 if(file.size>2*1024*1024)throw Error('Размер файла превышает 2 МБ.');
 let text,raw;
 try{
  text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
  raw=JSON.parse(text.replace(/^\uFEFF/,''));
 }catch{throw Error('Не удалось прочитать JSON в кодировке UTF-8.')}
 if(!Array.isArray(raw)||!raw.length||raw.length>2048||
    raw.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error(message);
 const rows=indexRows(text);
 return {raw,render:(changes,sequence)=>patchText(text,rows,changes,sequence)};
}

export async function readPanelFile(file,snapshot,fields,order){
 const {raw,render}=await readRowFile(file,invalid);
 const catalog=raw.some(row=>Object.hasOwn(row,'header')||Object.hasOwn(row,'num'));
 const numbers=new Set(),items=[];
 raw.forEach((row,index)=>{
  if(catalog){
   if(typeof row.header==='string'&&!Object.hasOwn(row,'id'))return;
   if(numbers.has(row.num))throw Error('В каталоге повторяется номер шаблона.');
   numbers.add(row.num);
   if(row.num===0&&!Object.hasOwn(row,'id'))return;
  }
  items.push(readItem(row,index,catalog));
 });
 if(!items.length)throw Error(invalid);
 const shown=presentationOrder(snapshot.rows.map(row=>displayRow(row,fields)),order);
 const targets=new Map(shown.map((row,i)=>[row.id,{descr:row.descr,page:row.page,order:i+1}]));
 let renumber=false;
 if(!catalog){
  const byId=new Map(snapshot.rows.map(row=>[row.id,row]));
  if(items.length!==byId.size||!validOrder(items.map(item=>item.id)))throw Error(mismatch);
  for(const item of items){
   const source=byId.get(item.id);
   if(!source||['subtype','widget','page','descr'].some(k=>source[k]!==item[k])||
      (item.order!==undefined&&parseOrderWeight(item.order)!==source.order))throw Error(mismatch);
  }
  const sorted=items.map(item=>({...item,order:byId.get(item.id).order,descr:targets.get(item.id).descr})).sort(compareItems);
  renumber=sorted.some((item,i)=>item.id!==shown[i].id);
 }
 return {catalog,items,renumber,targets,render};
}

export function reviewCopy(source,edits,renumber=source.renumber){
 const changes=[];
 for(const item of source.items){
  const proposed=source.catalog?edits.get(item.index):source.targets.get(item.id);
  if(!proposed)continue;
  for(const field of props){
   if(!Object.hasOwn(proposed,field)||(!source.catalog&&field==='order'&&!renumber))continue;
   const before=item[field];
   let after=proposed[field];
   if(field==='order'){
    if(before===undefined&&after==='')continue;
    after=parseOrderWeight(after);
    if(after===null)throw Error('Укажите числовой порядок для шаблона «'+item.title+'».');
    if(before!==undefined&&parseOrderWeight(before)===after)continue;
   }
   if(before===after)continue;
   if(field!=='order'&&!validCaption(after))throw Error('Проверьте название и вкладку шаблона «'+item.title+'».');
   changes.push({index:item.index,title:item.title,field,before,after});
  }
 }
 return changes;
}

function patchText(text,rows,changes,sequence){
 const replacements=[],additions=new Map();
 for(const {index,field,after} of changes){
  const row=rows[index];
  const span=row.spans.get(field);
  const value=JSON.stringify(after);
  if(span&&after===undefined){
   // A zero weight is omitted by makeLayout. Remove one adjacent comma too.
   const first=span.member===row.start+1;
   const end=first?text.indexOf(',',span.end)+1:span.end;
   replacements.push({start:first?span.member:span.member-1,end,value:''});
  }else if(span)replacements.push({...span,value});
  else{
   const suffix=additions.get(row.end)||'';
   additions.set(row.end,suffix+','+JSON.stringify(field)+':'+value);
  }
 }
 for(const [end,value] of additions)replacements.push({start:end,end,value});
 let offset=0;
 const chunks=[];
 for(const {start,end,value} of replacements.sort((a,b)=>a.start-b.start)){
  chunks.push(text.slice(offset,start),value);
  offset=end;
 }
 chunks.push(text.slice(offset));
 const edited=chunks.join('');
 if(!sequence)return edited;
 // Only layout arrays move. Keep the separators, BOM and outer whitespace
 // in their original positions and move complete, lossless object slices.
 const parts=indexRows(edited);
 const result=[];
 offset=0;
 for(const [index,part] of parts.entries()){
  const next=parts[sequence[index]];
  result.push(edited.slice(offset,part.start),edited.slice(next.start,next.stop));
  offset=part.stop;
 }
 result.push(edited.slice(offset));
 return result.join('');
}

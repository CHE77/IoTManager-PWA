import {displayRow,displayTab,orderedPages,presentationOrder,validCaption,validOrder} from './displayOrder.js';

const format='iotmanager-lan-view';
export const maxViewBytes=2*1024*1024;
const invalid='Нужен JSON-файл вида панели IoT Manager версии 1.';
const mismatch='Список элементов или типы виджетов не совпадают с ESP.';
const tooLarge='Размер файла превышает 2 МБ.';
const only=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>keys.includes(k));

function parseView(snapshot,data){
 if(!only(data,['format','version','controller','items','order','tabs'])||
    data.format!==format||data.version!==1||!Array.isArray(data.items))throw Error(invalid);
 if(data.controller!==snapshot.id)throw Error('Файл создан для другого контроллера.');
 const types=new Map(snapshot.rows.map(row=>[row.id,row.widget]));
 if(data.items.length!==types.size||!validOrder(data.items.map(item=>item?.id)))throw Error(mismatch);
 const fields=new Map();
 for(const item of data.items){
  if(!only(item,['id','widget','descr','page']))throw Error(invalid);
  const {id,widget}=item;
  if(!types.has(id)||types.get(id)!==widget)throw Error(mismatch);
  const patch={widget};
  for(const key of ['descr','page']){
   if(!Object.hasOwn(item,key))continue;
   if(!validCaption(item[key]))throw Error('Недопустимое название элемента или вкладки.');
   patch[key]=item[key];
   fields.set(id,patch);
  }
 }
 if(!validOrder(data.order)||data.order.some(id=>!types.has(id)))throw Error('Неверный порядок элементов.');
 const names=new Set(snapshot.rows.map(row=>displayTab(displayRow(row,fields))));
 if(!validOrder(data.tabs)||data.tabs.some(name=>!names.has(name)))throw Error('Неверный порядок вкладок.');
 return {fields,ids:data.order,pages:data.tabs};
}

// Project only live bindings and local overrides. No raw ESP rows, topics,
// stored credentials, measurements or obsolete entries leave the browser.
export function exportView(snapshot,{fields,ids,pages}){
 const items=snapshot.rows.map(({id,widget})=>{
  const patch=fields.get(id);
  if(patch?.widget!==widget)return {id,widget};
  return {id,widget,descr:patch.descr,page:patch.page};
 });
 const known=new Set(items.map(item=>item.id));
 const names=new Set(snapshot.rows.map(row=>displayTab(displayRow(row,fields))));
 const text=JSON.stringify({format,version:1,controller:snapshot.id,items,
  order:ids.filter(id=>known.has(id)),tabs:pages.filter(name=>names.has(name))},null,2);
 if(new TextEncoder().encode(text).length>maxViewBytes)throw Error(tooLarge);
 return text;
}

export async function importView(snapshot,file){
 if(file.size>maxViewBytes)throw Error(tooLarge);
 let data;
 try{
  const bytes=await file.arrayBuffer();
  data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 }catch{throw Error(invalid)}
 return parseView(snapshot,data);
}

export function compareViews(snapshot,current,next){
 function project({fields,ids,pages}){
  const rows=presentationOrder(snapshot.rows.map(row=>displayRow(row,fields)),ids);
  return {rows,tabs:orderedPages(rows.map(displayTab),pages)};
 }
 const before=project(current),after=project(next);
 const original=new Map(before.rows.map((row,i)=>[row.id,{row,position:i+1}]));
 const changes=[];
 after.rows.forEach((row,i)=>{
  const old=original.get(row.id);
  if(old.position!==i+1||old.row.descr!==row.descr||displayTab(old.row)!==displayTab(row))
   changes.push({before:old.row,from:old.position,after:row,to:i+1});
 });
 return {changes,tabs:after.tabs,previousTabs:before.tabs,
  same:exportView(snapshot,current)===exportView(snapshot,next)};
}

import {compareItems} from './config.js';
import {previewPanel} from './configDraft.js';
import {dashboardItems,displayRow,mergeOrder,ordered,orderedPages,presentationOrder,validCaption,validOrder} from './displayOrder.js';

// Match the live layout once, before editing. Only the safe preview fields
// survive this step. A chart's generated date has no separate weight.
export function orderSource(snapshot,layout){
 const {root,rows}=snapshot;
 const mismatch=()=>{throw Error('Раскладка и конфигурация не совпадают. Подключитесь к ESP заново.')};
 if(!validOrder(rows.map(row=>row.id)))mismatch();
 const views=dashboardItems(layout);
 const topics=new Set();
 const widgets=[];
 const byId=new Map(rows.map(row=>[row.id,row]));
 for(const {id,widget,date} of views){
  const row=byId.get(id);
  if(!row?.widget||widget.topic!==root+'/'+id||widget.name!==row.widget||
     widget.widget!==row.renderer||(widget.page||'')!==row.page||
     (widget.descr||'')!==row.descr||topics.has(id))mismatch();
  topics.add(id);
  widgets.push(widget);
  const needsDate=widget.widget==='chart'&&widget.type!=='bar';
  if(needsDate!==Boolean(date))mismatch();
  if(date){
   if(date.type!=='date'||byId.has(id+'-date'))mismatch();
   widgets.push(date);
  }
 }
 if(widgets.length!==layout.length||rows.some(row=>Boolean(row.widget)!==topics.has(row.id)))mismatch();
 return {rows,original:previewPanel(rows,widgets)};
}

function weight(input){
 const value=String(input).trim().replace(',','.');
 if(!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value))return null;
 const n=Number(value);
 if(!Number.isFinite(n)||Math.abs(n)>Number.MAX_SAFE_INTEGER)return null;
 return n===0&&/[1-9]/.test(value.split(/e/i)[0])?null:n;
}

export function reviewOrder(source,edits,fields=new Map(),savedOrder=[],members=null){
 const invalid=new Set(),invalidText=new Set(),changes=[],overrides=new Map();
 const rows=source.rows.map(original=>{
  const row=displayRow(original,fields);
  const patch={widget:row.widget};
  for(const prop of ['descr','page']){
   if(row[prop]===original[prop]||(!row.widget&&prop==='page'))continue;
   if(!validCaption(row[prop]))invalidText.add(row.id);
   patch[prop]=row[prop];
   changes.push({id:row.id,field:prop,before:original[prop],after:row[prop]});
  }
  if(Object.keys(patch).length>1)overrides.set(row.id,patch);
  if(!edits.has(row.id)||(members&&!members.has(row.id)))return row;
  const order=weight(edits.get(row.id));
  if(order===null){invalid.add(row.id);return row}
  if(order!==row.order)changes.push({id:row.id,before:row.order,after:order});
  return {...row,order};
 });
 const result={invalid,invalidText,changes,overrides};
 if(invalid.size||invalidText.size)return {...result,ids:null};
 // Freeze the original slots, including other tabs and hidden rows. Moving
 // an item to a new tab while editing must not remove it from this draft.
 if(members){
  const base=presentationOrder(source.rows,savedOrder).map(row=>row.id);
  if(!changes.some(change=>!change.field))return {...result,ids:base};
  const selected=rows.filter(row=>members.has(row.id));
  selected.sort((a,b)=>compareItems(a,b)||a.sourceIndex-b.sourceIndex);
  return {...result,ids:mergeOrder(base,selected.map(row=>row.id))};
 }
 // localRows is already sorted by the old weights. Recover config order for
 // equal weight and equal description, as the embedded stable sort does.
 rows.sort((a,b)=>compareItems(a,b)||a.sourceIndex-b.sourceIndex);
 // A caption-only change must not undo an existing browser arrangement.
 const sorted=changes.some(change=>!change.field)?rows:presentationOrder(rows,savedOrder);
 return {...result,ids:sorted.map(row=>row.id)};
}

export function orderPreview({original},review,pageOrder=[]){
 if(!review.ids)throw Error('Исправьте значения порядка.');
 const pages=new Map();
 for(const group of original.pages){
  for(const row of group.rows){
   const patch=review.overrides.get(row.id);
   const name=(patch?.page??group.name)||'Без вкладки';
   if(!pages.has(name))pages.set(name,[]);
   const widget=patch?.descr===undefined?row.widget:{...row.widget,descr:patch.descr};
   pages.get(name).push({...row,widget});
  }
 }
 return {original,draft:{
  count:original.count,
  pages:orderedPages(pages.keys(),pageOrder).map(name=>({name,rows:ordered(pages.get(name),review.ids)})),
  hidden:ordered(original.hidden,review.ids,id=>id)
 }};
}

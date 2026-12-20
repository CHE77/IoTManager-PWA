import {compareItems} from './config.js';
import {previewPanel} from './configDraft.js';
import {dashboardItems,ordered,validOrder} from './displayOrder.js';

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

export function reviewOrder(source,edits){
 const invalid=new Set(),changes=[];
 const rows=source.rows.map(row=>{
  if(!edits.has(row.id))return row;
  const order=weight(edits.get(row.id));
  if(order===null){invalid.add(row.id);return row}
  if(order!==row.order)changes.push({id:row.id,before:row.order,after:order});
  return {...row,order};
 });
 if(invalid.size)return {invalid,changes,ids:null};
 // localRows is already sorted by the old weights. Recover config order for
 // equal weight and equal description, as the embedded stable sort does.
 rows.sort((a,b)=>compareItems(a,b)||a.sourceIndex-b.sourceIndex);
 return {invalid,changes,ids:rows.map(row=>row.id)};
}

export function orderPreview({original},review){
 if(!review.ids)throw Error('Исправьте значения порядка.');
 return {original,draft:{
  count:original.count,
  pages:original.pages.map(page=>({...page,rows:ordered(page.rows,review.ids)})),
  hidden:ordered(original.hidden,review.ids,id=>id)
 }};
}

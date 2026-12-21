import {compareItems} from './config.js';
import {previewPanel} from './configDraft.js';
import {dashboardItems,displayRow,displayTab,mergeOrder,ordered,orderedPages,presentationOrder,validCaption,validOrder} from './displayOrder.js';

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
 return {rows,widgetIds:views.map(view=>view.id),original:previewPanel(rows,widgets)};
}

function tabNameIssue(next){
 if(!next)return 'Введите название вкладки.';
 if(!validCaption(next))return 'Проверьте длину, пробелы по краям и специальные символы.';
 if(next==='Все вкладки'||next==='Без вкладки')return 'Это название используется в меню.';
 return '';
}

export function planTabMove(source,fields,pageOrder,members,target,create=false){
 const shown=source.rows.map(row=>displayRow(row,fields));
 const names=orderedPages(shown.map(displayTab),pageOrder);
 const selected=shown.filter(row=>members.has(row.id));
 const reject=issue=>({affected:selected,issue});
 if(!selected.length||selected.length!==members.size)return reject('Проверьте выбранные элементы.');
 if(create){
  const issue=tabNameIssue(target);
  if(issue)return reject(issue);
  if(names.includes(target))return reject('Вкладка с таким названием уже есть.');
 }else{
  if(!target)return reject('');
  if(!names.includes(target))return reject('Вкладка больше не существует.');
  if(target!=='Без вкладки'&&tabNameIssue(target))return reject('Выберите другое название вкладки.');
 }
 const affected=selected.filter(row=>displayTab(row)!==target);
 if(!affected.length)return reject('Все выбранные элементы уже на этой вкладке.');
 const pages=create?[...new Set([...pageOrder.filter(p=>p!==target),...names,target])]:pageOrder;
 return assignPage(source,fields,affected,target==='Без вкладки'?'':target,pages);
}

export function planTabRename(source,fields,pageOrder,selected,next){
 const shown=source.rows.map(row=>displayRow(row,fields));
 const names=orderedPages(shown.map(displayTab),pageOrder);
 const affected=shown.filter(row=>displayTab(row)===selected);
 const position=names.indexOf(selected)+1;
 const reject=issue=>({affected,position,issue});
 if(!position)return reject('Вкладка больше не существует.');
 if(next===selected)return reject('');
 const issue=tabNameIssue(next);
 if(issue)return reject(issue);
 if(names.includes(next))return reject('Вкладка с таким названием уже есть.');
 // Materialize default positions too. Retain slots for temporarily absent
 // tabs, except a stale slot with the requested new name.
 const pages=[...new Set([...pageOrder.filter(name=>name!==next),...names])]
  .map(name=>name===selected?next:name);
 return {...assignPage(source,fields,affected,next,pages),position};
}

// Change only page patches. The global item order is shared with the dashboard.
function assignPage(source,fields,affected,next,pages){
 const reject=issue=>({affected,issue});
 if(!validOrder(pages))return reject('Не удалось сохранить позиции вкладок.');
 const ids=new Set(affected.map(row=>row.id));
 const overrides=new Map(fields);
 for(const row of source.rows){
  if(!ids.has(row.id))continue;
  const saved=fields.get(row.id);
  const patch=saved?.widget===row.widget?{...saved}:{widget:row.widget};
  if(row.page===next)delete patch.page;
  else patch.page=next;
  if(patch.page===undefined&&patch.descr===undefined)overrides.delete(row.id);
  else overrides.set(row.id,patch);
 }
 if(!validOrder([...overrides.keys()]))return reject('Превышен лимит настроек элементов.');
 return {affected,pages,overrides};
}

export function parseOrderWeight(input){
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
   if(row[prop]===original[prop])continue;
   if(!validCaption(row[prop]))invalidText.add(row.id);
   patch[prop]=row[prop];
   changes.push({id:row.id,field:prop,before:original[prop],after:row[prop]});
  }
  if(Object.keys(patch).length>1)overrides.set(row.id,patch);
  if(!edits.has(row.id)||(members&&!members.has(row.id)))return row;
  const order=parseOrderWeight(edits.get(row.id));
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

export function orderPreview({original,rows,widgetIds},review,pageOrder=[]){
 if(!review.ids)throw Error('Исправьте значения порядка.');
 const types=new Map(rows.map(row=>[row.id,row.widget]));
 const pages=new Map();
 for(const group of original.pages){
  for(const row of group.rows){
   const saved=review.overrides.get(row.id);
   const patch=saved?.widget===types.get(row.id)?saved:undefined;
   const name=(patch?.page??group.name)||'Без вкладки';
   if(!pages.has(name))pages.set(name,[]);
   const widget=patch?.descr===undefined?row.widget:{...row.widget,descr:patch.descr};
   pages.get(name).push({...row,widget});
  }
 }
 // Grouping by tab loses the interleaving of weights. Restore it before merging
 // tabs, including IDs absent from a saved sort.
 const ids=ordered(widgetIds,review.ids,id=>id);
 return {original,draft:{
  count:original.count,
  pages:orderedPages(pages.keys(),pageOrder).map(name=>({name,rows:ordered(pages.get(name),ids)})),
  hidden:ordered(original.hidden,review.ids,id=>id)
 }};
}

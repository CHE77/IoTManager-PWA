import {compareItems,itemWeight} from './config.js';
import {inspectDeviceName} from './settingsName.js';

// A browser preference only. Never reorder a device snapshot or a transaction.
export function orderKey(mode,root,profile) {
 if(!root || !root.includes('/') || root.endsWith('/'))return '';
 const key=[mode==='esp-proxy'?'esp':mode,root];
 if(profile){
  try{
   const url=new URL(profile.url);
   if(url.username||url.password||url.search||url.hash)return '';
   key.push(url.href,profile.username,profile.target);
  }catch{return ''}
 }
 return 'iotm.order.v1.'+JSON.stringify(key);
}

// Keep page names separate from item IDs, including when a name equals an ID.
export function pageOrderKey(itemKey){
 return itemKey?'iotm.tabs.v1.'+itemKey:'';
}

export function orderedPages(names,preference=[]){
 return ordered([...new Set(names)].sort(),preference,name=>name);
}

export function layoutRoot(layout){
 const roots=new Set(layout.map(w=>String(w.topic||'').split('/').slice(0,-1).join('/')));
 return roots.size===1?[...roots][0]:'';
}

export function validOrder(ids){
 return Array.isArray(ids)&&ids.length<=1024&&ids.every(id=>typeof id==='string'&&id.length>0&&id.length<=128)&&
  new Set(ids).size===ids.length;
}

export function validCaption(text){
 return text===''||(!inspectDeviceName(text).issue&&text.trim()===text);
}

// Legacy order-only preferences are ID arrays. Store edited display fields
// alongside the IDs in one write. Never spread browser input into a widget.
export function readPresentation(key){
 const empty={ids:[],fields:new Map()};
 if(!key)return empty;
 try{
  const data=JSON.parse(localStorage.getItem(key));
  if(validOrder(data))return {ids:data,fields:new Map()};
  if(!validOrder(data?.ids)||!Array.isArray(data.fields)||!validOrder(data.fields.map(f=>f.id)))return empty;
  const fields=new Map();
  for(const f of data.fields){
   if(typeof f.widget!=='string')return empty;
   const patch={widget:f.widget};
   for(const prop of ['descr','page']){
    if(!Object.hasOwn(f,prop))continue;
    if(!validCaption(f[prop]))return empty;
    patch[prop]=f[prop];
   }
   fields.set(f.id,patch);
  }
  return validOrder(data.pages)?{ids:data.ids,fields,pages:data.pages}:{ids:data.ids,fields};
 }catch{return empty}
}

// A tab rename changes both the row patches and the tab positions. From
// that point on, keep them together so a failed write cannot split them.
export function readPageOrder(key){
 return readPresentation(key).pages??readPresentation(pageOrderKey(key)).ids;
}

export function savePageOrder(key,pages){
 const state=readPresentation(key);
 if(state.pages===undefined)saveDisplayOrder(pageOrderKey(key),pages);
 else saveDisplayOrder(key,state.ids,state.fields,pages);
}

export function saveDisplayOrder(key,ids,fields,pages){
 if(pages===undefined){
  const saved=readPresentation(key);
  fields??=saved.fields;
  pages=saved.pages;
 }
 if(!key||!validOrder(ids)||(pages!==undefined&&!validOrder(pages))||!validOrder([...fields.keys()]))
  throw Error('Invalid display order');
 if(fields.size||pages!==undefined){
  const values=Array.from(fields,([id,{widget,descr,page}])=>({id,widget,descr,page}));
  localStorage.setItem(key,JSON.stringify({ids,fields:values,pages}));
 }else if(ids.length)localStorage.setItem(key,JSON.stringify(ids));
 else localStorage.removeItem(key);
}

export function displayRow(row,fields){
 const patch=fields.get(row.id);
 if(!patch||patch.widget!==row.widget)return row;
 const descr=patch.descr??row.descr;
 return {...row,descr,label:descr,page:patch.page??row.page};
}

export function displayLayout(layout,fields){
 if(!fields.size)return layout;
 const replacements=new Map();
 for(const {id,widget,date} of dashboardItems(layout)){
  const patch=fields.get(id);
  if(!patch||patch.widget!==widget.name)continue;
  for(const w of date?[widget,date]:[widget]){
   replacements.set(w,{...w,descr:patch.descr??w.descr,page:patch.page??w.page});
  }
 }
 return layout.map(w=>replacements.get(w)??w);
}

export function ordered(rows,ids,getId=row=>row.id){
 if(!ids.length)return rows;
 const rank=new Map(ids.map((id,i)=>[id,i]));
 const position=row=>rank.get(getId(row))??ids.length;
 return [...rows].sort((a,b)=>position(a)-position(b));
}

// The LAN dashboard cannot see items without widgets. Until the user orders
// them in the configurator, keep those rows in their controller positions.
export function presentationOrder(rows,ids){
 if(!ids.length)return rows;
 const known=new Set(ids);
 const pinned=row=>row.widget===''&&!known.has(row.id);
 const ranked=ordered(rows.filter(row=>!pinned(row)),ids);
 let i=0;
 return rows.map(row=>pinned(row)?row:ranked[i++]);
}

export const displayTab=row=>row.page||'Без вкладки';

// A tab changes only the slots it already occupies. A null replacement
// restores that tab's controller order without resetting the other tabs.
export function tabOrder(items,previous,tab,replacement){
 const source=items.filter(row=>displayTab(row)===tab).map(row=>row.id);
 const next=replacement??source;
 const members=new Set(source);
 if(!tab||!validOrder(next)||members.size!==next.length||next.some(id=>!members.has(id)))
  throw Error('Invalid tab order');
 const base=presentationOrder(items,previous).map(row=>row.id);
 const current=base.filter(id=>members.has(id));
 if(current.every((id,i)=>id===next[i]))return previous;
 const known=new Set(base);
 if(previous.filter(id=>!known.has(id)).length+base.length>1024)throw Error('Order limit');
 const result=mergeOrder(previous,mergeOrder(base,next));
 if(result.length===items.length&&result.every((id,i)=>id===items[i].id))return [];
 return result;
}

// Keep slots for hidden items and widgets still in flight during HELLO.
export function mergeOrder(previous,visible){
 const present=new Set(visible);
 let next=0;
 const result=previous.map(id=>present.has(id)?visible[next++]:id);
 const merged=result.concat(visible.slice(next));
 return merged.length<=1024?merged:visible;
}

export function dashboardItems(layout){
 const charts=new Map(layout.filter(w=>w.widget==='chart').map(w=>[w.topic+'-date',w]));
 const items=[];
 for(const widget of layout){
  if(!widget.widget||widget.widget==='nil')continue;
  const chart=charts.get(widget.topic);
  if(chart&&widget.widget==='input'&&widget.name==='inputDate'&&widget.page===chart.page)continue;
  items.push({id:String(widget.topic||'').split('/').pop(),label:widget.descr||widget.label||widget.name,
   page:widget.page||'Без вкладки',widget});
 }
 const dates=new Map(layout.filter(w=>w.widget==='input'&&w.name==='inputDate').map(w=>[w.topic,w]));
 for(const item of items){
  const date=dates.get(item.widget.topic+'-date');
  if(item.widget.widget==='chart'&&date&&date.page===item.widget.page)item.date=date;
 }
 // MQTT Classic and legacy layouts can have explicit indices without weights.
 if(items.some(row=>Object.hasOwn(row.widget,'w'))){
  items.sort((a,b)=>compareItems({order:a.widget.w,descr:a.widget.descr},{order:b.widget.w,descr:b.widget.descr}));
 }else if(items.some(row=>Object.hasOwn(row.widget,'order'))){
  items.sort((a,b)=>itemWeight(a.widget.order)-itemWeight(b.widget.order));
 }
 return items;
}

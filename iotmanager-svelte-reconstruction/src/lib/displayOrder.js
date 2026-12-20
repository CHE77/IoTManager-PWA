import {compareItems,itemWeight} from './config.js';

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

export function layoutRoot(layout){
 const roots=new Set(layout.map(w=>String(w.topic||'').split('/').slice(0,-1).join('/')));
 return roots.size===1?[...roots][0]:'';
}

export function validOrder(ids){
 return Array.isArray(ids)&&ids.length<=1024&&ids.every(id=>typeof id==='string'&&id.length>0&&id.length<=128)&&
  new Set(ids).size===ids.length;
}

export function saveDisplayOrder(key,ids){
 if(!key||!validOrder(ids))throw Error('Invalid display order');
 if(ids.length)localStorage.setItem(key,JSON.stringify(ids));
 else localStorage.removeItem(key);
}

export function ordered(rows,ids,getId=row=>row.id){
 if(!ids.length)return rows;
 const rank=new Map(ids.map((id,i)=>[id,i]));
 const position=row=>rank.get(getId(row))??ids.length;
 return [...rows].sort((a,b)=>position(a)-position(b));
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

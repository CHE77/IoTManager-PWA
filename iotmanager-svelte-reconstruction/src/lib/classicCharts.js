import {number} from './widgets.js';
// Bound memory independently of untrusted maxCount. Full history stays on ESP.
export const CLASSIC_CHART_BYTES=2*1024*1024;
export const CLASSIC_CHART_POINTS=8192;
export const CLASSIC_CHART_COUNT=8;
export function parseClassicChart(data,topic){
 if(!Array.isArray(data.status))return null;
 const root=topic.slice(0,-'/status'.length);
 // Both forms are used by the original firmware. Never trust cross-topic metadata.
 if(data.topic!==undefined&&data.topic!==topic&&data.topic!==root)return null;
 if(!data.status.length&&data.maxCount!==0)return null;
 const points=[];
 for(const row of data.status){
  if(!row||typeof row!=='object'||Array.isArray(row))continue;
  const x=number(row.x);if(x===null||x<0||x>253402300799)continue;
  const point={x};let valid=false;
  for(let i=1;i<=12;i++){const key='y'+i;if(Object.hasOwn(row,key)){const v=number(row[key]);if(v!==null){point[key]=v;valid=true;}}}
  if(valid)points.push(point);
 }
 if(data.status.length&&!points.length)return null;
 const series=Array.isArray(data.series)?data.series.slice(0,12).map(s=>typeof s==='string'?s.slice(0,100):''):undefined;
 return {topic:root,points,clear:data.maxCount===0&&!data.status.length,series,type:['line','bar'].includes(data.typeChart)?data.typeChart:undefined,maxCount:Number.isInteger(data.maxCount)&&data.maxCount>0?data.maxCount:undefined};
}
export function mergeClassicChart(charts,packet){
 const {topic,points,clear,series,type,maxCount}=packet;
 if(!Object.hasOwn(charts,topic)&&Object.keys(charts).length>=CLASSIC_CHART_COUNT)return charts;
 const old=charts[topic];const map=new Map(clear?[]:(old?.rows||[]).map(p=>[p.x,p]));
 for(const p of points)map.set(p.x,{...map.get(p.x),...p});
 const limit=Math.min(CLASSIC_CHART_POINTS,maxCount??old?.maxCount??CLASSIC_CHART_POINTS);
 const rows=[...map.values()].sort((a,b)=>a.x-b.x);
 return {...charts,[topic]:{rows:rows.slice(-limit),series:series??old?.series,type:type??old?.type,maxCount:maxCount??old?.maxCount,truncated:clear?false:rows.length>limit||!!old?.truncated}};
}
export function classicChartView(data){
 const charts=Object.create(null);let count=0,truncated=false;
 const layout=data.layout.map(w=>{
  if(w.widget!=='chart')return w;
  const c=data.charts?.[w.topic];if(!c)return w;
  charts[w.topic]=c.rows;count+=c.rows.length;truncated||=c.truncated;
  const series=c.series?.length?c.series:w.series;
  return {...w,...(series?.length?{series}:{}),...(c.type?{type:c.type}:{})};
 });return {layout,charts,count,truncated};
}
// Fleet-wide cap, even when many devices publish simultaneously. Evict other
// histories first, preserving the most recently processed graph. No disk writes.
export const CLASSIC_FLEET_POINTS=65536;
export function boundClassicChartFleet(fleet,device,topic){
 let total=0;const candidates=[];
 for(const [id,e] of fleet)for(const [key,c] of Object.entries(e.data.charts||{})){
  total+=c.rows.length;if(id!==device||key!==topic)candidates.push([id,key,c.rows.length]);
 }
 if(total<=CLASSIC_FLEET_POINTS)return fleet;
 const next=new Map(fleet);
 for(const [id,key,n] of candidates){if(total<=CLASSIC_FLEET_POINTS)break;if(!n)continue;
  const e=next.get(id),c=e.data.charts[key];next.set(id,{...e,data:{...e.data,charts:{...e.data.charts,[key]:{...c,rows:[],truncated:true}}}});total-=n;
 }
 return next;
}
export function pruneClassicCharts(fleet,devices){
 const next=new Map(fleet);
 for(const id of devices){const e=next.get(id);if(!e)continue;const allowed=new Set(e.data.layout.filter(w=>w.widget==='chart').map(w=>w.topic));const charts=Object.fromEntries(Object.entries(e.data.charts||{}).filter(([key])=>allowed.has(key)));next.set(id,{...e,data:{...e.data,charts}});}
 return next;
}

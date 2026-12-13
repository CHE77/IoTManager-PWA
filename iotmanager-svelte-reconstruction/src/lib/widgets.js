// Presentation helpers. Raw wire values remain separate from displayed values.
export const widgetId = w => String(w.topic || '').split('/').pop();
export const active = v => v === true || v === 1 || v === '1' || v === 'true' || (typeof v==='string'&&v.trim()!==''&&Number(v)===1);
export function number(v) {return (typeof v !== 'string' && typeof v !== 'number') || (typeof v === 'string' && !v.trim()) ? null : Number.isFinite(Number(v)) ? Number(v) : null;}
export function colorFor(w,v) {if(typeof w.color==='string')return w.color;const n=number(v);if(n===null||!Array.isArray(w.color))return undefined;let c;for(const t of [...w.color].sort((a,b)=>Number(a.level)-Number(b.level)))if(n>=Number(t.level))c=t.value;return c||undefined;}
export function rangeSpec(w) {const k=number(w.k)>0?Number(w.k):1;const min=number(w.min)??0;const max=Math.max(min,number(w.max)??100);return {k,min,max,rawMin:min/k,rawMax:max/k};}
export function rangeDisplay(w,raw) {const n=number(raw);return n===null?'—':Math.round(n*rangeSpec(w).k);}
export function percent(w,v){const n=number(v),min=number(w.min)??0,max=number(w.max)??100;return n===null||max<=min?null:Math.max(0,Math.min(100,100*(n-min)/(max-min)));}
export function optionsFor(w){return (Array.isArray(w.options)?w.options:[]).map((o,i)=>typeof o==='object'&&o!==null?{label:String(o.label??o.name??i),value:String(o.value??i)}:{label:String(o),value:String(i)});}
export function pieValues(raw){let a=raw;if(typeof a==='string'){try{a=JSON.parse(a)}catch{a=a.split(',')}}return Array.isArray(a)?a.map(v=>Math.max(0,number(v)??0)):[];}
export const palette=['#3b82f6','#16a34a','#f59e0b','#a855f7','#ef4444','#0891b2'];

// Native date inputs use ISO; old configurations may contain DD.MM.YYYY.
export function inputDisplay(w,value){
 if(w.type==='date'&&typeof value==='string'){const m=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);if(m)return `${m[3]}-${m[2]}-${m[1]}`;}
 return value??'';
}

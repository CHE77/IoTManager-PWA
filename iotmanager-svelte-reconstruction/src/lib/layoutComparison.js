import {canonical,cleanConfig,makeLayout} from './config.js';
// Reports contain only counts, fixed field names and numeric row indices, not device data.
const publicFields=new Set(['name','widget','label','page','descr','topic','order','size','type','color','icon','iconOff','after','before','w','series','min','max','step','k','value','options','unit','format']);
const MAX_EXAMPLES=20;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function uniqueTopics(rows){const m=new Map();for(let i=0;i<rows.length;i++){const t=rows[i]?.topic;if(typeof t!=='string'||!t||m.has(t))return null;m.set(t,i)}return m}
function diffFields(a,b){if(!obj(a)||!obj(b))return canonical(a)===canonical(b)?[]:['structure'];const fields=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>Object.hasOwn(a,k)!==Object.hasOwn(b,k)||canonical(a[k])!==canonical(b[k]));return [...new Set(fields.map(k=>publicFields.has(k)?k:'other'))].sort()}
export function compareLayouts(expected,actual){
 if(!Array.isArray(expected)||!Array.isArray(actual))throw Error('layout должен быть массивом');
 // Compare JSON as serialized by the original interface: undefined object fields omitted.
 expected=JSON.parse(JSON.stringify(expected));actual=JSON.parse(JSON.stringify(actual));
 const equal=canonical(expected)===canonical(actual),em=uniqueTopics(expected),am=uniqueTopics(actual),pairs=[],missing=[],extra=[];
 if(em&&am){for(const [t,i] of em){if(am.has(t))pairs.push([i,am.get(t)]);else missing.push(i)}for(const [t,i] of am)if(!em.has(t))extra.push(i)}else{for(let i=0;i<Math.min(expected.length,actual.length);i++)pairs.push([i,i]);for(let i=actual.length;i<expected.length;i++)missing.push(i);for(let i=expected.length;i<actual.length;i++)extra.push(i)}
 const examples=[],fieldCounts={};let changed=0,moved=0;
 for(const [i,j] of pairs){const fields=diffFields(expected[i],actual[j]);if(i!==j)moved++;if(fields.length){changed++;for(const f of fields)fieldCounts[f]=(fieldCounts[f]||0)+1}if((fields.length||i!==j)&&examples.length<MAX_EXAMPLES)examples.push({generatedIndex:i,savedIndex:j,fields,moved:i!==j})}
 return {equal,matchBy:em&&am?'topic':'index',generated:expected.length,saved:actual.length,missing:missing.length,extra:extra.length,changed,moved,fieldCounts,examples,missingIndices:missing.slice(0,MAX_EXAMPLES),extraIndices:extra.slice(0,MAX_EXAMPLES)};
}
export function inspectLayout(model,actual){
 const identityMissing=['mqttPrefix','id'].filter(k=>typeof model.settings?.[k]!=='string'||(k==='id'&&!model.settings[k]));
 if(identityMissing.length)return {ok:false,detail:'Нет обязательных полей настроек: '+identityMissing.join(', ')+'. Генерация не выполнена.',summary:{identityMissing},generated:null};
 let generated;try{generated=JSON.parse(JSON.stringify(makeLayout(cleanConfig(model.config),model.widgets,model.settings,actual)))}catch{return {ok:false,detail:'Ошибка генерации: проверьте структуру config и каталога widgets.',summary:null,generated:null}}
 const s=compareLayouts(generated,actual);const fields=Object.entries(s.fieldCounts).map(([k,n])=>`${k}: ${n}`).join(', ');
 const detail=s.equal?'Совпадает с сохранённым layout (ширина w сохраняется из исходной раскладки)' :`Сгенерировано ${s.generated}, сохранено ${s.saved}; отсутствуют в сохранённом ${s.missing}, лишние ${s.extra}, изменены ${s.changed}, смещены ${s.moved}. Сопоставление: ${s.matchBy==='topic'?'по topic':'по индексу'}.${fields?' Поля: '+fields+'.':''}`;
 return {ok:s.equal,detail,summary:s,generated};
}

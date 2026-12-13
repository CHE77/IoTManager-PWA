export const clone = x => JSON.parse(JSON.stringify(x));
export function catalogGroups(items){const groups=[];let current={label:'Элементы',items:[]};groups.push(current);for(const item of items){if(item.header){current={label:item.header,items:[]};groups.push(current)}else if(item.num!==0&&item.id)current.items.push(item)}return groups.filter(g=>g.items.length)}
export function createItem(template,config){const item=clone(template);delete item.num;delete item.name;delete item.show;const used=new Set(config.map(x=>x.id));const base=String(item.id||'item');let id;for(let i=0;i<10000;i++){id=base+i;if(!used.has(id)){item.id=id;return item}}throw Error('Нет свободного ID')}
export function validateConfig(config){if(!Array.isArray(config))throw Error('Конфигурация должна быть массивом');const ids=new Set;for(const x of config){if(!x||typeof x!=='object'||Array.isArray(x)||typeof x.id!=='string'||!x.id.trim()||typeof x.subtype!=='string'||!x.subtype)throw Error('У каждого элемента должны быть id и subtype');if(/[\s/+#|]/.test(x.id))throw Error('Недопустимые символы в ID: '+x.id);if(ids.has(x.id))throw Error('Повторяющийся ID: '+x.id);ids.add(x.id)}return config}
export function cleanConfig(config){return clone(validateConfig(config)).map(x=>{delete x.show;return x})}
export function makeLayout(config,widgets,settings,previousLayout=[]){const result=[];if(typeof settings.mqttPrefix!=='string'||typeof settings.id!=='string'||!settings.id)throw Error('Не получены mqttPrefix и id');for(const item of config){const template=widgets.find(w=>w.name===item.widget);if(!template||item.widget==='nil')continue;const w=clone(template);w.page=item.page;w.descr=item.descr;w.topic=settings.mqttPrefix+'/'+settings.id+'/'+item.id;result.push(w);if(w.widget==='chart'&&w.type!=='bar'){if(w.name==='chart5')w.series=[item.series1,item.series2];if(w.name==='chart6')w.series=[item.series1,item.series2,item.series3];result.push({name:'inputDate',widget:'input',size:'small',color:'orange',type:'date',page:item.page,topic:w.topic+'-date',descr:item.descr})}}result.sort((a,b)=>a.descr<b.descr?-1:a.descr>b.descr?1:0);return applyLayoutWidths(result.map((w,order)=>({...w,order})),previousLayout)}
// Width is layout presentation metadata, not a config field. Preserve it only
// for an unambiguously matched topic and the same template/type. Older layouts
// without widths keep their original format; new widgets in width-aware layouts
// receive the observed ESP default 1 unless the template supplies a width.
const validWidth=w=>typeof w==='number'&&Number.isFinite(w)&&w>0;
function applyLayoutWidths(layout,previous){
 if(!Array.isArray(previous))throw Error('Предыдущий layout должен быть массивом');
 const byTopic=new Map(),counts=new Map();
 for(const row of previous){if(typeof row?.topic!=='string')continue;byTopic.set(row.topic,byTopic.has(row.topic)?null:row)}
 for(const row of layout)counts.set(row.topic,(counts.get(row.topic)||0)+1);
 const widthAware=previous.some(row=>validWidth(row?.w));
 return layout.map(row=>{const old=byTopic.get(row.topic);if(counts.get(row.topic)===1&&old&&old.name===row.name&&old.widget===row.widget&&validWidth(old.w))return {...row,w:old.w};if(widthAware&&!Object.hasOwn(row,'w'))return {...row,w:1};return row});
}
export function exportConfig(config,scenario){return JSON.stringify({mark:'iotm',config:cleanConfig(config)},null,4)+'\n\nscenario=>'+scenario}
export function importConfig(text){const marker=/\n\s*scenario=>/.exec(text);if(!marker)throw Error('Не найден раздел scenario=>');const obj=JSON.parse(text.slice(0,marker.index));if(obj.mark!=='iotm')throw Error('Неизвестный формат');return {config:cleanConfig(obj.config),scenario:text.slice(marker.index+marker[0].length)}}
export function canonical(x){if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';if(x&&typeof x==='object')return '{'+Object.keys(x).sort().filter(k=>x[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';return JSON.stringify(x)??'null'}

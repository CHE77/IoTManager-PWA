export const clone = x => JSON.parse(JSON.stringify(x));
export function catalogGroups(items){const groups=[];let current={label:'Элементы',items:[]};groups.push(current);for(const item of items){if(item.header){current={label:item.header,items:[]};groups.push(current)}else if(item.num!==0&&item.id)current.items.push(item)}return groups.filter(g=>g.items.length)}
export function createItem(template,config){const item=clone(template);delete item.num;delete item.name;delete item.show;const used=new Set(config.map(x=>x.id));const base=String(item.id||'item');let id;for(let i=0;i<10000;i++){id=base+i;if(!used.has(id)){item.id=id;return item}}throw Error('Нет свободного ID')}
export function validateConfig(config){if(!Array.isArray(config))throw Error('Конфигурация должна быть массивом');const ids=new Set;for(const x of config){if(!x||typeof x!=='object'||Array.isArray(x)||typeof x.id!=='string'||!x.id.trim()||typeof x.subtype!=='string'||!x.subtype)throw Error('У каждого элемента должны быть id и subtype');if(/[\s/+#|]/.test(x.id))throw Error('Недопустимые символы в ID: '+x.id);if(ids.has(x.id))throw Error('Повторяющийся ID: '+x.id);ids.add(x.id)}return config}
export function cleanConfig(config){return clone(validateConfig(config)).map(x=>{delete x.show;return x})}
// The embedded UI copies the items.json default to config on creation.
// Its layout uses w for the numeric weight and order for the final index.
export function itemWeight(value){
 const n=typeof value==='number'||typeof value==='string'?Number(value):0;
 return Number.isFinite(n)?n:0;
}
export function compareItems(a,b){
 return itemWeight(a.order)-itemWeight(b.order)||(a.descr<b.descr?-1:a.descr>b.descr?1:0);
}
export function makeLayout(config,widgets,settings,previousLayout=[]){
 if(typeof settings.mqttPrefix!=='string'||typeof settings.id!=='string'||!settings.id)throw Error('Не получены mqttPrefix и id');
 if(!Array.isArray(previousLayout))throw Error('Предыдущий layout должен быть массивом');
 const previous=new Map(),counts=new Map(),groups=[];
 const weighted=config.some(row=>Object.hasOwn(row,'order'));
 const legacyDefault=!weighted&&previousLayout.some(row=>itemWeight(row?.w)>0)?1:0;
 for(const row of previousLayout){
  if(typeof row?.topic==='string')previous.set(row.topic,previous.has(row.topic)?null:row);
 }
 for(const item of config){
  const template=widgets.find(w=>w.name===item.widget);
  if(!template||item.widget==='nil')continue;
  const topic=settings.mqttPrefix+'/'+settings.id+'/'+item.id;
  const widget={...clone(template),page:item.page,descr:item.descr,topic};
  const rows=[widget];
  if(widget.widget==='chart'&&widget.type!=='bar'){
   if(widget.name==='chart5')widget.series=[item.series1,item.series2];
   if(widget.name==='chart6')widget.series=[item.series1,item.series2,item.series3];
   rows.push({name:'inputDate',widget:'input',size:'small',color:'orange',type:'date',page:item.page,topic:topic+'-date',descr:item.descr});
  }
  for(const row of rows)counts.set(row.topic,(counts.get(row.topic)||0)+1);
  groups.push({item,widget,rows});
 }
 for(const group of groups){
  const {item,widget}=group;
  const old=previous.get(widget.topic);
  const matched=counts.get(widget.topic)===1&&old&&old.name===widget.name&&old.widget===widget.widget;
  // Preserve unambiguous saved weights for older configs without this modifier.
  const fallback=matched&&Number.isFinite(old.w)&&old.w!==0?old.w:
   weighted?0:itemWeight(widget.w)||legacyDefault;
  group.order=Object.hasOwn(item,'order')?itemWeight(item.order):fallback;
  group.descr=item.descr;
  for(const row of group.rows){
   if(group.order)row.w=group.order;
   else delete row.w;
  }
 }
 return groups.sort(compareItems).flatMap(group=>group.rows).map((row,order)=>({...row,order}));
}
export function exportConfig(config,scenario){return JSON.stringify({mark:'iotm',config:cleanConfig(config)},null,4)+'\n\nscenario=>'+scenario}
export function importConfig(text){const marker=/\n\s*scenario=>/.exec(text);if(!marker)throw Error('Не найден раздел scenario=>');const obj=JSON.parse(text.slice(0,marker.index));if(obj.mark!=='iotm')throw Error('Неизвестный формат');return {config:cleanConfig(obj.config),scenario:text.slice(marker.index+marker[0].length)}}
export function canonical(x){if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';if(x&&typeof x==='object')return '{'+Object.keys(x).sort().filter(k=>x[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';return JSON.stringify(x)??'null'}

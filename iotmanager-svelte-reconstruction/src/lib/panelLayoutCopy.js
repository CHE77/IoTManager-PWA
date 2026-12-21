import {makeLayout} from './config.js';
import {previewPanel} from './configDraft.js';
import {orderSource} from './localOrderDraft.js';
import {readRowFile} from './panelConfigCopy.js';

const mismatch='Раскладка не совпадает с панелью ESP. Выберите layout.json того же контроллера.';
const props=['page','descr','w','order'];

export async function readLayoutFile(file,snapshot,layout){
 const {raw,render}=await readRowFile(file,'Выберите массив виджетов из layout.json.');
 if(raw.length!==layout.length)throw Error(mismatch);
 const {original}=orderSource(snapshot,layout);
 const live=new Map(layout.map(row=>[row.topic,row]));
 const bindings=new Map(),templates=new Map();
 if(live.size!==layout.length)throw Error(mismatch);
 for(const [index,row] of raw.entries()){
  const current=live.get(row.topic);
  if(!current||bindings.has(row.topic)||['name','widget','type'].some(k=>row[k]!==current[k])||
     ['descr','page'].some(k=>(row[k]??'')!==(current[k]??''))||
     (row.w??0)!==(current.w??0))throw Error(mismatch);
  // Never use arbitrary file properties as UI input or as widget defaults.
  const {name,widget,type}=current;
  const known=templates.get(name);
  if(known&&(known.widget!==widget||known.type!==type))throw Error(mismatch);
  templates.set(name,{name,widget,type});
  const values={};
  for(const key of props)values[key]=row[key];
  bindings.set(row.topic,{index,current,values});
 }
 return {original,bindings,templates:[...templates.values()],render};
}

export function planLayoutCopy(file,source,changes,snapshot){
 if(source.catalog||!snapshot.root.endsWith('/'+snapshot.id))throw Error(mismatch);
 const config=source.items.map(item=>{
  const row={...item};
  if(row.order===undefined)delete row.order;
  return row;
 });
 for(const change of changes)config[change.index][change.field]=change.after;
 // Match the normal generator, including legacy weight fallbacks. Only the
 // four presentation properties below are transferred to the supplied file.
 const settings={id:snapshot.id,mqttPrefix:snapshot.root.slice(0,-snapshot.id.length-1)};
 const previous=Array.from(file.bindings.values(),b=>b.current);
 const generated=makeLayout(config,file.templates,settings,previous);
 const sequence=[],patches=[],summary=[],display=[];
 if(generated.length!==file.bindings.size)throw Error(mismatch);
 for(const row of generated){
  const binding=file.bindings.get(row.topic);
  if(!binding||binding.current.name!==row.name||binding.current.widget!==row.widget)throw Error(mismatch);
  const {index,current,values}=binding;
  sequence.push(index);
  const count=patches.length;
  for(const field of props){
   const after=row[field];
   if(values[field]===after||((field==='descr'||field==='page')&&values[field]===undefined&&after===''))continue;
   patches.push({index,field,after});
  }
  const id=row.topic.slice(snapshot.root.length+1);
  if(count!==patches.length||index!==row.order){
   const from=Number.isSafeInteger(values.order)?values.order:'—';
   summary.push({id,from,to:row.order,weight:row.w??0});
  }
  display.push({...current,page:row.page,descr:row.descr});
 }
 if(new Set(sequence).size!==sequence.length)throw Error(mismatch);
 const preview={original:file.original,draft:previewPanel(config,display)};
 return {summary,preview,render:()=>file.render(patches,sequence)};
}

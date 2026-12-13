// Local, versioned reference. No external browser requests or HTML injection.
const names = item => [...new Set([item?.moduleName,item?.subtype].filter(x=>typeof x==='string'&&x.length))];
export function findModuleDoc(catalog,item){
  for(const name of names(item)){
    const matches=catalog.modules.filter(m=>m.name===name||m.path.split('/').at(-2)===name);
    if(matches.length===1)return matches[0];
    if(matches.length>1){const bySubtype=matches.filter(m=>m.subtypes.includes(item.subtype));if(bySubtype.length===1)return bySubtype[0];throw Error('Неоднозначное описание модуля: '+name)}
  }
  const bySubtype=catalog.modules.filter(m=>m.subtypes.includes(item?.subtype));
  if(bySubtype.length===1)return bySubtype[0];
  if(bySubtype.length>1)throw Error('Неоднозначный subtype: '+item.subtype);
  return null;
}
export function describe(value){return value==null?'':typeof value==='string'?value:typeof value==='object'?JSON.stringify(value,null,2):String(value)}
export function entries(value){return value&&typeof value==='object'?Object.entries(value):[]}
let cached;
export async function loadModuleDocs(fetcher=globalThis.fetch){
  if(!cached)cached=(async()=>{const r=await fetcher(new URL('module-docs.json',document.baseURI),{cache:'no-cache'});if(!r.ok)throw Error('Справочник не загружен (HTTP '+r.status+'). Выполните npm run docs.');let data;try{data=await r.json()}catch{throw Error('Справочник не подготовлен. Выполните npm run docs.')}if(data.schema!==1||!Array.isArray(data.modules))throw Error('Неверный формат справочника');return data})().catch(e=>{cached=null;throw e});
  return cached;
}

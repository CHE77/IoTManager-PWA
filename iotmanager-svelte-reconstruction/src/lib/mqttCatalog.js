// Public template identifiers only. The same bounds apply on the device.
const limit = 128;
const label = (value,max=40) => typeof value === 'string' && value.length <= max &&
  /^[A-Za-z0-9_-]+$/.test(value);
const uint = (n,max) => Number.isInteger(n) && n >= 0 && n <= max;

export function validCatalogRequest(page,generation) {
  return uint(page,limit*2) && uint(generation,0xffffffff) && (page===0)===(generation===0);
}

// Reconstruct an allowlisted object before the common exact JSON and digest checks.
export function catalogFields(data,request) {
  const {generation,page,items,widgets,entry} = data;
  if (!uint(generation,0xffffffff) || !generation || !uint(items,limit) || !uint(widgets,limit) ||
      page !== request.page || page > items+widgets || (page && generation !== request.generation)) return null;
  const result = {generation,page,items,widgets};
  if (!page) return result;
  if (page <= items) {
    const {id,subtype,type} = entry;
    if (!label(id) || !label(subtype) || !label(type,16)) return null;
    result.entry = Object.freeze({id,subtype,type});
  } else {
    const {name,widget} = entry;
    if (!label(name) || !label(widget)) return null;
    result.entry = Object.freeze({name,widget});
  }
  return result;
}

// Each call returns one verified page or null. Never expose partial arrays.
export async function readCatalog(readPage,active) {
  if (!active()) return null;
  const first = await readPage(0,0);
  if (!first || !active() || first.page!==0 || !uint(first.generation,0xffffffff) || !first.generation ||
      !uint(first.items,limit) || !uint(first.widgets,limit)) return null;
  const {generation,items,widgets} = first;
  const modules = [], views = [];
  const same = row => row && row.generation===generation && row.items===items && row.widgets===widgets;
  for (let page=1; page<=items+widgets; page++) {
    const row = await readPage(page,generation);
    if (!active() || !same(row) || row.page!==page || !row.entry) return null;
    if (page<=items) {
      if (modules.some(m=>m.id===row.entry.id && m.subtype===row.entry.subtype && m.type===row.entry.type)) return null;
      modules.push(row.entry);
    } else {
      if (views.some(v=>v.name===row.entry.name)) return null;
      views.push(row.entry);
    }
  }
  const last = await readPage(0,0);
  if (!active() || !same(last) || last.page!==0 || first.revision!==last.revision) return null;
  return Object.freeze({generation,items:Object.freeze(modules),widgets:Object.freeze(views)});
}

// Public template identifiers only. The same bounds apply on the device.
const limit = 128;
export const label = (value,max=40) => typeof value === 'string' && value.length <= max &&
  /^[A-Za-z0-9_-]+$/.test(value);
const uint = (n,max) => Number.isInteger(n) && n >= 0 && n <= max;

export function validPageRequest(page,generation) {
  return uint(page,limit*2) && uint(generation,0xffffffff) && (page===0)===(generation===0);
}

// Reconstruct an allowlisted object before the common exact JSON and digest checks.
export function pageFields(data,request) {
  const {generation,page,items,widgets} = data;
  if (!uint(generation,0xffffffff) || !generation || !uint(items,limit) || !uint(widgets,limit) ||
      page !== request.page || page > items+widgets || (page && generation !== request.generation)) return null;
  return {generation,page,items,widgets};
}

export function catalogFields(data,request) {
  const result=pageFields(data,request);
  if (!result || !result.page) return result;
  const {entry}=data;
  if (result.page <= result.items) {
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
export async function readPages(readPage,active) {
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
    if (page<=items) modules.push(row.entry);
    else views.push(row.entry);
  }
  const last = await readPage(0,0);
  if (!active() || !same(last) || last.page!==0 || first.revision!==last.revision) return null;
  return Object.freeze({generation,items:Object.freeze(modules),widgets:Object.freeze(views)});
}

export async function readCatalog(readPage,active) {
  const result=await readPages(readPage,active);
  if (!result || !active()) return null;
  const {items,widgets}=result;
  if (new Set(items.map(m=>[m.id,m.subtype,m.type].join('/'))).size!==items.length ||
      new Set(widgets.map(v=>v.name)).size!==widgets.length) return null;
  return result;
}

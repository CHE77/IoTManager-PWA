import {label,pageFields,readPages} from './mqttCatalog.js';
import {inspectDeviceName} from './settingsName.js';

// The common reader compares this projection with the exact wire JSON.
export function bindingFields(data,request) {
  const result=pageFields(data,request);
  if (!result || !result.page) return result;
  const {entry}=data;
  if (result.page<=result.items) {
    const {id,subtype,widget}=entry;
    if (!label(id) || !label(subtype) || !label(widget)) return null;
    result.entry=Object.freeze({id,subtype,widget});
  } else {
    const {id,name,widget,tab,date}=entry;
    if (!label(id,45) || !label(name) || name==='nil' || !label(widget) || widget==='nil' ||
        typeof date!=='boolean' || (date && widget!=='chart')) return null;
    const checked=inspectDeviceName(tab);
    if (tab!=='' && (checked.issue || checked.bytes>48)) return null;
    result.entry=Object.freeze({id,name,widget,tab,date});
  }
  return result;
}

// Match local IDs directly. No topic suffix guessing or positional fallback.
export async function readBindings(readPage,active) {
  const result=await readPages(readPage,active);
  if (!result || !active()) return null;
  const {generation,items,widgets}=result;
  const ids=new Set(items.map(row=>row.id));
  const layout=new Map(widgets.map(row=>[row.id,row]));
  if (ids.size!==items.length || layout.size!==widgets.length) return null;
  const rows=[];
  for (const item of items) {
    const view=layout.get(item.id);
    if (item.widget==='nil') {
      if (view) return null;
    } else {
      if (!view || view.name!==item.widget) return null;
      layout.delete(item.id);
      if (view.date) {
        const key=item.id+'-date';
        const date=layout.get(key);
        if (!date || ids.has(key) || date.name!=='inputDate' || date.widget!=='input' ||
            date.tab!==view.tab || date.date) return null;
        layout.delete(key);
      }
    }
    rows.push(Object.freeze({id:item.id,subtype:item.subtype,view:view??null}));
  }
  if (layout.size) return null;
  return Object.freeze({generation,rows:Object.freeze(rows),widgetCount:widgets.length});
}

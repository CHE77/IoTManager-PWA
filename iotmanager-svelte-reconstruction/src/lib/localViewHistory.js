import {pageOrderKey} from './displayOrder.js';

// The LAN connection owns the history. Shared MQTT components have no provider.
export const viewChange=Symbol('local view change');

function snapshot(key){
 return [localStorage.getItem(key),localStorage.getItem(pageOrderKey(key))];
}

function same(a,b){
 return a[0]===b[0]&&a[1]===b[1];
}

function put(key,value){
 if(value===null)localStorage.removeItem(key);
 else localStorage.setItem(key,value);
}

// Keep the two presentation entries in memory only. Older installations use
// a separate tab key and newer ones may store everything in the first key.
export function captureChange(key,write){
 if(!key)throw Error('Missing controller');
 const before=snapshot(key);
 write();
 const after=snapshot(key);
 return same(before,after)?null:{key,before,after};
}

export function undoChange(key,change){
 if(!change||key!==change.key||!same(snapshot(key),change.after))return false;
 const {before,after}=change;
 const items=before[0]!==after[0];
 if(items)put(key,before[0]);
 try{
  if(before[1]!==after[1])put(pageOrderKey(key),before[1]);
 }catch(error){
  // A full reset may have cleared both keys. Do not leave a partial restore.
  if(items)put(key,after[0]);
  throw error;
 }
 return true;
}

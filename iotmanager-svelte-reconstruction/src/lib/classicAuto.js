import {readClassicProfiles,sameClassicScope,setClassicAutoId} from './classicProfiles.js';

export const retryDelay=attempt=>Math.min(30,2**Math.min(attempt+1,5));

const encode=text=>new TextEncoder().encode(text);
function context({name,url,prefix,username,discovery,id},ref){
 return encode(JSON.stringify(['classic-v1',ref,name,url,prefix,username,discovery,id]));
}

// Protect against copying a login to another profile. Scripts running on this
// same trusted origin can use the key, even though they cannot export it.
export async function sealLogin(profile,ref,password){
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(profile,ref)},key,encode(password));
 return {key,iv,data};
}
export async function openLogin(profile,{key,iv,data}){
 const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:context(profile,profile.autoId)},key,data);
 return new TextDecoder().decode(bytes);
}

function record(mode,operation){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('iotm.classic.login',1);
  const failed=()=>reject(Error('Хранилище автовхода недоступно'));
  request.onupgradeneeded=()=>request.result.createObjectStore('logins');
  request.onerror=failed;
  request.onblocked=failed;
  request.onsuccess=()=>{
   const db=request.result;
   try{
    const tx=db.transaction('logins',mode);
    const action=operation(tx.objectStore('logins'));
    tx.oncomplete=()=>resolve(action.result);
    tx.onabort=failed;
   }catch{failed()}
   finally{db.close()}
  };
 });
}
export function deleteLogin(ref){
 return record('readwrite',store=>store.delete(ref));
}
export function currentLogin(storage,expected){
 const state=readClassicProfiles(storage);
 const p=state.profiles.find(item=>item.name===expected.name);
 return !!expected.autoId&&p?.autoId===expected.autoId&&sameClassicScope(p,expected);
}
export async function readLogin(storage,p){
 const saved=await record('readonly',store=>store.get(p.autoId));
 const password=await openLogin(p,saved);
 if(!currentLogin(storage,p))throw Error('Профиль изменён');
 return password;
}
export async function saveLogin(storage,p,password,active){
 const ref=crypto.randomUUID();
 const value=await sealLogin(p,ref,password);
 if(!active())return;
 await record('readwrite',store=>store.put(value,ref));
 let committed=false;
 try{
  if(!active())return;
  const state=setClassicAutoId(storage,p,ref);
  committed=true;
  if(p.autoId)deleteLogin(p.autoId).catch(()=>{});
  return state.profiles;
 }finally{
  if(!committed)deleteLogin(ref).catch(()=>{});
 }
}

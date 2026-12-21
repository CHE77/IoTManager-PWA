import {classicOptions,classicDiscoveryOptions,emptyClassic} from './mqttClassic.js';
import {inspectDeviceName} from './settingsName.js';
export const CLASSIC_PROFILE_KEY='iotm.classic.profiles.v1';
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
const cleanName=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
function nameOf(label){
 if(!Number.isSafeInteger(label?.at)||label.at<=0||label.at>8640000000000000||
    inspectDeviceName(label.value).issue)return null;
 return {value:label.value,at:label.at};
}
// A display-only diagnostic. Never hydrate the live fleet from this snapshot.
function previewOf(value){
 const uint=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;
 if(!value||!Number.isSafeInteger(value.at)||value.at<=0||value.at>8640000000000000||!uint(value.uptime))return null;
 return {at:value.at,uptime:value.uptime,...(uint(value.heap)?{heap:value.heap}:{})};
}
export function normalizeClassicProfile(p){
 if(!p||typeof p!=='object')throw Error('Некорректный профиль');
 const name=cleanName(p.name,80),username=cleanName(p.username,128),discovery=p.discovery===true;
 if(!name||typeof p.url!=='string'||typeof p.prefix!=='string')throw Error('Укажите имя профиля, адрес и префикс');
 const opts=discovery?classicDiscoveryOptions(p.url,p.prefix):classicOptions(p.url,p.prefix,p.id);
 const devices=[],seen=new Set();
 for(const d of Array.isArray(p.devices)?p.devices.slice(0,100):[]){
  if(!d||!validId(d.id)||seen.has(d.id)||(!discovery&&d.id!==opts.id))continue;
  const preview=previewOf(d.preview),lastName=nameOf(d.lastName);
  seen.add(d.id);devices.push({id:d.id,name:cleanName(d.name,80),...(preview?{preview}:{}),...(lastName?{lastName}:{})});
 }
 return {name,url:opts.endpoint,prefix:opts.prefix,username,discovery,id:discovery?'':opts.id,devices};
}
export function sameClassicScope(a,b){return !!a&&!!b&&['url','prefix','username','discovery','id'].every(k=>a[k]===b[k]);}
export function readClassicProfiles(storage){
 try{const d=JSON.parse(storage.getItem(CLASSIC_PROFILE_KEY)||'{}');const profiles=[],seen=new Set();for(const raw of Array.isArray(d.profiles)?d.profiles.slice(0,20):[]){try{const p=normalizeClassicProfile(raw);
  if(typeof raw.autoId==='string'&&/^[0-9a-f-]{36}$/.test(raw.autoId))p.autoId=raw.autoId;
  if(!seen.has(p.name)){profiles.push(p);seen.add(p.name)}}catch{}}return {profiles,selected:seen.has(d.selected)?d.selected:''};}catch{return {profiles:[],selected:''};}
}
function write(storage,d){storage.setItem(CLASSIC_PROFILE_KEY,JSON.stringify(d));return d;}
export function saveClassicProfile(storage,raw){
 const p=normalizeClassicProfile(raw),d=readClassicProfiles(storage),old=d.profiles.find(x=>x.name===p.name);
 if(sameClassicScope(old,p)&&old.autoId)p.autoId=old.autoId;
 // Never copy display snapshots from a form or a different connection.
 for(const device of p.devices){
  delete device.preview;
  delete device.lastName;
  const prior=sameClassicScope(old,p)&&old.devices.find(d=>d.id===device.id);
  if(prior?.preview)device.preview=prior.preview;
  if(prior?.lastName)device.lastName=prior.lastName;
 }
 if(old&&!sameClassicScope(old,p)&&raw.devices===undefined)p.devices=[];
 else if(old&&sameClassicScope(old,p)&&raw.devices===undefined)p.devices=old.devices;
 return write(storage,{profiles:[p,...d.profiles.filter(x=>x.name!==p.name)].slice(0,20),selected:p.name});
}
// Only reference a completed IndexedDB record. Never copy a login from a form.
export function setClassicAutoId(storage,expected,id){
 const state=readClassicProfiles(storage);
 const current=state.profiles.find(p=>p.name===expected.name);
 if(!sameClassicScope(current,expected)||current.autoId!==expected.autoId)throw Error('Профиль изменён');
 if(id)current.autoId=id;
 else delete current.autoId;
 return write(storage,state);
}
export function selectClassicProfile(storage,name){const d=readClassicProfiles(storage);if(!d.profiles.some(p=>p.name===name))throw Error('Профиль не найден');return write(storage,{...d,selected:name});}
export function deleteClassicProfile(storage,name){const d=readClassicProfiles(storage),profiles=d.profiles.filter(p=>p.name!==name);return write(storage,{profiles,selected:d.selected===name?'':d.selected});}
export function rememberClassicDevices(storage,name,scope,ids,fleet){
 const d=readClassicProfiles(storage),p=d.profiles.find(x=>x.name===name);if(!sameClassicScope(p,scope))return d;
 let changed=false;
 for(const id of ids){
  if(!validId(id)||(!p.discovery&&id!==p.id))continue;
  let device=p.devices.find(x=>x.id===id);
  if(!device){
   if(p.devices.length>=100)continue;
   device={id,name:''};
   p.devices.push(device);
   changed=true;
  }
  const entry=fleet?.get(id);
  if(entry?.infoSource!=='live'||entry.infoRetained||entry.info?.id!==id)continue;
  const label=nameOf({value:entry.info.name,at:entry.infoAt});
  const old=device.lastName;
  if(!label||old&&(label.at<old.at||old.value===label.value&&label.at-old.at<30000))continue;
  device.lastName=label;
  changed=true;
 }
 return changed?write(storage,d):d;
}
export function nameClassicDevice(storage,name,scope,id,alias){
 const d=readClassicProfiles(storage),p=d.profiles.find(x=>x.name===name);if(!sameClassicScope(p,scope)||!p.devices.some(x=>x.id===id))throw Error('Сначала сохраните профиль и получите данные устройства');
 const device=p.devices.find(x=>x.id===id);
 device.name=cleanName(alias,80);
 // Explicitly switching back to an alias on older firmware clears only the display name.
 delete device.lastName;
 return write(storage,d);
}
export function forgetClassicDevice(storage,name,id){const d=readClassicProfiles(storage);return write(storage,{...d,profiles:d.profiles.map(p=>p.name===name?{...p,devices:p.devices.filter(x=>x.id!==id)}:p)});}
export function seedClassicFleet(p){return new Map((p?.devices||[]).map(d=>[d.id,{data:emptyClassic(),lastSeen:null}]));}

export function rememberClassicHeartbeat(storage,name,scope,id,heartbeat,at){
 const preview=previewOf({at,uptime:heartbeat?.uptime,heap:heartbeat?.heap});
 if(!preview)return;
 const state=readClassicProfiles(storage);
 const profile=state.profiles.find(p=>p.name===name);
 if(!sameClassicScope(profile,scope))return;
 const device=profile.devices.find(d=>d.id===id);
 if(!device||device.preview&&at>=device.preview.at&&at-device.preview.at<30000)return;
 device.preview=preview;
 write(storage,state);
}

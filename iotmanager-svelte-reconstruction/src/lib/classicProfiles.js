import {classicOptions,classicDiscoveryOptions,emptyClassic} from './mqttClassic.js';
export const CLASSIC_PROFILE_KEY='iotm.classic.profiles.v1';
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
const cleanName=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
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
  const preview=previewOf(d.preview);
  seen.add(d.id);devices.push({id:d.id,name:cleanName(d.name,80),...(preview?{preview}:{})});
 }
 return {name,url:opts.endpoint,prefix:opts.prefix,username,discovery,id:discovery?'':opts.id,devices};
}
export function sameClassicScope(a,b){return !!a&&!!b&&['url','prefix','username','discovery','id'].every(k=>a[k]===b[k]);}
export function readClassicProfiles(storage){
 try{const d=JSON.parse(storage.getItem(CLASSIC_PROFILE_KEY)||'{}');const profiles=[],seen=new Set();for(const raw of Array.isArray(d.profiles)?d.profiles.slice(0,20):[]){try{const p=normalizeClassicProfile(raw);if(!seen.has(p.name)){profiles.push(p);seen.add(p.name)}}catch{}}return {profiles,selected:seen.has(d.selected)?d.selected:''};}catch{return {profiles:[],selected:''};}
}
function write(storage,d){storage.setItem(CLASSIC_PROFILE_KEY,JSON.stringify(d));return d;}
export function saveClassicProfile(storage,raw){
 const p=normalizeClassicProfile(raw),d=readClassicProfiles(storage),old=d.profiles.find(x=>x.name===p.name);
 // Only a heartbeat on the same saved connection may supply a preview.
 for(const device of p.devices){
  delete device.preview;
  const prior=sameClassicScope(old,p)&&old.devices.find(d=>d.id===device.id);
  if(prior?.preview)device.preview=prior.preview;
 }
 if(old&&!sameClassicScope(old,p)&&raw.devices===undefined)p.devices=[];
 else if(old&&sameClassicScope(old,p)&&raw.devices===undefined)p.devices=old.devices;
 return write(storage,{profiles:[p,...d.profiles.filter(x=>x.name!==p.name)].slice(0,20),selected:p.name});
}
export function selectClassicProfile(storage,name){const d=readClassicProfiles(storage);if(!d.profiles.some(p=>p.name===name))throw Error('Профиль не найден');return write(storage,{...d,selected:name});}
export function deleteClassicProfile(storage,name){const d=readClassicProfiles(storage),profiles=d.profiles.filter(p=>p.name!==name);return write(storage,{profiles,selected:d.selected===name?'':d.selected});}
export function rememberClassicDevices(storage,name,scope,ids){
 const d=readClassicProfiles(storage),p=d.profiles.find(x=>x.name===name);if(!sameClassicScope(p,scope))return d;
 const devices=[...p.devices];for(const id of ids){if(devices.length>=100)break;if(validId(id)&&(p.discovery||id===p.id)&&!devices.some(x=>x.id===id))devices.push({id,name:''});}
 if(devices.length===p.devices.length)return d;
 return write(storage,{...d,profiles:d.profiles.map(x=>x.name===name?{...x,devices}:x)});
}
export function nameClassicDevice(storage,name,scope,id,alias){
 const d=readClassicProfiles(storage),p=d.profiles.find(x=>x.name===name);if(!sameClassicScope(p,scope)||!p.devices.some(x=>x.id===id))throw Error('Сначала сохраните профиль и получите данные устройства');
 return write(storage,{...d,profiles:d.profiles.map(x=>x.name===name?{...x,devices:x.devices.map(x=>x.id===id?{id,name:cleanName(alias,80)}:x)}:x)});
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

import {deviceAlias} from './mqttChunks.js';
import {mqttEndpoint} from './mqttSocket.js';
export const PROFILE_KEY='iotm.browser.mqtt.profiles.v1';
export const defaultProfile={name:'Web Lab',url:'ws://127.0.0.1:9001/mqtt',username:'ui'};
export function normalizeProfile(p){const name=String(p.name||'').trim(),username=String(p.username||'').trim();if(!name||name.length>80||!username||username.length>128)throw Error('Укажите имя профиля и пользователя');const url=mqttEndpoint(String(p.url||'').trim());if(new URL(url).search)throw Error('Параметры URL не поддерживаются; используйте отдельные поля авторизации');return {name,url,username,...(p.target?{target:deviceAlias(p.target)}:{})}}
export function readProfiles(storage){try{const list=JSON.parse(storage.getItem(PROFILE_KEY)||'[]');return Array.isArray(list)?list.slice(0,20).flatMap(p=>{try{return [normalizeProfile(p)]}catch{return []}}):[]}catch{return []}}
export function saveProfile(storage,p){const profile=normalizeProfile(p);const list=[profile,...readProfiles(storage).filter(x=>x.name!==profile.name)].slice(0,20);storage.setItem(PROFILE_KEY,JSON.stringify(list));return list}
export function deleteProfile(storage,name){const list=readProfiles(storage).filter(p=>p.name!==name);storage.setItem(PROFILE_KEY,JSON.stringify(list));return list}
export function reconnectDelay(attempt){return Math.min(30000,2000*2**Math.min(4,Math.max(0,attempt)))}

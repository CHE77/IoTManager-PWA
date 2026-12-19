import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {installShell} from '../scripts/shell-worker.mjs';
import {CLASSIC_PROFILE_KEY,readClassicProfiles,saveClassicProfile,rememberClassicHeartbeat,
 forgetClassicDevice,deleteClassicProfile,seedClassicFleet} from '../src/lib/classicProfiles.js';

const origin='https://app.example';
function worker(){
 const handlers={},removed=[],files=[],matches=[];
 const caches={
  keys:async()=>['other-app','iotmanager-mqtt-shell-v1-old','iotmanager-mqtt-shell-v1-current'],
  delete:async key=>removed.push(key),
  open:async()=>({addAll:async requests=>files.push(...requests),
   match:async key=>{matches.push(key);return 'cached';}})
 };
 installShell({location:{origin},caches,addEventListener:(name,fn)=>handlers[name]=fn},'current',
  {'/index.html':'sha256-abc','/assets/app.js':'sha256-def'});
 function request(path,{method='GET',headers={},mode='navigate'}={}){
  let reply;
  handlers.fetch({request:{url:new URL(path,origin).href,method,mode,headers:new Headers(headers)},
   respondWith:value=>reply=value});
  return reply;
 }
 function lifecycle(kind){
  let job;
  handlers[kind]({waitUntil:value=>job=value});
  return job;
 }
 return {lifecycle,matches,files,removed,request};
}
test('only integrity-checked, credential-free build resources enter the shell',async()=>{
 const w=worker();
 await w.lifecycle('install');
 assert.deepEqual(w.files.map(f=>f.url),[origin+'/index.html',origin+'/assets/app.js']);
 for(const f of w.files){
  assert.equal(f.method,'GET');assert.equal(f.credentials,'omit');assert.equal(f.redirect,'error');
  assert.equal(f.cache,'reload');assert.match(f.integrity,/^sha256-/);
 }
 await w.lifecycle('activate');
 assert.deepEqual(w.removed,['iotmanager-mqtt-shell-v1-old']);
});
test('only the exact MQTT launch navigation and build assets use the cache',async()=>{
 const w=worker();
 assert.equal(await w.request('/?mode=mqtt-classic'),'cached');
 assert.equal(await w.request('/assets/app.js',{mode:'cors'}),'cached');
 for(const path of ['/','/index.html','/?mode=mqtt-classic&extra=1','/?mode=esp-proxy','/settings.json','/control',
  '/lab-fs/config.json','/api','/ws','https://other.example/?mode=mqtt-classic']){
  assert.equal(w.request(path),undefined);
  assert.equal(w.request(path,{mode:'cors'}),undefined);
 }
 for(const method of ['POST','PUT','DELETE','PATCH'])assert.equal(w.request('/?mode=mqtt-classic',{method}),undefined);
 for(const headers of [{authorization:'test'},{range:'bytes=0-3'}])assert.equal(w.request('/?mode=mqtt-classic',{headers}),undefined);
 assert.equal(w.request('/assets/app.js?private=1',{mode:'cors'}),undefined);
 assert.deepEqual(w.matches,[origin+'/index.html',origin+'/assets/app.js']);
});
test('standalone launcher has both icon sizes and a separate maskable PNG',async()=>{
 const manifest=JSON.parse(await readFile('public/manifest.webmanifest','utf8'));
 assert.equal(manifest.display,'standalone');
 assert.equal(manifest.start_url,'/?mode=mqtt-classic');
 assert.deepEqual(manifest.icons.map(i=>i.sizes),['192x192','512x512','512x512']);
 assert.equal(manifest.icons[2].purpose,'maskable');
 for(const icon of manifest.icons){
  const bytes=await readFile('public'+icon.src);
  assert.equal(bytes.subarray(1,4).toString(),'PNG');
  assert.equal(bytes.readUInt32BE(16)+'x'+bytes.readUInt32BE(20),icon.sizes);
 }
});

const scope={name:'Lab',prefix:'/demo',url:'wss://lab.example/mqtt',discovery:true,username:'local',id:''};
function fixture(){
 const values=new Map();
 const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
 saveClassicProfile(storage,{...scope,devices:[{id:'A'},{id:'B'}]});
 return {storage,profile:()=>readClassicProfiles(storage).profiles[0]};
}
test('only timestamp, uptime and optional heap survive in a saved preview',()=>{
 const {storage,profile}=fixture();
 const heartbeat={uptime:12,heap:7000,session:77,seq:2,secret:'private',values:{vbtn:1},password:'private'};
 rememberClassicHeartbeat(storage,'Lab',scope,'A',heartbeat,1000);
 assert.deepEqual(profile().devices[0].preview,{at:1000,uptime:12,heap:7000});
 assert.doesNotMatch(storage.getItem(CLASSIC_PROFILE_KEY),/private|session|seq|secret|password|values|vbtn/);
 const entry=seedClassicFleet(profile()).get('A');
 assert.equal(entry.lastSeen,null);assert.equal(entry.heartbeat,undefined);assert.equal(entry.data.state,'unknown');
 rememberClassicHeartbeat(storage,'Lab',scope,'A',{uptime:13},2000);
 assert.equal(profile().devices[0].preview.at,1000);
 rememberClassicHeartbeat(storage,'Lab',scope,'A',{uptime:42,heap:'ignored'},31000);
 assert.deepEqual(profile().devices[0].preview,{at:31000,uptime:42});
 assert.equal(profile().devices[1].preview,undefined);
 forgetClassicDevice(storage,'Lab','A');
 assert.doesNotMatch(storage.getItem(CLASSIC_PROFILE_KEY),/preview/);
});
test('offline data cannot follow profile changes, forgotten IDs or invalid payloads',()=>{
 const {storage,profile}=fixture();
 for(const change of [{url:'wss://other.example/'},{prefix:'/other'},{username:'other'},{discovery:false}]){
  rememberClassicHeartbeat(storage,'Lab',{...scope,...change},'A',{uptime:1},123);
 }
 for(const uptime of [-1,'12',null,4294967296])rememberClassicHeartbeat(storage,'Lab',scope,'A',{uptime},123);
 assert.equal(profile().devices[0].preview,undefined);
 rememberClassicHeartbeat(storage,'Lab',scope,'A',{uptime:1},123);
 saveClassicProfile(storage,{...profile(),prefix:'/changed'});
 assert.equal(profile().devices[0].preview,undefined);
 deleteClassicProfile(storage,'Lab');
 assert.equal(profile(),undefined);
});

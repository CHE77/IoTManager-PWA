import test from 'node:test';
import assert from 'node:assert/strict';
import {currentLogin,openLogin,retryDelay,sealLogin} from '../src/lib/classicAuto.js';
import {deleteClassicProfile,saveClassicProfile,setClassicAutoId} from '../src/lib/classicProfiles.js';

const profile={name:'Home',url:'wss://broker.example/mqtt',username:'viewer',prefix:'/iot',discovery:false,id:'esp1'};
const store=()=>({raw:null,getItem(){return this.raw},setItem(_,value){this.raw=value}});

test('Classic automatic login is bound to the exact normalized profile and record',async()=>{
 const ref=crypto.randomUUID();
 const record=await sealLogin(profile,ref,'пример пароля');
 const saved={...profile,autoId:ref};
 assert.equal(record.key.extractable,false);
 assert.equal(await openLogin(saved,structuredClone(record)),'пример пароля');
 for(const changed of [{url:'wss://other.example/mqtt'},{name:'Office'},{username:'reader'},
   {discovery:true},{prefix:'/other'},{id:'esp2'},{autoId:crypto.randomUUID()}]){
  await assert.rejects(openLogin({...saved,...changed},record));
 }
 const empty=await sealLogin(profile,ref,'');
 assert.equal(await openLogin(saved,empty),'');
});

test('manual profile writes cannot inject an automatic login or restore a removed one',()=>{
 const local=store(),ref=crypto.randomUUID();
 const p=saveClassicProfile(local,{...profile,autoId:ref,password:'never-store-this'}).profiles[0];
 assert.equal(p.autoId,undefined);
 const saved=setClassicAutoId(local,p,ref).profiles[0];
 assert.ok(currentLogin(local,saved));
 assert.doesNotMatch(local.raw,/password|never-store-this/);
 assert.equal(saveClassicProfile(local,profile).profiles[0].autoId,ref);
 setClassicAutoId(local,saved,null);
 assert.equal(currentLogin(local,saved),false);
 assert.throws(()=>setClassicAutoId(local,saved,crypto.randomUUID()));
 setClassicAutoId(local,p,ref);
 assert.equal(saveClassicProfile(local,{...profile,prefix:'/new'}).profiles[0].autoId,undefined);
 assert.equal(currentLogin(local,saved),false);
 deleteClassicProfile(local,p.name);
 assert.throws(()=>setClassicAutoId(local,p,ref));
});

test('Classic reconnect delay grows up to thirty seconds',()=>{
 assert.deepEqual([0,1,2,3,4,5,1000].map(retryDelay),[2,4,8,16,30,30,30]);
});

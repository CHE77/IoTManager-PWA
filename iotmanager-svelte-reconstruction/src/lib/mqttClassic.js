import {CLASSIC_CHART_BYTES,parseClassicChart,mergeClassicChart,boundClassicChartFleet} from './classicCharts.js';
import {mqttEndpoint} from './mqttSocket.js';
import {inspectDeviceName} from './settingsName.js';
const infoDecoder=new TextDecoder('utf-8',{fatal:true});
import {number,rangeSpec,optionsFor,inputDisplay} from './widgets.js';
const segment=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(s);
// Firmware releases may carry both a prerelease and dot-separated build metadata.
const extendedVersionPattern=/^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
export function classicOptions(url,prefix,id){
 const endpoint=mqttEndpoint(url.trim());
 if(new URL(endpoint).search||!/^\/[A-Za-z0-9_-]{1,100}$/.test(prefix)||!segment(id))throw Error('Укажите префикс вида /IoTmanager и точный ID устройства.');
 const root=prefix+'/'+id;
 return {endpoint,prefix,id,root,topics:[root+'/config',root+'/+/status',root+'/state'],extendedTopics:[root+'/info',root+'/heartbeat']};
}
export function classicPacket(opts,topic,payload,retained=false){
 if(typeof topic!=='string'||!topic.startsWith(opts.root+'/')||payload.length>CLASSIC_CHART_BYTES)return null;
 const tail=topic.slice(opts.root.length+1);let data;
 try{
  if(tail==='info'&&payload.length>1024)return null;
  const text=tail==='info'&&payload instanceof Uint8Array?infoDecoder.decode(payload):String(payload);
  data=JSON.parse(text);
 }catch{return null}
 if(!data||typeof data!=='object'||Array.isArray(data))return null;
 if(tail==='state')return typeof data.status==='string'?{kind:'state',value:data.status,retained}:null;
 if(tail==='info'){
  if(data.id!==opts.root.split('/').pop()||inspectDeviceName(data.name).issue||data.protocol!==1||!Array.isArray(data.capabilities)||data.capabilities.length>16||!data.capabilities.includes('info'))return null;
  const value={id:data.id,name:data.name,protocol:1,capabilities:data.capabilities.filter(x=>['info','heartbeat','rpc-disabled','rpc-key-proof'].includes(x))};
  for(const k of ['platform','build'])if(typeof data[k]==='string'&&data[k].length<=80)value[k]=data[k];
  if(Number.isSafeInteger(data.firmware)&&data.firmware>=0)value.firmware=data.firmware;
  if(typeof data.extendedVersion==='string'&&data.extendedVersion.length<=48&&extendedVersionPattern.test(data.extendedVersion))value.extendedVersion=data.extendedVersion;
  if(typeof data.gitRevision==='string'&&/^(?:unknown|[0-9a-f]{7,40}(?:-dirty)?)$/.test(data.gitRevision))value.gitRevision=data.gitRevision;
  return {kind:'info',value,retained};
 }
 if(tail==='heartbeat'){
  const uint=v=>Number.isInteger(v)&&v>=0&&v<=0xffffffff;
  if(retained||payload.length>512||!uint(data.session)||!data.session||!uint(data.seq)||!uint(data.uptime)||('heap' in data&&!uint(data.heap)))return null;
  const value={session:data.session,seq:data.seq,uptime:data.uptime};if('heap' in data)value.heap=data.heap;
  return {kind:'heartbeat',value,retained:false};
 }
 if(retained)return null; // layout/status must be observed in the current session
 if(tail==='config'){
  if(payload.length>262144)return null;
  const id=typeof data.topic==='string'&&data.topic.startsWith(opts.root+'/')?data.topic.slice(opts.root.length+1):null;
  if(!segment(id)||typeof data.widget!=='string'||typeof data.name!=='string')return null;
  return {kind:'widget',id,value:data};
 }
 const parts=tail.split('/');if(parts.length!==2||parts[1]!=='status'||!segment(parts[0])||!Object.hasOwn(data,'status'))return null;
 if(Array.isArray(data.status)){const value=parseClassicChart(data,topic);return value?{kind:'chart',id:parts[0],value}:null;}
 if(payload.length>262144)return null;
 if(typeof data.status!=='string'&&typeof data.status!=='number'&&typeof data.status!=='boolean')return null;
 return {kind:'status',id:parts[0],value:data.status};
}
export function reduceClassic(prev,p){
 if(!p)return prev;
 if(p.kind==='state'){
  if(p.value==='offline')return {...prev,state:'offline',retainedState:p.retained,values:Object.create(null)};
  // Legacy retained online/state is not fresh evidence; only actual widget/status restores control.
  return prev;
 }
 if(p.kind==='widget'){
  const i=prev.layout.findIndex(w=>w.topic===p.value.topic&&w.widget===p.value.widget);
  if(i<0&&prev.layout.length>=500)return prev;
  const layout=[...prev.layout];if(i<0)layout.push(p.value);else layout[i]=p.value;
  layout.sort((a,b)=>(Number(a.order)||0)-(Number(b.order)||0));return {...prev,layout,received:true,state:'observed'};
 }
 if(p.kind==='chart'){
  // Accept history only for a chart advertised by this device.
  if(!prev.layout.some(w=>w.widget==='chart'&&w.topic===p.value.topic))return prev;
  return {...prev,charts:mergeClassicChart(prev.charts||{},p.value)};
 }
 if(p.kind==='status'){
  if(!Object.hasOwn(prev.values,p.id)&&Object.keys(prev.values).length>=1000)return prev;
  return {...prev,values:{...prev.values,[p.id]:p.value},received:true,state:'observed'};
 }
 return prev;
}
export const emptyClassic=()=>({layout:[],charts:Object.create(null),values:Object.create(null),received:false,state:'unknown',retainedState:false});

// The layout advertises widget capabilities; the broker ACL authorizes actual commands.
// Classic has no source config or scenario and cannot identify GPIO vs virtual modules.
export const CLASSIC_TEST_ID='10995488-1458208';
export const CLASSIC_TEST_BUTTON='vbtn34';
export function classicBinary(v){return (typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&[0,1].includes(Number(v))?String(Number(v)):null}
// Bound MQTT payloads for small controllers. HELLO is a special command in
// legacy firmware even on control topics, so do not emit it as a widget value.
const safePayload=v=>{
 if(typeof v!=='string'||v.includes('\0')||v.startsWith('HELLO')||new TextEncoder().encode(v).length>128)return false;
 // Firmware interprets JSON objects with status as an envelope, not literal text.
 try{const parsed=JSON.parse(v);if(parsed&&typeof parsed==='object'&&Object.hasOwn(parsed,'status'))return false;}catch{}
 return true;
};
const numeric=v=>typeof v==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)&&Number.isFinite(Number(v));
function validDate(v){if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000'))return false;const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v;}
function validTime(v){return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);}
function controlWidget(opts,data,id){
 if(!opts||!/^\/[A-Za-z0-9_-]{1,100}$/.test(opts.prefix)||!segment(opts.id)||opts.root!==opts.prefix+'/'+opts.id||!segment(id)||data?.state!=='observed'||!Object.hasOwn(data.values,id))return null;
 // Date selection for historical loggers has module-specific wire formats.
 if(id.endsWith('-date')&&data.layout.some(w=>w.widget==='chart'&&w.topic===opts.root+'/'+id.slice(0,-5)))return null;
 const matches=data.layout.filter(w=>w.topic===opts.root+'/'+id);
 return matches.length===1?matches[0]:null;
}
function widgetMode(w){
 if(w?.widget==='toggle')return 'toggle';
 if(w?.widget==='btn')return 'action';
 if(w?.widget==='range')return 'range';
 if(w?.widget==='select')return 'select';
 if(w?.widget==='input'&&['number','text','time','date'].includes(w.type))return w.type;
 return null;
}
function validRange(w){const spec=rangeSpec(w);return Number.isSafeInteger(Math.ceil(spec.rawMin))&&Number.isSafeInteger(Math.floor(spec.rawMax))&&Math.ceil(spec.rawMin)<=Math.floor(spec.rawMax);}
export function classicControlAllowed(opts,data,id=CLASSIC_TEST_BUTTON){
 const w=controlWidget(opts,data,id),mode=widgetMode(w);
 if(!mode)return false;
 if(mode==='toggle')return classicBinary(data.values[id])!==null;
 if(mode==='action')return safePayload(String(w.send??'1'))&&String(w.send??'1')!=='';
 if(mode==='range')return validRange(w)&&number(data.values[id])!==null;
 if(mode==='select')return optionsFor(w).some(o=>safePayload(o.value)&&o.value!=='');
 return true;
}
export function classicControllableIds(opts,data){
 if(!opts||!data)return [];
 return data.layout.map(w=>typeof w.topic==='string'&&w.topic.startsWith(opts.root+'/')?w.topic.slice(opts.root.length+1):null).filter(id=>classicControlAllowed(opts,data,id));
}
function sameValue(mode,actual,expected){
 if(mode==='toggle')return classicBinary(actual)===expected;
 if(mode==='range'||mode==='number')return number(actual)!==null&&numeric(expected)&&Number(actual)===Number(expected);
 if(mode==='select')return String(actual)===expected;
 if(mode==='date')return typeof actual==='string'&&inputDisplay({type:'date'},actual)===expected;
 if(mode==='text'||mode==='time')return typeof actual==='string'&&actual===expected;
 return false;
}
export function classicControlMode(opts,data,id){return widgetMode(controlWidget(opts,data,id));}
export function classicControlCommand(opts,data,id,value){
 if(!classicControlAllowed(opts,data,id)||!safePayload(value))throw Error('Нет свежего состояния доступного виджета или недопустимое значение.');
 const w=controlWidget(opts,data,id),mode=widgetMode(w);let valid=false;
 switch(mode){
  case 'toggle':valid=['0','1'].includes(value);break;
  case 'action':valid=value===String(w.send??'1');break;
  case 'range':{const spec=rangeSpec(w);valid=numeric(value)&&Number.isSafeInteger(Number(value))&&Number(value)>=Math.ceil(spec.rawMin)&&Number(value)<=Math.floor(spec.rawMax);break;}
  case 'select':valid=value!==''&&optionsFor(w).some(o=>o.value===value);break;
  case 'number':valid=numeric(value);break;
  case 'text':valid=true;break;
  case 'time':valid=validTime(value);break;
  case 'date':valid=validDate(value);break;
 }
 if(!valid)throw Error('Значение не соответствует типу или допустимому диапазону виджета.');
 if(mode!=='action'&&sameValue(mode,data.values[id],value))throw Error('Виджет уже имеет это значение.');
 return {topic:opts.root+'/'+id+'/control',payload:value,options:{qos:0,retain:false}};
}
export function classicControlObserved(p,expected,id=CLASSIC_TEST_BUTTON,mode='toggle'){return p?.kind==='status'&&p.id===id&&sameValue(mode,p.value,expected);}

// Discovery is scoped to one prefix; the broker ACL determines visible devices.
export function classicDiscoveryOptions(url,prefix){
 const o=classicOptions(url,prefix,'discovery');
 return {...o,id:null,root:null,topics:[prefix+'/+/config',prefix+'/+/+/status',prefix+'/+/state'],extendedTopics:[prefix+'/+/info',prefix+'/+/heartbeat']};
}
export function classicDiscoveryPacket(opts,topic,payload,retained=false){
 if(typeof topic!=='string'||!topic.startsWith(opts.prefix+'/'))return null;
 const id=topic.slice(opts.prefix.length+1).split('/')[0];
 if(!segment(id))return null;
 const packet=classicPacket({root:opts.prefix+'/'+id},topic,payload,retained);
 return packet?{device:id,packet}:null;
}
export const emptyClassicFleet=()=>new Map();
export function reduceClassicFleet(fleet,event,now=Date.now()){
 if(!event)return fleet;
 const {device,packet}=event;
 if(!segment(device)||!packet||(!fleet.has(device)&&fleet.size>=100))return fleet;
 const old=fleet.get(device)||{data:emptyClassic(),lastSeen:null};
 if(packet.kind==='info'){
  // A cached retained packet is not fresh evidence of a local rename.
  if(packet.retained&&old.infoSource==='live')return fleet;
  const next=new Map(fleet);next.set(device,{...old,info:packet.value,infoAt:now,infoRetained:!!packet.retained,infoSource:packet.retained?'retained':'live'});return next;
 }
 if(packet.kind==='heartbeat'){
  const h=packet.value,prior=old.heartbeat;
  // MQTT is ordered per publisher/topic; ignore duplicate or older sequence in same session.
  if(prior&&prior.session===h.session&&((h.seq-prior.seq)>>>0)>=0x80000000)return fleet;
  if(prior&&prior.session===h.session&&h.seq===prior.seq)return fleet;
  const reset=!!prior&&prior.session!==h.session||['offline','stale','broker_lost'].includes(old.data.state);
  const data={...old.data,state:'observed',received:true,...(reset?{values:Object.create(null)}:{})};
  const next=new Map(fleet);next.set(device,{...old,data,heartbeat:h,heartbeatAt:now,lastSeen:now,needsSync:!!old.needsSync||reset||(!prior&&!old.data.layout.length)});return next;
 }
 // A retained LWT can precede or follow retained metadata on subscribe; do not
 // let it overwrite a heartbeat already seen live in this connection.
 if(packet.kind==='state'&&packet.retained&&old.heartbeatAt!=null)return fleet;
 let data=reduceClassic(old.data,packet);
 if(old.heartbeat&&classicLivePacket(packet)&&['offline','suspect','stale'].includes(old.data.state))data={...data,state:old.data.state};
 if(packet.kind==='chart'&&data===old.data)return fleet;
 const next=new Map(fleet);
 next.set(device,{...old,data,lastSeen:classicLivePacket(packet)?now:old.lastSeen});
 if(packet.kind==='chart')return boundClassicChartFleet(next,device,packet.value.topic);
 return next;
}

// HELLO has no correlation ID or end marker. A fresh valid layout/status
// during the observation window is evidence of activity, not a guaranteed ACK.
export const CLASSIC_PROBE_INTERVAL=60000;
export const CLASSIC_PROBE_WINDOW=5000;
export function classicLivePacket(packet){return !!packet&&!packet.retained&&['widget','status'].includes(packet.kind);}
export function finishClassicProbe(fleet,startedAt,responded=null){
 const next=new Map(fleet);
 for(const [id,entry] of fleet){
  if(entry.data.state==='offline'||entry.heartbeat)continue;
  const live=responded?responded.has(id):entry.lastSeen!==null&&entry.lastSeen>=startedAt;
  if(!live)next.set(id,{...entry,data:{...entry.data,state:'stale',values:Object.create(null)}});
 }
 return next;
}
export const HEARTBEAT_SUSPECT_MS=35000,HEARTBEAT_STALE_MS=50000;
export function tickClassicHeartbeat(fleet,now=Date.now()){
 let next=fleet;
 for(const [id,e] of fleet){
  if(e.heartbeatAt==null||['offline','broker_lost'].includes(e.data.state))continue;
  const elapsed=now-e.heartbeatAt;
  const state=elapsed>=HEARTBEAT_STALE_MS?'stale':elapsed>=HEARTBEAT_SUSPECT_MS?'suspect':e.data.state;
  if(state===e.data.state)continue;
  if(next===fleet)next=new Map(fleet);
  next.set(id,{...e,data:{...e.data,state,...(state==='stale'?{values:Object.create(null)}:{})}});
 }
 return next;
}
export function classicNeedsProbe(fleet){return !fleet.size||[...fleet.values()].some(e=>!e.heartbeat||e.needsSync);}
export function beginClassicProbe(fleet){return new Map([...fleet].map(([id,e])=>[id,{...e,needsSync:false}]));}
export function classicDeviceName(entry,alias,id){return entry?.info?.name||alias||id||'—';}
// Protocol 1 has no generation in /info. A different retained name on
// reconnect might be older or newer. Show both until a new publication.
export function classicNameView(entry,device,id,online){
 const saved=device?.id===id?device:null;
 const last=saved?.lastName;
 const reported=entry?.info?.name;
 const conflict=!!last&&entry?.infoRetained&&reported!==last.value;
 if(last&&(!reported||conflict)){
  return {name:last.value,source:'Последняя публикация /info в этом браузере',
   at:last.at,cached:true,brokerName:conflict?reported:null};
 }
 return {name:classicDeviceName(entry,saved?.name,id),at:entry?.infoAt,
  source:reported?classicInfoSource(entry,online):saved?.name?'Локальный псевдоним':'ID контроллера',
  cached:false,brokerName:null};
}
export function classicInfoSource(entry,brokerOnline){
 if(!entry?.info)return 'Нет сведений';
 if(!brokerOnline||entry.infoSource==='previous')return 'Из предыдущего подключения';
 return entry.infoSource==='live'?'Новая публикация в текущем подключении':'Retained · сохранено брокером';
}
export function classicBrokerLost(fleet){
 return new Map([...fleet].map(([id,entry])=>[id,{...entry,infoSource:entry.info?'previous':undefined,data:{...entry.data,state:'broker_lost',values:Object.create(null)}}]));
}
export function classicAvailability(entry,brokerOnline){
 if(!brokerOnline)return 'Брокер недоступен';
 switch(entry?.data.state){
  case 'observed':return entry.heartbeat?'На связи · heartbeat':'На связи · свежие данные';
  case 'suspect':return 'Heartbeat задерживается';
  case 'offline':return 'Offline · сообщение LWT/state';
  case 'stale':return entry.heartbeat?'Нет heartbeat':'Нет ответа на HELLO';
  default:return 'Ожидание свежих данных';
 }
}

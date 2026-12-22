import {draftChecker,previewResult} from './localScenarioPreview.js';
import {digest} from './mqttChunks.js';
import {LabTransport} from './transport.js';
import {maxScenarioBytes} from './localScenario.js';
import {compareItems,itemWeight} from './config.js';
import {layoutRoot,validOrder} from './displayOrder.js';

const configFrames=['itemsj','widget','config','settin'];
const configHeader=new TextEncoder().encode('config|0012|');
const scenarioHeader=new TextEncoder().encode('scenar|0012|');
const publicFrames=new Set(['connection','params','status','charta','chartb','error']);
const requests=new Set(['/','/params','/charts','/pi','/auth','/config']);
const text=value=>typeof value==='string'?value:'';

// Project only the fields used by the read-only view. The controller also sends
// private settings, module parameters and (for nonempty files) a scenario.
export function localRows(frames,layout){
 const {itemsj,widget,config,settin}=frames;
 const id=text(settin?.id),prefix=settin?.mqttPrefix;
 if(!id||typeof prefix!=='string'||!Array.isArray(itemsj)||!Array.isArray(widget)||
    !Array.isArray(config)||!validOrder(config.map(item=>item?.id)))throw Error('invalid snapshot');
 const root=prefix+'/'+id;
 if(layout.length&&layoutRoot(layout)!==root)throw Error('different controller');
 const byTopic=new Map(layout.map(w=>[w.topic,w]));
 const rows=config.map((item,sourceIndex)=>{
  const view=byTopic.get(root+'/'+item.id);
  const name=text(item.widget);
  const template=widget.find(w=>w?.name===name);
  return {
   sourceIndex,id:item.id,subtype:text(item.subtype),label:text(item.descr),descr:text(item.descr),
   page:text(item.page),widget:name==='nil'?'':name,renderer:text(template?.widget),
   order:itemWeight(Object.hasOwn(item,'order')?item.order:view?.w)
  };
 });
 rows.sort(compareItems);
 return {id,root,rows};
}

export class LocalTransport extends LabTransport {
 constructor(url,Socket=globalThis.WebSocket){
  super(url,Socket,true);
  this.previewSources=new WeakMap();
 }
 send(cmd,value){
  if(!requests.has(cmd))throw Error('Только чтение');
  super.send(cmd,value);
 }
 emit(msg){
  if(publicFrames.has(msg.header))super.emit(msg);
 }
 receive(raw){
  const capture=this.configRead?.scenario;
  const p=this.pending;
  if(typeof raw==='string'&&raw.startsWith('/scncheck|')){
   if(!p?.previewId||this.socket!==this.authSocket)return;
   const result=previewResult(raw,p.previewId,p.lines);
   if(!result)return;
   clearTimeout(p.timer);
   this.pending=null;
   p.resolve(result);
   return;
  }
  if(capture&&p?.cmd==='/config'&&raw==='/scncap|1'){
   if(!capture.next&&this.socket===this.authSocket&&globalThis.crypto?.subtle)
    capture.previewSocket=this.socket;
   return;
  }
  if(this.configRead&&p?.cmd==='/config'&&typeof raw!=='string'){
   // The browser reassembles standard WS fragments. Keep the original bytes
   // only for this explicit read, before generic UTF-8 decoding strips the BOM.
   const bytes=raw instanceof Uint8Array?raw:new Uint8Array(raw);
   const header=String.fromCharCode(...bytes.subarray(0,6));
   if(header==='config'&&capture?.previewSocket&&configHeader.every((v,i)=>bytes[i]===v))
    capture.hash=digest(bytes.subarray(configHeader.length)).catch(()=>null);
   if(header==='scenar'){
    if(!capture)return;
    if(capture.file||capture.invalid||capture.next!==configFrames.indexOf('settin')||
       !scenarioHeader.every((v,i)=>bytes[i]===v))capture.invalid=true;
    else if(bytes.length-scenarioHeader.length>maxScenarioBytes)capture.oversize=true;
    else capture.file=new Blob([bytes.subarray(scenarioHeader.length)],{type:'text/plain;charset=utf-8'});
    return;
   }
   if(capture&&configFrames.includes(header)){
    if(header!==configFrames[capture.next])capture.invalid=true;
    capture.next++;
   }
  }
  super.receive(raw);
 }
 async readScenario(layout,snapshot){
  const capture={next:0};
  let current;
  try{current=await this.readElements(layout,capture)}
  catch{throw Error('Не удалось получить полный ответ ESP. Проверьте подключение.')}
  if(!current)throw Error('ESP запрашивает вход. Обновите конфигурацию и войдите заново.');
  if(current.root!==snapshot.root||JSON.stringify(current.rows)!==JSON.stringify(snapshot.rows))
   throw Error('Состав или параметры элементов изменились. Обновите конфигурацию.');
  if(capture.invalid||capture.next!==configFrames.length)
   throw Error('Нарушен порядок или формат пакетов сценария.');
  if(capture.oversize)throw Error('Файл на ESP больше 512 КБ.');
  if(!capture.file?.size)throw Error('ESP не передал сценарий. Файл может быть пуст или недоступен.');
  const hash=await capture.hash;
  if(hash&&this.authSocket===capture.previewSocket&&this.socket===capture.previewSocket)
   this.previewSources.set(capture.file,draftChecker(this,this.socket,hash,capture.file));
  return capture.file;
 }
 async readElements(layout,scenario=null){
  const ws=this.socket;
  if(this.closed||ws?.readyState!==1||this.pending||this.authWait||this.configRead)throw Error('inactive');
  if(this.authRequired&&this.authSocket!==ws)return null;
  this.configRead={scenario};
  try{
   // settin is the last frame. A zero-byte scenario produces no scenar frame.
   const frames=await this.request('/config',configFrames);
   if(this.closed||ws!==this.socket||ws.readyState!==1)throw Error('inactive');
   return localRows(frames,layout);
  }catch(error){
   if(!this.closed&&ws===this.socket&&ws.readyState===1&&this.authRequired&&this.authSocket!==ws)return null;
   // Frames have no request ID. Never reuse a partial reply on a later read.
   if(!this.closed&&ws===this.socket&&ws.readyState===1)this.close();
   throw error;
  }finally{this.configRead=null}
 }
 async login(user,password){
  const ws=this.socket;
  if(this.closed||ws?.readyState!==1||!this.authRequired||this.pending||this.authWait||
     !user||user.includes(':')||!password)throw Error('invalid login');
  await this.authenticate(user+':'+password,ws);
  if(this.closed||ws!==this.socket||ws!==this.authSocket||ws.readyState!==1)throw Error('inactive');
 }
}

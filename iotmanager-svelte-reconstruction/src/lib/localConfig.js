import {LabTransport} from './transport.js';
import {compareItems,itemWeight} from './config.js';
import {layoutRoot,validOrder} from './displayOrder.js';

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
 }
 send(cmd,value){
  if(!requests.has(cmd))throw Error('Только чтение');
  super.send(cmd,value);
 }
 emit(msg){
  if(publicFrames.has(msg.header))super.emit(msg);
 }
 async readElements(layout){
  const ws=this.socket;
  if(this.closed||ws?.readyState!==1||this.pending||this.authWait)throw Error('inactive');
  if(this.authRequired&&this.authSocket!==ws)return null;
  try{
   // settin is the last frame. A zero-byte scenario produces no scenar frame.
   const frames=await this.request('/config',['itemsj','widget','config','settin']);
   if(this.closed||ws!==this.socket||ws.readyState!==1)throw Error('inactive');
   return localRows(frames,layout);
  }catch(error){
   if(!this.closed&&ws===this.socket&&ws.readyState===1&&this.authRequired&&this.authSocket!==ws)return null;
   // Frames have no request ID. Never reuse a partial reply on a later read.
   if(!this.closed&&ws===this.socket&&ws.readyState===1)this.close();
   throw error;
  }
 }
 async login(user,password){
  const ws=this.socket;
  if(this.closed||ws?.readyState!==1||!this.authRequired||this.pending||this.authWait||
     !user||user.includes(':')||!password)throw Error('invalid login');
  await this.authenticate(user+':'+password,ws);
  if(this.closed||ws!==this.socket||ws!==this.authSocket||ws.readyState!==1)throw Error('inactive');
 }
}

import {validateVirtualButton,buttonValue,buttonStatus,TEST_BUTTON} from './virtualButtonTest.js';
import {trace} from './trace.js';
import {decodeFrame,message,protocolError} from './protocol.js';
import {canonical,cleanConfig,makeLayout} from './config.js';
import {assertUnchanged,baseline} from './diagnostics.js';
import {readLabSnapshot,preparePayload,reviewDraft} from './configDraft.js';
import {transactionId,commitWithRecovery} from './transactions.js';
// Transport for Web Lab 0.3. No real ESP writes by default.
export class LabTransport {
  constructor(url,WebSocketClass=globalThis.WebSocket,readOnly=false,scenarioReader=null){this.requestTimeout=8000;this.connectTimeout=5000;this.pingTimeout=8000;this.pingAt=null;this.scenarioReader=scenarioReader;this.readOnly=readOnly;this.authWait=null;this.authSocket=null;this.authRequired=false;this.tokenProvider=null;this.nextConnectAt=0;this.closed=false;this.url=url;this.WS=WebSocketClass;this.socket=null;this.pending=null;this.listeners=new Set;this.state='offline';this.busy=false}
  subscribe(fn){this.listeners.add(fn);return ()=>this.listeners.delete(fn)}
  emit(event){for(const fn of this.listeners)fn(event)}
  setState(state){this.state=state;this.emit({header:'connection',data:state})}
  connect(){
    if(this.closed)return Promise.reject(protocolError('Транспорт остановлен'));
    if(this.socket?.readyState===1)return Promise.resolve();if(this.connecting)return this.connecting;
    const run=async()=>{if(this.readOnly&&this.nextConnectAt>Date.now())await new Promise(r=>setTimeout(r,this.nextConnectAt-Date.now()));if(this.closed)throw protocolError('Транспорт остановлен');
      trace('ws_connect');this.setState('connecting');this.authSocket=null;this.pingAt=null;
      return new Promise((resolve,reject)=>{const ws=new this.WS(this.url);this.socket=ws;ws.binaryType='arraybuffer';
        const current=()=>this.socket===ws&&!this.closed;
        const timer=setTimeout(()=>{reject(protocolError('Тайм-аут подключения'));ws.close()},this.connectTimeout);
        ws.onopen=()=>{clearTimeout(timer);if(!current()){ws.close();reject(protocolError('Соединение заменено'));return}trace('ws_open');this.setState('online');clearInterval(this.heartbeat);this.heartbeat=setInterval(()=>this.heartbeatTick(ws),2000);this.heartbeat?.unref?.();resolve()};
        ws.onerror=()=>{clearTimeout(timer);const e=protocolError('Ошибка WebSocket');reject(e);if(!current())return;trace('ws_error');this.rejectPending(e);this.finishAuth(e);ws.close()};
        ws.onclose=event=>{clearTimeout(timer);const e=protocolError('Соединение WebSocket закрыто');reject(e);if(!current())return;trace('ws_close',{code:event?.code});clearInterval(this.heartbeat);this.pingAt=null;this.authSocket=null;this.nextConnectAt=Date.now()+1000;this.setState('offline');this.rejectPending(e);this.finishAuth(e)};
        ws.onmessage=e=>{if(current())this.receive(e.data)};
      });
    };this.connecting=run().finally(()=>{this.connecting=null});return this.connecting;
  }
  async ensureAuth(cmd){
    if(!this.readOnly||!this.authRequired||['/','/params','/charts','/devlist','/pi','/tst','/auth'].includes(cmd))return;
    const ws=this.socket;if(this.authSocket===ws)return;
    if(!this.tokenProvider)throw protocolError('Требуется повторная авторизация WebSocket. Откройте раздел «Вход»');
    const token=await this.tokenProvider();if(!token)throw protocolError('Требуется повторная авторизация WebSocket. Откройте раздел «Вход»');
    if(this.socket!==ws||ws?.readyState!==1)throw protocolError('Соединение WebSocket изменилось при авторизации');
    await this.authenticate(token,ws);
  }
  heartbeatTick(ws=this.socket,now=Date.now()){if(ws?.readyState!==1||ws!==this.socket||this.closed)return;try{if(this.authWait||(ws.setRequestActive&&this.pending))return;if(this.pingAt!==null&&now-this.pingAt>this.pingTimeout){trace('ping_timeout',{ms:now-this.pingAt});this.pingAt=null;ws.close();return}if(this.pingAt===null){this.pingAt=now;ws.send('/pi|')}}catch{}}
  rejectPending(error){const p=this.pending;if(p){trace('request_error',{cmd:p.cmd,ms:Date.now()-p.started,kind:error.message.startsWith('Требуется авторизация')?'auth_required':error.message.includes('закрыто')?'closed':error.message==='Ошибка WebSocket'?'socket_error':error.message.startsWith('Тайм-аут')?'timeout':'protocol_error'});clearTimeout(p.timer);this.pending=null;this.socket?.setRequestActive?.(false);p.reject(error)}}
  receive(raw){try{if(typeof raw==='string'){if(raw==='/po|'){if(this.pingAt!==null){this.emit({header:'latency',data:Math.max(0,Date.now()-this.pingAt)});this.pingAt=null}return}if(raw==='/authok|'){if(this.authWait){this.authSocket=this.socket;this.authRequired=true;trace('auth_ok');this.finishAuth()}return}if(raw==='/authfail|'){this.authSocket=null;this.authRequired=true;trace('auth_fail');this.finishAuth(protocolError('Контроллер отклонил авторизацию'));return}if(raw.startsWith('/laberror|')){const error=Error(raw.slice(10));this.rejectPending(error);this.emit({header:'error',data:error.message})}else if(raw==='/authreq|'){this.authSocket=null;this.authRequired=true;trace('auth_required');this.rejectPending(protocolError('Требуется авторизация WebSocket. Откройте раздел «Вход»'))}return}const msg=decodeFrame(raw);trace('frame',{header:msg.header,bytes:raw.byteLength});if(this.readOnly&&msg.header==='errors'){const status=String(msg.data?.mqtt||'');trace('esp_status',{kind:/^(?:e[1-9]|e1[0-3]|unk)$/.test(status)?status:'unknown',code:Number(msg.data?.wse1)===1?1:0})}if(msg.header==='txresp')trace('tx_result',{txid:msg.data?.id,revision:msg.data?.revision,kind:msg.data?.state});const p=this.pending;if(p&&p.expected.has(msg.header)){p.result[msg.header]=msg.data;p.expected.delete(msg.header);if(!p.expected.size){trace('request_done',{cmd:p.cmd,ms:Date.now()-p.started});clearTimeout(p.timer);this.pending=null;this.socket?.setRequestActive?.(false);p.resolve(p.result)}}this.emit(msg)}catch(e){trace('frame_error',{bytes:raw?.byteLength||0});this.rejectPending(e);this.emit({header:'error',data:e.message})}}
  send(cmd,value){if(this.readOnly&&!['/','/params','/charts','/devlist','/config','/system','/connection','/list','/pi','/tst','/auth'].includes(cmd))throw Error('ESP32: запись отключена в испытательном режиме');if(this.socket?.readyState!==1)throw Error('Нет соединения');const wire=message(cmd,value);if(cmd!=='/auth')trace('command',{cmd,bytes:new TextEncoder().encode(wire).length,txid:cmd.startsWith('/tx')?value?.id:undefined});this.socket.send(wire)}
  async request(cmd,headers,{emptyScenarioFallback=false,value=undefined}={}){await this.connect();await this.ensureAuth(cmd);if(this.pending)throw protocolError('Другой запрос ещё выполняется');return new Promise((resolve,reject)=>{const p={cmd,started:Date.now(),expected:new Set(headers),result:{},resolve,reject};trace('request_start',{cmd,count:headers.length});p.timer=setTimeout(()=>{if(emptyScenarioFallback&&this.scenarioReader&&p.expected.size===1&&p.expected.has('scenar')&&this.pending===p){this.pending=null;Promise.resolve().then(()=>this.scenarioReader()).then(bytes=>{if(bytes.length!==0)throw Error('Пакет scenar не получен, но HTTP-файл не пуст.');p.resolve({...p.result,scenar:''})}).catch(p.reject)}else if(this.pending===p){trace('request_timeout',{cmd,count:p.expected.size,ms:Date.now()-p.started});const error=protocolError('Тайм-аут запроса '+cmd+': Не получены '+[...p.expected].join(', '));for(const header of p.expected)trace('missing_frame',{cmd,header});const ws=this.socket;this.rejectPending(error);if(ws?.setRequestActive)ws.close()}},this.requestTimeout);this.pending=p;if(this.socket?.setRequestActive){this.pingAt=null;this.socket.setRequestActive(true)}try{this.send(cmd,value)}catch(e){this.rejectPending(e)}})}
  finishAuth(error){const p=this.authWait;if(!p)return;clearTimeout(p.timer);this.authWait=null;error?p.reject(error):p.resolve()}
  async authenticate(token,expectedSocket=null){if(typeof token!=='string'||!token||this.authWait)throw protocolError('Неверный токен или запрос уже выполняется');await this.connect();if(expectedSocket&&expectedSocket!==this.socket)throw protocolError('Соединение WebSocket изменилось при авторизации');this.authRequired=true;this.authSocket=null;return new Promise((resolve,reject)=>{this.authWait={resolve,reject,timer:setTimeout(()=>this.finishAuth(protocolError('Нет ответа авторизации')),5000)};try{this.send('/auth',token)}catch(e){this.finishAuth(e)}})}
  async loadConfig(){const d=await this.request('/config',['itemsj','widget','config','scenar','settin'],{emptyScenarioFallback:this.readOnly});return {items:d.itemsj,widgets:d.widget,config:d.config,scenario:d.scenar,settings:d.settin}}
  async loadDashboard(){const {layout}=await this.request('/',['layout']);const {params}=await this.request('/params',['params']);this.send('/charts');return {layout,params}}
  async loadSystem(){return this.request('/system',['errors','settin'])}
  async loadConnection(){
    if(!this.readOnly)return this.request('/connection',['widget','config','settin','ssidli','errors']);
    // On physical controllers /list returns just settings, without large catalogs.
    const {settin}=await this.request('/list',['settin']);
    if(!settin||typeof settin!=='object'||Array.isArray(settin))throw protocolError('settin: ожидался объект настроек');
    let errors={},issue='';try{const d=await this.loadSystem();errors=d.errors||{};}catch(e){issue=e.diagnostic||'Системный статус не получен';}
    return {settin,ssidli:{},errors,issue};
  }
  async loadDevices(){const d=await this.request('/devlist',['devlis']);return {...d,...await this.request('/list',['settin'])}}
  async saveSettings(patch){await this.connect();this.send('/sgnittes',patch);const d=await this.loadSystem();for(const [k,v] of Object.entries(patch))if(canonical(d.settin[k])!==canonical(v))throw Error('Настройка не сохранена: '+k);return d}
  async saveDevices(devices){await this.connect();this.send('/tsil',devices);const d=await this.loadDevices();if(canonical(d.devlis.map(({name,id,ip})=>({name,id,ip})))!==canonical(devices.map(({name,id,ip})=>({name,id,ip}))))throw Error('Список не сохранён');return d}
  async systemAction(cmd,value){await this.connect();this.send(cmd,value);return this.loadSystem()}
  async tx(cmd,value){if(this.readOnly)throw Error('ESP32: транзакции недоступны');const d=await this.request(cmd,['txresp'],{value});return d.txresp}
  async txInfo(){return this.tx('/txinfo')}
  async txStatus(id){return this.tx('/txstatus',{id})}
  async undoConfig(info){if(this.readOnly||!info?.undo)throw Error('Откат недоступен');const id=transactionId();return commitWithRecovery(this,id,'/txundo',{id,undo:info.undo,revision:info.revision})}
  async saveConfig(config,scenario,widgets,settings,previous=null,source=null){
    if(this.readOnly)throw Error('Запись конфигурации отключена');
    if(this.busy)throw Error('Сохранение уже выполняется');
    this.busy=true;
    try{
      this.emit({header:'saveProgress',data:'Проверка исходной конфигурации…'});
      await this.connect();
      const clean=cleanConfig(config);
      const current=source?await readLabSnapshot(this):await this.loadConfig();
      if(previous)assertUnchanged(previous,current);
      if(source&&(source.revision!==current.revision||canonical(source.layout)!==canonical(current.layout)))
        throw Error('Изменилась ревизия или раскладка. Черновик сохранён в памяти. Экспортируйте правки и перечитайте устройство.');
      const expectedLayout=source?source.layout:(await this.request('/',['layout'])).layout;
      const layout=source?reviewDraft(source,{config:clean,scenario}).layout:makeLayout(clean,widgets,settings,expectedLayout);
      const id=transactionId();
      const payload=source?preparePayload(source,{config:clean,layout,scenario},id):
        {id,baseline:previous||baseline(current),expectedLayout,config:clean,layout,scenario};
      this.emit({header:'saveProgress',data:'Подготовка транзакции…'});
      const prep=await this.tx('/txprepare',payload);
      if(prep.state!=='prepared'||prep.id!==id)throw Error('Не подтверждена подготовка транзакции');
      if(source&&prep.revision!==source.revision){
        await this.tx('/txabort',{id});
        throw Error('Ревизия изменилась при подготовке. Запись отменена.');
      }
      this.emit({header:'saveProgress',data:'Ожидание подтверждения записи · UUID '+id});
      const receipt=await commitWithRecovery(this,id,'/txcommit',{id});
      this.lastTransaction=receipt;
      this.emit({header:'saveProgress',data:'Запись подтверждена. Контрольное чтение…'});
      let loaded,actual;
      try{
        loaded=source?await readLabSnapshot(this):await this.loadConfig();
        actual=source?loaded.layout:(await this.request('/',['layout'])).layout;
      }catch{
        throw Error('Транзакция '+id+' подтверждена. Контрольное чтение не удалось. Перечитайте устройство перед новой записью.');
      }
      if(canonical(loaded.config)!==canonical(clean)||loaded.scenario!==scenario||canonical(actual)!==canonical(layout)||
         (source&&(loaded.revision!==receipt.revision||receipt.revision!==source.revision+1)))
        throw Error('Транзакция '+id+' подтверждена, но текущее состояние отличается. Перечитайте устройство.');
      return loaded;
    }finally{this.busy=false}
  }
  // One narrow exception; normal send() retains the physical-device write denylist.
  async testVirtualButton(value){
    if(!this.readOnly||!this.allowVirtualButtonTest||!['0','1'].includes(value))throw protocolError('Испытательная команда запрещена');
    if(this.busy||this.pending||this.buttonTestBusy)throw protocolError('Другой запрос выполняется');
    this.buttonTestBusy=true;
    try{
      const model=await this.loadConfig();validateVirtualButton(model);
      const ws=this.socket;
      const requireSame=()=>{if(this.closed||this.socket!==ws||ws?.readyState!==1||this.authSocket!==ws)throw protocolError('Требуется действующая авторизация на том же WebSocket. Откройте «Вход»')};
      requireSame();const before=buttonValue((await this.request('/params',['params'])).params);requireSame();
      trace('control_observation',before===null?{kind:'before_missing'}:{kind:'before',code:Number(before)});
      if(before===value){trace('control_result',{kind:'already',code:Number(value)});return {confirmed:true,already:true,value,before}}
      if(this.pending||this.authWait)throw protocolError('Другой запрос выполняется');
      // Observe the exact status topic before sending, then fall back to readback.
      // A status observation is not a transaction ACK. Never replay a command.
      const wire=message('/control',TEST_BUTTON+'/'+value);trace('command',{cmd:'/control',bytes:new TextEncoder().encode(wire).length});
      let observed=null, lastRead=null, lastKind='missing';
      const unsubscribe=this.subscribe(msg=>{
        if(msg.header!=='status'||this.socket!==ws||ws.readyState!==1)return;
        const actual=buttonStatus(msg.data,model);if(actual===null)return;
        observed=actual;trace('control_observation',{kind:'status',code:Number(actual)});
      });
      const success=(actual,source,params)=>{trace('control_result',{kind:'confirmed_'+source,code:Number(actual)});return {confirmed:true,value:actual,before,source,params}};
      const unknown=reason=>{trace('control_result',{kind:reason});return {confirmed:false,before,reason,observed:lastRead??observed}};
      try{
        ws.send(wire);
        for(let i=0;i<3;i++){
          await new Promise(r=>setTimeout(r,250));requireSame();
          if(observed===value)return success(observed,'status');
          const p=(await this.request('/params',['params'])).params;requireSame();
          const actual=buttonValue(p);lastRead=actual;
          if(actual!==null){trace('control_observation',{kind:'params',code:Number(actual)});if(actual===value)return success(actual,'params',p);observed=null;lastKind='mismatch'}
          else {trace('control_observation',{kind:'params_missing'});if(observed===value)return success(observed,'status');lastKind=observed===null?'missing':'mismatch'}
        }
        return unknown(lastKind);
      }catch(e){return unknown(this.socket!==ws||ws.readyState!==1?'connection_lost':this.authSocket!==ws?'auth_lost':e.message?.startsWith('Тайм-аут')?'read_timeout':'read_error')}
      finally{unsubscribe()}

    }finally{this.buttonTestBusy=false}
  }
  control(id,value){this.send('/control',id+'/'+value)}
  moduleOrder(id,key,value){this.send('/order',{id,key,value})}
  close(){this.closed=true;clearInterval(this.heartbeat);this.authSocket=null;this.finishAuth(protocolError('Соединение закрыто'));this.rejectPending(protocolError('Соединение закрыто'));this.socket?.close();this.setState('offline')}
}

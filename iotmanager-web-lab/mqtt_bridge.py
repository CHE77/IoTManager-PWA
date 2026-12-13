#!/usr/bin/env python3
"""MQTT 3.1.1 ↔ loopback Web Lab; never connect to physical ESP32."""
import asyncio, base64, json, logging, os, re, time, getpass, argparse, fcntl
from pathlib import Path
from aiohttp import ClientSession, WSMsgType
from mqtt_chunks import Reader,fragments

PREFIX='iotm-lab/v1'
MAX=3*1024*1024
SESSION_IDLE=150 # client request deadline 120 s + grace
ALLOWED={'/','/params','/charts','/pi','/config','/control','/txinfo','/txprepare','/txcommit','/txstatus','/txabort','/txundo'}
LOG=logging.getLogger('iotm-mqtt')

def filter_frame(raw):
    if raw[:6]==b'settin':
        if raw[:12]!=b'settin|0012|':raise ValueError('Invalid settings frame')
        obj=json.loads(raw[12:]); raw=raw[:12]+json.dumps({k:obj[k] for k in ('id','mqttPrefix')},ensure_ascii=False,separators=(',',':')).encode()
    elif raw[:6] not in (b'itemsj',b'widget',b'config',b'scenar',b'layout',b'params',b'status',b'charta',b'chartb',b'txresp'):
        return None
    return raw

class Bridge:
    def __init__(self,http,publish,port=8765,targets=None):
        self.http=http;self.publish=publish;self.url=f'http://127.0.0.1:{port}/ws';self.sessions={};self.targets={'default':port,**(targets or {})}
    def send(self,s,kind,data=None):
        parts=fragments(kind,data) if s.get('chunk') and kind in ('binary','text') else [{'kind':kind,'data':data}]
        for part in parts:
            e={'v':1,'seq':s['out'],**part};s['out']+=1
            raw=json.dumps(e,ensure_ascii=False,separators=(',',':')).encode()
            if len(raw)>MAX:raise ValueError('Response too large')
            self.publish(PREFIX+'/response/'+s['id'],raw)
    async def remove(self,id_,notify=False):
        s=self.sessions.pop(id_,None)
        if not s:return
        LOG.info('Session close id=%s notify=%s',id_,notify)
        if notify:
            try:self.send(s,'closed')
            except Exception:pass
        await s['ws'].close()
        t=s.get('reader')
        if t and t is not asyncio.current_task():t.cancel();await asyncio.gather(t,return_exceptions=True)
    async def reader(self,s):
        try:
            async for msg in s['ws']:
                if msg.type==WSMsgType.BINARY:
                    data=filter_frame(msg.data)
                    if data is not None:
                        LOG.info('Response id=%s header=%s bytes=%d',s['id'],data[:6].decode('ascii'),len(data));self.send(s,'binary',base64.b64encode(data).decode())
                elif msg.type==WSMsgType.TEXT:
                    # Do not forward error text with potential data from device configuration.
                    if msg.data=='/po|':self.send(s,'text',msg.data)
                    elif msg.data.startswith('/laberror|'):self.send(s,'text','/laberror|Запрос отклонён Web Lab; проверьте ревизию, конфигурацию и журнал сервера.')
        except Exception:LOG.warning('Session reader stopped')
        finally:
            if self.sessions.get(s['id']) is s:await self.remove(s['id'],True)
    async def handle(self,topic,raw,retain=False):
        m=re.fullmatch(re.escape(PREFIX)+r'/request/([a-f0-9-]{36})',topic)
        if not m or retain or len(raw)>MAX:return
        id_=m[1]
        try:
            e=json.loads(raw);seq=e['seq'];kind=e['kind']
            if e['v']!=1 or type(seq) is not int or seq<0:return
        except (ValueError,KeyError,TypeError):return
        s=self.sessions.get(id_)
        if kind=='open' and seq==0:
            if s or len(self.sessions)>=8:return
            opts=e.get('data') or {}
            if not isinstance(opts,dict):return
            target=opts.get('target','default')
            if not isinstance(target,str) or target not in self.targets:return
            try:ws=await self.http.ws_connect(f'http://127.0.0.1:{self.targets[target]}/ws',max_msg_size=2*1024*1024)
            except Exception as exc:
                LOG.warning('Web Lab connect failed target=%s type=%s',target,type(exc).__name__);return
            LOG.info('Session open id=%s target=%s port=%d',id_,target,self.targets[target])
            s={'id':id_,'in':1,'out':0,'last':time.monotonic(),'ws':ws,'chunk':opts.get('chunk')==1,'chunks':Reader()};self.sessions[id_]=s
            self.send(s,'ready',{'chunk':1,'targets':sorted(self.targets),'target':target});s['reader']=asyncio.create_task(self.reader(s));return
        if not s:return
        if seq<s['in']:
            LOG.info('Duplicate id=%s seq=%d',id_,seq);return # QoS 1 duplicate
        if seq!=s['in']:
            LOG.warning('Sequence gap id=%s expected=%d received=%d',id_,s['in'],seq);await self.remove(id_,True);return
        s['in']+=1;s['last']=time.monotonic()
        if kind=='close':await self.remove(id_);return
        try:
            if kind=='chunk' and not s['chunk']:raise ValueError('chunk not negotiated')
            e=s['chunks'].accept(e)
            if e is None:return
            kind=e['kind']
        except (ValueError,KeyError,TypeError):
            await self.remove(id_,True);return
        data=e.get('data');cmd,sep,_=data.partition('|') if isinstance(data,str) else ('','','')
        if kind!='command' or not sep or cmd not in ALLOWED or len(data.encode())>2*1024*1024:
            self.send(s,'text','/laberror|Команда запрещена в MQTT-режиме');return
        LOG.info('Request id=%s cmd=%s bytes=%d',id_,cmd,len(data.encode()))
        try:await s['ws'].send_str(data)
        except Exception:await self.remove(id_,True)
    async def expire(self):
        for id_,s in list(self.sessions.items()):
            if time.monotonic()-s['last']>SESSION_IDLE:await self.remove(id_,True)
    async def close(self):
        for id_ in list(self.sessions):await self.remove(id_)

def lock_bridge(port):
    lock=(Path(__file__).resolve().parent/f'.bridge-{port}.lock').open('a')
    try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError:
        lock.close();raise SystemExit('MQTT Bridge already running for this broker port; stop old instance first.')
    return lock

async def run(args):
    lock=lock_bridge(args.mqtt_port)
    import paho.mqtt.client as mqtt
    loop=asyncio.get_running_loop();queue=asyncio.Queue(maxsize=256);connected=asyncio.Event();reset=asyncio.Event()
    client=mqtt.Client(mqtt.CallbackAPIVersion.VERSION2,client_id='iotm-lab-bridge',clean_session=True,protocol=mqtt.MQTTv311)
    client.username_pw_set(args.user,os.environ.get('IOTM_MQTT_PASSWORD') or getpass.getpass('Пароль MQTT bridge: '))
    def on_connect(c,u,f,reason,props):
        LOG.info('Broker connect: %s',reason)
        if not reason.is_failure:c.subscribe(PREFIX+'/request/+',qos=1)
        else:LOG.error('Broker refused connection: %s',reason)
    def on_subscribe(c,u,mid,reasons,props):
        LOG.info('Broker SUBACK: %s',reasons)
        if not any(r.is_failure for r in reasons):loop.call_soon_threadsafe(connected.set)
    def on_disconnect(c,u,flags,reason,props):
        LOG.warning('Broker disconnected: %s',reason)
        loop.call_soon_threadsafe(connected.clear);loop.call_soon_threadsafe(reset.set)
    def enqueue(t,p,r):
        try:queue.put_nowait((t,p,r))
        except asyncio.QueueFull:reset.set()
    client.on_connect=on_connect;client.on_subscribe=on_subscribe;client.on_disconnect=on_disconnect
    client.on_message=lambda c,u,m:loop.call_soon_threadsafe(enqueue,m.topic,m.payload,m.retain) if len(m.payload)<=MAX else None
    def publish(topic,raw):
        if not connected.is_set():raise ConnectionError('Broker disconnected')
        result=client.publish(topic,raw,qos=1,retain=False)
        if result.rc!=mqtt.MQTT_ERR_SUCCESS:raise ConnectionError('MQTT publish failed')
    client.connect_async('127.0.0.1',args.mqtt_port,keepalive=20);client.loop_start()
    try:
        await asyncio.wait_for(connected.wait(),15)
        print('MQTT bridge ready',flush=True)
        async with ClientSession() as http:
            b=Bridge(http,publish,args.lab_port,dict(args.target))
            try:
                while True:
                    if reset.is_set():
                        reset.clear();await b.close()
                        while not queue.empty():queue.get_nowait()
                    try:t,p,r=await asyncio.wait_for(queue.get(),1);await b.handle(t,p,r)
                    except asyncio.TimeoutError:pass
                    except Exception:LOG.exception('MQTT request failed')
                    await b.expire()
            finally:await b.close()
    finally:client.disconnect();client.loop_stop();lock.close()

def target_arg(value):
    name,sep,port=value.partition('=')
    if not sep or name=='default' or not re.fullmatch(r'[A-Za-z0-9_-]{1,40}',name) or not port.isdecimal() or not 1<=int(port)<=65535:raise argparse.ArgumentTypeError('Use NAME=PORT (not default)')
    return name,int(port)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--mqtt-port',type=int,default=18884);p.add_argument('--lab-port',type=int,default=8765);p.add_argument('--target',action='append',type=target_arg,default=[]);p.add_argument('--user',default='bridge');logging.basicConfig(level=logging.INFO);asyncio.run(run(p.parse_args()))

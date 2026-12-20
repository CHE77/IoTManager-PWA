#!/usr/bin/env python3
"""Local-only emulator for the IoTManager 5 compiled web UI."""
import argparse
import copy
import gzip
import json
import logging
import os
import re
import shutil
import tempfile
import time
import urllib.request
from pathlib import Path
from datetime import datetime, timezone
from aiohttp import web, WSMsgType
from fs_api import install as install_fs
from transactions import Transactions, set_order, sort_layout

ROOT = Path(__file__).resolve().parent
REV = 'fbb9662099d685698fb207c2a1657f53b479f6b6'
BASE = f'https://raw.githubusercontent.com/Serghei63/IoTManager-feature-psram-json-optimization/{REV}/data_svelte/'
FILES = ('index.html','build/bundle.js.gz','build/bundle.css.gz','items.json','widgets.json','favicon.ico')
ORIGINAL = 'new WebSocket("ws://"+e+":81")'
PATCH = 'new WebSocket((location.protocol==="https:"?"wss://":"ws://")+location.host+"/ws")'
HOST = '127.0.0.1'
LOG = logging.getLogger('iotm-lab')

def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')

def frame(header, content, metadata=b''):
    assert len(header) == 6
    if not isinstance(content, bytes): content = encode(content)
    offset = 12+len(metadata)
    if offset > 9999: raise ValueError('metadata too large')
    return f'{header}|{offset:04d}|'.encode('ascii')+metadata+content

def patch_bundle(js):
    if js.count(ORIGINAL)!=1:
        raise ValueError('Expected exactly one known WebSocket constructor; source version differs')
    return js.replace(ORIGINAL,PATCH,1)

def prepare(assets, source=None):
    for name in FILES:
        dest=assets/name
        if dest.exists(): continue
        dest.parent.mkdir(parents=True,exist_ok=True)
        if source is not None:
            data=(source/name).read_bytes()
        else:
            print('Downloading',name,flush=True)
            with urllib.request.urlopen(BASE+name,timeout=45) as r: data=r.read()
        if name.endswith('.gz'): gzip.decompress(data)
        if name.endswith('.json'): json.loads(data)
        dest.write_bytes(data)
    js=gzip.decompress((assets/'build/bundle.js.gz').read_bytes()).decode('utf-8')
    (assets/'build/bundle.js').write_text(patch_bundle(js),encoding='utf-8')
    (assets/'build/bundle.css').write_bytes(gzip.decompress((assets/'build/bundle.css.gz').read_bytes()))

class Device:
    def __init__(self, assets, state, device_id=None):
        self.assets=assets; self.state=state; state.mkdir(parents=True,exist_ok=True)
        self.started_at=time.monotonic()
        self.items=json.loads((assets/'items.json').read_bytes())
        self.widgets=json.loads((assets/'widgets.json').read_bytes())
        self.settings={'name':'IoTManager LAB','id':'LAB001','ip':HOST,'wg':'lab','mqttPrefix':'/IoTmanager','mqttServer':'','mqttPort':1883,'mqttUser':'','mqttPass':'','routerssid':'','routerpass':'','apssid':'IoTManager-LAB','appass':'','weblogin':'','webpass':'','hidemenu':0,'timezone':2,'ntp':'pool.ntp.org','udps':0,'mqttin':0,'log':0,'i2c':0,'pinSDA':0,'pinSCL':0,'i2cFreq':100000,'serverip':'','serverlocal':'','fv':500}
        if device_id is not None:
            if not re.fullmatch(r'[A-Za-z0-9_-]{1,40}',device_id):raise ValueError('Invalid device ID')
            if (state/'snapshot.json').exists():
                existing=json.loads((state/'snapshot.json').read_bytes()).get('settings',{}).get('id','LAB001')
                if existing!=device_id:raise ValueError('Existing state belongs to '+existing+'; choose another --state directory')
            self.settings.update(id=device_id,name='IoTManager '+device_id)
        self.values={}
        if not (state/'snapshot.json').exists():
            config=[]
            for subtype,id_,widget,descr,val in [('Variable','temperature','anydataTmp','Температура','23.5'),('VButton','switch1','toggle','Тестовая кнопка','0')]:
                candidates=[x for x in self.items if x.get('subtype')==subtype]
                if candidates:
                    x=copy.deepcopy(candidates[0]); x.pop('num',None); x.pop('name',None); x.update(id=id_,widget=widget,descr=descr,page='Демонстрация',val=val); config.append(x)
            self.snapshot={'config':config,'layout':self.make_layout(config),'scenario':'','revision':0,'settings':self.settings.copy()}
            self.persist(self.snapshot,backup=False)
        else:
            self.snapshot=json.loads((state/'snapshot.json').read_bytes())
            self.persist(self.snapshot,backup=False) # repair derived files after interrupted export
        self.settings.update(self.snapshot.get('settings',{}))
        self.saved_devices=self.snapshot.get('devices',[])
        self.clock_offset=0
        self.sync_values()

    def make_layout(self, config):
        out=[]
        for x in config:
            match=next((w for w in self.widgets if w.get('name')==x.get('widget')),None)
            if match is None or x.get('widget')=='nil': continue
            w=copy.deepcopy(match); w.update(page=x.get('page',''),descr=x.get('descr',''),topic=self.topic(x['id']))
            first=len(out)
            if w.get('widget')=='chart' and w.get('type')!='bar':
                if w['name'] in ('chart5','chart6'):
                    w['series']=[x.get(f'series{i}','') for i in range(1,3 if w['name']=='chart5' else 4)]
                out.append(w)
                out.append({'name':'inputDate','widget':'input','size':'small','color':'orange','type':'date','page':w['page'],'descr':w['descr'],'topic':w['topic']+'-date'})
            else: out.append(w)
            for row in out[first:]:
                set_order(row,x.get('order'))
        sort_layout(out)
        return out

    def topic(self,id_): return f"{self.settings['mqttPrefix']}/{self.settings['id']}/{id_}"
    def sync_values(self): self.values={x['id']:str(self.values.get(x['id'],x.get('val','0'))) for x in self.snapshot['config']}
    def devices(self): return [{'name':self.settings['name'],'id':self.settings['id'],'ip':HOST,'wg':self.settings['wg'],'status':False,'fv':500}]+copy.deepcopy(self.saved_devices)
    def update_settings(self, body):
        updates=json.loads(body)
        if not isinstance(updates,dict):raise ValueError('Expected settings object')
        allowed={'name','apssid','appass','routerssid','routerpass','serverip','mqttServer','mqttPort','mqttPrefix','mqttUser','mqttPass','timezone','wg','log','mqttin','i2c','pinSCL','pinSDA','i2cFreq','weblogin','webpass','hidemenu','udps'}
        next_settings={**self.settings,**{k:v for k,v in updates.items() if k in allowed}}
        if not isinstance(next_settings['mqttPrefix'],str) or not next_settings['mqttPrefix'].strip():raise ValueError('Invalid MQTT prefix')
        if not 1<=int(next_settings['mqttPort'])<=65535:raise ValueError('Invalid MQTT port')
        old=self.settings;self.settings=next_settings
        try:
            new={**self.snapshot,'settings':next_settings,'revision':self.snapshot['revision']+1}
            if old['mqttPrefix']!=next_settings['mqttPrefix']:new['layout']=self.make_layout(new['config'])
            self.persist(new);self.snapshot=new
        except Exception:
            self.settings=old;raise
    def update_devices(self,body):
        data=json.loads(body)
        if not isinstance(data,list):raise ValueError('Expected devices array')
        out=[];ids={self.settings['id']};ips={HOST}
        for d in data:
            if not isinstance(d,dict):raise ValueError('Invalid device')
            if d.get('id')==self.settings['id'] and d.get('ip')==HOST:continue
            if not all(isinstance(d.get(k),str) and d[k].strip() for k in ('name','id','ip')):raise ValueError('Device name, ID and IP required')
            if d['id'] in ids or d['ip'] in ips:raise ValueError('Duplicate device ID/IP')
            ids.add(d['id']);ips.add(d['ip']);out.append({k:d[k] for k in ('name','id','ip')}|{'status':False})
        new={**self.snapshot,'devices':out,'revision':self.snapshot['revision']+1};self.persist(new);self.snapshot=new;self.saved_devices=out
    def system_info(self):
        # The original System component expects a populated errorsHeapJson,
        # notably a non-null rst (it calls rst.toString() during rendering).
        # These are simulator labels, not measurements of a real controller.
        uptime=int(time.monotonic()-self.started_at)
        return {'bn':'IoTManager LAB (simulator)', 'bt':'—', 'bver':500,
                'wver':'5.0.0', 'timenow':datetime.fromtimestamp(time.time()+self.clock_offset).astimezone().strftime('%Y-%m-%d %H:%M:%S'),
                'upt':f'{uptime//3600:02d}:{uptime//60%60:02d}:{uptime%60:02d}',
                'uptm':'—', 'uptw':'—', 'rssi':0, 'heap':'—',
                'freeBytes':'—', 'fl':self.snapshot['revision'], 'rst':'Simulator start'}
    def validate(self,s):
        if not isinstance(s['config'],list) or not isinstance(s['layout'],list) or not isinstance(s['scenario'],str): raise ValueError('Invalid configuration type')
        ids=set()
        for x in s['config']:
            if not isinstance(x,dict) or not isinstance(x.get('id'),str) or not x['id'] or not isinstance(x.get('subtype'),str): raise ValueError('Each item must have id and subtype')
            if x['id'] in ids: raise ValueError('Duplicate id: '+x['id'])
            ids.add(x['id'])
        if any(not isinstance(x,dict) for x in s['layout']): raise ValueError('Invalid layout')
    def persist(self,s,backup=True):
        self.validate(s)
        dest=self.state/'snapshot.json'
        if backup and dest.exists():
            d=self.state/'backups'; d.mkdir(exist_ok=True)
            shutil.copy2(dest,d/(datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')+'.json'))
        def atomic(path,data):
            fd,tmp=tempfile.mkstemp(dir=path.parent)
            try:
                with os.fdopen(fd,'wb') as f:f.write(data);f.flush();os.fsync(f.fileno())
                os.replace(tmp,path)
                try:
                    dirfd=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY)
                    try:os.fsync(dirfd)
                    finally:os.close(dirfd)
                except OSError:LOG.exception("Directory fsync failed after rename")
            finally:
                if os.path.exists(tmp):os.unlink(tmp)
        atomic(dest,encode(s))
        # Individual files are exports. snapshot.json is authoritative.
        for name,data in [('config.json',encode(s['config'])),('layout.json',encode(s['layout'])),('scenario.txt',s['scenario'].encode('utf-8'))]:
            try:atomic(self.state/name,data)
            except OSError:LOG.exception('Derived export failed: %s; snapshot committed',name)
    def apply(self,staged,scenario):
        s={**self.snapshot,'config':staged.get('config',self.snapshot['config']),'layout':staged.get('layout',self.snapshot['layout']),'scenario':scenario,'revision':self.snapshot['revision']+1}
        self.persist(s);self.snapshot=s;self.sync_values();return s['revision']
    async def socket(self,request):
        origin=request.headers.get("Origin")
        if origin and origin != f"http://{request.host}":raise web.HTTPForbidden(text="Local origin required")
        ws=web.WebSocketResponse(max_msg_size=2*1024*1024);await ws.prepare(request)
        tx=Transactions(self); staged={}; start_revision=self.snapshot['revision']
        async def send(h,x): await ws.send_bytes(frame(h,x))
        async for msg in ws:
            if msg.type!=WSMsgType.TEXT: continue
            cmd,sep,body=msg.data.partition('|')
            if not sep:continue
            LOG.info('WS %s (%d bytes)',cmd if re.fullmatch(r'/[A-Za-z]*',cmd) else 'unknown',len(body.encode()))
            try:
                if cmd=='/pi':await ws.send_str('/po|')
                elif cmd=='/tst':await ws.send_str('/tstr|')
                elif cmd in ('/txinfo','/txprepare','/txcommit','/txstatus','/txabort','/txundo'):await send('txresp',tx.handle(cmd,body))
                elif cmd=='/auth':await ws.send_str('/authok|') # no real credentials; loopback simulator only
                elif cmd=='/':await send('layout',self.snapshot['layout'])
                elif cmd=='/params':await send('params',self.values)
                elif cmd=='/charts':pass # graph history not simulated
                elif cmd=='/devlist':await send('devlis',self.devices())
                elif cmd in ('/config','/dev'):
                    staged.clear();start_revision=self.snapshot['revision']
                    for h,x in [('itemsj',self.items),('widget',self.widgets),('config',self.snapshot['config']),('scenar',self.snapshot['scenario'].encode()),('settin',self.settings)]:await send(h,x)
                elif cmd=='/connection':
                    for h,x in [('widget',self.widgets),('config',self.snapshot['config']),('settin',self.settings),('ssidli',{}),('errors',self.system_info())]:await send(h,x)
                elif cmd=='/system':
                    await send('errors',self.system_info());await send('settin',self.settings)
                elif cmd=='/list':
                    await send('settin',self.settings)
                elif cmd=='/profile':await send('prfile',{});await send('otaupd',[])
                elif cmd in ('/gifnoc','/tuoyal'):
                    staged['config' if cmd=='/gifnoc' else 'layout']=json.loads(body)
                elif cmd=='/oiranecs':
                    if start_revision!=self.snapshot['revision']:raise ValueError('Configuration changed; reload before saving')
                    if not {'config','layout'} <= staged.keys():raise ValueError('Save requires config and layout before scenario')
                    rev=self.apply(staged,body);staged.clear();start_revision=rev
                    LOG.info('Saved revision %d',rev)
                elif cmd=='/control':
                    id_,sep,value=body.partition('/')
                    if sep and id_ in self.values:
                        self.values[id_]=value;await send('status',{'topic':self.topic(id_),'status':value})
                elif cmd=='/scan':await send('ssidli',{})
                elif cmd=='/mqtt':await send('settin',self.settings);await send('errors',self.system_info())
                elif cmd=='/sgnittes':self.update_settings(body)
                elif cmd=='/tsil':self.update_devices(body)
                elif cmd=='/localt':self.clock_offset=float(body)-time.time()
                elif cmd=='/reboot':self.started_at=time.monotonic()
                elif cmd=='/labcleargraphs':pass # no graph data exists in simulator
                else:LOG.info('Not simulated: %s',cmd)
            except (ValueError,TypeError,KeyError,OSError) as exc:
                staged.clear();LOG.error('Rejected request: %s',type(exc).__name__);await ws.send_str('/laberror|'+str(exc))
        return ws

def make_app(device):
    app=web.Application(client_max_size=2*1024*1024)
    async def http(request):
        p=request.path
        if p=='/ui':return web.json_response({'hide':0})
        if p=='/login' and request.headers.get('Sec-Fetch-Dest')!='document':return web.json_response({'token':'lab-only'})
        if p=='/devlist.json':return web.json_response(device.devices())
        if p=='/settings.json':return web.json_response(device.settings)
        if p=='/status':return web.json_response(device.values)
        if p=='/lab/state':return web.json_response(device.snapshot)
        if p in ('/config.json','/layout.json','/scenario.txt'):
            key={'/config.json':'config','/layout.json':'layout','/scenario.txt':'scenario'}[p]
            value=device.snapshot[key]
            return web.Response(body=value.encode() if isinstance(value,str) else encode(value),headers={'Cache-Control':'no-store'},content_type='text/plain' if key=='scenario' else 'application/json')
        if p in ('/','/config','/connection','/system','/list','/edit','/profile','/login'):p='/index.html'
        # FileResponse automatically selects adjacent .gz/.br files based on
        # Accept-Encoding. The original compressed JS must never shadow the patch.
        if p=='/build/bundle.js':
            return web.Response(body=(device.assets/'build/bundle.js').read_bytes(),
                                content_type='application/javascript',
                                headers={'Cache-Control':'no-store'})
        if p in ('/index.html','/build/bundle.css','/items.json','/widgets.json','/favicon.ico'):
            return web.FileResponse(device.assets/p[1:],headers={'Cache-Control':'no-store'})
        raise web.HTTPNotFound()
    install_fs(app,device)
    app.router.add_get('/ws',device.socket);app.router.add_get('/{tail:.*}',http)
    return app

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--source',type=Path,help='existing local data_svelte directory');parser.add_argument('--port',type=int,default=8765);parser.add_argument('--device-id');parser.add_argument('--state',type=Path,default=ROOT/'state');args=parser.parse_args()
    logging.basicConfig(level=logging.INFO,format='%(asctime)s %(levelname)s %(message)s')
    assets=ROOT/'assets';prepare(assets,args.source);device=Device(assets,args.state,args.device_id)
    print(f'Open http://{HOST}:{args.port}/ (local simulator only)',flush=True)
    web.run_app(make_app(device),host=HOST,port=args.port,access_log=None)
if __name__=='__main__':main()

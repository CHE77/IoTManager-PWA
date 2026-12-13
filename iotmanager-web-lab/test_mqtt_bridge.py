import asyncio,base64,copy,json,uuid,unittest,time
from aiohttp import ClientSession
import test_lab
from mqtt_bridge import Bridge,PREFIX
from transactions import baseline

class MqttBridgeTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await test_lab.ProtocolTests.asyncSetUp(self)
        self.http=ClientSession(); self.out=asyncio.Queue(); self.bridge=Bridge(self.http,lambda t,p:self.out.put_nowait((t,json.loads(p))),self.client.server.port)
        self.sid=str(uuid.uuid4());self.seq=0;self.topic=PREFIX+'/request/'+self.sid
    async def asyncTearDown(self):
        await self.bridge.close();await self.http.close();await test_lab.ProtocolTests.asyncTearDown(self)
    async def req(self,kind,data=None,retain=False,seq=None):
        e={'v':1,'seq':self.seq if seq is None else seq,'kind':kind,'data':data}
        if seq is None:self.seq+=1
        await self.bridge.handle(self.topic,json.dumps(e).encode(),retain)
    async def recv(self,kind='binary',header=None):
        t,e=await asyncio.wait_for(self.out.get(),2);self.assertEqual(t,PREFIX+'/response/'+self.sid);self.assertEqual(e['kind'],kind)
        if kind!='binary':return e.get('data')
        b=base64.b64decode(e['data']);self.assertEqual(b[:6].decode(),header);return b[int(b[7:11]):]
    async def test_transaction_and_secret_filter(self):
        self.device.settings['mqttPass']='secret-mqtt';self.device.settings['routerpass']='secret-wifi'
        await self.req('open');await self.recv('ready');await self.req('command','/config|')
        for h in ('itemsj','widget','config','scenar'):await self.recv(header=h)
        self.assertEqual(set(json.loads(await self.recv(header='settin'))),{'id','mqttPrefix'})
        c=copy.deepcopy(self.device.snapshot['config']);c[0]['descr']='MQTT test';id_=str(uuid.uuid4());p=dict(id=id_,baseline=baseline(self.device),expectedLayout=self.device.snapshot['layout'],config=c,layout=self.device.make_layout(c),scenario='// MQTT')
        await self.req('command','/txprepare|'+json.dumps(p));self.assertEqual(json.loads(await self.recv(header='txresp'))['state'],'prepared')
        cmd='/txcommit|'+json.dumps({'id':id_});seq=self.seq;await self.req('command',cmd);r=json.loads(await self.recv(header='txresp'));self.assertEqual(r['revision'],1)
        await self.req('command',cmd,seq=seq);self.assertTrue(self.out.empty());self.assertEqual(self.device.snapshot['revision'],1)
        await self.req('close');self.sid=str(uuid.uuid4());self.seq=0;self.topic=PREFIX+'/request/'+self.sid
        await self.req('open');await self.recv('ready');await self.req('command','/txstatus|'+json.dumps({'id':id_}));self.assertEqual(json.loads(await self.recv(header='txresp')),r)
        await self.req('command','/txinfo|');info=json.loads(await self.recv(header='txresp'));await self.req('command','/txundo|'+json.dumps({'id':str(uuid.uuid4()),**info}));self.assertEqual(json.loads(await self.recv(header='txresp'))['revision'],2);self.assertEqual(self.device.snapshot['scenario'],'')
    async def test_blocked_commands_and_retained_open(self):
        await self.req('open',retain=True,seq=0);self.assertFalse(self.bridge.sessions)
        await self.req('open');await self.recv('ready')
        for cmd in ('/system|','/sgnittes|{}','/gifnoc|[]','/oiranecs|x','/order|{}','/update|x'):
            await self.req('command',cmd);self.assertTrue((await self.recv('text')).startswith('/laberror|'))
        self.assertEqual(self.device.snapshot['revision'],0)
    async def test_gap_and_expiry(self):
        await self.req('open');await self.recv('ready');await self.req('command','/pi|',seq=5);await self.recv('closed');self.assertFalse(self.bridge.sessions)
        self.sid=str(uuid.uuid4());self.seq=0;self.topic=PREFIX+'/request/'+self.sid;await self.req('open');await self.recv('ready');self.bridge.sessions[self.sid]['last']=time.monotonic()-25;await self.bridge.expire();self.assertIn(self.sid,self.bridge.sessions);self.bridge.sessions[self.sid]['last']=time.monotonic()-151;await self.bridge.expire();await self.recv('closed');self.assertFalse(self.bridge.sessions)


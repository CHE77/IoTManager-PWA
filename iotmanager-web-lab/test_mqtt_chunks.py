import asyncio,base64,copy,json,uuid,unittest
from aiohttp import ClientSession
from aiohttp.test_utils import TestClient,TestServer
from mqtt_chunks import fragments,Reader,CHUNK
from mqtt_bridge import Bridge,PREFIX
from server import Device,make_app
from transactions import baseline
import test_lab
class ChunkTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await test_lab.ProtocolTests.asyncSetUp(self)
        self.second=Device(self.device.assets,self.device.state.parent/'second','LAB002');self.secondclient=TestClient(TestServer(make_app(self.second)));await self.secondclient.start_server()
        self.http=ClientSession();self.out=asyncio.Queue();self.b=Bridge(self.http,lambda t,p:self.out.put_nowait(json.loads(p)),self.client.server.port,{'lab2':self.secondclient.server.port});self.sid=str(uuid.uuid4());self.seq=0
    async def asyncTearDown(self):
        await self.b.close();await self.http.close();await self.secondclient.close();await test_lab.ProtocolTests.asyncTearDown(self)
    async def send(self,e,duplicate=False):
        raw=json.dumps({'v':1,'seq':self.seq,**e}).encode();self.seq+=1;await self.b.handle(PREFIX+'/request/'+self.sid,raw)
        if duplicate:await self.b.handle(PREFIX+'/request/'+self.sid,raw)
    async def read(self):return await asyncio.wait_for(self.out.get(),2)
    async def open(self):
        await self.send({'kind':'open','data':{'target':'lab2','chunk':1}});e=await self.read();self.assertEqual(e['data'],{'chunk':1,'targets':['default','lab2'],'target':'lab2'})
    async def test_large_transaction_isolated_and_chunked_response(self):
        await self.open();d=self.second;c=copy.deepcopy(d.snapshot['config']);scenario='// Привет\n'*6000;id_=str(uuid.uuid4());p=dict(id=id_,baseline=baseline(d),expectedLayout=d.snapshot['layout'],config=c,layout=d.make_layout(c),scenario=scenario)
        parts=fragments('command','/txprepare|'+json.dumps(p,ensure_ascii=False));self.assertGreater(len(parts),2)
        for i,x in enumerate(parts):await self.send(x,duplicate=i==1)
        e=await self.read();r=json.loads(base64.b64decode(e['data'])[12:]);self.assertEqual(r['state'],'prepared');self.assertEqual(d.snapshot['revision'],0)
        await self.send({'kind':'command','data':'/txcommit|'+json.dumps({'id':id_})});self.assertEqual(json.loads(base64.b64decode((await self.read())['data'])[12:])['state'],'committed');self.assertEqual(d.snapshot['scenario'],scenario);self.assertEqual(self.device.snapshot['revision'],0)
        await self.send({'kind':'command','data':'/config|'})
        for h in ('itemsj','widget','config'):self.assertEqual(base64.b64decode((await self.read())['data'])[:6].decode(),h)
        reader=Reader();e=await self.read();self.assertEqual(e['kind'],'chunk')
        # Client-side logical response reconstruction (same digest algorithm).
        import hashlib
        chunks=[e['data']];total=e['data']['total'];chunks.extend([(await self.read())['data'] for _ in range(total-1)])
        raw=b''.join(base64.b64decode(x['part']) for x in chunks);self.assertEqual(hashlib.sha256(raw).hexdigest(),chunks[0]['hash']);self.assertEqual(base64.b64decode(json.loads(raw)['data'])[12:].decode(),scenario)
        self.assertEqual(json.loads(base64.b64decode((await self.read())['data'])[12:])['id'],'LAB002')
    async def test_corruption_cancels_without_forwarding(self):
        await self.open();p=fragments('command','/txprepare|'+'x'*(CHUNK*2));b=bytearray(base64.b64decode(p[0]['data']['part']));b[0]^=1;p[0]['data']['part']=base64.b64encode(b).decode()
        for x in p:await self.send(x)
        self.assertEqual((await self.read())['kind'],'closed');self.assertEqual(self.second.snapshot['revision'],0);self.assertFalse(self.b.sessions)
    async def test_missing_route_does_not_fall_back(self):
        await self.send({'kind':'open','data':{'target':'unknown','chunk':1}});self.assertFalse(self.b.sessions)
    async def test_state_identity_persisted(self):
        self.assertEqual(Device(self.second.assets,self.second.state).settings['id'],'LAB002')
        with self.assertRaises(ValueError):Device(self.second.assets,self.second.state,'LAB003')

import asyncio
import gzip
import json
import tempfile
import unittest
from pathlib import Path
from aiohttp.test_utils import TestClient, TestServer
from server import Device, make_app, frame, patch_bundle, ORIGINAL, PATCH

class ProtocolTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp=tempfile.TemporaryDirectory(); root=Path(self.tmp.name); assets=root/'assets';assets.mkdir()
        (assets/'items.json').write_text(json.dumps([{'subtype':'Variable','name':'Test','num':1,'id':'var','val':'0','widget':'anydataTmp'},{'subtype':'VButton','name':'Switch','num':2,'id':'btn','widget':'toggle'}]))
        (assets/'widgets.json').write_text(json.dumps([{'name':'anydataTmp','widget':'anydata'},{'name':'toggle','widget':'toggle'}]))
        self.device=Device(assets,root/'state');self.client=TestClient(TestServer(make_app(self.device)));await self.client.start_server()
    async def asyncTearDown(self): await self.client.close();self.tmp.cleanup()
    async def receive(self,ws,header):
        b=await ws.receive_bytes(timeout=2);self.assertEqual(b[:6].decode(),header);self.assertEqual(b[6:7],b'|');self.assertEqual(b[11:12],b'|');return b[int(b[7:11]):]
    async def test_roundtrip(self):
        ws=await self.client.ws_connect('/ws');await ws.send_str('/devlist|');devices=json.loads(await self.receive(ws,'devlis'));self.assertEqual(devices[0]['id'],'LAB001')
        await ws.send_str('/config|'); data={}
        for h in ('itemsj','widget','config','scenar','settin'):data[h]=await self.receive(ws,h)
        config=json.loads(data['config']);self.assertEqual(len(config),2);config[0]['descr']='Новая температура';layout=self.device.make_layout(config)
        await ws.send_str('/tuoyal|'+json.dumps(layout,ensure_ascii=False));await ws.send_str('/gifnoc|'+json.dumps(config,ensure_ascii=False));await ws.send_str('/oiranecs|// Тестовый сценарий')
        await ws.send_str('/tst|');self.assertEqual(await ws.receive_str(timeout=2),'/tstr|')
        await ws.send_str('/config|');await self.receive(ws,'itemsj');await self.receive(ws,'widget');self.assertEqual(json.loads(await self.receive(ws,'config')),config);self.assertEqual((await self.receive(ws,'scenar')).decode(),'// Тестовый сценарий');await self.receive(ws,'settin')
        await ws.send_str('/|');self.assertEqual(json.loads(await self.receive(ws,'layout')),layout)
        await ws.send_str('/params|');self.assertIn('temperature',json.loads(await self.receive(ws,'params')))
        await ws.send_str('/control|switch1/1');self.assertEqual(json.loads(await self.receive(ws,'status'))['status'],'1')
        self.assertEqual(self.device.snapshot['revision'],1);self.assertTrue(list((self.device.state/'backups').glob('*.json')))
        self.assertEqual(Device(self.device.assets,self.device.state).snapshot['config'],config)
        await ws.close()
    async def test_invalid_save(self):
        ws=await self.client.ws_connect('/ws');await ws.send_str('/gifnoc|not JSON');self.assertTrue((await ws.receive_str(timeout=2)).startswith('/laberror|'));await ws.send_str('/oiranecs|x');self.assertTrue((await ws.receive_str(timeout=2)).startswith('/laberror|'));self.assertEqual(self.device.snapshot['revision'],0);await ws.close()
    async def test_http(self):
        r=await self.client.get('/ui');self.assertEqual(await r.json(),{'hide':0});r=await self.client.get('/lab/state');self.assertEqual((await r.json())['revision'],0)
    async def test_browser_gets_patched_js_with_gzip(self):
        build=self.device.assets/'build';build.mkdir()
        original=ORIGINAL.encode(); patched=patch_bundle(ORIGINAL).encode()
        (build/'bundle.js').write_bytes(patched)
        (build/'bundle.js.gz').write_bytes(gzip.compress(original))
        for encoding in ('gzip, deflate, br, zstd','gzip','identity'):
            r=await self.client.get('/build/bundle.js?4550',headers={'Accept-Encoding':encoding})
            self.assertEqual(r.status,200)
            self.assertEqual(await r.read(),patched)
            self.assertNotIn('Content-Encoding',r.headers)
            self.assertEqual(r.headers.get('Cache-Control'),'no-store')
        ws=await self.client.ws_connect('/ws')
        await ws.send_str('/|');self.assertEqual(len(json.loads(await self.receive(ws,'layout'))),2)
        await ws.close()
    async def test_system_page_protocol(self):
        ws=await self.client.ws_connect('/ws')
        await ws.send_str('/system|')
        info=json.loads(await self.receive(ws,'errors'))
        self.assertTrue({'bn','bt','bver','wver','timenow','upt','uptm','uptw','rssi','heap','freeBytes','fl','rst'} <= info.keys())
        self.assertIsInstance(info['rst'],str)
        self.assertTrue(info['rst'])
        self.assertEqual(json.loads(await self.receive(ws,'settin'))['id'],'LAB001')
        # Verify that no extra devlis packet is injected after system or list.
        await ws.send_str('/tst|')
        self.assertEqual(await ws.receive_str(timeout=2),'/tstr|')
        await ws.send_str('/list|')
        await self.receive(ws,'settin')
        await ws.send_str('/tst|')
        self.assertEqual(await ws.receive_str(timeout=2),'/tstr|')
        await ws.close()
    async def test_settings_and_device_list_persist(self):
        ws=await self.client.ws_connect('/ws')
        await ws.send_str('/sgnittes|'+json.dumps({'name':'Test LAB','mqttPort':1884,'mqttPrefix':'/test','timezone':3,'udps':False}))
        await ws.send_str('/system|');await self.receive(ws,'errors');settings=json.loads(await self.receive(ws,'settin'))
        self.assertEqual(settings['name'],'Test LAB');self.assertEqual(settings['mqttPort'],1884)
        await ws.send_str('/|');self.assertTrue(all(x['topic'].startswith('/test/') for x in json.loads(await self.receive(ws,'layout'))))
        devices=self.device.devices()+[{'name':'Remote test','id':'SECOND','ip':'192.0.2.1'}]
        await ws.send_str('/tsil|'+json.dumps(devices));await ws.send_str('/devlist|');self.assertEqual(len(json.loads(await self.receive(ws,'devlis'))),2)
        await ws.send_str('/config|')
        for h in ('itemsj','widget','config','scenar','settin'):await self.receive(ws,h)
        await ws.send_str('/tuoyal|'+json.dumps(self.device.snapshot['layout']));await ws.send_str('/gifnoc|'+json.dumps(self.device.snapshot['config']));await ws.send_str('/oiranecs|new scenario');await ws.send_str('/tst|');self.assertEqual(await ws.receive_str(timeout=2),'/tstr|')
        restarted=Device(self.device.assets,self.device.state);self.assertEqual(restarted.settings['name'],'Test LAB');self.assertEqual(len(restarted.devices()),2);self.assertEqual(restarted.snapshot['scenario'],'new scenario')
        await ws.close()
    async def test_invalid_settings_and_devices(self):
        ws=await self.client.ws_connect('/ws');await ws.send_str('/sgnittes|{"mqttPort":0}');self.assertTrue((await ws.receive_str(timeout=2)).startswith('/laberror|'));self.assertEqual(self.device.settings['mqttPort'],1883)
        await ws.send_str('/tsil|[{"name":"a","id":"LAB001","ip":"192.0.2.2"}]');self.assertTrue((await ws.receive_str(timeout=2)).startswith('/laberror|'));self.assertEqual(len(self.device.devices()),1);await ws.close()
    async def test_fs_roundtrip(self):
        r=await self.client.get('/lab-fs/list',params={'dir':'/'});self.assertEqual(r.status,200);rows=await r.json();self.assertTrue(any(x['name']=='config.json' and x['readonly'] for x in rows))
        self.assertEqual((await self.client.put('/lab-fs/file',params={'path':'/notes','type':'dir'})).status,200)
        path={'path':'/notes/hello.txt'};data='Привет'.encode()
        self.assertEqual((await self.client.put('/lab-fs/file',params=path)).status,200)
        self.assertEqual((await self.client.post('/lab-fs/file',params=path,data=data)).status,200)
        self.assertEqual(await (await self.client.get('/lab-fs/file',params=path)).read(),data)
        self.assertEqual((await self.client.delete('/lab-fs/file',params={'path':'/notes'})).status,409)
        self.assertEqual((await self.client.delete('/lab-fs/file',params=path)).status,200)
        self.assertEqual((await self.client.delete('/lab-fs/file',params={'path':'/notes'})).status,200)
    async def test_fs_protected_and_traversal(self):
        before=self.device.snapshot.copy()
        for path in ('/config.json','/build','/items.json','/layout.json','/scenario.txt'):
            self.assertEqual((await self.client.post('/lab-fs/file',params={'path':path},data=b'x')).status,403)
        for path in ('/../snapshot.json','/a/../../b','/a/./x','/.hidden'):
            self.assertEqual((await self.client.get('/lab-fs/file',params={'path':path})).status,400)
        link=self.device.state/'littlefs'/'outside';link.symlink_to(self.device.state/'snapshot.json')
        self.assertEqual((await self.client.get('/lab-fs/file',params={'path':'/outside'})).status,403)
        self.assertEqual((await self.client.post('/lab-fs/file',params={'path':'/x'},data=b'x',headers={'Origin':'http://example.com'})).status,403)
        self.assertEqual(self.device.snapshot,before)
    async def test_fs_binary_and_size(self):
        path={'path':'/file.bin'};data=bytes(range(256))
        self.assertEqual((await self.client.post('/lab-fs/file',params=path,data=data)).status,200)
        self.assertEqual(await (await self.client.get('/lab-fs/file',params=path)).read(),data)
        self.assertEqual((await self.client.post('/lab-fs/file',params=path,data=b'x'*(1024*1024+1))).status,413)
        self.assertEqual(await (await self.client.get('/lab-fs/file',params=path)).read(),data)
    def test_format(self):
        self.assertEqual(frame('scenar','Привет'.encode()),b'scenar|0012|'+ 'Привет'.encode());self.assertEqual(patch_bundle(ORIGINAL),PATCH)
        with self.assertRaises(ValueError):patch_bundle('different build')
if __name__=='__main__':unittest.main()

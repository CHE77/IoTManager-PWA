import copy,json,uuid
from pathlib import Path
from unittest.mock import patch
from aiohttp.test_utils import TestClient,TestServer
from test_lab import ProtocolTests
from transactions import baseline
from server import Device,make_app

# Reuse setup without collecting the legacy tests a second time.
import unittest
class TransactionTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp=ProtocolTests.asyncSetUp
    asyncTearDown=ProtocolTests.asyncTearDown
    receive=ProtocolTests.receive
    def payload(self):
        d=self.device;c=copy.deepcopy(d.snapshot['config']);c[0]['descr']='Изменение'
        return dict(id=str(uuid.uuid4()),baseline=copy.deepcopy(baseline(d)),expectedLayout=copy.deepcopy(d.snapshot['layout']),config=c,layout=d.make_layout(c),scenario='// test')
    async def tx(self,ws,cmd,p=None):
        await ws.send_str(cmd+'|'+json.dumps(p or {},ensure_ascii=False));return json.loads(await self.receive(ws,'txresp'))
    async def reject(self,ws,cmd,p):
        await ws.send_str(cmd+'|'+json.dumps(p));self.assertTrue((await ws.receive_str(timeout=2)).startswith('/laberror|'))
    async def test_commit_restart_idempotency(self):
        ws=await self.client.ws_connect('/ws');p=self.payload();self.assertEqual((await self.tx(ws,'/txprepare',p))['state'],'prepared');self.assertEqual(self.device.snapshot['revision'],0)
        r=await self.tx(ws,'/txcommit',{'id':p['id']});self.assertEqual(r['revision'],1);self.assertEqual(await self.tx(ws,'/txcommit',{'id':p['id']}),r);await ws.close()
        restart=Device(self.device.assets,self.device.state);self.assertEqual(restart.snapshot['tx_receipts'][p['id']],r);self.assertEqual(restart.snapshot['scenario'],'// test')
        ws=await self.client.ws_connect('/ws');self.assertEqual(await self.tx(ws,'/txstatus',{'id':p['id']}),r);await ws.close()
    async def test_concurrent_commit(self):
        a=await self.client.ws_connect('/ws');b=await self.client.ws_connect('/ws');p=self.payload();q=self.payload();await self.tx(a,'/txprepare',p);await self.tx(b,'/txprepare',q);await self.tx(a,'/txcommit',{'id':p['id']});await self.reject(b,'/txcommit',{'id':q['id']});self.assertEqual(self.device.snapshot['revision'],1);await a.close();await b.close()
    async def test_invalid_layout_stale_abort(self):
        ws=await self.client.ws_connect('/ws');p=self.payload();q=copy.deepcopy(p);q['layout']=[];await self.reject(ws,'/txprepare',q);q=copy.deepcopy(p);q['baseline']['scenario']='stale';await self.reject(ws,'/txprepare',q);await self.tx(ws,'/txprepare',p);await self.tx(ws,'/txabort',{'id':p['id']});await self.reject(ws,'/txcommit',{'id':p['id']});self.assertEqual(self.device.snapshot['revision'],0);await ws.close()
    async def test_disconnect_discards_preparation(self):
        ws=await self.client.ws_connect('/ws');p=self.payload();await self.tx(ws,'/txprepare',p);await ws.close();ws=await self.client.ws_connect('/ws');await self.reject(ws,'/txcommit',{'id':p['id']});self.assertEqual((await self.tx(ws,'/txstatus',{'id':p['id']}))['state'],'unknown');self.assertEqual(self.device.snapshot['revision'],0);await ws.close()
    async def test_undo_and_revision_guard(self):
        ws=await self.client.ws_connect('/ws');p=self.payload();old=copy.deepcopy(self.device.snapshot);await self.tx(ws,'/txprepare',p);await self.tx(ws,'/txcommit',{'id':p['id']});info=await self.tx(ws,'/txinfo');q={'id':str(uuid.uuid4()),'undo':info['undo'],'revision':info['revision']};r=await self.tx(ws,'/txundo',q);self.assertEqual(r['revision'],2);self.assertEqual(self.device.snapshot['config'],old['config']);self.assertEqual(self.device.snapshot['scenario'],old['scenario']);await self.reject(ws,'/txundo',{**q,'id':str(uuid.uuid4())});await ws.close()
    async def test_snapshot_failure_and_repair(self):
        ws=await self.client.ws_connect('/ws');p=self.payload();await self.tx(ws,'/txprepare',p)
        with patch('server.os.replace',side_effect=OSError('simulated failure')):await self.reject(ws,'/txcommit',{'id':p['id']})
        self.assertEqual(self.device.snapshot['revision'],0);self.assertEqual(Device(self.device.assets,self.device.state).snapshot['revision'],0)
        p=self.payload();await self.tx(ws,'/txprepare',p);await self.tx(ws,'/txcommit',{'id':p['id']});(self.device.state/'scenario.txt').write_text('stale');self.assertEqual(await (await self.client.get('/scenario.txt')).text(),'// test');self.assertEqual(await (await self.client.get('/lab-fs/file',params={'path':'/scenario.txt'})).text(),'// test');Device(self.device.assets,self.device.state);self.assertEqual((self.device.state/'scenario.txt').read_text(),'// test');await ws.close()
# Do not collect imported class.
del ProtocolTests

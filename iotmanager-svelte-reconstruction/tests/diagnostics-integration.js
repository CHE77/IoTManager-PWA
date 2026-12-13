// Read-only diagnostic and guarded stale-save test against a temporary Web Lab instance.
import assert from 'node:assert/strict';
import {LabTransport} from '../src/lib/transport.js';import {FileClient} from '../src/lib/files.js';import {baseline,inspectDevice} from '../src/lib/diagnostics.js';
const url=process.argv[2];if(!url||!/^http:\/\/127\.0\.0\.1:\d+$/.test(url))throw Error('Specify temporary loopback Web Lab URL');
const t=new LabTransport(url.replace('http:','ws:')+'/ws');const f=new FileClient({mode:'lab',http:url+'/lab-fs',readOnly:true});
try{const r=await inspectDevice(t,f);console.log(JSON.stringify(r.report,null,2));assert.equal(r.report.ok,true);assert.ok(r.backup);const m=await t.loadConfig();const stale=baseline(m);stale.scenario+='// stale';await assert.rejects(t.saveConfig(m.config,m.scenario,m.widgets,m.settings,stale),/Запись отменена/);assert.equal((await t.loadConfig()).scenario,m.scenario);console.log('Diagnostics and stale-write rejection OK');}finally{t.close()}

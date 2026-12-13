import test from 'node:test';import assert from 'node:assert/strict';import {sanitizeTrace} from '../scripts/trace.mjs';
test('trace only records approved metadata',()=>{assert.deepEqual(sanitizeTrace({event:'command',cmd:'/config',bytes:42,password:'secret',data:'secret',header:'secret with spaces'}),{event:'command',bytes:42,cmd:'/config'});assert.equal(sanitizeTrace({event:'secret'}),null)});

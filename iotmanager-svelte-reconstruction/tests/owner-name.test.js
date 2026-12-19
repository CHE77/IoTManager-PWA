import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerCommand} from '../lab/ownerName.js';

const id = '0123456789abcdef'.repeat(2);
const decode = data => new TextDecoder().decode(data);

test('lab owner uses a bounded generation, operation id and exact UTF-8', () => {
  const after = '🌱'.repeat(24);
  const command = ownerCommand(id,{revision:0x12345678,after,before:'excluded',other:42});
  assert.equal(command.length,132);
  assert.deepEqual([...command.slice(0,4)],[18,52,86,120]);
  assert.equal(decode(command.slice(4,36)),id);
  assert.equal(decode(command.slice(36)),after);
  assert.equal(decode(ownerCommand(id)),id);
});

test('lab owner rejects incomplete or altered drafts before transmission', () => {
  for (const invalid of ['','a',id+'0',id.toUpperCase(),[id]]) assert.throws(() => ownerCommand(invalid));
  for (const revision of [0,-1,NaN,1.5,'1',0x100000000])
    assert.throws(() => ownerCommand(id,{revision,after:'A'}));
  for (const after of ['',' A','A\n','\ud800','Я'.repeat(49)])
    assert.throws(() => ownerCommand(id,{revision:1,after}));
});

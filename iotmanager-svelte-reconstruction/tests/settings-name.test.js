import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectDeviceName,previewName} from '../src/lib/settingsName.js';

test('Name budget is 96 UTF-8 bytes including multibyte letters and emoji',() => {
  for (const [glyph,limit] of [['x',96],['Я',48],['海',32],['🌊',24]]) {
    const full = glyph.repeat(limit);
    assert.deepEqual(inspectDeviceName(full),{bytes:96,issue:null});
    assert.deepEqual(inspectDeviceName(full+'x'),{bytes:97,issue:'length'});
  }
});

test('Same edge, control and UTF-8 rules as the firmware, without normalization',() => {
  for (const input of [null,undefined,42,'']) assert.equal(inspectDeviceName(input).issue,'empty');
  for (const input of [' ',' x','x ']) assert.equal(inspectDeviceName(input).issue,'space');
  for (const glyph of ['\0','\n','\x1f','\x7f','\x80','\x9f','\u202a','\u202e','\u2066','\u2069','\udfff','\ud800'])
    assert.equal(inspectDeviceName('A'+glyph+'B').issue,'character');
  for (const input of ['Датчик моря','a  b','\u00a0a','🌊','a\u0301','"Кухня"'])
    assert.equal(inspectDeviceName(input).issue,null);
});

test('Preview references only the current name, proposed name and public revision',() => {
  const snapshot = Object.freeze({name:'Теплица',revision:'c'.repeat(64),timezone:2});
  for (const next of [snapshot.name,'bad ','x'.repeat(97),''])
    assert.equal(previewName(snapshot,next).change,null);
  const after = 'Теплица  2';
  const {change} = previewName(snapshot,after);
  assert.ok(Object.isFrozen(change));
  assert.deepEqual(change,{before:snapshot.name,after,revision:snapshot.revision});
  assert.equal(snapshot.name,'Теплица');
});

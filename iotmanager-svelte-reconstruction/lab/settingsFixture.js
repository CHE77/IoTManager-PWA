// Public interoperability fixture for the disposable lab only.
import {root} from './settingsRoutes.js';

// Public synthetic material only. There is no key exchange in this lab.
export async function identity(epoch, document='settingsSafe') {
  const range = start => Uint8Array.from({length: 32}, (_, i) => i + start);
  const master = await crypto.subtle.importKey('raw', range(0), 'HKDF', false, ['deriveKey']);
  const derive = (direction, usage) => crypto.subtle.deriveKey({
    name: 'HKDF', hash: 'SHA-256', salt: range(32 + epoch),
    info: new TextEncoder().encode('IoTM RPC v1 session ' + direction + ' AES-256-GCM')
  }, master, {name: 'AES-GCM', length: 256}, false, [usage]);
  return Object.freeze({root, document, scope: Object.freeze({epoch}), expiresAt: performance.now()+60000,
    principal: 'reader_1', context: Uint8Array.of(0,0,0,0,0,0,0,epoch),
    sendKey: await derive('c2d', 'encrypt'), receiveKey: await derive('d2c', 'decrypt')});
}

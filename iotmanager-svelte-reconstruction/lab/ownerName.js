import {inspectDeviceName} from '../src/lib/settingsName.js';

// This route exists only on the isolated local owner's HTTP origin.
export function ownerCommand(id,change) {
  if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw Error('Invalid operation');
  const token = new TextEncoder().encode(id);
  if (!change) return token;
  if (!Number.isInteger(change.revision) || change.revision < 1 ||
      change.revision > 0xffffffff || inspectDeviceName(change.after).issue)
    throw Error('Invalid local draft');
  const name = new TextEncoder().encode(change.after);
  const bytes = new Uint8Array(36+name.length);
  new DataView(bytes.buffer).setUint32(0,change.revision,false);
  bytes.set(token,4);
  bytes.set(name,36);
  return bytes;
}

export async function ownerName(epoch,id,change) {
  const action = !id ? 'snapshot' : change ? 'rename' : 'receipt';
  const headers = {'X-Lab':'settings'};
  if (id) headers['Content-Type'] = 'application/octet-stream';
  const reply = await fetch('/'+action+'/'+epoch,{
    method:'POST',headers,body:id ? ownerCommand(id,change) : undefined,
    credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)
  });
  if (!reply.ok) throw Error('Owner action unavailable');
  return reply.json();
}

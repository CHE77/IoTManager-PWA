// Match RpcNameValidation.h exactly. No trimming or Unicode normalization.
// TextEncoder replaces lone surrogates, so check the source string first.
const encoder = new TextEncoder();
export const nameLimit = 96;

export function inspectDeviceName(name) {
  if (typeof name !== 'string' || !name.length) return {bytes:0, issue:'empty'};
  const bytes = encoder.encode(name).length;
  if (name.startsWith(' ') || name.endsWith(' ')) return {bytes, issue:'space'};
  if (/[\u0000-\u001f\u007f-\u009f\ud800-\udfff\u202a-\u202e\u2066-\u2069]/u.test(name))
    return {bytes, issue:'character'};
  return {bytes, issue:bytes > nameLimit ? 'length' : null};
}

// A preview is scoped to one verified projection, never a write request.
// Its public revision does not replace a durable writer precondition.
export function previewName(snapshot, next) {
  const {bytes,issue} = inspectDeviceName(next);
  if (issue || next === snapshot.name) return {bytes,issue,change:null};
  return {bytes,issue,change:Object.freeze({
    before:snapshot.name, after:next, revision:snapshot.revision
  })};
}

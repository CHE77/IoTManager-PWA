// Exact synthetic routes shared by the reader and the loopback relay.
export const root = '/' + 'x'.repeat(100) + '/' + 'y'.repeat(23);
const base = root + '/rpc/v1/reader_1/settingsSafe/';
export const requestTopic = base + 'get';
export const replyTopic = base + 'reply';
const index = root + '/rpc/v1/reader_1/configIndex/';
const catalog = root + '/rpc/v1/reader_1/catalog/';
const bindings = root + '/rpc/v1/reader_1/bindings/';
export function labRoutes(mode='settingsSafe') {
  if (mode==='bindings') return {requestTopic:bindings+'get',replyTopic:bindings+'reply',limit:281,requestSize:32};
  if (mode==='catalog') return {requestTopic:catalog+'get',replyTopic:catalog+'reply',limit:281,requestSize:32};
  if (mode==='configIndex') return {requestTopic:index+'get',replyTopic:index+'reply',limit:186,requestSize:26};
  if (mode==='settingsSafe') return {requestTopic,replyTopic,limit:281,requestSize:26};
  throw Error('Unknown lab scope');
}

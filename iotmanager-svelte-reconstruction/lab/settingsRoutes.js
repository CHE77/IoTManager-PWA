// Exact synthetic routes shared by the reader and the loopback relay.
export const root = '/' + 'x'.repeat(100) + '/' + 'y'.repeat(23);
const base = root + '/rpc/v1/reader_1/settingsSafe/';
export const requestTopic = base + 'get';
export const replyTopic = base + 'reply';
const index = root + '/rpc/v1/reader_1/configIndex/';
export function labRoutes(indexOnly) {
  return indexOnly ? {requestTopic:index+'get',replyTopic:index+'reply',limit:186}
    : {requestTopic,replyTopic,limit:281};
}

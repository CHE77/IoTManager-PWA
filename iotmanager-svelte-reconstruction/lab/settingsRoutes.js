// Exact synthetic routes shared by the reader and the loopback relay.
export const root = '/' + 'x'.repeat(100) + '/' + 'y'.repeat(23);
const base = root + '/rpc/v1/reader_1/settingsSafe/';
export const requestTopic = base + 'get';
export const replyTopic = base + 'reply';

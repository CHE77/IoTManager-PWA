// Headless Chrome for the disposable H5 lab. Only a new profile and the
// child process pipe are used. No debugger listener or installed add-on.
import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

export function startChrome(executable) {
  const profile = mkdtempSync(resolve('chrome-'));
  const child = spawn(executable,[
    '--headless','--no-first-run','--no-default-browser-check','--disable-sync',
    '--disable-extensions','--disable-background-networking','--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--remote-debugging-pipe','--user-data-dir='+profile,'about:blank'
  ],{stdio:['ignore','ignore','ignore','pipe','pipe']});
  const pending = new Map();
  let id = 0, buffer = '';
  const stopped = new Promise(done => child.once('close',() => {
    for (const finish of pending.values()) finish(null);
    done();
  }));
  child.on('error',() => {}); // close rejects outstanding requests
  const input = child.stdio[3], output = child.stdio[4];
  input.on('error',() => child.kill());
  output.on('error',() => child.kill());
  output.setEncoding('utf8');
  output.on('data',chunk => {
    buffer += chunk;
    let end;
    while ((end=buffer.indexOf('\0')) >= 0) {
      const message = JSON.parse(buffer.slice(0,end));
      buffer = buffer.slice(end+1);
      pending.get(message.id)?.(message);
    }
  });

  function call(method,params={},sessionId) {
    return new Promise((accept,reject) => {
      const key = ++id;
      const timeout = setTimeout(() => finish(null),6000);
      function finish(message) {
        clearTimeout(timeout);
        pending.delete(key);
        if (!message || message.error) reject(Error('Chrome command failed: '+method));
        else accept(message.result);
      }
      pending.set(key,finish);
      input.write(JSON.stringify({id:key,method,params,sessionId})+'\0',error => {
        if (error) finish(null);
      });
    });
  }
  async function page(url) {
    const {targetId} = await call('Target.createTarget',{url:'about:blank'});
    const {sessionId} = await call('Target.attachToTarget',{targetId,flatten:true});
    const command = (method,params) => call(method,params,sessionId);
    async function evaluate(expression) {
      const {result,exceptionDetails} = await command('Runtime.evaluate',{
        expression,awaitPromise:true,returnByValue:true
      });
      if (exceptionDetails) throw Error('Unexpected browser script error');
      return result.value;
    }
    async function until(condition,label) {
      const deadline = performance.now()+6000;
      do {
        if (await evaluate('Boolean('+condition+')')) return;
        await wait(50);
      } while (performance.now()<deadline);
      throw Error('Browser timeout: '+label);
    }
    async function click(text) {
      const button = '[...document.querySelectorAll("button")].find(b=>!b.disabled&&b.innerText.trim()==='+JSON.stringify(text)+')';
      await until(button,text);
      await evaluate(button+'.click()');
    }
    const shows = text => until('document.body.innerText.includes('+JSON.stringify(text)+')',text);
    await command('Network.enable');
    await command('Emulation.setDeviceMetricsOverride',{width:360,height:820,mobile:true,deviceScaleFactor:1});
    await command('Page.navigate',{url});
    await until('document.location.href==='+JSON.stringify(url)+'&&document.readyState==="complete"','navigation');
    return {command,evaluate,until,click,shows};
  }
  async function close() {
    const timer = setTimeout(() => child.kill('SIGKILL'),3000);
    try {
      if (child.exitCode === null && !child.signalCode) await call('Browser.close').catch(() => child.kill());
      await stopped;
    } finally { clearTimeout(timer); }
  }
  return {page,close};
}

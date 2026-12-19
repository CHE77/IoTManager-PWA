// Serialized into the production service worker by scripts/pwa.mjs.
export function installShell(worker,version,assets){
 const prefix='iotmanager-mqtt-shell-v1-';
 const name=prefix+version;
 const origin=worker.location.origin;
 worker.addEventListener('install',event=>{
  // Reject the whole installation on a missing asset, redirect or byte mismatch.
  // Never force activation while the current client may be sending a command.
  const files=Object.entries(assets).map(([path,integrity])=>new Request(origin+path,{
   credentials:'omit',redirect:'error',mode:'same-origin',cache:'reload',integrity
  }));
  event.waitUntil(worker.caches.open(name).then(cache=>cache.addAll(files)));
 });
 worker.addEventListener('activate',event=>{
  event.waitUntil(worker.caches.keys().then(keys=>Promise.all(keys
   .filter(key=>key.startsWith(prefix)&&key!==name)
   .map(key=>worker.caches.delete(key)))));
 });
 worker.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||req.headers.has('authorization')||req.headers.has('range'))return;
  const url=new URL(req.url);
  if(url.origin!==origin)return;
  // Do not intercept the legacy UI, ESP proxy, Lab endpoints or arbitrary queries.
  const launch=req.mode==='navigate'&&url.pathname==='/'&&url.search==='?mode=mqtt-classic';
  const asset=req.mode!=='navigate'&&!url.search&&url.pathname!=='/index.html'&&
              Object.prototype.hasOwnProperty.call(assets,url.pathname);
  if(!launch&&!asset)return;
  const path=launch?'/index.html':url.pathname;
  event.respondWith(worker.caches.open(name).then(cache=>cache.match(origin+path))
   .then(hit=>hit||worker.fetch(req)));
 });
}

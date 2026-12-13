// Serve only the generated candidate, not local project files. WebSocket proxy uses existing Web Lab.
import {proxies} from './proxy.mjs';
import {createServer} from 'vite';
import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {gunzipSync} from 'node:zlib';
const root=resolve('release/data_svelte');
const files=new Map([['/',['index.html','text/html; charset=utf-8',false]],['/index.html',['index.html','text/html; charset=utf-8',false]],['/build/bundle.js',['build/bundle.js.gz','application/javascript; charset=utf-8',true]],['/build/bundle.css',['build/bundle.css.gz','text/css; charset=utf-8',true]],['/module-docs.json',['module-docs.json.gz','application/json; charset=utf-8',true]]]);
await readFile(join(root,'index.html'));
const server=await createServer({configFile:false,root,server:{host:'127.0.0.1',port:5175,strictPort:true,hmr:false,proxy:proxies()},plugins:[{name:'packed-ui-preview',configureServer(server){server.middlewares.use(async(req,res,next)=>{const path=new URL(req.url,'http://localhost').pathname;if(path==='/ws'||path==='/esp-ws'||path.startsWith('/lab-fs/')||path.startsWith('/esp-api/'))return next();const entry=files.get(path);if(!entry){res.statusCode=404;res.end();return}try{let body=await readFile(join(root,entry[0]));res.setHeader('Content-Type',entry[1]);res.setHeader('Cache-Control','no-store');if(entry[2]){res.setHeader('Vary','Accept-Encoding');const gzip=/(?:^|,)\s*gzip\s*(?:;\s*q=(?!0(?:\.0*)?(?:\s*,|\s*$))[0-9.]+)?\s*(?:,|$)/i.test(req.headers['accept-encoding']||'');if(gzip)res.setHeader('Content-Encoding','gzip');else body=gunzipSync(body)}res.end(body)}catch(e){res.statusCode=500;res.end(e.message)}})}}]});await server.listen();console.log('Packed UI: http://127.0.0.1:5175/ (Web Lab 8765)');

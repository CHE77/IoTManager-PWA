import {readFile,readdir,mkdir,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const source=resolve('dist-bundle'),out=resolve('release/data_svelte');
// Build candidate only. Never write to a firmware checkout or live device.
const names=await readdir(source),css=names.filter(n=>n.endsWith('.css'));
if(css.length!==1||!names.includes('bundle.js'))throw Error('Ожидается один CSS и bundle.js');
const docs=JSON.parse(await readFile(join(source,'module-docs.json'),'utf8'));
if(docs.schema!==1||!docs.modules?.length)throw Error('Выполните npm run docs до сборки');
const files=[['build/bundle.js.gz',await readFile(join(source,'bundle.js'))],['build/bundle.css.gz',await readFile(join(source,css[0]))],['module-docs.json.gz',Buffer.from(JSON.stringify(docs))]];
const index=Buffer.from('<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>IoTManager 5.0.0</title><link rel="stylesheet" href="/build/bundle.css?v=07"><script defer src="/build/bundle.js?v=07"></script></head><body><div id="app"></div></body></html>');
await rm(out,{recursive:true,force:true});await mkdir(join(out,'build'),{recursive:true});await writeFile(join(out,'index.html'),index);
let manifest={target:'Web Lab; ESP32 read-only trial, deployment not validated',revision:docs.revision,files:[{path:'index.html',bytes:index.length,sha256:createHash('sha256').update(index).digest('hex')}]};
for(const [path,raw] of files){const gz=gzipSync(raw,{level:9});if(!gunzipSync(gz).equals(raw))throw Error('gzip mismatch');await writeFile(join(out,path),gz);manifest.files.push({path,bytes:gz.length,uncompressed:raw.length,sha256:createHash('sha256').update(gz).digest('hex')});}
await mkdir('release',{recursive:true});await writeFile('release/manifest.json',JSON.stringify(manifest,null,2));console.log(JSON.stringify(manifest,null,2));console.log('Сформирован release/data_svelte. Это кандидат на замену UI, не прошивайте ESP32 без адаптации транспорта.');

import {trace} from './trace.js';
export const MAX_FILE=1024*1024;
export function normalizePath(path){
 if(typeof path!=='string'||!path.startsWith('/')||/[\\\u0000-\u001f]/.test(path))throw Error('Недопустимый путь');
 const a=path.split('/').filter(Boolean);if(a.some(x=>x==='.'||x==='..'||x.startsWith('.')))throw Error('Недопустимый путь');return '/'+a.join('/');
}
export function childPath(dir,name){if(typeof name!=='string'||!name||name.includes('/')||name==='.'||name==='..')throw Error('Недопустимое имя');return normalizePath(normalizePath(dir)+'/'+name)}
export function protectedPath(path){return /^\/(?:config\.json|layout\.json|scenario\.txt|items\.json|widgets\.json|index\.html|build|favicon\.ico)(?:\/|$)/.test(path)}
export function normalizeEntries(dir,rows){if(!Array.isArray(rows))throw Error('Ожидался список файлов');return rows.map(row=>{const raw=String(row.name??'');const name=raw.split('/').filter(Boolean).pop();const path=childPath(dir,name);return {name,path,type:row.type==='dir'?'dir':'file',size:Number(row.size)||0,readonly:!!row.readonly||protectedPath(path)}}).sort((a,b)=>Number(b.type==='dir')-Number(a.type==='dir')||a.name.localeCompare(b.name))}
export class FileClient{
 constructor(target,fetcher=globalThis.fetch.bind(globalThis)){this.target=target;this.fetcher=fetcher;this.authorization=''}
 async request(url,options={}){if(this.target.mode==='mqtt')throw Error('HTTP/LittleFS недоступны в MQTT-режиме');const headers={...(options.headers||{})};if(this.authorization)headers.Authorization=this.authorization;const started=Date.now(),kind=options.method||'GET';trace('http_start',{kind});let r;try{r=await this.fetcher(url,{...options,headers,cache:'no-store',redirect:'error',signal:options.signal??AbortSignal.timeout(12000)});trace('http_done',{kind,code:r.status,ms:Date.now()-started})}catch(e){trace('http_error',{kind,ms:Date.now()-started});throw e}if(!r.ok)throw Error(`HTTP ${r.status}: ${String(await r.text()).slice(0,160)}`);return r}
 async list(dir){dir=normalizePath(dir);const url=this.target.mode==='lab'?`${this.target.http}/list`:`${this.target.http}/list`;return normalizeEntries(dir,await (await this.request(url+'?dir='+encodeURIComponent(dir))).json())}
 async read(path){path=normalizePath(path);if(this.target.mode!=='lab'&&/^\/(?:set|status|list|edit|login|ui|update|localota|localota_handler|restart)(?:\/|$)/.test(path))throw Error('Путь занят HTTP-командой прошивки');const url=this.target.mode==='lab'?`${this.target.http}/file?path=${encodeURIComponent(path)}`:`${this.target.http}${path.split('/').map(encodeURIComponent).join('/')}?download=1`;const r=await this.request(url);const size=Number(r.headers.get('content-length'));if(size>MAX_FILE)throw Error('Файл больше 1 МиБ');const bytes=new Uint8Array(await r.arrayBuffer());if(bytes.length>MAX_FILE)throw Error('Файл больше 1 МиБ');return bytes}
 assertWrite(path){if(this.target.readOnly||this.target.mode!=='lab')throw Error('Прямое подключение: только чтение');if(protectedPath(path)||path==='/')throw Error('Системный файл защищён')}
 async write(path,method,body,type){path=normalizePath(path);this.assertWrite(path);if(body?.size>MAX_FILE||body?.byteLength>MAX_FILE)throw Error('Файл больше 1 МиБ');await this.request(`${this.target.http}/file?path=${encodeURIComponent(path)}${type?'&type='+type:''}`,{method,body})}
 async save(path,bytes){await this.write(path,'POST',bytes);const actual=await this.read(path);const expected=bytes instanceof Blob?new Uint8Array(await bytes.arrayBuffer()):bytes;if(actual.length!==expected.length||actual.some((b,i)=>b!==expected[i]))throw Error('Контрольное чтение не совпало')}
 create(path,type='file'){return this.write(path,'PUT',undefined,type)}
 remove(path){return this.write(path,'DELETE')}
}

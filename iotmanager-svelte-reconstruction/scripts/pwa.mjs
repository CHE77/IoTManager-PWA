import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {installShell} from './shell-worker.mjs';

// Only files produced by this build may enter the dedicated shell cache.
// The bundle for the embedded web UI uses a separate Vite configuration.
export function pwaShell(){
 return {
  name:'iotmanager-pwa-shell',apply:'build',enforce:'post',
  transformIndexHtml(){
   return [{tag:'link',attrs:{rel:'manifest',href:'/manifest.webmanifest'},injectTo:'head'}];
  },
  async writeBundle({dir},bundle){
   const names=['index.html','manifest.webmanifest','iot-192.png','iot-512.png','iot-maskable.png',
    ...Object.keys(bundle).filter(path=>/^assets\/[\w.-]+\.(?:js|css)$/.test(path)).sort()];
   const assets={};
   for(const name of names){
    const bytes=await readFile(join(dir,name));
    assets['/'+name]='sha256-'+createHash('sha256').update(bytes).digest('base64');
   }
   const version=createHash('sha256').update(JSON.stringify(assets)).digest('hex').slice(0,20);
   const source='('+installShell.toString()+')(self,'+JSON.stringify(version)+','+JSON.stringify(assets)+');\n';
   await writeFile(join(dir,'sw.js'),source);
  }
 };
}

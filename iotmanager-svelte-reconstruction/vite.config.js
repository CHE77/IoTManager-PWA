import {pwaShell} from './scripts/pwa.mjs';
import {tracePlugin} from './scripts/trace.mjs';
import {defineConfig} from 'vite';import {svelte} from '@sveltejs/vite-plugin-svelte';import {proxies} from './scripts/proxy.mjs';
export default defineConfig({plugins:[svelte(),tracePlugin(),pwaShell()],define:{'import.meta.env.IOTM_PWA':'true','import.meta.env.VITE_IOTM_ESP_ONLY':JSON.stringify(process.env.IOTM_ESP_ONLY==='1'?'1':'0')},server:{host:'127.0.0.1',port:5174,strictPort:true,proxy:proxies()}});

import {defineConfig} from 'vite';
import {svelte} from '@sveltejs/vite-plugin-svelte';
import {resolve} from 'node:path';
export default defineConfig({plugins:[svelte()],build:{outDir:'dist-bundle',emptyOutDir:true,cssCodeSplit:false,sourcemap:false,lib:{entry:resolve('src/main.js'),name:'IoTManagerUI',formats:['iife'],fileName:()=> 'bundle.js'},rollupOptions:{output:{inlineDynamicImports:true,assetFileNames:'[name][extname]'}}}});

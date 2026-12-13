import {readFile} from 'node:fs/promises';
import {inspectLayout} from '../src/lib/layoutComparison.js';
try {
 const path=process.argv[2];if(!path)throw Error('Usage: npm run compare:layout -- <backup.json>');
 const b=JSON.parse(await readFile(path,'utf8'));if(b.format!=='iotmanager-config-backup'||b.schema!==1||!Array.isArray(b.files?.['layout.json']))throw Error('Unsupported backup format');
 const r=inspectLayout({config:b.files['config.json'],widgets:b.files['widgets.json'],settings:b.device},b.files['layout.json']);
 console.log(JSON.stringify({ok:r.ok,detail:r.detail,comparison:r.summary},null,2));if(!r.ok)process.exitCode=1;
} catch(e){console.error('Не удалось прочитать резервную копию или неподдерживаемый формат.');process.exitCode=2}

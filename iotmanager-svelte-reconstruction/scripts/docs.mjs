import {readFile,readdir,mkdir,writeFile,rename,rm,mkdtemp} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve,join,relative,basename,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
const project=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const upstream='https://github.com/Serghei63/IoTManager-feature-psram-json-optimization.git';
export async function buildCatalog(root,revision='unknown'){
 const modules=[],skipped=[];
 async function walk(dir){for(const e of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const p=join(dir,e.name);if(e.isDirectory())await walk(p);else if(e.isFile()&&e.name==='modinfo.json'){
 const path=relative(root,p).split('\\').join('/');try{const raw=JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));const about=raw.about;if(!about||typeof about!=='object'||Array.isArray(about))throw Error('нет about');const subtypes=[...new Set((Array.isArray(raw.configItem)?raw.configItem:[]).map(x=>x?.subtype).filter(x=>typeof x==='string'))];modules.push({name:about.moduleName||basename(dirname(p)),path,subtypes,about,menuSection:raw.menuSection??''})}catch(e){skipped.push({path,error:e.message})}
 }}}
 await walk(join(root,'src','modules'));if(!modules.length)throw Error('Не найдено ни одного корректного modinfo.json');return {schema:1,revision,modules,skipped};
}
async function main(){let temp;try{let root=process.argv[2];if(!root){temp=await mkdtemp(join(tmpdir(),'iotm-docs-'));root=join(temp,'repo');execFileSync('git',['clone','--depth','1','--single-branch','--filter=blob:none','--sparse','--branch','main',upstream,root],{stdio:'inherit'});execFileSync('git',['-C',root,'sparse-checkout','set','src/modules'],{stdio:'inherit'})}root=resolve(root);let revision='local (без git)';try{revision=execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim();if(execFileSync('git',['-C',root,'status','--porcelain','--','src/modules'],{encoding:'utf8'}).trim())revision+=' + local changes'}catch{}const catalog=await buildCatalog(root,revision);const target=join(project,'public','module-docs.json');await mkdir(dirname(target),{recursive:true});await writeFile(target+'.tmp',JSON.stringify(catalog));await rename(target+'.tmp',target);console.log(`Справочник: ${catalog.modules.length} модулей; пропущено ${catalog.skipped.length}; ${revision}`);for(const x of catalog.skipped)console.warn(x.path,x.error)}finally{if(temp)await rm(temp,{recursive:true,force:true})}}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error(e.message);process.exitCode=1});

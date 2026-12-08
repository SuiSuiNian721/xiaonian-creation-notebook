import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'yaml';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source=join(root,'plugins/dsh-drawing');
const output=join(root,'artifacts/dsh-drawing/packages',new Date().toISOString().replace(/[:.]/g,'-'));
const stage=join(output,'package');await mkdir(join(stage,'lib'),{recursive:true});
const manifest=JSON.parse(await readFile(join(source,'package.json'),'utf8'));
parse(await readFile(join(source,'cordis.patch.yml'),'utf8'));
for(const name of ['package.json','cordis.patch.yml','README.md'])await copyFile(join(source,name),join(stage,name));
const inputs=new Set();
for(const entry of ['host','server']){
  const result=await build({entryPoints:[join(source,`src/${entry}.mjs`)],outfile:join(stage,`lib/${entry}.mjs`),bundle:true,platform:'node',format:'esm',target:'node24',external:['@deepseek-ai/*'],banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);"},metafile:true});
  for(const path of Object.keys(result.metafile.inputs))if(!path.startsWith('node_modules/'))inputs.add(path);
}
if([...inputs].some(path=>/framework\/(server|store)\.mjs|character-life\//.test(path)))throw new Error('绘图包不应包含整套工作台运行时。');
for(const name of ['convert.py','workflow_to_api.py','runtime_probe.py','LICENSE']){
  const path=`integrations/comfy/${name}`;await mkdir(dirname(join(stage,path)),{recursive:true});await copyFile(join(root,path),join(stage,path));
}
const npmCli=process.env.npm_execpath||join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
await copyFile(join(root,'node_modules/yaml/LICENSE'),join(stage,'lib/YAML-LICENSE'));
await mkdir(join(stage,'tools'),{recursive:true});
await copyFile(join(root,'tools/ComfyUI-ProcessControl.ps1'),join(stage,'tools/ComfyUI-ProcessControl.ps1'));
const packed=JSON.parse(execFileSync(process.execPath,[npmCli,'pack',stage,'--pack-destination',output,'--json','--ignore-scripts'],{cwd:root,encoding:'utf8'}))[0];
if(packed.files.some(item=>/node_modules|\.sqlite|\.env|credentials/.test(item.path)))throw new Error('安装包包含用户资料。');
const report={name:manifest.name,version:manifest.version,package:join(output,packed.filename),stage,inputs:[...inputs],files:packed.files.map(item=>item.path),bytes:packed.size};
await writeFile(join(output,'build-report.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify(report,null,2));

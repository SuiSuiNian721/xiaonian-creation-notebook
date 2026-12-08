import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'yaml';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source=join(root,'plugins/dsh-mc-skin');
// Each build gets its own staging folder; old review artifacts remain intact.
const output=join(root,'artifacts/dsh-skin/packages',new Date().toISOString().replace(/[:.]/g,'-'));
const stage=join(output,'package');
await mkdir(join(stage,'lib'),{recursive:true});
const manifest=JSON.parse(await readFile(join(source,'package.json'),'utf8'));
parse(await readFile(join(source,'cordis.patch.yml'),'utf8'));
for(const name of ['package.json','cordis.patch.yml','README.md'])await copyFile(join(source,name),join(stage,name));
await build({entryPoints:[join(source,'src/host.mjs')],outfile:join(stage,'lib/host.mjs'),bundle:true,platform:'node',format:'esm',target:'node24',packages:'external'});
const client=await build({entryPoints:[join(source,'client/index.js')],bundle:true,platform:'browser',format:'cjs',target:'chrome140',external:['react','react/jsx-runtime'],loader:{'.css':'text'},write:false});
await writeFile(join(stage,'lib/client.js'),`window.__ModuleLoader__.load({id:${JSON.stringify(manifest.name)},factory(require) {\nconst module = {exports:{}}; const exports = module.exports;\n${client.outputFiles[0].text}\nreturn module.exports;\n}});\n`,'utf8');
const tracked=execFileSync('git',['ls-files','-z','integrations/minecraft-pixel-skin','integrations/minecraft-skin/skin_adapter.py'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
const allowed=tracked.filter(name=>name==='integrations/minecraft-skin/skin_adapter.py'||/^integrations\/minecraft-pixel-skin\/(SKILL\.md|references\/|scripts\/.*\.py$|assets\/(templates\/|vendor\/|review-template\.html$))/.test(name));
for(const name of allowed){await mkdir(dirname(join(stage,name)),{recursive:true});await copyFile(join(root,name),join(stage,name));}
const npmCli=process.env.npm_execpath||join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
if(!existsSync(npmCli))throw new Error('未找到 npm-cli.js，请通过 npm run package:dsh-skin 构建。');
const packed=JSON.parse(execFileSync(process.execPath,[npmCli,'pack',stage,'--pack-destination',output,'--json','--ignore-scripts'],{cwd:root,encoding:'utf8'}))[0];
if(packed.files.some(item=>/node_modules|\.sqlite|\.env|credentials|sources\//.test(item.path)))throw new Error('安装包包含白名单之外的资料。');
const report={name:manifest.name,version:manifest.version,package:join(output,packed.filename),stage,files:packed.files.map(item=>item.path),bytes:packed.size};
await writeFile(join(output,'build-report.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify(report,null,2));

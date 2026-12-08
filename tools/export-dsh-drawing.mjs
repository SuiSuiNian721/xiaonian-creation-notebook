import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {dirname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const report=JSON.parse(await readFile(process.argv[2],'utf8'));
const target=join(root,'artifacts/dsh-drawing/github-repo');
if(!resolve(report.stage).startsWith(join(root,'artifacts/dsh-drawing/packages')+sep))throw new Error('构建产物不在本项目目录。');
await mkdir(target,{recursive:true});
const files=new Set([...report.inputs,'tests/dsh-drawing.test.mjs','tools/Install-DshDrawing.ps1',...report.files.filter(p=>p.startsWith('integrations/'))]);
for(const path of files){await mkdir(dirname(join(target,path)),{recursive:true});await copyFile(join(root,path),join(target,path));}
for(const path of report.files){await mkdir(dirname(join(target,path)),{recursive:true});await copyFile(join(report.stage,path),join(target,path));}
await mkdir(join(target,'tools'),{recursive:true});await copyFile(join(root,'plugins/dsh-drawing/build.mjs'),join(target,'tools/build.mjs'));
const manifest=JSON.parse(await readFile(join(target,'package.json'),'utf8'));
manifest.repository={type:'git',url:'https://github.com/SuiSuiNian721/dsh-drawing.git'};
manifest.scripts={build:'node tools/build.mjs',test:'node --test tests/*.test.mjs'};
manifest.devDependencies={esbuild:'0.28.2',yaml:JSON.parse(await readFile(join(root,'node_modules/yaml/package.json'),'utf8')).version};
await writeFile(join(target,'package.json'),JSON.stringify(manifest,null,2)+'\n','utf8');
await writeFile(join(target,'.gitignore'),'node_modules/\nartifacts/\n*.tgz\n*.sqlite*\n.env*\n','utf8');
await writeFile(join(target,'THIRD_PARTY.md'),'# 第三方资源\n\n`integrations/comfy/workflow_to_api.py` 是工作台现有的 Comfy CLI 工作流转换器副本，保留原文件说明；随附 GPL-3.0 许可证见 `integrations/comfy/LICENSE`。其提及的原始转换算法为 Unlicense 项目。发布包含完整 Python 源码。\n\nDSH 运行时包与 esbuild 通过依赖声明使用，不打入此仓库的业务产物。\n','utf8');
console.log(target);

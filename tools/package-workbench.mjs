import { existsSync,mkdirSync,writeFileSync,readdirSync,copyFileSync,readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname,resolve,relative,isAbsolute,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const output=resolve(root,process.env.AI_FUTURE_PACKAGE_OUTPUT || 'dist-workbench-logs');
const outputRelative=relative(root,output);
if(!outputRelative || outputRelative==='..' || outputRelative.startsWith('..'+sep) || isAbsolute(outputRelative))throw new Error('构建输出必须位于当前工程的独立子目录内。');
const toolkit=process.env.AI_FUTURE_BUILD_TOOLS || 'F:\\小汐的研究日志';
const requireTools=createRequire(resolve(toolkit,'package.json'));
const {build,Platform,Arch}=requireTools('electron-builder');
const electronDist=resolve(toolkit,'node_modules/electron/dist');
if(!existsSync(resolve(electronDist,'electron.exe'))) throw new Error('Electron 构建运行时不存在。');
const electronVersion=requireTools('electron/package.json').version;
const workbenchVersion='0.10.1';
const minecraftRoot=resolve(root,'integrations/airi-minecraft');
if(!existsSync(resolve(minecraftRoot,'node_modules/isolated-vm/isolated-vm.js')))throw new Error('请先在 integrations/airi-minecraft 执行 npm ci，准备 Minecraft 运行端依赖。');
for(const dependency of ['quickjs-emscripten','ejs','yaml','json5'])if(!existsSync(resolve(root,'node_modules',dependency,'package.json')))throw new Error('请先在项目根目录执行 npm ci，准备角色运行端依赖：'+dependency);
const artifacts=await build({projectDir:root,targets:Platform.WINDOWS.createTarget('dir',Arch.x64),config:{
  appId:'ai.future.workbench',productName:'AI未来 工作台',electronDist,electronVersion,asar:false,npmRebuild:false,
  directories:{output},extraMetadata:{main:'desktop/workbench.cjs',version:workbenchVersion,description:'AI-未来统一角色创作工作台'},
  files:['desktop/workbench.cjs','desktop/workbench-preload.cjs','desktop/workbench-immersion.cjs','desktop/companion-*.cjs','desktop/companion-*.mjs','desktop/process-stdio.cjs','desktop/process-log-window.cjs','framework/**','public-workbench/**','integrations/xiaoxi/**','integrations/comfy/**','integrations/minecraft-pixel-skin/**','integrations/minecraft-skin/**','!**/__pycache__/**','!**/*.pyc','tools/workbench-mcp.mjs','tools/qq-extract.ps1','tools/qa-workbench.mjs','tools/qa-companion.mjs','tools/qa-card-studio.mjs','tools/qa-drawing.mjs','tools/qa-drawing-manager.mjs','tools/qa-launcher-split.mjs','tools/qa-process-log.mjs','tools/qa-mc-skin.mjs','tools/skin-qa-fixture.mjs','package.json','WORKBENCH.md','docs/workbench-*.md','THIRD_PARTY_NOTICES.md'],
  extraResources:[
    {from:resolve(root,'docs/character-life-sources.md'),to:'character-life-sources.md'},
    {from:minecraftRoot,to:'airi-minecraft',filter:['worker.mjs','package.json','package-lock.json','source-manifest.json','adaptations.json','README.md','LICENSE*','upstream/**','node_modules/**','!**/*.tgz','!upstream/**/*.test.ts','!node_modules/**/test/**','!node_modules/**/tests/**']},
    {from:process.execPath,to:'airi-minecraft/runtime/node.exe'},
  ],
  win:{target:'dir',signAndEditExecutable:false},
}});
mkdirSync(output,{recursive:true});
// This runtime has its own npm lock. Preserve that tree outside the app dependency pruner.
const minecraftDependencies=resolve(output,'win-unpacked/resources/airi-minecraft/node_modules');
function copyRuntimeDirectory(source,destination) {
  mkdirSync(destination,{recursive:true});
  for(const entry of readdirSync(source,{withFileTypes:true})) {
    const from=resolve(source,entry.name);const to=resolve(destination,entry.name);
    if(entry.isSymbolicLink())throw new Error('Minecraft 依赖快照包含链接，请先核对：'+from);
    if(entry.isDirectory())copyRuntimeDirectory(from,to);
    else copyFileSync(from,to);
  }
}
copyRuntimeDirectory(resolve(minecraftRoot,'node_modules'),minecraftDependencies);
if(!existsSync(resolve(minecraftDependencies,'tsx/package.json')))throw new Error('Minecraft 运行端依赖未完整进入桌面包。');
const minecraftCheck=spawnSync(resolve(output,'win-unpacked/resources/airi-minecraft/runtime/node.exe'),['--no-node-snapshot',resolve(output,'win-unpacked/resources/airi-minecraft/worker.mjs'),'--self-test'],{encoding:'utf8',windowsHide:true});
if(minecraftCheck.status!==0)throw new Error('打包后的 AIRI Minecraft 自检失败：'+(minecraftCheck.stderr||minecraftCheck.error?.message||minecraftCheck.stdout));
console.log('打包后的 AIRI Minecraft 依赖与隔离执行器自检通过。');
const packagedApp=resolve(output,'win-unpacked/resources/app');
const characterRuntimeCheck=spawnSync(resolve(output,'win-unpacked/resources/airi-minecraft/runtime/node.exe'),['--no-node-snapshot',resolve(packagedApp,'framework/character-runtime/self-test.mjs')],{encoding:'utf8',windowsHide:true,timeout:20000});
if(characterRuntimeCheck.status!==0)throw new Error('打包后的角色运行端自检失败：'+(characterRuntimeCheck.stderr||characterRuntimeCheck.error?.message||characterRuntimeCheck.stdout));
console.log(characterRuntimeCheck.stdout.trim());
const sourceFiles={};
function verifySource(path) {
  const absolute=resolve(root,path);
  for(const entry of readdirSync(absolute,{withFileTypes:true})) {
    if(entry.name==='__pycache__'||entry.name.endsWith('.pyc'))continue;
    const child=path+'/'+entry.name;
    if(entry.isSymbolicLink())throw new Error('源码检查不接受链接：'+child);
    if(entry.isDirectory())verifySource(child);
    else {
      const sourceHash=createHash('sha256').update(readFileSync(resolve(root,child))).digest('hex');
      const packageHash=createHash('sha256').update(readFileSync(resolve(packagedApp,child))).digest('hex');
      if(sourceHash!==packageHash)throw new Error('包内文件与源码不一致：'+child);
      sourceFiles[child]=sourceHash;
    }
  }
}
for(const folder of ['framework','public-workbench','integrations/comfy'])verifySource(folder);
for(const path of ['desktop/workbench.cjs','desktop/workbench-preload.cjs','desktop/workbench-immersion.cjs','desktop/companion-host.cjs','desktop/companion-life.cjs','desktop/companion-electron.mjs','desktop/companion-preload.cjs','desktop/companion-branding.cjs','desktop/companion-presentation.cjs','desktop/process-stdio.cjs','desktop/process-log-window.cjs','tools/qq-extract.ps1','tools/qa-companion.mjs','tools/qa-drawing-manager.mjs','tools/qa-drawing.mjs','tools/qa-launcher-split.mjs','tools/qa-process-log.mjs','tools/qa-workbench.mjs','tools/qa-card-studio.mjs','tools/workbench-mcp.mjs']) {
  const hash=createHash('sha256').update(readFileSync(resolve(root,path))).digest('hex');
  if(hash!==createHash('sha256').update(readFileSync(resolve(packagedApp,path))).digest('hex'))throw new Error('包内入口与源码不一致：'+path);
  sourceFiles[path]=hash;
}
const gitValue=args=>{const result=spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true});if(result.status!==0)throw new Error('无法记录源码版本。');return result.stdout.trim();};
const buildRecord={at:new Date().toISOString(),productName:'AI未来 工作台',workbenchVersion,electronVersion,sourceCommit:gitValue(['rev-parse','HEAD']),sourceBranch:gitValue(['branch','--show-current']),sourceDirty:!!gitValue(['status','--porcelain']),sourceFiles,artifacts,modules:9,bundledIntegrations:[{id:'xiaoxi',version:'0.1.29'},{id:'airi-minecraft',version:'0.15.1',sourceCommit:'89ec1e953f2e3b6f529d1f387d19bf5678ec6814',nodeVersion:process.versions.node},{id:'minecraft-pixel-skin',version:'0.2.1',eyeTemplates:{eye_A:'1.0.0',eye_B:'1.0.0'}}],externalModelsBundled:false};
writeFileSync(resolve(output,'build-record.json'),JSON.stringify(buildRecord,null,2),'utf8');
writeFileSync(resolve(packagedApp,'build-record.json'),JSON.stringify(buildRecord,null,2),'utf8');
console.log(`已核对 ${Object.keys(sourceFiles).length} 个源码文件的包内 SHA256。`);
console.log('Windows 工作台已构建至 '+resolve(output,'win-unpacked')+'。');

import { existsSync,mkdirSync,writeFileSync,readdirSync,copyFileSync } from 'node:fs';
import { dirname,resolve,relative,isAbsolute,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const output=resolve(root,process.env.AI_FUTURE_PACKAGE_OUTPUT || 'dist-workbench');
const outputRelative=relative(root,output);
if(!outputRelative || outputRelative==='..' || outputRelative.startsWith('..'+sep) || isAbsolute(outputRelative))throw new Error('构建输出必须位于当前工程的独立子目录内。');
const toolkit=process.env.AI_FUTURE_BUILD_TOOLS || 'F:\\小汐的研究日志';
const requireTools=createRequire(resolve(toolkit,'package.json'));
const {build,Platform,Arch}=requireTools('electron-builder');
const electronDist=resolve(toolkit,'node_modules/electron/dist');
if(!existsSync(resolve(electronDist,'electron.exe'))) throw new Error('Electron 构建运行时不存在。');
const electronVersion=requireTools('electron/package.json').version;
const minecraftRoot=resolve(root,'integrations/airi-minecraft');
if(!existsSync(resolve(minecraftRoot,'node_modules/isolated-vm/isolated-vm.js')))throw new Error('请先在 integrations/airi-minecraft 执行 npm ci，准备 Minecraft 运行端依赖。');
const artifacts=await build({projectDir:root,targets:Platform.WINDOWS.createTarget('dir',Arch.x64),config:{
  appId:'ai.future.workbench',productName:'AI未来 工作台',electronDist,electronVersion,asar:false,npmRebuild:false,
  directories:{output},extraMetadata:{main:'desktop/workbench.cjs',version:'0.5.0',description:'AI-未来统一角色创作工作台'},
  files:['desktop/workbench.cjs','framework/**','public-workbench/**','integrations/xiaoxi/**','integrations/comfy/**','integrations/minecraft-pixel-skin/**','integrations/minecraft-skin/**','!**/__pycache__/**','!**/*.pyc','tools/workbench-mcp.mjs','tools/qa-workbench.mjs','tools/qa-card-studio.mjs','tools/qa-drawing.mjs','tools/qa-mc-skin.mjs','tools/skin-qa-fixture.mjs','package.json','WORKBENCH.md','docs/workbench-*.md','THIRD_PARTY_NOTICES.md'],
  extraResources:[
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
writeFileSync(resolve(output,'build-record.json'),JSON.stringify({at:new Date().toISOString(),productName:'AI未来 工作台',electronVersion,artifacts,modules:8,bundledIntegrations:[{id:'xiaoxi',version:'0.1.29'},{id:'airi-minecraft',version:'0.15.1',sourceCommit:'89ec1e953f2e3b6f529d1f387d19bf5678ec6814',nodeVersion:process.versions.node},{id:'minecraft-pixel-skin',version:'0.2.1',eyeTemplates:{eye_A:'1.0.0',eye_B:'1.0.0'}}],externalModelsBundled:false},null,2),'utf8');
console.log('Windows 工作台已构建至 '+resolve(output,'win-unpacked')+'。');

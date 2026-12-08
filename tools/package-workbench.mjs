import { existsSync,mkdirSync,writeFileSync } from 'node:fs';
import { dirname,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const toolkit=process.env.AI_FUTURE_BUILD_TOOLS || 'F:\\小汐的研究日志';
const requireTools=createRequire(resolve(toolkit,'package.json'));
const {build,Platform,Arch}=requireTools('electron-builder');
const electronDist=resolve(toolkit,'node_modules/electron/dist');
if(!existsSync(resolve(electronDist,'electron.exe'))) throw new Error('Electron 构建运行时不存在。');
const electronVersion=requireTools('electron/package.json').version;
const artifacts=await build({projectDir:root,targets:Platform.WINDOWS.createTarget('dir',Arch.x64),config:{
  appId:'ai.future.workbench',productName:'AI未来 工作台',electronDist,electronVersion,asar:false,npmRebuild:false,
  directories:{output:'dist-workbench'},extraMetadata:{main:'desktop/workbench.cjs',version:'0.5.0',description:'AI-未来统一角色创作工作台'},
  files:['desktop/workbench.cjs','framework/**','public-workbench/**','integrations/xiaoxi/**','integrations/comfy/**','tools/workbench-mcp.mjs','tools/qa-workbench.mjs','tools/qa-card-studio.mjs','tools/qa-drawing.mjs','package.json','WORKBENCH.md','docs/workbench-*.md','THIRD_PARTY_NOTICES.md'],
  win:{target:'dir',signAndEditExecutable:false},
}});
mkdirSync(resolve(root,'dist-workbench'),{recursive:true});
writeFileSync(resolve(root,'dist-workbench/build-record.json'),JSON.stringify({at:new Date().toISOString(),productName:'AI未来 工作台',electronVersion,artifacts,modules:8,bundledIntegrations:[{id:'xiaoxi',version:'0.1.29'}],externalModelsBundled:false},null,2),'utf8');
console.log('Windows 工作台已构建至 dist-workbench/win-unpacked。');

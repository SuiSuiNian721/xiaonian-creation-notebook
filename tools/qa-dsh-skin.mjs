import {_electron as electron} from 'playwright-core';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile,readFile,stat} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const directory=resolve(process.env.DSH_SKIN_QA_DIR||join(root,'artifacts/dsh-skin/desktop-qa'));
await mkdir(directory,{recursive:true});
const env={...process.env,DSH_HOME:join(directory,'home')};
delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({executablePath:process.env.DSH_EXECUTABLE||'F:\\DSH\\DeepSeek Harness.exe',args:[`--user-data-dir=${join(directory,'electron')}`],env,timeout:60000});
const messages=[];
app.process().stderr.on('data',data=>messages.push(String(data)));
try{
  const page=await app.firstWindow();
  page.on('pageerror',error=>messages.push('PAGEERROR: '+error.stack+'\n'));
  page.on('console',message=>{if(message.type()==='error')messages.push('CONSOLE: '+message.text()+'\n');});
  await page.waitForTimeout(15000);
  const skin=page.getByRole('button',{name:'MC 皮肤',exact:true});
  if(await skin.count()){
    await skin.click();
    await page.locator('#afs-canvas[data-ready="true"]').waitFor({timeout:30000});
    console.log('SKIN_PANEL_FOUND');
    if(process.env.DSH_SKIN_QA_TEST==='1'){
      await page.locator('[data-mode="uv"]').click();
      assert.equal(await page.locator('#afs-uv').evaluate(image=>image.naturalWidth),64);
      await page.locator('[data-mode="layers"]').click();
      await page.waitForFunction(()=>document.querySelector('#afs-layers').naturalWidth>0);
      await page.locator('[data-mode="3d"]').click();
      await page.locator('#afs-outer').uncheck();
      await page.locator('#afs-outer').check();
      const saved=join(directory,'download.png');
      await app.evaluate(({session},filePath)=>{session.defaultSession.on('will-download',(_event,item)=>item.setSavePath(filePath));},saved);
      await page.locator('[data-download="skin.png"]').click();
      const deadline=Date.now()+15000;
      while(Date.now()<deadline){if(await stat(saved).then(()=>true,()=>false))break;await new Promise(done=>setTimeout(done,100));}
      const fixturePath=join(directory,'home/profiles/desktop/data/ai-future-skin/fixture.png');
      assert.deepEqual(await readFile(saved),await readFile(fixturePath));
      await page.locator('[data-action="approve"]').click();
      await page.waitForFunction(()=>document.querySelector('#afs-version-status').textContent.includes('确认'));
      await page.locator('#afs-name').fill('切换面板保留草稿');
      await page.locator('#afs-instruction').fill('仅验证草稿，不提交模型。');
      await page.getByRole('button',{name:'插件',exact:true}).click();
      await skin.click();
      assert.equal(await page.locator('#afs-name').inputValue(),'切换面板保留草稿');
      await page.locator('#afs-source-file').setInputFiles(fixturePath);
      await page.waitForFunction(()=>document.querySelector('#afs-preview-title').textContent==='原皮肤预览');
      await page.locator('#afs-canvas[data-ready="true"]').waitFor();
      await page.locator('[data-action="remove-source"]').click();
      await page.locator('[data-job]').first().click();
      await page.locator('#afs-canvas[data-ready="true"]').waitFor();
      await page.screenshot({path:join(directory,'desktop-tested.png')});
      console.log('DESKTOP_CHECKS_PASSED: 3D UV layers upload approve download-byte-match draft-remount');
      await writeFile(join(directory,'desktop-checks.json'),JSON.stringify({passed:true,realModel:false,downloadSha256:createHash('sha256').update(await readFile(saved)).digest('hex'),errors:messages.filter(item=>item.startsWith('PAGEERROR'))},null,2),'utf8');
    }
  }
  console.log(JSON.stringify(await Promise.all(app.windows().map(async window=>({url:window.url(),text:(await window.locator('body').innerText()).slice(0,5000)}))),null,2));
  await page.screenshot({path:join(directory,'desktop.png')});
  if(process.env.DSH_SKIN_QA_KEEP==='1')await new Promise(()=>{});
}finally{
  await writeFile(join(directory,'desktop-stderr.log'),messages.join(''),'utf8');
  await app.close();
}

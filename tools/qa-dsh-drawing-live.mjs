import {_electron as electron} from 'playwright-core';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';

const directory=resolve('artifacts/dsh-drawing/live-qa');await mkdir(directory,{recursive:true});
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.DSH_HOME;
const app=await electron.launch({executablePath:'F:/DSH/DeepSeek Harness.exe',env,timeout:60000});
const page=await app.firstWindow();let logs='';app.process().stderr.on('data',value=>logs+=value);
await page.waitForTimeout(12000);
async function snapshot(){const text=await page.locator('body').innerText();await writeFile(join(directory,'desktop.txt'),text,'utf8');await page.screenshot({path:join(directory,'desktop.png')});console.log(text.slice(-14000));}
await snapshot();
const rl=createInterface({input:process.stdin,terminal:false});
console.log('READY: snapshot / send / plugins / action / close');
for await(const line of rl){
  try{
    if(line==='close'){break;}
    if(line==='snapshot')await snapshot();
    if(line==='action'){
      const code=await readFile(join(directory,'action.mjs'),'utf8');
      await new (Object.getPrototypeOf(async function(){}).constructor)('page','app','snapshot',code)(page,app,snapshot);
    }
    if(line==='plugins'){await page.getByRole('button',{name:'插件',exact:true}).click();await page.waitForTimeout(1500);await snapshot();}
    if(line==='send'){
      await page.keyboard.press('Control+n');await page.waitForTimeout(500);
      const prompt=await readFile(join(directory,'prompt.txt'),'utf8');
      const editors=page.locator('[contenteditable="true"]');console.log('EDITORS '+await editors.count());
      await editors.first().fill(prompt);await editors.first().press('Enter');await page.waitForTimeout(1500);await snapshot();
    }
  }catch(error){console.log('ERROR '+error.stack);}
}
rl.close();process.stdin.pause();
await writeFile(join(directory,'stderr.log'),logs,'utf8');await app.close();

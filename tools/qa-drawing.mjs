import {app,BrowserWindow} from 'electron';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createWorkbench} from '../framework/server.mjs';

const directory=resolve(process.env.AI_FUTURE_DRAWING_QA_DIR||'qa/drawing-desktop');mkdirSync(directory,{recursive:true});
const portable=join(directory,'portable'),comfyCore=join(portable,'ComfyUI');mkdirSync(join(comfyCore,'comfy'),{recursive:true});
for(const file of ['main.py','server.py','nodes.py'])writeFileSync(join(comfyCore,file),'# ComfyUI fixture\n','utf8');
app.setPath('userData',join(directory,'profile'));app.commandLine.appendSwitch('disable-renderer-backgrounding');
const pause=ms=>new Promise(resolveDelay=>setTimeout(resolveDelay,ms));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfJkAAAAASUVORK5CYII=','base64');
const graph={'1':{class_type:'TestImage',inputs:{text:'桌上的蓝色陶瓷杯',width:64,height:64,image:['3',0]}},'2':{class_type:'SaveImage',inputs:{images:['1',0],filename_prefix:'qa'}},'3':{class_type:'LoadImage',inputs:{image:'old.png'}}};
const schema={TestImage:{input:{required:{text:['STRING',{multiline:true}],width:['INT',{min:1,max:1024}],height:['INT',{min:1,max:1024}],image:['IMAGE']}}},SaveImage:{output_node:true,input:{required:{images:['IMAGE'],filename_prefix:['STRING']}}},LoadImage:{input:{required:{image:[['old.png']]}}}};
const histories={},requests=[],checks=[],errors=[];let runtime,window,server,aiCalls=0,opened=0,lastPrompt;
app.whenReady().then(async()=>{
try{
  server=createServer(async(req,res)=>{const parts=[];for await(const part of req)parts.push(part);let body;try{body=JSON.parse(Buffer.concat(parts).toString()||'{}');}catch{body={};}requests.push(req.url);res.setHeader('content-type','application/json');
    if(req.url==='/system_stats')res.end(JSON.stringify({system:{comfyui_version:'fixture'},devices:[]}));
    else if(req.url==='/object_info')res.end(JSON.stringify(schema));
    else if(req.url==='/upload/image'){schema.LoadImage.input.required.image[0].push('uploaded.png');res.end(JSON.stringify({name:'uploaded.png',subfolder:'',type:'input'}));}
    else if(req.url==='/prompt'){lastPrompt=body.prompt;res.end(JSON.stringify({prompt_id:body.prompt_id,number:0}));setTimeout(()=>{histories[body.prompt_id]={status:{status_str:'success',completed:true},outputs:{'2':{images:[{filename:'验收.png',subfolder:'',type:'output'}]}}};},250);}
    else if(req.url.startsWith('/history/'))res.end(JSON.stringify(histories));
    else if(req.url==='/queue')res.end(JSON.stringify({queue_running:[],queue_pending:[]}));
    else if(req.url.startsWith('/view?')){res.setHeader('content-type','image/png');res.end(png);}
    else{res.statusCode=404;res.end('{}');}
  });await new Promise(resolveListen=>server.listen(0,'127.0.0.1',resolveListen));
  runtime=await createWorkbench({dataDir:join(directory,'data'),drawingOptions:{WebSocketImpl:null},aiOptions:{codexRunner:async()=>{aiCalls++;return{text:JSON.stringify({explanation:'已按要求生成工作流副本。',workflow:graph})};}},openComfyUI:async()=>{opened++;}});
  const api=async(path,body,method=body===undefined?'GET':'POST')=>{const response=await fetch(runtime.url+path,{method,...(body===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(body)})});assert.equal(response.status,200,path);return response.json();};
  window=new BrowserWindow({width:1420,height:960,show:false,webPreferences:{offscreen:true,backgroundThrottling:false,contextIsolation:true,nodeIntegration:false,sandbox:true}});
  window.webContents.on('console-message',event=>{if(/Uncaught|TypeError|ReferenceError/.test(event.message))errors.push(event.message);});
  const js=code=>window.webContents.executeJavaScript(code);const click=selector=>js(`document.querySelector(${JSON.stringify(selector)}).click();void 0`);
  const fill=(selector,value)=>js(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});n.value=${JSON.stringify(value)};n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  async function wait(label,test){for(let i=0;i<150;i++){if(await test())return;await pause(100);}throw new Error('等待超时：'+label);}
  const visible=selector=>js(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
  const shot=async name=>{await pause(200);writeFileSync(join(directory,name+'.png'),(await window.webContents.capturePage()).toPNG());};
  await window.loadURL(runtime.url);await wait('首页',()=>visible('[data-add="drawing"]'));await click('[data-add="drawing"]');await wait('绘图侧栏',()=>visible('[data-module-nav="drawing"]'));await click('[data-module-nav="drawing"]');await wait('绘图页',()=>visible('#connect-comfy'));
  assert.equal(requests.length,0);await shot('empty');checks.push('添加与打开不启动工具、不连接服务、不调用 AI');
  await click('#tab-config');await wait('配置表单',()=>visible('#module-config-form'));await fill('[name="serviceUrl"]',`http://127.0.0.1:${server.address().port}`);await fill('[name="outputPath"]',join(directory,'output'));
  await fill('[name="comfyPath"]',portable);await click('#discover-comfy');await wait('ComfyUI 本体检测',()=>js(`document.querySelector('#config-feedback')?.textContent.includes('已找到 ComfyUI 本体')`));
  assert.equal(await js(`document.querySelector('[name="comfyPath"]').value`),comfyCore);assert.equal(await js(`document.querySelector('[name="serviceUrl"]').value`),`http://127.0.0.1:${server.address().port}`);assert.equal(await js(`document.querySelector('[name="outputPath"]').value`),join(directory,'output'));assert.equal(await js(`document.querySelector('#discover-comfy').textContent`),'检测本机 ComfyUI');checks.push('检测便携包中的 ComfyUI 本体，保留未保存的服务与作品目录，不依赖启动器');
  await js(`document.querySelector('#module-config-form').requestSubmit();void 0`);await wait('配置保存',()=>js(`document.querySelector('#config-feedback').textContent==='配置已保存'`));assert.equal(requests.length,0);
  await click('#tab-overview');await wait('连接按钮',()=>visible('#connect-comfy'));await click('#connect-comfy');await wait('连接成功',()=>js(`document.querySelector('#drawing-connection')?.textContent.includes('已连接')`));await click('#open-comfy');await wait('打开原生 ComfyUI',async()=>opened===1);checks.push('保存独立配置、显式连接真实协议及打开原生 ComfyUI');
  await click('#tab-workflows');await wait('导入按钮',()=>visible('#workflow-file'));await js(`(()=>{const transfer=new DataTransfer();transfer.items.add(new File([JSON.stringify(${JSON.stringify(graph)})],'验收工作流.json',{type:'application/json'}));const n=document.querySelector('#workflow-file');n.files=transfer.files;n.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait('工作流出现',()=>visible('[data-use-workflow]'));await click('[data-use-workflow]');await wait('参数表单',()=>visible('[data-parameter="1:text"]'));await fill('[data-parameter="1:text"]','新提示词草稿');await click('#tab-workflows');await wait('工作流列表',()=>visible('[data-use-workflow]'));await click('[data-use-workflow]');await wait('草稿恢复',()=>js(`document.querySelector('[data-parameter="1:text"]')?.value==='新提示词草稿'`));checks.push('文件导入、真实参数控件及跨页草稿恢复');
  await js(`(()=>{const transfer=new DataTransfer();transfer.items.add(new File([Uint8Array.from(atob('${png.toString('base64')}'),c=>c.charCodeAt(0))],'新参考.png',{type:'image/png'}));const n=document.querySelector('[data-image-field="3:image"]');n.files=transfer.files;n.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await wait('上传图片被选中',()=>js(`document.querySelector('[data-parameter="3:image"]')?.value==='uploaded.png'&&!document.querySelector('#generate-image').disabled`));
  await click('#tab-workflows');await wait('上传后工作流列表',()=>visible('[data-use-workflow]'));await click('[data-use-workflow]');await wait('新参考图草稿恢复',()=>js(`document.querySelector('[data-parameter="3:image"]')?.value==='uploaded.png'`));
  await js(`document.querySelector('#drawing-generate-form').requestSubmit();void 0`);await wait('绘图结果',()=>visible('.drawing-gallery img'));assert.equal(requests.filter(path=>path==='/prompt').length,1);assert.equal(lastPrompt['3'].inputs.image,'uploaded.png');checks.push('实际文件上传刷新图片选项，跨页保留并在提交图中使用新参考图');
  await click('[data-image-view]');await wait('图片放大',()=>visible('.drawing-lightbox'));await click('.drawing-lightbox button');await shot('drawing');checks.push('真实表单提交、任务完成、图片归档与放大查看');
  await js(`location.hash='/settings';void 0`);await wait('全局 AI 配置',()=>visible('#shared-ai-form'));await js(`document.querySelector('[name="enabled"]').checked=true;document.querySelector('[name="mcpEnabled"]').checked=true;document.querySelector('#shared-ai-form').requestSubmit();void 0`);await wait('全局保存',()=>js(`document.querySelector('#ai-feedback')?.textContent==='共用连接已保存。'`));await click('#ai-test');await wait('共用 AI 连接成功',()=>js(`document.querySelector('#ai-feedback')?.textContent==='连接成功'`));assert.equal(aiCalls,1);await shot('shared-ai');checks.push('全局 Codex/API 设置、MCP 开关与真实公共调用路径');
  await js(`location.hash='/module/drawing';void 0`);await wait('绘图表单',()=>visible('#write-workflow'));await js(`document.querySelector('.drawing-assistant').open=true;void 0`);await fill('#workflow-instruction','创建一个蓝色杯子的测试工作流');await click('#write-workflow');await wait('AI 候选',()=>js(`document.querySelector('#import-candidate')?.hidden===false`));assert.equal(aiCalls,2);await click('#import-candidate');await wait('采用候选',async()=> (await api('/api/modules/drawing/workflows')).workflows.length===2);assert.equal(requests.filter(path=>path==='/prompt').length,1);await shot('assistant');checks.push('AI 使用公共连接，候选须主动采用且不会自动生成');
  await click('#theme-toggle');await wait('深色',()=>js(`document.documentElement.dataset.theme==='dark'`));await shot('drawing-dark');
  window.webContents.setZoomFactor(1.25);await pause(200);assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);await shot('zoom-125');window.webContents.setZoomFactor(1);
  window.setMinimumSize(360,500);window.setContentSize(390,844);await pause(200);assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);await shot('mobile');checks.push('明暗主题、125% 缩放与 390px 无页面横向溢出');
  assert.deepEqual(errors,[]);writeFileSync(join(directory,'result.json'),JSON.stringify({ok:true,checks,errors,aiCalls,submissions:requests.filter(path=>path==='/prompt').length},null,2),'utf8');
}catch(error){writeFileSync(join(directory,'failure.json'),JSON.stringify({checks,errors,error:error.stack},null,2),'utf8');if(window)writeFileSync(join(directory,'failure.png'),(await window.webContents.capturePage()).toPNG());process.exitCode=1;}
finally{if(window)window.destroy();if(runtime)await runtime.close();if(server){server.closeAllConnections();await new Promise(resolveClose=>server.close(resolveClose));}app.exit(process.exitCode||0);}
});

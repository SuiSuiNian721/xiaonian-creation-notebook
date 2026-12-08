import {escape as e,icon,moduleIcon,eventList,help,downloadJson} from './components.js';
import {mountInstallation} from './installation-view.js';

const API='/api/modules/drawing';
const LABELS={text:'提示词',prompt:'提示词',width:'宽度',height:'高度',steps:'采样步数',seed:'随机种子',noise_seed:'随机种子',cfg:'引导强度',denoise:'重绘强度',sampler_name:'采样器',scheduler:'调度器',image:'参考图',batch_size:'张数',filename_prefix:'文件名前缀',unet_name:'扩散模型',clip_name:'文本编码器',vae_name:'VAE',ckpt_name:'模型',lora_name:'LoRA'};
const STATUS={submitting:'提交中',queued:'排队中',running:'生成中',unknown:'待核实',completed:'已完成',failed:'失败',cancelled:'已取消'};
const tabs=[['overview','绘图'],['workflows','工作流'],['resources','资源安装'],['config','接入配置'],['records','运行记录']];

export function mount(root,ctx){
  const find=selector=>root.querySelector(selector);
  let tab=ctx.ui.moduleTabs.drawing||'overview',controller,data,workflow,candidate,polling,generation=0,tabRequest=0,uploading=0;
  const post=(path,body={},timeoutMs=30000)=>ctx.api(API+path,{method:'POST',body,timeoutMs});
  const load=async()=>{data=await ctx.api(API+'/state');return data;};
  const report=(message,error=false)=>{const node=find('#drawing-feedback');if(node){node.textContent=message;node.className='form-feedback'+(error?' error':'');}else ctx.notify(message,error);};
  const run=(button,job)=>ctx.action(button,async()=>{try{await job();}catch(error){if(!ctx.signal.aborted)report(error.message,true);}});
  root.innerHTML=`<div class="module-heading">${moduleIcon('drawing','large')}<div class="heading-title"><h1>角色绘图</h1>${help('使用已有 ComfyUI。AI 助手与其他模块共用工作台设置中的桥接/API，MCP 可提供给外部 AI 接入。','绘图说明')}</div><div class="remove-control"><button class="button ghost small" id="remove-module" type="button">移除入口</button><small>保留配置与资料</small></div></div><div class="module-tabs" role="tablist" aria-label="模块页面">${tabs.map(([id,label])=>`<button id="tab-${id}" type="button" role="tab" data-tab="${id}" aria-controls="module-panel">${label}</button>`).join('')}</div><section id="module-panel" role="tabpanel"></section>`;

  function readValues(){const values={};for(const field of workflow?.fields||[]){const node=find(`[data-parameter="${CSS.escape(field.key)}"]`);if(!node)continue;values[field.key]=field.type==='number'?Number(node.value):field.type==='boolean'?node.checked:field.type==='select'?field.choices.find(value=>String(value)===node.value):node.value;}return values;}
  function saveDraft(){if(workflow&&find('[data-parameter]'))ctx.drafts.write('drawing:'+workflow.id,readValues());}
  function inputField(field,value){
    const id='draw-'+field.key.replaceAll(':','-'),attr=`id="${e(id)}" data-parameter="${e(field.key)}"`;
    let input;
    if(field.type==='select')input=`<select ${attr}>${field.choices.map(option=>`<option value="${e(option)}" ${option===value?'selected':''}>${e(option)}</option>`).join('')}</select>`;
    else if(field.type==='boolean')input=`<input ${attr} type="checkbox" ${value?'checked':''}>`;
    else if(field.multiline)input=`<textarea ${attr} rows="4" maxlength="100000">${e(value)}</textarea>`;
    else input=`<input ${attr} type="${field.type==='number'?'number':'text'}" value="${e(value)}" ${field.type==='number'?`step="${e(field.step)}" ${field.min!==undefined?`min="${field.min}"`:''} ${field.max!==undefined?`max="${field.max}"`:''}`:''}>`;
    return `<div class="field ${field.multiline?'drawing-wide':''}"><div class="field-label"><label for="${e(id)}">${e(LABELS[field.input]||field.label)}</label>${help(field.group+' · '+field.input,field.group+'参数说明')}</div>${input}${field.image?`<label class="button small drawing-upload">${icon('upload')}上传图片<input type="file" accept="image/png,image/jpeg,image/webp" data-image-field="${e(field.key)}" hidden></label>`:''}</div>`;
  }
  async function chooseWorkflow(id){
    saveDraft();ctx.ui.drawingWorkflow=id;const mine=++generation;uploading=0;
    if(find('#generate-image'))find('#generate-image').disabled=true;
    if(!id){workflow=null;find('#drawing-parameters').innerHTML='';return;}
    const next=await ctx.api(API+'/workflows/'+id);if(mine!==generation||controller.signal.aborted)return;
    workflow=next;const values=ctx.drafts.read('drawing:'+id,Object.fromEntries(next.fields.map(field=>[field.key,field.value])));
    const primary=next.fields.filter(f=>f.multiline||['seed','steps','width','height','cfg','denoise','noise_seed'].includes(f.input)||f.image);
    const advanced=next.fields.filter(f=>!primary.includes(f));
    find('#drawing-parameters').innerHTML=`<div class="drawing-fields">${primary.map(f=>inputField(f,values[f.key])).join('')}</div>${advanced.length?`<details class="drawing-advanced"><summary>节点参数</summary><div class="drawing-fields">${advanced.map(f=>inputField(f,values[f.key])).join('')}</div></details>`:''}`;
    find('#generate-image').disabled=!data.connection.connected||!next.fields.length;
    find('#drawing-parameters').querySelectorAll('[data-parameter]').forEach(node=>node.addEventListener('input',saveDraft,{signal:controller.signal}));
    find('#drawing-parameters').querySelectorAll('[data-image-field]').forEach(node=>node.onchange=async()=>{
      const file=node.files[0];if(!file)return;const signal=controller.signal;uploading++;node.disabled=true;find('#generate-image').disabled=true;
      try{
        if(file.size>18*1024*1024)throw new Error('图片超过 18 MiB。');
        const encoded=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});
        const result=await post('/uploads',{name:file.name,data:encoded});
        const refreshed=await ctx.api(API+'/workflows/'+id);if(signal.aborted||mine!==generation)return;
        const field=workflow.fields.find(field=>field.key===node.dataset.imageField),nextField=refreshed.fields.find(item=>item.key===field.key);
        if(!nextField||nextField.type==='select'&&!nextField.choices.includes(result.image))throw new Error('已上传，但此节点尚未列出图片，请重新连接后选择。');
        Object.assign(field,nextField);const input=find(`[data-parameter="${CSS.escape(field.key)}"]`);
        if(field.type==='select')input.replaceChildren(...field.choices.map(value=>new Option(String(value),String(value))));
        input.value=result.image;saveDraft();report('参考图已上传。');
      }catch(error){if(!signal.aborted&&mine===generation)report(error.message,true);}
      finally{node.value='';node.disabled=false;if(!signal.aborted&&mine===generation){uploading--;find('#generate-image').disabled=uploading>0||!data.connection.connected;}}
    });
  }
  function renderJobs(){
    const node=find('#drawing-jobs');if(!node)return;
    node.innerHTML=data.jobs.length?data.jobs.slice(0,30).map(job=>`<article class="drawing-job"><div class="drawing-job-title"><strong>${e(job.workflowName)}</strong><span class="status-chip ${job.status==='completed'?'good':''}">${e(STATUS[job.status]||job.status)}</span></div><div class="drawing-job-meta">${job.characterName?`<span>${e(job.characterName)}</span>`:''}<time>${e(new Date(job.createdAt).toLocaleString('zh-CN'))}</time></div>${job.progress&&job.status==='running'?`<progress max="${e(job.progress.max)}" value="${e(job.progress.value)}" aria-label="生成进度"></progress><span>${e(job.progress.value)} / ${e(job.progress.max)}</span>`:''}${job.error?`<p class="form-feedback error">${e(job.error)}</p>`:''}${job.images?.length?`<div class="drawing-gallery">${job.images.map(image=>`<figure><button class="drawing-image-button" type="button" data-image-view="${e(image.url)}" aria-label="放大查看 ${e(image.sourceName)}"><img src="${e(image.url)}" alt="${e(image.sourceName)}" loading="lazy"></button><figcaption><a class="text-link" href="${e(image.url)}?download=1" download="${e(image.filename)}">${icon('download')}保存图片</a></figcaption></figure>`).join('')}</div>`:''}${['submitting','queued','running','unknown'].includes(job.status)?`<div class="drawing-actions"><button type="button" class="button small" data-job-refresh="${e(job.id)}">核实状态</button><button type="button" class="button small" data-job-cancel="${e(job.id)}">取消任务</button></div>`:''}</article>`).join(''):'<div class="drawing-empty">暂无绘图作品</div>';
    node.querySelectorAll('.drawing-job').forEach((article,index)=>{
      const job=data.jobs[index];
      if(job.warning){const message=document.createElement('p');message.className='form-feedback error';message.textContent=job.warning;article.querySelector('.drawing-gallery')?.before(message);}
      if(job.cancelRequestedAt&&['submitting','queued','running','unknown'].includes(job.status)){article.querySelector('.status-chip').textContent='正在取消';article.querySelector('[data-job-cancel]').disabled=true;}
    });
    node.querySelectorAll('[data-job-refresh],[data-job-cancel]').forEach(button=>button.onclick=()=>run(button,async()=>{await post(`/jobs/${button.dataset.jobRefresh||button.dataset.jobCancel}/${button.dataset.jobCancel?'cancel':'refresh'}`);await load();if(!ctx.signal.aborted)renderJobs();}));
    node.querySelectorAll('[data-image-view]').forEach(button=>button.onclick=()=>{const dialog=document.createElement('dialog');dialog.className='drawing-lightbox';dialog.innerHTML=`<button type="button" class="button">关闭</button><img src="${e(button.dataset.imageView)}" alt="绘图结果">`;document.body.append(dialog);dialog.querySelector('button').onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();});
  }
  async function overview(signal){
    const online=data.connection.connected;
    find('#module-panel').innerHTML=`<div class="drawing-service-bar"><span class="status-chip ${online?'good':''}" id="drawing-connection">${online?'ComfyUI 已连接':'ComfyUI 未连接'}</span><div class="drawing-actions"><button type="button" class="button small" id="connect-comfy">连接</button><button type="button" class="button small" id="launch-comfy">启动 ComfyUI</button><button type="button" class="button small" id="open-comfy" ${online?'':'disabled'}>打开 ComfyUI ${icon('arrow')}</button></div></div><p id="drawing-feedback" class="form-feedback" role="status"></p><div class="drawing-layout"><section class="drawing-controls panel glass"><div class="panel-heading"><h2>生成图片</h2><button class="text-link" id="manage-workflows" type="button">工作流 ${icon('arrow')}</button></div><form id="drawing-generate-form"><div class="field"><label for="drawing-workflow">工作流</label><select id="drawing-workflow"><option value="">选择工作流</option>${data.workflows.map(w=>`<option value="${e(w.id)}">${e(w.name)}</option>`).join('')}</select></div><div id="drawing-parameters"></div><div class="form-actions"><button type="submit" class="button primary" id="generate-image" disabled>${icon('drawing')}生成图片</button></div></form><details class="drawing-assistant" ${ctx.ui.drawingAssistantOpen?'open':''}><summary>AI 工作流助手</summary><div class="drawing-assistant-content"><div class="field"><label for="workflow-instruction">工作流需求</label><textarea id="workflow-instruction" rows="4" placeholder="描述想画什么，或怎样修改当前工作流">${e(ctx.ui.drawingInstruction||'')}</textarea></div><div class="drawing-actions"><a class="text-link" href="#/settings">共用 AI 连接</a><button class="button" type="button" id="write-workflow">编写工作流</button></div><div id="workflow-answer" class="drawing-answer" role="status"></div><button class="button primary" type="button" id="import-candidate" hidden>采用工作流</button></div></details></section><section class="drawing-results"><div class="section-heading"><h2>作品与任务</h2><button class="text-link" type="button" id="refresh-drawing">${icon('activity')}刷新</button></div><div id="drawing-jobs" aria-live="polite"></div></section></div>`;
    find('#connect-comfy').onclick=event=>run(event.currentTarget,async()=>{report('正在连接…');data=await post('/connect');await draw();});
    find('#launch-comfy').onclick=event=>run(event.currentTarget,async()=>{await post('/launch');report('已请求启动，请稍后点击连接。');});
    find('#open-comfy').onclick=event=>run(event.currentTarget,async()=>{const result=await post('/open-ui');if(!result.opened)window.open(result.url,'_blank','noopener');});
    find('#manage-workflows').onclick=()=>selectTab('workflows');find('#refresh-drawing').onclick=event=>run(event.currentTarget,async()=>{await load();renderJobs();});
    find('#drawing-workflow').onchange=event=>chooseWorkflow(event.target.value).catch(error=>report(error.message,true));
    const selected=ctx.ui.drawingWorkflow||data.workflows[0]?.id||'';find('#drawing-workflow').value=selected;if(selected)await chooseWorkflow(selected);
    find('#drawing-generate-form').addEventListener('submit',async event=>{event.preventDefault();if(!workflow)return;const values=readValues();saveDraft();const requestId=ctx.ui.drawingRequestId||crypto.randomUUID();ctx.ui.drawingRequestId=requestId;await run(find('#generate-image'),async()=>{const job=await post('/jobs',{requestId,workflowId:workflow.id,values,characterId:ctx.state.selectedCharacterId||null});ctx.ui.drawingRequestId=null;report(job.error||'已提交生成。',job.status==='failed');await load();renderJobs();});},{signal});
    find('#workflow-instruction').oninput=event=>{ctx.ui.drawingInstruction=event.target.value;};find('.drawing-assistant').ontoggle=event=>{ctx.ui.drawingAssistantOpen=event.target.open;};
    find('#write-workflow').onclick=event=>run(event.currentTarget,async()=>{const instruction=find('#workflow-instruction').value;const output=find('#workflow-answer');output.textContent='正在编写…';candidate=null;find('#import-candidate').hidden=true;try{const result=await post('/assistant',{instruction,workflowId:workflow?.id||null,history:ctx.ui.drawingAIHistory||[]},185000);if(signal.aborted)return;output.textContent=result.explanation;candidate=result.workflow;find('#import-candidate').hidden=!candidate;ctx.ui.drawingAIHistory=[...(ctx.ui.drawingAIHistory||[]),{role:'user',content:instruction},{role:'assistant',content:result.text}].slice(-12);}catch(error){if(!signal.aborted)output.textContent=error.message;}});
    find('#import-candidate').onclick=event=>run(event.currentTarget,async()=>{const result=await post('/workflows/import',{name:'AI 工作流 '+new Date().toLocaleTimeString('zh-CN'),document:candidate});ctx.ui.drawingWorkflow=result.id;await load();await draw();});
    renderJobs();polling=setInterval(async()=>{try{await load();if(!signal.aborted)renderJobs();}catch{}},2200);
  }
  function workflows(signal){
    find('#module-panel').innerHTML=`<section class="panel glass"><div class="panel-heading"><h2>工作流</h2><div class="drawing-actions"><button type="button" class="button" id="scan-workflows">扫描本地</button><button type="button" class="button primary" id="import-workflow">${icon('upload')}导入 JSON</button></div></div><input id="workflow-file" type="file" accept=".json" hidden><p id="drawing-feedback" class="form-feedback" role="status"></p><div id="local-workflows"></div><div class="drawing-workflow-list">${data.workflows.length?data.workflows.map(w=>`<article><div><strong>${e(w.name)}</strong><small>${e(w.nodeCount)} 个节点</small></div><div class="drawing-actions"><button class="button small" type="button" data-use-workflow="${e(w.id)}">用于绘图</button><button class="text-link" type="button" data-export-workflow="${e(w.id)}">导出 API</button></div></article>`).join(''):'<p>尚未导入工作流</p>'}</div></section>`;
    find('#import-workflow').onclick=()=>find('#workflow-file').click();
    find('#workflow-file').onchange=async event=>{const file=event.target.files[0];if(!file)return;try{if(file.size>2*1024*1024)throw new Error('工作流超过 2 MiB。');const result=await post('/workflows/import',{name:file.name.replace(/\.json$/i,''),document:JSON.parse((await file.text()).replace(/^\uFEFF/,''))});ctx.ui.drawingWorkflow=result.id;await load();await draw();}catch(error){report(error.message,true);}};
    find('#scan-workflows').onclick=event=>run(event.currentTarget,async()=>{const result=await post('/workflows/scan');if(signal.aborted)return;find('#local-workflows').innerHTML=`<ul class="drawing-local-files">${result.files.map(file=>`<li><span>${e(file.name)}</span><button type="button" class="button small" data-import-local="${e(file.key)}">导入</button></li>`).join('')}</ul>`;find('#local-workflows').querySelectorAll('[data-import-local]').forEach(button=>button.onclick=()=>run(button,async()=>{const item=await post('/workflows/open',{key:button.dataset.importLocal});ctx.ui.drawingWorkflow=item.id;await load();await draw();}));});
    root.querySelectorAll('[data-use-workflow]').forEach(button=>button.onclick=()=>{ctx.ui.drawingWorkflow=button.dataset.useWorkflow;void selectTab('overview');});
    root.querySelectorAll('[data-export-workflow]').forEach(button=>button.onclick=()=>run(button,async()=>downloadJson(await ctx.api(API+'/workflows/'+button.dataset.exportWorkflow+'/export'),'ComfyUI-工作流-API')));
  }
  function configuration(signal){
    const module=ctx.state.modules.find(m=>m.id==='drawing'),key='module:drawing';let saved=module.config;const values=ctx.drafts.read(key,saved);
    find('#module-panel').innerHTML=`<section class="panel glass drawing-config"><div class="panel-heading"><h2>ComfyUI 接入</h2><button class="button small" type="button" id="discover-comfy">检测本机 ComfyUI</button></div><form id="module-config-form">${module.settings.map(field=>`<div class="field"><div class="field-label"><label for="config-${e(field.key)}">${e(field.label)}</label>${help(field.help,field.label+'说明')}</div><input id="config-${e(field.key)}" name="${e(field.key)}" type="${field.type==='url'?'url':'text'}" value="${e(values[field.key]||'')}" placeholder="${e(field.placeholder)}"><p class="path-result" data-path-result="${e(field.key)}"></p></div>`).join('')}<div class="form-actions"><p class="form-feedback" role="status" id="config-feedback"></p><button type="button" id="check-paths" class="button">检查路径</button><button type="submit" id="save-module-config" class="button primary">保存配置</button></div></form><a class="text-link" href="#/settings">共用 AI / MCP 设置 ${icon('arrow')}</a></section>`;
    const form=find('form'),read=()=>Object.fromEntries(module.settings.map(f=>[f.key,form.elements[f.key].value]));
    const update=()=>{find('#check-paths').disabled=module.settings.some(f=>(read()[f.key]||'')!==(saved[f.key]||''));};
    form.oninput=()=>{ctx.drafts.write(key,read());find('#config-feedback').textContent='有未保存的修改';update();};
    form.onsubmit=async event=>{event.preventDefault();const snapshot=read();await run(find('#save-module-config'),async()=>{const result=await ctx.api(API+'/config',{method:'PUT',body:{values:snapshot}});saved=result.config;ctx.drafts.reconcile(key,snapshot,saved);if(signal.aborted)return;for(const f of module.settings)if(form.elements[f.key].value===snapshot[f.key])form.elements[f.key].value=saved[f.key]||'';find('#config-feedback').textContent='配置已保存';update();await ctx.refresh();});};
    find('#check-paths').onclick=event=>run(event.currentTarget,async()=>{const result=await post('/check-paths');if(signal.aborted)return;for(const[key,value]of Object.entries(result.checks)){const node=find(`[data-path-result="${CSS.escape(key)}"]`);node.textContent=value.message;node.className='path-result '+value.status;}});
    find('#discover-comfy').onclick=event=>run(event.currentTarget,async()=>{const snapshot=read();const detected=await post('/discover',{comfyPath:snapshot.comfyPath});if(signal.aborted)return;for(const[field,value]of Object.entries(detected))if(form.elements[field]&&form.elements[field].value===snapshot[field]&&(field==='comfyPath'||!snapshot[field]))form.elements[field].value=value;ctx.drafts.write(key,read());find('#config-feedback').textContent='已找到 ComfyUI 本体，请保存配置；服务状态请点击连接检查。';update();});update();
  }
  async function draw(){
    saveDraft();controller?.abort();clearInterval(polling);controller=new AbortController();const signal=controller.signal;
    root.querySelectorAll('[data-tab]').forEach(button=>{const active=button.dataset.tab===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;});find('#module-panel').setAttribute('aria-labelledby','tab-'+tab);
    if(!data)await load();if(ctx.signal.aborted||signal.aborted)return;
    if(tab==='overview')await overview(signal);else if(tab==='workflows')workflows(signal);else if(tab==='config')configuration(signal);else if(tab==='resources')mountInstallation(find('#module-panel'),{api:ctx.api,ui:ctx.ui,signal,refresh:ctx.refresh},'drawing');else find('#module-panel').innerHTML=`<section class="panel glass"><h2>运行记录</h2>${eventList(ctx.state.events.filter(event=>event.moduleId==='drawing'),ctx.state.modules)}</section>`;
  }
  async function selectTab(next){if(next===tab)return;saveDraft();const request=++tabRequest;controller?.abort();clearInterval(polling);tab=next;ctx.ui.moduleTabs.drawing=tab;root.querySelectorAll('[data-tab]').forEach(button=>{const active=button.dataset.tab===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;});try{await load();if(request!==tabRequest||ctx.signal.aborted)return;await draw();}catch(error){ctx.notify(error.message,true);}}
  root.querySelectorAll('[data-tab]').forEach(button=>{button.onclick=()=>selectTab(button.dataset.tab);button.onkeydown=event=>{let index=tabs.findIndex(([id])=>id===tab);if(event.key==='ArrowRight')index=(index+1)%tabs.length;else if(event.key==='ArrowLeft')index=(index+tabs.length-1)%tabs.length;else if(event.key==='Home')index=0;else if(event.key==='End')index=tabs.length-1;else return;event.preventDefault();void selectTab(tabs[index][0]);root.querySelector(`[data-tab="${tabs[index][0]}"]`).focus();};});
  find('#remove-module').onclick=event=>run(event.currentTarget,async()=>{await ctx.disableModule('drawing');ctx.navigate('home');});
  ctx.signal.addEventListener('abort',()=>{saveDraft();controller?.abort();clearInterval(polling);},{once:true});
  return draw();
}

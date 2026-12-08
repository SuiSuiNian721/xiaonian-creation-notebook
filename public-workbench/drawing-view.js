import {escape as e,icon,moduleIcon,eventList,help,downloadJson} from './components.js';
import {mountConnection} from './drawing-connection-view.js';
import {mountWorkflowAssistant} from './drawing-assistant-view.js';
import {mountDrawingMcp} from './drawing-mcp-view.js';
import {canImportInspection,inspectionMarkup} from './drawing-preflight-view.js';
import {renderDrawingJobs} from './drawing-job-view.js';

const API='/api/modules/drawing';
const LABELS={text:'提示词',prompt:'提示词',width:'宽度',height:'高度',steps:'采样步数',seed:'随机种子',noise_seed:'随机种子',cfg:'引导强度',denoise:'重绘强度',sampler_name:'采样器',scheduler:'调度器',image:'参考图',batch_size:'张数',filename_prefix:'文件名前缀',unet_name:'扩散模型',clip_name:'文本编码器',vae_name:'VAE',ckpt_name:'模型',lora_name:'LoRA'};
const tabs=[['overview','绘图'],['workflows','工作流与 MCP'],['config','连接配置'],['records','运行记录']];

export function mount(root,ctx){
  const find=selector=>root.querySelector(selector);
  let tab=tabs.some(([id])=>id===ctx.ui.moduleTabs.drawing)?ctx.ui.moduleTabs.drawing:'overview',controller,data,workflow,polling,generation=0,tabRequest=0,uploading=0;
  const post=(path,body={},timeoutMs=30000)=>ctx.api(API+path,{method:'POST',body,timeoutMs});
  const load=async()=>{data=await ctx.api(API+'/state');return data;};
  const report=(message,error=false)=>{const node=find('#drawing-feedback');if(node){node.textContent=message;node.className='form-feedback'+(error?' error':'');}else ctx.notify(message,error);};
  const run=(button,job)=>{const pageSignal=controller?.signal;return ctx.action(button,async()=>{try{await job();}catch(error){if(!ctx.signal.aborted&&!pageSignal?.aborted)report(error.message,true);}});};
  root.innerHTML=`<div class="module-heading">${moduleIcon('drawing','large')}<div class="heading-title"><h1>角色绘图</h1>${help('制作工作流、通过 MCP 接入外部 AI，并生成和保存角色作品。ComfyUI 启动与维护位于独立启动器。','绘图说明')}</div><div class="remove-control"><button class="button ghost small" id="remove-module" type="button">移除入口</button><small>保留配置与资料</small></div></div><div class="module-tabs drawing-tabs" role="tablist" aria-label="模块页面">${tabs.map(([id,label])=>`<button id="tab-${id}" type="button" role="tab" data-tab="${id}" aria-controls="module-panel">${label}</button>`).join('')}</div><section id="module-panel" role="tabpanel"></section>`;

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
    saveDraft();ctx.ui.drawingWorkflow=id;const mine=++generation,signal=controller.signal;uploading=0;
    if(find('#generate-image'))find('#generate-image').disabled=true;
    if(!id){workflow=null;find('#drawing-parameters').innerHTML='';return;}
    const next=await ctx.api(API+'/workflows/'+id);if(mine!==generation||signal.aborted)return;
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
    const update=(button,id,action)=>run(button,async()=>{await post(`/jobs/${id}/${action}`);await load();if(!ctx.signal.aborted)renderJobs();});
    renderDrawingJobs(node,data.jobs,{refresh:(button,id)=>update(button,id,'refresh'),cancel:(button,id)=>update(button,id,'cancel'),view:url=>{const dialog=document.createElement('dialog');dialog.className='drawing-lightbox';dialog.innerHTML=`<button type="button" class="button">关闭</button><img src="${e(url)}" alt="绘图结果">`;document.body.append(dialog);dialog.querySelector('button').onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();}});
  }
  async function overview(signal){
    const online=data.connection.connected;
    find('#module-panel').innerHTML=`<div class="drawing-service-bar"><span class="status-chip ${online?'good':''}" id="drawing-connection">${online?'ComfyUI 已连接':'ComfyUI 未连接'}</span><div class="drawing-actions"><button type="button" class="button small" id="connect-comfy">连接</button><button type="button" class="button small" id="open-comfy" ${online?'':'disabled'}>打开 ComfyUI ${icon('arrow')}</button><button type="button" class="text-link" id="open-launcher">ComfyUI 启动器 ${icon('arrow')}</button></div></div>
      <p id="drawing-feedback" class="form-feedback" role="status"></p><div class="drawing-layout"><section class="drawing-controls panel glass"><div class="panel-heading"><h2>生成图片</h2><button class="text-link" id="manage-workflows" type="button">工作流与 MCP ${icon('arrow')}</button></div><form id="drawing-generate-form"><div class="field"><label for="drawing-workflow">工作流</label><select id="drawing-workflow"><option value="">选择工作流</option>${data.workflows.map(w=>`<option value="${e(w.id)}">${e(w.name)}</option>`).join('')}</select></div><div id="drawing-parameters"></div><div class="form-actions"><button type="submit" class="button primary" id="generate-image" disabled>${icon('drawing')}生成图片</button></div></form></section><section class="drawing-results"><div class="section-heading"><h2>作品与任务</h2><button class="text-link" type="button" id="refresh-drawing">${icon('activity')}刷新</button></div><div id="drawing-jobs" aria-live="polite"></div></section></div>`;
    find('#connect-comfy').onclick=event=>run(event.currentTarget,async()=>{report('正在连接…');data=await post('/connect');if(!signal.aborted)await draw();});
    find('#open-launcher').onclick=event=>run(event.currentTarget,async()=>{if(!ctx.state.modules.find(item=>item.id==='comfyui')?.enabled){await ctx.api('/api/modules/comfyui/enable',{method:'POST',body:{}});await ctx.refresh();}if(!signal.aborted)ctx.navigate('module/comfyui');});
    find('#open-comfy').onclick=event=>run(event.currentTarget,async()=>{const result=await post('/open-ui');if(!result.opened)window.open(result.url,'_blank','noopener');});
    find('#manage-workflows').onclick=()=>selectTab('workflows');find('#refresh-drawing').onclick=event=>run(event.currentTarget,async()=>{await load();renderJobs();});
    find('#drawing-workflow').onchange=event=>chooseWorkflow(event.target.value).catch(error=>report(error.message,true));
    const selected=ctx.ui.drawingWorkflow||data.workflows[0]?.id||'';find('#drawing-workflow').value=selected;if(selected)await chooseWorkflow(selected);if(signal.aborted)return;
    const previewControl=document.createElement('div');previewControl.className='field drawing-preview-control';
    previewControl.innerHTML=`<div class="field-label"><label for="drawing-preview-method">过程预览</label>${help('快速预览开销较低；清晰预览需要匹配当前模型的解码器，且不改变最终成图。','过程预览说明')}</div><select id="drawing-preview-method"><option value="auto">快速（推荐）</option><option value="taesd">清晰</option><option value="none">关闭</option></select><p class="drawing-preview-notice" id="drawing-preview-notice" hidden></p>`;
    find('#drawing-generate-form .form-actions').before(previewControl);
    const previewSelect=find('#drawing-preview-method');previewSelect.value=ctx.ui.drawingPreviewMethod??(data.defaultPreviewMethod==='latent2rgb'?'auto':data.defaultPreviewMethod)??'auto';let previewOptions;
    const previewNotice=()=>{const notice=find('#drawing-preview-notice');if(!notice)return;let text='';if(previewOptions?.perPrompt===false)text='此服务的任务预览设置未核实，请通过启动器设置后重启。';else if(previewSelect.value==='taesd'&&previewOptions){const models=previewOptions.models;text=models.status==='missing'?'本地未找到解码器；若服务也未配置匹配的外部解码器，将自动使用快速预览。':models.status==='available'?`已找到 ${[...new Set(models.decoders.map(item=>item.family))].join('、')} 解码器；仍需匹配当前模型。`:'预览解码器尚未核实；不匹配时由 ComfyUI 尝试快速预览。';}notice.textContent=text;notice.hidden=!text;};
    previewSelect.onchange=()=>{ctx.ui.drawingPreviewMethod=previewSelect.value;previewNotice();};
    void ctx.api(API+'/preview-options').then(value=>{if(!signal.aborted){previewOptions=value;previewNotice();}}).catch(()=>{});
    find('#drawing-generate-form').addEventListener('submit',async event=>{event.preventDefault();if(!workflow)return;const values=readValues(),previewMethod=previewSelect.value;saveDraft();const requestId=ctx.ui.drawingRequestId||crypto.randomUUID();ctx.ui.drawingRequestId=requestId;await run(find('#generate-image'),async()=>{const job=await post('/jobs',{requestId,workflowId:workflow.id,values,previewMethod,characterId:ctx.state.selectedCharacterId||null});ctx.ui.drawingRequestId=null;report(job.error||'已提交生成。',job.status==='failed');await load();if(!signal.aborted)renderJobs();});},{signal});
    let pollBusy=false,lastPoll=0;renderJobs();polling=setInterval(async()=>{if(pollBusy||signal.aborted)return;const active=data.jobs.some(job=>['submitting','queued','running','unknown'].includes(job.status));if(!active&&Date.now()-lastPoll<2200)return;pollBusy=true;lastPoll=Date.now();try{await load();if(!signal.aborted)renderJobs();}catch{}finally{pollBusy=false;}},600);
  }
  function workflows(signal){
    let inspectionRequest=0;
    find('#module-panel').innerHTML=`<div class="drawing-workflow-layout"><section class="panel glass"><div class="panel-heading"><h2>工作流</h2><div class="drawing-actions"><button type="button" class="button" id="scan-workflows">扫描本地</button><button type="button" class="button primary" id="import-workflow">${icon('upload')}导入 JSON</button></div></div><input id="workflow-file" type="file" accept=".json" hidden><p id="drawing-feedback" class="form-feedback" role="status"></p><div id="workflow-inspection" class="drawing-inspection" hidden></div><div id="local-workflows"></div><div class="drawing-workflow-list">${data.workflows.length?data.workflows.map(w=>`<article><div><strong>${e(w.name)}</strong><small>${e(w.nodeCount)} 个节点</small></div><div class="drawing-actions"><button class="button small" type="button" data-use-workflow="${e(w.id)}">用于绘图</button><button class="text-link" type="button" data-inspect-workflow="${e(w.id)}">检查依赖</button><button class="text-link" type="button" data-export-workflow="${e(w.id)}">导出 API</button></div></article>`).join(''):'<p>尚未导入工作流</p>'}</div></section><aside class="drawing-workflow-side"><section id="drawing-workflow-assistant" class="panel glass"></section><section id="drawing-mcp-panel" class="panel glass"></section></aside></div>`;
    mountWorkflowAssistant(find('#drawing-workflow-assistant'),{...ctx,signal},{workflows:data.workflows,onImported:async()=>{await load();if(!signal.aborted)await draw();}});
    void mountDrawingMcp(find('#drawing-mcp-panel'),{...ctx,signal});
    async function inspect(pending,autoImport=false){
      const mine=++inspectionRequest,node=find('#workflow-inspection');node.hidden=false;node.innerHTML='<p class="form-feedback" role="status">正在核对实际节点与模型…</p>';
      const result=await post(pending.key?'/workflows/inspect-file':'/workflows/inspect',pending.key?{key:pending.key}:{document:pending.document});
      if(signal.aborted||mine!==inspectionRequest)return;
      const importNow=async()=>{const item=await post(pending.key?'/workflows/open':'/workflows/import',pending.key?{key:pending.key}:{name:pending.name,document:pending.document});if(signal.aborted||mine!==inspectionRequest)return;ctx.ui.drawingWorkflow=item.id;await load();if(!signal.aborted&&mine===inspectionRequest)await draw();};
      if(autoImport&&result.valid&&!result.warnings?.length){await importNow();return;}
      node.innerHTML=`<div class="panel-heading"><h2>${e(pending.name)}</h2><button type="button" class="text-link" id="inspection-dismiss">收起</button></div>${inspectionMarkup(result)}<div class="drawing-actions"><button type="button" class="button small" id="inspection-recheck">${result.available?'重新检查':'连接后重新检查'}</button>${pending.existing?'':`<button type="button" class="button primary small" id="inspection-import" ${canImportInspection(result)?'':'disabled'}>继续校验并导入</button>`}<button type="button" class="text-link" id="inspection-export">导出报告</button></div>`;
      find('#inspection-dismiss').onclick=()=>{inspectionRequest++;node.hidden=true;};
      find('#inspection-recheck').onclick=event=>run(event.currentTarget,async()=>{if(!result.available)data=await post('/connect');if(!signal.aborted)await inspect(pending);});
      if(find('#inspection-import'))find('#inspection-import').onclick=event=>run(event.currentTarget,importNow);
      find('#inspection-export').onclick=()=>downloadJson(result,pending.name+'-依赖检查');
    }
    find('#import-workflow').onclick=()=>find('#workflow-file').click();
    find('#workflow-file').onchange=async event=>{const file=event.target.files[0];if(!file)return;event.target.value='';try{if(file.size>2*1024*1024)throw new Error('工作流超过 2 MiB。');const document=JSON.parse((await file.text()).replace(/^\uFEFF/,''));if(!signal.aborted)await inspect({name:file.name.replace(/\.json$/i,''),document},true);}catch(error){if(!signal.aborted)report(error.message,true);}};
    find('#scan-workflows').onclick=event=>run(event.currentTarget,async()=>{const result=await post('/workflows/scan');if(signal.aborted)return;find('#local-workflows').innerHTML=`<ul class="drawing-local-files">${result.files.map(file=>`<li><span>${e(file.name)}</span><button type="button" class="button small" data-import-local="${e(file.key)}">导入</button></li>`).join('')}</ul>`;find('#local-workflows').querySelectorAll('[data-import-local]').forEach(button=>button.onclick=()=>run(button,()=>inspect({key:button.dataset.importLocal,name:result.files.find(file=>file.key===button.dataset.importLocal).name},true)));});
    root.querySelectorAll('[data-use-workflow]').forEach(button=>button.onclick=()=>{ctx.ui.drawingWorkflow=button.dataset.useWorkflow;void selectTab('overview');});
    root.querySelectorAll('[data-inspect-workflow]').forEach(button=>button.onclick=()=>run(button,async()=>{const item=await ctx.api(API+'/workflows/'+button.dataset.inspectWorkflow);if(!signal.aborted)await inspect({name:item.name,document:item.document,existing:true});}));
    root.querySelectorAll('[data-export-workflow]').forEach(button=>button.onclick=()=>run(button,async()=>downloadJson(await ctx.api(API+'/workflows/'+button.dataset.exportWorkflow+'/export'),'ComfyUI-工作流-API')));
  }
  async function draw(){
    saveDraft();controller?.abort();clearInterval(polling);controller=new AbortController();const signal=controller.signal;
    root.querySelectorAll('[data-tab]').forEach(button=>{const active=button.dataset.tab===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;});find('#module-panel').setAttribute('aria-labelledby','tab-'+tab);
    if(!data)await load();if(ctx.signal.aborted||signal.aborted)return;
    if(tab==='overview')await overview(signal);else if(tab==='workflows')workflows(signal);else if(tab==='config')mountConnection(find('#module-panel'),{...ctx,signal});else find('#module-panel').innerHTML=`<section class="panel glass"><h2>运行记录</h2>${eventList(ctx.state.events.filter(event=>event.moduleId==='drawing'),ctx.state.modules)}</section>`;
  }
  async function selectTab(next){if(next===tab)return;saveDraft();const request=++tabRequest;controller?.abort();clearInterval(polling);tab=next;ctx.ui.moduleTabs.drawing=tab;root.querySelectorAll('[data-tab]').forEach(button=>{const active=button.dataset.tab===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;});try{await load();if(request!==tabRequest||ctx.signal.aborted)return;await draw();}catch(error){ctx.notify(error.message,true);}}
  root.querySelectorAll('[data-tab]').forEach(button=>{button.onclick=()=>selectTab(button.dataset.tab);button.onkeydown=event=>{let index=tabs.findIndex(([id])=>id===tab);if(event.key==='ArrowRight')index=(index+1)%tabs.length;else if(event.key==='ArrowLeft')index=(index+tabs.length-1)%tabs.length;else if(event.key==='Home')index=0;else if(event.key==='End')index=tabs.length-1;else return;event.preventDefault();void selectTab(tabs[index][0]);root.querySelector(`[data-tab="${tabs[index][0]}"]`).focus();};});
  find('#remove-module').onclick=event=>run(event.currentTarget,async()=>{await ctx.disableModule('drawing');ctx.navigate('home');});
  ctx.signal.addEventListener('abort',()=>{saveDraft();controller?.abort();clearInterval(polling);},{once:true});
  return draw();
}

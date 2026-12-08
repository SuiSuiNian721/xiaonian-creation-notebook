import {escape as e,icon,help} from './components.js';
import {Drafts} from './drafts.js';
import {mountModuleAIControl,closeModuleAIControls} from './module-ai-control.js';
import {mountModuleHelp,closeModuleHelp} from './module-help.js';
import {closeCharacterLife} from './character-life.js';

// A mounted view keeps its own context for its entire lifetime, including asynchronous replies.
export function createInstanceViews({container,api,baseContext,loadModule,refreshLibrary,notify,immersion}){
  const panels=new Map(),selected=new Map(),viewData=new Map(),tabBar=document.createElement('div');
  tabBar.className='instance-bar';container.append(tabBar);
  let records=[],module=null,generation=0;
  const request=(id,action='',body,method='POST')=>api('/api/instances/'+id+(action?'/'+action:''),{method,body,timeoutMs:60000});
  const list=async()=>{records=(await api('/api/instances')).instances;return records;};
  const active=()=>records.find(record=>record.id===selected.get(module?.id));
  function conceal(panel){panel.chromeController?.abort();panel.chromeController=null;panel.node.hidden=true;}
  function hide(){generation++;container.hidden=true;closeCharacterLife();closeModuleHelp();closeModuleAIControls();for(const panel of panels.values())conceal(panel);window.dispatchEvent(new Event('resize'));}
  async function flush(id){await panels.get(id)?.hooks?.flush?.();}
  async function discard(id){const panel=panels.get(id);if(!panel)return;await flush(id);conceal(panel);panel.controller.abort();panel.node.remove();panels.delete(id);}
  function tabs(){
    if(!module)return;
    const current=active(),open=records.filter(record=>record.moduleId===module.id&&record.tabOpen);
    tabBar.innerHTML=`<div class="instance-tabs" role="tablist" aria-label="${e(module.name)}实例">${open.map(record=>`<div class="instance-tab"><button type="button" role="tab" data-instance-select="${record.id}" aria-selected="${record.id===current?.id}" tabindex="${record.id===current?.id?0:-1}">${e(record.name)}</button><button type="button" class="instance-tab-close" data-instance-close="${record.id}" aria-label="关闭 ${e(record.name)} 的标签">${icon('close')}</button></div>`).join('')}</div><button type="button" class="button small" data-instance-new>${icon('plus')}新建</button><button type="button" class="button ghost small" data-instance-manage>管理实例</button>`;
    tabBar.querySelectorAll('[data-instance-select]').forEach(button=>button.onclick=()=>run(button,()=>activate(button.dataset.instanceSelect)));
    tabBar.querySelectorAll('[data-instance-close]').forEach(button=>button.onclick=()=>run(button,async()=>{const id=button.dataset.instanceClose;await flush(id);await request(id,'',{tabOpen:false},'PATCH');await list();if(current?.id===id)selected.delete(module.id);await show(module);}));
    tabBar.querySelector('[data-instance-new]').onclick=event=>run(event.currentTarget,async()=>{const count=records.filter(record=>record.moduleId===module.id).length+1;const {instance}=await api('/api/instances',{method:'POST',body:{moduleId:module.id,name:module.name+' '+count},timeoutMs:60000});await list();await activate(instance.id);});
    tabBar.querySelector('[data-instance-manage]').onclick=manage;
    tabBar.onkeydown=event=>{const buttons=[...tabBar.querySelectorAll('[role="tab"]')],index=buttons.indexOf(event.target);if(index<0)return;let next;if(event.key==='ArrowRight')next=buttons[(index+1)%buttons.length];if(event.key==='ArrowLeft')next=buttons[(index+buttons.length-1)%buttons.length];if(event.key==='Home')next=buttons[0];if(event.key==='End')next=buttons.at(-1);if(next){event.preventDefault();next.focus();next.click();}};
  }
  async function run(button,job){if(button.disabled)return;button.disabled=true;try{await job();}catch(error){notify(error.message,true);}finally{if(button.isConnected)button.disabled=false;}}
  async function makePanel(record){
    const controller=new AbortController(),node=document.createElement('section'),body=document.createElement('div'),persona=document.createElement('div');
    node.className='instance-panel';node.hidden=true;node.dataset.instanceId=record.id;node.setAttribute('aria-label',record.name);body.className='instance-module';persona.className='instance-persona';node.append(persona,body);container.append(node);
    const panel={record,node,body,persona,controller,hooks:null,state:null,ctx:null};panels.set(record.id,panel);
    const prefix='/instances/'+record.id,scoped=(path,options)=>api(prefix+path,options);
    if(!viewData.has(record.id))viewData.set(record.id,{ui:{moduleTabs:{}},drafts:new Drafts()});
    const base=baseContext(controller.signal),{ui,drafts}=viewData.get(record.id);
    const refresh=async()=>{const next=await scoped('/api/state');if(!controller.signal.aborted){panel.state=next;renderPersona(panel);}return next;};
    const ctx={...base,get state(){return panel.state;},instanceId:record.id,ui,drafts,api:scoped,url:path=>prefix+path,fetch:(path,options)=>fetch(prefix+path,options),refresh,
      selectCharacter:async id=>{await scoped('/api/characters/select',{method:'POST',body:{id:id||null}});await refresh();await remount(record.id);},
      rerender:()=>remount(record.id),registerDraftHooks:hooks=>{panel.hooks=hooks;},
      characters:{getSelected:()=>panel.state?.characters.find(character=>character.id===panel.state.selectedCharacterId)||null},
      assets:{list:()=>ctx.characters.getSelected()?.assets||[]},tasks:{list:()=>panel.state?.tasks||[]},
      ai:{complete:(moduleId,messages)=>scoped('/api/ai/chat',{method:'POST',body:{moduleId,messages},timeoutMs:185000})},
    };panel.ctx=ctx;
    await refresh();const view=await loadModule(record.moduleId);if(controller.signal.aborted)return panel;
    await view.mount(body,ctx);if(controller.signal.aborted)return panel;
    await scoped('/api/modules/'+record.moduleId+'/open',{method:'POST',body:{}});
    return panel;
  }
  function renderPersona(panel){
    const definition=panel.state?.modules.find(item=>item.id===panel.record.moduleId);
    panel.persona.hidden=definition?.usesCharacterContext===false&&panel.record.moduleId!=='qq';
    if(panel.persona.hidden)return;
    const character=panel.state.characters.find(item=>item.id===panel.state.selectedCharacterId);
    panel.persona.innerHTML=`<span>${icon('person')}<strong>${e(character?.name||'尚未导入人设')}</strong>${help('这里的人设只属于当前实例。可以从角色资料或其他实例复制，后续修改互不影响。','实例人设说明')}</span><button class="button small" type="button" data-instance-persona>${icon('upload')}导入人设</button>${character?'<button class="button ghost small" type="button" data-persona-export>保存到角色资料</button>':''}`;
    panel.persona.querySelector('[data-instance-persona]').onclick=()=>personaDialog(panel);
    panel.persona.querySelector('[data-persona-export]')?.addEventListener('click',event=>run(event.currentTarget,async()=>{await request(panel.record.id,'export-persona',{});await refreshLibrary();notify('已另存一份到角色资料。');}));
  }
  async function activate(id){
    const record=records.find(item=>item.id===id);if(!record)return;
    await flush(active()?.id);closeCharacterLife();closeModuleHelp();closeModuleAIControls();await immersion.exit();
    selected.set(record.moduleId,id);if(!record.tabOpen){await request(id,'',{tabOpen:true},'PATCH');record.tabOpen=true;}
    const version=++generation;for(const panel of panels.values())conceal(panel);tabs();container.hidden=false;
    if(record.status==='stopped'){await request(id,'start',{});record.status='running';}
    let panel=panels.get(id);
    try{if(!panel)panel=await makePanel(record);}catch(error){await discard(id);throw error;}
    if(version!==generation){panel.node.hidden=true;return;}
    panel.node.hidden=false;panel.hooks?.cancelExit?.();tabs();window.dispatchEvent(new Event('resize'));
    panel.chromeController=new AbortController();
    const ctx=Object.create(panel.ctx);ctx.signal=AbortSignal.any([panel.controller.signal,panel.chromeController.signal]);
    const definition=panel.state.modules.find(item=>item.id===record.moduleId);
    mountModuleAIControl(panel.body,ctx,definition);mountModuleHelp(panel.body,ctx,definition);
  }
  async function remount(id){if(!panels.has(id))return;await discard(id);const record=records.find(item=>item.id===id);if(record){if(active()?.id===id)await activate(id);else await makePanel(record);}}
  async function show(definition){
    module=definition;await list();container.hidden=false;
    if(!records.some(record=>record.moduleId===module.id)){const {instance}=await api('/api/instances',{method:'POST',body:{moduleId:module.id},timeoutMs:60000});records.push(instance);selected.set(module.id,instance.id);}
    const record=active()?.tabOpen?active():records.find(record=>record.moduleId===module.id&&record.tabOpen);
    if(record)return activate(record.id);
    for(const panel of panels.values())panel.node.hidden=true;tabs();
  }
  function dialog(title){const box=document.createElement('dialog');box.className='instance-dialog';box.innerHTML=`<form method="dialog"><div class="panel-heading"><h2>${e(title)}</h2><button type="submit" class="icon-button" aria-label="关闭">${icon('close')}</button></div></form><div data-dialog-content></div><p class="form-feedback" role="status"></p>`;document.body.append(box);box.addEventListener('close',()=>box.remove(),{once:true});box.showModal();return box;}
  async function personaDialog(panel){
    const box=dialog('导入到 '+panel.record.name),content=box.querySelector('[data-dialog-content]'),feedback=box.querySelector('[role="status"]');
    try{
      const library=await api('/api/state');await list();
      content.innerHTML=`<div class="instance-import-file"><button type="button" class="button primary" data-import-file>${icon('upload')}选择人设文件</button><input type="file" accept=".json,.png" hidden><span>JSON / PNG</span></div><div class="field"><label for="instance-library">从角色资料复制</label><select id="instance-library"><option value="">选择角色</option>${library.characters.map(character=>`<option value="${e(character.id)}">${e(character.name)}</option>`).join('')}</select><button type="button" class="button" data-copy-library>导入这份人设</button></div><div class="field"><label for="instance-source">从其他实例复制</label><select id="instance-source"><option value="">选择实例</option>${records.filter(record=>record.id!==panel.record.id&&record.personaId).map(record=>`<option value="${record.id}">${e(record.name)}</option>`).join('')}</select><button type="button" class="button" data-copy-instance>复制人设</button></div><p class="life-note">只复制人设与规则。账号、聊天记录、记忆和当前关系进展留在原实例。</p>`;
      const submit=async(button,value)=>{button.disabled=true;feedback.textContent='正在导入…';try{await request(panel.record.id,'persona',value);await panel.ctx.refresh();await remount(panel.record.id);box.close();notify('人设已导入当前实例。');}catch(error){feedback.textContent=error.message;}finally{button.disabled=false;}};
      content.querySelector('[data-copy-library]').onclick=event=>{const id=content.querySelector('#instance-library').value;if(!id){feedback.textContent='先选择一份人设。';return;}void submit(event.currentTarget,{source:'library',characterId:id});};
      content.querySelector('[data-copy-instance]').onclick=event=>{const id=content.querySelector('#instance-source').value;if(!id){feedback.textContent='先选择一个实例。';return;}void submit(event.currentTarget,{source:'instance',sourceInstanceId:id});};
      const input=content.querySelector('input[type="file"]'),button=content.querySelector('[data-import-file]');button.onclick=()=>input.click();input.onchange=async()=>{const file=input.files[0];if(!file)return;try{if(file.size>8*1024*1024)throw new Error('人设文件超过 8 MiB。');const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));await submit(button,{source:'file',name:file.name,base64:btoa(binary)});}catch(error){feedback.textContent=error.message;}finally{input.value='';}};
    }catch(error){feedback.textContent=error.message;}
  }
  async function manage(){
    const box=dialog('管理 '+module.name),content=box.querySelector('[data-dialog-content]'),feedback=box.querySelector('[role="status"]'),moduleId=module.id;
    const draw=async()=>{await list();content.innerHTML=records.filter(record=>record.moduleId===moduleId).map(record=>`<div class="instance-manage-row" data-record="${record.id}"><label><span class="sr-only">实例名称</span><input value="${e(record.name)}" maxlength="120"></label><span>${record.status==='running'?'已打开':'已停止'}</span><button type="button" class="button small" data-rename>改名</button><button type="button" class="button small" data-open>打开</button><button type="button" class="button small" data-stop ${record.status==='stopped'?'disabled':''}>停止</button><button type="button" class="button ghost small" data-delete>移除</button></div>`).join('');};
    content.onclick=async event=>{const button=event.target.closest('button'),row=button?.closest('[data-record]');if(!row)return;const id=row.dataset.record;button.disabled=true;try{
      if(button.hasAttribute('data-rename'))await request(id,'',{name:row.querySelector('input').value},'PATCH');
      if(button.hasAttribute('data-open')){box.close();await activate(id);return;}
      if(button.hasAttribute('data-stop')){await flush(id);await request(id,'stop',{});await discard(id);if(active()?.id===id)selected.delete(moduleId);}
      if(button.hasAttribute('data-delete')){if(!row.querySelector('[data-confirm-remove]')){row.insertAdjacentHTML('beforeend','<div data-confirm-remove role="alert"><p>将停止并移除这个实例。资料会归档保留，界面不再显示；关闭标签请使用标签上的关闭按钮。</p><button type="button" class="button" data-delete-confirm>确认移除</button></div>');return;}}
      if(button.hasAttribute('data-delete-confirm')){await flush(id);await request(id,'',undefined,'DELETE');await discard(id);if(active()?.id===id)selected.delete(moduleId);}
      await draw();tabs();
    }catch(error){feedback.textContent=error.message;}finally{if(button.isConnected)button.disabled=false;}};
    await draw();
  }
  const allHooks=async name=>{for(const panel of panels.values())await panel.hooks?.[name]?.();};
  window.__workbenchFlushDrafts=()=>allHooks('flush');
  window.__workbenchPrepareExit=async()=>{document.body.inert=true;try{await allHooks('prepareExit');}catch(error){window.__workbenchCancelExit();throw error;}};
  window.__workbenchCancelExit=()=>{document.body.inert=false;for(const panel of panels.values())panel.hooks?.cancelExit?.();};
  return {show,hide,active,remount,flush:()=>allHooks('flush'),async stopModule(id){for(const record of records.filter(record=>record.moduleId===id)){await flush(record.id);await request(record.id,'stop',{});await discard(record.id);}},get panels(){return panels;}};
}

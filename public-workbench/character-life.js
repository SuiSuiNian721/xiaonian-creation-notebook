import {escape as e,icon,help as sharedHelp,dateLabel} from './components.js';

const sections=[['profile','人设'],['worldbook','世界书'],['memory','记忆'],['state','状态'],['interaction','互动'],['tools','工具'],['scripts','脚本']];
const help=(text,label)=>sharedHelp(text,label).replace('data-help=','data-life-help=');
const clone=value=>structuredClone(value);
const json=value=>JSON.stringify(value??{},null,2);
const array=value=>Array.isArray(value)?value:[];
const get=(value,path)=>path.split('.').reduce((v,key)=>v?.[key],value);
const put=(value,path,next)=>{const keys=path.split('.');let target=value;for(const key of keys.slice(0,-1))target=target[key]??={};target[keys.at(-1)]=next;};
const list=value=>String(value||'').split(/[\n,，]+/).map(v=>v.trim()).filter(Boolean);
const field=(name,label,value='',{type='text',rows=3,options,wide=false,info='',min,max}={})=>`<div class="field${wide?' life-wide':''}"><label for="life-${e(name)}">${e(label)}${info?help(info,label+'说明'):''}</label>${options?`<select id="life-${e(name)}" name="${e(name)}">${options.map(([id,text])=>`<option value="${e(id)}" ${String(value)===String(id)?'selected':''}>${e(text)}</option>`).join('')}</select>`:type==='textarea'||type==='json'?`<textarea id="life-${e(name)}" name="${e(name)}" rows="${rows}" ${type==='json'?'class="life-code" spellcheck="false"':''}>${e(value)}</textarea>`:`<input id="life-${e(name)}" name="${e(name)}" type="${type}" value="${e(value)}" ${min!==undefined?`min="${min}"`:''} ${max!==undefined?`max="${max}"`:''} ${type==='password'?'autocomplete="new-password"':''}>`}</div>`;
const toggle=(name,label,value,info='')=>`<label class="life-switch" for="life-${e(name)}"><span>${e(label)}${info?help(info,label+'说明'):''}</span><input id="life-${e(name)}" type="checkbox" name="${e(name)}" ${value?'checked':''}></label>`;
const heading=(title,action='')=>`<div class="life-section-heading"><h3>${e(title)}</h3>${action}</div>`;
const advanced=(label,content)=>`<details class="life-advanced"><summary>${e(label)}</summary>${content}</details>`;
const button=(label,attribute,extra='')=>`<button type="button" class="button small" ${attribute} ${extra}>${label}</button>`;
let activeEditor;
export function closeCharacterLife(){activeEditor?.();}

/** One shared editor keeps the module's connection and selected conversation intact. */
export function openCharacterLife(ctx,{characterId=ctx.state.selectedCharacterId,moduleId='companion',conversationId='',trigger=document.activeElement}={}){
  const forceLite=moduleId==='companion-lite';
  activeEditor?.();
  const character=ctx.state.characters.find(value=>value.id===characterId);
  const dialog=document.createElement('dialog');dialog.className='character-life';dialog.dataset.characterLife='';
  dialog.setAttribute('aria-labelledby','character-life-title');
  dialog.innerHTML=`<header class="life-header"><div><h2 id="character-life-title">人设与记忆</h2><p data-life-character>${e(character?.name||'尚未选择角色')}</p></div><button type="button" class="icon-button" data-life-close aria-label="关闭人设与记忆">${icon('close')}</button></header><div class="life-body"><nav class="life-nav" aria-label="角色设置">${sections.map(([id,name])=>`<button type="button" data-life-tab="${id}" aria-current="${id==='profile'?'page':'false'}">${name}</button>`).join('')}</nav><div class="life-main"><div class="life-context" data-life-context hidden></div><form data-life-form><div data-life-content aria-busy="true"><p class="life-empty" role="status">正在读取角色资料…</p></div></form></div></div><footer class="life-footer"><p class="form-feedback" data-life-feedback role="status"></p><button class="button primary" type="submit" form="character-life-form" data-life-save disabled>保存人设</button></footer>`;
  dialog.querySelector('.life-header').insertAdjacentHTML('afterend',`<section class="life-mode" aria-label="角色版本"><div class="life-mode-options"><button type="button" data-life-mode="lite" aria-pressed="false" disabled><strong>精简版</strong><span>人设与记忆</span></button><button type="button" data-life-mode="full" aria-pressed="false" disabled><strong>完整版</strong><span>状态、情境与行为规则</span></button></div><p data-life-mode-cost class="life-mode-cost" role="status"></p><details class="life-mode-help"><summary>功能与用量说明</summary><div><p>精简版根据基本人设和相关记忆回复。完整版还参考心情、精力、关系、世界书和行为规则；切换版本会保留已有资料。</p><p>记忆来自已送达或已保存到会话的对话整理，保存在本机；召回内容会发送给所选模型。可以查看来源原话、纠正、归档或删除；删除记忆不会删除原聊天。默认按会话使用，共享需自行开启。</p><p>完整版的心情值等是角色模拟状态，可以手动调整。规则按顺序匹配，判断本身不调用 AI；匹配结果会影响回复方式、群聊旁观和主动联系。</p><p>完整版通常仍是一次回复加一次综合整理，但状态、规则和整理内容更长，通常消耗更多 token。群聊加入判断、主动消息、工具续答、向量召回和媒体服务另计。实际 token 与费用取决于模型、历史长度和服务商，不承诺固定倍数。</p><p>「查看提示词」只在本地编排；「预演回复」会请求 AI，产生用量，不保存预演状态。</p></div></details></section>`);
  dialog.querySelector('[data-life-form]').id='character-life-form';document.body.append(dialog);
  dialog.querySelector('[data-life-mode-cost]').insertAdjacentHTML('afterend','<div class="life-package-links" data-life-packages></div>');
  document.documentElement.dataset.characterLifeOpen='true';dialog.showModal();dialog.querySelector('[data-life-close]').focus();
  const lifetime=new AbortController(),signal=lifetime.signal;
  let requestController=null,view=null,section='profile',editingId='',busy=false,scope='',drafts=Object.create(null),closed=false;
  let previewFrames=[],scriptResult=null,helpPopover=null,helpTrigger=null,drawingCatalog=null,drawingLoading=null;
  const drawingFields=new Map();
  const find=selector=>dialog.querySelector(selector);
  function hideLocalHelp(){helpTrigger?.setAttribute('aria-expanded','false');helpTrigger?.removeAttribute('aria-describedby');helpPopover?.remove();helpPopover=null;helpTrigger=null;}
  function showLocalHelp(control){
    if(control===helpTrigger)return;hideLocalHelp();helpTrigger=control;helpPopover=document.createElement('div');helpPopover.id='life-help-tooltip';helpPopover.className='life-help-tooltip';helpPopover.popover='auto';helpPopover.setAttribute('role','tooltip');helpPopover.textContent=control.dataset.lifeHelp;dialog.append(helpPopover);helpPopover.showPopover();
    const rect=control.getBoundingClientRect(),width=helpPopover.offsetWidth,height=helpPopover.offsetHeight;helpPopover.style.left=Math.max(12,Math.min(rect.left,innerWidth-width-12))+'px';helpPopover.style.top=(rect.bottom+height+12<innerHeight?rect.bottom+8:Math.max(12,rect.top-height-8))+'px';control.setAttribute('aria-expanded','true');control.setAttribute('aria-describedby','life-help-tooltip');
  }
  const key=id=>`character-life:${characterId}:${moduleId}:${conversationId}:${id}`;
  const feedback=(message='',error=false)=>{find('[data-life-feedback]').textContent=message;find('[data-life-feedback]').className='form-feedback'+(error?' error':'');};
  const cleanup=()=>{if(closed)return;stash();closed=true;requestController?.abort();lifetime.abort();dialog.close();dialog.remove();delete document.documentElement.dataset.characterLifeOpen;if(trigger?.isConnected)trigger.focus();if(activeEditor===cleanup)activeEditor=null;};
  activeEditor=cleanup;
  ctx.signal?.addEventListener('abort',cleanup,{once:true,signal});
  find('[data-life-close]').addEventListener('click',cleanup,{signal});
  dialog.addEventListener('cancel',event=>{event.preventDefault();cleanup();},{signal});
  dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cleanup();}},{signal});
  async function request(route='',body){
    requestController?.abort();const controller=new AbortController();requestController=controller;
    const timer=setTimeout(()=>controller.abort(),route==='simulate'?185000:30000);
    try{
      const query=!route?'?'+new URLSearchParams({moduleId,conversationId}):'';
      const response=await (ctx.fetch||fetch)(`/api/characters/${encodeURIComponent(characterId)}/life${route?'/'+route:''}${query}`,{method:body===undefined?'GET':'POST',signal:controller.signal,...(body===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(body)})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||`读取失败（${response.status}）`);return result;
    }catch(error){if(error.name==='AbortError'&&!closed)throw new Error('请求已取消或超时，草稿仍保留。');throw error;}
    finally{clearTimeout(timer);if(requestController===controller)requestController=null;}
  }
  const read=()=>Object.fromEntries([...find('[data-life-form]').elements].filter(node=>node.name).map(node=>[node.name,node.type==='checkbox'?node.checked:node.value]));
  function stash(){if(!view||!find('[data-life-panel]'))return;const value=read();drafts[section]={values:value,editingId};ctx.drafts.write(key(section),drafts[section]);}
  function values(base){const saved=drafts[section]||ctx.drafts.read(key(section),null);if(saved){editingId=saved.editingId||'';return {...base,...saved.values};}return base;}
  function jsonValue(value,label,expected){let result;try{result=JSON.parse(value||'{}');}catch{throw new Error(label+'不是有效的 JSON，请检查括号与逗号。');}if(expected==='array'&&!Array.isArray(result))throw new Error(label+'必须是数组。');if(expected==='object'&&(!result||typeof result!=='object'||Array.isArray(result)))throw new Error(label+'必须是对象。');return result;}
  function flat(settings){const result={};for(const [name,value] of Object.entries(settings||{})){if(value&&typeof value==='object'&&!Array.isArray(value))for(const [sub,item]of Object.entries(value))result[name+'.'+sub]=item;else result[name]=value;}return result;}
  function settingsFields(items,v){return items.map(([name,label,type='text',options])=>type==='checkbox'?toggle(name,label,v[name]):field(name,label,v[name]??'',{type,options})).join('');}
  function scopeOptions(){const known=array(view.scopes).filter(s=>!forceLite||s.moduleId==='companion-lite').map(s=>[s.id,`${s.moduleId==='qq'?'QQ':s.moduleId==='companion-lite'?'精简陪伴':s.moduleId==='companion'?'陪伴':s.moduleId||'角色'} · ${s.conversationId||'默认会话'}`]);return [['shared','此实例内共享'],...known.filter(([id])=>id!=='shared')];}
  function scopeField(name='scope',selected=scope||'shared'){const options=scopeOptions();if(!options.some(([id])=>id===selected))options.push([selected,selected]);return field(name,'保存范围',selected,{options});}
  function profile(){
    const raw=view.character?.raw||character.raw||{},data=raw.data&&typeof raw.data==='object'?raw.data:raw;
    const v=values({name:view.character?.name||character.name,description:data.description||character.description||'',personality:data.personality||'',scenario:data.scenario||'',first_mes:data.first_mes||'',mes_example:data.mes_example||'',system_prompt:data.system_prompt||'',post_history_instructions:data.post_history_instructions||'',alternate_greetings:json(data.alternate_greetings||[]),raw:json(raw)});
    return `${heading('角色资料')}<div class="life-fields">${field('name','名称',v.name)}${field('personality','性格与表达',v.personality,{type:'textarea',rows:3})}${field('description','人物设定',v.description,{type:'textarea',rows:5,wide:true})}${field('scenario','当前情境',v.scenario,{type:'textarea',wide:true})}${field('first_mes','开场白',v.first_mes,{type:'textarea',wide:true})}${field('mes_example','示例对话',v.mes_example,{type:'textarea',rows:4,wide:true})}</div>${advanced('提示词与原始资料',`<div class="life-fields">${field('system_prompt','系统提示词',v.system_prompt,{type:'textarea',wide:true})}${field('post_history_instructions','对话后的提示词',v.post_history_instructions,{type:'textarea',wide:true})}${field('alternate_greetings','备选开场（JSON）',v.alternate_greetings,{type:'json',wide:true})}${field('raw','完整角色卡（JSON）',v.raw,{type:'json',rows:8,wide:true})}</div>${button('应用原始资料','data-life-apply-raw')}`)}${previewControls()}`;
  }
  function worldbook(){
    const books=array(view.settings.runtime?.worldbooks),entries=books.flatMap(book=>array(book.entries||book));
    const v=values({worldbooks:json(books),'runtime.worldbookBudgetChars':view.settings.runtime?.worldbookBudgetChars??12000,entryName:'',keys:'',secondary_keys:'',content:'',constant:false,enabled:true,selective:false,position:'before_char',depth:4,probability:100,recursive:true});
    return `${heading('外部世界书',button('新增条目','data-life-new'))}<div data-life-items class="life-items">${entries.length?entries.map((item,index)=>`<button type="button" class="life-item" data-life-world-entry="${index}"><strong>${e(item.comment||item.name||'未命名条目')}</strong><span>${e(array(item.keys).join('、')||'常驻条目')}</span></button>`).join(''):'<p class="life-empty">还没有外部条目。角色卡自带的世界书也会参与触发。</p>'}</div><div class="life-fields">${field('entryName','条目名称',v.entryName)}${field('keys','关键词（逗号分隔）',v.keys)}${field('secondary_keys','次条件关键词',v.secondary_keys)}${field('position','插入位置',v.position,{options:[['before_char','人设之前'],['after_char','人设之后'],['depth','指定对话深度']]})}${field('content','内容',v.content,{type:'textarea',rows:5,wide:true})}${field('depth','对话深度',v.depth,{type:'number',min:0})}${field('probability','触发概率（%）',v.probability,{type:'number',min:0,max:100})}${toggle('constant','始终生效',v.constant)}${toggle('enabled','启用条目',v.enabled)}${toggle('selective','同时匹配次条件',v.selective)}${toggle('recursive','允许递归触发',v.recursive)}${field('runtime.worldbookBudgetChars','总预算（字符）',v['runtime.worldbookBudgetChars'],{type:'number',min:0})}</div>${advanced('完整世界书（JSON）',field('worldbooks','外部世界书数组',v.worldbooks,{type:'json',rows:9})+button('应用完整世界书','data-life-apply-books'))}${previewControls()}`;
  }
  function memory(){
    const base={...flat(view.settings),id:'',scope:'shared',content:'',kind:'fact',sourceId:'',sourceQuote:'',pinned:false,status:'active',entities:'[]',relations:'[]',expiresAt:'',recall:'',expressionContent:'',expressionSource:'',expressionId:'',expressionEnabled:true};
    const v=values(base);
    return `${heading('记忆',button('新建记忆','data-life-new'))}<div class="life-recall">${field('recall','查找与召回',v.recall)}${button('召回','data-life-recall')}</div><div data-life-recall-result class="life-recall-result" aria-live="polite"></div><div class="life-items" data-life-items>${array(view.memories).length?array(view.memories).map(item=>`<article class="life-memory"><div><strong>${e(item.content)}</strong><small>${e(item.scope||'shared')} · ${item.status==='archived'?'已归档':'使用中'}${item.sourceQuote?' · '+e(item.sourceQuote):''}</small></div><div class="life-item-actions">${button(item.pinned?'已置顶':'置顶',`data-life-pin="${e(item.id)}"`,`aria-pressed="${!!item.pinned}"`)}${button('纠正',`data-life-edit="${e(item.id)}"`)}${button(item.status==='archived'?'恢复':'归档',`data-life-archive="${e(item.id)}"`)}${button('删除',`data-life-delete="memories" data-id="${e(item.id)}"`)}</div></article>`).join(''):'<p class="life-empty">还没有记忆，可以手动记录，也可以在对话后整理。</p>'}</div><div class="life-fields">${field('content',editingId?'纠正记忆':'记忆内容',v.content,{type:'textarea',wide:true})}${scopeField('scope',v.scope)}${field('kind','类型',v.kind,{options:[['fact','事实'],['preference','偏好'],['relationship','关系'],['plan','计划'],['story','剧情']]})}${field('sourceQuote','来源原文',v.sourceQuote,{type:'textarea',wide:true})}${field('sourceId','来源消息 ID',v.sourceId)}${field('expiresAt','到期时间（可留空）',v.expiresAt,{type:'datetime-local'})}${toggle('pinned','置顶保留',v.pinned)}</div>${advanced('关联关系（JSON）',field('entities','实体',v.entities,{type:'json'})+field('relations','关系',v.relations,{type:'json'}))}${advanced('记忆策略',`<div class="life-fields">${settingsFields([['memory.enabled','使用长期记忆','checkbox'],['memory.autoExtract','对话后整理记忆','checkbox'],['memory.sharing','跨会话共享','select',[['conversation','分别保存'],['character','此实例内共享']]],['memory.halfLifeDays','衰减周期（天）','number'],['memory.maxRecall','每次最多召回','number']],v)}</div>${button('保存记忆策略','data-life-save-memory-settings')}`)}${heading('表达习惯')}<div class="life-items">${array(view.expressions).map(item=>`<article class="life-memory"><div><strong>${e(item.content)}</strong><small>${e(item.sourceQuote||item.scope||'手动录入')}</small></div><div class="life-item-actions">${button(item.enabled?'停用':'启用',`data-life-expression-toggle="${e(item.id)}"`)}${button('编辑',`data-life-expression-edit="${e(item.id)}"`)}${button('删除',`data-life-delete="expressions" data-id="${e(item.id)}"`)}</div></article>`).join('')}</div><div class="life-fields">${field('expressionContent','表达习惯',v.expressionContent,{type:'textarea',wide:true})}${field('expressionSource','来源',v.expressionSource)}${toggle('expressionEnabled','启用这条表达',v.expressionEnabled)}</div><input type="hidden" name="expressionId" value="${e(v.expressionId)}">${button('保存表达','data-life-save-expression')}`;
  }
  function statePanel(){
    const s=view.state||{},v=values({mood:s.mood||'',energy:s.energy??50,relationship:typeof s.relationship==='string'?s.relationship:json(s.relationship||{}),activity:s.activity||'',plot:typeof s.plot==='string'?s.plot:json(s.plot||{}),variables:json(s.variables||{}),diary:'',diaryMood:s.mood||''});
    return `${heading('此刻的状态')}<div class="life-fields">${field('mood','心情',v.mood)}${field('energy','精力',v.energy,{type:'number',min:0,max:100})}${field('activity','正在做的事',v.activity,{wide:true})}${field('relationship','关系',v.relationship,{type:'textarea',wide:true})}${field('plot','剧情进展',v.plot,{type:'textarea',wide:true})}${field('variables','剧情变量（JSON）',v.variables,{type:'json',rows:8,wide:true})}</div>${heading('日记与反思')}<div class="life-diary">${array(view.diary).slice(0,30).map(entry=>`<article><small>${e(dateLabel(entry.createdAt))} ${e(entry.mood||'')}</small><p>${e(entry.content)}</p></article>`).join('')||'<p class="life-empty">还没有日记。</p>'}</div>${field('diary','写一条日记',v.diary,{type:'textarea'})}${field('diaryMood','记录时的心情',v.diaryMood)}${button('记下来','data-life-diary')}`;
  }
  function interaction(){
    const v=values(flat(view.settings));
    return `${heading('对话习惯')}<div class="life-fields">${settingsFields([['enabled','启用连续陪伴','checkbox'],['behavior.learnStyle','学习表达习惯','checkbox'],['behavior.replyMaxChars','回复字数上限','number'],['behavior.typingDelayMs','回复等待（毫秒）','number'],['behavior.groupEvery','群聊每隔几条参与','number']],v)}</div>${heading('主动联系')}<div class="life-fields">${settingsFields([['behavior.proactiveEnabled','主动发起聊天','checkbox'],['behavior.proactiveIntervalMinutes','联系间隔（分钟）','number'],['behavior.dailyLimit','每日主动消息上限','number'],['behavior.quietStart','安静时段开始','time'],['behavior.quietEnd','安静时段结束','time']],v)}</div>${heading('动态、求助与余额')}<div class="life-fields">${settingsFields([['automation.qzoneEnabled','允许发布心情动态','checkbox'],['automation.helpEnabled','允许向持有者求助','checkbox'],['automation.ownerId','持有者 QQ'],['automation.balanceEnabled','余额不足时提醒','checkbox'],['automation.balanceUrl','余额查询地址','url'],['automation.balancePath','余额字段路径'],['automation.lowBalance','提醒阈值','number']],v)}</div>${heading('待处理的行动')}<div class="life-items">${array(view.actions).map(item=>`<article class="life-memory"><div><strong>${e(item.text||item.kind)}</strong><small>${e(item.status)} · ${e(dateLabel(item.createdAt))}</small></div><div class="life-item-actions">${button('执行',`data-life-action="deliver" data-id="${e(item.id)}"`,item.status!=='pending'?'disabled':'')}${button('忽略',`data-life-action="dismiss" data-id="${e(item.id)}"`,item.status!=='pending'?'disabled':'')}</div></article>`).join('')||'<p class="life-empty">暂无待处理行动。</p>'}</div>`;
  }
  function tools(){
    const v=values({...flat(view.settings),name:'',description:'',url:'',method:'POST',kind:'http',workflowId:'',promptField:'',enabled:false,headers:'{}',inputSchema:'{}',memes:json(view.settings.media?.memes||[]),expressionMap:json(view.settings.media?.expressionMap||{})});
    const options=[['','未选择'],...array(view.tools).map(t=>[t.id,t.name])];
    return `${heading('工具目录',button('新增工具','data-life-new'))}<div class="life-items" data-life-items>${array(view.tools).map(item=>`<button type="button" class="life-item" data-life-tool="${e(item.id)}"><strong>${e(item.name)}</strong><span>${e(item.kind==='drawing'?'工作台绘图':item.kind)} · ${item.enabled?'已启用':'未启用'}</span></button>`).join('')||'<p class="life-empty">添加工作台绘图或自己的 API 工具。</p>'}</div><div class="life-fields">${field('name','工具名称',v.name)}${field('kind','用途',v.kind,{options:[['http','通用 API'],['drawing','工作台绘图'],['image-search','图片搜索'],['image-generate','图片生成'],['vision','图片理解'],['voice','语音'],['qzone','心情动态'],['balance','余额查询']]})}${field('description','用途说明',v.description,{type:'textarea',wide:true})}${v.kind==='drawing'?drawingControls(v):field('url','服务地址',v.url,{type:'url',wide:true})+field('method','请求方式',v.method,{options:[['POST','POST'],['GET','GET']]})}${toggle('enabled','启用此工具',v.enabled)}</div>${advanced('请求参数',(v.kind==='drawing'?'':field('headers','请求头（JSON）',v.headers,{type:'json'}))+field('inputSchema','输入格式（JSON Schema）',v.inputSchema,{type:'json'}))}${editingId?button('删除工具',`data-life-delete="tools" data-id="${e(editingId)}"`):''}${heading('媒体与形象')}<div class="life-fields">${toggle('media.voiceEnabled','回复时使用声音',v['media.voiceEnabled'])}${['voiceTool','imageSearchTool','imageGenerationTool','visionTool'].map((name,i)=>field('media.'+name,['语音工具','图片搜索工具','图片生成工具','图片理解工具'][i],v['media.'+name],{options})).join('')}</div>${advanced('表情包与形象动作',field('memes','表情包素材（JSON）',v.memes,{type:'json',rows:6})+field('expressionMap','形象动作映射（JSON）',v.expressionMap,{type:'json',rows:5}))}${button('保存媒体设置','data-life-save-media')}`;
  }
  function drawingControls(v){
    const workflows=[['','选择已导入的工作流'],...array(drawingCatalog?.workflows).map(item=>[item.id,item.name])];
    if(v.workflowId&&!workflows.some(([id])=>id===v.workflowId))workflows.push([v.workflowId,v.workflowId]);
    const prompts=[['','自动识别'],...array(drawingFields.get(v.workflowId)).filter(item=>item.type==='text').map(item=>[item.key,`${item.group||item.input} · ${item.key}`])];
    if(v.promptField&&!prompts.some(([id])=>id===v.promptField))prompts.push([v.promptField,v.promptField]);
    return field('workflowId','绘图工作流',v.workflowId,{options:workflows})+field('promptField','提示词字段',v.promptField,{options:prompts})+button('刷新工作流','data-life-drawing-refresh');
  }
  async function drawingRequest(path){const response=await (ctx.fetch||fetch)('/api/modules/drawing/'+path,{signal});const result=await response.json();if(!response.ok)throw new Error(result.error||'无法读取绘图工作流。');return result;}
  function drawingSchema(fields){return {type:'object',properties:{prompt:{type:'string',description:'写入选定提示词字段的画面描述'},values:{type:'object',properties:Object.fromEntries(fields.map(item=>[item.key,{type:item.type==='number'?'number':item.type==='boolean'?'boolean':'string',description:`${item.group||''} ${item.input}`.trim(),...(item.choices?{enum:item.choices}:{}),...(item.min!==undefined?{minimum:item.min}:{}),...(item.max!==undefined?{maximum:item.max}:{})}])),additionalProperties:false}},additionalProperties:false};}
  async function loadDrawingOptions({refresh=false,generateSchema=false}={}){
    try{
      if(refresh)drawingCatalog=null;
      if(!drawingCatalog){drawingLoading??=drawingRequest('state').finally(()=>{drawingLoading=null;});drawingCatalog=await drawingLoading;}
      if(closed||section!=='tools'||read().kind!=='drawing')return;
      let v=read();const selected=v.workflowId;
      if(selected&&(!drawingFields.has(selected)||refresh))drawingFields.set(selected,array((await drawingRequest('workflows/'+encodeURIComponent(selected))).fields));
      if(closed||section!=='tools'||read().kind!=='drawing'||read().workflowId!==selected)return;
      v=read();const fields=drawingFields.get(selected)||[];
      if(generateSchema){
        v.inputSchema=json(drawingSchema(fields));
        const prompts=fields.filter(item=>item.type==='text'&&/^(text|prompt|positive_prompt)$/.test(item.input)&&!/(negative|负向|负面)/i.test(item.group||''));
        v.promptField=prompts.length===1?prompts[0].key:'';
      }
      edit(v,editingId);
      if(!drawingCatalog.workflows?.length)feedback('请先在角色绘图中导入工作流。');
      else if(selected&&!fields.length)feedback('工作流字段尚未就绪，请先连接 ComfyUI，再刷新工作流。');
    }catch(error){if(!closed)feedback(error.message,true);}
  }
  function scripts(){
    const raw=view.character?.raw||{},data=raw.data||raw,v=values({...flat(view.settings),extensions:json(data.extensions||{})});
    return `${heading('模板与变量')}<div class="life-fields">${toggle('runtime.templatesEnabled','运行角色模板',v['runtime.templatesEnabled'])}${field('runtime.dialect','变量更新语法',v['runtime.dialect']||'auto',{options:[['auto','自动识别'],['mvu','MVU'],['json-patch','JSON Patch'],['legacy','旧式变量语法']]})}</div>${heading('角色脚本')}${toggle('runtime.scriptsEnabled','信任并运行此角色的脚本',v['runtime.scriptsEnabled'])}<p class="life-trust">启用后，角色卡脚本可以更新角色变量、预演消息和提示词。仅对你信任的角色卡启用。</p>${advanced('正则与脚本扩展（JSON）',field('extensions','角色扩展字段',v.extensions,{type:'json',rows:12}))}${advanced('兼容范围',`<pre class="life-code">${e(json(view.compatibility))}</pre>`)}${previewControls()}`;
  }
  function previewControls(){return `<details class="life-preview"><summary>预演与触发检查</summary><div class="life-preview-fields">${field('previewText','试着说一句',drafts[section]?.values?.previewText||'')}${button('查看提示词','data-life-preview')}${button('预演回复','data-life-simulate')}${button('取消','data-life-cancel','hidden')}</div><p class="life-note">使用已保存的资料；预演不发送到 QQ。</p><div data-life-preview-result aria-live="polite"></div></details>`;}
  function supplementalFields(){
    const saved=drafts[section]||ctx.drafts.read(key(section),null),v=saved?.values||{},panel=find('[data-life-panel]');
    if(section==='profile'){
      const raw=view.character?.raw||{},data=raw.data||raw;
      const defaultOrder=['description','personality','scenario','system_prompt','mes_example'];
      let order;try{order=v.promptOrder?JSON.parse(v.promptOrder):data.extensions?.workbench?.prompt_order||defaultOrder;}catch{order=defaultOrder;}
      const labels={description:'人物设定',personality:'性格与表达',scenario:'当前情境',system_prompt:'系统提示词',mes_example:'示例对话'};
      panel.insertAdjacentHTML('beforeend',advanced('提示词顺序',`<input type="hidden" name="promptOrder" value="${e(json(order))}"><ol class="life-prompt-order">${order.map((name,index)=>`<li><span>${e(labels[name]||name)}</span><div>${button('上移',`data-life-order-move="${index}" data-delta="-1"`,index===0?'disabled':'')}${button('下移',`data-life-order-move="${index}" data-delta="1"`,index===order.length-1?'disabled':'')}</div></li>`).join('')}</ol>`));
    }else if(section==='worldbook'){
      panel.insertAdjacentHTML('beforeend',advanced('触发细节',`<div class="life-fields">${field('secondaryLogic','次条件规则',v.secondaryLogic??0,{options:[[0,'任意一个命中'],[3,'全部命中'],[1,'不能全部命中'],[2,'全部不能命中']]})}${field('scanDepth','扫描最近对话数',v.scanDepth??2,{type:'number',min:0})}${field('insertionOrder','条目顺序',v.insertionOrder??100,{type:'number'})}</div>`));
    }else if(section==='memory'){
      const sharing=find('[name="memory.sharing"]');sharing.replaceChildren(new Option('分别保存','conversation'),new Option('此实例内共享','character'));sharing.value=v['memory.sharing']||view.settings.memory.sharing;
      const config=view.settings.memory.embedding||{};
      panel.insertAdjacentHTML('beforeend',advanced('向量召回服务',`<div class="life-fields">${toggle('memory.embedding.enabled','使用向量召回',v['memory.embedding.enabled']??config.enabled)}${field('memory.embedding.baseUrl','兼容服务地址',v['memory.embedding.baseUrl']??config.baseUrl,{type:'url',wide:true})}${field('memory.embedding.model','向量模型',v['memory.embedding.model']??config.model)}${field('memory.embedding.apiKey','API 密钥',v['memory.embedding.apiKey']??'',{type:'password',info:config.apiKey?'已保存密钥；留空保留。':'填写你自己的服务密钥。'})}${toggle('memory.embedding.clearApiKey','清除已保存的密钥',v['memory.embedding.clearApiKey']??false)}</div>${button('保存召回设置','data-life-save-memory-settings')}`));
    }else if(section==='interaction'){
      panel.querySelector('label[for="life-behavior.replyMaxChars"]').textContent='回复长度参考（字）';
      panel.querySelector('label[for="life-behavior.groupEvery"]').innerHTML=`群聊观察间隔（条）${help('达到间隔后，角色会判断是否适合加入当前讨论，不保证每次回应。','群聊观察间隔说明')}`;
      const options=[['','未选择'],...array(view.tools).map(tool=>[tool.id,tool.name])];
      panel.insertAdjacentHTML('beforeend',`${heading('发布与查询工具')}<div class="life-fields">${field('automation.qzoneTool','心情动态工具',v['automation.qzoneTool']??view.settings.automation.qzoneTool,{options})}${field('automation.balanceTool','余额查询工具',v['automation.balanceTool']??view.settings.automation.balanceTool,{options})}</div>`);
      for(const action of array(view.actions).filter(item=>item.kind==='balance'||item.kind==='help'&&item.moduleId==='companion')){
        const control=panel.querySelector(`[data-life-action="deliver"][data-id="${CSS.escape(action.id)}"]`);if(control){control.textContent='知道了';control.dataset.lifeAction='acknowledge';}
      }
    }else if(section==='tools'){
      panel.insertAdjacentHTML('beforeend',`${heading('添加表情包')}<div class="life-fields">${field('memeName','素材名称',v.memeName||'')}${field('memeUrl','图片地址',v.memeUrl||'',{type:'url'})}${field('memeTags','适用情绪（逗号分隔）',v.memeTags||'')}</div>${button('加入表情包列表','data-life-add-meme')}${heading('添加形象动作')}<div class="life-fields">${field('expressionName','情绪名称',v.expressionName||'')}${field('expressionAction','模型动作名称',v.expressionAction||'')}</div>${button('加入动作映射','data-life-add-expression-map')}`);
      if(read().kind==='drawing'&&(!drawingCatalog||read().workflowId&&!drawingFields.has(read().workflowId)))void loadDrawingOptions();
    }else if(section==='scripts'){
      const dialect=find('[name="runtime.dialect"]');dialect.replaceChildren(...[['auto','自动识别'],['native','原生变量语法'],['mvu','MVU'],['json-patch','JSON Patch'],['rfc6902','RFC 6902']].map(([id,label])=>new Option(label,id)));dialect.value=v['runtime.dialect']??view.settings.runtime.dialect;
      panel.insertAdjacentHTML('beforeend',`${heading('脚本预演')}${field('scriptCode','JavaScript',v.scriptCode||'',{type:'json',rows:8})}${button('运行预演','data-life-run-script')}${button('应用预演变量','data-life-apply-script','disabled')}<div data-life-script-result aria-live="polite"></div>${heading('HTML 状态栏')}${view.display?.html?.length?button('查看当前状态栏','data-life-current-display'):''}${field('htmlCode','HTML',v.htmlCode||'',{type:'json',rows:6})}${button('预览状态栏','data-life-render-html')}<div data-life-html-result></div>`);
      const raw=view.character?.raw||{},data=raw.data||raw,scripts=array(data.extensions?.tavern_helper?.scripts);
      const codeField=panel.querySelector('[name="scriptCode"]').closest('.field');
      codeField.insertAdjacentHTML('beforebegin',`<div class="life-items">${scripts.filter(item=>typeof item.content==='string').map(item=>`<button type="button" class="life-item" data-life-load-script="${e(item.id)}"><strong>${e(item.name||'角色脚本')}</strong><span>${item.enabled===false?'未启用':'已启用'}</span></button>`).join('')}</div><div class="life-fields">${field('scriptName','脚本名称',v.scriptName||'')}${toggle('scriptEnabled','在对话中运行此脚本',v.scriptEnabled??true)}</div><input type="hidden" name="scriptId" value="${e(v.scriptId||'')}">`);
      codeField.insertAdjacentHTML('afterend',`${button('保存到角色','data-life-save-card-script')}${button('新建脚本','data-life-new-script')}`);
    }else if(section==='state'&&view.display?.html?.length){
      panel.insertAdjacentHTML('afterbegin',`${heading('当前状态栏',button('查看','data-life-current-display'))}<div data-life-html-result></div>`);
    }
  }
  function draw(){
    if(!view||closed)return;previewFrames=[];hideLocalHelp();
    if(!fullLayout()&&!['profile','memory'].includes(section)){section='profile';editingId='';}
    const renderers={profile,worldbook,memory,state:statePanel,interaction,tools,scripts};
    find('[data-life-content]').innerHTML=`<section data-life-panel="${section}">${renderers[section]()}</section>`;supplementalFields();find('[data-life-content]').setAttribute('aria-busy','false');
    dialog.querySelectorAll('[data-life-tab]').forEach(node=>node.setAttribute('aria-current',node.dataset.lifeTab===section?'page':'false'));
    find('[data-life-save]').textContent=({profile:'保存人设',worldbook:'保存条目',memory:editingId?'保存纠正':'记住这件事',state:'保存状态',interaction:'保存互动设置',tools:editingId?'保存工具':'添加工具',scripts:'保存脚本设置'})[section];find('[data-life-save]').disabled=busy;
    find('[data-life-character]').textContent=view.character?.name||character.name;
    const context=find('[data-life-context]');context.hidden=!['memory','state'].includes(section);context.innerHTML=field('viewScope','当前会话',scope,{options:scopeOptions()});
    context.querySelector('select').value=scope;
    context.querySelector('select').addEventListener('change',event=>void changeScope(event.target.value),{signal});
    modeControls();
  }
  const fullLayout=()=>!forceLite&&view.settings.mode==='full'&&view.capabilities?.full!==false;
  function modeButtons(){
    dialog.querySelectorAll('[data-life-mode]').forEach(node=>{const mode=node.dataset.lifeMode;node.disabled=busy||view.capabilities?.[mode]===false||forceLite;node.setAttribute('aria-pressed',String(mode===(forceLite?'lite':view.settings.mode)));});
  }
  function modeControls(){
    const full=fullLayout(),panel=find('[data-life-panel]');
    modeButtons();
    find('[data-life-packages]').innerHTML=['lite','full'].filter(mode=>view.capabilities?.[mode]===false&&(mode==='lite'||!forceLite)).map(mode=>button('安装角色系统·'+(mode==='full'?'完整版':'精简版'),`data-life-get-mode="${mode}"`)).join('');
    if(!view.settings.enabled&&view.capabilities?.lite!==false)find('[data-life-packages]').insertAdjacentHTML('beforeend',button('启用人设与记忆','data-life-enable'));
    dialog.querySelectorAll('[data-life-tab]').forEach(node=>{node.hidden=!full&&!['profile','memory'].includes(node.dataset.lifeTab);});
    find('[data-life-mode-cost]').textContent=view.capabilities?.lite===false?'角色组件尚未安装，已有资料保留。安装后才能使用长期记忆与状态。':!view.settings.enabled?'连续陪伴已停用，记忆和状态不会参与生成。':full?'正常聊天通常为 1 次回复 + 1 次综合整理；状态和规则会增加 token 用量。':view.settings.memory.enabled&&view.settings.memory.autoExtract?'正常聊天通常为 1 次回复 + 1 次记忆整理。关闭自动整理可减少请求。':'正常聊天通常只请求 1 次回复；自动记忆整理已关闭。';
    if(section==='profile'&&!full)panel.querySelectorAll('.life-advanced').forEach(node=>node.hidden=true);
    if(section==='memory'&&!full){
      const expressionHeading=[...panel.querySelectorAll('.life-section-heading')].find(node=>node.textContent==='表达习惯');
      for(let node=expressionHeading;node&&!node.matches('details');node=node.nextElementSibling)node.hidden=true;
      panel.querySelectorAll('.life-advanced').forEach(node=>{if(node.querySelector('summary')?.textContent==='关联关系（JSON）')node.hidden=true;});
    }
    if(section==='state'){
      const v=values({moodValue:view.state.moodValue??50,relationshipValue:view.state.relationshipValue??20,'decision.enabled':view.settings.decision?.enabled??true,decisionRules:json(view.settings.decision?.rules||[])});
      panel.querySelector('.life-fields').insertAdjacentHTML('afterbegin',field('moodValue','心情值（0–100）',v.moodValue,{type:'number',min:0,max:100})+field('relationshipValue','关系值（0–100）',v.relationshipValue,{type:'number',min:0,max:100}));
      const rules=jsonValue(v.decisionRules,'行为规则','array');
      const ruleFields=[['environment','环境',[['any','任何环境'],['private','私聊'],['group','群聊'],['proactive','主动联系']]],['field','观察数值',[['moodValue','心情值'],['energy','精力'],['relationshipValue','关系值']]],['operator','条件',[['lte','小于或等于'],['gte','大于或等于']]],['choice','选择',[['brief','简短回应'],['gentle','温和回应'],['familiar','熟悉自然'],['observe','先旁观／暂不主动联系']]]];
      panel.insertAdjacentHTML('beforeend',`${heading('根据状态做选择',button('添加规则','data-life-add-rule'))}<p class="life-note">规则从上往下匹配，优先使用第一条符合的规则。旁观只影响未被提及的群聊和主动联系，直接对话仍会回应。</p>${toggle('decision.enabled','启用条件规则',v['decision.enabled'])}<input type="hidden" name="decisionRules" value="${e(v.decisionRules)}"><div class="life-rules">${rules.map((rule,index)=>{const get=key=>v['rule'+index+'_'+key]??rule[key];return `<fieldset class="life-rule"><legend>规则 ${index+1}</legend><div class="life-fields">${field('rule'+index+'_name','名称',get('name'))}${toggle('rule'+index+'_enabled','启用',get('enabled'))}${ruleFields.map(([key,label,options])=>field('rule'+index+'_'+key,label,get(key),{options})).join('')}${field('rule'+index+'_value','阈值（0–100）',get('value'),{type:'number',min:0,max:100})}${field('rule'+index+'_instruction','这时怎样回应',get('instruction'),{type:'textarea',wide:true})}</div>${button('移除规则',`data-life-remove-rule="${index}"`)}</fieldset>`;}).join('')}</div>${button('保存行为规则','data-life-save-decision')}`);
      const decision=view.decision;if(decision)panel.insertAdjacentHTML('beforeend',`<p class="life-note">当前匹配：${e(decision.reason||decision.choice)}</p>`);
      variableRuleControls(panel);
    }
  }
  function variableRuleControls(panel){
    const v=values({'variableUpdates.enabled':view.settings.variableUpdates?.enabled??true,variableRules:json(view.settings.variableUpdates?.rules||[])});
    const rules=jsonValue(v.variableRules,'变量更新规则','array');
    panel.insertAdjacentHTML('beforeend',`${heading('变量怎样变化',button('添加更新规则','data-life-add-variable-rule'))}${toggle('variableUpdates.enabled','启用变量更新规则',v['variableUpdates.enabled'], '数值条件由本机判断；语义事件复用每轮综合整理，不会每条规则再请求一次 AI。规则和依据会增加 token。')}<input type="hidden" name="variableRules" value="${e(v.variableRules)}"><div class="life-rules">${rules.map((rule,index)=>{
      const get=key=>v['vr'+index+'_'+key]??rule[key],item=(key,label,options={})=>field('vr'+index+'_'+key,label,get(key)??'',options);
      return `<details class="life-rule" ${rules.length===1?'open':''}><summary>${index+1}. ${e(get('name'))}</summary><div class="life-fields">${item('name','名称')}${toggle('vr'+index+'_enabled','启用',get('enabled'))}${item('path','更新哪个变量',{info:'内置值：moodValue（心情）、energy（精力）、relationshipValue（关系）。自定义示例：variables.trust。'})}${item('type','类型',{options:[['number','数值'],['string','文字'],['boolean','是或否']]})}${item('initial','初始值',{info:'只用于还不存在的自定义变量，不覆盖当前值。是或否填写 true 或 false。'})}${item('environment','在哪种环境',{options:[['any','任何环境'],['private','私聊'],['group','群聊'],['proactive','主动联系']]})}${item('trigger','什么时候更新',{options:[['condition','满足数值或状态条件'],['semantic','对话中发生了某件事']]})}${item('event','事件说明',{type:'textarea',info:'选择事件触发时填写，例如：对方明确安慰了角色。需要模型给出本轮原话依据；判断可能出错，可以查看变化记录。'})}${item('conditionPath','条件观察哪个变量',{info:'选择条件触发时使用，例如 energy 或 variables.trust。'})}${item('operator','比较方式',{options:[['lte','小于或等于'],['gte','大于或等于'],['eq','等于']]})}${item('threshold','比较值',{info:'数值直接填写，是或否填 true / false，文字直接填写。'})}${item('operation','怎样更新',{options:[['add','增加或减少'],['set','设为指定值']]})}${item('value','更新值',{info:'减少请填负数。文字和是或否使用“设为指定值”。数值会受每轮上限限制。'})}${item('min','数值下限',{type:'number'})}${item('max','数值上限',{type:'number'})}${item('maxDelta','每轮最多变化',{type:'number',info:'仅数值变量使用。内置值为 0–100，每轮最多变化 10。同一变量按从上到下第一条匹配规则执行。'})}</div><div class="life-section-heading">${button('上移',`data-life-variable-move="${index}" data-delta="-1"`,index===0?'disabled':'')}${button('下移',`data-life-variable-move="${index}" data-delta="1"`,index===rules.length-1?'disabled':'')}${button('移除',`data-life-remove-variable-rule="${index}"`)}</div></details>`;
    }).join('')}</div>${button('保存更新规则','data-life-save-variable-rules')}${advanced('查看变量变化记录',array(view.variableChanges).length?`<div class="life-list">${view.variableChanges.map(change=>`<article class="life-item"><strong>${e(change.path)}：${e(JSON.stringify(change.before))} → ${e(JSON.stringify(change.after))}</strong><p>${e(change.reason)}</p>${change.sourceQuote?`<blockquote>${e(change.sourceQuote)}</blockquote>`:''}<small>${e(dateLabel(change.updatedAt))} · ${e(change.conversationScope||change.scope)}</small></article>`).join('')}</div>`:'<p class="life-empty">还没有变量更新记录。</p>')}`);
  }
  function editedVariableRules(strict=false){
    const v=read(),parse=(value,type)=>{
      if(type==='number'){if(strict&&(String(value).trim()===''||!Number.isFinite(Number(value))))throw new Error('数值变量需要填写有效数字。');return Number(value);}
      if(type==='boolean'){if(strict&&!['true','false'].includes(String(value)))throw new Error('是或否请填写 true 或 false。');return String(value)==='true';}return String(value);
    };
    const edited=jsonValue(v.variableRules,'变量更新规则','array').map((rule,index)=>{
      const next={...rule};for(const key of ['name','enabled','path','type','initial','environment','trigger','event','conditionPath','operator','threshold','operation','value','min','max','maxDelta'])next[key]=v['vr'+index+'_'+key]??rule[key];
      next.thresholdType=rule.thresholdType??typeof rule.threshold;
      return next;
    });
    if(strict)for(const next of edited){next.initial=parse(next.initial,next.type);next.value=parse(next.value,next.type);for(const key of ['min','max','maxDelta'])if(next.type==='number')next[key]=parse(next[key],'number');else delete next[key];const observed=edited.find(item=>item.path===next.conditionPath);const current=get(view.state,next.conditionPath);const thresholdType=next.operator!=='eq'||['moodValue','energy','relationshipValue'].includes(next.conditionPath)?'number':observed?.type||(['number','string','boolean'].includes(typeof current)?typeof current:next.thresholdType);next.threshold=parse(next.threshold,thresholdType);delete next.thresholdType;}
    return edited;
  }
  function replaceVariableDraft(rules){const v=read();for(const name of Object.keys(v))if(/^vr\d+_/.test(name))delete v[name];v.variableRules=json(rules);drafts[section]={values:v,editingId};ctx.drafts.write(key(section),drafts[section]);draw();}
  function editedRules(){const v=read();return jsonValue(v.decisionRules,'行为规则','array').map((rule,index)=>({...rule,...Object.fromEntries(['name','enabled','environment','field','operator','choice','instruction','value'].map(key=>[key,key==='value'?Number(v['rule'+index+'_'+key]):v['rule'+index+'_'+key]]))}));}
  function replaceRuleDraft(rules){const v=read();for(const name of Object.keys(v))if(/^rule\d+_/.test(name))delete v[name];v.decisionRules=json(rules);drafts[section]={values:v,editingId};ctx.drafts.write(key(section),drafts[section]);draw();}
  async function changeScope(next){stash();const found=array(view.scopes).find(s=>s.id===next);if(forceLite&&found&&found.moduleId!=='companion-lite')return;scope=next;moduleId=forceLite?'companion-lite':found?.moduleId||'companion';conversationId=found?.conversationId||'';await run(null,async()=>{view=await request();scope=next;drafts={};editingId='';draw();});}
  async function load(){
    if(!character){find('[data-life-content]').innerHTML='<p class="life-empty">请先选择角色。QQ 需要先保存扮演角色。</p><a class="button" href="#/characters">打开角色资料</a>';find('[data-life-content]').setAttribute('aria-busy','false');return;}
    try{view=await request();if(closed)return;scope=view.state?.scope||'shared';draw();}
    catch(error){if(closed)return;find('[data-life-content]').innerHTML=`<div class="life-empty"><p>${e(error.message)}</p>${button('重新读取','data-life-retry')}</div>`;find('[data-life-content]').setAttribute('aria-busy','false');feedback('读取失败，点击重试。',true);}
  }
  async function reload(){view=await request();if(closed)return;draw();}
  async function run(node,operation){
    if(busy)return;busy=true;
    const previousRevision=view?.character?.revision;
    const locked=[...dialog.querySelectorAll('input,textarea,select,[data-life-tab],[data-life-mode],[data-life-form] button,[data-life-save]')].map(control=>[control,control.disabled]);
    locked.forEach(([control])=>control.disabled=true);feedback('正在保存…');
    try{await operation();if(!closed)feedback(view?.character?.revision!==previousRevision?'已保存。QQ 使用新版本需重新绑定。':'已保存');}
    catch(error){if(!closed)feedback(error.message,true);}
    finally{busy=false;if(!closed){locked.forEach(([control,disabled])=>{if(control.isConnected&&control.disabled)control.disabled=disabled;});if(node?.isConnected)node.disabled=false;find('[data-life-save]').disabled=!view;if(view)modeButtons();}}
  }
  function settingsPatch(v,prefixes){const result={};for(const [name,value]of Object.entries(v)){if(!prefixes.some(prefix=>name===prefix||name.startsWith(prefix+'.')))continue;const input=find(`[name="${CSS.escape(name)}"]`);put(result,name,input?.type==='number'?Number(value):value);}return result;}
  function resetDraft(){const snapshot=drafts[section];if(snapshot)ctx.drafts.commit(key(section),snapshot);delete drafts[section];editingId='';}
  function mergedProfile(v){
    const raw=clone(view.character?.raw||character.raw||{}),data=raw.data&&typeof raw.data==='object'?raw.data:raw;
    if(!v.name.trim())throw new Error('请填写角色名称。');
    for(const name of ['name','description','personality','scenario','first_mes','mes_example','system_prompt','post_history_instructions'])data[name]=v[name];
    data.alternate_greetings=jsonValue(v.alternate_greetings,'备选开场','array');
    data.extensions??={};data.extensions.workbench??={};data.extensions.workbench.prompt_order=jsonValue(v.promptOrder,'提示词顺序','array');
    return {raw,name:v.name.trim(),description:v.description,revision:view.character?.revision||character.revision};
  }
  async function save(){stash();const v=read();await run(find('[data-life-save]'),async()=>{
    if(section==='profile')await request('profile',mergedProfile(v));
    else if(section==='worldbook'){
      if(!v.content.trim())throw new Error('请填写世界书条目内容。');
      const books=jsonValue(v.worldbooks,'完整世界书','array'),entry={comment:v.entryName,keys:list(v.keys),secondary_keys:list(v.secondary_keys),content:v.content,constant:v.constant,enabled:v.enabled,selective:v.selective,position:v.position,insertion_order:Number(v.insertionOrder),extensions:{depth:Number(v.depth),probability:Number(v.probability),useProbability:true,scan_depth:Number(v.scanDepth),selectiveLogic:Number(v.secondaryLogic),excludeRecursion:!v.recursive,preventRecursion:!v.recursive}};
      if(!books.length)books.push({name:'工作台世界书',entries:[]});let remaining=Number(editingId),replaced=false;
      if(editingId!=='')for(const book of books){const entries=Array.isArray(book)?book:book.entries||[];if(remaining<entries.length){entries[remaining]={...entries[remaining],...entry,extensions:{...entries[remaining].extensions,...entry.extensions}};replaced=true;break;}remaining-=entries.length;}
      if(!replaced){if(Array.isArray(books[0]))books[0].push(entry);else(books[0].entries??=[]).push(entry);}
      await request('settings',{runtime:{worldbooks:books,worldbookBudgetChars:Number(v['runtime.worldbookBudgetChars'])}});
    }else if(section==='memory'){
      if(!v.content.trim())throw new Error('请填写要记住的内容。');
      const previous=view.memories.find(item=>item.id===editingId);
      await request('memories',{...(previous?{id:previous.id,revision:previous.revision}:{}),scope:v.scope,content:v.content,kind:v.kind,sourceId:v.sourceId,sourceQuote:v.sourceQuote,pinned:v.pinned,status:previous?.status||'active',entities:jsonValue(v.entities,'实体','array'),relations:jsonValue(v.relations,'关系','array'),expiresAt:v.expiresAt?new Date(v.expiresAt).toISOString():null});
    }else if(section==='state')await request('state',{scope,revision:view.state?.revision,sharedRevision:view.state?.sharedRevision,state:{mood:v.mood,moodValue:Number(v.moodValue),energy:Number(v.energy),relationshipValue:Number(v.relationshipValue),relationship:v.relationship,activity:v.activity,plot:v.plot,variables:jsonValue(v.variables,'剧情变量','object')}});
    else if(section==='interaction')await request('settings',settingsPatch(v,['enabled','behavior','automation']));
    else if(section==='tools'){
      if(!v.name.trim())throw new Error('请填写工具名称。');
      if(v.kind==='drawing'?!v.workflowId:!v.url?.trim())throw new Error(v.kind==='drawing'?'请选择已导入的绘图工作流。':'请填写服务地址。');
      await request('tools',{...(editingId?{id:editingId}:{}),name:v.name,description:v.description,url:v.kind==='drawing'?'workbench:drawing':v.url,method:v.kind==='drawing'?'POST':v.method,kind:v.kind,...(v.kind==='drawing'?{workflowId:v.workflowId,promptField:v.promptField}:{}),enabled:v.enabled,headers:jsonValue(v.headers||'{}','请求头','object'),inputSchema:jsonValue(v.inputSchema,'输入格式','object')});
    }else if(section==='scripts'){
      const raw=clone(view.character?.raw||character.raw||{}),data=raw.data||raw;data.extensions=jsonValue(v.extensions,'角色扩展','object');
      await request('profile',{raw,name:view.character?.name||character.name,description:view.character?.description||'',revision:view.character?.revision||character.revision});
      await request('settings',settingsPatch(v,['runtime']));
    }
    const retain={
      memory:name=>name.startsWith('memory.')||name.startsWith('expression')||name==='recall',
      state:name=>name==='diary'||name==='diaryMood'||name.startsWith('decision')||name.startsWith('variableRules')||name.startsWith('variableUpdates')||/^(?:rule|vr)\d+_/.test(name),
      tools:name=>name.startsWith('media.')||['memes','expressionMap','memeName','memeUrl','memeTags','expressionName','expressionAction'].includes(name),
      scripts:name=>['scriptCode','scriptName','scriptId','scriptEnabled','htmlCode','previewText'].includes(name),
      profile:name=>name==='raw'&&v.raw!==json(view.character?.raw||character.raw),
    }[section];
    const remaining=retain?Object.fromEntries(Object.entries(v).filter(([name])=>retain(name))):{};
    resetDraft();if(Object.keys(remaining).length){drafts[section]={values:remaining,editingId:''};ctx.drafts.write(key(section),drafts[section]);}
    await reload();if(section==='profile'||section==='scripts')await ctx.refresh();
  });}
  function edit(values,id=''){stash();editingId=id;drafts[section]={values:{...read(),...values},editingId:id};ctx.drafts.write(key(section),drafts[section]);draw();find('[name="content"], [name="name"], [name="entryName"]')?.focus();}
  async function remove(route,id){
    const result=await confirmDelete(route);if(!result)return;
    await run(null,async()=>{await request(route+'/delete',{id});resetDraft();await reload();});
  }
  function confirmDelete(route){return new Promise(resolve=>{const box=document.createElement('div');box.className='life-delete-confirm';box.setAttribute('role','alert');box.innerHTML=`<p>删除${({memories:'这条记忆',expressions:'这条表达',tools:'这个工具'})[route]}后无法恢复。</p>${button('确认删除','data-confirm-delete')}${button('取消','data-cancel-delete')}`;find('[data-life-content]').prepend(box);box.querySelector('[data-cancel-delete]').focus();box.querySelector('[data-confirm-delete]').onclick=()=>{box.remove();resolve(true);};box.querySelector('[data-cancel-delete]').onclick=()=>{box.remove();resolve(false);};signal.addEventListener('abort',()=>resolve(false),{once:true});});}
  function safeItem(item){const {createdAt,updatedAt,accessCount,lastAccessAt,retrieval,score,...value}=item;return value;}
  async function preview(simulate){
    if(busy)return;stash();busy=true;find('[data-life-save]').disabled=true;const cancel=find('[data-life-cancel]');cancel.hidden=false;feedback(simulate?'正在预演…':'正在编排提示词…');
    try{
      const result=await request(simulate?'simulate':'preview',{moduleId,...(conversationId?{conversationId}:{}),text:read().previewText||'',userName:'你'});if(closed)return;
      const target=find('[data-life-preview-result]');target.innerHTML=`${result.text?`<p class="life-preview-reply">${e(result.text)}</p>`:''}<details open><summary>${simulate?'预演记录':'提示词与触发轨迹'}</summary><pre class="life-code">${e(json(result))}</pre></details>`;
      for(const item of array(result.html))await mountPreviewFrame(target,typeof item==='string'?item:item.html,result.state?.variables??view.state?.variables);
      feedback('预演完成');
    }catch(error){if(!closed)feedback(error.message,true);}
    finally{busy=false;if(!closed){cancel.hidden=true;find('[data-life-save]').disabled=false;}}
  }
  async function mountPreviewFrame(target,html,variables=view.state?.variables){
    const frame=document.createElement('iframe'),nonce=crypto.randomUUID();frame.title='角色状态栏预览';frame.className='life-script-frame';frame.sandbox='allow-scripts';frame.referrerPolicy='no-referrer';
    const bridge=`(()=>{const nonce=${JSON.stringify(nonce)};let serial=0;const pending=new Map();window.characterBridge=(action,payload)=>new Promise((resolve,reject)=>{const requestId=String(++serial);pending.set(requestId,{resolve,reject});parent.postMessage({channel:'workbench-character-frame',nonce,requestId,action,payload},'*');});window.addEventListener('message',event=>{const data=event.data;if(event.source!==parent||data?.nonce!==nonce||data.channel!=='workbench-character-frame-result')return;const request=pending.get(data.requestId);if(request){pending.delete(data.requestId);data.error?request.reject(new Error(data.error)):request.resolve(data.value);}});for(const action of ['getVariables','getMvuData','getChatMessages','replaceVariables','updateVariables','createChatMessages'])window[action]=payload=>window.characterBridge(action,payload);})();`;
    const documentHTML=`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'"><style>body{font:14px 'Segoe UI','Microsoft YaHei UI',sans-serif;color:${document.documentElement.dataset.theme==='dark'?'#eceafa':'#343866'};margin:14px}button,input{font:inherit}</style><script>${bridge}<\/script></head><body>${html}</body></html>`;
    const result=await request('frame',{html:documentHTML});if(closed)return;
    frame.src=result.url;const record={frame,nonce,variables:clone(variables||{}),messages:[],scope,revision:view.state?.revision,sharedRevision:view.state?.sharedRevision};previewFrames.push(record);target.append(frame);
    const apply=document.createElement('button');apply.type='button';apply.className='button small';apply.dataset.lifeApplyFrame=nonce;apply.textContent='应用状态栏变量';target.append(apply);
  }
  window.addEventListener('message',event=>{
    const data=event.data,record=previewFrames.find(item=>event.source===item.frame.contentWindow&&data?.nonce===item.nonce);if(!record||data.channel!=='workbench-character-frame'||typeof data.requestId!=='string')return;
    let value,error;try{if(data.action==='getVariables'||data.action==='getMvuData')value=clone(record.variables);else if(data.action==='replaceVariables'||data.action==='updateVariables'){if(!data.payload||typeof data.payload!=='object'||Array.isArray(data.payload))throw new Error('变量必须是对象。');record.variables=data.action==='replaceVariables'?clone(data.payload):{...record.variables,...clone(data.payload)};value=clone(record.variables);}else if(data.action==='getChatMessages')value=clone(record.messages);else if(data.action==='createChatMessages'){record.messages.push(...array(data.payload));value=clone(record.messages);}else throw new Error('此 API 尚未开放。');}catch(cause){error=cause.message;}record.frame.contentWindow.postMessage({channel:'workbench-character-frame-result',nonce:record.nonce,requestId:data.requestId,value,error},'*');
  },{signal});
  find('[data-life-form]').addEventListener('input',()=>{stash();feedback('未保存的修改');},{signal});
  find('[data-life-form]').addEventListener('change',event=>{stash();if(section==='tools'&&event.target.name==='kind'){draw();if(read().kind==='drawing')void loadDrawingOptions({generateSchema:read().inputSchema==='{}'});}else if(section==='tools'&&event.target.name==='workflowId')void loadDrawingOptions({generateSchema:true});},{signal});
  find('[data-life-form]').addEventListener('submit',event=>{event.preventDefault();void save();},{signal});
  dialog.addEventListener('focusin',event=>{const control=event.target.closest('[data-life-help]');if(control)showLocalHelp(control);else hideLocalHelp();},{signal});
  dialog.addEventListener('pointerover',event=>{const control=event.target.closest('[data-life-help]');if(control)showLocalHelp(control);},{signal});
  dialog.addEventListener('pointerout',event=>{if(event.target.closest('[data-life-help]')&&document.activeElement!==helpTrigger)hideLocalHelp();},{signal});
  dialog.addEventListener('click',event=>{
    const node=event.target.closest('button');if(!node)return;
    if(node.hasAttribute('data-life-help')){showLocalHelp(node);return;}
    if(node.hasAttribute('data-life-get-mode')){const id='character-'+node.dataset.lifeGetMode;cleanup();ctx.navigate(ctx.state.modules.find(item=>item.id===id)?.enabled?'module/'+id:'catalog');return;}
    if(node.hasAttribute('data-life-enable')){if(busy||!view)return;void run(node,async()=>{await request('settings',{enabled:true});await reload();});return;}
    if(node.hasAttribute('data-life-mode')){if(busy||!view||forceLite||view.capabilities?.[node.dataset.lifeMode]===false||node.dataset.lifeMode===view.settings.mode)return;stash();void run(node,async()=>{await request('settings',{mode:node.dataset.lifeMode});await reload();});}
    else if(node.hasAttribute('data-life-add-rule')){if(busy)return;const rules=editedRules();if(rules.length>=32){feedback('最多设置 32 条规则。',true);return;}replaceRuleDraft([...rules,{id:crypto.randomUUID(),name:'新规则',enabled:true,environment:'any',field:'energy',operator:'lte',value:30,choice:'brief',instruction:'根据当前精力简短回应。'}]);}
    else if(node.hasAttribute('data-life-remove-rule')){if(!busy)replaceRuleDraft(editedRules().filter((_,index)=>index!==Number(node.dataset.lifeRemoveRule)));}
    else if(node.hasAttribute('data-life-save-decision')){stash();void run(node,async()=>{await request('settings',{decision:{enabled:read()['decision.enabled'],rules:editedRules()}});await reload();});}
    else if(node.hasAttribute('data-life-add-variable-rule')){if(busy)return;const rules=editedVariableRules();if(rules.length>=32){feedback('最多设置 32 条变量规则。',true);return;}replaceVariableDraft([...rules,{id:crypto.randomUUID(),name:'被安慰后心情好一点',enabled:true,path:'moodValue',type:'number',initial:50,min:0,max:100,maxDelta:5,trigger:'semantic',environment:'any',conditionPath:'moodValue',operator:'gte',threshold:0,event:'对方明确安慰或鼓励了角色',operation:'add',value:3}]);}
    else if(node.hasAttribute('data-life-remove-variable-rule')){if(!busy)replaceVariableDraft(editedVariableRules().filter((_,index)=>index!==Number(node.dataset.lifeRemoveVariableRule)));}
    else if(node.hasAttribute('data-life-variable-move')){if(busy)return;const rules=editedVariableRules(),index=Number(node.dataset.lifeVariableMove),next=index+Number(node.dataset.delta);if(next>=0&&next<rules.length){[rules[index],rules[next]]=[rules[next],rules[index]];replaceVariableDraft(rules);}}
    else if(node.hasAttribute('data-life-save-variable-rules')){stash();void run(node,async()=>{await request('settings',{variableUpdates:{enabled:read()['variableUpdates.enabled'],rules:editedVariableRules(true)}});await reload();});}
    else if(node.hasAttribute('data-life-tab')){if(busy||node.hidden)return;stash();section=node.dataset.lifeTab;editingId='';feedback();draw();}
    else if(node.hasAttribute('data-life-retry'))void load();
    else if(node.hasAttribute('data-life-drawing-refresh'))void loadDrawingOptions({refresh:true});
    else if(node.hasAttribute('data-life-new')){resetDraft();draw();}
    else if(node.hasAttribute('data-life-order-move')){
      const order=jsonValue(read().promptOrder,'提示词顺序','array'),index=Number(node.dataset.lifeOrderMove),next=index+Number(node.dataset.delta);if(next>=0&&next<order.length){[order[index],order[next]]=[order[next],order[index]];edit({promptOrder:json(order)},editingId);find('[name="promptOrder"]').closest('details').open=true;feedback('未保存的修改');}
    }
    else if(node.hasAttribute('data-life-load-script')){
      const raw=view.character.raw,data=raw.data||raw,item=array(data.extensions?.tavern_helper?.scripts).find(item=>item.id===node.dataset.lifeLoadScript);
      if(item)edit({scriptId:item.id,scriptName:item.name||'',scriptCode:item.content,scriptEnabled:item.enabled!==false},editingId);
    }
    else if(node.hasAttribute('data-life-new-script'))edit({scriptId:'',scriptName:'',scriptCode:'',scriptEnabled:true},editingId);
    else if(node.hasAttribute('data-life-save-card-script'))void run(node,async()=>{
      const v=read();if(!v.scriptName.trim()||!v.scriptCode.trim())throw new Error('请填写脚本名称与代码。');
      const raw=clone(view.character.raw),data=raw.data||raw,extensions=jsonValue(v.extensions,'角色扩展','object');extensions.tavern_helper??={};const scripts=extensions.tavern_helper.scripts??=[];
      if(!Array.isArray(scripts))throw new Error('当前脚本库不是数组，请在扩展字段中整理后保存。');
      const id=v.scriptId||crypto.randomUUID(),index=scripts.findIndex(item=>item.id===id),item={...(index>=0?scripts[index]:{}),id,name:v.scriptName,content:v.scriptCode,enabled:v.scriptEnabled};
      if(index>=0)scripts[index]=item;else scripts.push(item);data.extensions=extensions;
      await request('profile',{raw,name:view.character.name,description:view.character.description,revision:view.character.revision});
      edit({extensions:json(extensions),scriptId:id},editingId);await reload();await ctx.refresh();
    });
    else if(node.hasAttribute('data-life-edit')){const item=view.memories.find(item=>item.id===node.dataset.lifeEdit);edit({...item,entities:json(item.entities||[]),relations:json(item.relations||[]),expiresAt:item.expiresAt?.slice(0,16)||''},item.id);}
    else if(node.hasAttribute('data-life-tool')){const item=view.tools.find(item=>item.id===node.dataset.lifeTool);edit({...item,headers:json(item.headers),inputSchema:json(item.inputSchema)},item.id);}
    else if(node.hasAttribute('data-life-world-entry')){
      const index=Number(node.dataset.lifeWorldEntry),item=array(view.settings.runtime.worldbooks).flatMap(book=>array(book.entries||book))[index],extra=item.extensions||{};
      edit({entryName:item.comment||item.name||'',keys:array(item.keys||item.key).join(', '),secondary_keys:array(item.secondary_keys||item.keysecondary).join(', '),content:item.content||'',constant:!!item.constant,enabled:item.enabled!==false,selective:!!item.selective,position:item.position===4?'depth':item.position||'before_char',depth:extra.depth??item.depth??4,probability:extra.probability??item.probability??100,recursive:!(extra.excludeRecursion??item.excludeRecursion??false),secondaryLogic:extra.selectiveLogic??item.selectiveLogic??0,scanDepth:extra.scan_depth??extra.scanDepth??item.scanDepth??2,insertionOrder:item.insertion_order??item.order??100},String(index));
    }
    else if(node.hasAttribute('data-life-pin')||node.hasAttribute('data-life-archive')){const id=node.dataset.lifePin||node.dataset.lifeArchive,item=view.memories.find(item=>item.id===id);void run(node,async()=>{await request('memories',{...safeItem(item),...(node.hasAttribute('data-life-pin')?{pinned:!item.pinned}:{status:item.status==='archived'?'active':'archived'})});stash();await reload();});}
    else if(node.hasAttribute('data-life-delete'))void remove(node.dataset.lifeDelete,node.dataset.id);
    else if(node.hasAttribute('data-life-recall'))void run(node,async()=>{const result=await request('recall',{moduleId,...(conversationId?{conversationId}:{}),text:read().recall});find('[data-life-recall-result]').innerHTML=array(result.memories).map(item=>`<p>${e(item.content)}</p>`).join('')||'没有找到相关记忆。';});
    else if(node.hasAttribute('data-life-save-memory-settings'))void run(node,async()=>{await request('settings',settingsPatch(read(),['memory']));stash();await reload();});
    else if(node.hasAttribute('data-life-save-expression'))void run(node,async()=>{const v=read();if(!v.expressionContent.trim())throw new Error('请填写表达习惯。');await request('expressions',{...(v.expressionId?{id:v.expressionId}:{}),content:v.expressionContent,sourceQuote:v.expressionSource,scope:v.scope||scope,enabled:v.expressionEnabled});edit({expressionContent:'',expressionSource:'',expressionId:''},editingId);await reload();});
    else if(node.hasAttribute('data-life-expression-edit')){const item=view.expressions.find(item=>item.id===node.dataset.lifeExpressionEdit);edit({expressionContent:item.content,expressionSource:item.sourceQuote||'',expressionId:item.id,expressionEnabled:item.enabled,scope:item.scope},editingId);find('[name="expressionContent"]').focus();}
    else if(node.hasAttribute('data-life-expression-toggle'))void run(node,async()=>{const item=view.expressions.find(item=>item.id===node.dataset.lifeExpressionToggle);await request('expressions',{...safeItem(item),enabled:!item.enabled});stash();await reload();});
    else if(node.hasAttribute('data-life-diary'))void run(node,async()=>{const v=read();if(!v.diary.trim())throw new Error('日记还没有内容。');await request('diary',{scope,content:v.diary,mood:v.diaryMood});edit({diary:''},editingId);await reload();});
    else if(node.hasAttribute('data-life-save-media'))void run(node,async()=>{const v=read(),patch=settingsPatch(v,['media']);patch.media.memes=jsonValue(v.memes,'表情包素材','array');patch.media.expressionMap=jsonValue(v.expressionMap,'形象动作映射','object');await request('settings',patch);stash();await reload();});
    else if(node.hasAttribute('data-life-add-meme')){
      try{const v=read();if(!v.memeName.trim()||!v.memeUrl.trim())throw new Error('请填写素材名称与图片地址。');const memes=jsonValue(v.memes,'表情包素材','array');memes.push({id:crypto.randomUUID(),name:v.memeName,url:v.memeUrl,tags:list(v.memeTags)});edit({memes:json(memes),memeName:'',memeUrl:'',memeTags:''},editingId);feedback('已加入草稿，点击「保存媒体设置」生效。');}catch(error){feedback(error.message,true);}
    }
    else if(node.hasAttribute('data-life-add-expression-map')){
      try{const v=read();if(!v.expressionName.trim()||!v.expressionAction.trim())throw new Error('请填写情绪与动作名称。');const map=jsonValue(v.expressionMap,'形象动作映射','object');if(['__proto__','constructor','prototype'].includes(v.expressionName))throw new Error('请换一个情绪名称。');map[v.expressionName]=v.expressionAction;edit({expressionMap:json(map),expressionName:'',expressionAction:''},editingId);feedback('已加入草稿，点击「保存媒体设置」生效。');}catch(error){feedback(error.message,true);}
    }
    else if(node.hasAttribute('data-life-run-script'))void run(node,async()=>{
      const code=read().scriptCode;if(!code.trim())throw new Error('请先填写脚本代码。');stash();scriptResult=await request('scripts/preview',{code,scope,messages:[]});
      const target=find('[data-life-script-result]');target.innerHTML=`<pre class="life-code">${e(json(scriptResult))}</pre>`;
      for(const item of array(scriptResult.html))await mountPreviewFrame(target,typeof item==='string'?item:item.html,scriptResult.variables??view.state?.variables);
      find('[data-life-apply-script]').disabled=!scriptResult.variables;
    });
    else if(node.hasAttribute('data-life-apply-script'))void run(node,async()=>{
      if(!scriptResult?.variables)throw new Error('请先成功运行脚本预演。');await request('state',{scope,revision:view.state?.revision,state:{variables:scriptResult.variables}});view=await request();feedback('预演变量已保存');
    });
    else if(node.hasAttribute('data-life-apply-frame'))void run(node,async()=>{
      const record=previewFrames.find(item=>item.nonce===node.dataset.lifeApplyFrame);if(!record)throw new Error('此状态栏预演已失效，请重新预览。');
      await request('state',{scope:record.scope,revision:record.revision,sharedRevision:record.sharedRevision,state:{variables:record.variables}});view=await request();record.revision=view.state?.revision;record.sharedRevision=view.state?.sharedRevision;
    });
    else if(node.hasAttribute('data-life-render-html'))void run(node,async()=>{
      const html=read().htmlCode;if(!html.trim())throw new Error('请先填写 HTML。');stash();const target=find('[data-life-html-result]');target.replaceChildren();await mountPreviewFrame(target,html);
    });
    else if(node.hasAttribute('data-life-current-display'))void run(node,async()=>{
      const target=find('[data-life-html-result]');target.replaceChildren();for(const item of array(view.display?.html))await mountPreviewFrame(target,typeof item==='string'?item:item.html);
    });
    else if(node.hasAttribute('data-life-action'))void run(node,async()=>{await request('actions',{id:node.dataset.id,operation:node.dataset.lifeAction});await reload();});
    else if(node.hasAttribute('data-life-preview'))void preview(false);
    else if(node.hasAttribute('data-life-simulate'))void preview(true);
    else if(node.hasAttribute('data-life-cancel'))requestController?.abort();
    else if(node.hasAttribute('data-life-apply-raw'))void run(node,async()=>{const raw=jsonValue(read().raw,'原始角色卡','object'),data=raw.data||raw;if(!data.name?.trim())throw new Error('原始资料需要 name 字段。');await request('profile',{raw,name:data.name,description:data.description||'',revision:view.character.revision});resetDraft();await reload();await ctx.refresh();});
    else if(node.hasAttribute('data-life-apply-books'))void run(node,async()=>{await request('settings',{runtime:{worldbooks:jsonValue(read().worldbooks,'完整世界书','array'),worldbookBudgetChars:Number(read()['runtime.worldbookBudgetChars'])}});resetDraft();await reload();});
  },{signal});
  void load();return cleanup;
}

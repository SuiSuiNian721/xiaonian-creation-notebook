import {escape as e,icon} from '../components.js';
import {openCharacterLife} from '../character-life.js';
import {packageHeading,mountPackageInstallation} from './optional-package.js';

export async function mount(root,ctx){
  const installation=await ctx.api('/api/modules/companion-lite/resources');
  if(ctx.signal.aborted)return;
  if(!installation.prerequisitesReady)return mountPackageInstallation(root,ctx,'companion-lite');
  let state=await ctx.api('/api/modules/companion-lite/state'),sending=false;
  if(ctx.signal.aborted)return;
  const character=ctx.characters.getSelected(),draftKey='companion-lite:message:'+(character?.id||'none');
  packageHeading(root,ctx,'companion-lite');
  root.insertAdjacentHTML('beforeend',`<div class="companion-toolbar"><h2>${e(character?.name||'选择角色后开始聊天')}</h2><div class="companion-actions"><button type="button" class="button small" data-lite-life ${character?'':'disabled'}>${icon('person')}人设与记忆</button><button type="button" class="button small" data-lite-immerse>${icon('expand')}沉浸模式</button></div></div><section class="panel glass lite-chat" aria-label="陪伴聊天"><div class="lite-messages" data-lite-messages role="log" aria-label="对话记录" aria-live="polite"></div><form data-lite-form><label class="sr-only" for="lite-message">想说的话</label><textarea id="lite-message" name="message" rows="3" maxlength="12000" placeholder="想说些什么…" ${character?'':'disabled'}>${e(ctx.drafts.read(draftKey,{text:''}).text)}</textarea><div class="form-actions"><p class="form-feedback" data-lite-feedback role="status"></p><button type="submit" class="button primary" data-lite-send ${character?'':'disabled'}>发送 ${icon('arrow')}</button></div></form></section>`);
  const input=root.querySelector('#lite-message'),feedback=root.querySelector('[data-lite-feedback]'),send=root.querySelector('[data-lite-send]');
  function draw(){
    root.querySelector('[data-lite-messages]').innerHTML=(state.messages||[]).map(message=>`<article class="lite-message ${message.role==='user'?'from-user':'from-character'}"><strong>${message.role==='user'?'我':e(character?.name||'角色')}</strong><p>${e(message.content??message.text??'')}</p></article>`).join('')||`<div class="quiet-empty"><p>${character?'说声你好，开始这段对话。':'在右上角选择角色，或前往「角色资料」导入。'}</p></div>`;
    const log=root.querySelector('[data-lite-messages]');log.scrollTop=log.scrollHeight;
  }
  const saveDraft=()=>ctx.drafts.write(draftKey,{text:input.value});
  input.addEventListener('input',saveDraft,{signal:ctx.signal});
  root.querySelector('[data-lite-life]').addEventListener('click',event=>openCharacterLife(ctx,{moduleId:'companion-lite',conversationId:state.conversationId||'default',trigger:event.currentTarget}),{signal:ctx.signal});
  root.querySelector('[data-lite-immerse]').addEventListener('click',()=>void ctx.immersion.enter('companion-lite'),{signal:ctx.signal});
  root.querySelector('[data-lite-form]').addEventListener('submit',async event=>{
    event.preventDefault();if(sending||!input.value.trim()||!character)return;
    sending=true;send.disabled=true;input.disabled=true;feedback.className='form-feedback';feedback.textContent='正在回复…';
    const text=input.value;saveDraft();
    try{
      const result=await ctx.api('/api/modules/companion-lite/chat',{method:'POST',body:{text,...(state.conversationId?{conversationId:state.conversationId}:{})},timeoutMs:185000,signal:ctx.signal});
      if(ctx.signal.aborted)return;
      state={...state,...result};input.value='';ctx.drafts.commit(draftKey,{text});feedback.textContent=result.observationError||'';draw();
    }catch(error){if(!ctx.signal.aborted){feedback.className='form-feedback error';feedback.textContent=error.message;}}
    finally{sending=false;if(!ctx.signal.aborted){send.disabled=false;input.disabled=false;input.focus();}}
  },{signal:ctx.signal});
  input.addEventListener('keydown',event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&!event.isComposing){event.preventDefault();root.querySelector('[data-lite-form]').requestSubmit();}},{signal:ctx.signal});
  draw();
}

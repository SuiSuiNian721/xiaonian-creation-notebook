import { randomUUID } from 'node:crypto';
import { WorkbenchError, fields, text } from './contracts.mjs';

export class LiteCompanion {
  constructor({store,sharedAI,life,packages}){this.store=store;this.ai=sharedAI;this.life=life;this.packages=packages;this.active=new Map();this.closed=false;}
  character(){const state=this.store.state();return state.characters.find(c=>c.id===state.selectedCharacterId)??null;}
  conversation(value='default'){return text(value,'会话标识',240);}
  history(id,conversationId){return this.life.data.list(id,'lite-chat').filter(m=>m.scope===`companion-lite:${conversationId}`).reverse().slice(-100);}
  state(conversation='default'){
    const conversationId=this.conversation(conversation),character=this.character();
    return {character:character?{id:character.id,name:character.name}:null,conversationId,ready:!this.closed&&this.packages.ready('companion-lite'),effectiveMode:'lite',messages:character?this.history(character.id,conversationId):[]};
  }
  check(character,revision,signal){
    if(this.closed||signal?.aborted)throw new WorkbenchError(409,'精简陪伴请求已取消。');
    this.packages.require('companion-lite');
    const current=this.character();
    if(current?.id!==character.id||current.revision!==character.revision||this.life.configRevision(character.id)!==revision)throw new WorkbenchError(409,'角色或设置已改变，请重新发送。');
  }
  async chat(value,signal){
    fields(value,['text','conversationId']);this.packages.require('companion-lite');
    const input=text(value.text,'聊天内容',16000),conversationId=this.conversation(value.conversationId),character=this.character();
    if(!character)throw new WorkbenchError(409,'请先选择一个角色。');
    const key=character.id+':'+conversationId;if(this.active.has(key))throw new WorkbenchError(409,'请等待当前回复完成。');
    const controller=new AbortController(),cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
    this.active.set(key,controller);
    const revision=this.life.configRevision(character.id),sourceId=randomUUID(),scope=`companion-lite:${conversationId}`;
    const args={character,moduleId:'companion-lite',conversationId,sourceId,userId:'owner',userName:'对话者',signal:controller.signal};
    try{
      this.check(character,revision,controller.signal);
      const history=this.history(character.id,conversationId).slice(-40).map(({role,content})=>({role,content}));history.push({role:'user',content:input});
      const context=await this.life.context({...args,latestInput:input,history});
      this.check(character,revision,controller.signal);
      const policy=this.packages.policy('companion-lite');
      if(policy?.forcedMode!=='lite')throw new WorkbenchError(409,'精简陪伴策略未通过校验。');
      const result=await this.ai.complete([{role:'system',content:policy.prompt},...context.messages],{moduleId:'companion-lite',policy:'chat-only',signal:controller.signal});
      this.check(character,revision,controller.signal);
      const output=await this.life.processOutput({...args,context,text:typeof result==='string'?result:result.text});
      this.check(character,revision,controller.signal);
      const reply=text(output.text,'角色回复',100000);
      this.life.data.transaction(()=>{
        this.life.data.put(character.id,'lite-chat',{id:sourceId,scope,role:'user',content:input});
        this.life.data.put(character.id,'lite-chat',{id:sourceId+':reply',scope,role:'assistant',content:reply});
      });
      let observationError;
      try{await this.life.observe({...args,input,reply,turnId:output.turnId});}catch{observationError='回复已保存，记忆整理未完成。';}
      return {...this.state(conversationId),reply,...(observationError?{observationError}:{})};
    }finally{signal?.removeEventListener('abort',cancel);this.active.delete(key);}
  }
  cancel(){for(const controller of this.active.values())controller.abort();}
  close(){this.closed=true;this.cancel();}
}

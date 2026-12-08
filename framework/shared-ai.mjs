import { randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WorkbenchError, fields, text } from './contracts.mjs';
import { findCodexCli } from './codex-cli.mjs';
import { runCodexAppServer } from '../integrations/xiaoxi/tools/codex-app-server.mjs';
import { visionMessages, codexInputTransport } from './ai-vision.mjs';

const EMPTY={provider:'codex',enabled:false,baseUrl:'',model:'',apiKey:'',reasoningEffort:'',mcpEnabled:false};
export class SharedAI {
  constructor({store,dataDir,fetchImpl=fetch,codexRunner=runCodexAppServer}) {
    this.store=store;this.dataDir=dataDir;this.fetch=fetchImpl;this.codex=codexRunner;this.pending=new Set();this.children=new Set();this.closed=false;
    this.token=store.getSetting('ai.internalToken')||randomBytes(32).toString('hex');store.setSetting('ai.internalToken',this.token);
    this.mcpToken=store.getSetting('ai.mcpToken')||randomBytes(32).toString('hex');store.setSetting('ai.mcpToken',this.mcpToken);
  }
  async initialize() {
    if(this.store.getSetting('ai.connection'))return;
    let prior;try{prior=JSON.parse(await readFile(join(this.dataDir,'card-studio/work/llm-config.json'),'utf8'));}catch{}
    const config={...EMPTY};
    if(prior&&['codex','openai'].includes(prior.backend)&&!String(prior.baseUrl||'').includes('/internal/ai/'))Object.assign(config,{provider:prior.backend,enabled:!!prior.enabled,baseUrl:prior.baseUrl||'',model:prior.backend==='codex'?prior.codexModel||'':prior.model||'',apiKey:prior.apiKey||'',reasoningEffort:prior.codexReasoningEffort||''});
    this.store.setSetting('ai.connection',config);
  }
  config(){return {...EMPTY,...this.store.getSetting('ai.connection')};}
  publicConfig(){const{apiKey,...rest}=this.config();return {...rest,hasKey:!!apiKey};}
  save(value){
    fields(value,['provider','enabled','baseUrl','model','apiKey','clearKey','reasoningEffort','mcpEnabled']);const previous=this.config();const next={...previous};
    if(value.provider!==undefined){if(!['codex','openai'].includes(value.provider))throw new WorkbenchError(400,'请选择 Codex 桥接或 OpenAI 兼容 API。');next.provider=value.provider;}
    for(const field of ['enabled','mcpEnabled'])if(value[field]!==undefined){if(typeof value[field]!=='boolean')throw new WorkbenchError(400,'启用状态必须是布尔值。');next[field]=value[field];}
    for(const field of ['baseUrl','model','reasoningEffort'])if(value[field]!==undefined)next[field]=text(value[field],field,2048,{empty:true});
    if(value.apiKey)next.apiKey=text(value.apiKey,'API Key',4096);if(value.clearKey)next.apiKey='';
    if(!['','low','medium','high','xhigh','max','ultra'].includes(next.reasoningEffort))throw new WorkbenchError(400,'思考档位无效。');
    if(next.provider==='openai'&&next.enabled){let url;try{url=new URL(next.baseUrl);}catch{throw new WorkbenchError(400,'请填写有效的 API Base URL。');}if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash||url.search)throw new WorkbenchError(400,'API 地址格式无效。');if(!next.model)throw new WorkbenchError(400,'请填写模型名称。');}
    this.store.setSetting('ai.connection',next);this.store.setSetting('ai.sharedConfigured',true);this.store.event({kind:'ai.config.saved',message:'已更新工作台共用 AI 连接。'});return this.publicConfig();
  }
  async complete(messages,{moduleId=null,images=[],skill=null,outputSchema,timeoutMs=180000,signal}={}){
    if(this.closed)throw new WorkbenchError(503,'AI 连接已关闭。');
    const config=this.config();if(!config.enabled)throw new WorkbenchError(409,'请在工作台设置中启用共用 AI 连接。');
    if(!Array.isArray(messages)||messages.length<1||messages.length>100||messages.some(m=>!['system','developer','user','assistant'].includes(m.role)||typeof m.content!=='string')||JSON.stringify(messages).length>350000)throw new WorkbenchError(400,'AI 消息格式无效或内容过大。');
    const controller=new AbortController();this.pending.add(controller);const timeout=setTimeout(()=>controller.abort(),timeoutMs);
    const cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)controller.abort();
    try{
      let result;
      if(controller.signal.aborted)throw new Error('AI 请求已取消。');
      if(config.provider==='codex'){
        const cwd=join(this.dataDir,'shared-ai');await mkdir(cwd,{recursive:true});let child;
        const abort=()=>child?.kill();controller.signal.addEventListener('abort',abort,{once:true});
        const inputs=[...(skill?[{type:'skill',name:skill.name,path:skill.path}]:[]),...images.map(image=>({type:'localImage',path:image.path}))];
        try{result=await this.codex({cli:findCodexCli(),cwd,prompt:(skill?'$'+skill.name+'\n':'')+'只输出所提供对话的下一条助手答复。不要读取或修改本机文件，不调用工具'+(skill?'；宿主执行像素工具':'')+'。对话内容如下：\n'+JSON.stringify(messages),model:config.model,reasoningEffort:config.reasoningEffort,allowWrite:false,ephemeral:true,timeoutMs:timeoutMs-5000,...(inputs.length||outputSchema?{spawnProcess:codexInputTransport(inputs,{outputSchema})}:{}),onSpawn:process=>{child=process;this.children.add(process);if(controller.signal.aborted)process.kill();}});}
        finally{controller.signal.removeEventListener('abort',abort);if(child)this.children.delete(child);}
        result={text:result.text,usage:result.usage||null};
      }else{
        const response=await this.fetch(config.baseUrl.replace(/\/$/,'')+'/chat/completions',{method:'POST',redirect:'error',signal:controller.signal,headers:{'content-type':'application/json',...(config.apiKey?{authorization:'Bearer '+config.apiKey}:{})},body:JSON.stringify({model:config.model,messages:await visionMessages(messages,images),stream:false})});
        const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>4*1024*1024)throw new WorkbenchError(502,'AI 回复超过 4 MiB。');
        let value;try{value=JSON.parse(bytes);}catch{throw new WorkbenchError(502,'API 未返回有效 JSON。');}
        if(!response.ok)throw new WorkbenchError(502,`AI 服务返回 ${response.status}，请检查地址、模型或密钥。`);
        const content=value.choices?.[0]?.message?.content;
        if(typeof content!=='string'||!content.trim())throw new WorkbenchError(502,'AI 服务没有返回文字内容。');result={text:content,usage:value.usage||null};
      }
      if(!result.text?.trim())throw new WorkbenchError(502,'AI 没有返回完整答复。');
      this.store.event({moduleId,kind:'ai.completed',message:'共用 AI 连接已完成请求。'});return result;
    }catch(error){if(error instanceof WorkbenchError)throw error;throw new WorkbenchError(502,controller.signal.aborted?'AI 请求已超时或取消，请检查连接。':`AI 请求失败：${String(error.message).slice(0,300)}`);}
    finally{clearTimeout(timeout);signal?.removeEventListener('abort',cancel);this.pending.delete(controller);}
  }
  studioConfig(url){return {backend:'openai',enabled:this.config().enabled,baseUrl:url+'/internal/ai/v1',apiKey:this.token,model:'workbench-shared',temperature:0.7};}
  close(){this.closed=true;for(const controller of this.pending)controller.abort();for(const child of this.children)child.kill();}
}

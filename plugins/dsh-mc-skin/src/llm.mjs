import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {SkinError} from '../../../modules/mc-skin/contracts.mjs';

export async function modelCatalog(llm) {
  const models=[],errors=[];
  for(const provider of llm.listProviders()) {
    try {
      for(const model of await llm.listModels(provider.id))models.push({
        provider:provider.id,providerName:provider.name,id:model.id,name:model.name,
        vision:model.inputModalities?.includes('image')===true,
      });
    } catch { errors.push({provider:provider.id,message:'暂时无法读取此提供方的模型，请检查 DSH 模型设置。'}); }
  }
  return {models,errors};
}

export function createDshCompletion({llm,attachments}) {
  return async(messages,{modelSelection,images=[],signal,timeoutMs=300000}={})=>{
    if(!modelSelection?.provider||!modelSelection?.model)throw new SkinError(409,'请先在接入配置中选择 DSH 已配置的模型。');
    const controller=new AbortController();
    const stop=()=>controller.abort();signal?.addEventListener('abort',stop,{once:true});
    if(signal?.aborted)stop();
    const timer=setTimeout(stop,timeoutMs);timer.unref?.();
    const check=()=>{if(controller.signal.aborted)throw new SkinError(409,signal?.aborted?'皮肤制作已取消。':'模型请求超时，请重试或更换模型。');};
    try {
      check();
      if(images.length){
        const info=await llm.resolveModelInfo(modelSelection.provider,modelSelection.model,controller.signal);check();
        if(!info.inputModalities?.includes('image'))throw new SkinError(409,'所选 DSH 模型未声明图片能力，请选择支持视觉的模型后使用参考图或原皮肤。');
        if(!attachments)throw new SkinError(409,'DSH 图片附件服务不可用，无法发送参考图。');
      }
      const content=messages.filter(message=>message.role!=='system').map(message=>({type:'text',text:String(message.content)}));
      for(const image of images){
        check();const data=await readFile(image.path);check();
        if(data.length>8*1024*1024)throw new SkinError(400,'参考图不能超过 8 MiB。');
        const attachment=await attachments.saveImage({data,mediaType:image.mime,name:basename(image.path)});check();
        content.push({type:'image',attachment});
      }
      let text='',usage=null,finish;
      const options={...modelSelection,system:messages.filter(message=>message.role==='system').map(message=>message.content).join('\n\n'),messages:[{role:'user',content}],signal:controller.signal};
      for await(const chunk of llm.stream(options)){
        check();
        if(chunk.type==='text-delta'){
          text+=chunk.text;
          if(text.length>300000){controller.abort();throw new SkinError(502,'模型返回的像素方案过大，请简化要求后重试。');}
        }
        if(chunk.type==='usage')usage=chunk.usage;
        if(chunk.type==='finish')finish=chunk.reason;
      }
      check();
      if(finish?.kind==='max-tokens')throw new SkinError(502,'模型输出被长度限制截断，请在 DSH 中提高输出上限或更换模型。');
      if(finish?.kind==='aborted')throw new SkinError(409,'模型请求已取消。');
      if(finish?.kind!=='stop'||!text.trim())throw new SkinError(502,'模型请求失败或未返回完整文本，请检查 DSH 模型连接后重试。');
      return {text,usage};
    } catch(error) {
      if(error instanceof SkinError)throw error;
      check();
      throw new SkinError(502,'模型请求失败，请检查 DSH 中的模型配置、余额和连接后重试。');
    } finally {clearTimeout(timer);signal?.removeEventListener('abort',stop);}
  };
}

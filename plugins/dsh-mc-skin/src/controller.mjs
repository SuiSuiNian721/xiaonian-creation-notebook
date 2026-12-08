import {lstat} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {SkinError,fields,identifier} from '../../../modules/mc-skin/contracts.mjs';
import {localSkinDirectory} from '../../../modules/mc-skin/runtime.mjs';
import {modelCatalog} from './llm.mjs';

const OUTPUTS=new Set(['skin.png','layers.png','manifest.json','preview.html']);
const ACTIONS=new Set(['state','saveConfig','check','upload','importConfigured','submit','job','cancel','approve','readFile','readUpload']);

export class SkinController {
  constructor({service,configStore,llm}){
    this.service=service;this.configStore=configStore;this.llm=llm;
    this.closed=false;this.pending=new Set();this.shutdown=new AbortController();this.submitting=0;this.saving=0;
  }
  ensureOpen(){if(this.closed)throw new SkinError(409,'皮肤插件正在关闭，请稍后重新打开。');}
  stop(){this.closed=true;this.shutdown.abort();}
  async drain(){await Promise.allSettled([...this.pending]);}
  dispatch(action,value={},signal){
    let operation;
    try{
      this.ensureOpen();
      if(!ACTIONS.has(action))throw new SkinError(400,'不支持这个皮肤操作。');
      if(signal?.aborted)throw new SkinError(409,'请求已取消。');
      operation=Promise.resolve(this.run(action,value,signal));
    }catch(error){return Promise.reject(error);}
    this.pending.add(operation);operation.then(()=>this.pending.delete(operation),()=>this.pending.delete(operation));return operation;
  }
  async catalog(signal){
    // A provider may ignore cancellation; shutdown must still release this caller.
    signal=signal?AbortSignal.any([signal,this.shutdown.signal]):this.shutdown.signal;
    const request=modelCatalog(this.llm);
    let remove=()=>{};
    const interrupted=new Promise((_,reject)=>{
      const abort=()=>reject(new SkinError(409,this.closed?'皮肤插件正在关闭。':'请求已取消。'));
      signal?.addEventListener('abort',abort,{once:true});remove=()=>signal?.removeEventListener('abort',abort);
      if(signal?.aborted)abort();
    });
    try{const result=await Promise.race([request,interrupted]);this.ensureOpen();return result;}finally{remove();}
  }
  async run(action,value,signal){
    switch(action){
      case 'state':
      case 'check':{
        fields(value,[]);
        const [state,catalog]=await Promise.all([action==='check'?this.service.check():this.service.state(),this.catalog(signal)]);
        this.ensureOpen();return {...state,config:this.configStore.get(),models:catalog.models,modelErrors:catalog.errors};
      }
      case 'saveConfig':{
        if(this.saving)throw new SkinError(409,'接入配置正在保存，请保存完成后再修改。');
        if(this.submitting||this.service.active.size)throw new SkinError(409,'请等待当前皮肤提交或制作完成后再修改接入配置。');
        this.saving++;
        try{
          const previous=this.configStore.get();const saved=await this.configStore.save(value);
          if(previous.pythonPath!==saved.pythonPath){
            await this.service.runtime.checking?.catch(()=>{});
            this.service.runtime.cached=null;
          }
          return saved;
        }finally{this.saving--;}
      }
      case 'upload':return this.service.upload(value);
      case 'importConfigured':return this.service.importConfigured(value);
      case 'submit':{
        if(this.saving)throw new SkinError(409,'接入配置正在保存，请保存完成后再制作。');
        this.submitting++;
        try{
          fields(value,['requestId','name','instruction','model','eyeTemplate','referenceIds','sourceId','parentId','characterId']);
          const config=this.configStore.get();
          if(!config.provider||!config.model)throw new SkinError(409,'请先在接入配置中选择 DSH 已配置的模型。');
          const catalog=await this.catalog(signal);
          if(!catalog.models.some(model=>model.provider===config.provider&&model.id===config.model))throw new SkinError(409,'所选模型当前不可用，请检查 DSH 模型设置后重新选择。');
          this.ensureOpen();
          return await this.service.submit(value);
        }finally{this.submitting--;}
      }
      case 'job':
      case 'cancel':
      case 'approve':
        fields(value,['id']);identifier(value.id);
        return action==='job'?this.service.job(value.id):action==='cancel'?this.service.cancel(value.id):this.service.approve(value.id);
      case 'readFile':{
        fields(value,['id','filename']);identifier(value.id);
        if(!OUTPUTS.has(value.filename))throw new SkinError(404,'找不到这个皮肤产物。');
        const job=this.service.job(value.id);
        if(job.status!=='completed'||!Object.hasOwn(job.files,value.filename))throw new SkinError(404,'找不到这个皮肤产物。');
        await this.checkFile(join(this.service.directory,'jobs',job.id,'output',value.filename),15*1024*1024);
        const file=await this.service.file(value.id,value.filename);this.ensureOpen();
        return this.encode(file,15*1024*1024);
      }
      case 'readUpload':{
        fields(value,['id']);identifier(value.id);
        const upload=this.service.uploadRecord(value.id);
        if(!['.png','.jpg','.webp'].some(ext=>upload.filename===upload.id+ext))throw new SkinError(404,'参考图记录无效。');
        await this.checkFile(join(this.service.directory,'uploads',upload.filename),8*1024*1024);
        const file=await this.service.uploadedImage(value.id);this.ensureOpen();
        return this.encode({...file,filename:upload.name},8*1024*1024);
      }
    }
  }
  async checkFile(path,max){
    await localSkinDirectory(dirname(path));const entry=await lstat(path).catch(()=>null);this.ensureOpen();
    if(!entry?.isFile()||entry.isSymbolicLink())throw new SkinError(404,'找不到可读取的皮肤文件。');
    if(entry.size>max)throw new SkinError(413,'皮肤文件超过大小限制。');
  }
  encode(file,max){
    if(file.bytes.length>max)throw new SkinError(413,'皮肤文件超过大小限制。');
    return {filename:file.filename,mime:file.mime,base64:file.bytes.toString('base64')};
  }
}

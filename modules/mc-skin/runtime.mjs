import { spawn } from 'node:child_process';
import { lstat, mkdir, readdir, readFile } from 'node:fs/promises';
import { isAbsolute, join, parse, resolve, sep } from 'node:path';
import { SkinError } from './contracts.mjs';

export async function localSkinDirectory(value,{create=false}={}){
  if(typeof value!=='string'||!isAbsolute(value)||/^[\\/]{2}/.test(value)||/[\u0000-\u001f]/.test(value))throw new SkinError(400,'皮肤目录需要普通本地磁盘上的绝对路径。');
  const absolute=resolve(value);let current=parse(absolute).root;
  for(const part of absolute.slice(current.length).split(sep).filter(Boolean)){
    current=join(current,part);
    let entry;try{entry=await lstat(current);}catch(error){if(error.code!=='ENOENT'||!create)throw new SkinError(400,'找不到皮肤作品目录。');try{await mkdir(current);}catch(error){if(error.code!=='EEXIST')throw error;}entry=await lstat(current);}
    if(entry.isSymbolicLink()||!entry.isDirectory())throw new SkinError(400,'皮肤目录不能经过链接或普通文件。');
  }
  return absolute;
}

export class SkinRuntime {
  constructor({pythonPath='',getPythonPath=()=>'',directory,skillRoot,adapterPath}){
    if(!isAbsolute(skillRoot||'')||!isAbsolute(adapterPath||''))throw new SkinError(400,'皮肤资源需要明确的本地绝对路径。');
    this.pythonPath=pythonPath;this.getPythonPath=getPythonPath;this.directory=directory;this.skillRoot=skillRoot;this.adapterPath=adapterPath;
    this.children=new Set();this.running=new Set();this.stops=new Map();this.cached=null;this.checking=null;this.closed=false;this.closing=null;
  }
  async candidates(){
    const specified=this.pythonPath||this.getPythonPath()||process.env.AI_FUTURE_SKIN_PYTHON;
    if(specified)return [specified];
    const candidates=['python'];
    if(process.platform==='win32'&&process.env.LOCALAPPDATA){
      for(const base of [join(process.env.LOCALAPPDATA,'Python'),join(process.env.LOCALAPPDATA,'Programs/Python')]){
        try{for(const entry of await readdir(base,{withFileTypes:true}))if(entry.isDirectory())candidates.push(join(base,entry.name,'python.exe'));}catch{}
      }
    }
    return [...new Set(candidates)];
  }
  execute(python,args,{signal,timeoutMs=45000}={}){
    if(this.closed)return Promise.reject(new SkinError(409,'皮肤运行端已关闭。'));
    if(signal?.aborted)return Promise.reject(new Error('皮肤制作已取消。'));
    const promise=new Promise((resolveRun,reject)=>{
      const child=spawn(python,['-B',this.adapterPath,...args],{cwd:this.directory,env:{...process.env,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1'},windowsHide:true,stdio:['ignore','pipe','pipe']});
      this.children.add(child);let output='',errors='',failure=null,forceTimer;
      child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
      // Keep the process tracked until stdio closes, including abort and timeout.
      const stop=error=>{
        if(failure)return;failure=error;child.kill();
        forceTimer=setTimeout(()=>{if(this.children.has(child))child.kill('SIGKILL');},1000);
        forceTimer.unref();
      };
      this.stops.set(child,()=>stop(new SkinError(409,'皮肤运行端已关闭。')));
      const abort=()=>stop(new Error('皮肤制作已取消。'));
      const timer=setTimeout(()=>stop(new Error('像素工具运行超时，请检查 Python 环境。')),timeoutMs);
      signal?.addEventListener('abort',abort,{once:true});
      child.stdout.on('data',chunk=>{if(failure)return;output+=chunk;if(Buffer.byteLength(output)>3*1024*1024)stop(new Error('像素工具输出超过限制。'));});
      child.stderr.on('data',chunk=>{errors=(errors+chunk).slice(-8000);});
      child.on('error',error=>{failure??=Object.assign(new Error(error.code==='ENOENT'?'未找到 Python 解释器，请在接入配置中选择已安装的 Python。':error.message),{code:error.code});});
      child.on('close',code=>{
        clearTimeout(timer);clearTimeout(forceTimer);signal?.removeEventListener('abort',abort);this.children.delete(child);this.stops.delete(child);
        if(failure)return reject(failure);
        if(code!==0){let message=errors.trim()||output.trim()||'皮肤像素工具运行失败。';try{message=JSON.parse(output).error||message;}catch{}return reject(new Error(message.slice(-2000)));}
        try{resolveRun(JSON.parse(output.trim()));}catch{reject(new Error('像素工具没有返回有效的 JSON 检查结果。'));}
      });
    });
    this.running.add(promise);promise.then(()=>this.running.delete(promise),()=>this.running.delete(promise));return promise;
  }
  async check(force=false){
    if(this.closed)throw new SkinError(409,'皮肤运行端已关闭。');
    if(this.checking)return this.checking;if(this.cached&&!force)return this.cached;
    this.checking=(async()=>{
      let last={message:'没有可检查的 Python 解释器。',code:'ENOENT'};
      for(const candidate of await this.candidates())try{const result=await this.execute(candidate,['environment'],{timeoutMs:12000});if(this.closed)throw new SkinError(409,'皮肤运行端已关闭。');if(result.available){this.cached={...result,available:true,missingComponents:[],command:candidate};return this.cached;}last={message:result.error||'适配器返回不可用状态。'};}catch(error){if(this.closed)throw error;if(last.code==='ENOENT'||error.code!=='ENOENT')last=error;}
      if(this.closed)throw new SkinError(409,'皮肤运行端已关闭。');
      const dependency=/No module named ['"]([^'"]+)['"]/.exec(last.message);
      const missingComponents=[];let error;
      if(last.code==='ENOENT'){missingComponents.push({id:'python',name:'Python 解释器'});error='未找到可启动的 Python 解释器。请选择已安装的 Python 3.10+。';}
      else if(dependency){const name=dependency[1],pillow=name==='PIL'||name.startsWith('PIL.');missingComponents.push({id:pillow?'pillow':name,name:pillow?'Pillow 图像库':'Python 依赖包 '+name});error='当前 Python 缺少 '+missingComponents[0].name+'。请在所选 Python 中安装此依赖后重新检查。';}
      else error='MC 皮肤工具检查失败：'+last.message;
      this.cached={available:false,python:'',pillow:'',templates:[],missingComponents,error};return this.cached;
    })().finally(()=>{this.checking=null;});
    return this.checking;
  }
  async run(args,options){const runtime=await this.check();if(!runtime.available)throw new SkinError(409,runtime.error);return this.execute(runtime.command,args,options);}
  close(){
    if(this.closing)return this.closing;
    this.closed=true;
    for(const stop of this.stops.values())stop();
    this.closing=Promise.allSettled([...this.running,...(this.checking?[this.checking]:[])]).then(()=>{});
    return this.closing;
  }
}

export async function skillInstructions(skillRoot){
  const parts=await Promise.all(['SKILL.md','references/character-production.md','references/tools-and-validation.md'].map(file=>readFile(join(skillRoot,file),'utf8')));
  return parts.join('\n\n');
}

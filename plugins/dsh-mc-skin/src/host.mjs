import {randomUUID} from 'node:crypto';
import {mkdir,open,readFile,readdir,lstat,rename,unlink,rmdir} from 'node:fs/promises';
import {dirname,isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {SkinError,fields,text} from '../../../modules/mc-skin/contracts.mjs';
import {SkinRuntime,localSkinDirectory} from '../../../modules/mc-skin/runtime.mjs';
import {SkinService} from '../../../modules/mc-skin/service.mjs';
import {SqliteSkinRepository} from '../../../modules/mc-skin/repository.mjs';
import {SkinController} from './controller.mjs';
import {createDshCompletion} from './llm.mjs';
import {skinRequestHandler} from './transport.mjs';

export const name='ai-future-mc-skin';
export const inject=['connection','llm','attachments'];
const DEFAULT_CONFIG=Object.freeze({provider:'',model:'',pythonPath:'',workspacePath:'',skinPath:''});
const CONFIG_KEYS=Object.keys(DEFAULT_CONFIG);

export function resolveHostPaths({profileDir,dataDir,skillRoot,adapterPath,viewerPath}={}){
  if(!dataDir&&!profileDir)throw new SkinError(400,'DSH profile 资料目录不可用，请在桌面 profile 中加载插件。');
  if(dataDir&&!isAbsolute(dataDir)||profileDir&&!isAbsolute(profileDir))throw new SkinError(400,'插件资料需要绝对路径。');
  const resources=resolve(dirname(fileURLToPath(import.meta.url)),'../integrations');
  return {dataDir:resolve(dataDir||join(profileDir,'data','ai-future-skin')),skillRoot:skillRoot||join(resources,'minecraft-pixel-skin'),adapterPath:adapterPath||join(resources,'minecraft-skin/skin_adapter.py'),viewerPath:viewerPath||join(skillRoot||join(resources,'minecraft-pixel-skin'),'assets/vendor/skinview3d.bundle.js')};
}

function validateConfig(value){
  fields(value,CONFIG_KEYS,'配置');
  const config={...DEFAULT_CONFIG,...value};
  for(const key of CONFIG_KEYS)config[key]=text(config[key],key,key==='provider'||key==='model'?300:2048,{empty:true});
  if(Boolean(config.provider)!==Boolean(config.model))throw new SkinError(400,'提供方与模型需要同时选择。');
  for(const key of ['pythonPath','workspacePath','skinPath'])if(config[key]&&(!isAbsolute(config[key])||/^[\\/]{2}/.test(config[key])||/[\u0000-\u001f]/.test(config[key])))throw new SkinError(400,'配置中的本地文件与目录需要普通磁盘绝对路径。');
  return config;
}

async function configStore(directory){
  const filename=join(directory,'config.json');let current={...DEFAULT_CONFIG},queued=Promise.resolve(),closed=false;
  const info=await lstat(filename).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
  if(info){
    if(!info.isFile()||info.isSymbolicLink()||info.size>32768)throw new SkinError(400,'皮肤配置文件格式或大小无效。');
    try{current=validateConfig(JSON.parse(await readFile(filename,'utf8')));}catch(error){throw error instanceof SkinError?error:new SkinError(400,'皮肤配置不是有效的 JSON，请检查插件资料目录。');}
  }
  return {
    get:()=>({...current}),
    save(value){
      if(closed)return Promise.reject(new SkinError(409,'皮肤配置正在关闭。'));
      let next;try{next=validateConfig(value);}catch(error){return Promise.reject(error);}
      const operation=queued.then(async()=>{
        const temporary=join(directory,`config.${randomUUID()}.tmp`);let handle;
        try{
          handle=await open(temporary,'wx',0o600);await handle.writeFile(JSON.stringify(next,null,2)+'\n','utf8');await handle.sync();await handle.close();handle=null;
          await rename(temporary,filename);current=next;return {...current};
        }finally{await handle?.close();await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
      });
      queued=operation.catch(()=>{});return operation;
    },
    close(){closed=true;return queued;},
  };
}

async function lockDirectory(directory){
  const lock=join(directory,'.host-lock');
  const busy=()=>new SkinError(409,'此皮肤资料目录已被插件占用，请先关闭重复实例；无法确认的旧锁需要确认没有实例运行后再移除 .host-lock 目录。');
  let acquired=false;
  for(let attempt=0;attempt<3&&!acquired;attempt++){
    try{await mkdir(lock);acquired=true;}catch(error){
      if(error.code!=='EEXIST')throw error;
      const info=await lstat(lock).catch(()=>null);
      if(!info?.isDirectory()||info.isSymbolicLink())throw busy();
      const entries=await readdir(lock).catch(()=>[]);
      if(entries.length!==1||!/^owner\.[a-f\d-]{36}\.json$/.test(entries[0]))throw busy();
      const stale=join(lock,entries[0]);let owner;
      try{
        const record=await lstat(stale);if(!record.isFile()||record.isSymbolicLink()||record.size>1024)throw busy();
        owner=JSON.parse(await readFile(stale,'utf8'));
      }catch(error){if(error.code==='ENOENT')continue;throw busy();}
      if(!Number.isSafeInteger(owner.pid)||owner.pid<=0||entries[0]!==`owner.${owner.token}.json`)throw busy();
      let dead=false;try{process.kill(owner.pid,0);}catch(error){dead=error.code==='ESRCH';}
      if(!dead)throw busy();
      // Only the winner unlinking this unique old owner may remove its empty
      // directory. A second recovery cannot unlink a newly acquired owner.
      try{await unlink(stale);}catch(error){if(error.code==='ENOENT')continue;throw error;}
      try{await rmdir(lock);}catch(error){if(error.code!=='ENOENT')throw busy();}
    }
  }
  if(!acquired)throw busy();
  const token=randomUUID(),owner=join(lock,`owner.${token}.json`);
  try{await writeOwner();}catch(error){await rmdir(lock).catch(()=>{});throw error;}
  async function writeOwner(){const handle=await open(owner,'wx',0o600);try{await handle.writeFile(JSON.stringify({pid:process.pid,token,createdAt:new Date().toISOString()}),'utf8');}finally{await handle.close();}}
  let released=false;
  return async()=>{
    if(released)return;
    const actual=JSON.parse(await readFile(owner,'utf8'));
    if(actual.token!==token)throw new SkinError(409,'资料目录锁已改变，不能移除其他实例的锁。');
    await unlink(owner);await rmdir(lock);released=true;
  };
}

export async function createSkinHost(options={}){
  const paths=resolveHostPaths(options);await localSkinDirectory(paths.dataDir,{create:true});
  const releaseLock=await lockDirectory(paths.dataDir);
  let db,service,store,runtime;const releases=[];
  try{
    store=await configStore(paths.dataDir);
    const databasePath=join(paths.dataDir,'skin.sqlite');
    const databaseInfo=await lstat(databasePath).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
    if(databaseInfo&&(!databaseInfo.isFile()||databaseInfo.isSymbolicLink()))throw new SkinError(400,'皮肤数据库必须是插件目录内的普通文件。');
    db=new DatabaseSync(databasePath);db.exec('PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;');
    runtime=options.runtime||new SkinRuntime({directory:paths.dataDir,skillRoot:paths.skillRoot,adapterPath:paths.adapterPath,getPythonPath:()=>store.get().pythonPath});
    const complete=createDshCompletion({llm:options.llm,attachments:options.attachments});
    service=new SkinService({repository:new SqliteSkinRepository(db),dataDir:paths.dataDir,runtime,getConfig:()=>store.get(),complete:(messages,request)=>complete(messages,{...request,modelSelection:{provider:store.get().provider,model:store.get().model}})});
    const controller=new SkinController({service,configStore:store,llm:options.llm});
    let closing,stopping,mounted=false;
    const stop=()=>{
      if(stopping)return stopping;
      controller.stop();
      stopping=Promise.all([service.close(),store.close(),controller.drain()]);return stopping;
    };
    const host={
      paths,controller,service,configStore:store,
      stop,
      mount(connection){
        controller.ensureOpen();if(mounted)throw new SkinError(409,'皮肤路由已经加载。');mounted=true;
        try{
          releases.push(connection.fetch.register({path:'/api/ai-future-skin/request',methods:['POST'],requestBody:'streaming',fetch:skinRequestHandler(controller)}));
          releases.push(connection.fetch.register({path:'/api/ai-future-skin/viewer.js',methods:['GET'],requestBody:'buffered',fetch:async()=>{
            try{controller.ensureOpen();const bytes=await readFile(paths.viewerPath);controller.ensureOpen();return new Response(bytes,{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'no-store'}});}catch(error){return Response.json({error:error instanceof SkinError?error.message:'皮肤预览资源不可用。'},{status:error instanceof SkinError?error.status:500});}
          }}));
          return [...releases];
        }catch(error){for(const release of releases.splice(0).reverse())release();throw error;}
      },
      close(){
        if(closing)return closing;
        const stopped=stop();
        closing=(async()=>{
          await stopped;
          for(const release of releases.splice(0).reverse())await release();
          db.close();await releaseLock();
        })();return closing;
      },
    };
    return host;
  }catch(error){await service?.close();await runtime?.close();await store?.close();db?.close();await releaseLock();throw error;}
}

// Cordis adopts yielded effects and disposes them in reverse order. Quiesce is
// last so it completes before Connection removes its routes and SQLite closes.
export async function* apply(ctx,config={}){
  const host=await createSkinHost({...config,profileDir:ctx.get('profileContext')?.dir,llm:ctx.llm,attachments:ctx.attachments});
  yield ()=>host.close();
  for(const release of host.mount(ctx.connection))yield release;
  yield ()=>host.stop();
}

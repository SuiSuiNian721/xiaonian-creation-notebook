import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createSkinHost,apply,resolveHostPaths} from '../plugins/dsh-mc-skin/src/host.mjs';
import {SkinError} from '../modules/mc-skin/contracts.mjs';

const llm={listProviders:()=>[{id:'local',name:'本地模型'}],listModels:async()=>[{id:'test',name:'测试模型',inputModalities:['text']}],stream:async function*(){throw new Error('本测试不能提交模型');}};
const runtime=()=>({skillRoot:resolve('integrations/minecraft-pixel-skin'),check:async()=>({available:true,templates:[],command:'private-python',uv:{}}),close:async()=>{}});
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const validRequest=()=>({requestId:randomUUID(),name:'皮肤',instruction:'紫色外套',model:'slim',eyeTemplate:'eye_A',referenceIds:[]});
async function fixture(t,options={}){
  const directory=await mkdtemp(join(tmpdir(),'dsh-skin-host-'));
  const host=await createSkinHost({dataDir:directory,llm,runtime:runtime(),...options});
  t.after(async()=>{await host.close();assert.ok(resolve(directory).startsWith(resolve(tmpdir())+sep));await rm(directory,{recursive:true,force:true});});
  return {host,directory,dispatch:(...args)=>host.controller.dispatch(...args)};
}

test('配置与 SQLite 仅写插件目录，原子保存并能从新宿主恢复',async t=>{
  const {host,directory,dispatch}=await fixture(t);
  const config={provider:'local',model:'test',pythonPath:'',workspacePath:'',skinPath:''};
  assert.deepEqual(await dispatch('saveConfig',config),config);
  const state=await dispatch('state');assert.deepEqual(state.config,config);assert.equal(state.models[0].id,'test');assert.equal(state.runtime.command,undefined);
  assert.deepEqual(JSON.parse(await readFile(join(directory,'config.json'),'utf8')),config);
  assert.ok(!(await readdir(directory)).some(name=>name.endsWith('.tmp')));
  const copy=host.configStore.get();copy.provider='changed';assert.equal(host.configStore.get().provider,'local');
  await host.close();const reopened=await createSkinHost({dataDir:directory,llm,runtime:runtime()});
  try{assert.deepEqual(reopened.configStore.get(),config);}finally{await reopened.close();}
});

test('同一目录的并发加载只有一个成功，释放后可重新打开',async t=>{
  const {host,directory}=await fixture(t);
  await assert.rejects(createSkinHost({dataDir:directory,llm,runtime:runtime()}),/占用|加载/);
  await host.close();const attempts=await Promise.allSettled([1,2].map(()=>createSkinHost({dataDir:directory,llm,runtime:runtime()})));
  assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);
  for(const result of attempts)if(result.status==='fulfilled')await result.value.close();
});

test('控制器拒绝未知动作、未知字段、路径穿越、超限数据与未配置模型',async t=>{
  const {host,dispatch}=await fixture(t);
  for(const action of ['constructor','close','toString','__proto__'])await assert.rejects(dispatch(action,{}),error=>error instanceof SkinError&&error.status===400);
  await assert.rejects(dispatch('state',{arbitrary:true}),/字段/);
  await assert.rejects(dispatch('job',{id:'../outside'}),/标识/);
  await assert.rejects(dispatch('readFile',{id:randomUUID(),filename:'../../secret'}),/文件|产物/);
  await assert.rejects(dispatch('readUpload',{id:randomUUID()}),error=>error.status===404);
  await assert.rejects(dispatch('upload',{kind:'reference',fileName:'a.png',base64:'A'.repeat(12*1024*1024+4)}),/大小|超过/);
  await assert.rejects(dispatch('saveConfig',{provider:'local',model:'test',pythonPath:'relative.exe'}),/绝对路径/);
  await assert.rejects(dispatch('saveConfig',{apiKey:'secret'}),/字段/);
  await assert.rejects(dispatch('submit',validRequest()),/选择.*模型/);assert.equal(host.service.jobs().length,0);
});

test('下载只允许已完成作品的已知产物，读取有大小上限',async t=>{
  const {host,directory,dispatch}=await fixture(t);const id=randomUUID();
  host.service.repository.insertJob({id,requestId:randomUUID(),status:'completed',files:{'skin.png':'ignored'}});
  const output=join(directory,'mc-skin/jobs',id,'output');await mkdir(output,{recursive:true});await writeFile(join(output,'skin.png'),Buffer.from([1,2,3]));
  const file=await dispatch('readFile',{id,filename:'skin.png'});assert.equal(file.base64,'AQID');assert.equal(file.mime,'image/png');assert.equal(file.filename,'skin.png');
  await writeFile(join(output,'skin.png'),Buffer.alloc(15*1024*1024+1));await assert.rejects(dispatch('readFile',{id,filename:'skin.png'}),/大小|超过/);
});

test('关闭先拒绝新请求，等待运行端，再移除路由、关闭数据库与释放目录锁',async t=>{
  const stopped=deferred(),events=[];const rt=runtime();rt.close=async()=>{events.push('stop');await stopped.promise;events.push('runtime-closed');};
  const {host,directory,dispatch}=await fixture(t,{runtime:rt});
  const routes=[];host.mount({fetch:{register:route=>{routes.push(route);return()=>events.push('unregister:'+route.path);}}});
  assert.deepEqual(routes.map(route=>[route.path,route.methods,route.requestBody]),[['/api/ai-future-skin/request',['POST'],'streaming'],['/api/ai-future-skin/viewer.js',['GET'],'buffered']]);
  const closing=host.close();assert.equal(host.close(),closing);await assert.rejects(dispatch('state'),/关闭/);
  assert.deepEqual(events,['stop']);assert.equal(host.service.repository.db.prepare('SELECT 1 AS n').get().n,1);
  await assert.rejects(createSkinHost({dataDir:directory,llm,runtime:runtime()}),/占用|加载/);
  stopped.resolve();await closing;assert.equal(events[1],'runtime-closed');assert.equal(events.filter(value=>value.startsWith('unregister')).length,2);
  assert.throws(()=>host.service.repository.db.prepare('SELECT 1'),/closed|open/i);
});

test('包资源相对宿主定位，默认资料使用实际 profileContext.dir',()=>{
  const paths=resolveHostPaths({profileDir:resolve('test-profile')});
  assert.equal(paths.dataDir,resolve('test-profile/data/ai-future-skin'));
  assert.ok(paths.skillRoot.endsWith(join('integrations','minecraft-pixel-skin')));
  assert.ok(paths.adapterPath.endsWith(join('integrations','minecraft-skin','skin_adapter.py')));
  assert.throws(()=>resolveHostPaths({}),/profile|资料/);
});

test('关闭期间完成的模型列表不能使控制器继续访问存储',async t=>{
  const gate=deferred(),entered=deferred();const {host,dispatch}=await fixture(t,{llm:{...llm,listModels:async()=>{entered.resolve();await gate.promise;return [];}}});
  const pending=dispatch('state');await entered.promise;const rejected=assert.rejects(pending,/关闭/);
  const close=host.close();gate.resolve();await close;await rejected;
});

test('关闭能终止不响应取消的模型目录请求，不遗留控制器等待',async t=>{
  const entered=deferred();const {host,dispatch}=await fixture(t,{llm:{...llm,listModels:async()=>{entered.resolve();return new Promise(()=>{});}}});
  await dispatch('saveConfig',{provider:'local',model:'test'});
  const pending=dispatch('submit',validRequest());await entered.promise;
  const rejected=assert.rejects(pending,/关闭/);await host.close();
  await Promise.race([rejected,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('目录请求仍挂起')),200);timer.unref();})]);
  assert.equal(host.controller.pending.size,0);
});

test('切换 Python 后废弃旧检查缓存，校验中的提交阻止配置变化',async t=>{
  const rt=runtime();rt.cached={available:true};const {host,dispatch}=await fixture(t,{runtime:rt});
  await dispatch('saveConfig',{provider:'local',model:'test',pythonPath:resolve('python.exe')});assert.equal(rt.cached,null);
  const gate=deferred(),entered=deferred();host.controller.llm={...llm,listModels:async()=>{entered.resolve();await gate.promise;return [];}};
  const pending=dispatch('submit',validRequest());await entered.promise;const rejected=assert.rejects(pending,/模型当前不可用/);
  await assert.rejects(dispatch('saveConfig',{provider:'local',model:'test'}),/制作|提交/);gate.resolve();await rejected;
});

test('并发 A→B→A 保存拒绝重叠请求，随后切回 A 必须废弃 B 的检查缓存',async t=>{
  const rt=runtime(),firstPath=resolve('python-A.exe'),secondPath=resolve('python-B.exe');
  const {host,dispatch}=await fixture(t,{runtime:rt});
  await dispatch('saveConfig',{pythonPath:firstPath});
  const checking=deferred();rt.checking=checking.promise;
  const first=dispatch('saveConfig',{pythonPath:secondPath});
  try{
    await assert.rejects(dispatch('saveConfig',{pythonPath:firstPath}),error=>error.status===409&&/保存/.test(error.message));
  }finally{checking.resolve();await first;rt.checking=null;}
  assert.equal(host.configStore.get().pythonPath,secondPath);
  rt.cached={available:true,command:secondPath};
  await dispatch('saveConfig',{pythonPath:firstPath});
  assert.equal(host.configStore.get().pythonPath,firstPath);assert.equal(rt.cached,null);
});

test('Cordis apply 从 profileContext 定位，采用逆序生命周期并关闭后释放锁',async t=>{
  const {directory,host}=await fixture(t);await host.close();
  const events=[],gate=deferred(),rt=runtime();rt.close=async()=>{events.push('stop');await gate.promise;events.push('done');};
  const registered=new Set();const connection={fetch:{register:route=>{registered.add(route.path);let done=false;return()=>{if(!done){done=true;registered.delete(route.path);events.push('unregister');}};}}};
  const ctx={get:key=>key==='profileContext'?{dir:directory}:undefined,llm,attachments:{},connection};
  const cleanup=[];for await(const effect of apply(ctx,{runtime:rt}))cleanup.push(effect);
  assert.equal(registered.size,2);const disposal=(async()=>{for(const effect of cleanup.reverse())await effect();})();
  assert.deepEqual(events,['stop']);assert.equal(registered.size,2);gate.resolve();await disposal;
  assert.deepEqual(events,['stop','done','unregister','unregister']);
  const reopened=await createSkinHost({dataDir:join(directory,'data/ai-future-skin'),llm,runtime:runtime()});await reopened.close();
});

test('已确认进程退出的旧锁可恢复，并发恢复仍只有一个宿主获得目录',async t=>{
  const {host,directory}=await fixture(t);await host.close();
  const child=spawnSync(process.execPath,['-e','process.stdout.write(String(process.pid))'],{encoding:'utf8',windowsHide:true});assert.equal(child.status,0);
  const token=randomUUID(),lock=join(directory,'.host-lock');await mkdir(lock);
  await writeFile(join(lock,`owner.${token}.json`),JSON.stringify({pid:Number(child.stdout),token}));
  const attempts=await Promise.allSettled([1,2].map(()=>createSkinHost({dataDir:directory,llm,runtime:runtime()})));
  assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);
  for(const result of attempts)if(result.status==='fulfilled')await result.value.close();
});

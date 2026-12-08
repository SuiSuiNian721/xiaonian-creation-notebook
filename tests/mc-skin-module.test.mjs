import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { SkinService } from '../modules/mc-skin/service.mjs';
import { SqliteSkinRepository } from '../modules/mc-skin/repository.mjs';
import { SkinRuntime } from '../modules/mc-skin/runtime.mjs';
import { SkinError } from '../modules/mc-skin/contracts.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const resources={skillRoot:join(root,'integrations/minecraft-pixel-skin'),adapterPath:join(root,'integrations/minecraft-skin/skin_adapter.py')};
const request=(extra={})=>({requestId:randomUUID(),name:'独立皮肤',instruction:'制作紫色衣装的像素皮肤。',model:'slim',eyeTemplate:'eye_A',referenceIds:[],...extra});
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
function plan(){
  const parts={head:[8,8,8],body:[8,4,12],rightArm:[3,4,12],leftArm:[3,4,12],rightLeg:[4,4,12],leftLeg:[4,4,12]};
  return {palette:{S:[255,239,229,255],C:[136,111,170,255]},surfaces:Object.entries(parts).flatMap(([part,[w,d,h]])=>Object.entries({top:[w,d],bottom:[w,d],right:[d,h],front:[w,h],left:[d,h],back:[w,h]}).map(([face,[width,height]])=>({face:part+'.'+face,base:Array(height).fill((part==='head'?'S':'C').repeat(width)),outer:Array(height).fill('-'.repeat(width))}))),eyePalette:{S:[255,239,229,255],T:[230,217,215,255],W:[255,255,255,255],I:[117,80,160,255],J:[185,151,224,255],L:[58,39,69,255],U:[86,55,95,255],V:[149,93,131,255]}};
}
async function fixture(t,options={}){
  const directory=await mkdtemp(join(tmpdir(),'standalone-skin-'));
  const db=new DatabaseSync(join(directory,'skin.sqlite'));
  const repository=new SqliteSkinRepository(db);
  const runtime=new SkinRuntime({...resources,directory});
  const events=[],assets=[];
  const service=new SkinService({repository,dataDir:directory,runtime,getConfig:()=>({}),complete:async()=>({text:JSON.stringify(plan())}),emit:event=>events.push(event),registerAsset:asset=>assets.push(asset),uploadUrl:id=>'/skin/uploads/'+id,fileUrl:(id,file)=>'/skin/files/'+id+'/'+file,...options});
  t.after(async()=>{await service.close();db.close();assert.ok(resolve(directory).startsWith(resolve(tmpdir())+sep));await rm(directory,{recursive:true,force:true});});
  return {service,db,repository,runtime,directory,events,assets};
}
async function finished(service,id){
  const entry=service.active.get(id);if(entry)await entry.promise;
  return service.job(id);
}

test('独立 SQLite 服务制作真实 PNG，自定义 URL 并保持重复请求幂等',async t=>{
  let calls=0;
  const app=await fixture(t,{complete:async()=>{calls++;return{text:JSON.stringify(plan())};}});
  const payload=request();
  const [first,duplicate]=await Promise.all([app.service.submit(payload),app.service.submit({...payload})]);
  assert.equal(first.id,duplicate.id);
  await assert.rejects(app.service.submit({...payload,instruction:'不同要求'}),error=>error instanceof SkinError&&error.status===409);
  const job=await finished(app.service,first.id);
  assert.equal(job.status,'completed',job.error);assert.equal(calls,1);
  assert.equal(job.files['skin.png'],'/skin/files/'+job.id+'/skin.png');
  const png=await app.service.file(job.id,'skin.png');
  assert.equal(png.bytes.readUInt32BE(16),64);assert.equal(png.bytes.readUInt32BE(20),64);
  const upload=await app.service.upload({kind:'skin',model:'slim',fileName:'original.png',base64:png.bytes.toString('base64')});
  assert.equal(upload.url,'/skin/uploads/'+upload.id);
  assert.deepEqual((await app.service.uploadedImage(upload.id)).bytes,png.bytes);
  assert.equal(app.service.approve(job.id).approved,true);
  assert.ok(app.events.some(event=>event.kind==='skin.completed'));
  assert.deepEqual(app.db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row=>row.name),['mc_skin_jobs','mc_skin_uploads']);
  const closing=app.service.close();assert.equal(app.service.close(),closing);await closing;
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM mc_skin_jobs').get().n,1);
  await assert.rejects(app.service.submit(request()),/关闭/);
});

test('旧表记录直接恢复 interrupted，历史 URL 由当前宿主重建且不重提 AI',async t=>{
  const app=await fixture(t);await app.service.close();
  const pending={id:randomUUID(),requestId:randomUUID(),status:'designing',files:{},name:'历史制作'};
  const completed={id:randomUUID(),requestId:randomUUID(),status:'completed',files:{'skin.png':'/api/modules/mc-skin/files/old/skin.png'}};
  const upload={id:randomUUID(),filename:'historical.png',url:'/api/modules/mc-skin/uploads/old'};
  app.db.prepare('INSERT INTO mc_skin_jobs VALUES(?,?,?)').run(pending.id,pending.requestId,JSON.stringify(pending));
  app.db.prepare('INSERT INTO mc_skin_jobs VALUES(?,?,?)').run(completed.id,completed.requestId,JSON.stringify(completed));
  app.db.prepare('INSERT INTO mc_skin_uploads VALUES(?,?)').run(upload.id,JSON.stringify(upload));
  let calls=0;
  const service=new SkinService({repository:new SqliteSkinRepository(app.db),dataDir:app.directory,runtime:new SkinRuntime({...resources,directory:app.directory}),complete:async()=>{calls++;throw new Error('不应重提');},fileUrl:(id,file)=>'/new/'+id+'/'+file,uploadUrl:id=>'/new/uploads/'+id});
  try{
    assert.equal(service.job(pending.id).status,'interrupted');
    assert.equal(service.job(completed.id).status,'completed');
    assert.equal(service.job(completed.id).files['skin.png'],'/new/'+completed.id+'/skin.png');
    assert.equal(service.uploadRecord(upload.id).url,'/new/uploads/'+upload.id);
    assert.equal(calls,0);
  }finally{await service.close();}
});

test('取消等待 AI 的任务后，迟到响应不能渲染或覆盖取消状态',async t=>{
  const entered=deferred(),reply=deferred();
  const app=await fixture(t,{complete:async()=>{entered.resolve();return reply.promise;}});
  const job=await app.service.submit(request());await entered.promise;
  app.service.cancel(job.id);
  reply.resolve({text:JSON.stringify(plan())});
  assert.equal((await finished(app.service,job.id)).status,'cancelled');
  assert.deepEqual(app.service.job(job.id).files,{});
  assert.deepEqual(await readdir(join(app.directory,'mc-skin/jobs',job.id)),[]);
});

test('关闭取消正在检查的提交，迟到检查不能访问已关闭数据库',async t=>{
  const app=await fixture(t),check=deferred();
  app.runtime.check=()=>check.promise;
  const pending=app.service.submit(request());
  const rejected=assert.rejects(pending,error=>error instanceof SkinError&&error.status===409);
  await app.service.close();await rejected;
  check.resolve({available:true,templates:[]});await new Promise(done=>setImmediate(done));
  assert.equal(app.repository.listJobs().length,0);
  assert.equal(app.service.active.size,0);
});

test('关闭向 AI 发出取消并等待回调退出，保留 interrupted 状态',async t=>{
  const entered=deferred(),reply=deferred();let signal;
  const app=await fixture(t,{complete:async(_messages,options)=>{signal=options.signal;entered.resolve();return reply.promise;}});
  const job=await app.service.submit(request());await entered.promise;
  let settled=false;const closing=app.service.close().then(()=>{settled=true;});
  await new Promise(done=>setImmediate(done));
  assert.equal(signal.aborted,true);assert.equal(settled,false);
  reply.resolve({text:JSON.stringify(plan())});await closing;
  assert.equal(app.service.job(job.id).status,'interrupted');
  assert.equal(app.service.active.size,0);assert.deepEqual(app.service.job(job.id).files,{});
});

test('关闭等待上传回收临时文件，不保存迟到的探测结果',async t=>{
  const app=await fixture(t),entered=deferred(),probe=deferred();
  app.runtime.run=()=>{entered.resolve();return probe.promise;};
  const pending=app.service.upload({kind:'reference',fileName:'probe.png',base64:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')});
  const rejected=assert.rejects(pending,error=>error instanceof SkinError&&error.status===409);
  await entered.promise;await app.service.close();await rejected;
  probe.resolve({width:64,height:64,mime:'image/png'});await new Promise(done=>setImmediate(done));
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM mc_skin_uploads').get().n,0);
  assert.deepEqual(await readdir(join(app.directory,'mc-skin/uploads')),[]);
});

test('关闭上传时先等运行端释放文件，再回收上传文件',async t=>{
  const app=await fixture(t),entered=deferred(),probe=deferred(),released=deferred();
  const closeRuntime=app.runtime.close.bind(app.runtime);
  app.runtime.run=()=>{entered.resolve();return probe.promise;};
  app.runtime.close=()=>released.promise.then(closeRuntime);
  const pending=app.service.upload({kind:'reference',fileName:'probe.png',base64:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')});
  const rejected=assert.rejects(pending,/关闭/);await entered.promise;
  const closing=app.service.close();
  try{await new Promise(done=>setTimeout(done,30));assert.equal((await readdir(join(app.directory,'mc-skin/uploads'))).length,1);}
  finally{released.resolve();probe.resolve({width:64,height:64});await closing;await rejected;}
  assert.deepEqual(await readdir(join(app.directory,'mc-skin/uploads')),[]);
});

test('运行端 close 等待真实 Python 退出并拒绝后续执行',async t=>{
  const app=await fixture(t);
  const environment=await app.runtime.check();assert.equal(environment.available,true,environment.error);
  const script=join(app.directory,'sleep.py'),marker=join(app.directory,'started');
  await writeFile(script,'import pathlib, sys, time\npathlib.Path(sys.argv[1]).write_text("started")\ntime.sleep(30)\n','utf8');
  const runtime=new SkinRuntime({...resources,adapterPath:script,directory:app.directory});
  const running=runtime.execute(environment.command,[marker]);
  const rejected=assert.rejects(running,/关闭/);
  let started=false;
  for(let attempt=0;attempt<100;attempt++){try{await readFile(marker);started=true;break;}catch{await new Promise(done=>setTimeout(done,20));}}
  assert.ok(started,'真实进程应已启动');
  const child=[...runtime.children][0];assert.ok(child.pid);
  const closing=runtime.close();assert.equal(runtime.close(),closing);await closing;await rejected;
  assert.equal(runtime.children.size,0);assert.notEqual(child.exitCode??child.signalCode,null);
  assert.throws(()=>process.kill(child.pid,0));
  await assert.rejects(runtime.check(),/关闭/);await assert.rejects(runtime.run(['environment']),/关闭/);
});

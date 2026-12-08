import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {stringify} from 'yaml';

const directory=resolve('artifacts/dsh-drawing/completion-qa');
const comfyPath=join(directory,'ComfyUI'),dataDir=join(directory,'plugin-data');
const stage=resolve(process.argv[2]);const serviceUrl='http://127.0.0.1:8197';
await mkdir(dataDir,{recursive:true});
await writeFile(join(comfyPath,'extra_model_paths.yaml'),stringify({existing:{base_path:'E:/ai draw/ComfyUI-aki-v2/ComfyUI',checkpoints:'models/checkpoints'}}),'utf8');
const child=spawn(process.execPath,[join(stage,'lib/server.mjs')],{windowsHide:true,env:{...process.env,AI_FUTURE_DRAWING_CONFIG:JSON.stringify({dataDir,comfyPath,serviceUrl})},stdio:['pipe','pipe','pipe']});
let buffer='',next=0,stderr='';const waiting=new Map(),events=[];
child.stderr.on('data',v=>stderr+=v);
child.stdout.on('data',v=>{buffer+=v;let i;while((i=buffer.indexOf('\n'))>=0){const value=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1);waiting.get(value.id)?.(value);waiting.delete(value.id);}});
const exited=new Promise(r=>child.on('exit',r));
async function call(name,args={}){
  const id=++next;const reply=await new Promise((accept,reject)=>{const timer=setTimeout(()=>reject(new Error(name+' timeout '+stderr)),180000);waiting.set(id,v=>{clearTimeout(timer);accept(v);});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}})+'\n');});
  const value=reply.result?.isError?{error:reply.result.content[0].text}:JSON.parse(reply.result.content[0].text);
  events.push({name,args,value,at:new Date().toISOString()});await writeFile(join(directory,'events.json'),JSON.stringify(events,null,2),'utf8');
  if(value.error)throw new Error(name+': '+value.error);return value;
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function connected(){for(let i=0;i<90;i++){try{const r=await fetch(serviceUrl+'/system_stats');if(r.ok)return call('comfy_connect');}catch{}await sleep(1000);}throw new Error('ComfyUI 未启动');}
async function report(document){const started=await call('comfy_workflow_complete',{document,name:'真实缺失补全验收',requestId:randomUUID()});for(let n=0;n<120;n++){const value=await call('comfy_completion_report',{id:started.id});if(!['running','queued'].includes(value.status))return value;await sleep(500);}throw new Error('补全超时');}
try{
  await call('comfy_runtime_settings',{settings:{pythonPath:'E:\\ai draw\\ComfyUI-aki-v2\\python\\python.exe'}});
  await call('comfy_runtime_launch');await connected();
  const nodes=await call('comfy_nodes',{query:'CheckpointLoaderSimple'});
  const ckpt=nodes.nodes.CheckpointLoaderSimple.input.required.ckpt_name[0].find(n=>n.includes('cocoa-mix-xl-v7'));
  assert.ok(ckpt,'缺少验收用的现有 SDXL 模型');
  const document={
    '1':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:ckpt}},
    '2':{class_type:'CLIPTextEncode',inputs:{text:'a small blue ceramic teapot on a wooden desk, soft daylight, still life',clip:['1',1]}},
    '3':{class_type:'CLIPTextEncode',inputs:{text:'blurry, text, watermark',clip:['1',1]}},
    '4':{class_type:'EmptyLatentImage',inputs:{width:['9',0],height:512,batch_size:1}},
    '5':{class_type:'KSampler',inputs:{model:['1',0],positive:['2',0],negative:['3',0],latent_image:['4',0],seed:112233,steps:6,cfg:5,sampler_name:'euler',scheduler:'normal',denoise:1}},
    '6':{class_type:'VAELoader',inputs:{vae_name:'sdxl_vae.safetensors'}},
    '7':{class_type:'VAEDecode',inputs:{samples:['5',0],vae:['6',0]}},
    '8':{class_type:'SaveImage',inputs:{images:['7',0],filename_prefix:'DSH_completion_verified'}},
    '9':{class_type:'MathExpression|pysssss',inputs:{expression:'256 * 2'}},
  };
  await writeFile(join(directory,'missing-workflow.json'),JSON.stringify(document,null,2),'utf8');
  const before=await report(document);
  assert.equal(before.dependencies.find(d=>d.classType==='MathExpression|pysssss').service.status,'missing');
  assert.equal(before.dependencies.find(d=>d.filename==='sdxl_vae.safetensors').service.status,'missing');
  const missing=before.dependencies.filter(d=>d.service.status==='missing');
  const searched=await call('comfy_completion_search',{id:before.id,dependencyIds:missing.map(d=>d.id)});
  console.log('MISSING_VERIFIED '+JSON.stringify(missing.map(d=>d.filename||d.classType)));
  const modelDependency=searched.dependencies.find(d=>d.filename==='sdxl_vae.safetensors');
  for(const filename of ['sdxl_vae.safetensors']){
    const selected=modelDependency.candidates.find(c=>c.title==='stabilityai/sdxl-vae'&&c.filename===filename);assert.ok(selected?.sha256);
    const started=await call('comfy_completion_download',{id:searched.id,requestId:randomUUID(),selections:[{dependencyId:modelDependency.id,candidateId:selected.id}]});
    const task=started.tasks[0];assert.ok(task.id,JSON.stringify(task));
    let result;for(let n=0;n<180;n++){result=await call('comfy_download_get',{id:task.id});if(!['queued','downloading','verifying'].includes(result.status))break;await sleep(1000);}
    assert.equal(result.status,'completed',JSON.stringify(result));assert.equal(result.actualSha256,selected.sha256);
    console.log('MODEL_DOWNLOADED '+filename);
  }
  const nodeDependency=searched.dependencies.find(d=>d.classType==='MathExpression|pysssss');
  const candidate=nodeDependency.candidates.find(c=>c.repository?.includes('ComfyUI-Custom-Scripts'));
  const plan=candidate?await call('comfy_completion_node_plan',{id:searched.id,dependencyId:nodeDependency.id,candidateId:candidate.id}):await call('comfy_manager_plan',{operation:'install-plugin',url:'https://github.com/pythongosssss/ComfyUI-Custom-Scripts',name:'ComfyUI-Custom-Scripts'});
  const preview=await call('comfy_runtime_stop_preview');await call('comfy_runtime_stop_confirm',{token:preview.target.token});
  const install=await call('comfy_manager_apply',{planId:plan.id});
  let task;for(let n=0;n<180;n++){task=(await call('comfy_manager_state')).tasks.find(t=>t.id===install.id);if(!['queued','running'].includes(task.status))break;await sleep(1000);}
  assert.equal(task.status,'completed',JSON.stringify(task));assert.ok(task.snapshotId);
  console.log('NODE_INSTALLED '+task.id);
  await call('comfy_runtime_launch');await connected();
  const after=await report(document);assert.ok(after.dependencies.every(d=>d.service.status==='exists'),JSON.stringify(after.dependencies));
  const workflow=await call('comfy_workflow_import',{name:'补齐后真实出图',document});
  const generated=await call('comfy_generate',{requestId:randomUUID(),workflowId:workflow.id});
  let job;for(let n=0;n<300;n++){job=await call('comfy_job',{id:generated.id,refresh:true});if(['completed','failed','cancelled'].includes(job.status))break;await sleep(1000);}
  assert.equal(job.status,'completed',JSON.stringify(job));assert.ok(job.images.length);
  const image=job.images[0];const bytes=await readFile(image.path);
  const result={passed:true,realComfyUI:true,realModel:true,throughPackagedMcp:true,beforeReport:before.id,afterReport:after.id,nodePlan:plan.id,nodeTask:task.id,snapshotId:task.snapshotId,registryCandidate:!!candidate,jobId:job.id,promptId:job.promptId,imagePath:image.path,sha256:createHash('sha256').update(bytes).digest('hex'),width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)};
  await writeFile(join(directory,'result.json'),JSON.stringify(result,null,2),'utf8');console.log(JSON.stringify(result));
}finally{
  // 只结束本次插件拥有的测试 ComfyUI，日常 8188 实例不受影响。
  try{const preview=await call('comfy_runtime_stop_preview');if(preview.target?.serviceUrl===serviceUrl)await call('comfy_runtime_stop_confirm',{token:preview.target.token});}catch{}
  child.stdin.end();await exited;await writeFile(join(directory,'stderr.log'),stderr,'utf8');
}

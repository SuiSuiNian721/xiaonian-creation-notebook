import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createDrawingHost} from '../plugins/dsh-drawing/src/service.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfJkAAAAASUVORK5CYII=','base64');
const graph={'1':{class_type:'EmptyImage',inputs:{width:64,height:64}},'2':{class_type:'SaveImage',inputs:{images:['1',0],filename_prefix:'test'}}};
const schema={EmptyImage:{input:{required:{width:['INT',{min:1,max:1024}],height:['INT',{min:1,max:1024}]}}},SaveImage:{input:{required:{images:['IMAGE'],filename_prefix:['STRING']}},output_node:true}};
test('独立绘图模块经 MCP 提交、去重、归档并在重启后恢复',async()=>{
  const dataDir=await mkdtemp(join(tmpdir(),'dsh-drawing-'));let submissions=0,promptId;
  const fetchImpl=async(url,options={})=>{
    const path=new URL(url).pathname;
    if(path==='/system_stats')return Response.json({system:{comfyui_version:'0.4.0'},devices:[]});
    if(path==='/object_info')return Response.json(schema);
    if(path==='/prompt'){submissions++;promptId=JSON.parse(options.body).prompt_id;return Response.json({prompt_id:promptId});}
    if(path.startsWith('/history/'))return Response.json({[promptId]:{status:{completed:true},outputs:{'2':{images:[{filename:'test.png',type:'output',subfolder:''}]}}}});
    if(path==='/view')return new Response(png);
    throw new Error('unexpected '+path);
  };
  let host=await createDrawingHost({dataDir,fetchImpl,WebSocketImpl:null});
  const call=async(name,args={})=>{const r=await host.rpc({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}});assert.notEqual(r.result.isError,true,JSON.stringify(r));return JSON.parse(r.result.content[0].text);};
  try{
    const list=await host.rpc({jsonrpc:'2.0',id:1,method:'tools/list'});
    assert.ok(list.result.tools.some(t=>t.name==='comfy_generate'));
    assert.ok(list.result.tools.some(t=>t.name==='comfy_completion_download'));
    await call('comfy_connect');
    const workflow=await call('comfy_workflow_import',{name:'测试',document:graph});
    const args={requestId:randomUUID(),workflowId:workflow.id};
    const job=await call('comfy_generate',args);await call('comfy_generate',args);assert.equal(submissions,1);
    const complete=await call('comfy_job',{id:job.id,refresh:true});assert.equal(complete.status,'completed');
    const output=await host.rpc({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'comfy_image',arguments:{id:complete.images[0].id}}});
    assert.equal(output.result.content[1].type,'image');assert.deepEqual(Buffer.from(output.result.content[1].data,'base64'),png);
    assert.deepEqual(await readFile(JSON.parse(output.result.content[0].text).path),png);
    await host.close();host=await createDrawingHost({dataDir,fetchImpl,WebSocketImpl:null});
    assert.equal((await call('comfy_status')).jobs[0].status,'completed');
    const invalid=await host.rpc({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'comfy_image',arguments:{id:'../../private'}}});assert.equal(invalid.result.isError,true);
    const missing=await host.rpc({jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'comfy_completion_download',arguments:{}}});assert.equal(missing.result.isError,true);
  }finally{await host.close();}
});

test('补全报告识别缺模型和节点，副本替换、下载校验和重启恢复走同一 MCP',async()=>{
  const dataDir=await mkdtemp(join(tmpdir(),'dsh-completion-'));
  const comfyPath=join(dataDir,'ComfyUI');await mkdir(join(comfyPath,'comfy'),{recursive:true});await mkdir(join(comfyPath,'models/checkpoints'),{recursive:true});
  await writeFile(join(comfyPath,'main.py'),'');await writeFile(join(comfyPath,'nodes.py'),'');await writeFile(join(comfyPath,'server.py'),'');
  await writeFile(join(comfyPath,'models/checkpoints/existing.safetensors'),'existing');
  const fetchImpl=async url=>{
    const path=new URL(url).pathname;
    if(path==='/system_stats')return Response.json({system:{},devices:[]});
    if(path==='/object_info')return Response.json({...schema,CheckpointLoaderSimple:{input:{required:{ckpt_name:[['existing.safetensors']]}}}});
    if(path==='/model.safetensors')return new Response('model-bytes');
    throw new Error('unexpected '+url);
  };
  let host=await createDrawingHost({dataDir,comfyPath,fetchImpl,WebSocketImpl:null});
  const call=async(name,args={})=>{const r=await host.rpc({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}});assert.notEqual(r.result.isError,true,JSON.stringify(r));return JSON.parse(r.result.content[0].text);};
  try{
    await call('comfy_connect');
    const document={...graph,'3':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'missing.safetensors'}},'4':{class_type:'AbsentNode',inputs:{}}};
    const started=await call('comfy_workflow_complete',{name:'缺失检查',document,requestId:randomUUID()});
    let report;
    for(let n=0;n<200;n++){report=await call('comfy_completion_report',{id:started.id});if(!['queued','running'].includes(report.status))break;await new Promise(r=>setTimeout(r,10));}
    const model=report.dependencies.find(d=>d.kind==='model');assert.equal(model.service.status,'missing');
    assert.equal(report.dependencies.find(d=>d.classType==='AbsentNode').service.status,'missing');
    const copy=await call('comfy_completion_copy',{id:report.id,replacements:[{dependencyId:model.id,value:'existing.safetensors'}]});
    assert.equal(copy.document['3'].inputs.ckpt_name,'existing.safetensors');assert.equal(document['3'].inputs.ckpt_name,'missing.safetensors');
    const task=await call('comfy_download_start',{requestId:randomUUID(),url:'https://example.test/model.safetensors',category:'checkpoints',filename:'downloaded.safetensors'});
    let download;
    for(let n=0;n<200;n++){download=await call('comfy_download_get',{id:task.id});if(download.status==='completed')break;await new Promise(r=>setTimeout(r,10));}
    assert.equal(download.status,'completed');assert.match(download.actualSha256,/^[a-f0-9]{64}$/);
    assert.equal(await readFile(download.target,'utf8'),'model-bytes');
    await host.close();host=await createDrawingHost({dataDir,comfyPath,fetchImpl,WebSocketImpl:null});
    assert.equal((await call('comfy_completion_report',{id:report.id})).id,report.id);
    assert.equal((await call('comfy_manager_state')).downloads[0].id,task.id);
  }finally{await host.close();}
});

test('关闭拒绝尚未开始的请求，活动资料不能被重复打开',async()=>{
  const dataDir=await mkdtemp(join(tmpdir(),'dsh-drawing-close-'));
  const host=await createDrawingHost({dataDir,WebSocketImpl:null});
  await assert.rejects(createDrawingHost({dataDir,WebSocketImpl:null}),/另一实例/);
  const queued=host.rpc({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'comfy_generate',arguments:{requestId:randomUUID(),workflowId:randomUUID()}}});
  const closed=host.close();const reply=await queued;await closed;
  assert.equal(reply.result.isError,true);assert.match(reply.result.content[0].text,/关闭/);
});

test('stdio 拒绝 null 和数组后仍可完成 MCP 初始化',async()=>{
  const dataDir=await mkdtemp(join(tmpdir(),'dsh-drawing-stdio-'));
  const child=spawn(process.execPath,[fileURLToPath(new URL('../plugins/dsh-drawing/src/server.mjs',import.meta.url))],{windowsHide:true,env:{...process.env,AI_FUTURE_DRAWING_CONFIG:JSON.stringify({dataDir})},stdio:['pipe','pipe','pipe']});
  let stdout='',stderr='';child.stdout.on('data',chunk=>stdout+=chunk);child.stderr.on('data',chunk=>stderr+=chunk);
  const exit=new Promise(resolve=>child.on('exit',code=>resolve(code)));
  try{
    child.stdin.write('null\n[]\n'+JSON.stringify({jsonrpc:'2.0',id:4,method:'initialize'})+'\n');
    const deadline=Date.now()+5000;
    while(!stdout.includes('serverInfo')&&child.exitCode===null&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));
    child.stdin.end();assert.equal(await exit,0,stderr);
    const replies=stdout.trim().split('\n').map(line=>JSON.parse(line));
    assert.equal(replies[0].error.code,-32600);assert.equal(replies[1].error.code,-32600);assert.equal(replies[2].result.serverInfo.name,'ai-future-drawing');
  }finally{if(child.exitCode===null)child.kill();}
});

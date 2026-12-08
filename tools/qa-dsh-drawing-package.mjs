import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const stage=resolve(process.argv[2]);
const dataDir=await mkdtemp(join(tmpdir(),'dsh-drawing-package-'));
const child=spawn(process.execPath,[join(stage,'lib/server.mjs')],{env:{...process.env,AI_FUTURE_DRAWING_CONFIG:JSON.stringify({dataDir})},windowsHide:true,stdio:['pipe','pipe','pipe']});
let buffer='',stderr='',nextId=0;const waiting=new Map();
child.stderr.on('data',data=>stderr+=data);
child.stdout.on('data',data=>{buffer+=data;let i;while((i=buffer.indexOf('\n'))>=0){const message=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1);const pending=waiting.get(message.id);waiting.delete(message.id);pending?.(message);}});
const exit=new Promise(resolve=>child.on('exit',resolve));
const rpc=(method,params)=>new Promise((resolve,reject)=>{const id=++nextId;const timer=setTimeout(()=>reject(new Error('MCP 超时 '+stderr)),10000);waiting.set(id,value=>{clearTimeout(timer);resolve(value);});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');});
try{
  assert.equal((await rpc('initialize')).result.serverInfo.name,'ai-future-drawing');
  const list=await rpc('tools/list');assert.equal(list.result.tools.length,36);
  const state=await rpc('tools/call',{name:'comfy_status',arguments:{}});assert.equal(state.result.isError,undefined);
  child.stdin.end();assert.equal(await exit,0,stderr);
  const input={workflow:{nodes:[{id:1,type:'EmptyImage',inputs:[],widgets_values:[64,64]},{id:2,type:'SaveImage',inputs:[{name:'images',type:'IMAGE',link:1}],widgets_values:['test']}],links:[[1,1,0,2,0,'IMAGE']]},object_info:{EmptyImage:{input:{required:{width:['INT',{default:64}],height:['INT',{default:64}]}}},SaveImage:{input:{required:{images:['IMAGE'],filename_prefix:['STRING',{default:'test'}]}},output_node:true}}};
  const result=spawnSync(process.env.DSH_DRAWING_PYTHON||'python',['-I',join(stage,'integrations/comfy/convert.py')],{input:JSON.stringify(input),encoding:'utf8',windowsHide:true,timeout:10000});
  assert.equal(result.status,0,result.stderr||result.error?.message);const prompt=JSON.parse(result.stdout);assert.ok(prompt['1']||prompt.prompt?.['1']);
  assert.ok((await readFile(join(stage,'integrations/comfy/LICENSE'),'utf8')).includes('GNU GENERAL PUBLIC LICENSE'));
  if(process.platform==='win32'){
    const probe=spawnSync('pwsh',['-NoProfile','-File',join(stage,'tools/ComfyUI-ProcessControl.ps1')],{input:JSON.stringify({action:'inspect',port:0}),encoding:'utf8',windowsHide:true,timeout:10000});
    assert.equal(JSON.parse(probe.stdout).error.status,400,probe.stderr);
  }
  console.log(JSON.stringify({passed:true,tools:list.result.tools.length,stdio:true,pythonConversion:true,realModel:false}));
}finally{if(child.exitCode===null)child.kill();}

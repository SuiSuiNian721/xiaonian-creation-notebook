import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve,sep } from 'node:path';
import { createWorkbench } from '../framework/server.mjs';

async function fixture(t,aiOptions={}){
  const directory=await mkdtemp(join(tmpdir(),'workbench-shared-ai-'));let app=await createWorkbench({dataDir:directory,aiOptions});
  const api=async(path,value,method=value===undefined?'GET':'POST')=>{const response=await fetch(app.url+path,{method,...(value===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(value)})});return {httpStatus:response.status,...await response.json()};};
  t.after(async()=>{await app.close();assert.ok(resolve(directory).startsWith(resolve(tmpdir())+sep));await rm(directory,{recursive:true,force:true});});
  return {api,directory,url:()=>app.url,async restart(){await app.close();app=await createWorkbench({dataDir:directory,aiOptions});}};
}
test('全局连接只保存一份，密钥不回传且留空保留、显式清除，重启恢复',async t=>{
  const f=await fixture(t);await f.api('/api/ai/config',{provider:'openai',enabled:true,baseUrl:'http://127.0.0.1:1234/v1',model:'test',apiKey:'secret-key'},'PUT');
  const saved=await f.api('/api/ai/config');assert.equal(saved.hasKey,true);assert.equal(JSON.stringify(saved).includes('secret-key'),false);
  await f.api('/api/ai/config',{apiKey:''},'PUT');await f.restart();assert.equal((await f.api('/api/ai/config')).hasKey,true);
  assert.equal((await f.api('/api/ai/config',{baseUrl:'file:///secret'},'PUT')).httpStatus,400);assert.equal((await f.api('/api/ai/config')).baseUrl,'http://127.0.0.1:1234/v1');
  await f.api('/api/ai/config',{clearKey:true},'PUT');assert.equal((await f.api('/api/ai/config')).hasKey,false);
});
test('不同模块共用同一个 Codex 连接和模型设置，未启用时拒绝调用',async t=>{
  const calls=[];const f=await fixture(t,{codexRunner:async options=>{calls.push(options);return {text:'OK',usage:null};}});
  assert.equal((await f.api('/api/ai/test',{})).httpStatus,409);
  await f.api('/api/ai/config',{provider:'codex',enabled:true,model:'test-model',reasoningEffort:'high'},'PUT');
  for(const moduleId of ['drawing','voice']){await f.api(`/api/modules/${moduleId}/enable`,{});const result=await f.api('/api/ai/chat',{moduleId,messages:[{role:'user',content:'测试'}]});assert.equal(result.text,'OK');}
  assert.equal(calls.length,2);assert.ok(calls.every(call=>call.model==='test-model'&&call.reasoningEffort==='high'&&call.allowWrite===false));
});
test('兼容 API 接收实际模型、消息和服务端密钥，错误不冒充生成成功',async t=>{
  const calls=[];const f=await fixture(t,{fetchImpl:async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify({choices:[{message:{content:'已生成工作流'}}],usage:{total_tokens:9}}),{status:200});}});
  await f.api('/api/ai/config',{provider:'openai',enabled:true,baseUrl:'http://127.0.0.1:1234/v1',model:'compat-model',apiKey:'secret'},'PUT');
  assert.equal((await f.api('/api/ai/test',{})).ok,true);assert.equal(calls[0].url,'http://127.0.0.1:1234/v1/chat/completions');assert.equal(calls[0].options.headers.authorization,'Bearer secret');assert.equal(JSON.parse(calls[0].options.body).model,'compat-model');
});
test('MCP 默认关闭，要求令牌与同源，支持初始化、工具列表和 stdio 配置',async t=>{
  const f=await fixture(t);const config=await f.api('/api/ai/mcp');
  const rpc=async(message,headers={})=>fetch(f.url()+'/mcp',{method:'POST',headers:{'content-type':'application/json',...config.http.headers,...headers},body:JSON.stringify(message)});
  assert.equal((await rpc({jsonrpc:'2.0',id:1,method:'initialize',params:{}})).status,403);
  await f.api('/api/ai/config',{mcpEnabled:true},'PUT');
  const init=await rpc({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}});assert.equal((await init.json()).result.serverInfo.name,'ai-future-comfyui');
  const listed=await (await rpc({jsonrpc:'2.0',id:2,method:'tools/list'})).json();assert.ok(listed.result.tools.some(tool=>tool.name==='comfy_generate'));
  assert.equal((await rpc({jsonrpc:'2.0',id:3,method:'ping'},{Origin:'https://evil.test'})).status,403);
  assert.equal((await rpc({jsonrpc:'2.0',method:'notifications/initialized'})).status,202);
  assert.ok(config.stdio.args[0].endsWith('workbench-mcp.mjs'));
  await f.api('/api/modules/drawing/enable',{});const result=await(await rpc({jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'comfy_status',arguments:{}}})).json();assert.equal(result.result.isError,undefined);
});
test('角色卡可切换到全局连接，子模块不能再改写独立密钥',async t=>{
  const f=await fixture(t,{codexRunner:async()=>({text:'OK'})});
  await f.api('/api/ai/config',{provider:'codex',enabled:true},'PUT');await f.api('/api/modules/cards/enable',{});
  assert.equal((await f.api('/api/modules/cards/studio',{})).httpStatus,200);
  const status=await f.api('/card-studio/api/bridge/llm-status');assert.equal(status.backend,'openai');assert.ok(status.baseUrl.endsWith('/internal/ai/v1'));
  assert.equal((await f.api('/card-studio/api/bridge/llm-config',{backend:'openai',apiKey:'other'})).httpStatus,409);
});

test('导出的 stdio 客户端真实转发 MCP，并在工作台重启后读取新端口',async t=>{
  const f=await fixture(t);await f.api('/api/ai/config',{mcpEnabled:true},'PUT');await f.restart();
  const child=spawn(process.execPath,[fileURLToPath(new URL('../tools/workbench-mcp.mjs',import.meta.url)),join(f.directory,'mcp-connection.json')],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  let output='',error='';child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{error+=chunk;});
  const exited=new Promise((resolveExit,reject)=>{child.on('error',reject);child.on('close',resolveExit);});
  child.stdin.end([{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}},{jsonrpc:'2.0',method:'notifications/initialized'},{jsonrpc:'2.0',id:2,method:'tools/list'}].map(value=>JSON.stringify(value)).join('\n')+'\n');
  assert.equal(await exited,0,error);const replies=output.trim().split('\n').map(line=>JSON.parse(line));assert.equal(replies.length,2);assert.equal(replies[0].result.serverInfo.name,'ai-future-comfyui');assert.ok(replies[1].result.tools.length>=9);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {skinRequestHandler,MAX_REQUEST_BYTES} from '../plugins/dsh-mc-skin/src/transport.mjs';
import {SkinError} from '../modules/mc-skin/contracts.mjs';

const request=value=>new Request('http://localhost/api/ai-future-skin/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});
test('桌面请求传递动作、参数和取消信号',async()=>{
  let seen;const handle=skinRequestHandler({dispatch:async(...args)=>{seen=args;return{jobs:[]};}});
  const result=await handle(request({action:'state',value:{}}));assert.equal(result.status,200);assert.deepEqual(await result.json(),{jobs:[]});assert.equal(seen[0],'state');assert.ok(seen[2] instanceof AbortSignal);
});
test('非法信封和超限请求在进入业务前拒绝',async()=>{
  let called=0;const handle=skinRequestHandler({dispatch:async()=>{called++;}});
  for(const value of [{action:'state',extra:true},[],{action:5},null])assert.equal((await handle(request(value))).status,400);
  const oversized=request({action:'upload',value:{base64:'x'.repeat(MAX_REQUEST_BYTES)}});assert.equal((await handle(oversized)).status,413);assert.equal(called,0);
});
test('业务错误保留状态，未知错误不暴露内部信息',async()=>{
  let error=new SkinError(409,'已有制作任务');const handle=skinRequestHandler({dispatch:async()=>{throw error;}});
  let result=await handle(request({action:'state'}));assert.equal(result.status,409);assert.equal((await result.json()).error,'已有制作任务');
  error=new Error('Bearer secret');result=await handle(request({action:'state'}));assert.equal(result.status,500);assert.ok(!(await result.text()).includes('secret'));
});

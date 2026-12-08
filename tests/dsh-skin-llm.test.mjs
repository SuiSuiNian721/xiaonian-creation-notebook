import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDshCompletion,modelCatalog} from '../plugins/dsh-mc-skin/src/llm.mjs';

const selection={provider:'test',model:'pixel-model'};
const messages=[{role:'system',content:'只输出像素 JSON'},{role:'user',content:'紫色衣服'}];
function runtime(stream){return{listProviders:()=>[{id:'test',name:'测试提供方'}],listModels:async()=>[{id:'pixel-model',name:'测试模型',inputModalities:['text','image']}],resolveModelInfo:async()=>({inputModalities:['text','image']}),stream};}

test('DSH 模型桥把参考图保存成真实附件，收集文本而不是思考文本',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dsh-skin-llm-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'reference.png'),bytes=Buffer.from('image fixture');await writeFile(path,bytes);
  let sent,saved;const llm=runtime(async function*(options){sent=options;yield{type:'reasoning-delta',text:'不应混进JSON'};yield{type:'text-delta',text:'{"ok":true}'};yield{type:'usage',usage:{inputTokens:3,outputTokens:4}};yield{type:'finish',reason:{kind:'stop'}};});
  const complete=createDshCompletion({llm,attachments:{saveImage:async input=>{saved=input;return{id:'image-1'};}}});
  const result=await complete(messages,{modelSelection:selection,images:[{path,mime:'image/png'}]});
  assert.equal(result.text,'{"ok":true}');assert.equal(result.usage.outputTokens,4);assert.equal(sent.system,messages[0].content);
  assert.deepEqual(saved.data,bytes);assert.equal(sent.messages[0].content[1].attachment.id,'image-1');assert.equal(sent.provider,'test');
});

test('无图片能力时拒绝参考图，不悄悄退化为纯文字生成',async()=>{
  let called=false;const llm=runtime(async function*(){called=true;});llm.resolveModelInfo=async()=>({inputModalities:['text']});
  const complete=createDshCompletion({llm,attachments:{}});
  await assert.rejects(complete(messages,{modelSelection:selection,images:[{path:'missing',mime:'image/png'}]}),/图片|视觉/);assert.equal(called,false);
});

test('缺少模型、终止错误和截断均不能被视为成功',async()=>{
  const complete=createDshCompletion({llm:runtime(async function*(){yield{type:'text-delta',text:'{}'};yield{type:'finish',reason:{kind:'max-tokens'}};})});
  await assert.rejects(complete(messages,{}),/模型/);
  await assert.rejects(complete(messages,{modelSelection:selection}),/截断|长度/);
  const failing=createDshCompletion({llm:runtime(async function*(){yield{type:'finish',reason:{kind:'error',failure:{code:'AUTH',message:'secret'}}};})});
  await assert.rejects(failing(messages,{modelSelection:selection}),error=>/模型请求失败/.test(error.message)&&!error.message.includes('secret'));
});

test('取消传到DSH，迟到文本不能作为有效结果',async()=>{
  const abort=new AbortController();let sentSignal;
  const complete=createDshCompletion({llm:runtime(async function*(options){sentSignal=options.signal;abort.abort();yield{type:'text-delta',text:'{}'};yield{type:'finish',reason:{kind:'stop'}};})});
  await assert.rejects(complete(messages,{modelSelection:selection,signal:abort.signal}),/取消/);assert.equal(sentSignal.aborted,true);
});

test('目录列出实际模型，单个提供方失败不泄露其内部错误',async()=>{
  const llm=runtime();llm.listProviders=()=>[{id:'test',name:'正常'},{id:'broken',name:'离线'}];
  llm.listModels=async id=>{if(id==='broken')throw new Error('Bearer secret');return[{id:'pixel-model',name:'皮肤模型',inputModalities:['text']}];};
  const result=await modelCatalog(llm);assert.equal(result.models.length,1);assert.equal(result.errors.length,1);assert.ok(!JSON.stringify(result).includes('secret'));
});

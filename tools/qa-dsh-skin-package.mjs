import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {skinFixture} from './skin-qa-fixture.mjs';

const stage=resolve(process.argv[2]);
const directory=resolve(process.argv[3]||'artifacts/dsh-skin/package-qa');
await mkdir(directory,{recursive:true});
const {createSkinHost}=await import(pathToFileURL(join(stage,'lib/host.mjs')));
const llm={listProviders:()=>[{id:'fixture',name:'确定性测试夹具'}],listModels:async()=>[{id:'fixture',name:'像素验收夹具',inputModalities:['text','image']}],resolveModelInfo:async()=>({inputModalities:['text','image']}),async* stream(){yield{type:'text-delta',text:JSON.stringify(skinFixture())};yield{type:'finish',reason:{kind:'stop'}};}};
const host=await createSkinHost({dataDir:directory,llm,attachments:{saveImage:async()=>({id:'fixture'})}});
let report;
try{
  const dispatch=(action,value)=>host.controller.dispatch(action,value);
  const state=await dispatch('check',{});assert.equal(state.runtime.available,true,JSON.stringify(state.runtime));
  await dispatch('saveConfig',{provider:'fixture',model:'fixture',pythonPath:'',workspacePath:'',skinPath:''});
  let job=await dispatch('submit',{requestId:randomUUID(),name:'桌面验收夹具',instruction:'确定性像素夹具，用于验证导入、预览与下载，不是真实 AI 生成。',model:'slim',eyeTemplate:'eye_A',referenceIds:[]});
  const deadline=Date.now()+60000;
  while(['queued','designing','rendering'].includes(job.status)&&Date.now()<deadline){await new Promise(done=>setTimeout(done,150));job=await dispatch('job',{id:job.id});}
  assert.equal(job.status,'completed',job.error);
  const output=await dispatch('readFile',{id:job.id,filename:'skin.png'}),bytes=Buffer.from(output.base64,'base64');
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const upload=await dispatch('upload',{fileName:'fixture.png',base64:output.base64,kind:'skin',model:'slim'});
  const readback=await dispatch('readUpload',{id:upload.id});assert.equal(readback.base64,output.base64);
  await writeFile(join(directory,'fixture.png'),bytes);
  const manifest=JSON.parse(Buffer.from((await dispatch('readFile',{id:job.id,filename:'manifest.json'})).base64,'base64'));
  assert.equal(manifest.png_readback_verified,true);
  const sha256=createHash('sha256').update(bytes).digest('hex');assert.equal(manifest.output_sha256,sha256);
  report={fixture:true,realModel:false,jobId:job.id,uploadId:upload.id,sha256,runtime:state.runtime,packageRoot:stage};
  // Keep the test history for the isolated desktop UI, with model choice cleared.
  await dispatch('saveConfig',{provider:'',model:'',pythonPath:'',workspacePath:'',skinPath:''});
}finally{await host.close();}
const reopened=await createSkinHost({dataDir:directory,llm});
try{assert.equal(reopened.service.job(report.jobId).status,'completed');}finally{await reopened.close();}
await writeFile(join(directory,'package-qa.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify(report,null,2));

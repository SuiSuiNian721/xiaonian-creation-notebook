import {createDrawingHost} from './service.mjs';

const config=JSON.parse(process.env.AI_FUTURE_DRAWING_CONFIG||'{}');
const host=await createDrawingHost(config);
let buffer=Buffer.alloc(0),stopping=false,queued=0;
const MAX=3*1024*1024;
async function stop(){if(stopping)return;stopping=true;process.stdin.pause();await host.close();process.exitCode=0;process.stdin.destroy();}
function send(value){if(value)process.stdout.write(JSON.stringify(value)+'\n');}
process.stdin.on('data',chunk=>{
  buffer=Buffer.concat([buffer,chunk]);
  let index;
  while((index=buffer.indexOf(10))>=0){
    const line=buffer.subarray(0,index);buffer=buffer.subarray(index+1);
    if(!line.length)continue;
    if(line.length>MAX||queued>=32){send({jsonrpc:'2.0',id:null,error:{code:-32600,message:'请求过大或队列已满。'}});void stop();return;}
    let message;try{message=JSON.parse(line.toString('utf8'));}catch{send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'无效 JSON。'}});continue;}
    if(!message||typeof message!=='object'||Array.isArray(message)||message.jsonrpc!=='2.0'||typeof message.method!=='string'){send({jsonrpc:'2.0',id:message?.id??null,error:{code:-32600,message:'无效 JSON-RPC。'}});continue;}
    if(message.id===undefined)continue;
    queued++;void host.rpc(message).then(send,error=>send({jsonrpc:'2.0',id:message.id,error:{code:-32603,message:error.message}})).finally(()=>queued--);
  }
  if(buffer.length>MAX){process.stderr.write('MCP 输入超过上限。\n');void stop();}
});
process.stdin.on('end',()=>void stop());
process.on('SIGTERM',()=>void stop());process.on('SIGINT',()=>void stop());

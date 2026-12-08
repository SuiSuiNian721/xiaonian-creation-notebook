import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

// stdout belongs exclusively to MCP JSON-RPC. The connection file is re-read per
// request so clients can continue after the workbench restarts on a new port.
const connectionFile=process.argv[2];
const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
for await(const line of lines){
  if(!line.trim())continue;
  let request;
  try{
    if(Buffer.byteLength(line)>2*1024*1024)throw new Error('MCP 请求超过 2 MiB。');
    request=JSON.parse(line);
    const {url,token}=JSON.parse(await readFile(connectionFile,'utf8'));
    const address=new URL(url);
    if(!['127.0.0.1','[::1]'].includes(address.hostname)||address.protocol!=='http:')throw new Error('工作台连接记录无效。');
    const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream',authorization:'Bearer '+token,'mcp-protocol-version':'2025-06-18'},body:line,signal:AbortSignal.timeout(180000)});
    if(response.status===202)continue;
    if(!response.ok)throw new Error(`工作台 MCP 返回 ${response.status}，请启动工作台并启用 MCP。`);
    process.stdout.write(JSON.stringify(await response.json())+'\n');
  }catch(error){if(request?.id!==undefined)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32000,message:error.message}})+'\n');else process.stderr.write(error.message+'\n');}
}

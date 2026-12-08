import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdir,lstat,readFile} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';
import {ComfyDrawing} from '../../../framework/drawing.mjs';
import {DRAWING_TOOLS,drawingRpc} from '../../../framework/drawing-mcp.mjs';
import {fields,identifier,text} from '../../../framework/contracts.mjs';
import {runtimeLocalPath} from '../../../framework/drawing-runtime.mjs';
import {DrawingManager} from '../../../framework/drawing-manager.mjs';
import {DrawingCompletion} from '../../../framework/drawing-completion.mjs';
import {RESOURCE_TOOLS,resourceCall} from './resources.mjs';

const errorResult=(id,error)=>({jsonrpc:'2.0',id,result:{isError:true,content:[{type:'text',text:error.message}]}});
const extraTools=[
  {name:'comfy_image',description:'读取本插件已经归档的图片，返回图片内容和实际本地路径。',inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false},annotations:{readOnlyHint:true}},
  {name:'comfy_workflow_import_file',description:'从用户指定的本地 JSON 文件导入工作流副本，校验真实节点；不开始生成。',inputSchema:{type:'object',properties:{path:{type:'string'},name:{type:'string'}},required:['path','name'],additionalProperties:false}},
];
const tools=[...DRAWING_TOOLS.map(t=>({...t,description:t.description.replaceAll('工作台','插件')})),...extraTools,...RESOURCE_TOOLS];

export async function createDrawingHost({dataDir,serviceUrl='http://127.0.0.1:8188',comfyPath='',fetchImpl=fetch,WebSocketImpl=WebSocket}={}){
  if(!dataDir||!isAbsolute(dataDir))throw new Error('绘图插件需要独立的绝对资料路径。');
  const directory=await runtimeLocalPath(dataDir,'插件资料目录');await mkdir(directory,{recursive:true});
  const file=join(directory,'drawing.sqlite');
  const info=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
  if(info&&(!info.isFile()||info.isSymbolicLink()))throw new Error('绘图数据库必须是普通文件。');
  const db=new DatabaseSync(file);let drawing,manager,completion,owns=false;const token=randomUUID();
  try{
    db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS plugin_owner(id INTEGER PRIMARY KEY CHECK(id=1),pid INTEGER,token TEXT); CREATE TABLE IF NOT EXISTS plugin_settings(key TEXT PRIMARY KEY,value TEXT); CREATE TABLE IF NOT EXISTS plugin_events(id INTEGER PRIMARY KEY,data TEXT);');
    db.exec('BEGIN IMMEDIATE');
    try{
      const owner=db.prepare('SELECT pid FROM plugin_owner WHERE id=1').get();
      if(owner){let alive=true;try{process.kill(owner.pid,0);}catch(e){if(e.code==='ESRCH')alive=false;}if(alive)throw new Error('此绘图插件资料已被另一实例使用。');}
      db.prepare('INSERT OR REPLACE INTO plugin_owner VALUES(1,?,?)').run(process.pid,token);db.exec('COMMIT');owns=true;
    }catch(e){db.exec('ROLLBACK');throw e;}
    const config={serviceUrl,comfyPath,outputPath:''};
    const store={db,
      module:id=>{if(id!=='drawing')throw new Error('模块不匹配');return {config,configRevision:1};},
      getSetting:key=>{const row=db.prepare('SELECT value FROM plugin_settings WHERE key=?').get(key);return row?JSON.parse(row.value):null;},
      setSetting:(key,value)=>db.prepare('INSERT OR REPLACE INTO plugin_settings VALUES(?,?)').run(key,JSON.stringify(value)),
      event:value=>{db.prepare('INSERT INTO plugin_events(data) VALUES(?)').run(JSON.stringify(value));db.exec('DELETE FROM plugin_events WHERE id NOT IN (SELECT id FROM plugin_events ORDER BY id DESC LIMIT 200)');},
      requireCharacter:()=>{throw new Error('当前插件未接入角色资料，请省略 characterId。');},
    };
    drawing=new ComfyDrawing({store,dataDir:directory,fetchImpl,WebSocketImpl});
    manager=new DrawingManager({drawing,store,dataDir:directory,fetchImpl});
    completion=new DrawingCompletion({drawing,manager,store,dataDir:directory,fetchImpl});
    let closing=false,closed;const pending=new Set();
    async function dispatch(message){
      if(closing)return errorResult(message?.id??null,new Error('绘图插件正在关闭。'));
      if(message?.method==='initialize')return {jsonrpc:'2.0',id:message.id,result:{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'ai-future-drawing',version:'0.2.0'},instructions:'这是从 AI-未来工作台提取的绘图模块，由 DSH 插件拥有。先 comfy_connect，再读取实际节点。缺依赖时使用 comfy_workflow_complete 建报告，查询完成后搜索来源，向用户展示候选和计划，再按明确选择下载或安装。comfy_completion_copy 另存副本后重新导入并检查；安装节点后须重新启动、连接并检查真实 object_info，不能只凭磁盘文件宣称补齐。生成使用唯一 UUID requestId，超时先查原任务，不重复提交。comfy_job refresh=true 查询完成后用 comfy_image 获取图片。不要调用 shell 或其他 ComfyUI 工具绕过本模块。'}};
      if(message?.method==='tools/list')return {jsonrpc:'2.0',id:message.id,result:{tools}};
      if(message?.method!=='tools/call')return drawingRpc(message,drawing,()=>true);
      try{
        const {name,arguments:args={}}=message.params||{};
        const tool=tools.find(t=>t.name===name);if(!tool)throw new Error('本版插件未提供此工具。');
        fields(args,Object.keys(tool.inputSchema.properties));
        for(const key of tool.inputSchema.required||[])if(args[key]===undefined)throw new Error(`缺少 ${key}`);
        if(RESOURCE_TOOLS.some(t=>t.name===name)){
          const value=await resourceCall(name,args,{drawing,manager});
          return {jsonrpc:'2.0',id:message.id,result:{content:[{type:'text',text:JSON.stringify(value)}]}};
        }
        if(name==='comfy_image'){
          const image=await drawing.image(identifier(args.id));
          if(image.bytes.length>20*1024*1024)throw new Error('图片超过 20 MiB，请从插件资料目录读取。');
          return {jsonrpc:'2.0',id:message.id,result:{content:[{type:'text',text:JSON.stringify({id:image.id,mime:image.mime,path:join(directory,'drawing/images',image.filename),sha256:image.sha256})},{type:'image',mimeType:image.mime,data:image.bytes.toString('base64')}]}};
        }
        if(name==='comfy_workflow_import_file'){
          const path=await runtimeLocalPath(text(args.path,'工作流路径',4096),'工作流路径');
          const stat=await lstat(path);if(!stat.isFile()||stat.size>2*1024*1024||!path.toLowerCase().endsWith('.json'))throw new Error('请选择不超过 2 MiB 的 JSON 工作流文件。');
          const result=await drawing.importWorkflow({name:text(args.name,'工作流名称',200),document:JSON.parse(await readFile(path,'utf8'))});
          return {jsonrpc:'2.0',id:message.id,result:{content:[{type:'text',text:JSON.stringify(result)}]}};
        }
        const reply=await drawingRpc(message,drawing,()=>true,completion);
        if(!reply?.result?.isError&&['comfy_status','comfy_job','comfy_generate'].includes(name)){
          const value=JSON.parse(reply.result.content[0].text);
          for(const job of value.jobs||[value])for(const image of job.images||[]){delete image.url;image.path=join(directory,'drawing/images',image.filename);image.readTool='comfy_image';}
          reply.result.content[0].text=JSON.stringify(value);
        }
        return reply;
      }catch(error){return errorResult(message.id,error);}
    }
    return {directory,drawing,
      rpc(message){if(closing)return Promise.resolve(errorResult(message?.id??null,new Error('绘图插件正在关闭。')));const run=Promise.resolve().then(()=>dispatch(message));pending.add(run);run.finally(()=>pending.delete(run)).catch(()=>{});return run;},
      close(){if(closed)return closed;closing=true;closed=(async()=>{await Promise.allSettled([completion.close(),manager.close(),drawing.close()]);await Promise.allSettled([...pending]);db.prepare('DELETE FROM plugin_owner WHERE token=?').run(token);db.close();})();return closed;},
    };
  }catch(error){await completion?.close();await manager?.close();await drawing?.close();if(owns)db.prepare('DELETE FROM plugin_owner WHERE token=?').run(token);db.close();throw error;}
}

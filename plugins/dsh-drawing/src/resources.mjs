// 仅适配 MCP 参数；资源管理、下载、快照及运行设置继续使用工作台原业务。
const string={type:'string'},boolean={type:'boolean'};
const object=properties=>({type:'object',properties,additionalProperties:false});
const tool=(name,description,properties={},required=[],readOnlyHint=false)=>({name,description,inputSchema:{...object(properties),required},annotations:{readOnlyHint}});
export const RESOURCE_TOOLS=[
  tool('comfy_manager_state','读取模型库存、下载、环境任务和快照记录。',{},[],true),
  tool('comfy_inventory','扫描本地 ComfyUI 的模型、节点仓库及 Git 状态。',{},[],true),
  tool('comfy_manager_plan','预览节点安装、更新、启停、依赖安装或快照恢复计划。先向用户展示 changes 和 warnings；不执行安装。',{operation:{type:'string',enum:['install-plugin','update','disable-plugin','enable-plugin','dependencies','restore']},url:string,name:string,repositoryId:string,revision:string,snapshotId:string},['operation'],true),
  tool('comfy_manager_apply','用户同意具体计划后应用 planId。要求 ComfyUI 已退出，先保存快照，不执行 install.py；依赖安装单独预览确认。',{planId:string},['planId']),
  tool('comfy_manager_logs','读取管理任务进度和日志。',{id:string},['id'],true),
  tool('comfy_snapshot_create','创建环境快照。只保存配置、Git 状态与依赖清单，不备份模型或 Python 环境。',{name:string}),
  tool('comfy_snapshot_get','读取快照详情。',{id:string},['id'],true),
  tool('comfy_download_start','按用户选择的模型直链下载，校验 SHA256、不覆盖同名文件。无 sha256 时只计算本地哈希，不代表来源可信。',{requestId:string,url:string,category:string,filename:string,sha256:string},['requestId','url','category','filename']),
  tool('comfy_download_get','读取下载进度、实际 SHA256、验证状态和本地路径。',{id:string},['id'],true),
  tool('comfy_download_pause','暂停指定模型下载，保留续传资料。',{id:string},['id']),
  tool('comfy_download_resume','继续指定下载；restart=true 将重新下载该任务。',{id:string,restart:boolean},['id']),
  tool('comfy_runtime_state','读取启动设置、可用字段、环境诊断和进程状态。',{},[],true),
  tool('comfy_runtime_settings','保存启动设置；先从 comfy_runtime_state 的 fields 读取支持项和类型。',{settings:{type:'object'}},['settings']),
  tool('comfy_runtime_diagnose','用已选 Python 实际检查 ComfyUI 环境和支持的启动参数。',{},[],true),
  tool('comfy_runtime_launch','按当前设置启动本地 ComfyUI；已有服务可用时只连接。'),
  tool('comfy_runtime_logs','读取 ComfyUI 启动日志。',{},[],true),
  tool('comfy_runtime_stop_preview','检查 ComfyUI 进程身份，预览停止范围；不结束进程。',{},[],true),
  tool('comfy_runtime_stop_confirm','用户确认停止范围后，用预览 token 停止已核实的进程，token 两分钟过期。',{token:string},['token']),
];

export async function resourceCall(name,args,{drawing,manager}){
  switch(name){
    case 'comfy_manager_state':return manager.state();
    case 'comfy_inventory':return manager.inventory();
    case 'comfy_manager_plan':return manager.plan(args);
    case 'comfy_manager_apply':return manager.apply(args);
    case 'comfy_manager_logs':return manager.logs(args.id);
    case 'comfy_snapshot_create':return manager.snapshot(args);
    case 'comfy_snapshot_get':return manager.snapshotById(args.id);
    case 'comfy_download_start':return manager.downloads.start(args);
    case 'comfy_download_get':return manager.downloads.get(args.id);
    case 'comfy_download_pause':return manager.downloads.pause(args.id);
    case 'comfy_download_resume':return manager.downloads.resume(args.id,args.restart===undefined?{}:{restart:args.restart});
    case 'comfy_runtime_state':return drawing.runtime.state();
    case 'comfy_runtime_settings':manager.assertIdle();return drawing.runtime.saveSettings(args.settings);
    case 'comfy_runtime_diagnose':return drawing.runtime.diagnose();
    case 'comfy_runtime_launch':manager.assertIdle();return drawing.launch();
    case 'comfy_runtime_logs':return drawing.runtime.logs();
    case 'comfy_runtime_stop_preview':return drawing.prepareStop();
    case 'comfy_runtime_stop_confirm':return drawing.confirmStop(args);
    default:throw new Error('找不到资源管理工具。');
  }
}

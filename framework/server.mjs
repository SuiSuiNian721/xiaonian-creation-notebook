import { createServer } from 'node:http';
import { lstat, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WorkbenchStore } from './store.mjs';
import { Installations } from './installations.mjs';
import { CardStudio } from './card-studio.mjs';
import { ComfyDrawing } from './drawing.mjs';
import { SharedAI } from './shared-ai.mjs';
import { MinecraftCompanion } from './mc-play.mjs';
import { drawingRpc } from './drawing-mcp.mjs';
import { MinecraftSkin } from './mc-skin.mjs';
import { skinSkillRoot } from './mc-skin-runtime.mjs';
import { MAX_BODY_BYTES, WorkbenchError, object, fields, identifier, knownModule, configValues, newCharacter, importedCharacter, publicEvent } from './contracts.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mimeTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function json(res, status, value) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

function body(req, limit = MAX_BODY_BYTES) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    req.resume();
    throw new WorkbenchError(415, '请使用 application/json 请求。');
  }
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    throw new WorkbenchError(413, `请求正文超过 ${limit / 1024 / 1024} MiB。`);
  }
  // 不使用 async iterator 提前退出，以免分块超限时自动销毁连接，丢失 JSON 错误响应。
  return new Promise((resolveBody, reject) => {
    let size = 0;
    let finished = false;
    let chunks = [];
    req.on('data', chunk => {
      if (finished) return;
      size += chunk.length;
      if (size > limit) {
        finished = true; chunks = [];
        reject(new WorkbenchError(413, `请求正文超过 ${limit / 1024 / 1024} MiB。`));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (finished) return;
      finished = true;
      try {
        const decoded = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
        resolveBody(object(JSON.parse(decoded)));
      } catch (error) { reject(error instanceof WorkbenchError ? error : new WorkbenchError(400, '请求正文不是有效的 UTF-8 JSON。')); }
    });
    req.on('error', () => { if (!finished) { finished = true; reject(new WorkbenchError(400, '读取请求失败。')); } });
    req.on('aborted', () => { if (!finished) { finished = true; reject(new WorkbenchError(400, '请求已中断。')); } });
  });
}

function within(directory, candidate) {
  const path = relative(directory, candidate);
  return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

async function staticFile(req, res, pathname, staticDir) {
  const candidate = resolve(staticDir, `.${pathname === '/' ? '/index.html' : pathname}`);
  let actual;
  try {
    const directory = await realpath(staticDir);
    actual = await realpath(candidate);
    if (!within(directory, actual) || !(await stat(actual)).isFile()) throw new Error('outside');
  } catch { throw new WorkbenchError(404, '找不到这个页面。'); }
  const mime = mimeTypes[extname(actual).toLowerCase()];
  if (!mime) throw new WorkbenchError(404, '不支持访问这个文件。');
  let bytes;
  try { bytes = await readFile(actual); } catch { throw new WorkbenchError(404, '找不到这个文件。'); }
  res.writeHead(200, { 'content-type': mime, 'content-length': bytes.length, 'cache-control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

function localPathForCheck(value) {
  // 先按文字拒绝共享和设备路径，不能先 stat / realpath 再判断。
  if (/^[\\/]{2}/.test(value)) return null;
  if (process.platform === 'win32') {
    if (!/^[A-Za-z]:[\\/]/.test(value) || value.slice(2).includes(':')) return null;
  } else if (!isAbsolute(value)) return null;
  return resolve(value);
}

async function entryWithoutLinks(path) {
  const root = parse(path).root;
  let current = root;
  let entry = await lstat(current);
  if (entry.isSymbolicLink()) return null;
  for (const component of path.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, component);
    entry = await lstat(current);
    if (entry.isSymbolicLink()) return null;
  }
  // 末级也使用 lstat 的结果，避免检查完成后再用 stat 跟随链接。
  return entry;
}

async function checkPaths(store, definition) {
  const snapshot = store.module(definition.id);
  const entries = await Promise.all(definition.settings.map(async setting => {
    const value = snapshot.config[setting.key];
    let status;
    let message;
    if (!value) { status = 'empty'; message = '尚未填写。'; }
    else if (setting.type === 'url') { status = 'unchecked'; message = '网址格式有效；未连接服务。'; }
    else if (setting.type === 'text') { status = 'unchecked'; message = '已保存文字，无需路径检查。'; }
    else if (!localPathForCheck(value)) { status = 'unchecked'; message = '仅检查普通本地磁盘的绝对路径；网络共享、设备路径和相对路径暂不检查。'; }
    else {
      try {
        const entry = await entryWithoutLinks(localPathForCheck(value));
        if (entry === null) { status = 'unchecked'; message = '链接路径暂不检查，请填写实际本地路径。'; }
        else {
          const matches = setting.pathKind === 'file' ? entry.isFile() : setting.pathKind === 'directory' ? entry.isDirectory() : entry.isFile() || entry.isDirectory();
          status = matches ? 'valid' : 'wrong-type';
          message = matches ? '路径存在且类型正确。' : setting.pathKind === 'file' ? '此处需要一个文件。' : '此处需要一个目录。';
        }
      } catch (error) {
        status = ['ENOENT', 'ENOTDIR'].includes(error.code) ? 'missing' : 'unchecked';
        message = status === 'missing' ? '找不到此路径。' : '当前无法读取此路径，请检查访问权限。';
      }
    }
    return [setting.key, { status, message, checkedAt: new Date().toISOString() }];
  }));
  return { checks: store.applyChecks(definition.id, snapshot.configRevision, Object.fromEntries(entries)) };
}

export async function createWorkbench({ dataDir = join(root, 'data-workbench'), port = 0, host = '127.0.0.1', staticDir = join(root, 'public-workbench'), resourceCatalog, installationAdapters, chooseDirectory, openArtifactDirectory, drawingOptions = {}, aiOptions = {}, skinOptions = {}, minecraftOptions = {}, openComfyUI, openMinecraftAuth } = {}) {
  if (!['127.0.0.1', '::1'].includes(host)) throw new WorkbenchError(400, '工作台仅允许绑定本机回环地址。');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new WorkbenchError(400, '本地服务端口无效。');
  const store = new WorkbenchStore(resolve(dataDir));
  const installations = new Installations({ store, dataDir: resolve(dataDir), resourceCatalog, installationAdapters, chooseDirectory });
  const sharedAI = new SharedAI({store,dataDir:resolve(dataDir),...aiOptions});await sharedAI.initialize();
  const cardStudio = new CardStudio({ dataDir:resolve(dataDir), onOpenArtifacts:openArtifactDirectory, sharedConfig:()=>store.getSetting('ai.sharedConfigured')?sharedAI.studioConfig(appUrl):null });
  const drawing = new ComfyDrawing({ store, dataDir:resolve(dataDir), ...drawingOptions });
  const minecraft = new MinecraftCompanion({ store, dataDir:resolve(dataDir), sharedAI, ...minecraftOptions });
  const mcSkin = new MinecraftSkin({store,dataDir:resolve(dataDir),sharedAI,...skinOptions});
  const pending = new Set();
  let expectedHost;
  let appUrl;
  let closed;

  async function handle(req, res) {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('cross-origin-resource-policy', 'same-origin');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    try {
      if (req.headers.host !== expectedHost || (req.headers.origin && req.headers.origin !== appUrl) || req.headers['sec-fetch-site'] === 'cross-site') throw new WorkbenchError(403, '只允许工作台的本机同源访问。');
      let url;
      let pathname;
      try {
        if (!req.url.startsWith('/') || req.url.startsWith('//')) throw new Error('invalid target');
        url = new URL(req.url, appUrl);
        pathname = decodeURIComponent(req.url.split('?')[0]);
      } catch { throw new WorkbenchError(400, '请求路径无效。'); }
      if (pathname.includes('\\') || /[\u0000-\u001f\u007f:]/.test(pathname) || pathname.split('/').some(part => part === '..' || part === '.')) throw new WorkbenchError(400, '请求路径无效。');
      if(pathname==='/mcp'){
        if(!sharedAI.config().mcpEnabled||req.headers.authorization!=='Bearer '+sharedAI.mcpToken)throw new WorkbenchError(403,'MCP 尚未启用或令牌无效。');
        if(req.method!=='POST')throw new WorkbenchError(405,'此 MCP 不提供 SSE 订阅，请使用 POST。');
        if(req.headers['mcp-protocol-version']&&!['2025-06-18','2025-03-26'].includes(req.headers['mcp-protocol-version']))throw new WorkbenchError(400,'不支持此 MCP 协议版本。');
        const result=await drawingRpc(await body(req),drawing,()=>store.module('drawing').enabled);
        if(result===null){res.writeHead(202);return res.end();}return json(res,200,result);
      }
      if(pathname==='/api/ai/mcp'&&req.method==='GET')return json(res,200,{enabled:sharedAI.config().mcpEnabled,http:{url:appUrl+'/mcp',headers:{Authorization:'Bearer '+sharedAI.mcpToken}},stdio:{command:process.execPath,args:[join(root,'tools/workbench-mcp.mjs'),join(resolve(dataDir),'mcp-connection.json')],env:{ELECTRON_RUN_AS_NODE:'1'}}});
      if (pathname==='/internal/mc-play/ai/v1/chat/completions') {
        if(req.method!=='POST')throw new WorkbenchError(405,'需要 POST 请求。');
        const value=await body(req);
        const token=req.headers.authorization?.startsWith('Bearer ')?req.headers.authorization.slice(7):'';
        const result=await minecraft.complete(token,value.messages);
        return json(res,200,{choices:[{index:0,message:{role:'assistant',content:result.text},finish_reason:'stop'}],usage:result.usage});
      }
      if (pathname==='/internal/ai/v1/chat/completions') {
        if(req.headers.authorization!=='Bearer '+sharedAI.token)throw new WorkbenchError(403,'共用 AI 连接令牌无效。');
        if(req.method!=='POST')throw new WorkbenchError(405,'需要 POST 请求。');
        const value=await body(req);const result=await sharedAI.complete(value.messages,{moduleId:'cards'});
        if(value.stream){res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'});res.end(`data: ${JSON.stringify({choices:[{index:0,delta:{role:'assistant',content:result.text},finish_reason:null}]})}\n\ndata: ${JSON.stringify({choices:[{index:0,delta:{},finish_reason:'stop'}],usage:result.usage})}\n\ndata: [DONE]\n\n`);return;}
        return json(res,200,{choices:[{index:0,message:{role:'assistant',content:result.text},finish_reason:'stop'}],usage:result.usage});
      }
      if(pathname==='/api/ai/config'){
        if(req.method==='GET')return json(res,200,sharedAI.publicConfig());
        if(req.method!=='PUT')throw new WorkbenchError(405,'需要 PUT 请求。');
        const result=sharedAI.save(await body(req));await cardStudio.syncSharedAI();return json(res,200,result);
      }
      if(pathname==='/api/ai/test'&&req.method==='POST'){fields(await body(req),[]);const result=await sharedAI.complete([{role:'user',content:'仅回复 OK。'}]);return json(res,200,{ok:true,text:result.text});}
      if(pathname==='/api/ai/chat'&&req.method==='POST'){const value=await body(req);fields(value,['moduleId','messages']);const id=knownModule(value.moduleId).id;if(!store.module(id).enabled)throw new WorkbenchError(409,'请先添加此模块。');return json(res,200,await sharedAI.complete(value.messages,{moduleId:id}));}
      if(store.getSetting('ai.sharedConfigured')&&pathname==='/card-studio/api/bridge/llm-config')throw new WorkbenchError(409,'请在工作台设置中修改共用 AI 连接。');
      if (pathname === '/api/modules/cards/studio' || pathname.startsWith('/card-studio/')) {
        if (!store.module('cards').enabled) throw new WorkbenchError(409, '请先添加角色卡模块。');
        if (pathname === '/api/modules/cards/studio') {
          if (req.method !== 'POST') throw new WorkbenchError(405, '此接口需要 POST 请求。');
          fields(await body(req), []);
          try { return json(res, 200, await cardStudio.start()); }
          catch (error) { throw new WorkbenchError(error.statusCode || error.status || 503, error.message); }
        }
        return await cardStudio.proxy(req,res);
      }
      if(pathname.startsWith('/api/modules/mc-skin/')&&!/^\/api\/modules\/mc-skin\/(resources(?:\/|$)|enable$|disable$|open$|config$|check-paths$)/.test(pathname)){
        if(!store.module('mc-skin').enabled)throw new WorkbenchError(409,'请先添加 MC 皮肤模块。');
        const action=pathname.slice('/api/modules/mc-skin/'.length);
        if(action==='state'&&req.method==='GET')return json(res,200,await mcSkin.state());
        const uploaded=action.match(/^uploads\/([A-Za-z0-9-]+)$/);
        const file=action.match(/^files\/([A-Za-z0-9-]+)\/([A-Za-z0-9.-]+)$/);
        if(req.method==='GET'&&(uploaded||file)){
          const result=uploaded?await mcSkin.uploadedImage(uploaded[1]):await mcSkin.file(file[1],file[2]);
          res.writeHead(200,{'content-type':result.mime,'content-length':result.bytes.length,'cache-control':'private, max-age=31536000, immutable',...(url.searchParams.get('download')==='1'?{'content-disposition':`attachment; filename="${result.filename}"`}:{})});return res.end(result.bytes);
        }
        if(action==='vendor/skinview3d.js'&&req.method==='GET'){
          const bytes=await readFile(join(skinSkillRoot,'assets/vendor/skinview3d.bundle.js'));res.writeHead(200,{'content-type':'text/javascript; charset=utf-8','cache-control':'private, max-age=86400'});return res.end(bytes);
        }
        const job=action.match(/^jobs\/([A-Za-z0-9-]+)(?:\/(cancel|approve))?$/);
        if(job&&!job[2]&&req.method==='GET')return json(res,200,mcSkin.job(job[1]));
        if(req.method!=='POST')throw new WorkbenchError(405,'此皮肤接口需要 POST 请求。');
        const value=await body(req,action==='uploads'?12*1024*1024:MAX_BODY_BYTES);
        if(action==='uploads')return json(res,200,await mcSkin.upload(value));
        if(action==='import-configured')return json(res,200,await mcSkin.importConfigured(value));
        if(action==='jobs')return json(res,200,await mcSkin.submit(value));
        fields(value,[]);
        if(action==='runtime/check')return json(res,200,await mcSkin.check());
        if(job?.[2])return json(res,200,mcSkin[job[2]](job[1]));
        throw new WorkbenchError(404,'找不到这个皮肤接口。');
      }
      if (pathname.startsWith('/api/modules/drawing/') && !/^\/api\/modules\/drawing\/(resources(?:\/|$)|enable$|disable$|open$|config$|check-paths$)/.test(pathname)) {
        if (!store.module('drawing').enabled) throw new WorkbenchError(409, '请先添加角色绘图模块。');
        const action = pathname.slice('/api/modules/drawing/'.length);
        const image = action.match(/^images\/([A-Za-z0-9-]+)$/);
        if (req.method === 'GET' && image) {
          const result = await drawing.image(image[1]);
          res.writeHead(200, { 'content-type':result.mime, 'content-length':result.bytes.length, 'cache-control':'private, max-age=31536000, immutable', ...(url.searchParams.get('download') === '1' ? {'content-disposition':`attachment; filename="${result.filename}"`} : {}) });
          return res.end(result.bytes);
        }
        if (req.method === 'GET' && action === 'state') return json(res, 200, drawing.state());
        if (req.method === 'GET' && action === 'workflows') return json(res, 200, {workflows:drawing.workflows()});
        const workflow = action.match(/^workflows\/([A-Za-z0-9-]+)(?:\/(export))?$/);
        if (req.method === 'GET' && workflow) { const item=drawing.workflow(workflow[1]); return json(res, 200, workflow[2] ? item.prompt : item); }
        if (req.method !== 'POST') throw new WorkbenchError(405, '此绘图接口需要 POST 请求。');
        const value = await body(req, action === 'uploads' ? 25 * 1024 * 1024 : MAX_BODY_BYTES);
        let result;
        if (action === 'workflows/import') result = await drawing.importWorkflow(value);
        else if (action === 'workflows/open') { fields(value,['key']); result=await drawing.importFile(value.key); }
        else if (action === 'uploads') result = await drawing.upload(value);
        else if (action === 'jobs') result = await drawing.submit(value);
        else if (/^jobs\/[A-Za-z0-9-]+\/(refresh|cancel)$/.test(action)) { fields(value,[]); const [,id,operation]=action.split('/'); result=await drawing[operation==='refresh'?'syncJob':'cancel'](id); }
        else if(action==='assistant'){
          fields(value,['instruction','workflowId','history']);drawing.connected();
          const instruction=typeof value.instruction==='string'&&value.instruction.length<=12000?value.instruction.trim():'';if(!instruction)throw new WorkbenchError(400,'请填写工作流需求。');
          const workflow=value.workflowId?drawing.workflow(value.workflowId):null;
          const types=workflow?[...new Set(Object.values(workflow.prompt).map(node=>node.class_type))]:Object.keys(drawing.schema).filter(name=>/KSampler|TextEncode|LoadImage|Loader|Empty.*Latent|SaveImage|PreviewImage/.test(name)).slice(0,40);
          const definitions=Object.fromEntries(types.map(name=>[name,drawing.schema[name]]));
          result=await sharedAI.complete([{role:'system',content:'你是 ComfyUI 工作流助手。依据提供的实际节点定义生成或修改工作流。返回一个 JSON 对象：{"explanation":"简体中文说明","workflow":{API格式节点图}}。只使用已有节点，不猜测模型文件；原工作流的身份、画面要求与连接应按用户指令保留。生成工作流不代表执行。'},...(Array.isArray(value.history)?value.history.slice(-12).filter(m=>['user','assistant'].includes(m?.role)&&typeof m.content==='string').map(m=>({role:m.role,content:m.content.slice(0,16000)})):[]),{role:'user',content:JSON.stringify({instruction,currentWorkflow:workflow?.prompt||null,nodes:definitions})}],{moduleId:'drawing'});
          let candidate;try{candidate=JSON.parse(result.text.replace(/^\s*```(?:json)?\s*/,'').replace(/\s*```\s*$/,''));}catch{}
          result={...result,explanation:candidate?.explanation||result.text,workflow:candidate?.workflow||null};
        }
        else { fields(value,[]); if (action==='connect') result=await drawing.connect(); else if (action==='launch') result=await drawing.launch(); else if (action==='discover') result=await drawing.discover(); else if (action==='workflows/scan') result=await drawing.scan(); else if(action==='open-ui'){const url=drawing.connected();if(openComfyUI)await openComfyUI(url);result={url,opened:!!openComfyUI};}else throw new WorkbenchError(404,'找不到这个绘图接口。'); }
        return json(res,200,result);
      }
      const minecraftRoute=pathname.match(/^\/api\/modules\/mc-play\/(state|connection|connect|disconnect|command|open-auth)$/);
      if(minecraftRoute) {
        if(!store.module('mc-play').enabled)throw new WorkbenchError(409,'请先添加 MC 陪玩模块。');
        const action=minecraftRoute[1];
        if(action==='state' && req.method==='GET')return json(res,200,minecraft.state());
        if(action==='connection' && req.method==='PUT')return json(res,200,minecraft.configure(await body(req)));
        if(req.method!=='POST')throw new WorkbenchError(405,'这个 MC 陪玩接口需要 POST 请求。');
        const value=await body(req);
        if(action==='command')return json(res,200,await minecraft.command(value));
        fields(value,[]);
        if(action==='connect')return json(res,200,await minecraft.connect(appUrl));
        if(action==='disconnect')return json(res,200,await minecraft.disconnect());
        if(action==='open-auth') {
          if(!minecraft.state().connection.authentication)throw new WorkbenchError(409,'当前没有等待中的微软登录。');
          if(!openMinecraftAuth)throw new WorkbenchError(503,'请在浏览器打开 https://www.microsoft.com/link 并输入当前登录码。');
          await openMinecraftAuth();return json(res,200,{opened:true});
        }
        throw new WorkbenchError(404,'找不到这个 MC 陪玩操作。');
      }
      if (req.method === 'GET' && pathname === '/api/health') return json(res, 200, { ok: true });
      if (req.method === 'GET' && pathname === '/api/state') return json(res, 200, { ...store.state(), tasks: [...installations.tasks(), ...drawing.jobs().filter(job=>['submitting','queued','running','unknown'].includes(job.status)).map(job=>({...job,moduleId:'drawing',kind:'generation'})),...mcSkin.jobs().filter(job=>['queued','designing','rendering'].includes(job.status)).map(job=>({...job,moduleId:'mc-skin',kind:'skin-generation'}))] });
      if (req.method === 'GET' && pathname === '/api/events') {
        const moduleId = url.searchParams.get('moduleId') ?? undefined;
        if (moduleId !== undefined) knownModule(moduleId);
        return json(res, 200, { events: store.events(moduleId) });
      }
      const exportRoute = pathname.match(/^\/api\/characters\/([^/]+)\/export$/);
      if (req.method === 'GET' && exportRoute) return json(res, 200, store.exportCharacter(identifier(exportRoute[1], '角色标识')));
      const resourceRoute = pathname.match(/^\/api\/modules\/([^/]+)\/resources(?:\/(selection|plan|install|cancel|choose-directory))?$/);
      if (resourceRoute) {
        const { id } = knownModule(resourceRoute[1]);
        const action = resourceRoute[2];
        const method = !action ? 'GET' : action === 'selection' ? 'PUT' : 'POST';
        if (req.method !== method) throw new WorkbenchError(405, '此接口不支持这个请求方法。');
        if (!action) return json(res, 200, installations.state(id));
        const value = await body(req);
        const result = action === 'selection' ? installations.select(id, value) : await installations[action === 'choose-directory' ? 'chooseDirectory' : action](id, value);
        return json(res, 200, result);
      }
      const moduleRoute = pathname.match(/^\/api\/modules\/([^/]+)\/(enable|disable|open|config|check-paths)$/);
      if (moduleRoute) {
        const definition = knownModule(moduleRoute[1]);
        const action = moduleRoute[2];
        if (req.method !== (action === 'config' ? 'PUT' : 'POST')) throw new WorkbenchError(405, '此接口不支持这个请求方法。');
        const value = await body(req);
        if (action === 'config') {
          store.saveConfig(definition.id, configValues(definition, value));
          const { config, checks } = store.module(definition.id);
          return json(res, 200, { ok: true, config, checks });
        }
        else {
          fields(value, []);
          if (action === 'enable' || action === 'disable') {
            if(definition.id==='mc-play' && action==='disable')await minecraft.disconnect();
            store.setEnabled(definition.id, action === 'enable');
          }
          else if (action === 'open') store.openModule(definition.id);
          else return json(res, 200, await checkPaths(store, definition));
        }
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && pathname.startsWith('/api/')) {
        const value = await body(req);
        switch (pathname) {
          case '/api/preferences':
            fields(value, ['theme']);
            if (!['light', 'dark'].includes(value.theme)) throw new WorkbenchError(400, '主题必须是 light 或 dark。');
            store.setSetting('preferences', { theme: value.theme });
            break;
          case '/api/characters': return json(res, 200, { character: store.saveCharacter(newCharacter(value)) });
          case '/api/characters/import': return json(res, 200, { character: store.saveCharacter(importedCharacter(value), true) });
          case '/api/characters/select':
            fields(value, ['id']);
            store.selectCharacter(value.id === null ? null : identifier(value.id, '角色标识'));
            break;
          case '/api/events': {
            const event = publicEvent(value);
            if (event.characterId !== null) store.requireCharacter(event.characterId);
            if (event.kind === 'module.loaded' && !store.module(event.moduleId).enabled) throw new WorkbenchError(409, '已停用的模块不能报告加载成功。');
            store.event(event);
            break;
          }
          default: throw new WorkbenchError(404, '找不到这个接口。');
        }
        return json(res, 200, { ok: true });
      }
      if (pathname.startsWith('/api/')) throw new WorkbenchError(404, '找不到这个接口。');
      if (!['GET', 'HEAD'].includes(req.method)) throw new WorkbenchError(405, '此路径不支持这个请求方法。');
      await staticFile(req, res, pathname, resolve(staticDir));
    } catch (error) {
      req.resume();
      if (res.headersSent) { res.destroy(); return; }
      json(res, error instanceof WorkbenchError ? error.status : 500, { error: error instanceof WorkbenchError ? error.message : '本地服务处理失败，请稍后重试。' });
    }
  }

  const server = createServer((req, res) => {
    const task = handle(req, res);
    pending.add(task);
    task.finally(() => pending.delete(task));
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  try { await new Promise((resolveListen, reject) => { server.once('error', reject); server.listen(port, host, resolveListen); }); }
  catch (error) { store.close(); throw error; }
  expectedHost = `${host === '::1' ? '[::1]' : host}:${server.address().port}`;
  appUrl = `http://${expectedHost}`;
  await writeFile(join(resolve(dataDir),'mcp-connection.json'),JSON.stringify({url:appUrl+'/mcp',token:sharedAI.mcpToken}),{encoding:'utf8',mode:0o600});
  return {
    url: appUrl,
    close() {
      if (!closed) closed = (async () => {
        const stopped = new Promise(resolveClose => server.close(resolveClose));
        server.closeAllConnections();
        const cancelled = installations.close();
        const studioStopped = cardStudio.close();
        await drawing.close();
        await minecraft.close();
        await mcSkin.close();
        sharedAI.close();
        await Promise.allSettled([...pending]);
        await stopped;
        await cancelled;
        await studioStopped;
        store.close();
      })();
      return closed;
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const app = await createWorkbench({ dataDir: process.env.AI_FUTURE_WORKBENCH_DATA_DIR || join(root, 'data-workbench'), port: Number(process.env.PORT || 17881) });
  console.log(`AI-未来 统一工作台：${app.url}`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await app.close(); process.exit(0); });
}

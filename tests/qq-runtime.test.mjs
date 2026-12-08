import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { QQRuntime } = await import('../framework/qq-runtime.mjs').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return {};
});
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function fixture(t) {
  assert.equal(typeof QQRuntime, 'function', '需要可独立管理的 QQ 运行端');
  const directory = await mkdtemp(join(tmpdir(), 'qq-runtime-'));
  let online = false, account = '70001', credentials = 0, sentConfig;
  const calls = [], children = [];
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const value = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    calls.push(req.url);
    let data;
    if (req.url === '/api/auth/login') { credentials++; data = { Credential: 'fixture-credential' }; }
    else if (req.headers.authorization !== 'Bearer fixture-credential') { res.end(JSON.stringify({code:-1,message:'bad credential'}));return; }
    else if (req.url.endsWith('CheckLoginStatus')) data = { isLogin: online, coreReady: online, loginPhase: online ? 'online' : 'waiting_qrcode' };
    else if (req.url.endsWith('GetQQLoginQrcode')) data = { qrcode: 'https://qq.example/login?ticket=private-qr' };
    else if (req.url.endsWith('RefreshQRcode')) data = { qrcodeurl: 'https://qq.example/login?ticket=new-private-qr' };
    else if (req.url.endsWith('GetQQLoginInfo')) data = { uin: account, nick: '测试角色', online:true };
    else if (req.url.endsWith('SetConfig')) { sentConfig = JSON.parse(value.config); data = null; }
    else { res.statusCode=404; res.end('{}');return; }
    res.setHeader('content-type','application/json');res.end(JSON.stringify({code:0,data}));
  });
  await new Promise(done => server.listen(0,'127.0.0.1',done));
  const port = server.address().port;
  const bytes=Buffer.from('test package'), packageSpec={version:'fixture-v1',url:'https://example.test/runtime.zip',sha256:digest(bytes),downloadBytes:bytes.length};
  let allocated=0;
  const runtime = new QQRuntime({dataDir:directory,packageSpec,
    fetchImpl:async (url,options) => String(url) === packageSpec.url ? new Response(bytes) : fetch(url,options),
    allocatePort:async()=>++allocated===1?port:port+1,
    extractImpl:async (_archive,destination)=>{ await mkdir(join(destination,'napcat'),{recursive:true});for(const name of ['node.exe','index.js','wrapper.node','QQNT.dll','napcat/napcat.mjs'])await writeFile(join(destination,name),'fixture content'); },
    spawnImpl:(command,args,options)=>{
      const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.pid=9876;child.exitCode=null;
      child.kill=()=>{child.exitCode=0;queueMicrotask(()=>child.emit('exit',0,null));return true;};
      children.push({child,command,args,options});return child;
    },startupTimeoutMs:1000,
  });
  t.after(async()=>{try{await runtime.close();}finally{await new Promise(done=>server.close(done));await rm(directory,{recursive:true,force:true});}});
  return {runtime,directory,calls,children,packageSpec,setOnline(value){online=value;},setAccount(value){account=value;},get config(){return sentConfig;},get credentials(){return credentials;}};
}

test('QQ 状态查询不启动进程、不访问网关，外接配置令牌不回显',async t=>{
  const f=await fixture(t);assert.equal(f.runtime.state().running,false);assert.equal(f.calls.length,0);
  await f.runtime.configure({mode:'external',wsUrl:'ws://127.0.0.1:31000',accountId:'70001',token:'secret-onebot'});
  assert.equal(f.runtime.connection().token,'secret-onebot');assert.equal(f.runtime.connection().expectedAccountId,'70001');
  assert.equal(JSON.stringify(f.runtime.state()).includes('secret-onebot'),false);assert.equal(f.children.length,0);
  await assert.rejects(f.runtime.configure({mode:'external',wsUrl:'http://127.0.0.1:3001',accountId:'70001'}));
});

test('采用扫描找到的组件前重新校验，失败时保留运行方式和当前槽位',async t=>{
  const f=await fixture(t);await f.runtime.install({directory:join(f.directory,'install')});
  const path=f.runtime.state().installation.installDirectory,slot=f.runtime.config.slotId;
  await f.runtime.configure({mode:'external',wsUrl:'ws://127.0.0.1:31000',accountId:'70001'});
  await writeFile(join(path,'wrapper.node'),'changed after scan');
  await assert.rejects(f.runtime.configure({mode:'managed',installDirectory:path}),/wrapper\.node.*校验失败/);
  assert.equal(f.runtime.state().mode,'external');assert.equal(f.runtime.config.slotId,slot);assert.equal(f.children.length,0);
  await assert.rejects(f.runtime.configure({mode:'managed',installDirectory:join(f.directory,'not-a-package')}),/workbench-qq-runtime\.json/);
  assert.equal(f.runtime.state().mode,'external');
});

test('固定包校验后安装；扫码使用独立目录、回环端口和两个不同令牌',async t=>{
  const f=await fixture(t);await f.runtime.install({directory:join(f.directory,'install'),report:()=>{}});
  assert.equal(f.runtime.state().installation.status,'ready');
  const state=await f.runtime.startLogin();assert.equal(state.login.status,'waiting_qrcode');assert.ok(state.login.sessionId);assert.ok(state.login.qrcodeUrl);
  const settings=f.children[0].options;assert.equal(settings.windowsHide,true);assert.ok(settings.env.NAPCAT_QQ_DATA_DIR.startsWith(f.directory));assert.ok(settings.env.NAPCAT_WORKDIR.startsWith(f.directory));
  const web=JSON.parse(await readFile(join(settings.env.NAPCAT_WORKDIR,'config/webui.json'),'utf8'));assert.equal(web.host,'127.0.0.1');assert.ok(web.token.length>=32);
  assert.equal(JSON.stringify(state).includes(web.token),false);assert.throws(()=>f.runtime.connection(),/登录|在线/);
  f.setOnline(true);const verified=await f.runtime.pollLogin({sessionId:state.login.sessionId});assert.equal(verified.login.status,'online');assert.equal(verified.login.accountId,'70001');
  const connection=f.runtime.connection();assert.equal(connection.expectedAccountId,'70001');assert.notEqual(connection.token,web.token);
  assert.equal(f.config.network.websocketServers[0].host,'127.0.0.1');assert.equal(f.config.network.websocketServers[0].token,connection.token);
});

test('刷新和取消二维码令旧登录会话失效；换号不能覆盖已绑定账号',async t=>{
  const f=await fixture(t);await f.runtime.install({directory:join(f.directory,'install'),report:()=>{}});
  const first=await f.runtime.startLogin(),next=await f.runtime.refreshLogin({sessionId:first.login.sessionId});
  assert.notEqual(first.login.sessionId,next.login.sessionId);
  await assert.rejects(f.runtime.pollLogin({sessionId:first.login.sessionId}),/失效|过期/);
  f.setOnline(true);await f.runtime.pollLogin({sessionId:next.login.sessionId});f.setAccount('70002');
  await assert.rejects(f.runtime.pollLogin({sessionId:next.login.sessionId}),/账号|身份/);
  assert.throws(()=>f.runtime.connection(),/账号|在线|登录/);
  await f.runtime.cancelLogin({sessionId:next.login.sessionId});assert.equal(f.runtime.state().running,false);
});

test('安装内容被改动后拒绝启动，保留用户现有文件',async t=>{
  const f=await fixture(t);await f.runtime.install({directory:join(f.directory,'install'),report:()=>{}});
  await writeFile(join(f.runtime.state().installation.installDirectory,'index.js'),'modified');
  await assert.rejects(f.runtime.startLogin(),/校验|变化|修改/);assert.equal(f.children.length,0);
});

test('启动预检尚未完成时关闭，不得迟到创建 QQ 进程',async t=>{
  const f=await fixture(t);await f.runtime.install({directory:join(f.directory,'install'),report:()=>{}});
  let release;const barrier=new Promise(done=>{release=done;});const verify=f.runtime.verify.bind(f.runtime);
  f.runtime.verify=async()=>{await verify();await barrier;return true;};
  const started=f.runtime.startLogin();await new Promise(done=>setImmediate(done));await f.runtime.close();release();
  await assert.rejects(started,/取消|关闭/);assert.equal(f.children.length,0);assert.equal(f.runtime.state().running,false);
});

test('spawn 失败只产生 error/close 时释放句柄，可以重新配置',async t=>{
  const f=await fixture(t);await f.runtime.install({directory:join(f.directory,'install'),report:()=>{}});
  f.runtime.spawn=()=>{const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.exitCode=null;child.kill=()=>false;queueMicrotask(()=>{child.emit('error',new Error('EPERM'));child.emit('close',-1);});return child;};
  await assert.rejects(f.runtime.startLogin(),/启动|退出/);assert.equal(f.runtime.state().running,false);
  await f.runtime.configure({mode:'external',wsUrl:'ws://127.0.0.1:31000',accountId:'70001'});
});

test('UNC 与设备路径在持久化前拒绝，保留原运行配置',async t=>{
  const f=await fixture(t);const before=await readFile(f.runtime.file,'utf8');
  // 避免旧实现的 inspect 对 UNC 产生文件系统探测，只验证输入与落盘边界。
  f.runtime.inspect=()=>{};
  await assert.rejects(f.runtime.configure({installDirectory:'//localhost/qq-test-no-access'}),/本地|路径|目录/);
  assert.equal(await readFile(f.runtime.file,'utf8'),before);
});

test('重复访问令牌查询参数被拒绝，空参数移除，状态不回显令牌',async t=>{
  const f=await fixture(t);
  await assert.rejects(f.runtime.configure({mode:'external',accountId:'70001',wsUrl:'ws://127.0.0.1:3001/?access_token=&access_token=private-token'}),/令牌|重复/);
  await f.runtime.configure({mode:'external',accountId:'70001',wsUrl:'ws://127.0.0.1:3001/?access_token='});
  assert.equal(f.runtime.state().external.wsUrl.includes('access_token'),false);
});

test('安装最后校验期间取消，不发布为 ready 或绑定安装目录',async t=>{
  const f=await fixture(t),cancel=new AbortController(),verify=f.runtime.verify.bind(f.runtime);
  f.runtime.verify=async directory=>{const valid=await verify(directory);cancel.abort();return valid;};
  await assert.rejects(f.runtime.install({directory:join(f.directory,'install'),signal:cancel.signal}),/中断|取消/);
  assert.notEqual(f.runtime.state().installation.status,'ready');
  assert.equal(JSON.parse(await readFile(f.runtime.file,'utf8')).installDirectory,'');
});

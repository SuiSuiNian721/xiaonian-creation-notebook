# AI-未来 · Aurora 0.2

这版按 [Auroraqua-UI](https://gitee.com/micromimo/Auroraqua-UI) 的冰态果冻风格从零重建前端：粉桃/薰衣草极光、漂浮玻璃面板、圆角聊天气泡和独立胶囊输入，提供明暗主题。新版全部位于 `public-aurora`，旧版 `public` 原样保留。参考固定提交 `456e6e0e13ba26233bff30cade20a0bb889e28c0`；没有复制上游组件源码、字体或人物图片。

**新版入口：双击 `打开 Aurora.cmd`，或运行 `dist-aurora\win-unpacked\AI未来 Aurora.exe`。** 整个 `win-unpacked` 文件夹需一起保留。旧 `打开 Demo.cmd` 仍打开旧版。

源码运行、测试与打包新版：

```powershell
npm run desktop:aurora
npm run qa:aurora
npm run package:aurora
```

新版 profile 为 `%APPDATA%\AI-Future-Demo-Aurora`。首次正常启动且新版没有数据库时，从旧 `%APPDATA%\AI-Future-Demo\data` 进行只读 SQLite 在线快照，并带入已保存音频；旧数据不移动、不修改。之后新旧版各自保存修改，已存在新版库时不会再次导入。QA 不读取个人数据库，也不会自动连接 QQ。

界面已重新组织：左侧图标导航与会话搜索，中间聊天或能力配置，右侧角色摘要；“角色”单独编辑设定，“连接”包含模型、声音、QQ 和沙盒四个分段页。主题选择会保留；小屏可用会话下拉和角色抽屉。

## 共用能力与旧版入口

Windows 本地原型：角色聊天、独立会话、可管理记忆、模型与语音接口、QQ 接入和运行记录。AIRI 舞台使用安装版 0.12.0-beta.5 的真实 ThreeScene 组件及原版 VRM 示例模型；这是组件复用原型，不是完整上游源码分支。

## 打开

构建完成后运行 `dist\win-unpacked\AI未来 Demo.exe`，或双击本目录的 `打开 Demo.cmd`。整个 `win-unpacked` 文件夹需要一起保留，不要单独移动 EXE。

源码启动（Node.js 24.13 或更高）：

```powershell
Set-Location -LiteralPath 'E:\AI-未来\ai-future-demo'
npm start
```

终端会显示本机页面地址。运行 `npm run desktop` 使用本机已有的 Electron；可通过 `AI_FUTURE_ELECTRON` 指定 Electron 路径。

桌面版数据保存在 `%APPDATA%\AI-Future-Demo\data`，与原 AIRI 和 QQ 工程分离。直接 `npm start` 使用本项目 `data`。窗口关闭默认退出；菜单“工作台 → 关闭窗口后继续运行”可启用托盘驻留。“退出 Demo”会关闭后台连接。

## 先体验

1. 新建会话，发送一句话。尚未设置模型时，返回的是明确标注的离线演示文本。
2. 在“连接”填写模型服务的兼容 Base URL、模型名和自己的密钥。例如服务地址应包含 `/v1`（具体以服务文档为准）。保存后再发送消息，才能实际调用模型。
3. 在“记忆”显式添加一条事实，再发消息观察引用。默认只用于当前会话；显式选择“角色共用”才带入全部会话。当前只有手工确认的记忆，不自动把聊天内容当成永久事实。
4. 在“连接”设置 TTS 服务、模型和音色。对助手消息执行“生成语音”后可手动试听；程序不会自动播放。
5. QQ 尚未连接时可使用沙盒模拟私聊和群聊，结果不会发到 QQ。沙盒与真实会话单独保存。
6. “AIRI 舞台”加载原版渲染组件与示例形象。示例形象与林小璃人设不是同一人物；自定义模型、语音口型、动作与会话情绪同步尚未完成。

## 接真实 QQ

本 Demo 使用 OneBot 11 **正向 WebSocket**。在自己独立部署的 NapCat 等网关里启用正向 WebSocket，填入地址和令牌；先设置私聊与群聊允许名单，再点击连接。已有反向 WebSocket 配置不能直接作为正向地址使用。

- 群聊默认必须 @ 机器人；空允许名单不开放任何对象。
- 接受普通文字、解析 @，回复以纯文本段发送。
- 不自动把现有 `F:\QQ` 的端口、令牌、数据库或账号配置复制进来。
- 同一个账号不要同时交给多个独立聊天程序自动回复。
- 接口确认成功与真人已经读到、听到回复是不同证据。

当前 QQ 侧的语音识别、语音条投递、自动表情选图和主动发言尚未集成；本版语音合成在管理页单独验证。

## 隐私与运行边界

- 服务只绑定 `127.0.0.1`，拒绝跨站访问，面向本机单用户。
- 模型与语音服务会收到提交给它们的文本；只在你配置后才调用。
- 界面和状态 API 不回传密钥。密钥保存在本 Demo 的 SQLite 本地设置中，尚未使用 Windows 凭据库额外加密；不要分享数据目录。
- 遗忘功能删除显式记忆条目，不会删除聊天历史；历史中仍然出现的同一信息可能继续成为近期上下文。
- 未开放公网管理、多人登录和自动更新；不要把回环服务直接反代成公共站点。
- 关闭服务不会关闭原 AIRI、QQ 或已有模型服务。

## 验证与构建

```powershell
npm test
npm run qa
npm run package
```

`qa` 在隐藏 Electron 窗口和独立 QA 数据目录操作真实控件，使用本地模型与语音模拟服务；OneBot 协议由后台测试中的本地 WebSocket 模拟端验证，不连接真实 QQ，不播放音频。每次运行自动创建新的 `qa` 子目录，并输出路径；也可通过 `AI_FUTURE_QA_DIR` 指定新的空目录。

`package` 使用本机已有 electron-builder 与 Electron（默认 `F:\小汐的研究日志`，可通过 `AI_FUTURE_BUILD_TOOLS` 指向另一个有这些依赖的工程），导出 AIRI 所需公开运行资源并生成 Windows 可运行目录，不打包个人数据。

本 Demo 未签名。AIRI 主体 MIT 及第三方组件的发布边界见 `THIRD_PARTY_NOTICES.md`；本地素材验证不等于已具备对外发布所需的全部授权。

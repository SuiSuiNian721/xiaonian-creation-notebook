# AI-未来 · 统一工作台

桌面「AI-未来工作台」已采用固定入口，直接加载当前交付源码并沿用原资料。以后交付更新时重新运行 `tools/Install-WorkbenchDesktop.ps1`，同一桌面入口就会跟随新目录；用法与验证要求见 [桌面入口](docs/workbench-desktop-entry.md)。

双击同目录的 **打开工作台.cmd**。0.8.0 候选程序位于 `dist-workbench-connections/win-unpacked/AI未来 工作台.exe`。

0.10.1 的陪伴适配候选版位于 `dist-workbench-companion-immersive/win-unpacked`：陪伴设置首页采用工作台界面，不使用示例模型；虚拟陪伴与角色卡编辑器支持沉浸模式、F11 全屏及 Esc 返回。双击「打开 虚拟陪伴预览.cmd」使用独立预览资料，日志直接保存到该资料目录，关闭启动终端不影响程序。使用方法与来源见 [虚拟陪伴说明](docs/workbench-companion.md)。

main 源码已整合陪伴与 QQ 扫码接入，验证范围见 [整合记录](docs/workbench-companion-qq-integration.md)。现有正式 EXE 和上述陪伴预览包尚未重建为此次整合版本。

这是一个 Windows 桌面 App。添加模块后，在左侧导航中打开；所有模块共用窗口、角色资料和管理界面。

0.7.0 将「角色绘图」与「ComfyUI 启动器」拆成两个左侧入口，并补充按本体能力核实的高级启动参数。工作流、AI 助手、MCP 与出图集中在角色绘图；启动、诊断、日志、模型/插件和快照放在启动器。两边共用原配置，见 [启动器说明](docs/workbench-comfyui-launcher.md)。原 0.6.0 输出 `dist-workbench-next` 保留，已有资料继续使用原位置。

0.7.1 将 30 项启动设置改成用途名称和常驻的一句效果说明，选项直接说明速度、显存或兼容性的取舍。技术细节仍可从 info 查看；配置键、默认值和实际启动参数保持原语义。0.7.0 的 `dist-workbench-launcher` 保留。

0.8.0 在全部九个模块右上角提供小「AI 接入」入口，点击浮层填写模块覆盖，空字段逐项继承全局。不同模块可用不同模型、API 地址、档位和认证；支持全局密钥、独立密钥和无密钥。内部 Codex 调用隔离无关 MCP 的启动等待，并显示测试耗时。旧版本保留，用法见 [AI 接入说明](docs/workbench-ai-connections.md)。

角色卡、绘图、MC 皮肤与 MC 陪玩的既有整合结果见 [整合验证记录](docs/workbench-integration-verification.md)。

## 当前可用

- 九模块目录：角色卡、LoRA 训练、角色绘图、ComfyUI 启动器、角色声音、虚拟陪伴、QQ 对话、MC 皮肤、MC 陪玩。
- 添加、打开、移除入口；移除保留配置与数据。
- 角色卡模块直接进入作品列表：新建人设、导入 PNG/JSON、打开角色卡创作区；可编辑正文、开场白和世界书，检查并生成 PNG/JSON 成品。
- 创作区复用原制卡/修改模式、对话与写作参考，在同一窗口中跟随工作台主题。切换模块保留页面；关闭和重新加载前等待草稿保存，保存失败保持窗口打开。
- 默认中性助手，可切换林小汐、茉茉；通过“管理人设”保存多个自定义人设，支持新建、复制、编辑与删除。内置人设保留，删除当前自定义项回到中性。旧回复保留发送时署名；回复生成期间不能修改或切换人设。
- 创建角色、选择当前角色、导入原始人设 JSON、导出和重新导入角色资料包。
- 各模块分别保存路径和服务地址，检查普通本地磁盘路径。
- ComfyUI 启动器的“模型与插件”管理现有 ComfyUI；其他模块的“资源安装”保留前置必选、附加文件可选与计划确认，实际能力以各模块页面为准。
- 安装位置可通过“选择文件夹”打开 Windows 系统窗口，各模块独立保存选择，取消保持原位置。更换目录不会搬移或删除已有文件。
- 明暗主题、按模块过滤的运行记录、当前会话中的表单草稿。
- MC 皮肤已接入 `minecraft-pixel-skin`：参考图或原生皮肤导入、模型及眼型选择、AI 设计像素、实际 Python 制作校验、同窗 3D 与分层预览、PNG 导出和新版本修改。用法见 `docs/workbench-mc-skin.md`。
- MC 陪玩内置 AIRI Minecraft 0.15.1 运行端：填写 Java 版世界地址、端口与玩家名后连接，支持跟随、来到身边、自然语言指令、游戏消息、动作记录、暂停恢复和断开。共用 AI 未启用时认知规划保持暂停。

QQ 文字接入提供独立运行端安装和扫码、角色绑定、允许名单、会话记录与记忆管理，实际聊天在 QQ 中进行；真实账号收发留待念念验收，见 [QQ 接入说明](docs/workbench-qq.md)。训练与独立声音克隆模块尚未接入。原生语音配置保留在虚拟陪伴的完整设置中，需分别配置相应服务。已接入的模块在显式打开或操作后连接或启动，不把已保存配置显示成连接成功。MC 陪玩使用与原 AIRI、Mindcraft 分开的运行环境与登录缓存；连接说明见 `docs/workbench-mc-play.md`。

已内置的组件无需下载，包括角色卡编辑器、MC 皮肤 Skill / 眼型模板 / 预览组件与 MC 陪玩运行端。皮肤制作需要本机 Python / Pillow 及共用 AI。QQ 运行端按需安装；尚未接入安装器的模块，其资源版本和大小显示“待确定”，不会实际下载或显示安装成功。可选文件目录暂为空。已有安装器验证过的相同资源可复用。具体下载、识别与校验见 `docs/workbench-installation.md`。

## 数据与旧版

正式工作台的数据位于 `%APPDATA%/AI-Future-Workbench/data/workbench.sqlite`。主题、模块配置、角色资料、素材索引和日志保存在此处。启动异常位于 `%APPDATA%/AI-Future-Workbench/startup-error.log`。

旧 Demo 和 Aurora 仍使用原来的启动入口与数据目录。工作台不自动导入旧聊天，也不修改已安装的 AIRI、ComfyUI、Next Trainer 或 QQ 实例。

角色卡创作区另存于 `%APPDATA%/AI-Future-Workbench/data/card-studio`；首次为独立的空作品库，原小汐的源码、卡片、聊天和接入配置保留原位。代码与默认资源来自 `F:/小汐的研究日志`，来源清单及 SHA256 见 `integrations/xiaoxi/source-manifest.json`。新版独立数据可从创作区的“接入配置”查看位置；旧版保存的角色卡路径仍保留在数据库中，但不用于重定向创作区。

AI 接入提供 Codex / OpenAI 兼容接口，默认继承工作台设置中的全局连接。点击模块右上角「AI 接入」，可只覆盖模型或逐项填写地址、档位和认证；保存来源与配置后重启仍保持。Codex 认证由本机 CLI 管理，模块密钥默认按明确选择继承全局，也可独立填写或不使用密钥。Qoder 接入已移除，旧后端配置需重新选择并启用。生成的角色卡仍需在 SillyTavern 中导入验收。

工作台优先使用 `CODEX_CLI_PATH` 指定的程序；Windows 下未指定时查找 `%LOCALAPPDATA%/OpenAI/Codex/bin` 中已安装的 CLI，再回退到 PATH。已用独立测试角色走通真实 Codex 发送、回复和子服务重启；测试没有使用原有角色或聊天。

自定义人设保存在创作区的 `work/personas.json`，当前选择在 `work/persona-selection.json`。首次无选择时默认中性；已明确保存的人设选择继续保留。人设只影响身份与语气，完整稿确认、文件范围和制卡校验使用共用规则。人设窗口保存失败时保留输入，未保存修改会阻止离开或关闭；可先保存，或关闭管理窗口并确认放弃修改。

独立的“角色资料”页接受最大 2 MiB 的 JSON 文件，原始卡内容最大 1900 KiB；导入前还会校验完整导出信封的实际 UTF-8 大小。相同标识与内容的角色包可重复导入；相同标识但内容或版本不同会提示冲突，不覆盖原角色。资源引用仅保存清单，本版不自动复制模型或图片。角色卡创作区的 PNG/JSON 导入上限为 25 MiB，使用小汐原有的拆分、校验和打包逻辑。

路径检查支持普通本地磁盘上的绝对路径。UNC、设备路径、相对路径及符号链接/目录联接不作存在性检查。映射网络盘类型不由此功能识别；应填写本地磁盘路径。路径存在不代表工具或模型可以运行。

main 源码包含 QQ、ComfyUI／绘图、训练工具和 MC 皮肤的本机组件自动查找，MC 陪玩可发现已开放的局域网世界。首次进入配置页扫描一次，支持重扫及选择目录查找，采用后仍需保存或连接。见 [环境查找说明](docs/workbench-environment.md)；当前正式 EXE 尚未包含这次源码改动。

## 开发与验证

需要 Node.js 24.13 或更新的兼容版本。已打包的桌面 App 不需要单独安装 Node.js。

```powershell
npm run workbench:server
npm run workbench
npm test
npm run qa:workbench
npm run package:workbench
```

开发启动器优先读取 `AI_FUTURE_ELECTRON`，再查项目内 Electron，最后复用本机已有开发环境。打包器通过 `AI_FUTURE_BUILD_TOOLS` 指向包含 `electron` 和 `electron-builder` 的工具项目；当前机器默认复用小汐的研究日志的开发依赖。最终 Windows 包不依赖该工具项目的运行路径。

`AI_FUTURE_WORKBENCH_QA_DIR` 可指定隔离验证输出目录。QA 使用自己的数据目录和测试角色，不读取正式工作台资料，不执行真实业务任务。

模块扩展接口见 `docs/workbench-modules.md`，视觉规则见 `docs/workbench-design.md`。

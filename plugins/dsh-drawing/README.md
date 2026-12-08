# AI-未来绘图 · DSH 插件

把现有工作台的 ComfyUI 绘图业务打成独立插件，DSH 加载后自动注册 `mcp__future_drawing__*` 工具。DeepSeek 的模型与对话循环由 DSH 提供。无需启动 AI-未来工作台，无需另装通用 ComfyUI MCP。

0.2.0 适配 DeepSeek Harness 桌面 0.2.2-rc.1，提供 36 个 MCP 工具。共用工作台的绘图、工作流补全、模型下载、节点仓库管理、环境快照和本地运行管理实现。它仍是聊天工具插件，绘图工作室的可视化面板未迁移。

## 安装

在 DSH「添加插件」中填写：

```text
https://github.com/SuiSuiNian721/dsh-drawing
```

也可下载 Release 的 tgz，保存草稿并从「应用 → 退出」完全退出 DSH 后，在 PowerShell 7 安装：

```powershell
& 'F:\DSH\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add '下载目录\ai-future-dsh-drawing-0.2.0.tgz'
```

按本机位置替换 DSH 与 tgz 路径，然后重新打开 DSH。

安装包中 `dsh.bundle` 声明加载项，DSH 原生 MCP 客户端负责启动包内服务、发现工具和卸载清理。默认服务地址 `http://127.0.0.1:8188`；可在插件配置更改 `serviceUrl`。本地补全和环境管理需要将 `comfyPath` 指向 ComfyUI 本体。Python 路径和启动选项通过 `comfy_runtime_settings` 保存；字段从 `comfy_runtime_state` 读取。API 工作流不需要 Python 转换。

可对 DSH 说：

> 使用 future_drawing 插件，连接 ComfyUI，导入我指定的 JSON 工作流，生成一张图。只提交一次，查询到完成后读取图片并给出文件路径。

`comfy_generate` 的 `requestId` 必须是 UUID；遇到超时先查原任务，重试沿用同一 ID。插件不附带模型、不保存模型密钥；只有明确选择后才下载模型或应用安装计划。

## 工作流补全与资源管理

| 能力 | 工具 |
|---|---|
| 提取模型与节点、区分磁盘存在和服务可见、持久报告与取消 | `comfy_workflow_complete`、`comfy_completion_report`、`comfy_completion_cancel` |
| Civitai / Hugging Face / Comfy Registry 来源搜索 | `comfy_completion_search` |
| 选中候选下载、SHA256 校验、引用替换另存副本 | `comfy_completion_download`、`comfy_completion_copy` |
| 节点候选安装计划 | `comfy_completion_node_plan` |
| 本地模型与 Git 节点库存 | `comfy_inventory`、`comfy_manager_state` |
| 安装、更新、启停节点、Python 依赖安装、恢复快照 | `comfy_manager_plan`、`comfy_manager_apply`、`comfy_manager_logs` |
| 环境快照读取与创建 | `comfy_snapshot_get`、`comfy_snapshot_create` |
| 模型直链下载、进度、暂停、续传 | `comfy_download_start/get/pause/resume` |
| 环境诊断、启动参数、启动、日志、核验后停止 | `comfy_runtime_*` |

补全流程：连接 → 检查工作流 → 读取报告 → 搜索缺失项 → 展示候选供用户选择 → 下载模型或预览节点安装计划 → 用户确认计划后应用 → 重启并重新连接 → 再检查 → 导入副本出图。搜索不会自动下载；节点安装不运行 `install.py`，Python 依赖需要独立计划。环境操作要求服务离线并在操作前创建快照；快照不包含模型权重，也不能自动回退 Python 包。

也可以说：“检查这个工作流缺少哪些模型和节点，搜索来源并展示候选，先不要下载或安装。”来源站点需要鉴权、限流或没有候选时会如实返回，不会猜测下载地址。远程服务的依赖必须在远程机器准备，不能用本地文件声称补齐。补全覆盖已识别加载器的模型文件引用；虚拟模型选项（例如 `taesdxl`）和任意图结构修复不在通用自动补全范围内，应结合真实节点枚举校验。

## 资料与卸载

资料在当前 DSH profile 的 `data/ai-future-drawing`。工作流、任务与作品独立保存，不读取工作台聊天或角色数据库。重启后可恢复查询任务；卸载撤回工具并退出插件服务，保留作品与运行中的外部 ComfyUI 任务。

尚未迁移绘图面板、完整图像上传和多媒体展示交互。图片路径来自模块归档，`comfy_image` 返回真实图片内容；DSH 对话能否内联呈现图片还取决于其当前模型的图片输入能力与客户端展示。

## 已验证

2026-11-10 在 DSH 桌面 0.2.2-rc.1 的已安装插件中，由 DeepSeek-V4.1-Flash 调用 `mcp__future_drawing__*` 完成连接、工作流导入、单次生成、状态查询和图片读取。ComfyUI 0.42.0 / RTX 4060 Laptop / 既有 SDXL 模型产出一张 512×512 PNG。

- 插件任务：`9c94aba6-be6e-4469-b335-929fb4b03ee6`
- ComfyUI promptId：`782bf471-8124-456b-b241-1cedaf5449bc`
- 完成状态：`completed`，12/12 步
- PNG SHA-256：`13a4e1bcd81d5c01f8bfd4bd7264f1673f44122938740d0500b6234d1ebaa567`

独立存储、幂等提交、归档、重启恢复、关闭期间拒绝排队请求和畸形 stdio 输入已通过回归；包内 Python 工作流转换也已实跑。该记录不代表所有第三方工作流、远程 ComfyUI 和其他 DSH 版本均已验收。

0.2.0 新增验收：75 项相关回归通过；安装包 36 工具发现及 Python 转换通过。在隔离的真实 ComfyUI 中，缺失 `sdxl_vae.safetensors` 和 `MathExpression|pysssss` 的工作流经包内 MCP 检查、来源搜索、选中模型下载、SHA256 核验、Registry 节点计划、快照和实际 Git 安装、进程核验停止及重启后，依赖全部变为服务可见，并完成 512×512 的 SDXL 推理。

- 模型来源：`stabilityai/sdxl-vae`，SHA256 `63aeecb90ff7bc1c115395962d3e803571385b61938377bc7089b36e81e92e2e`
- 节点来源：[ComfyUI-Custom-Scripts](https://github.com/pythongosssss/ComfyUI-Custom-Scripts)
- 插件任务：`6671b664-9960-4137-ab4d-28142ca67d4a`
- ComfyUI promptId：`03fa0a91-2744-4d29-b1a2-80b53929cbc2`
- 输出 SHA256：`9bc547c90c3653d09cc514a161ced40b785f5e3ca549084422da7832eaf8276d`

这组补全测试由验收脚本调用安装包的 MCP 执行；与上面的 DSH/DeepSeek 首版出图记录分别统计，不将脚本调用冒充模型自主决策。

另在日常 DSH 安装 0.2.0 后，由 DeepSeek-V4.1-Flash 实际调用新增运行状态、资源状态、补全检查、来源搜索及报告工具。故意缺失的模型和节点均被识别；Registry 无条目时返回真实 404，无伪造候选。报告 `8af9870d-d092-48fa-bc03-d5dc11fb6b1c` 已从插件数据库独立回读核对。本次桌面检查没有改动日常 ComfyUI 的模型和节点。

## 共用源码

构建直接引用工作台 `framework/drawing.mjs`、`drawing-mcp.mjs` 及绘图依赖，增加独立存储适配器与 MCP 进程入口。产物只有绘图业务依赖闭包，不包含工作台 HTTP 服务器。业务源码仍与工作台共用；进一步整理源码目录不会改变安装方式。

独立仓库包含这些源码、预构建 `lib` 和测试。开发检查：

```powershell
npm ci --ignore-scripts --legacy-peer-deps
npm run build
npm test
```

DSH 运行时依赖由宿主提供。工作流转换器原有许可证与源码随包保留。

# 第三方组件与本地演示边界

本 Demo 是独立的 AI-未来工作台，复用 AIRI 的形象渲染组件；不是 AIRI 官方发行版。角色会话、QQ 适配和管理功能由本项目提供。源码与运行数据分开，发布目录不得包含个人配置、登录态或聊天数据库。

## Aurora 界面参考

视觉参考：[micromimo/Auroraqua-UI](https://gitee.com/micromimo/Auroraqua-UI)，提交 `456e6e0e13ba26233bff30cade20a0bb889e28c0`。上游源码为 MPL-2.0。本次只参考其冰态果冻视觉风格，自行编写 `public-aurora` 的 HTML、样式和控制器，未复制上游组件源码、字体、头像或演示图片；参考仓库保存在开发 artifacts 中，不随程序打包。

## AIRI

上游：https://github.com/moeru-ai/airi

MIT License

Copyright (c) 2024-PRESENT Neko Ayaka

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## AIRI Minecraft 运行端

MC 陪玩复用 AIRI v0.15.1 的 `integrations/minecraft`，源提交 `89ec1e953f2e3b6f529d1f387d19bf5678ec6814`。源码、原始哈希和适配说明位于 `integrations/airi-minecraft`，原 MIT 许可完整保存在 `LICENSE.AIRI`。运行包的副本位于 `resources/airi-minecraft`。该组件不包含 Live2D SDK、角色模型、游戏客户端、游戏存档或任何登录缓存。

MC 运行端使用独立 Node.js 24.13.0；Node 及其所含组件的声明在 `LICENSE.Node`。Mineflayer、isolated-vm、tsx 和其他运行依赖由独立 `package-lock.json` 锁定，各自许可证随 `node_modules` 一起保留。

## Electron 与 Chromium

Windows 运行目录保留运行时提供的 LICENSE、LICENSES.chromium.html。依赖许可证以各包实际版本为准。

## 小汐角色卡创作区

工作台按念念的要求整合本机 `F:/小汐的研究日志` 0.1.29 的工具代码及默认写作资源，副本位于 `integrations/xiaoxi`。`source-manifest.json` 记录112个来源文件、大小和 SHA256。原项目、个人作品、聊天、接入配置和上传资料不随本次整合复制。字体的许可说明保留在 `integrations/xiaoxi/assets/fonts`。

## 模型与素材

MC 皮肤模块按念念的要求整合本机 `F:/codex/skills/minecraft-pixel-skin` 的 Skill、脚本与两种冻结眼型模板，副本及27文件来源哈希位于 `integrations/minecraft-pixel-skin`。预览采用 skinview3d 3.4.2（https://github.com/bs-community/skinview3d），MIT 许可原文保留在 `assets/vendor/skinview3d-LICENSE.txt`。原 Skill 和个人皮肤资料不被修改；Python / Pillow 运行环境由本机提供。

绘图模块的独立 Python 工作流转换程序来自 Comfy-Org/comfy-cli 1.17.0 的 `workflow_to_api.py`，随附完整源码与 GPL-3.0 许可，位于 `integrations/comfy`。工作台通过标准输入输出调用此程序，复用已有 ComfyUI Python，不向原环境安装依赖。上游地址：https://github.com/Comfy-Org/comfy-cli 。

AIRI 的 MIT 许可不自动覆盖 Live2D Cubism Core、示例模型、字体、图标和其他第三方素材。首版供念念本机开发验证；对外发布需核对实际导出的组件、模型与 SDK 授权。现有私人人设、参考音频和 QQ 记录不随安装包分发。

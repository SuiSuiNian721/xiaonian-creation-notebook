# MC 皮肤 · DeepSeek Harness 桌面插件

首版针对 DeepSeek Harness 桌面 **0.2.2-rc.1**。与 AI-未来工作台共用 `modules/mc-skin`，在 DSH 中独立保存配置、参考图和作品，不需要启动工作台。

## 安装

在 PowerShell 7 中运行，将路径替换为实际安装位置和本次交付的 tgz：

```powershell
& 'F:\DSH\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add '完整路径\ai-future-dsh-mc-skin-0.1.0.tgz'
```

保存 DSH 中的草稿后重启桌面程序。在侧栏选择 **MC 皮肤**，进入接入配置选择 DSH 模型和 Python，再检查环境。Python 需要 3.10+ 与 Pillow；不会自动下载安装 Python。使用参考图或修改原皮肤时，模型必须支持图片输入。

## 使用与资料

支持两种眼型、Slim/Classic、参考图、原生 64×64 PNG 导入、制作与取消、立体/展开/分层预览、版本确认和下载。上传原皮肤可以直接预览；AI 制作完成后才形成可确认的作品版本。工具检查不等于 Minecraft 游戏内验收。

插件资料默认位于 DSH 当前 profile 的 `data/ai-future-skin`。卸载会保留资料，不删除原始图片和作品。模型密钥由 DSH 管理，插件配置不保存密钥。现有工作台资料不迁移，也不与 DSH 同时写入。

首版是**桌面界面插件**，尚未向聊天智能体注册皮肤工具。兼容范围以实际验收版本为准；更新 DSH 后需重新检查桌面加载和模型桥。

## 卸载

```powershell
& 'F:\DSH\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop remove '@ai-future/dsh-mc-skin'
```

## 开发

在工作台源码根目录运行 `node tools/package-dsh-skin.mjs`。构建把共用模块打入宿主入口，并白名单打包像素工具、眼型模板及预览库；不包含工作台服务器、角色资料、模型密钥或 Python 环境。预览库许可随包提供。

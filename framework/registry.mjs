const pathSetting = (key, label, pathKind, placeholder, help) => ({ key, label, type: 'path', pathKind, placeholder, help });
const urlSetting = (placeholder, help) => ({ key: 'serviceUrl', label: '服务地址', type: 'url', placeholder, help });
const planned = (id, label) => ({ id, label, status: 'planned' });

// requirements / optionalIntegrations 表示计划接入的依赖，不代表已安装、已检测或已连接。
// 此处只声明接入契约；启用模块不会启动工具、模型或外部连接。
export const moduleDefinitions = [
  {
    id: 'cards', name: '角色卡', subtitle: '让角色有自己的故事', usesCharacterContext: false,
    description: '新建与编辑人设、世界书和开场白，检查并导出角色卡。作品与聊天保存在工作台自己的目录。',
    category: 'create', icon: 'cards', accent: '#9e79d9', version: '0.2.0',
    requirements: ['内置角色卡编辑器'], optionalIntegrations: ['SillyTavern'],
    capabilities: [{id:'editor',label:'角色卡编辑器',status:'available'}, {id:'worldbook',label:'世界书管理',status:'available'}],
    settings: [],
  },
  {
    id: 'training', name: 'LoRA 训练', subtitle: '为角色积累专属能力',
    description: '集中整理训练工具与产物位置，计划接入 Next Trainer 的数据集、任务与模型管理；尚未检测工具安装状态。',
    category: 'create', icon: 'training', accent: '#d3a45f', version: '0.1.0',
    requirements: ['Next Trainer'], optionalIntegrations: ['Next Trainer'],
    capabilities: [planned('datasets', '数据集管理'), planned('training', '训练任务')],
    settings: [
      pathSetting('trainerPath', '训练工具目录', 'directory', 'E:\\训练工具', '只检查目录存在与否；启用模块不会开始训练。'),
      pathSetting('outputPath', '训练产物目录', 'directory', 'E:\\训练产物', '预留模型产物位置；不会自动创建、移动或覆盖模型。'),
    ],
  },
  {
    id: 'drawing', name: '角色绘图', subtitle: '把想象画成看得见的样子',
    description: '连接已有 ComfyUI，选择工作流、编辑参数、生成图片并保存到角色作品。',
    category: 'create', icon: 'drawing', accent: '#d781a1', version: '0.2.0',
    requirements: ['ComfyUI'], optionalIntegrations: ['ComfyUI'],
    capabilities: [{id:'workflows',label:'工作流管理',status:'available'}, {id:'generation',label:'图像生成',status:'available'}],
    settings: [
      pathSetting('comfyPath', 'ComfyUI 目录', 'directory', 'E:\\ComfyUI', '填写 ComfyUI 本体目录，包含 main.py、server.py、nodes.py 和 comfy 文件夹。检测也支持便携包根目录。'),
      pathSetting('workflowPath', '工作流目录', 'directory', 'E:\\ComfyUI工作流', '扫描 JSON 工作流并导入副本，原文件保持不变。'),
      pathSetting('outputPath', '作品目录', 'directory', 'E:\\AI出图', '成品另存于此目录的 AI未来工作台 文件夹，原始文件不覆盖。'),
      urlSetting('http://127.0.0.1:8188', '保存后点击连接，读取实际状态；保存本身不连接服务。'),
    ],
  },
  {
    id: 'voice', name: '角色声音', subtitle: '让熟悉的声音陪在身边',
    description: '为角色声线、语音模型与音频素材预留统一入口；TTS 与声音克隆服务尚未接入。',
    category: 'create', icon: 'voice', accent: '#80a8d9', version: '0.1.0',
    requirements: ['TTS / 声音克隆服务'], optionalIntegrations: ['本地语音服务'],
    capabilities: [planned('voices', '声线管理'), planned('speech', '语音生成'), planned('voice-cloning', '声音克隆')],
    settings: [
      pathSetting('modelPath', '语音模型位置', 'either', 'E:\\Voice\\models', '可填写模型文件或模型目录；检查不会加载模型。'),
      pathSetting('outputPath', '音频目录', 'directory', 'E:\\Voice\\output', '后续音频产物的目录。'),
      urlSetting('http://127.0.0.1:8000', 'HTTP / HTTPS 地址；当前不会发送语音请求。'),
    ],
  },
  {
    id: 'companion', name: '虚拟陪伴', subtitle: '在日常里留一个位置',
    description: '计划通过 AIRI 接入角色舞台、桌面交互与陪伴会话；尚未检测 AIRI 安装状态。',
    category: 'companion', icon: 'companion', accent: '#b98dcc', version: '0.1.0',
    requirements: ['AIRI'], optionalIntegrations: ['Live2D', 'VRM', '对话模型服务'],
    capabilities: [planned('stage', '角色舞台'), planned('conversation', '陪伴对话')],
    settings: [
      pathSetting('modelPath', '角色模型文件', 'file', 'E:\\角色素材\\character.vrm', '只记录现有模型文件；当前不会加载或渲染模型。'),
      urlSetting('http://127.0.0.1:8000/v1', 'HTTP / HTTPS 模型服务地址；当前不会开始对话。'),
    ],
  },
  {
    id: 'qq', name: 'QQ 对话', subtitle: '把陪伴延伸到熟悉的聊天里',
    description: '计划通过 OneBot 消息网关接入 QQ 对话、语音与表情包；连接与发送功能尚未接入。',
    category: 'companion', icon: 'qq', accent: '#82b7c4', version: '0.1.0',
    requirements: ['OneBot 消息网关'], optionalIntegrations: ['OneBot'],
    capabilities: [planned('connection', '消息桥接'), planned('rules', '会话与响应规则'), planned('voice', '语音消息'), planned('stickers', '表情包')],
    settings: [
      urlSetting('ws://127.0.0.1:3001', '支持 WS / WSS 或 HTTP / HTTPS；当前不会连接 QQ 或发送消息。'),
      { key: 'accountId', label: '账号标识', type: 'text', placeholder: '用于区分配置的账号标识', help: '仅保存标识；无需填写密码或访问令牌。' },
    ],
  },
  {
    id: 'mc-skin', name: 'MC 皮肤', subtitle: '把角色带进方块世界',
    description: '为 Minecraft 角色皮肤的制作、预览与素材索引预留入口。',
    category: 'create', icon: 'mc-skin', accent: '#88aa70', version: '0.1.0',
    requirements: ['Minecraft 皮肤素材'], optionalIntegrations: ['Minecraft'],
    capabilities: [planned('skin-editor', '皮肤制作'), planned('skin-preview', '皮肤预览'), planned('skin-export', '皮肤导出')],
    settings: [
      pathSetting('workspacePath', '皮肤作品目录', 'directory', 'E:\\MC\\skins', '皮肤素材与作品的目录；不会自动扫描或导入。'),
      pathSetting('skinPath', '当前皮肤文件', 'file', 'E:\\MC\\skins\\character.png', '只检查文件存在；像素和格式检查将在皮肤模块中提供。'),
    ],
  },
  {
    id: 'mc-play', name: 'MC 陪玩', subtitle: '一起探索新的世界',
    description: '计划对接 Minecraft 与 AIRI-Minecraft / 兼容陪玩端，为连接、行动与陪玩状态预留入口；尚未检测安装状态。',
    category: 'companion', icon: 'mc-play', accent: '#69aa91', version: '0.1.0',
    requirements: ['Minecraft', 'AIRI-Minecraft / 兼容陪玩端'], optionalIntegrations: ['Mindcraft'],
    capabilities: [planned('connection', '世界连接'), planned('companion', '角色陪玩')],
    settings: [
      pathSetting('gamePath', '游戏目录', 'directory', 'E:\\MC', '只记录现有游戏目录；不会启动游戏或修改存档。'),
      urlSetting('http://127.0.0.1:17863', '填写陪玩桥接的 HTTP / HTTPS 地址；这里不是 Minecraft 游戏端口。'),
      { key: 'playerName', label: '角色玩家名', type: 'text', placeholder: '角色进入世界时使用的名字', help: '仅保存名字；当前不会加入服务器。' },
    ],
  },
];

function freeze(value) {
  for (const child of Object.values(value)) if (child && typeof child === 'object') freeze(child);
  return Object.freeze(value);
}
freeze(moduleDefinitions);

export function moduleDefinition(id) { return moduleDefinitions.find(module => module.id === id); }
export function defaultConfig(definition) { return Object.fromEntries(definition.settings.map(setting => [setting.key, ''])); }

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
      pathSetting('comfyPath', 'ComfyUI 目录', 'directory', 'E:\\ComfyUI', '填写包含 main.py 的现有安装目录，点击启动后复用其 Python。'),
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
    description: '使用 Minecraft 像素皮肤 Skill，根据角色参考或已有皮肤制作原生 64×64 皮肤，检查图层并预览和导出。',
    category: 'create', icon: 'mc-skin', accent: '#88aa70', version: '0.2.0',
    requirements: ['minecraft-pixel-skin', 'Python / Pillow'], optionalIntegrations: ['Minecraft'],
    capabilities: [{id:'skin-editor',label:'AI 皮肤制作',status:'available'},{id:'skin-preview',label:'分层与立体预览',status:'available'},{id:'skin-export',label:'原生 PNG 导出',status:'available'}],
    settings: [
      pathSetting('workspacePath', '皮肤作品目录', 'directory', 'E:\\MC\\skins', '可选，保存新作品副本；未填写时保存在工作台数据目录。'),
      pathSetting('skinPath', '当前皮肤文件', 'file', 'E:\\MC\\skins\\character.png', '保存后可导入此原生 PNG；导入会检查尺寸、模型、Alpha 和 UV。'),
      pathSetting('pythonPath', 'Python 可执行文件', 'file', '自动查找本机 Python', '需要 Python 3.10+ 与 Pillow；留空自动检测，修改后点击检查环境。'),
    ],
  },
  {
    id: 'mc-play', name: 'MC 陪玩', subtitle: '一起探索新的世界',
    description: '通过 AIRI Minecraft 运行端加入 Java 版世界，查看状态、跟随玩家并使用共用 AI 执行自然语言指令。',
    category: 'companion', icon: 'mc-play', accent: '#69aa91', version: '0.2.0',
    requirements: ['Minecraft Java 版世界', '内置 AIRI Minecraft 运行端'], optionalIntegrations: ['共用 AI 连接'],
    capabilities: [{id:'connection',label:'世界连接',status:'available'},{id:'companion',label:'AIRI 角色陪玩',status:'available'}],
    settings: [
      {key:'serverHost',label:'服务器地址',type:'text',placeholder:'127.0.0.1'},
      {key:'serverPort',label:'游戏端口',type:'text',placeholder:'25565'},
      {key:'gameVersion',label:'游戏版本',type:'text',placeholder:'自动识别'},
      {key:'authMode',label:'登录方式',type:'text',placeholder:'offline'},
      {key:'playerName',label:'机器人玩家名',type:'text',placeholder:'AiriCompanion'},
      {key:'ownerName',label:'你的游戏名',type:'text',placeholder:'Minecraft 玩家名'},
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

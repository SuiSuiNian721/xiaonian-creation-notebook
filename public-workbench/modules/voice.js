import { defineModuleView } from '../module-view.js';
export const mount = defineModuleView({ id:'voice', intro:'为熟悉的文字，找到她的声音。', flow:['音色与文本','语音生成','试听与导出'], guide:['准备希望使用的 TTS 或声音克隆服务。','保存模型位置、输出目录与服务地址。','后续接入文本合成、音色管理和克隆流程；当前不会调用服务或自动播放声音。'] });

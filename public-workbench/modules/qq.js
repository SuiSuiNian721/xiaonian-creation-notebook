import { defineModuleView } from '../module-view.js';
export const mount = defineModuleView({ id:'qq', intro:'在熟悉的聊天窗口里，与她相遇。', flow:['角色人设','消息处理','QQ 私聊与群聊'], guide:['准备你希望接入的 QQ 网关，后续以 OneBot 适配器连接。','记录服务地址与机器人账号，暂不填写访问令牌。','群聊规则、私聊范围和语音消息将在后续接入。保存配置及打开本页都不会连接 QQ。'] });

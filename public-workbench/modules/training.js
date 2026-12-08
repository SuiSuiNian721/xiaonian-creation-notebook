import { defineModuleView } from '../module-view.js';
export const mount = defineModuleView({ id:'training', intro:'把角色的特征，留在模型里。', flow:['整理数据','训练配置','LoRA 产物'], guide:['使用现有 Next Trainer 安装，无需为工作台重复安装。','填写训练器与输出目录，检查路径后保存。','数据集、训练参数、提交与进度将在训练模块细化时接入。本版不会启动 GPU 任务。'] });

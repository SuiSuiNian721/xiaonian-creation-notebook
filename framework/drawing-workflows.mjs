import { spawn } from 'node:child_process';
import { lstatSync, statSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorkbenchError, object } from './contracts.mjs';

const converter = resolve(dirname(fileURLToPath(import.meta.url)), '../integrations/comfy/convert.py');
const scalar = value => ['string', 'number', 'boolean'].includes(typeof value);
export const isLink = value => Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && Number.isInteger(value[1]);

export function validatePrompt(prompt, info) {
  object(prompt, '工作流');
  const entries = Object.entries(prompt);
  if (!entries.length || entries.length > 2000) throw new WorkbenchError(400, '工作流节点数量应在 1–2000 之间。');
  for (const [id, node] of entries) {
    if (!/^[A-Za-z0-9_.:-]{1,160}$/.test(id) || !node || typeof node.class_type !== 'string' || !node.inputs || Array.isArray(node.inputs)) throw new WorkbenchError(400, '工作流节点格式无效，请导出有效的 API JSON。');
    if (!info[node.class_type]) throw new WorkbenchError(400, `ComfyUI 缺少节点 ${node.class_type}，请在该 ComfyUI 环境中安装节点后重新连接。`);
    for (const value of Object.values(node.inputs)) if (isLink(value) && (!Object.hasOwn(prompt, value[0]) || value[1] < 0)) throw new WorkbenchError(400, `节点 ${id} 存在无效连接。`);
  }
  const visited = new Set(); const visiting = new Set();
  function walk(id) {
    if (visiting.has(id)) throw new WorkbenchError(400, `工作流节点 ${id} 存在循环连接。`);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const value of Object.values(prompt[id].inputs)) if (isLink(value)) walk(value[0]);
    visiting.delete(id); visited.add(id);
  }
  for (const [id] of entries) walk(id);
  if (!entries.some(([, node]) => info[node.class_type]?.output_node)) throw new WorkbenchError(400, '工作流没有输出节点，请添加 SaveImage 或 PreviewImage。');
  return prompt;
}

export function workflowFields(prompt, info) {
  const result = [];
  for (const [id, node] of Object.entries(prompt)) {
    const schema = info[node.class_type];
    const definitions = { ...schema?.input?.required, ...schema?.input?.optional };
    for (const [name, value] of Object.entries(node.inputs)) {
      const spec = definitions[name];
      if (!spec || isLink(value) || !scalar(value)) continue;
      const [kind, options = {}] = spec;
      if (!Array.isArray(kind) && !['STRING', 'INT', 'FLOAT', 'BOOLEAN'].includes(kind)) continue;
      result.push({ key: `${id}:${name}`, nodeId: id, input: name, label: name, group: node._meta?.title || schema?.display_name || node.class_type,
        type: Array.isArray(kind) ? 'select' : kind === 'BOOLEAN' ? 'boolean' : ['INT', 'FLOAT'].includes(kind) ? 'number' : 'text',
        value, ...(Array.isArray(kind) ? { choices: kind.filter(scalar) } : {}),
        ...(typeof options.min === 'number' ? { min: options.min } : {}), ...(typeof options.max === 'number' ? { max: Math.min(options.max, Number.MAX_SAFE_INTEGER) } : {}),
        step: kind === 'INT' ? 1 : options.step || 'any', multiline: Boolean(options.multiline) || /text|prompt/.test(name),
        image: name === 'image' && /LoadImage/.test(node.class_type),
      });
    }
  }
  return result;
}

export function applyWorkflowValues(prompt, values, info) {
  object(values, '参数');
  const fields = new Map(workflowFields(prompt, info).map(field => [field.key, field]));
  const next = structuredClone(prompt);
  for (const [key, value] of Object.entries(values)) {
    const field = fields.get(key);
    if (!field) throw new WorkbenchError(400, `不允许修改参数 ${key}。`);
    if (field.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value) || field.step === 1 && !Number.isSafeInteger(value) || field.min !== undefined && value < field.min || field.max !== undefined && value > field.max)) throw new WorkbenchError(400, `${field.group} 的 ${field.label} 数值超出范围。`);
    if (field.type === 'text' && (typeof value !== 'string' || value.length > 100000 || value.includes('\0'))) throw new WorkbenchError(400, `${field.label} 文字无效或过长。`);
    if (field.type === 'boolean' && typeof value !== 'boolean' || field.type === 'select' && !field.choices.includes(value)) throw new WorkbenchError(400, `${field.label} 的选项无效。`);
    next[field.nodeId].inputs[field.input] = value;
  }
  return next;
}

export function isComfyDirectory(directory) {
  try { return ['main.py','server.py','nodes.py'].every(name=>lstatSync(join(directory,name)).isFile()) && lstatSync(join(directory,'comfy')).isDirectory(); }
  catch { return false; }
}

export function pythonForComfy(comfyPath) {
  const base = resolve(comfyPath || '.');
  const candidates = [process.env.AI_FUTURE_COMFY_PYTHON, ...['.venv/Scripts/python.exe','venv/Scripts/python.exe','.venv/bin/python','venv/bin/python','../python_embeded/python.exe','../python/python.exe'].map(path=>resolve(base,path))].filter(Boolean);
  const executable = candidates.find(path=>{try{return statSync(path).isFile();}catch{return false;}});
  if (!executable) throw new WorkbenchError(400, '找不到此 ComfyUI 的 Python 环境。请使用其虚拟环境或便携包内的 Python，也可通过 AI_FUTURE_COMFY_PYTHON 指定。');
  return executable;
}

export async function convertWorkflow(document, info, comfyPath) {
  object(document, '工作流');
  if (!Array.isArray(document.nodes)) return validatePrompt(structuredClone(document.prompt || document), info);
  const python = pythonForComfy(comfyPath);
  return new Promise((resolveResult, reject) => {
    const child = spawn(python, ['-I', converter], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = ''; let error = ''; let settled = false;
    const finish = (failure, value) => { if (settled) return; settled = true; clearTimeout(timer); failure ? reject(failure) : resolveResult(value); };
    const timer = setTimeout(() => { child.kill(); finish(new WorkbenchError(408, '工作流转换超时，请在 ComfyUI 导出 API JSON 后导入。')); }, 20000);
    child.stdout.on('data', bytes => { output += bytes.toString('utf8'); if (output.length > 4 * 1024 * 1024) { child.kill(); finish(new WorkbenchError(413, '转换后工作流过大。')); } });
    child.stderr.on('data', bytes => { if (error.length < 10000) error += bytes.toString('utf8'); });
    child.on('error', () => finish(new WorkbenchError(503, '无法运行 ComfyUI 的 Python，请检查安装路径。')));
    child.on('close', code => { try { if (code) throw new WorkbenchError(400, `工作流无法可靠转换：${error.trim().slice(-1000)}。请导出 API JSON 后导入。`); finish(null, validatePrompt(JSON.parse(output), info)); } catch (failure) { finish(failure); } });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ workflow: document, object_info: info }));
  });
}

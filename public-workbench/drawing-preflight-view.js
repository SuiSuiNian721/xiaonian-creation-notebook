import { escape as e } from './components.js';

export function canImportInspection(result) {
  return result.available && !['missingNodes','missingModels','invalidValues','errors'].some(key => result[key]?.length);
}

export function inspectionMarkup(result) {
  const groups = [['missingNodes','缺失节点'],['missingModels','缺失模型'],['invalidValues','参数问题'],['errors','工作流问题'],['warnings','尚需核实']];
  const lists = groups.filter(([key]) => result[key]?.length).map(([key, label]) => `<section class="drawing-inspection-group"><h3>${e(label)} · ${result[key].length}</h3><ul>${result[key].map(item => {
    const entry = typeof item === 'string' ? {detail:item} : item;
    const location = [entry.nodeId ? `节点 ${entry.nodeId}` : '', entry.classType || '', entry.input || ''].filter(Boolean).join(' · ');
    return `<li>${location ? `<strong>${e(location)}</strong>` : ''}<p>${e(entry.detail || entry.message || (entry.value !== undefined ? String(entry.value) : '请核对该项。'))}</p></li>`;
  }).join('')}</ul></section>`).join('');
  const summary = !result.available ? '当前环境尚未核实' : result.valid ? '节点与参数检查通过' : canImportInspection(result) ? '部分内容需要进一步校验' : '发现需要处理的缺项';
  return `<div class="drawing-check-heading"><strong>${e(summary)}</strong><span class="status-chip ${result.valid ? 'good' : ''}">${e(result.nodeCount ?? 0)} 个节点</span></div>${lists}`;
}

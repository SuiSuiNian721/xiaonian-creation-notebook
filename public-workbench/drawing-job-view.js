import { escape as e, icon } from './components.js';

const active = new Set(['submitting', 'queued', 'running', 'unknown']);
const labels = { submitting: '提交中', queued: '排队中', running: '生成中', unknown: '待核实', completed: '已完成', failed: '失败', cancelled: '已取消' };
const signatures = new WeakMap();

export function renderDrawingJobs(node, allJobs, actions) {
  const jobs = allJobs.slice(0, 30);
  const signature = JSON.stringify(jobs.map(({ preview, progress, ...job }) => ({ ...job, hasProgress: !!progress })));
  if (signatures.get(node) !== signature) {
    signatures.set(node, signature);
    node.innerHTML = jobs.length ? jobs.map(job => `<article class="drawing-job">
      <div class="drawing-job-title"><strong>${e(job.workflowName)}</strong><span class="status-chip ${job.status === 'completed' ? 'good' : ''}">${e(job.cancelRequestedAt && active.has(job.status) ? '正在取消' : labels[job.status] || job.status)}</span></div>
      <div class="drawing-job-meta">${job.characterName ? `<span>${e(job.characterName)}</span>` : ''}<time>${e(new Date(job.createdAt).toLocaleString('zh-CN'))}</time></div>
      ${job.progress && job.status === 'running' ? '<div class="drawing-progress"><progress aria-label="生成进度"></progress><span></span></div>' : ''}
      ${job.error ? `<p class="form-feedback error">${e(job.error)}</p>` : ''}
      ${active.has(job.status) && job.previewMethod !== 'none' ? '<figure class="drawing-live-preview" hidden><img alt="正在生成的过程预览" decoding="async"><figcaption>生成预览</figcaption></figure>' : ''}
      ${job.previewNotice && active.has(job.status) ? `<p class="drawing-preview-notice">${e(job.previewNotice)}</p>` : ''}
      ${job.warning ? `<p class="form-feedback error">${e(job.warning)}</p>` : ''}
      ${job.images?.length ? `<div class="drawing-gallery">${job.images.map(image => `<figure><button class="drawing-image-button" type="button" data-image-view="${e(image.url)}" aria-label="放大查看 ${e(image.sourceName)}"><img src="${e(image.url)}" alt="${e(image.sourceName)}" loading="lazy"></button><figcaption><a class="text-link" href="${e(image.url)}?download=1" download="${e(image.filename)}">${icon('download')}保存图片</a></figcaption></figure>`).join('')}</div>` : ''}
      ${active.has(job.status) ? `<div class="drawing-actions"><button type="button" class="button small" data-job-refresh="${e(job.id)}">核实状态</button><button type="button" class="button small" data-job-cancel="${e(job.id)}" ${job.cancelRequestedAt ? 'disabled' : ''}>取消任务</button></div>` : ''}
    </article>`).join('') : '<div class="drawing-empty">暂无绘图作品</div>';
    node.querySelectorAll('[data-job-refresh]').forEach(button => { button.onclick = () => actions.refresh(button, button.dataset.jobRefresh); });
    node.querySelectorAll('[data-job-cancel]').forEach(button => { button.onclick = () => actions.cancel(button, button.dataset.jobCancel); });
    node.querySelectorAll('[data-image-view]').forEach(button => { button.onclick = () => actions.view(button.dataset.imageView); });
  }
  node.querySelectorAll('.drawing-job').forEach((article, index) => {
    const job = jobs[index], progress = article.querySelector('progress');
    if (progress && job.progress) {
      progress.max = job.progress.max; progress.value = job.progress.value;
      progress.nextElementSibling.textContent = `${job.progress.value} / ${job.progress.max}`;
    }
    const figure = article.querySelector('.drawing-live-preview'); if (!figure) return;
    const image = figure.querySelector('img');
    if (!job.preview?.url) { figure.hidden = true; image.onload = null; image.onerror = null; image.removeAttribute('src'); return; }
    if (image.getAttribute('src') !== job.preview.url) {
      image.onload = () => { figure.hidden = false; };
      image.onerror = () => { figure.hidden = true; };
      image.src = job.preview.url;
    }
  });
}

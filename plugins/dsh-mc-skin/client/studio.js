const ACTIVE = new Set(['queued', 'designing', 'rendering']);
const STATUS = { queued: '等待制作', designing: '设计像素中', rendering: '制作与校验中', completed: '待确认', failed: '制作失败', cancelled: '已取消', interrupted: '已中断' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const fileBase64 = (file, signal) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  const abort = () => { reader.abort(); reject(new DOMException('图像读取已取消', 'AbortError')); };
  const clear = () => signal.removeEventListener('abort', abort);
  reader.onload = () => { clear(); resolve(String(reader.result).split(',')[1]); };
  reader.onerror = () => { clear(); reject(new Error('图像读取失败，请重新选择文件。')); };
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) { abort(); return; }
  reader.readAsDataURL(file);
});

function fileBlob(value) {
  const raw = atob(value.base64);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index);
  return new Blob([bytes], { type: value.mime || 'application/octet-stream' });
}

/** Mount a desktop studio; drafts belong to the plugin, transient resources to this mount. */
export function mountStudio(root, { draft, fileActions }) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const find = selector => root.querySelector(selector);
  const on = (node, event, listener) => node.addEventListener(event, listener, { signal });
  let data = { runtime: {}, jobs: [], models: [], modelErrors: [], config: {} };
  let timer, refreshing = false, refreshAgain = false, busy = false, uploading = false;
  let viewer = null, previewKey = '', previewGeneration = 0, mode = '3d', disposed = false;
  let previewScript = null, viewerPromise = null;
  let settingsSnapshot = '';
  const assets = new Map();
  const urls = new Set();

  root.innerHTML = `<div class="afs-page">
    <header class="afs-heading"><h1>MC 皮肤</h1><button type="button" data-action="settings" aria-expanded="false" aria-controls="afs-settings">设置</button></header>
    <section id="afs-settings" class="afs-settings" hidden aria-label="皮肤制作设置">
      <form id="afs-config-form"><div class="afs-settings-grid">
        <label class="afs-field">AI 模型<select id="afs-ai-model" required></select></label>
        <label class="afs-field">Python 路径<input id="afs-python" autocomplete="off" placeholder="自动检测"></label>
        <label class="afs-field">作品目录<input id="afs-workspace" autocomplete="off" placeholder="使用插件资料目录"></label>
        <label class="afs-field">原皮肤路径<input id="afs-skin-path" autocomplete="off" placeholder="64×64 PNG 的绝对路径"></label>
      </div><p id="afs-model-notice" class="afs-feedback" role="status"></p>
      <div class="afs-config-actions"><button type="button" data-action="import-configured">导入已配置皮肤</button><button type="button" data-action="check">检查环境</button><button type="submit" class="afs-primary">保存设置</button></div></form>
    </section>
    <div id="afs-feedback" class="afs-feedback" role="status" aria-live="polite"></div>
    <div class="afs-workspace">
      <section class="afs-editor" aria-labelledby="afs-editor-title">
        <div class="afs-section-title"><h2 id="afs-editor-title">制作皮肤</h2><button type="button" class="afs-text" data-action="new">新建</button></div>
        <p id="afs-parent" class="afs-parent" hidden></p>
        <form id="afs-create-form">
          <label class="afs-field">作品名称<input id="afs-name" required maxlength="100" autocomplete="off" placeholder="为这份皮肤命名"></label>
          <div class="afs-upload-row"><button type="button" data-action="reference">添加参考图</button><button type="button" data-action="source">导入原皮肤</button></div>
          <input id="afs-reference-file" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden>
          <input id="afs-source-file" type="file" accept="image/png" hidden>
          <div id="afs-references" class="afs-references"></div><div id="afs-source" class="afs-source" hidden></div>
          <div class="afs-choice-row"><label class="afs-field">皮肤模型<select id="afs-model"><option value="slim">Slim · 细手臂</option><option value="classic">Classic · 标准手臂</option></select></label>
          <label class="afs-field">眼型<select id="afs-eyes"><option value="eye_A">第一种角色眼睛</option><option value="eye_B">第二种角色眼睛</option><option value="keep" hidden>保持原眼型</option></select></label></div>
          <label class="afs-field">制作要求<textarea id="afs-instruction" required rows="7" maxlength="12000" placeholder="发型、衣装、配色，或需要修改的部位…"></textarea></label>
          <div class="afs-submit-row"><button type="button" data-action="cancel" hidden>取消制作</button><button type="submit" id="afs-submit" class="afs-primary">生成皮肤</button></div>
        </form>
        <div class="afs-runtime"><span id="afs-runtime">正在检查环境…</span><button type="button" class="afs-text" data-action="runtime-settings">配置</button></div>
      </section>
      <section class="afs-result" aria-label="预览与版本">
        <div class="afs-preview">
          <div class="afs-section-title"><h2 id="afs-preview-title">皮肤预览</h2><span id="afs-version-status"></span></div>
          <div class="afs-preview-tabs" role="group" aria-label="预览方式"><button type="button" data-mode="3d" aria-pressed="true">立体</button><button type="button" data-mode="uv" aria-pressed="false">UV 展开</button><button type="button" data-mode="layers" aria-pressed="false" disabled>分层图</button></div>
          <div id="afs-preview-empty" class="afs-preview-empty">生成或导入一份皮肤</div>
          <div id="afs-preview-content" hidden>
            <div id="afs-3d-region" class="afs-3d-region"><canvas id="afs-canvas" aria-label="可拖动旋转的皮肤立体预览"></canvas></div>
            <div id="afs-uv-region" class="afs-flat-region" hidden><img id="afs-uv" alt="64×64 皮肤 UV 展开图"></div>
            <div id="afs-layers-region" class="afs-layers-region" hidden><img id="afs-layers" alt="皮肤基础层与外层的逐面分层图"></div>
            <div id="afs-view-controls" class="afs-view-controls"><label>视角<select id="afs-angle"><option value="angle">斜侧面</option><option value="front">正面</option><option value="back">背面</option><option value="other">另一侧</option><option value="top">顶部</option></select></label><label><input type="checkbox" id="afs-base" checked>基础层</label><label><input type="checkbox" id="afs-outer" checked>外层</label></div>
          </div>
          <p id="afs-preview-error" class="afs-feedback afs-error" role="status" hidden></p>
          <div id="afs-version-actions" hidden><div class="afs-downloads"><button type="button" class="afs-primary" data-download="skin.png">下载 PNG</button><button type="button" data-action="continue">继续修改</button><button type="button" data-action="approve">确认版本</button></div><div class="afs-extra-downloads"><button type="button" class="afs-text" data-download="layers.png">分层图</button><button type="button" class="afs-text" data-download="manifest.json">检查清单</button><button type="button" class="afs-text" data-download="preview.html">离线预览</button></div></div>
        </div>
        <section class="afs-history-section" aria-labelledby="afs-history-title"><div class="afs-section-title"><h2 id="afs-history-title">作品版本</h2><button type="button" class="afs-text" data-action="refresh">刷新</button></div><div id="afs-history" class="afs-history"><p class="afs-empty">暂无作品</p></div></section>
      </section>
    </div>
  </div>`;

  async function api(action, value = {}) {
    const response = await fetch('api/ai-future-skin/request', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, value }), signal,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : result.error?.message || `请求失败（${response.status}）`);
    signal.throwIfAborted();
    return result;
  }
  function feedback(message = '', error = false) {
    if (signal.aborted) return;
    find('#afs-feedback').textContent = message;
    find('#afs-feedback').classList.toggle('afs-error', error);
  }
  function remember() {
    draft.name = find('#afs-name').value;
    draft.instruction = find('#afs-instruction').value;
    draft.model = find('#afs-model').value;
    draft.eyeTemplate = find('#afs-eyes').value === 'keep' ? null : find('#afs-eyes').value;
  }
  function restore() {
    find('#afs-name').value = draft.name;
    find('#afs-instruction').value = draft.instruction;
    find('#afs-model').value = draft.model;
    drawSources();
  }
  const activeJob = () => data.jobs.find(job => ACTIVE.has(job.status));
  const selectedJob = () => data.jobs.find(job => job.id === draft.selectedJobId);
  function settingsValues() {
    let provider = '', model = '';
    try { [provider, model] = JSON.parse(find('#afs-ai-model').value); } catch { /* No model is configured yet. */ }
    return { provider, model, pythonPath: find('#afs-python').value.trim(), workspacePath: find('#afs-workspace').value.trim(), skinPath: find('#afs-skin-path').value.trim() };
  }
  function drawSettings() {
    const config = draft.settings || data.config;
    const snapshot = JSON.stringify([config, data.models, data.modelErrors]);
    if (snapshot === settingsSnapshot) return;
    settingsSnapshot = snapshot;
    const selected = JSON.stringify([config.provider || '', config.model || '']);
    const options = data.models.map(model => ({ value: JSON.stringify([model.provider, model.id]), label: `${model.providerName || model.provider} · ${model.name || model.id}${model.vision === false ? '（不支持参考图）' : ''}` }));
    if (config.provider && config.model && !options.some(option => option.value === selected)) options.unshift({ value: selected, label: `${config.provider} · ${config.model}（当前不可用）` });
    find('#afs-ai-model').innerHTML = '<option value="">选择 DSH 模型</option>' + options.map(option => `<option value="${escape(option.value)}">${escape(option.label)}</option>`).join('');
    find('#afs-ai-model').value = selected;
    find('#afs-python').value = config.pythonPath || '';
    find('#afs-workspace').value = config.workspacePath || '';
    find('#afs-skin-path').value = config.skinPath || '';
    find('#afs-model-notice').textContent = !data.models.length ? '暂无可用模型，请先在 DSH 设置中配置模型连接，再刷新。' : (data.modelErrors || []).map(error => typeof error === 'string' ? error : error.message || error.error || '').filter(Boolean).join('；');
  }
  function toggleSettings(open = find('#afs-settings').hidden) {
    find('#afs-settings').hidden = !open;
    find('[data-action="settings"]').setAttribute('aria-expanded', String(open));
    if (open) find('#afs-ai-model').focus();
  }
  function asset(key, action, value) {
    if (!assets.has(key)) {
      const promise = api(action, value).then(result => {
        const blob = fileBlob(result);
        signal.throwIfAborted();
        const url = URL.createObjectURL(blob);
        urls.add(url);
        return { ...result, blob, url };
      }).catch(error => { assets.delete(key); throw error; });
      assets.set(key, promise);
    }
    return assets.get(key);
  }
  const uploadAsset = id => asset(`upload:${id}`, 'readUpload', { id });
  const jobAsset = (id, filename) => asset(`job:${id}:${filename}`, 'readFile', { id, filename });
  function drawSources() {
    const references = find('#afs-references');
    references.innerHTML = draft.references.map(item => `<figure><img data-upload="${escape(item.id)}" alt="${escape(item.name)}"><button type="button" data-remove-reference="${escape(item.id)}" aria-label="移除参考图 ${escape(item.name)}">移除</button></figure>`).join('');
    const source = find('#afs-source');
    source.hidden = !draft.source;
    source.innerHTML = draft.source ? `<img data-upload="${escape(draft.source.id)}" alt="原皮肤"><span>${escape(draft.source.name)}</span><button type="button" class="afs-text" data-action="remove-source">移除</button>` : '';
    root.querySelectorAll('[data-upload]').forEach(image => {
      void uploadAsset(image.dataset.upload).then(item => { if (image.isConnected && !signal.aborted) image.src = item.url; }).catch(error => { if (!signal.aborted) feedback(error.message, true); });
    });
    const parent = data.jobs.find(job => job.id === draft.parentId);
    find('#afs-parent').hidden = !draft.parentId;
    find('#afs-parent').textContent = parent ? `正在修改 ${parent.name} · v${parent.version}` : draft.parentId ? '正在修改已有版本' : '';
    find('#afs-editor-title').textContent = draft.parentId || draft.source ? '修改皮肤' : '制作皮肤';
    find('#afs-eyes option[value="keep"]').hidden = !draft.parentId && !draft.source;
    find('#afs-eyes').value = draft.eyeTemplate || 'keep';
    drawStatus();
  }
  function drawStatus() {
    const active = activeJob();
    const locked = busy || uploading;
    find('#afs-create-form').setAttribute('aria-busy', String(locked || !!active));
    find('#afs-submit').disabled = locked || !!active || !data.runtime.available || !data.config.provider || !data.config.model;
    find('#afs-submit').textContent = busy ? '正在提交…' : active ? STATUS[active.status] : draft.parentId || draft.source ? '生成新版本' : '生成皮肤';
    find('[data-action="cancel"]').hidden = !active;
    find('[data-action="cancel"]').disabled = busy;
    find('[data-action="reference"]').disabled = locked || draft.references.length >= 3;
    find('[data-action="source"]').disabled = locked;
    find('[data-action="new"]').disabled = locked;
    find('#afs-model').disabled = locked || !!draft.source || !!draft.parentId;
    find('#afs-runtime').textContent = !data.runtime.available ? data.runtime.error || '制作环境未就绪' : !data.config.provider || !data.config.model ? '请在设置中选择 AI 模型' : '制作环境已就绪';
    find('#afs-runtime').title = data.runtime.error || '';
    find('[data-action="import-configured"]').disabled = locked || !data.config.skinPath || !!draft.settings;
    find('#afs-config-form button[type="submit"]').disabled = locked;
    const approved = !!selectedJob()?.approved;
    find('[data-action="approve"]').disabled = locked || approved;
    find('[data-action="approve"]').textContent = approved ? '已确认版本' : '确认版本';
    find('[data-action="continue"]').disabled = locked;
  }
  function drawHistory() {
    find('#afs-history').innerHTML = data.jobs.length ? data.jobs.map(job => `<button type="button" class="afs-history-item" data-job="${escape(job.id)}" aria-pressed="${job.id === draft.selectedJobId}"><span><strong>${escape(job.name)}</strong><small>v${escape(job.version)}</small></span><span class="${job.status === 'failed' ? 'afs-error' : ''}">${escape(job.approved ? '已确认' : STATUS[job.status] || job.status)}</span></button>`).join('') : '<p class="afs-empty">暂无作品</p>';
  }
  function resize() {
    if (!viewer || mode !== '3d' || signal.aborted) return;
    const region = find('#afs-3d-region');
    if (region.clientWidth > 0) viewer.setSize(region.clientWidth, Math.max(300, region.clientHeight));
  }
  function applyAngle() {
    if (!viewer) return;
    const value = find('#afs-angle').value;
    const angle = { angle: .62, front: 0, back: Math.PI, other: -.62, top: 0 }[value];
    viewer.camera.position.set(Math.sin(angle) * 68, value === 'top' ? 70 : 0, Math.cos(angle) * (value === 'top' ? .1 : 68));
    viewer.camera.lookAt(0, 0, 0);
    viewer.controls.target.set(0, 0, 0);
    viewer.camera.updateProjectionMatrix();
  }
  function applyLayers() {
    if (!viewer) return;
    for (const part of ['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg']) {
      viewer.playerObject.skin[part].innerLayer.visible = find('#afs-base').checked;
      viewer.playerObject.skin[part].outerLayer.visible = find('#afs-outer').checked;
    }
  }
  function switchMode(next = mode) {
    mode = next === 'layers' && !selectedJob()?.files?.['layers.png'] ? 'uv' : next;
    root.querySelectorAll('[data-mode]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
      button.disabled = button.dataset.mode === 'layers' && !selectedJob()?.files?.['layers.png'];
    });
    find('#afs-3d-region').hidden = mode !== '3d';
    find('#afs-uv-region').hidden = mode !== 'uv';
    find('#afs-layers-region').hidden = mode !== 'layers';
    find('#afs-view-controls').hidden = mode !== '3d';
    if (viewer) viewer.renderPaused = mode !== '3d';
    resize();
  }
  function loadViewer() {
    if (window.skinview3d) return Promise.resolve(window.skinview3d);
    if (!viewerPromise) viewerPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      previewScript = script;
      script.src = 'api/ai-future-skin/viewer.js';
      const abort = () => { script.remove(); reject(new DOMException('预览已关闭', 'AbortError')); };
      signal.addEventListener('abort', abort, { once: true });
      script.onload = () => { signal.removeEventListener('abort', abort); script.remove(); window.skinview3d ? resolve(window.skinview3d) : reject(new Error('预览组件未正确加载。')); };
      script.onerror = () => { signal.removeEventListener('abort', abort); script.remove(); viewerPromise = null; reject(new Error('无法加载立体预览组件，请刷新后重试。')); };
      document.head.append(script);
    });
    return viewerPromise;
  }
  async function drawPreview() {
    const job = selectedJob(), source = job ? null : draft.source;
    const key = job?.files?.['skin.png'] ? `job:${job.id}` : source ? `upload:${source.id}` : '';
    find('#afs-preview-title').textContent = job ? `${job.name} · v${job.version}` : source ? '原皮肤预览' : '皮肤预览';
    find('#afs-version-status').textContent = job ? job.approved ? '已确认' : STATUS[job.status] || '' : '';
    find('#afs-version-actions').hidden = !job?.files?.['skin.png'];
    find('#afs-preview-empty').hidden = !!key;
    find('#afs-preview-content').hidden = !key;
    find('#afs-preview-empty').textContent = job ? job.error || STATUS[job.status] || '暂无预览' : '生成或导入一份皮肤';
    if (key === previewKey && key) { switchMode(); return; }
    previewKey = key;
    const generation = ++previewGeneration;
    viewer?.dispose(); viewer = null;
    find('#afs-preview-error').hidden = true;
    find('#afs-uv').removeAttribute('src'); find('#afs-layers').removeAttribute('src');
    delete find('#afs-canvas').dataset.ready;
    if (!key) return;
    const current = () => !signal.aborted && generation === previewGeneration;
    try {
      const image = job ? await jobAsset(job.id, 'skin.png') : await uploadAsset(source.id);
      if (!current()) return;
      find('#afs-uv').src = image.url;
      if (job?.files?.['layers.png']) void jobAsset(job.id, 'layers.png').then(layer => { if (current()) find('#afs-layers').src = layer.url; }).catch(error => { if (current()) feedback(error.message, true); });
      switchMode();
      try {
        const library = await loadViewer();
        if (!current()) return;
        const region = find('#afs-3d-region');
        const instance = new library.SkinViewer({ canvas: find('#afs-canvas'), width: Math.max(240, region.clientWidth), height: 400, fov: 32, zoom: 1 });
        viewer = instance;
        await instance.loadSkin(image.url, { model: job?.model || source.model });
        if (!current()) return;
        instance.globalLight.intensity = 0; instance.cameraLight.intensity = 0;
        instance.playerObject.skin.traverse(object => {
          if (!object.isMesh) return;
          for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
            if (!material.map) continue;
            material.map.colorSpace = ''; material.map.needsUpdate = true;
            material.emissiveMap = material.map; material.emissive.set(0xffffff);
            material.emissiveIntensity = 1; material.color.set(0); material.needsUpdate = true;
          }
        });
        applyAngle(); applyLayers(); switchMode();
        find('#afs-canvas').dataset.ready = 'true';
      } catch (error) {
        if (!current()) return;
        viewer?.dispose(); viewer = null;
        find('#afs-preview-error').textContent = `立体预览不可用：${error.message}。可继续查看 UV 展开图。`;
        find('#afs-preview-error').hidden = false;
        switchMode('uv');
      }
    } catch (error) {
      if (!current()) return;
      previewKey = '';
      find('#afs-preview-error').textContent = error.message;
      find('#afs-preview-error').hidden = false;
    }
  }
  async function refresh() {
    if (signal.aborted) return;
    if (refreshing) { refreshAgain = true; return; }
    refreshing = true;
    try {
      data = await api('state');
      if (!draft.selectedJobId && !draft.source && data.jobs.length) draft.selectedJobId = data.jobs[0].id;
      if (draft.selectedJobId && !data.jobs.some(job => job.id === draft.selectedJobId)) draft.selectedJobId = null;
      if (!draft.settings || !settingsSnapshot) drawSettings();
      drawSources(); drawHistory(); void drawPreview();
    } catch (error) { if (!signal.aborted) feedback(error.message, true); }
    finally {
      refreshing = false; clearTimeout(timer);
      if (!signal.aborted && (refreshAgain || activeJob())) {
        const delay = refreshAgain ? 0 : 1400;
        refreshAgain = false; timer = setTimeout(() => void refresh(), delay);
      }
    }
  }
  async function run(operation) {
    if (busy || signal.aborted) return;
    busy = true; drawStatus(); feedback();
    try { await operation(); }
    catch (error) { if (!signal.aborted) feedback(error.message, true); }
    finally { busy = false; if (!signal.aborted) drawStatus(); }
  }
  async function upload(files, kind) {
    if (busy || uploading || !files.length) return;
    if (kind === 'reference' && draft.references.length + files.length > 3) { feedback('最多添加三张参考图。', true); return; }
    remember(); uploading = true; drawStatus(); feedback('正在检查图像…');
    try {
      for (const file of files) {
        if (file.size > 8 * 1024 * 1024) throw new Error('每张图像不能超过 8 MiB。');
        const base64 = await fileBase64(file, signal);
        signal.throwIfAborted();
        const item = await api('upload', { fileName: file.name, base64, kind, ...(kind === 'skin' ? { model: draft.model } : {}) });
        if (kind === 'skin') Object.assign(draft, { source: item, parentId: null, selectedJobId: null, eyeTemplate: null });
        else draft.references.push(item);
      }
      feedback();
    } catch (error) { if (!signal.aborted) feedback(error.message, true); }
    finally { uploading = false; if (!signal.aborted) { restore(); void drawPreview(); } }
  }
  async function download(filename) {
    const job = selectedJob();
    if (!job?.files?.[filename]) return;
    const item = await jobAsset(job.id, filename);
    const name = `${job.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')} - v${job.version} - ${filename}`;
    await fileActions.save({ url: item.url, name, mediaType: item.mime, read: async () => item.blob }, 'saveAs');
  }
  on(find('#afs-create-form'), 'input', remember);
  on(find('#afs-create-form'), 'change', remember);
  on(find('#afs-config-form'), 'input', () => { draft.settings = settingsValues(); drawStatus(); });
  on(find('#afs-config-form'), 'change', () => { draft.settings = settingsValues(); drawStatus(); });
  on(find('#afs-config-form'), 'submit', event => {
    event.preventDefault();
    void run(async () => {
      const config = settingsValues();
      await api('saveConfig', config);
      draft.settings = null;
      await refresh(); feedback('设置已保存。');
    });
  });
  on(find('#afs-create-form'), 'submit', event => {
    event.preventDefault();
    if (busy || uploading || activeJob()) return;
    remember();
    void run(async () => {
      const value = { name: draft.name.trim(), instruction: draft.instruction.trim(), model: draft.model, eyeTemplate: draft.eyeTemplate, referenceIds: draft.references.map(item => item.id), sourceId: draft.source?.id || null, parentId: draft.parentId || null };
      const fingerprint = JSON.stringify(value);
      if (draft.pendingRequest?.fingerprint !== fingerprint) draft.pendingRequest = { fingerprint, id: crypto.randomUUID() };
      const job = await api('submit', { ...value, requestId: draft.pendingRequest.id });
      draft.pendingRequest = null; draft.selectedJobId = job.id;
      await refresh();
    });
  });
  on(find('#afs-reference-file'), 'change', event => { const files = [...event.target.files]; event.target.value = ''; void upload(files, 'reference'); });
  on(find('#afs-source-file'), 'change', event => { const files = [...event.target.files]; event.target.value = ''; void upload(files, 'skin'); });
  on(find('#afs-angle'), 'change', applyAngle);
  on(find('#afs-base'), 'change', applyLayers);
  on(find('#afs-outer'), 'change', applyLayers);
  on(root, 'click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.dataset.mode) { switchMode(button.dataset.mode); return; }
    if (button.dataset.job) { draft.selectedJobId = button.dataset.job; drawHistory(); drawStatus(); void drawPreview(); return; }
    if (button.dataset.download) { void run(() => download(button.dataset.download)); return; }
    if (button.dataset.removeReference) { if (busy || uploading) return; draft.references = draft.references.filter(item => item.id !== button.dataset.removeReference); drawSources(); return; }
    switch (button.dataset.action) {
      case 'settings': toggleSettings(); break;
      case 'runtime-settings': toggleSettings(true); break;
      case 'reference': find('#afs-reference-file').click(); break;
      case 'source': find('#afs-source-file').click(); break;
      case 'refresh': previewKey = ''; void refresh(); break;
      case 'check': void run(async () => { await api('check'); await refresh(); feedback(data.runtime.available ? '制作环境已就绪。' : data.runtime.error || '环境检查未通过。', !data.runtime.available); }); break;
      case 'new':
        Object.assign(draft, { name: '', instruction: '', model: 'slim', eyeTemplate: 'eye_A', references: [], source: null, parentId: null, selectedJobId: null, pendingRequest: null });
        restore(); drawHistory(); void drawPreview(); feedback(); find('#afs-name').focus(); break;
      case 'remove-source':
        if (busy || uploading) return;
        draft.source = null; draft.eyeTemplate ||= 'eye_A'; restore(); void drawPreview(); break;
      case 'continue': {
        const job = selectedJob(); if (job?.status !== 'completed') return;
        Object.assign(draft, { parentId: job.id, source: null, name: job.name, model: job.model, eyeTemplate: null, instruction: '', pendingRequest: null });
        restore(); feedback(); find('#afs-instruction').focus(); break;
      }
      case 'approve': { const job = selectedJob(); if (job) void run(async () => { await api('approve', { id: job.id }); await refresh(); }); break; }
      case 'cancel': { const job = activeJob(); if (job) void run(async () => { await api('cancel', { id: job.id }); await refresh(); }); break; }
      case 'import-configured': void run(async () => {
        remember(); const item = await api('importConfigured', { model: draft.model });
        Object.assign(draft, { source: item, parentId: null, selectedJobId: null, eyeTemplate: null });
        restore(); void drawPreview(); toggleSettings(false);
      }); break;
    }
  });
  const observer = new ResizeObserver(resize);
  observer.observe(find('#afs-3d-region'));
  restore(); void refresh();
  return function dispose() {
    if (disposed) return;
    disposed = true; remember(); lifetime.abort(); clearTimeout(timer);
    previewGeneration++; viewer?.dispose(); viewer = null; observer.disconnect(); previewScript?.remove();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear(); assets.clear(); root.replaceChildren();
  };
}

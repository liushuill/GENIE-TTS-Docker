const API = '';
const SOURCE_LABELS = {
  converted: { label: '本地转换', icon: '🧊', class: 'bg-cyan-900 text-cyan-200' },
  imported:  { label: '本地导入', icon: '📦', class: 'bg-amber-900 text-amber-200' },
  hf:        { label: 'HuggingFace', icon: '☁️', class: 'bg-violet-900 text-violet-200' },
};

let statusData = null;

// ---- Toast ----
function toast(msg, type = 'info') {
  const el = document.getElementById('toast');
  el.className = `fixed top-4 right-4 z-50 px-4 py-2 rounded-lg shadow-lg text-sm font-medium transition-all duration-300 ${
    type === 'error' ? 'bg-red-700 text-white' :
    type === 'success' ? 'bg-emerald-700 text-white' :
    'bg-zinc-700 text-zinc-100'
  }`;
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}

// ---- API helpers ----
async function fetchJSON(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(body.slice(0, 200));
  }
  return res.json();
}

async function fetchBlob(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(body.slice(0, 200));
  }
  return res.blob();
}

// ---- Tab Switching ----
function switchTab(name) {
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === name);
    const spans = b.querySelectorAll('span, svg');
    if (b.dataset.tab === name) {
      b.classList.remove('text-zinc-400');
      b.classList.add('text-blue-400');
    } else {
      b.classList.remove('text-blue-400');
      b.classList.add('text-zinc-400');
    }
  });
  renderTab(name);
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// ---- Status ----
async function fetchStatus() {
  try {
    statusData = await fetchJSON('/api/webui/status');
    document.getElementById('status-badge').textContent = '运行中';
    document.getElementById('status-badge').className = 'text-xs px-2 py-1 rounded-full bg-emerald-700';
    return statusData;
  } catch (e) {
    document.getElementById('status-badge').textContent = '离线';
    document.getElementById('status-badge').className = 'text-xs px-2 py-1 rounded-full bg-red-700';
    throw e;
  }
}

// ---- Render Functions ----
function renderTab(name) {
  const main = document.getElementById('main-content');
  switch (name) {
    case 'characters': renderCharacters(main); break;
    case 'import': renderImport(main); break;
    case 'tts': renderTTS(main); break;
    case 'config': renderConfig(main); break;
    case 'settings': renderSettings(main); break;
  }
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ======================== Characters Tab ========================
async function renderCharacters(main) {
  main.innerHTML = '<div class="text-center py-8 text-zinc-500">加载中...</div>';
  try {
    const data = await fetchStatus();
    let html = '<h2 class="text-lg font-bold mb-4">预定义角色</h2>';

    if (data.characters.length === 0) {
      html += '<p class="text-zinc-500 text-sm mb-4">暂无已配置的角色。请先导入模型或加载 HF 预定义角色。</p>';
    } else {
    html += '<div class="space-y-3">';
    for (const ch of data.characters) {
      const src = SOURCE_LABELS[ch.source] || SOURCE_LABELS.imported;
      const loadedClass = ch.loaded ? 'bg-emerald-900 text-emerald-200' : 'bg-zinc-700 text-zinc-400';
      const loadedText = ch.loaded ? '已加载' : '未加载';
      html += `
        <div class="bg-zinc-800 rounded-xl p-4 border border-zinc-700">
          <div class="flex items-center justify-between mb-2">
            <h3 class="font-bold text-base">${escapeHtml(ch.name)}</h3>
            <span class="text-xs px-2 py-0.5 rounded-full ${src.class}">${src.icon} ${src.label}</span>
          </div>
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs text-zinc-400">${escapeHtml(ch.language)}</span>
            <span class="text-xs px-2 py-0.5 rounded-full ${loadedClass}">${loadedText}</span>
          </div>
          <div class="flex gap-2">
            ${ch.loaded
              ? `<button onclick="unloadCharacter('${escapeHtml(ch.name)}')" class="flex-1 px-3 py-1.5 text-xs rounded-lg bg-zinc-700 hover:bg-zinc-600 text-zinc-300 transition-colors">卸载</button>`
              : `<button onclick="loadCharacter('${escapeHtml(ch.name)}')" class="flex-1 px-3 py-1.5 text-xs rounded-lg bg-blue-700 hover:bg-blue-600 text-white transition-colors">加载</button>`
            }
            <button onclick="switchToTTS('${escapeHtml(ch.name)}')" class="flex-1 px-3 py-1.5 text-xs rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white transition-colors">TTS</button>
            <button onclick="deleteCharacter('${escapeHtml(ch.name)}')" class="px-3 py-1.5 text-xs rounded-lg bg-red-800 hover:bg-red-700 text-red-200 transition-colors">删除</button>
          </div>
        </div>`;
    }
      html += '</div>';
    }

    // Unconfigured models
    if (data.unconfigured_models && data.unconfigured_models.length > 0) {
      html += '<h3 class="text-md font-bold mt-6 mb-2">未配置的模型目录</h3>';
      html += '<div class="space-y-2">';
      for (const dir of data.unconfigured_models) {
        html += `<div class="bg-zinc-800 rounded-lg px-4 py-3 flex items-center justify-between border border-zinc-700">
          <span class="text-sm">${escapeHtml(dir)}</span>
          <button onclick="switchTab('config')" class="text-xs px-3 py-1 rounded bg-blue-700 hover:bg-blue-600 text-white">配置</button>
        </div>`;
      }
      html += '</div>';
    }

    main.innerHTML = html;
  } catch (e) {
    main.innerHTML = `<div class="text-center py-8 text-red-400"><p>无法连接服务器</p><p class="text-xs text-zinc-500 mt-2">${escapeHtml(e.message)}</p></div>`;
  }
}

// ---- Character Load/Unload/Delete actions ----
async function loadCharacter(name) {
  try {
    const fd = new FormData();
    fd.append('character_name', name);
    await fetchJSON('/api/webui/characters/load', { method: 'POST', body: fd });
    toast(`角色 "${name}" 加载成功`, 'success');
    renderTab('characters');
  } catch (e) {
    toast(`加载失败: ${e.message}`, 'error');
  }
}

async function unloadCharacter(name) {
  try {
    const fd = new FormData();
    fd.append('character_name', name);
    await fetchJSON('/api/webui/characters/unload', { method: 'POST', body: fd });
    toast(`角色 "${name}" 已卸载`, 'success');
    renderTab('characters');
  } catch (e) {
    toast(`卸载失败: ${e.message}`, 'error');
  }
}

async function deleteCharacter(name) {
  if (!confirm(`确定要删除角色 "${name}" 吗？`)) return;
  try {
    const fd = new FormData();
    fd.append('character_name', name);
    await fetchJSON('/api/webui/characters/config', { method: 'DELETE', body: fd });
    toast(`角色 "${name}" 已删除`, 'success');
    renderTab('characters');
  } catch (e) {
    toast(`删除失败: ${e.message}`, 'error');
  }
}

function switchToTTS(name) {
  switchTab('tts');
  // 稍等 render 完成后选中角色
  setTimeout(() => {
    const sel = document.getElementById('tts-character');
    if (sel) sel.value = name;
  }, 100);
}

// ======================== Import Tab ========================
function renderImport(main) {
  main.innerHTML = `
    <h2 class="text-lg font-bold mb-4">模型导入</h2>
    <p class="text-sm text-zinc-400 mb-4">上传 PyTorch 模型 (.ckpt + .pth)，可选附带参考音频，转换完成后自动注册为预定义角色。</p>
    <div class="bg-zinc-800 rounded-xl p-4 border border-zinc-700 space-y-4">
      <div>
        <label class="block text-sm font-medium mb-1">角色名称 <span class="text-red-400">*</span></label>
        <input id="import-name" type="text" class="w-full bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500" placeholder="例如: my_voice">
      </div>
      <div>
        <label class="block text-sm font-medium mb-1">语言 <span class="text-red-400">*</span></label>
        <select id="import-lang" class="w-full bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
          <option value="jp">日语 (Japanese)</option>
          <option value="zh">中文 (Chinese)</option>
          <option value="en">英语 (English)</option>
          <option value="hybrid">中英混合 (Hybrid)</option>
        </select>
      </div>
      <div>
        <label class="block text-sm font-medium mb-1">T2S 模型 (.ckpt) <span class="text-red-400">*</span></label>
        <input id="import-ckpt" type="file" accept=".ckpt" class="w-full text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-blue-700 file:text-white hover:file:bg-blue-600 file:text-xs">
      </div>
      <div>
        <label class="block text-sm font-medium mb-1">VITS 模型 (.pth) <span class="text-red-400">*</span></label>
        <input id="import-pth" type="file" accept=".pth" class="w-full text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-blue-700 file:text-white hover:file:bg-blue-600 file:text-xs">
      </div>
      <div>
        <label class="block text-sm font-medium mb-1">参考音频 (.wav) <span class="text-zinc-500">(可选)</span></label>
        <input id="import-audio" type="file" accept=".wav,.flac,.ogg,.mp3" class="w-full text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-zinc-600 file:text-white hover:file:bg-zinc-500 file:text-xs">
      </div>
      <div>
        <label class="block text-sm font-medium mb-1">参考音频文本 <span class="text-zinc-500">(可选)</span></label>
        <input id="import-text" type="text" class="w-full bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500" placeholder="参考音频的语音内容">
      </div>
      <button id="import-btn" onclick="doConvert()" class="w-full bg-blue-700 hover:bg-blue-600 text-white font-medium py-2.5 rounded-lg text-sm transition-colors">
        转换并注册
      </button>
      <div id="import-status" class="text-sm text-zinc-400 text-center hidden"></div>
    </div>`;
}

async function doConvert() {
  const name = document.getElementById('import-name').value.trim();
  const lang = document.getElementById('import-lang').value;
  const ckpt = document.getElementById('import-ckpt').files[0];
  const pth = document.getElementById('import-pth').files[0];
  const audio = document.getElementById('import-audio').files[0];
  const text = document.getElementById('import-text').value.trim();

  if (!name) { toast('请输入角色名称', 'error'); return; }
  if (!ckpt) { toast('请选择 .ckpt 文件', 'error'); return; }
  if (!pth) { toast('请选择 .pth 文件', 'error'); return; }

  const btn = document.getElementById('import-btn');
  const statusEl = document.getElementById('import-status');
  btn.disabled = true;
  btn.textContent = '转换中... (1-3 分钟)';
  statusEl.classList.remove('hidden');
  statusEl.textContent = '正在转换模型，请耐心等待...';

  try {
    const fd = new FormData();
    fd.append('ckpt', ckpt);
    fd.append('pth', pth);
    fd.append('character_name', name);
    fd.append('language', lang);
    if (audio) fd.append('reference_audio', audio);
    fd.append('audio_text', text);

    const result = await fetchJSON('/api/webui/models/convert', { method: 'POST', body: fd });
    toast(`模型 "${name}" 转换并注册成功！`, 'success');
    statusEl.textContent = `✅ ${result.character_name} 已注册`;
    // Clear form
    document.getElementById('import-name').value = '';
    document.getElementById('import-text').value = '';
    document.getElementById('import-ckpt').value = '';
    document.getElementById('import-pth').value = '';
    document.getElementById('import-audio').value = '';
  } catch (e) {
    toast('转换失败: ' + e.message, 'error');
    statusEl.textContent = '❌ 转换失败';
  } finally {
    btn.disabled = false;
    btn.textContent = '转换并注册';
    setTimeout(() => statusEl.classList.add('hidden'), 5000);
  }
}

// ======================== TTS Tab ========================
function renderTTS(main) {
  main.innerHTML = `
    <h2 class="text-lg font-bold mb-4">TTS 测试</h2>
    <div class="bg-zinc-800 rounded-xl p-4 border border-zinc-700 space-y-4">
      <div>
        <label class="block text-sm font-medium mb-1">选择角色</label>
        <select id="tts-character" class="w-full bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
          <option value="">-- 请先加载角色 --</option>
        </select>
      </div>
      <div>
        <label class="block text-sm font-medium mb-1">输入文本</label>
        <textarea id="tts-text" rows="3" class="w-full bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 resize-none" placeholder="请输入要合成的文本..."></textarea>
      </div>
      <label class="flex items-center gap-2 text-sm">
        <input id="tts-split" type="checkbox" checked class="rounded bg-zinc-700 border-zinc-600">
        按句子分割（更自然的合成）
      </label>
      <div class="flex gap-2">
        <button id="tts-btn" onclick="doTTS()" class="flex-1 bg-emerald-700 hover:bg-emerald-600 text-white font-medium py-2.5 rounded-lg text-sm transition-colors flex items-center justify-center gap-2">
          <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
          生成语音
        </button>
        <button id="tts-stop-btn" onclick="stopTTS()" disabled class="px-4 bg-red-700 hover:bg-red-600 text-white font-medium py-2.5 rounded-lg text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
          停止
        </button>
      </div>
      <div id="tts-status" class="text-sm text-zinc-400 text-center hidden"></div>
      <div id="tts-player-area" class="hidden">
        <audio id="tts-audio" controls class="w-full mt-2"></audio>
        <button onclick="downloadTTS()" class="mt-2 w-full bg-zinc-700 hover:bg-zinc-600 text-white text-sm py-2 rounded-lg transition-colors">下载 WAV</button>
      </div>
    </div>`;

  // Populate character dropdown
  populateTTSCharacters();
}

let lastTTSBlob = null;
let ttsAbortController = null;

async function populateTTSCharacters() {
  try {
    const data = await fetchStatus();
    const sel = document.getElementById('tts-character');
    if (!sel) return;
    // 保存当前选择
    const prevValue = sel.value;
    const chars = data.characters || [];
    sel.innerHTML = '<option value="">-- 请选择角色 --</option>';
    for (const ch of chars) {
      const opt = document.createElement('option');
      opt.value = ch.name;
      opt.textContent = `${ch.name} (${ch.language}) ${ch.loaded ? '✅' : ''}`;
      sel.appendChild(opt);
    }
    // 恢复选择（如果选项还在）
    if (prevValue && [...sel.options].some(o => o.value === prevValue)) {
      sel.value = prevValue;
    }
  } catch (e) {
    // ignore
  }
}

async function doTTS() {
  const char = document.getElementById('tts-character').value;
  const text = document.getElementById('tts-text').value.trim();
  const split = document.getElementById('tts-split').checked;

  if (!char) { toast('请选择角色', 'error'); return; }
  if (!text) { toast('请输入文本', 'error'); return; }

  const btn = document.getElementById('tts-btn');
  const statusEl = document.getElementById('tts-status');
  const playerArea = document.getElementById('tts-player-area');
  const audioEl = document.getElementById('tts-audio');
  const stopBtn = document.getElementById('tts-stop-btn');

  btn.disabled = true;
  btn.innerHTML = '<svg class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg> 生成中...';
  statusEl.classList.remove('hidden');
  statusEl.textContent = '正在生成语音...';
  playerArea.classList.add('hidden');
  stopBtn.disabled = false;

  ttsAbortController = new AbortController();

  try {
    const res = await fetch('/api/webui/tts/light', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ character_name: char, text, split_sentence: split }),
      signal: ttsAbortController.signal,
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(body.slice(0, 200));
    }
    lastTTSBlob = await res.blob();
    const url = URL.createObjectURL(lastTTSBlob);
    audioEl.src = url;
    playerArea.classList.remove('hidden');
    statusEl.textContent = '✅ 生成完成';
    audioEl.play().catch(() => {});
    toast('语音生成成功', 'success');
  } catch (e) {
    if (e.name === 'AbortError') {
      statusEl.textContent = '⏹ 已停止';
    } else {
      toast('TTS 失败: ' + e.message, 'error');
      statusEl.textContent = '❌ 生成失败';
    }
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg> 生成语音';
    stopBtn.disabled = true;
    setTimeout(() => {
      if (statusEl.textContent !== '⏹ 已停止') statusEl.classList.add('hidden');
    }, 5000);
  }
}

function stopTTS() {
  if (ttsAbortController) {
    ttsAbortController.abort();
    ttsAbortController = null;
  }
  // Also call the stop endpoint
  fetch('/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
}

function downloadTTS() {
  if (!lastTTSBlob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(lastTTSBlob);
  a.download = 'tts_output.wav';
  a.click();
}

// ======================== Config Tab ========================
function renderConfig(main) {
  main.innerHTML = `
    <h2 class="text-lg font-bold mb-4">配置管理</h2>

    <!-- Manual Config -->
    <div class="bg-zinc-800 rounded-xl p-4 border border-zinc-700 space-y-4 mb-4">
      <h3 class="font-bold text-sm">手动配置角色</h3>
      <p class="text-xs text-zinc-500">为已存在的 ONNX 模型目录配置角色信息。</p>
      <div>
        <label class="block text-xs font-medium mb-1">角色名称</label>
        <input id="cfg-name" type="text" class="w-full bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500" placeholder="例如: my_voice">
      </div>
      <div>
        <label class="block text-xs font-medium mb-1">ONNX 模型目录</label>
        <input id="cfg-dir" type="text" class="w-full bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500" placeholder="/app/character_models/my_voice">
      </div>
      <div>
        <label class="block text-xs font-medium mb-1">语言</label>
        <select id="cfg-lang" class="w-full bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
          <option value="jp">日语 (Japanese)</option>
          <option value="zh">中文 (Chinese)</option>
          <option value="en">英语 (English)</option>
          <option value="hybrid">中英混合 (Hybrid)</option>
        </select>
      </div>
      <div>
        <label class="block text-xs font-medium mb-1">参考音频路径</label>
        <input id="cfg-audio" type="text" class="w-full bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500" placeholder="/app/uploads/my_voice_ref.wav">
      </div>
      <div>
        <label class="block text-xs font-medium mb-1">参考音频文本</label>
        <input id="cfg-audio-text" type="text" class="w-full bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500" placeholder="参考音频的内容">
      </div>
      <button onclick="doSaveConfig()" class="w-full bg-blue-700 hover:bg-blue-600 text-white font-medium py-2 rounded-lg text-sm transition-colors">保存配置</button>
    </div>

    <!-- Delete Config -->
    <div class="bg-zinc-800 rounded-xl p-4 border border-zinc-700 space-y-4 mb-4">
      <h3 class="font-bold text-sm">删除角色配置</h3>
      <div class="flex gap-2">
        <input id="cfg-delete-name" type="text" class="flex-1 bg-zinc-700 border border-zinc-600 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500" placeholder="角色名称">
        <button onclick="doDeleteConfig()" class="px-4 bg-red-700 hover:bg-red-600 text-white font-medium py-2 rounded-lg text-sm transition-colors">删除</button>
      </div>
    </div>

    <!-- HF Predefined Characters -->
    <div class="bg-zinc-800 rounded-xl p-4 border border-zinc-700 space-y-4">
      <h3 class="font-bold text-sm">HF 预定义角色</h3>
      <p class="text-xs text-zinc-500">从 HuggingFace 下载并加载官方预定义角色。</p>
      <div class="flex flex-wrap gap-2">
        <button onclick="loadHFCharacter('mika')" class="px-4 py-2 bg-violet-700 hover:bg-violet-600 text-white text-sm rounded-lg transition-colors">☁️ Mika (日语)</button>
        <button onclick="loadHFCharacter('feibi')" class="px-4 py-2 bg-violet-700 hover:bg-violet-600 text-white text-sm rounded-lg transition-colors">☁️ Feibi (中文)</button>
        <button onclick="loadHFCharacter('thirtyseven')" class="px-4 py-2 bg-violet-700 hover:bg-violet-600 text-white text-sm rounded-lg transition-colors">☁️ 37 (英语)</button>
      </div>
      <div id="hf-status" class="text-sm text-zinc-400 hidden"></div>
    </div>`;
}

async function doSaveConfig() {
  const name = document.getElementById('cfg-name').value.trim();
  const dir = document.getElementById('cfg-dir').value.trim();
  const lang = document.getElementById('cfg-lang').value;
  const audio = document.getElementById('cfg-audio').value.trim();
  const audioText = document.getElementById('cfg-audio-text').value.trim();

  if (!name || !dir) { toast('请填写角色名称和模型目录', 'error'); return; }

  try {
    const fd = new FormData();
    fd.append('character_name', name);
    fd.append('onnx_model_dir', dir);
    fd.append('language', lang);
    fd.append('audio_path', audio);
    fd.append('audio_text', audioText);
    await fetchJSON('/api/webui/characters/config', { method: 'POST', body: fd });
    toast(`角色 "${name}" 配置成功`, 'success');
  } catch (e) {
    toast('配置失败: ' + e.message, 'error');
  }
}

async function doDeleteConfig() {
  const name = document.getElementById('cfg-delete-name').value.trim();
  if (!name) { toast('请输入要删除的角色名称', 'error'); return; }

  try {
    const fd = new FormData();
    fd.append('character_name', name);
    await fetchJSON('/api/webui/characters/config', { method: 'DELETE', body: fd });
    toast(`角色 "${name}" 已删除`, 'success');
    document.getElementById('cfg-delete-name').value = '';
  } catch (e) {
    toast('删除失败: ' + e.message, 'error');
  }
}

async function loadHFCharacter(name) {
  const statusEl = document.getElementById('hf-status');
  statusEl.classList.remove('hidden');
  statusEl.textContent = `正在加载 ${name}...`;

  try {
    const fd = new FormData();
    fd.append('character_name', name);
    await fetchJSON('/api/webui/predefined-character/load', { method: 'POST', body: fd });
    toast(`角色 "${name}" 加载成功`, 'success');
    statusEl.textContent = `✅ ${name} 已加载`;
  } catch (e) {
    toast('加载失败: ' + e.message, 'error');
    statusEl.textContent = `❌ 加载失败: ${e.message}`;
  }
  setTimeout(() => statusEl.classList.add('hidden'), 5000);
}

// ======================== Settings Tab ========================
function renderSettings(main) {
  main.innerHTML = `
    <h2 class="text-lg font-bold mb-4">设置</h2>
    <div class="bg-zinc-800 rounded-xl p-4 border border-zinc-700 space-y-4">
      <div>
        <h3 class="font-bold text-sm mb-2">环境变量</h3>
        <div class="text-xs text-zinc-400 space-y-1">
          <p><span class="text-zinc-300">GENIE_DATA_DIR:</span> /app/GenieData</p>
          <p><span class="text-zinc-300">Max_Cached_Character_Models:</span> 3</p>
          <p><span class="text-zinc-300">Max_Cached_Reference_Audio:</span> 10</p>
        </div>
      </div>
      <hr class="border-zinc-700">
      <div>
        <h3 class="font-bold text-sm mb-2">存储</h3>
        <div class="text-xs text-zinc-400 space-y-1">
          <p>角色配置: /app/data/characters.json</p>
          <p>模型目录: /app/character_models/</p>
          <p>上传目录: /app/uploads/</p>
          <p>GenieData: /app/GenieData/</p>
        </div>
      </div>
      <hr class="border-zinc-700">
      <div>
        <h3 class="font-bold text-sm mb-2">缓存管理</h3>
        <button onclick="clearAudioCache()" class="w-full bg-zinc-700 hover:bg-zinc-600 text-white text-sm py-2 rounded-lg transition-colors">清除参考音频缓存</button>
      </div>
      <hr class="border-zinc-700">
      <div>
        <h3 class="font-bold text-sm mb-2">关于</h3>
        <p class="text-xs text-zinc-500">Genie-TTS v2.0.2 — GPT-SoVITS ONNX 推理引擎</p>
        <p class="text-xs text-zinc-500 mt-1">
          <a href="https://github.com/High-Logic/Genie" target="_blank" class="text-blue-400 hover:underline">GitHub</a>
        </p>
      </div>
    </div>`;
}

async function clearAudioCache() {
  try {
    await fetchJSON('/clear_reference_audio_cache', { method: 'POST' });
    toast('参考音频缓存已清除', 'success');
  } catch (e) {
    toast('清除失败: ' + e.message, 'error');
  }
}

// ---- Initialization ----
async function init() {
  try {
    await fetchStatus();
  } catch (e) {
    // Server not reachable, will show offline status
  }
  // Default to characters tab
  switchTab('characters');
  // Refresh status every 30s
  setInterval(() => {
    fetchStatus().catch(() => {});
    // Refresh TTS character list if on TTS tab
    const activeTab = document.querySelector('.tab-btn.active');
    if (activeTab && activeTab.dataset.tab === 'tts') {
      populateTTSCharacters();
    }
  }, 30000);
}

document.addEventListener('DOMContentLoaded', init);

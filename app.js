import { marked } from 'https://esm.sh/marked@15';
import DOMPurify from 'https://esm.sh/dompurify@3';
import hljs from 'https://esm.sh/highlight.js@11';

// Configure marked
marked.setOptions({
  gfm: true,
  breaks: false,
});

const SANITIZE_CONFIG = {
  ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|blob|data):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
  ADD_ATTR: ['target', 'width', 'height'],
};

const VALID_THEMES = ['default', 'dark', 'minimal', 'academic'];
const RATIO_DIMENSIONS = {
  '16:9': [1920, 1080],
  '16:10': [1920, 1200],
  '4:3': [1600, 1200],
};
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);

// ============================================================================
// Application State
// ============================================================================
const state = {
  rawMarkdown: '',
  meta: {
    title: 'md-deck',
    theme: 'default',
    ratio: '16:9',
    transition: 'slide',
  },
  slides: [], // Array<{ html: string, notes: string }>
  currentIndex: 0,
  blackout: false,
  showPageNumber: true,
  editorHidden: false,
  fileName: 'demo.md',
  fileHandle: null,
  deckBaseUrl: '',
  decksCatalog: [],
  imageMap: new Map(), // key (normalized path or basename) -> { url: string, file: File }
  blobUrls: [],
};

// BroadcastChannel for Presenter View
const syncChannel = new BroadcastChannel('md-deck-sync');

// ============================================================================
// DOM Elements
// ============================================================================
const el = {
  editorPane: document.getElementById('editor-pane'),
  editor: document.getElementById('md-editor'),
  slideCountInfo: document.getElementById('slide-count-info'),
  fileStatus: document.getElementById('file-status'),
  fileInput: document.getElementById('file-input'),
  folderInput: document.getElementById('folder-input'),
  deckSelect: document.getElementById('deck-select'),
  themeSelect: document.getElementById('theme-select'),
  btnOpenFile: document.getElementById('btn-open-file'),
  btnOpenFolder: document.getElementById('btn-open-folder'),
  btnSaveSync: document.getElementById('btn-save-sync'),
  btnToggleEditor: document.getElementById('btn-toggle-editor'),
  btnOverview: document.getElementById('btn-overview'),
  btnPresenter: document.getElementById('btn-presenter'),
  btnPresent: document.getElementById('btn-present'),
  exportDropdown: document.getElementById('export-dropdown'),
  btnExportMenu: document.getElementById('btn-export-menu'),
  btnExportHtml: document.getElementById('btn-export-html'),
  btnPrintPdf: document.getElementById('btn-print-pdf'),
  btnTogglePagenum: document.getElementById('btn-toggle-pagenum'),
  btnResetDemo: document.getElementById('btn-reset-demo'),
  stageWrapper: document.getElementById('stage-wrapper'),
  stage: document.getElementById('stage'),
  slideViewport: document.getElementById('slide-viewport'),
  progressFill: document.getElementById('progress-fill'),
  pageBadge: document.getElementById('page-number-badge'),
  stageControls: document.getElementById('stage-controls'),
  blackoutOverlay: document.getElementById('blackout-overlay'),
  dropOverlay: document.getElementById('drop-overlay'),
  overviewModal: document.getElementById('overview-modal'),
  overviewGrid: document.getElementById('overview-grid'),
  btnCloseOverview: document.getElementById('btn-close-overview'),
  printContainer: document.getElementById('print-container'),
};

// ============================================================================
// Markdown, Frontmatter, Obsidian & Slide Parsing
// ============================================================================

function parseFrontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { meta: {}, body: text };
  }
  const yamlBlock = match[1];
  const body = text.slice(match[0].length);
  const meta = {};

  for (const line of yamlBlock.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    let val = line.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key) meta[key] = val;
  }
  return { meta, body };
}

function splitSlidesRespectingCodeBlocks(body) {
  const lines = body.split(/\r?\n/);
  const chunks = [];
  let current = [];
  let inFence = false;
  let fenceChar = '';

  for (const line of lines) {
    const trimmed = line.trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
        fenceChar = '';
      }
      current.push(line);
      continue;
    }

    if (!inFence && /^---\s*$/.test(trimmed)) {
      chunks.push(current.join('\n'));
      current = [];
    } else {
      current.push(line);
    }
  }
  chunks.push(current.join('\n'));
  return chunks;
}

function resolveImageUrl(rawPath) {
  if (!rawPath) return rawPath;
  const cleaned = rawPath.trim().replace(/^\.\//, '').replace(/\\/g, '/');
  if (/^(https?:|data:|blob:|\/)/i.test(cleaned)) return rawPath;

  const decoded = decodeURIComponent(cleaned);
  const direct = state.imageMap.get(decoded) || state.imageMap.get(decoded.toLowerCase());
  if (direct) return direct.url;

  const base = decoded.split('/').pop();
  const byBase = state.imageMap.get(base) || state.imageMap.get(base.toLowerCase());
  if (byBase) return byBase.url;

  if (state.deckBaseUrl) {
    return `${state.deckBaseUrl}${cleaned}`;
  }

  return rawPath;
}

function preprocessObsidianAndNotes(rawSlide) {
  let notesParts = [];
  let md = rawSlide;

  // 1. Extract <!-- note: ... --> comments
  md = md.replace(/<!--\s*note:\s*([\s\S]*?)-->/gi, (_, noteText) => {
    notesParts.push(noteText.trim());
    return '';
  });

  // 2. Extract ??? speaker notes block (outside code fences)
  const lines = md.split(/\r?\n/);
  const contentLines = [];
  let inFence = false;
  let fenceChar = '';
  let capturingNotes = false;
  const questionNoteLines = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!capturingNotes) {
      const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1][0];
        if (!inFence) {
          inFence = true;
          fenceChar = marker;
        } else if (marker === fenceChar) {
          inFence = false;
          fenceChar = '';
        }
      }
      if (!inFence && /^\?\?\?\s*$/.test(trimmed)) {
        capturingNotes = true;
        continue;
      }
      contentLines.push(line);
    } else {
      questionNoteLines.push(line);
    }
  }

  if (questionNoteLines.length > 0) {
    notesParts.push(questionNoteLines.join('\n').trim());
  }

  md = contentLines.join('\n');

  // 3. Replace Obsidian WikiLink images ![[image.png]] or ![[image.png|500]]
  md = md.replace(/!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, modifier) => {
    const url = resolveImageUrl(target);
    const mod = (modifier || '').trim();
    if (/^\d+$/.test(mod)) {
      return `<img src="${url}" width="${mod}" alt="${target}" />`;
    }
    const alt = mod || target;
    return `![${alt}](${url})`;
  });

  return {
    markdown: md.trim(),
    notes: notesParts.filter(Boolean).join('\n\n'),
  };
}

function renderMarkdownToHtml(md) {
  const rawHtml = marked.parse(md || '');
  const cleanHtml = DOMPurify.sanitize(rawHtml, SANITIZE_CONFIG);

  const temp = document.createElement('div');
  temp.innerHTML = cleanHtml;

  // Resolve relative <img> src from standard markdown or HTML tags
  temp.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src');
    if (src) {
      img.setAttribute('src', resolveImageUrl(src));
    }
  });

  // Syntax highlighting
  temp.querySelectorAll('pre code').forEach((block) => {
    hljs.highlightElement(block);
  });

  return temp.innerHTML;
}

function compileDeck(rawText, preserveThemeSelect = false) {
  state.rawMarkdown = rawText;
  const { meta, body } = parseFrontmatter(rawText);

  const theme = VALID_THEMES.includes(meta.theme) ? meta.theme : (preserveThemeSelect ? state.meta.theme : 'default');
  const ratio = RATIO_DIMENSIONS[meta.ratio] ? meta.ratio : '16:9';
  const transition = ['slide', 'fade', 'none'].includes(meta.transition) ? meta.transition : 'slide';
  const title = meta.title || state.fileName || 'md-deck';

  state.meta = { title, theme, ratio, transition };
  document.title = `${title} — md-deck`;
  el.themeSelect.value = theme;

  applyStageSettings();

  const rawSlides = splitSlidesRespectingCodeBlocks(body);
  state.slides = rawSlides.map((rawSlide) => {
    const { markdown, notes } = preprocessObsidianAndNotes(rawSlide);
    return {
      html: renderMarkdownToHtml(markdown),
      notes,
    };
  });

  if (state.slides.length === 0) {
    state.slides = [{ html: '<h1>空白簡報</h1>', notes: '' }];
  }

  if (state.currentIndex >= state.slides.length) {
    state.currentIndex = Math.max(0, state.slides.length - 1);
  }

  el.slideCountInfo.textContent = `${state.slides.length} 頁`;
  renderCurrentSlide(false);
}

// ============================================================================
// Stage Scaling & Rendering
// ============================================================================

function applyStageSettings() {
  const [w, h] = RATIO_DIMENSIONS[state.meta.ratio] || [1920, 1080];
  document.documentElement.style.setProperty('--stage-w', `${w}px`);
  document.documentElement.style.setProperty('--stage-h', `${h}px`);

  el.stage.className = `stage deck-theme-${state.meta.theme}`;
  fitStage();
}

function fitStage() {
  const rect = el.stageWrapper.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const [w, h] = RATIO_DIMENSIONS[state.meta.ratio] || [1920, 1080];
  const scale = Math.min(rect.width / w, rect.height / h);
  el.stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
}

function renderCurrentSlide(animate = true) {
  const slide = state.slides[state.currentIndex] || { html: '', notes: '' };
  const transitionClass = animate && state.meta.transition !== 'none'
    ? `transition-${state.meta.transition}`
    : '';

  el.slideViewport.innerHTML = `<div class="slide-content ${transitionClass}">${slide.html}</div>`;

  const total = state.slides.length;
  const pct = total > 1 ? ((state.currentIndex + 1) / total) * 100 : 100;
  el.progressFill.style.width = `${pct}%`;
  el.pageBadge.textContent = `${state.currentIndex + 1} / ${total}`;

  broadcastState();
}

function goToSlide(index) {
  const clamped = Math.max(0, Math.min(state.slides.length - 1, index));
  if (clamped === state.currentIndex) return;
  state.currentIndex = clamped;
  renderCurrentSlide(true);
  if (el.overviewModal.classList.contains('open')) {
    renderOverviewGrid();
  }
}

function nextSlide() {
  goToSlide(state.currentIndex + 1);
}

function prevSlide() {
  goToSlide(state.currentIndex - 1);
}

function toggleBlackout(force) {
  state.blackout = typeof force === 'boolean' ? force : !state.blackout;
  el.blackoutOverlay.classList.toggle('active', state.blackout);
  broadcastState();
}

function togglePageNumber() {
  state.showPageNumber = !state.showPageNumber;
  el.pageBadge.classList.toggle('hidden', !state.showPageNumber);
}

// ============================================================================
// Fullscreen & Present Mode & Idle Mouse Auto-Hide
// ============================================================================

let idleTimer = null;

function resetIdleTimer() {
  el.stageControls.classList.remove('idle-hidden');
  document.body.classList.remove('cursor-hidden');
  clearTimeout(idleTimer);

  if (document.body.classList.contains('present-mode') || document.fullscreenElement) {
    idleTimer = setTimeout(() => {
      el.stageControls.classList.add('idle-hidden');
      document.body.classList.add('cursor-hidden');
    }, 3000);
  }
}

async function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.body.classList.add('present-mode');
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // Fallback: present-mode CSS still hides editor/toolbar
    }
    fitStage();
    resetIdleTimer();
  } else {
    try {
      await document.exitFullscreen();
    } catch {
      // ignore
    }
  }
}

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) {
    document.body.classList.remove('present-mode', 'cursor-hidden');
    el.stageControls.classList.remove('idle-hidden');
    clearTimeout(idleTimer);
  }
  fitStage();
});

el.stageWrapper.addEventListener('mousemove', resetIdleTimer);
el.stageWrapper.addEventListener('mousedown', resetIdleTimer);

// ============================================================================
// Overview Grid (G)
// ============================================================================

function renderOverviewGrid() {
  const [w, h] = RATIO_DIMENSIONS[state.meta.ratio] || [1920, 1080];
  el.overviewGrid.innerHTML = '';

  state.slides.forEach((slide, idx) => {
    const card = document.createElement('div');
    card.className = `overview-card ${idx === state.currentIndex ? 'active' : ''}`;
    card.style.aspectRatio = `${w} / ${h}`;

    const thumbStage = document.createElement('div');
    thumbStage.className = `overview-thumb-stage deck-theme-${state.meta.theme}`;
    thumbStage.innerHTML = `<div class="slide-content">${slide.html}</div>`;

    const badge = document.createElement('div');
    badge.className = 'overview-card-num';
    badge.textContent = `${idx + 1}`;

    card.appendChild(thumbStage);
    card.appendChild(badge);
    card.addEventListener('click', () => {
      goToSlide(idx);
      closeOverview();
    });

    el.overviewGrid.appendChild(card);

    // Scale thumbnail to card width
    requestAnimationFrame(() => {
      const cw = card.clientWidth;
      if (cw > 0) {
        thumbStage.style.transform = `scale(${cw / w})`;
      }
    });
  });
}

function openOverview() {
  el.overviewModal.classList.add('open');
  renderOverviewGrid();
}

function closeOverview() {
  el.overviewModal.classList.remove('open');
}

function toggleOverview() {
  if (el.overviewModal.classList.contains('open')) {
    closeOverview();
  } else {
    openOverview();
  }
}

// ============================================================================
// Presenter View Sync (BroadcastChannel)
// ============================================================================

function broadcastState() {
  const current = state.slides[state.currentIndex] || { html: '', notes: '' };
  const next = state.slides[state.currentIndex + 1] || null;
  syncChannel.postMessage({
    type: 'STATE',
    currentIndex: state.currentIndex,
    total: state.slides.length,
    currentHtml: current.html,
    nextHtml: next ? next.html : null,
    notes: current.notes,
    theme: state.meta.theme,
    ratio: state.meta.ratio,
    title: state.meta.title,
    blackout: state.blackout,
  });
}

syncChannel.addEventListener('message', (e) => {
  const msg = e.data;
  if (!msg) return;
  if (msg.type === 'READY') {
    broadcastState();
  } else if (msg.type === 'CMD') {
    if (msg.action === 'next') nextSlide();
    else if (msg.action === 'prev') prevSlide();
    else if (msg.action === 'goto' && typeof msg.index === 'number') goToSlide(msg.index);
    else if (msg.action === 'blackout') toggleBlackout();
  }
});

function openPresenterView() {
  window.open('./presenter.html', 'md-deck-presenter', 'width=1120,height=720');
}

// ============================================================================
// File & Folder Loading (Single .md, Folder, Drag & Drop, File System Access)
// ============================================================================

function clearImageMap() {
  for (const url of state.blobUrls) {
    URL.revokeObjectURL(url);
  }
  state.blobUrls = [];
  state.imageMap.clear();
}

function registerImageFile(relativePath, file) {
  const norm = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
  const base = norm.split('/').pop();
  const url = URL.createObjectURL(file);
  state.blobUrls.push(url);

  const entry = { url, file };
  state.imageMap.set(norm, entry);
  state.imageMap.set(norm.toLowerCase(), entry);
  if (!state.imageMap.has(base)) {
    state.imageMap.set(base, entry);
    state.imageMap.set(base.toLowerCase(), entry);
  }
}

async function loadMarkdownFile(file, handle = null) {
  const text = await file.text();
  state.fileName = file.name;
  state.fileHandle = handle;
  state.deckBaseUrl = '';
  el.fileStatus.textContent = file.name;
  el.btnSaveSync.style.display = handle ? 'inline-flex' : 'none';
  if (el.deckSelect) el.deckSelect.value = '';
  el.editor.value = text;
  state.currentIndex = 0;
  compileDeck(text);
}

async function loadFileCollection(entries) {
  // entries: Array<{ path: string, file: File }>
  clearImageMap();
  const mdFiles = [];

  for (const { path, file } of entries) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (IMAGE_EXTS.has(ext)) {
      registerImageFile(path, file);
    } else if (ext === 'md' || ext === 'markdown') {
      mdFiles.push({ path, file });
    }
  }

  if (mdFiles.length === 0) {
    alert('資料夾內未找到 .md 檔案。');
    return;
  }

  // Prefer root-level slides.md / index.md / README.md, else first md
  mdFiles.sort((a, b) => {
    const depthA = a.path.split('/').length;
    const depthB = b.path.split('/').length;
    if (depthA !== depthB) return depthA - depthB;
    return a.path.localeCompare(b.path);
  });

  const preferred = mdFiles.find((m) => /^(slides|index|readme)\.md$/i.test(m.file.name)) || mdFiles[0];
  await loadMarkdownFile(preferred.file, null);
  el.fileStatus.textContent = `${preferred.file.name} (${state.blobUrls.length} 張圖片)`;
}

// Button: Open single .md file
el.btnOpenFile.addEventListener('click', async () => {
  if ('showOpenFilePicker' in window) {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: 'Markdown Files', accept: { 'text/markdown': ['.md', '.markdown', '.txt'] } }],
      });
      const file = await handle.getFile();
      clearImageMap();
      await loadMarkdownFile(file, handle);
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  el.fileInput.click();
});

el.fileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  clearImageMap();
  await loadMarkdownFile(file, null);
  el.fileInput.value = '';
});

// Button: Open folder
el.btnOpenFolder.addEventListener('click', () => {
  el.folderInput.click();
});

el.folderInput.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  if (files.length === 0) return;
  const entries = files.map((file) => ({
    path: file.webkitRelativePath ? file.webkitRelativePath.replace(/^[^/]+\//, '') : file.name,
    file,
  }));
  await loadFileCollection(entries);
  el.folderInput.value = '';
});

// Button: Save Sync (File System Access API)
el.btnSaveSync.addEventListener('click', async () => {
  if (!state.fileHandle) return;
  try {
    const writable = await state.fileHandle.createWritable();
    await writable.write(el.editor.value);
    await writable.close();
    const prev = el.fileStatus.textContent;
    el.fileStatus.textContent = '已儲存 ✓';
    setTimeout(() => { el.fileStatus.textContent = prev; }, 1800);
  } catch (err) {
    alert(`儲存失敗：${err.message}`);
  }
});

// Drag & Drop (supports single .md and folders recursively)
async function traverseEntry(entry, prefix = '') {
  if (entry.isFile) {
    return new Promise((resolve) => {
      entry.file((file) => resolve([{ path: prefix + file.name, file }]), () => resolve([]));
    });
  }
  if (entry.isDirectory) {
    const reader = entry.createReader();
    const allEntries = [];
    const readBatch = () => new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
    let batch;
    while ((batch = await readBatch()).length > 0) {
      allEntries.push(...batch);
    }
    const results = [];
    for (const child of allEntries) {
      const sub = await traverseEntry(child, prefix ? `${prefix}${entry.name}/` : '');
      results.push(...sub);
    }
    return results;
  }
  return [];
}

let dragCounter = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  el.dropOverlay.classList.add('active');
});

window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    el.dropOverlay.classList.remove('active');
  }
});

window.addEventListener('dragover', (e) => e.preventDefault());

window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragCounter = 0;
  el.dropOverlay.classList.remove('active');

  const items = Array.from(e.dataTransfer?.items || []);
  const webkitEntries = items.map((i) => i.webkitGetAsEntry?.()).filter(Boolean);

  if (webkitEntries.length > 0) {
    const collected = [];
    for (const entry of webkitEntries) {
      const files = await traverseEntry(entry);
      collected.push(...files);
    }
    if (collected.length === 1 && /\.(md|markdown|txt)$/i.test(collected[0].file.name)) {
      clearImageMap();
      await loadMarkdownFile(collected[0].file, null);
    } else if (collected.length > 0) {
      await loadFileCollection(collected);
    }
    return;
  }

  const file = e.dataTransfer?.files?.[0];
  if (file) {
    clearImageMap();
    await loadMarkdownFile(file, null);
  }
});

// ============================================================================
// Export Single HTML & Print PDF
// ============================================================================

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function exportSingleHtml() {
  // Build blobUrl -> base64 map
  const blobToData = new Map();
  for (const entry of state.imageMap.values()) {
    if (!blobToData.has(entry.url)) {
      try {
        blobToData.set(entry.url, await fileToDataUrl(entry.file));
      } catch {
        // ignore
      }
    }
  }

  const replaceBlobs = (html) => {
    let out = html;
    for (const [blobUrl, dataUrl] of blobToData.entries()) {
      out = out.split(blobUrl).join(dataUrl);
    }
    return out;
  };

  let baseCss = '';
  let themeCss = '';
  try {
    baseCss = await (await fetch('./style.css')).text();
    themeCss = await (await fetch(`./themes/${state.meta.theme}.css`)).text();
  } catch {
    // ignore
  }

  const exportedSlides = state.slides.map((s) => replaceBlobs(s.html));
  const [w, h] = RATIO_DIMENSIONS[state.meta.ratio] || [1920, 1080];
  const safeTitle = (state.meta.title || 'presentation').replace(/[<>&"]/g, '');

  const htmlDoc = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <link rel="stylesheet" href="https://esm.sh/highlight.js@11/styles/github-dark.min.css" />
  <style>
${baseCss}
${themeCss}
:root { --stage-w: ${w}px; --stage-h: ${h}px; }
body { background: #000; }
  </style>
</head>
<body class="present-mode">
  <div class="stage-wrapper" id="stage-wrapper" style="width:100vw;height:100vh;">
    <div class="stage deck-theme-${state.meta.theme}" id="stage">
      <div class="slide-viewport" id="slide-viewport"></div>
    </div>
    <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
    <div class="page-number-badge" id="page-number-badge">1 / ${exportedSlides.length}</div>
    <div class="blackout-overlay" id="blackout-overlay"></div>
  </div>
  <script>
    const slides = ${JSON.stringify(exportedSlides)};
    const W = ${w}, H = ${h};
    let idx = 0, blackout = false;
    const stage = document.getElementById('stage');
    const vp = document.getElementById('slide-viewport');
    const fill = document.getElementById('progress-fill');
    const badge = document.getElementById('page-number-badge');
    const bo = document.getElementById('blackout-overlay');
    function fit() {
      const s = Math.min(window.innerWidth / W, window.innerHeight / H);
      stage.style.transform = 'translate(-50%, -50%) scale(' + s + ')';
    }
    function render() {
      vp.innerHTML = '<div class="slide-content transition-${state.meta.transition}">' + slides[idx] + '</div>';
      fill.style.width = ((idx + 1) / slides.length * 100) + '%';
      badge.textContent = (idx + 1) + ' / ' + slides.length;
    }
    window.addEventListener('resize', fit);
    window.addEventListener('keydown', (e) => {
      if (['ArrowRight','ArrowDown',' ','PageDown','Enter'].includes(e.key)) {
        e.preventDefault(); if (idx < slides.length - 1) { idx++; render(); }
      } else if (['ArrowLeft','ArrowUp','PageUp','Backspace'].includes(e.key)) {
        e.preventDefault(); if (idx > 0) { idx--; render(); }
      } else if (e.key === 'Home') { idx = 0; render(); }
      else if (e.key === 'End') { idx = slides.length - 1; render(); }
      else if (e.key === 'b' || e.key === 'B' || e.key === '.') { blackout = !blackout; bo.classList.toggle('active', blackout); }
      else if (e.key === 'f' || e.key === 'F' || e.key === 'F5') {
        e.preventDefault();
        if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(()=>{});
        else document.exitFullscreen().catch(()=>{});
      }
    });
    fit(); render();
  <\/script>
</body>
</html>`;

  const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${safeTitle}.html`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function printPdf() {
  el.printContainer.innerHTML = '';
  for (const slide of state.slides) {
    const page = document.createElement('div');
    page.className = `print-slide deck-theme-${state.meta.theme}`;
    page.innerHTML = `<div class="slide-content">${slide.html}</div>`;
    el.printContainer.appendChild(page);
  }
  window.print();
}

// ============================================================================
// UI Event Bindings & Keyboard / Clicker Controls
// ============================================================================

el.editor.addEventListener('input', () => {
  compileDeck(el.editor.value, true);
});

el.themeSelect.addEventListener('change', () => {
  state.meta.theme = el.themeSelect.value;
  applyStageSettings();
  broadcastState();
});

el.btnToggleEditor.addEventListener('click', () => {
  state.editorHidden = !state.editorHidden;
  el.editorPane.style.display = state.editorHidden ? 'none' : 'flex';
  el.btnToggleEditor.querySelector('span').textContent = state.editorHidden ? '顯示編輯器' : '隱藏編輯器';
  fitStage();
});

el.btnOverview.addEventListener('click', toggleOverview);
el.btnCloseOverview.addEventListener('click', closeOverview);
el.btnPresenter.addEventListener('click', openPresenterView);
el.btnPresent.addEventListener('click', toggleFullscreen);

// Stage floating controls
document.getElementById('ctrl-prev').addEventListener('click', prevSlide);
document.getElementById('ctrl-next').addEventListener('click', nextSlide);
document.getElementById('ctrl-overview').addEventListener('click', toggleOverview);
document.getElementById('ctrl-blackout').addEventListener('click', () => toggleBlackout());
document.getElementById('ctrl-presenter').addEventListener('click', openPresenterView);
document.getElementById('ctrl-fullscreen').addEventListener('click', toggleFullscreen);

// Export dropdown
el.btnExportMenu.addEventListener('click', (e) => {
  e.stopPropagation();
  el.exportDropdown.classList.toggle('open');
});
document.addEventListener('click', () => {
  el.exportDropdown.classList.remove('open');
});
el.btnExportHtml.addEventListener('click', exportSingleHtml);
el.btnPrintPdf.addEventListener('click', printPdf);
el.btnTogglePagenum.addEventListener('click', togglePageNumber);
el.btnResetDemo.addEventListener('click', loadDemo);

// Global Keyboard & Presenter Clicker Listener
window.addEventListener('keydown', (e) => {
  const activeTag = document.activeElement?.tagName;
  const isTyping = activeTag === 'TEXTAREA' || activeTag === 'INPUT' || activeTag === 'SELECT';

  // F5 must always prevent browser reload and trigger fullscreen presentation
  if (e.key === 'F5') {
    e.preventDefault();
    if (isTyping) document.activeElement.blur();
    toggleFullscreen();
    return;
  }

  if (el.overviewModal.classList.contains('open')) {
    if (e.key === 'Escape' || e.key === 'g' || e.key === 'G') {
      e.preventDefault();
      closeOverview();
    }
    return;
  }

  if (isTyping) return;

  if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(e.key)) {
    e.preventDefault();
    nextSlide();
  } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) {
    e.preventDefault();
    prevSlide();
  } else if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    toggleFullscreen();
  } else if (e.key === 'b' || e.key === 'B' || e.key === '.') {
    e.preventDefault();
    toggleBlackout();
  } else if (e.key === 'Home') {
    e.preventDefault();
    goToSlide(0);
  } else if (e.key === 'End') {
    e.preventDefault();
    goToSlide(state.slides.length - 1);
  } else if (e.key === 'g' || e.key === 'G') {
    e.preventDefault();
    toggleOverview();
  } else if (e.key === 'p' || e.key === 'P') {
    e.preventDefault();
    openPresenterView();
  } else if (e.key === 'Escape') {
    if (state.blackout) {
      toggleBlackout(false);
    } else if (document.body.classList.contains('present-mode') && !document.fullscreenElement) {
      document.body.classList.remove('present-mode');
      fitStage();
    }
  }
});

// Stage Resize Observer
new ResizeObserver(fitStage).observe(el.stageWrapper);
window.addEventListener('resize', fitStage);

// ============================================================================
// Initialization & Demo Loader
// ============================================================================

async function loadHostedDeck(deckId, updateUrl = true) {
  clearImageMap();
  state.fileHandle = null;
  el.btnSaveSync.style.display = 'none';

  const found = state.decksCatalog.find((d) => d.id === deckId);
  const entryPath = found ? found.entry : `./decks/${encodeURIComponent(deckId)}/slides.md`;
  const lastSlash = entryPath.lastIndexOf('/');
  state.deckBaseUrl = lastSlash >= 0 ? entryPath.slice(0, lastSlash + 1) : './';
  state.fileName = found?.title || deckId;
  el.fileStatus.textContent = `decks/${deckId}`;

  if (el.deckSelect && found) {
    el.deckSelect.value = deckId;
  }

  if (updateUrl) {
    const url = new URL(window.location.href);
    url.searchParams.set('deck', deckId);
    window.history.replaceState(null, '', url.toString());
  }

  try {
    const res = await fetch(entryPath);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    el.editor.value = text;
    state.currentIndex = 0;
    compileDeck(text);
  } catch (err) {
    const fallback = `# 找不到簡報：${deckId}\n\n無法讀取 \`${entryPath}\`（${err.message}）。\n\n請確認 \`decks/${deckId}/slides.md\` 是否存在。`;
    el.editor.value = fallback;
    state.currentIndex = 0;
    compileDeck(fallback);
  }
}

async function loadDemo() {
  clearImageMap();
  state.fileHandle = null;
  state.fileName = 'demo.md';
  state.deckBaseUrl = './decks/demo/';
  el.fileStatus.textContent = 'demo';
  el.btnSaveSync.style.display = 'none';

  try {
    const res = await fetch('./decks/demo/slides.md');
    if (res.ok) {
      const text = await res.text();
      el.editor.value = text;
      state.currentIndex = 0;
      compileDeck(text);
      return;
    }
  } catch {
    // fallback to root demo.md
  }

  state.deckBaseUrl = './';
  try {
    const res = await fetch('./demo.md');
    if (!res.ok) throw new Error('Failed to load demo.md');
    const text = await res.text();
    el.editor.value = text;
    state.currentIndex = 0;
    compileDeck(text);
  } catch {
    const fallback = '# md-deck\n\n歡迎使用純靜態 Markdown 簡報工具\n\n---\n\n## 快速開始\n\n- 按 `F5` 或 `F` 進入全螢幕\n- 使用方向鍵或簡報筆換頁';
    el.editor.value = fallback;
    compileDeck(fallback);
  }
}

async function initApp() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  try {
    const res = await fetch('./decks/index.json');
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list)) {
        state.decksCatalog = list;
      }
    }
  } catch {
    // ignore catalog fetch errors
  }

  if (el.deckSelect) {
    el.deckSelect.innerHTML = '';
    const customOpt = document.createElement('option');
    customOpt.value = '';
    customOpt.textContent = '— 本地 / 自訂簡報 —';
    el.deckSelect.appendChild(customOpt);

    for (const item of state.decksCatalog) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.title || item.id;
      el.deckSelect.appendChild(opt);
    }

    el.deckSelect.addEventListener('change', () => {
      const id = el.deckSelect.value;
      if (id) {
        loadHostedDeck(id, true);
      }
    });
  }

  const params = new URLSearchParams(window.location.search);
  const requestedDeck = params.get('deck');
  if (params.get('present') === '1') {
    state.editorHidden = true;
    el.editorPane.style.display = 'none';
    el.btnToggleEditor.querySelector('span').textContent = '顯示編輯器';
    fitStage();
  }

  if (requestedDeck) {
    await loadHostedDeck(requestedDeck, false);
  } else if (state.decksCatalog.length > 0) {
    await loadHostedDeck(state.decksCatalog[0].id, false);
  } else {
    await loadDemo();
  }
}

initApp();

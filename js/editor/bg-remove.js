/**
 * ZINE MAKER — PHOTO BACKGROUND REMOVER (bg-remove.js)
 * Hybrid client-side background remover:
 * 1. Auto AI segmentation (@imgly/background-removal via CDN ESM on http/https)
 * 2. Instant offline Magic Wand flood-fill + Smart Edge/Corner removal (works everywhere, incl. file://)
 * 3. Manual Erase & Restore Brush with checkerboard preview and Undo stack
 */
(function (root) {
  'use strict';

  let modalEl = null;
  let canvasEl = null;
  let ctx = null;

  let targetObj = null;
  let origCanvas = null;   // untouched source bitmap
  let workCanvas = null;   // current RGBA with transparent background
  let undoStack = [];      // ImageData snapshots (max 20)

  let activeTool = 'wand'; // 'wand' | 'erase' | 'restore'
  let tolerance = 32;
  let feather = 2;
  let brushSize = 26;
  let isPainting = false;
  let lastPaintPt = null;
  let isRunningAI = false;
  let aiModulePromise = null;

  function ensureOrigCanvas(imgEl) {
    const w = imgEl.naturalWidth || imgEl.videoWidth || imgEl.width || 1;
    const h = imgEl.naturalHeight || imgEl.videoHeight || imgEl.height || 1;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const cctx = c.getContext('2d', { willReadFrequently: true });
    cctx.drawImage(imgEl, 0, 0, w, h);
    return c;
  }

  function cloneCanvas(src) {
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0);
    return c;
  }

  function pushUndo() {
    if (!workCanvas) return;
    const wctx = workCanvas.getContext('2d', { willReadFrequently: true });
    const snap = wctx.getImageData(0, 0, workCanvas.width, workCanvas.height);
    undoStack.push(snap);
    if (undoStack.length > 20) undoStack.shift();
    updateUndoUI();
  }

  function undoAction() {
    if (!workCanvas || !undoStack.length) return;
    const snap = undoStack.pop();
    const wctx = workCanvas.getContext('2d', { willReadFrequently: true });
    wctx.putImageData(snap, 0, 0);
    renderPreview();
    updateUndoUI();
  }

  function updateUndoUI() {
    const btn = document.getElementById('bgr-btn-undo');
    if (btn) btn.disabled = undoStack.length === 0 || isRunningAI;
  }

  function setStatus(text, pct) {
    const barWrap = document.getElementById('bgr-progress-wrap');
    const barFill = document.getElementById('bgr-progress-fill');
    const lbl = document.getElementById('bgr-status');
    if (barWrap) barWrap.classList.toggle('hidden', !text);
    if (barFill && typeof pct === 'number') {
      barFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    }
    if (lbl && text) lbl.textContent = text;
  }

  function renderPreview() {
    if (!canvasEl || !workCanvas) return;
    if (canvasEl.width !== workCanvas.width || canvasEl.height !== workCanvas.height) {
      canvasEl.width = workCanvas.width;
      canvasEl.height = workCanvas.height;
    }
    ctx = canvasEl.getContext('2d');
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    ctx.drawImage(workCanvas, 0, 0);
  }

  /* ============================================================
     MAGIC WAND & SMART CORNER BACKGROUND FLOOD FILL
     ============================================================ */
  function floodRemoveAt(seeds, tolVal, featherPx) {
    if (!workCanvas || !seeds || !seeds.length) return;
    const w = workCanvas.width;
    const h = workCanvas.height;
    const wctx = workCanvas.getContext('2d', { willReadFrequently: true });
    const imgData = wctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    const visited = new Uint8Array(w * h);
    const mask = new Uint8Array(w * h);
    const tolSq = (tolVal * 1.75) * (tolVal * 1.75);

    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    for (let s = 0; s < seeds.length; s++) {
      const sx = Math.max(0, Math.min(w - 1, Math.round(seeds[s].x)));
      const sy = Math.max(0, Math.min(h - 1, Math.round(seeds[s].y)));
      const pIdx = sy * w + sx;
      if (visited[pIdx]) continue;
      const dIdx = pIdx * 4;
      if (data[dIdx + 3] < 8) continue;

      const sr = data[dIdx];
      const sg = data[dIdx + 1];
      const sb = data[dIdx + 2];

      visited[pIdx] = 1;
      queue[tail++] = pIdx;

      while (head < tail) {
        const cur = queue[head++];
        const cd = cur * 4;
        const dr = data[cd] - sr;
        const dg = data[cd + 1] - sg;
        const db = data[cd + 2] - sb;
        const distSq = dr * dr + dg * dg + db * db;
        if (distSq > tolSq) continue;

        mask[cur] = 1;
        const cx = cur % w;
        const cy = (cur - cx) / w;

        if (cx > 0) {
          const n = cur - 1;
          if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
        }
        if (cx + 1 < w) {
          const n = cur + 1;
          if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
        }
        if (cy > 0) {
          const n = cur - w;
          if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
        }
        if (cy + 1 < h) {
          const n = cur + w;
          if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
        }
      }
      head = tail;
    }

    // Apply removal
    for (let i = 0; i < w * h; i++) {
      if (mask[i]) data[i * 4 + 3] = 0;
    }

    // Optional soft feather on boundary pixels adjacent to erased mask
    const fSteps = Math.max(0, Math.min(6, Math.round(featherPx || 0)));
    if (fSteps > 0) {
      let frontier = [];
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const p = y * w + x;
          if (!mask[p] && data[p * 4 + 3] > 0) {
            if (mask[p - 1] || mask[p + 1] || mask[p - w] || mask[p + w]) {
              frontier.push(p);
            }
          }
        }
      }
      for (let step = 0; step < fSteps; step++) {
        const nextFrontier = [];
        const alphaFactor = (step + 1) / (fSteps + 1);
        for (let k = 0; k < frontier.length; k++) {
          const p = frontier[k];
          const aIdx = p * 4 + 3;
          data[aIdx] = Math.round(data[aIdx] * alphaFactor);
          if (step + 1 < fSteps) {
            const x = p % w;
            const y = (p - x) / w;
            if (x > 0 && !mask[p - 1]) { mask[p - 1] = 2; nextFrontier.push(p - 1); }
            if (x + 1 < w && !mask[p + 1]) { mask[p + 1] = 2; nextFrontier.push(p + 1); }
            if (y > 0 && !mask[p - w]) { mask[p - w] = 2; nextFrontier.push(p - w); }
            if (y + 1 < h && !mask[p + w]) { mask[p + w] = 2; nextFrontier.push(p + w); }
          }
        }
        frontier = nextFrontier;
      }
    }

    wctx.putImageData(imgData, 0, 0);
    renderPreview();
  }

  function runSmartCornerCutout() {
    if (!workCanvas) return;
    pushUndo();
    const w = workCanvas.width;
    const h = workCanvas.height;
    const seeds = [
      { x: 2, y: 2 },
      { x: w - 3, y: 2 },
      { x: 2, y: h - 3 },
      { x: w - 3, y: h - 3 },
      { x: Math.floor(w / 2), y: 2 },
      { x: Math.floor(w / 2), y: h - 3 }
    ];
    floodRemoveAt(seeds, tolerance, feather);
    setStatus('smart corner background removed', 100);
    setTimeout(() => { if (!isRunningAI) setStatus(''); }, 1800);
  }

  /* ============================================================
     AI BACKGROUND REMOVAL (@imgly/background-removal CDN ESM)
     ============================================================ */
  async function loadAIModule() {
    if (!aiModulePromise) {
      aiModulePromise = import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.5/+esm')
        .catch(err => {
          aiModulePromise = null;
          throw err;
        });
    }
    return aiModulePromise;
  }

  async function runAIRemoveBG() {
    if (!origCanvas || isRunningAI) return;
    if (window.location.protocol === 'file:') {
      setStatus('file:// blocks AI worker — running smart offline cutout instead', 100);
      runSmartCornerCutout();
      return;
    }

    isRunningAI = true;
    const aiBtn = document.getElementById('bgr-btn-ai');
    if (aiBtn) aiBtn.disabled = true;
    updateUndoUI();
    setStatus('loading AI model (first run may take ~10s)...', 12);

    try {
      const mod = await loadAIModule();
      const removeBgFn = mod.removeBackground || (mod.default && mod.default.removeBackground) || mod.default;
      if (typeof removeBgFn !== 'function') {
        throw new Error('removeBackground export missing');
      }

      const srcBlob = await new Promise((resolve, reject) => {
        origCanvas.toBlob(b => b ? resolve(b) : reject(new Error('blob')), 'image/png');
      });

      const resultBlob = await removeBgFn(srcBlob, {
        progress: (key, current, total) => {
          if (total > 0) {
            const pct = Math.min(96, Math.round((current / total) * 100));
            const label = String(key || '').includes('fetch') ? `downloading AI model (${pct}%)...` : `removing background (${pct}%)...`;
            setStatus(label, pct);
          }
        }
      });

      const url = URL.createObjectURL(resultBlob);
      const outImg = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = url;
      });
      URL.revokeObjectURL(url);

      pushUndo();
      const wctx = workCanvas.getContext('2d', { willReadFrequently: true });
      wctx.clearRect(0, 0, workCanvas.width, workCanvas.height);
      wctx.drawImage(outImg, 0, 0, workCanvas.width, workCanvas.height);
      renderPreview();
      setStatus('AI background removed — refine with brush if needed', 100);
      setTimeout(() => { if (!isRunningAI) setStatus(''); }, 2500);
    } catch (err) {
      setStatus('AI unavailable offline/blocked — applied smart offline cutout', 100);
      runSmartCornerCutout();
    } finally {
      isRunningAI = false;
      if (aiBtn) aiBtn.disabled = false;
      updateUndoUI();
    }
  }

  /* ============================================================
     ERASE / RESTORE BRUSH
     ============================================================ */
  function clientToWorkPoint(clientX, clientY) {
    if (!canvasEl || !workCanvas) return null;
    const rect = canvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const scaleX = workCanvas.width / rect.width;
    const scaleY = workCanvas.height / rect.height;
    return {
      x: Math.max(0, Math.min(workCanvas.width, (clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(workCanvas.height, (clientY - rect.top) * scaleY)),
      scale: Math.max(scaleX, scaleY)
    };
  }

  function paintAtSegment(fromPt, toPt) {
    if (!workCanvas || !origCanvas) return;
    const wctx = workCanvas.getContext('2d', { willReadFrequently: true });
    const radius = (brushSize * 0.5) * (toPt.scale || 1);

    const steps = Math.max(1, Math.ceil(Math.hypot(toPt.x - fromPt.x, toPt.y - fromPt.y) / Math.max(2, radius * 0.35)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = fromPt.x + (toPt.x - fromPt.x) * t;
      const cy = fromPt.y + (toPt.y - fromPt.y) * t;

      wctx.save();
      wctx.beginPath();
      wctx.arc(cx, cy, radius, 0, Math.PI * 2);
      wctx.clip();
      if (activeTool === 'erase') {
        wctx.clearRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);
      } else if (activeTool === 'restore') {
        wctx.drawImage(
          origCanvas,
          Math.max(0, cx - radius - 2),
          Math.max(0, cy - radius - 2),
          radius * 2 + 4,
          radius * 2 + 4,
          Math.max(0, cx - radius - 2),
          Math.max(0, cy - radius - 2),
          radius * 2 + 4,
          radius * 2 + 4
        );
      }
      wctx.restore();
    }
    renderPreview();
  }

  /* ============================================================
     MODAL UI
     ============================================================ */
  function createModal() {
    if (modalEl) return modalEl;

    const div = document.createElement('div');
    div.id = 'bg-remove-modal';
    div.className = 'overlay hidden';
    div.setAttribute('role', 'dialog');
    div.setAttribute('aria-modal', 'true');
    div.setAttribute('aria-label', 'remove background');

    div.innerHTML = `
      <div class="modal-box bgr-modal-box">
        <div class="bgr-header">
          <div class="bgr-title-wrap">
            <h3 class="bgr-title">remove background</h3>
            <span class="bgr-sub" id="bgr-sub-tip">click backdrop to erase · or run Auto AI</span>
          </div>
          <button type="button" class="bgr-close-btn" id="bgr-btn-close" aria-label="close">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>

        <div class="bgr-auto-bar">
          <button type="button" class="bgr-btn primary" id="bgr-btn-ai">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.3L18 9.2l-4.1 1.9L12 15.5l-1.9-4.4L6 9.2l4.1-1.9L12 3z"/><path d="M19 16l.8 1.8L21.5 19l-1.7.8L19 21.5l-.8-1.7L16.5 19l1.7-.8L19 16z"/></svg>
            <span>Auto AI Cutout</span>
          </button>
          <button type="button" class="bgr-btn" id="bgr-btn-smart" title="Remove uniform backdrop automatically (works offline)">
            <span>Smart Corners</span>
          </button>
          <button type="button" class="bgr-btn" id="bgr-btn-undo" disabled>Undo</button>
          <button type="button" class="bgr-btn" id="bgr-btn-reset">Reset</button>
        </div>

        <div class="bgr-progress-wrap hidden" id="bgr-progress-wrap">
          <div class="bgr-progress-bar"><div class="bgr-progress-fill" id="bgr-progress-fill"></div></div>
          <span class="bgr-status" id="bgr-status">processing...</span>
        </div>

        <div class="bgr-stage-wrap">
          <canvas id="bgr-preview-canvas"></canvas>
        </div>

        <div class="bgr-tools-bar">
          <div class="bgr-mode-pills" role="group" aria-label="cutout tool">
            <button type="button" class="bgr-tool-pill active" data-bgr-tool="wand">Magic Click</button>
            <button type="button" class="bgr-tool-pill" data-bgr-tool="erase">Erase Brush</button>
            <button type="button" class="bgr-tool-pill" data-bgr-tool="restore">Restore Brush</button>
          </div>

          <div class="bgr-sliders-row" id="bgr-wand-sliders">
            <label class="bgr-slider-item">
              <span>Tolerance <strong id="bgr-val-tol">32</strong></span>
              <input type="range" id="bgr-range-tol" min="5" max="90" value="32" class="tp-modern-range">
            </label>
            <label class="bgr-slider-item">
              <span>Edge Feather <strong id="bgr-val-feather">2px</strong></span>
              <input type="range" id="bgr-range-feather" min="0" max="6" value="2" class="tp-modern-range">
            </label>
          </div>

          <div class="bgr-sliders-row hidden" id="bgr-brush-sliders">
            <label class="bgr-slider-item" style="flex:1;">
              <span>Brush Size <strong id="bgr-val-brush">26px</strong></span>
              <input type="range" id="bgr-range-brush" min="6" max="80" value="26" class="tp-modern-range">
            </label>
          </div>
        </div>

        <div class="bgr-footer">
          <button type="button" class="bgr-btn" id="bgr-btn-cancel">Cancel</button>
          <button type="button" class="bgr-btn primary" id="bgr-btn-apply">Apply Transparent PNG</button>
        </div>
      </div>
    `;

    document.body.appendChild(div);
    modalEl = div;
    canvasEl = div.querySelector('#bgr-preview-canvas');

    bindEvents(div);
    return div;
  }

  function switchTool(tool) {
    activeTool = tool;
    if (!modalEl) return;
    modalEl.querySelectorAll('[data-bgr-tool]').forEach(b => {
      b.classList.toggle('active', b.dataset.bgrTool === tool);
    });
    const wandSl = document.getElementById('bgr-wand-sliders');
    const brushSl = document.getElementById('bgr-brush-sliders');
    if (wandSl) wandSl.classList.toggle('hidden', tool !== 'wand');
    if (brushSl) brushSl.classList.toggle('hidden', tool === 'wand');

    const tip = document.getElementById('bgr-sub-tip');
    if (tip) {
      if (tool === 'wand') tip.textContent = 'click background area to remove · or run Auto AI';
      else if (tool === 'erase') tip.textContent = 'drag on image to erase stray pixels';
      else tip.textContent = 'drag on transparent area to restore original photo';
    }
    if (canvasEl) {
      canvasEl.style.cursor = tool === 'wand' ? 'crosshair' : 'cell';
    }
  }

  function closeModal() {
    if (isRunningAI) return;
    if (modalEl) modalEl.classList.add('hidden');
    targetObj = null;
    origCanvas = null;
    workCanvas = null;
    undoStack = [];
    isPainting = false;
  }

  function applyResult() {
    if (!targetObj || !workCanvas || isRunningAI) return;
    const obj = targetObj;
    const dataUrl = workCanvas.toDataURL('image/png');
    const prevAngle = obj.angle || 0;
    const prevLeft = obj.left;
    const prevTop = obj.top;
    const prevScaleX = obj.scaleX;
    const prevScaleY = obj.scaleY;

    if (typeof obj.setSrc === 'function') {
      obj.setSrc(dataUrl, () => {
        obj.set({
          left: prevLeft,
          top: prevTop,
          scaleX: prevScaleX,
          scaleY: prevScaleY,
          angle: prevAngle
        });
        obj._cachedPhotoColorsKey = null;
        obj._cachedPhotoColors = null;
        obj.setCoords();
        if (window.ZineAdjustments && (obj.adjustments || obj._effectsList)) {
          window.ZineAdjustments.applyAdjustments(obj);
        } else if (window.ZineEffects) {
          window.ZineEffects.applyEffects(obj);
        }
        const c = obj.canvas || (window.ZineApp && window.ZineApp.activeCanvas && window.ZineApp.activeCanvas());
        if (c) c.requestRenderAll();
        if (window.ZineApp && window.ZineApp.markChange) window.ZineApp.markChange();
        if (window.ZineApp && window.ZineApp.refreshProps) window.ZineApp.refreshProps();
        if (window.ZineApp && window.ZineApp.toast) window.ZineApp.toast('background removed!');
      }, { crossOrigin: 'anonymous' });
    }
    closeModal();
  }

  function bindEvents(div) {
    div.querySelector('#bgr-btn-close')?.addEventListener('click', closeModal);
    div.querySelector('#bgr-btn-cancel')?.addEventListener('click', closeModal);
    div.addEventListener('click', e => {
      if (e.target === div) closeModal();
    });

    div.querySelector('#bgr-btn-ai')?.addEventListener('click', runAIRemoveBG);
    div.querySelector('#bgr-btn-smart')?.addEventListener('click', runSmartCornerCutout);
    div.querySelector('#bgr-btn-undo')?.addEventListener('click', undoAction);
    div.querySelector('#bgr-btn-reset')?.addEventListener('click', () => {
      if (!origCanvas) return;
      pushUndo();
      workCanvas = cloneCanvas(origCanvas);
      renderPreview();
      setStatus('restored original photo', 100);
      setTimeout(() => { if (!isRunningAI) setStatus(''); }, 1200);
    });
    div.querySelector('#bgr-btn-apply')?.addEventListener('click', applyResult);

    div.querySelectorAll('[data-bgr-tool]').forEach(btn => {
      btn.addEventListener('click', () => switchTool(btn.dataset.bgrTool || 'wand'));
    });

    const tolInput = div.querySelector('#bgr-range-tol');
    const tolVal = div.querySelector('#bgr-val-tol');
    tolInput?.addEventListener('input', e => {
      tolerance = parseInt(e.target.value, 10) || 32;
      if (tolVal) tolVal.textContent = String(tolerance);
    });

    const fthInput = div.querySelector('#bgr-range-feather');
    const fthVal = div.querySelector('#bgr-val-feather');
    fthInput?.addEventListener('input', e => {
      feather = parseInt(e.target.value, 10) || 0;
      if (fthVal) fthVal.textContent = feather + 'px';
    });

    const brInput = div.querySelector('#bgr-range-brush');
    const brVal = div.querySelector('#bgr-val-brush');
    brInput?.addEventListener('input', e => {
      brushSize = parseInt(e.target.value, 10) || 26;
      if (brVal) brVal.textContent = brushSize + 'px';
    });

    if (canvasEl) {
      canvasEl.addEventListener('pointerdown', e => {
        if (isRunningAI || !workCanvas) return;
        const pt = clientToWorkPoint(e.clientX, e.clientY);
        if (!pt) return;
        if (activeTool === 'wand') {
          pushUndo();
          floodRemoveAt([{ x: pt.x, y: pt.y }], tolerance, feather);
          return;
        }
        isPainting = true;
        pushUndo();
        lastPaintPt = pt;
        try { canvasEl.setPointerCapture(e.pointerId); } catch (_) {}
        paintAtSegment(pt, pt);
      });

      canvasEl.addEventListener('pointermove', e => {
        if (!isPainting || !lastPaintPt) return;
        const pt = clientToWorkPoint(e.clientX, e.clientY);
        if (!pt) return;
        paintAtSegment(lastPaintPt, pt);
        lastPaintPt = pt;
      });

      const endPaint = e => {
        if (isPainting) {
          isPainting = false;
          lastPaintPt = null;
          try { canvasEl.releasePointerCapture(e.pointerId); } catch (_) {}
        }
      };
      canvasEl.addEventListener('pointerup', endPaint);
      canvasEl.addEventListener('pointercancel', endPaint);
    }

    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && modalEl && !modalEl.classList.contains('hidden')) {
        closeModal();
      }
    });
  }

  function openForObject(imgObj) {
    if (!imgObj || imgObj.type !== 'image') {
      if (window.ZineApp?.toast) window.ZineApp.toast('select a photo first');
      return;
    }
    const el = imgObj._element || (typeof imgObj.getElement === 'function' ? imgObj.getElement() : null);
    if (!el) {
      if (window.ZineApp?.toast) window.ZineApp.toast('photo not ready yet');
      return;
    }

    createModal();
    const isLight = document.getElementById('screen-editor')?.classList.contains('editor-light-mode');
    modalEl.classList.toggle('editor-light-mode', Boolean(isLight));

    targetObj = imgObj;
    if (!imgObj._origBgElement) {
      imgObj._origBgElement = ensureOrigCanvas(el);
    }
    origCanvas = cloneCanvas(imgObj._origBgElement);
    workCanvas = ensureOrigCanvas(el);
    undoStack = [];
    updateUndoUI();
    setStatus('');
    switchTool('wand');
    renderPreview();
    modalEl.classList.remove('hidden');
  }

  root.ZineBgRemover = {
    openForObject,
    close: closeModal
  };
})(window);

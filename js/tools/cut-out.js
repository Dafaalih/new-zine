/**
 * CUT OUT — INTERACTIVE SPLIT COLLAGE & SHAPE STAMP EDITOR (cut-out.js)
 * Interactive split photo/color canvas where drawing stamps cutouts on either side:
 * - Drawing on photo side punches shapes filled with the selected solid color.
 * - Drawing on color side punches shapes revealing the underlying cropped photo.
 */
(function () {
  'use strict';

  const RATIOS = {
    '3:4': { id: '3:4', W: 1080, H: 1440, cssAspect: '3 / 4', maxW: '340px' },
    '4:5': { id: '4:5', W: 1080, H: 1350, cssAspect: '4 / 5', maxW: '360px' },
    '1:1': { id: '1:1', W: 1080, H: 1080, cssAspect: '1 / 1', maxW: '380px' },
    '9:16': { id: '9:16', W: 1080, H: 1920, cssAspect: '9 / 16', maxW: '290px' },
    '16:9': { id: '16:9', W: 1920, H: 1080, cssAspect: '16 / 9', maxW: '520px' }
  };

  const state = {
    ratio: '3:4',
    layout: 'stacked', // 'stacked' | 'side-by-side'
    swapped: false,    // false: photo top/left, color bottom/right
    color: '#ffc8dd',
    shape: 'stars',    // 'stars' | 'circles' | 'hearts'
    size: 68,          // diameter-ish size in reference px (relative to 1080w)
    tiltShapes: true,
    showFoldLine: true,
    brightness: 0,
    contrast: 0,
    photoImg: null,
    isSamplePhoto: true,
    crop: {
      zoom: 1,
      offsetX: 0, // normalized -1..1 of max pan range
      offsetY: 0
    },
    stamps: [],     // { side: 'photo'|'color', nx, ny, shape, size, rot }
    undoStack: [],  // snapshots of stamps length or full arrays
    initialized: false
  };

  let canvasEl = null;
  let cardEl = null;
  let stageEl = null;

  // Drawing pointer tracking
  let isDrawing = false;
  let strokeSnapshot = null;
  let lastStampCanvasPos = null;
  let hoverPos = null;

  // Crop modal state
  let cropTemp = { zoom: 1, offsetX: 0, offsetY: 0 };
  let cropDragging = false;
  let cropDragStart = { x: 0, y: 0, ox: 0, oy: 0 };

  function getRatioCfg() {
    return RATIOS[state.ratio] || RATIOS['3:4'];
  }

  function getHalves(W, H) {
    let firstRect, secondRect;
    if (state.layout === 'side-by-side') {
      const halfW = Math.floor(W / 2);
      firstRect = { x: 0, y: 0, w: halfW, h: H };
      secondRect = { x: halfW, y: 0, w: W - halfW, h: H };
    } else {
      const halfH = Math.floor(H / 2);
      firstRect = { x: 0, y: 0, w: W, h: halfH };
      secondRect = { x: 0, y: halfH, w: W, h: H - halfH };
    }
    return state.swapped
      ? { colorRect: firstRect, photoRect: secondRect }
      : { photoRect: firstRect, colorRect: secondRect };
  }

  function getActivePhoto() {
    if (state.photoImg) return state.photoImg;
    if (window.ZinePhotoEditor && window.ZinePhotoEditor.getCurrentImage) {
      return window.ZinePhotoEditor.getCurrentImage();
    }
    return null;
  }

  /* ============================================================
     GEOMETRY & SHAPE PATHS
     ============================================================ */
  function traceStarPath(ctx, cx, cy, outerR, rotRad) {
    const spikes = 5;
    const innerR = outerR * 0.42;
    const step = Math.PI / spikes;
    let angle = -Math.PI / 2 + (rotRad || 0);

    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      angle += step;
    }
    ctx.closePath();
  }

  function traceHeartPath(ctx, cx, cy, r, rotRad) {
    ctx.save();
    ctx.translate(cx, cy);
    if (rotRad) ctx.rotate(rotRad);
    const s = r * 0.92;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.35);
    ctx.bezierCurveTo(-s * 0.05, -s * 0.45, -s * 1.15, -s * 0.35, -s * 1.05, s * 0.25);
    ctx.bezierCurveTo(-s * 0.95, s * 0.72, -s * 0.35, s * 0.98, 0, s * 1.15);
    ctx.bezierCurveTo(s * 0.35, s * 0.98, s * 0.95, s * 0.72, s * 1.05, s * 0.25);
    ctx.bezierCurveTo(s * 1.15, -s * 0.35, s * 0.05, -s * 0.45, 0, s * 0.35);
    ctx.closePath();
    ctx.restore();
  }

  function traceShape(ctx, shape, cx, cy, radius, rotRad) {
    if (shape === 'circles') {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.88, 0, Math.PI * 2);
      ctx.closePath();
    } else if (shape === 'hearts') {
      traceHeartPath(ctx, cx, cy, radius * 0.85, rotRad);
    } else {
      traceStarPath(ctx, cx, cy, radius, rotRad);
    }
  }

  /* ============================================================
     CROPPED PHOTO RENDERING
     ============================================================ */
  function computePhotoDrawRect(img, targetW, targetH, cropState) {
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const imgAspect = iw / ih;
    const boxAspect = targetW / targetH;
    const zoom = Math.max(1, cropState.zoom || 1);

    let drawW, drawH;
    if (imgAspect > boxAspect) {
      drawH = targetH * zoom;
      drawW = drawH * imgAspect;
    } else {
      drawW = targetW * zoom;
      drawH = drawW / imgAspect;
    }

    const maxPanX = Math.max(0, (drawW - targetW) / 2);
    const maxPanY = Math.max(0, (drawH - targetH) / 2);

    const dx = (targetW - drawW) / 2 + (cropState.offsetX || 0) * maxPanX;
    const dy = (targetH - drawH) / 2 + (cropState.offsetY || 0) * maxPanY;

    return { dx, dy, drawW, drawH };
  }

  function drawCroppedPhoto(ctx, rect, cropState) {
    const img = getActivePhoto();
    if (!img) {
      // Soft placeholder gradient if no photo yet
      const grad = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
      grad.addColorStop(0, '#dfe5ef');
      grad.addColorStop(0.5, '#e8e6e1');
      grad.addColorStop(1, '#d8dfd4');
      ctx.fillStyle = grad;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      return;
    }

    const { dx, dy, drawW, drawH } = computePhotoDrawRect(img, rect.w, rect.h, cropState);
    ctx.save();
    const bVal = 100 + (state.brightness || 0);
    const cVal = 100 + (state.contrast || 0);
    if (bVal !== 100 || cVal !== 100) {
      ctx.filter = `brightness(${bVal}%) contrast(${cVal}%)`;
    }
    ctx.drawImage(img, rect.x + dx, rect.y + dy, drawW, drawH);
    ctx.restore();
  }

  /* ============================================================
     MAIN RENDER PIPELINE
     ============================================================ */
  function renderToCanvas(targetCanvas, includeWatermark) {
    if (!targetCanvas) return;
    const cfg = getRatioCfg();
    const W = cfg.W;
    const H = cfg.H;
    targetCanvas.width = W;
    targetCanvas.height = H;

    const ctx = targetCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    const { photoRect, colorRect } = getHalves(W, H);
    const baseScale = Math.min(W, H) / 1080;

    // 1. Render Photo Side (photo background + solid-color shape cutouts)
    ctx.save();
    ctx.beginPath();
    ctx.rect(photoRect.x, photoRect.y, photoRect.w, photoRect.h);
    ctx.clip();
    drawCroppedPhoto(ctx, photoRect, state.crop);

    state.stamps.forEach(s => {
      if (s.side !== 'photo') return;
      const cx = photoRect.x + s.nx * photoRect.w;
      const cy = photoRect.y + s.ny * photoRect.h;
      const r = (s.size * 0.65) * baseScale;
      const rot = state.tiltShapes ? (s.rot || 0) : 0;
      ctx.fillStyle = state.color;
      traceShape(ctx, s.shape, cx, cy, r, rot);
      ctx.fill();
    });
    ctx.restore();

    // 2. Render Color Side (solid color background + photo-revealing shape cutouts)
    ctx.save();
    ctx.beginPath();
    ctx.rect(colorRect.x, colorRect.y, colorRect.w, colorRect.h);
    ctx.clip();
    ctx.fillStyle = state.color;
    ctx.fillRect(colorRect.x, colorRect.y, colorRect.w, colorRect.h);

    state.stamps.forEach(s => {
      if (s.side !== 'color') return;
      const cx = colorRect.x + s.nx * colorRect.w;
      const cy = colorRect.y + s.ny * colorRect.h;
      const r = (s.size * 0.65) * baseScale;
      const rot = state.tiltShapes ? (s.rot || 0) : 0;

      ctx.save();
      traceShape(ctx, s.shape, cx, cy, r, rot);
      ctx.clip();
      drawCroppedPhoto(ctx, colorRect, state.crop);
      ctx.restore();
    });
    ctx.restore();

    // 3. Fold line crease between halves
    if (state.showFoldLine) {
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.lineWidth = Math.max(2, Math.round(W * 0.002));
      ctx.beginPath();
      if (state.layout === 'side-by-side') {
        const splitX = Math.floor(W / 2);
        ctx.moveTo(splitX, 0);
        ctx.lineTo(splitX, H);
      } else {
        const splitY = Math.floor(H / 2);
        ctx.moveTo(0, splitY);
        ctx.lineTo(W, splitY);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (state.layout === 'side-by-side') {
        const splitX = Math.floor(W / 2) + 1.5;
        ctx.moveTo(splitX, 0);
        ctx.lineTo(splitX, H);
      } else {
        const splitY = Math.floor(H / 2) + 1.5;
        ctx.moveTo(0, splitY);
        ctx.lineTo(W, splitY);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 4. Subtle hover ghost outline (preview only, not exported)
    if (!includeWatermark && hoverPos) {
      const half = hitTestSide(hoverPos.x, hoverPos.y, W, H);
      if (half) {
        const r = (state.size * 0.65) * baseScale;
        ctx.save();
        ctx.strokeStyle = half === 'photo' ? state.color : 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 5]);
        traceShape(ctx, state.shape, hoverPos.x, hoverPos.y, r, 0);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Watermark for export
    if (includeWatermark) {
      ctx.save();
      ctx.font = '600 ' + Math.round(W * 0.019) + 'px Arial, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 6;
      ctx.textAlign = 'right';
      ctx.fillText('✱new-zine', W - 26, H - 22);
      ctx.restore();
    }
  }

  function render() {
    if (!canvasEl) return;
    const cfg = getRatioCfg();
    if (cardEl) {
      cardEl.style.setProperty('--card-aspect', cfg.cssAspect);
      cardEl.style.setProperty('--card-max-w', cfg.maxW);
    }
    if (stageEl) {
      stageEl.style.setProperty('--card-max-w', cfg.maxW);
    }

    const hintEl = document.getElementById('cutout-stage-hint');
    if (hintEl) {
      const modeLabel = state.layout === 'side-by-side' ? 'side by side' : 'stacked';
      hintEl.textContent = `draw on either side · ${modeLabel} saves at ${cfg.W} × ${cfg.H}`;
    }

    renderToCanvas(canvasEl, false);
  }

  /* ============================================================
     INTERACTIVE DRAWING & HISTORY
     ============================================================ */
  function hitTestSide(x, y, W, H) {
    const { photoRect, colorRect } = getHalves(W, H);
    if (x >= photoRect.x && x <= photoRect.x + photoRect.w && y >= photoRect.y && y <= photoRect.y + photoRect.h) {
      return 'photo';
    }
    if (x >= colorRect.x && x <= colorRect.x + colorRect.w && y >= colorRect.y && y <= colorRect.y + colorRect.h) {
      return 'color';
    }
    return null;
  }

  function clientToCanvasPoint(clientX, clientY) {
    if (!canvasEl) return null;
    const rect = canvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const cfg = getRatioCfg();
    return {
      x: ((clientX - rect.left) / rect.width) * cfg.W,
      y: ((clientY - rect.top) / rect.height) * cfg.H
    };
  }

  function placeStampAtCanvasPoint(x, y) {
    const cfg = getRatioCfg();
    const { photoRect, colorRect } = getHalves(cfg.W, cfg.H);
    const side = hitTestSide(x, y, cfg.W, cfg.H);
    if (!side) return false;

    const r = side === 'photo' ? photoRect : colorRect;
    const nx = Math.max(0, Math.min(1, (x - r.x) / r.w));
    const ny = Math.max(0, Math.min(1, (y - r.y) / r.h));
    const rot = (Math.random() - 0.5) * 0.72; // playful angle in radians

    state.stamps.push({
      side,
      nx,
      ny,
      shape: state.shape,
      size: state.size,
      rot
    });
    return true;
  }

  function pushUndoSnapshot(prevLength) {
    state.undoStack.push(prevLength);
    if (state.undoStack.length > 60) state.undoStack.shift();
  }

  function undo() {
    if (!state.undoStack.length) {
      if (state.stamps.length > 0) {
        state.stamps.pop();
        render();
      }
      return;
    }
    const prev = state.undoStack.pop();
    if (Array.isArray(prev)) {
      state.stamps = prev;
    } else if (typeof prev === 'number') {
      state.stamps.length = Math.min(state.stamps.length, prev);
    }
    render();
  }

  function restart() {
    if (!state.stamps.length) return;
    state.undoStack.push(state.stamps.slice());
    state.stamps = [];
    render();
    if (window.toast) window.toast('cut out di-reset!');
  }

  function sprinkle() {
    const cfg = getRatioCfg();
    const { photoRect, colorRect } = getHalves(cfg.W, cfg.H);
    const prevLen = state.stamps.length;
    const countPerSide = 7;

    ['photo', 'color'].forEach(side => {
      const rect = side === 'photo' ? photoRect : colorRect;
      const minDist = Math.max(36, state.size * 1.15);
      let placed = 0;
      let attempts = 0;

      while (placed < countPerSide && attempts < 90) {
        attempts++;
        const nx = 0.08 + Math.random() * 0.84;
        const ny = 0.08 + Math.random() * 0.84;
        const px = rect.x + nx * rect.w;
        const py = rect.y + ny * rect.h;

        // Avoid crowding existing stamps on the same side
        let tooClose = false;
        for (let i = 0; i < state.stamps.length; i++) {
          const ex = state.stamps[i];
          if (ex.side !== side) continue;
          const exX = rect.x + ex.nx * rect.w;
          const exY = rect.y + ex.ny * rect.h;
          const dist = Math.hypot(px - exX, py - exY);
          if (dist < minDist) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        state.stamps.push({
          side,
          nx,
          ny,
          shape: state.shape,
          size: state.size,
          rot: (Math.random() - 0.5) * 0.8
        });
        placed++;
      }
    });

    if (state.stamps.length > prevLen) {
      pushUndoSnapshot(prevLen);
      render();
    }
  }

  /* ============================================================
     CROP MODAL
     ============================================================ */
  function openCropModal() {
    const modal = document.getElementById('cutout-crop-modal');
    if (!modal) return;

    cropTemp = { ...state.crop };
    const zoomSlider = document.getElementById('co-crop-zoom');
    if (zoomSlider) zoomSlider.value = Math.round(cropTemp.zoom * 100);

    modal.classList.remove('hidden');
    renderCropPreview();
  }

  function closeCropModal() {
    const modal = document.getElementById('cutout-crop-modal');
    if (modal) modal.classList.add('hidden');
  }

  function renderCropPreview() {
    const vp = document.getElementById('co-crop-viewport');
    const c = document.getElementById('co-crop-canvas');
    if (!vp || !c) return;

    const cfg = getRatioCfg();
    const { photoRect } = getHalves(cfg.W, cfg.H);
    const halfAspect = photoRect.w / photoRect.h;

    const maxPreviewW = Math.min(340, window.innerWidth - 72);
    let pw = maxPreviewW;
    let ph = pw / halfAspect;
    if (ph > 300) {
      ph = 300;
      pw = ph * halfAspect;
    }
    pw = Math.round(pw);
    ph = Math.round(ph);

    vp.style.width = pw + 'px';
    vp.style.height = ph + 'px';
    c.width = pw;
    c.height = ph;

    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, pw, ph);
    drawCroppedPhoto(ctx, { x: 0, y: 0, w: pw, h: ph }, cropTemp);

    // Subtle rule-of-thirds guide lines
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pw / 3, 0); ctx.lineTo(pw / 3, ph);
    ctx.moveTo((pw * 2) / 3, 0); ctx.lineTo((pw * 2) / 3, ph);
    ctx.moveTo(0, ph / 3); ctx.lineTo(pw, ph / 3);
    ctx.moveTo(0, (ph * 2) / 3); ctx.lineTo(pw, (ph * 2) / 3);
    ctx.stroke();
    ctx.restore();
  }

  /* ============================================================
     EXPORT & ADD TO ZINE
     ============================================================ */
  function generateExportCanvas() {
    const off = document.createElement('canvas');
    renderToCanvas(off, true);
    return off;
  }

  function exportPNG() {
    const cv = generateExportCanvas();
    const link = document.createElement('a');
    link.download = 'cut-out-' + state.ratio.replace(':', 'x') + '-' + Date.now() + '.png';
    link.href = cv.toDataURL('image/png');
    link.click();
    if (window.toast) window.toast('cut out berhasil disimpan ke unduhan!');
  }

  function addToZine() {
    const cv = generateExportCanvas();
    const dataUrl = cv.toDataURL('image/png');
    if (window.ZinePhotoEditor && window.ZinePhotoEditor.insertImageToActiveCanvas) {
      window.ZinePhotoEditor.insertImageToActiveCanvas(dataUrl, 'cut out ditambahkan ke kanvas zine!');
    }
  }

  /* ============================================================
     UI EVENT BINDINGS
     ============================================================ */
  function bindEvents() {
    // Mode switcher button
    const btnModeStampCutout = document.getElementById('btn-mode-stamp-cutout');
    const btnModeCutout = document.getElementById('btn-mode-cutout');
    const btnModeStitch = document.getElementById('btn-mode-stitch');
    const wsCutout = document.getElementById('workspace-cutout');
    const wsStitch = document.getElementById('workspace-stitch');
    const wsStampCutout = document.getElementById('workspace-stamp-cutout');

    if (btnModeStampCutout) {
      btnModeStampCutout.addEventListener('click', () => {
        btnModeStampCutout.classList.add('active');
        if (btnModeCutout) btnModeCutout.classList.remove('active');
        if (btnModeStitch) btnModeStitch.classList.remove('active');
        if (wsCutout) wsCutout.style.display = 'none';
        if (wsStitch) wsStitch.style.display = 'none';
        if (wsStampCutout) wsStampCutout.style.display = 'flex';
        init();
        render();
      });
    }

    // Drawer tabs (style vs adjust)
    const drawer = document.querySelector('#workspace-stamp-cutout .cutout-drawer');
    if (drawer) {
      const tabs = drawer.querySelectorAll('.photo-drawer-tabs .pdt-tab');
      tabs.forEach(tab => {
        tab.addEventListener('click', () => {
          const target = tab.dataset.coTab;
          if (!target) return;
          tabs.forEach(t => t.classList.toggle('active', t === tab));
          drawer.querySelectorAll('.photo-tab-panel').forEach(p => {
            p.classList.toggle('active', p.id === 'co-tab-panel-' + target);
          });
        });
      });
    }

    // Ratio switcher
    document.querySelectorAll('#cutout-ratio-switcher [data-co-ratio]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.ratio = btn.dataset.coRatio;
        document.querySelectorAll('#cutout-ratio-switcher [data-co-ratio]').forEach(b => {
          b.classList.toggle('active', b === btn);
        });
        render();
      });
    });

    // Layout switcher (stacked vs side-by-side)
    document.querySelectorAll('#cutout-layout-switcher [data-co-layout]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.layout = btn.dataset.coLayout;
        document.querySelectorAll('#cutout-layout-switcher [data-co-layout]').forEach(b => {
          b.classList.toggle('active', b === btn);
        });
        render();
      });
    });

    // Swap sides
    const btnSwap = document.getElementById('btn-cutout-swap');
    if (btnSwap) {
      btnSwap.addEventListener('click', () => {
        state.swapped = !state.swapped;
        render();
      });
    }

    // Play actions (sprinkle, undo, restart)
    document.getElementById('btn-cutout-sprinkle')?.addEventListener('click', sprinkle);
    document.getElementById('btn-cutout-undo')?.addEventListener('click', undo);
    document.getElementById('btn-cutout-restart')?.addEventListener('click', restart);

    // Choose Photo & Crop buttons
    const fileInput = document.getElementById('cutout-photo-input');
    document.getElementById('btn-co-choose-photo')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file || !file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = ev => {
        const img = new Image();
        img.onload = () => {
          state.photoImg = img;
          state.isSamplePhoto = false;
          state.crop = { zoom: 1, offsetX: 0, offsetY: 0 };
          const statusEl = document.getElementById('text-co-photo-status');
          if (statusEl) statusEl.textContent = file.name.slice(0, 22);
          render();
          openCropModal();
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    });

    document.getElementById('btn-co-open-crop')?.addEventListener('click', openCropModal);
    document.getElementById('btn-co-crop-cancel')?.addEventListener('click', closeCropModal);
    document.getElementById('btn-co-crop-apply')?.addEventListener('click', () => {
      state.crop = { ...cropTemp };
      closeCropModal();
      render();
    });

    // Crop modal interactions
    const cropZoom = document.getElementById('co-crop-zoom');
    cropZoom?.addEventListener('input', e => {
      cropTemp.zoom = parseInt(e.target.value, 10) / 100;
      renderCropPreview();
    });

    const cropVp = document.getElementById('co-crop-viewport');
    if (cropVp) {
      cropVp.addEventListener('pointerdown', e => {
        cropDragging = true;
        cropDragStart = { x: e.clientX, y: e.clientY, ox: cropTemp.offsetX, oy: cropTemp.offsetY };
        try { cropVp.setPointerCapture(e.pointerId); } catch (_) {}
      });
      cropVp.addEventListener('pointermove', e => {
        if (!cropDragging) return;
        const img = getActivePhoto();
        if (!img) return;
        const c = document.getElementById('co-crop-canvas');
        if (!c) return;
        const { drawW, drawH } = computePhotoDrawRect(img, c.width, c.height, cropTemp);
        const maxPanX = Math.max(1, (drawW - c.width) / 2);
        const maxPanY = Math.max(1, (drawH - c.height) / 2);
        const dx = e.clientX - cropDragStart.x;
        const dy = e.clientY - cropDragStart.y;
        cropTemp.offsetX = Math.max(-1, Math.min(1, cropDragStart.ox + dx / maxPanX));
        cropTemp.offsetY = Math.max(-1, Math.min(1, cropDragStart.oy + dy / maxPanY));
        renderCropPreview();
      });
      const endCropDrag = () => { cropDragging = false; };
      cropVp.addEventListener('pointerup', endCropDrag);
      cropVp.addEventListener('pointercancel', endCropDrag);
    }

    // Color swatches & custom color picker
    const colorSwatches = document.querySelectorAll('#co-color-swatches .pdt-color-swatch');
    const customColorInp = document.getElementById('co-input-custom-color');
    const colorValLbl = document.getElementById('text-co-color');

    colorSwatches.forEach(sw => {
      sw.addEventListener('click', () => {
        colorSwatches.forEach(s => s.classList.remove('active'));
        sw.classList.add('active');
        state.color = sw.dataset.coColor;
        if (customColorInp) customColorInp.value = state.color;
        if (colorValLbl) colorValLbl.textContent = state.color.toUpperCase();
        render();
      });
    });

    customColorInp?.addEventListener('input', e => {
      state.color = e.target.value;
      colorSwatches.forEach(s => s.classList.remove('active'));
      if (colorValLbl) colorValLbl.textContent = state.color.toUpperCase();
      render();
    });

    // Shape chips
    const shapeChips = document.querySelectorAll('#co-shape-chips [data-co-shape]');
    const shapeLbl = document.getElementById('text-co-shape');
    shapeChips.forEach(chip => {
      chip.addEventListener('click', () => {
        state.shape = chip.dataset.coShape;
        shapeChips.forEach(c => c.classList.toggle('active', c === chip));
        if (shapeLbl) shapeLbl.textContent = state.shape;
        render();
      });
    });

    // Size slider
    const sizeSlider = document.getElementById('co-range-size');
    const sizeVal = document.getElementById('val-co-size');
    sizeSlider?.addEventListener('input', e => {
      state.size = parseInt(e.target.value, 10);
      if (sizeVal) sizeVal.textContent = state.size + 'px';
      render();
    });

    // Adjust tab sliders & toggles
    const slBright = document.getElementById('co-range-bright');
    const valBright = document.getElementById('val-co-bright');
    slBright?.addEventListener('input', e => {
      state.brightness = parseInt(e.target.value, 10);
      if (valBright) valBright.textContent = (state.brightness > 0 ? '+' : '') + state.brightness;
      render();
    });

    const slContrast = document.getElementById('co-range-contrast');
    const valContrast = document.getElementById('val-co-contrast');
    slContrast?.addEventListener('input', e => {
      state.contrast = parseInt(e.target.value, 10);
      if (valContrast) valContrast.textContent = (state.contrast > 0 ? '+' : '') + state.contrast;
      render();
    });

    document.getElementById('co-toggle-tilt')?.addEventListener('change', e => {
      state.tiltShapes = e.target.checked;
      render();
    });

    document.getElementById('co-toggle-fold')?.addEventListener('change', e => {
      state.showFoldLine = e.target.checked;
      render();
    });

    // Interactive Canvas Drawing (Click & Drag on either side)
    if (canvasEl) {
      canvasEl.addEventListener('pointerdown', e => {
        if (e.button && e.button !== 0) return;
        const pt = clientToCanvasPoint(e.clientX, e.clientY);
        if (!pt) return;
        isDrawing = true;
        strokeSnapshot = state.stamps.length;
        try { canvasEl.setPointerCapture(e.pointerId); } catch (_) {}
        if (placeStampAtCanvasPoint(pt.x, pt.y)) {
          lastStampCanvasPos = pt;
          render();
        }
      });

      canvasEl.addEventListener('pointermove', e => {
        const pt = clientToCanvasPoint(e.clientX, e.clientY);
        if (!pt) return;
        hoverPos = pt;

        if (isDrawing) {
          const minStep = Math.max(26, state.size * 1.15);
          if (!lastStampCanvasPos || Math.hypot(pt.x - lastStampCanvasPos.x, pt.y - lastStampCanvasPos.y) >= minStep) {
            if (placeStampAtCanvasPoint(pt.x, pt.y)) {
              lastStampCanvasPos = pt;
            }
          }
        }
        render();
      });

      const finishStroke = e => {
        if (isDrawing) {
          isDrawing = false;
          if (strokeSnapshot !== null && state.stamps.length > strokeSnapshot) {
            pushUndoSnapshot(strokeSnapshot);
          }
          strokeSnapshot = null;
          lastStampCanvasPos = null;
          try { canvasEl.releasePointerCapture(e.pointerId); } catch (_) {}
          render();
        }
      };

      canvasEl.addEventListener('pointerup', finishStroke);
      canvasEl.addEventListener('pointercancel', finishStroke);
      canvasEl.addEventListener('pointerleave', () => {
        hoverPos = null;
        if (!isDrawing) render();
      });
    }

    // Subtle 3D tilt only when not actively dragging
    if (stageEl && cardEl) {
      stageEl.addEventListener('mousemove', e => {
        if (isDrawing) return;
        const rect = stageEl.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;
        cardEl.style.transform = `perspective(1200px) rotateY(${x * 5}deg) rotateX(${-y * 5}deg)`;
      });
      stageEl.addEventListener('mouseleave', () => {
        cardEl.style.transform = 'perspective(1200px) rotateY(0deg) rotateX(0deg)';
      });
    }
  }

  function init() {
    canvasEl = document.getElementById('canvas-stamp-cutout');
    cardEl = document.getElementById('cutout-card');
    stageEl = document.getElementById('cutout-card-stage');
    if (!canvasEl) return;

    if (!state.initialized) {
      state.initialized = true;
      // Load default sample if user hasn't picked one yet
      if (!state.photoImg && (!window.ZinePhotoEditor || !window.ZinePhotoEditor.getCurrentImage())) {
        const sample = new Image();
        sample.onload = () => {
          if (!state.photoImg) {
            state.photoImg = sample;
            render();
          }
        };
        sample.src = 'assets/sample/gig_crowd.jpg';
      }
      render();
    } else {
      render();
    }
  }

  window.ZineCutOut = {
    init,
    render,
    exportPNG,
    addToZine,
    sprinkle,
    undo,
    restart,
    getExportDataURL: () => generateExportCanvas().toDataURL('image/png')
  };

  document.addEventListener('DOMContentLoaded', () => {
    canvasEl = document.getElementById('canvas-stamp-cutout');
    cardEl = document.getElementById('cutout-card');
    stageEl = document.getElementById('cutout-card-stage');
    bindEvents();
  });
})();

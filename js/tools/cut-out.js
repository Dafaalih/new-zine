/**
 * CUT OUT — INTERACTIVE SPLIT COLLAGE & SHAPE STAMP EDITOR (cut-out.js)
 * Interactive split photo/color canvas where drawing stamps cutouts symmetrically on BOTH halves:
 * - Photo half shows solid color cutouts at each stamped coordinate.
 * - Color half reveals the exact matching spot of the underlying cropped photo.
 */
(function () {
  'use strict';

  const RATIOS = {
    '3:4': { id: '3:4', W: 1080, H: 1440, cssAspect: '3 / 4', maxW: '340px' },
    '4:5': { id: '4:5', W: 1080, H: 1350, cssAspect: '4 / 5', maxW: '360px' },
    '1:1': { id: '1:1', W: 1080, H: 1080, cssAspect: '1 / 1', maxW: '380px' },
    '9:16': { id: '9:16', W: 1080, H: 1920, cssAspect: '9 / 16', maxW: '290px' },
    '16:9': { id: '16:9', W: 1920, H: 1080, cssAspect: '16 / 9', maxW: '520px' },
    '4:3': { id: '4:3', W: 1440, H: 1080, cssAspect: '4 / 3', maxW: '460px' }
  };

  const state = {
    ratio: '3:4',
    layout: 'stacked', // 'stacked' | 'side-by-side'
    splitPct: 50,      // 15..85 (% position of split boundary)
    swapped: false,    // false: photo top/left, color bottom/right
    color: '#211DF0',
    shape: 'stars',    // 'stars' | 'starburst' | 'squares' | 'circles' | 'hearts' | 'sparkles' | 'constellation'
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
    stamps: [],     // { nx, ny, shape, size, rot, chainId }
    currentChainId: 1,
    undoStack: [],  // snapshots of stamps length or full arrays
    initialized: false
  };

  let canvasEl = null;
  let cardEl = null;
  let stageEl = null;

  // Offscreen reusable canvases for identical dual-side mask compositing
  const maskCv = document.createElement('canvas');
  const tintedMaskCv = document.createElement('canvas');
  const photoCutCv = document.createElement('canvas');

  // Drawing pointer tracking
  let isDrawing = false;
  let strokeSnapshot = null;
  let lastStampCanvasPos = null;
  let hoverHalfNorm = null; // { nx, ny }

  // Crop modal state
  let cropTemp = { zoom: 1, offsetX: 0, offsetY: 0 };
  let cropDragging = false;
  let cropDragStart = { x: 0, y: 0, ox: 0, oy: 0 };

  function getRatioCfg() {
    return RATIOS[state.ratio] || RATIOS['3:4'];
  }

  function getSplitPct() {
    return Math.max(15, Math.min(85, Math.round(Number(state.splitPct) || 50)));
  }

  function getHalves(W, H) {
    const pct = getSplitPct();
    let firstRect, secondRect;
    if (state.layout === 'side-by-side') {
      const splitX = Math.max(1, Math.min(W - 1, Math.round((W * pct) / 100)));
      firstRect = { x: 0, y: 0, w: splitX, h: H };
      secondRect = { x: splitX, y: 0, w: W - splitX, h: H };
    } else {
      const splitY = Math.max(1, Math.min(H - 1, Math.round((H * pct) / 100)));
      firstRect = { x: 0, y: 0, w: W, h: splitY };
      secondRect = { x: 0, y: splitY, w: W, h: H - splitY };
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

  function traceStarburstPath(ctx, cx, cy, outerR, rotRad) {
    const spikes = 12;
    const innerR = outerR * 0.45;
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

  function traceSquarePath(ctx, cx, cy, r, rotRad) {
    const half = r * 0.78;
    ctx.save();
    ctx.translate(cx, cy);
    if (rotRad) ctx.rotate(rotRad * 0.35);
    ctx.beginPath();
    ctx.rect(-half, -half, half * 2, half * 2);
    ctx.closePath();
    ctx.restore();
  }

  function traceSparklePath(ctx, cx, cy, r, rotRad) {
    const outer = r * 1.05;
    const inner = r * 0.32;
    ctx.save();
    ctx.translate(cx, cy);
    if (rotRad) ctx.rotate(rotRad * 0.4);
    ctx.beginPath();
    ctx.moveTo(0, -outer);
    ctx.quadraticCurveTo(inner * 0.5, -inner * 0.5, outer, 0);
    ctx.quadraticCurveTo(inner * 0.5, inner * 0.5, 0, outer);
    ctx.quadraticCurveTo(-inner * 0.5, inner * 0.5, -outer, 0);
    ctx.quadraticCurveTo(-inner * 0.5, -inner * 0.5, 0, -outer);
    ctx.closePath();
    ctx.restore();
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
    } else if (shape === 'squares') {
      traceSquarePath(ctx, cx, cy, radius, rotRad);
    } else if (shape === 'starburst') {
      traceStarburstPath(ctx, cx, cy, radius * 1.08, rotRad);
    } else if (shape === 'sparkles') {
      traceSparklePath(ctx, cx, cy, radius, rotRad);
    } else {
      // 'stars' & 'constellation' nodes use crisp 5-point star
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
     UNIFIED DUAL-HALF MASK & RENDER PIPELINE
     ============================================================ */
  function buildHalfMask(halfW, halfH, baseScale, limitCount) {
    const count = typeof limitCount === 'number'
      ? Math.max(0, Math.min(state.stamps.length, limitCount))
      : state.stamps.length;

    maskCv.width = halfW;
    maskCv.height = halfH;
    const mctx = maskCv.getContext('2d');
    mctx.clearRect(0, 0, halfW, halfH);
    if (count === 0) return;

    mctx.fillStyle = '#ffffff';
    mctx.strokeStyle = '#ffffff';
    mctx.lineCap = 'round';
    mctx.lineJoin = 'round';

    // Draw constellation connecting lines up to limitCount
    const chains = {};
    for (let i = 0; i < count; i++) {
      const s = state.stamps[i];
      if (s.shape === 'constellation' && s.chainId) {
        if (!chains[s.chainId]) chains[s.chainId] = [];
        chains[s.chainId].push(s);
      }
    }

    Object.keys(chains).forEach(cid => {
      const pts = chains[cid];
      if (pts.length < 2) return;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        mctx.beginPath();
        mctx.lineWidth = Math.max(2.5, Math.min(a.size, b.size) * 0.08 * baseScale);
        mctx.moveTo(a.nx * halfW, a.ny * halfH);
        mctx.lineTo(b.nx * halfW, b.ny * halfH);
        mctx.stroke();
      }
    });

    // Draw cutout shapes onto the unified mask up to limitCount
    for (let i = 0; i < count; i++) {
      const s = state.stamps[i];
      const cx = s.nx * halfW;
      const cy = s.ny * halfH;
      const r = (s.size * 0.65) * baseScale;
      const rot = state.tiltShapes ? (s.rot || 0) : 0;
      traceShape(mctx, s.shape, cx, cy, r, rot);
      mctx.fill();
    }
  }

  function renderToCanvas(targetCanvas, includeWatermark, limitCount, customW, customH) {
    if (!targetCanvas) return;
    const cfg = getRatioCfg();
    const W = customW || cfg.W;
    const H = customH || cfg.H;
    targetCanvas.width = W;
    targetCanvas.height = H;

    const ctx = targetCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    const { photoRect, colorRect } = getHalves(W, H);
    const baseScale = Math.min(W, H) / 1080;

    // Build undistorted stencil mask matched to the Photo Half dimensions
    buildHalfMask(photoRect.w, photoRect.h, baseScale, limitCount);

    // Prepare solid color mask overlay for the Photo Half
    tintedMaskCv.width = photoRect.w;
    tintedMaskCv.height = photoRect.h;
    const tctx = tintedMaskCv.getContext('2d');
    tctx.clearRect(0, 0, photoRect.w, photoRect.h);
    tctx.fillStyle = state.color;
    tctx.fillRect(0, 0, photoRect.w, photoRect.h);
    tctx.globalCompositeOperation = 'destination-in';
    tctx.drawImage(maskCv, 0, 0);
    tctx.globalCompositeOperation = 'source-over';

    // Build matching undistorted stencil mask at the Color Half dimensions (prevents stretching on asymmetric splits)
    if (colorRect.w !== photoRect.w || colorRect.h !== photoRect.h) {
      buildHalfMask(colorRect.w, colorRect.h, baseScale, limitCount);
    }

    // Prepare cropped-photo cutouts for the Color Half
    photoCutCv.width = colorRect.w;
    photoCutCv.height = colorRect.h;
    const pctx = photoCutCv.getContext('2d');
    pctx.clearRect(0, 0, colorRect.w, colorRect.h);
    drawCroppedPhoto(pctx, { x: 0, y: 0, w: colorRect.w, h: colorRect.h }, state.crop);
    pctx.globalCompositeOperation = 'destination-in';
    pctx.drawImage(maskCv, 0, 0);
    pctx.globalCompositeOperation = 'source-over';

    // 1. Render Photo Half (Cropped Photo + Solid Color Cutouts matching mask)
    ctx.save();
    ctx.beginPath();
    ctx.rect(photoRect.x, photoRect.y, photoRect.w, photoRect.h);
    ctx.clip();
    drawCroppedPhoto(ctx, photoRect, state.crop);
    ctx.drawImage(tintedMaskCv, photoRect.x, photoRect.y);
    ctx.restore();

    // 2. Render Color Half (Solid Color + Cropped Photo Cutouts matching exact same mask)
    ctx.save();
    ctx.beginPath();
    ctx.rect(colorRect.x, colorRect.y, colorRect.w, colorRect.h);
    ctx.clip();
    ctx.fillStyle = state.color;
    ctx.fillRect(colorRect.x, colorRect.y, colorRect.w, colorRect.h);
    ctx.drawImage(photoCutCv, colorRect.x, colorRect.y);
    ctx.restore();

    // 3. Fold line crease between halves
    if (state.showFoldLine) {
      const splitX = state.swapped ? colorRect.w : photoRect.w;
      const splitY = state.swapped ? colorRect.h : photoRect.h;
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.lineWidth = Math.max(2, Math.round(W * 0.002));
      ctx.beginPath();
      if (state.layout === 'side-by-side') {
        ctx.moveTo(splitX, 0);
        ctx.lineTo(splitX, H);
      } else {
        ctx.moveTo(0, splitY);
        ctx.lineTo(W, splitY);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (state.layout === 'side-by-side') {
        ctx.moveTo(splitX + 1.5, 0);
        ctx.lineTo(splitX + 1.5, H);
      } else {
        ctx.moveTo(0, splitY + 1.5);
        ctx.lineTo(W, splitY + 1.5);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 4. Mirrored Hover Ghost Preview on BOTH halves (preview only)
    if (!includeWatermark && hoverHalfNorm) {
      const r = (state.size * 0.65) * baseScale;
      ctx.save();
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 5]);

      // Preview on Photo Half
      ctx.save();
      ctx.beginPath();
      ctx.rect(photoRect.x, photoRect.y, photoRect.w, photoRect.h);
      ctx.clip();
      ctx.strokeStyle = state.color;
      traceShape(ctx, state.shape, photoRect.x + hoverHalfNorm.nx * photoRect.w, photoRect.y + hoverHalfNorm.ny * photoRect.h, r, 0);
      ctx.stroke();
      ctx.restore();

      // Preview on Color Half
      ctx.save();
      ctx.beginPath();
      ctx.rect(colorRect.x, colorRect.y, colorRect.w, colorRect.h);
      ctx.clip();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      traceShape(ctx, state.shape, colorRect.x + hoverHalfNorm.nx * colorRect.w, colorRect.y + hoverHalfNorm.ny * colorRect.h, r, 0);
      ctx.stroke();
      ctx.restore();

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
      const pct = getSplitPct();
      const modeLabel = state.layout === 'side-by-side' ? 'side by side' : 'stacked';
      const splitInfo = pct === 50 ? modeLabel : `${modeLabel} ${pct}/${100 - pct}`;
      hintEl.textContent = `draw on either side (mirrored) · ${splitInfo} saves at ${cfg.W} × ${cfg.H}`;
    }

    renderToCanvas(canvasEl, false);
  }

  /* ============================================================
     INTERACTIVE DRAWING & HISTORY
     ============================================================ */
  function canvasPointToHalfNorm(x, y, W, H) {
    const { photoRect, colorRect } = getHalves(W, H);
    if (x >= photoRect.x && x <= photoRect.x + photoRect.w && y >= photoRect.y && y <= photoRect.y + photoRect.h) {
      return {
        nx: Math.max(0, Math.min(1, (x - photoRect.x) / photoRect.w)),
        ny: Math.max(0, Math.min(1, (y - photoRect.y) / photoRect.h))
      };
    }
    if (x >= colorRect.x && x <= colorRect.x + colorRect.w && y >= colorRect.y && y <= colorRect.y + colorRect.h) {
      return {
        nx: Math.max(0, Math.min(1, (x - colorRect.x) / colorRect.w)),
        ny: Math.max(0, Math.min(1, (y - colorRect.y) / colorRect.h))
      };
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
    const norm = canvasPointToHalfNorm(x, y, cfg.W, cfg.H);
    if (!norm) return false;

    const rot = (Math.random() - 0.5) * 0.72;
    state.stamps.push({
      nx: norm.nx,
      ny: norm.ny,
      shape: state.shape,
      size: state.size,
      rot,
      chainId: state.shape === 'constellation' ? state.currentChainId : null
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
    state.currentChainId++;
    render();
    if (window.toast) window.toast('cut out cleared!');
  }

  function sprinkle() {
    const cfg = getRatioCfg();
    const { photoRect } = getHalves(cfg.W, cfg.H);
    const prevLen = state.stamps.length;

    if (state.shape === 'constellation') {
      // Spawn 3 organic 4-to-5 star constellations
      const clusters = 3;
      for (let c = 0; c < clusters; c++) {
        state.currentChainId++;
        const cid = state.currentChainId;
        const nodes = 4 + Math.floor(Math.random() * 2);
        let cx = 0.16 + Math.random() * 0.68;
        let cy = 0.16 + Math.random() * 0.68;

        for (let n = 0; n < nodes; n++) {
          state.stamps.push({
            nx: Math.max(0.06, Math.min(0.94, cx)),
            ny: Math.max(0.08, Math.min(0.92, cy)),
            shape: 'constellation',
            size: Math.min(state.size, 46),
            rot: (Math.random() - 0.5) * 0.6,
            chainId: cid
          });
          const angle = Math.random() * Math.PI * 2;
          const stepX = 0.12 + Math.random() * 0.14;
          const stepY = 0.12 + Math.random() * 0.16;
          cx += Math.cos(angle) * stepX;
          cy += Math.sin(angle) * stepY;
        }
      }
      state.currentChainId++;
    } else {
      const count = 9;
      const minDist = Math.max(38, state.size * 1.18);
      let placed = 0;
      let attempts = 0;

      while (placed < count && attempts < 140) {
        attempts++;
        const nx = 0.07 + Math.random() * 0.86;
        const ny = 0.08 + Math.random() * 0.84;
        const px = nx * photoRect.w;
        const py = ny * photoRect.h;

        let tooClose = false;
        for (let i = 0; i < state.stamps.length; i++) {
          const ex = state.stamps[i];
          const dist = Math.hypot(px - ex.nx * photoRect.w, py - ex.ny * photoRect.h);
          if (dist < minDist) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        state.stamps.push({
          nx,
          ny,
          shape: state.shape,
          size: state.size,
          rot: (Math.random() - 0.5) * 0.8,
          chainId: null
        });
        placed++;
      }
    }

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
    pw = Math.max(40, Math.round(pw));
    ph = Math.max(40, Math.round(ph));

    vp.style.width = pw + 'px';
    vp.style.height = ph + 'px';
    c.width = pw;
    c.height = ph;

    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, pw, ph);
    drawCroppedPhoto(ctx, { x: 0, y: 0, w: pw, h: ph }, cropTemp);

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
     EXPORT, GIF ENCODER & TIMELAPSE VIDEO RECORDER
     ============================================================ */
  const SPEED_CONFIGS = {
    fast: { stepMs: 90, introMs: 250, holdMs: 1100 },
    normal: { stepMs: 170, introMs: 350, holdMs: 1400 },
    slow: { stepMs: 280, introMs: 450, holdMs: 1700 }
  };

  let exportSpeed = 'normal';
  let previewAnimId = null;
  let isExportingMedia = false;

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
    if (window.toast) window.toast('cut out saved to downloads!');
  }

  function addToZine() {
    const cv = generateExportCanvas();
    const dataUrl = cv.toDataURL('image/png');
    if (window.ZinePhotoEditor && window.ZinePhotoEditor.openSendToZineModal) {
      window.ZinePhotoEditor.openSendToZineModal(dataUrl, 'cut out collage', 'cut out added to zine!');
    } else if (window.ZinePhotoEditor && window.ZinePhotoEditor.insertImageToActiveCanvas) {
      window.ZinePhotoEditor.insertImageToActiveCanvas(dataUrl, 'cut out added to zine canvas!');
    }
  }

  function buildTimelineCounts() {
    const total = state.stamps.length;
    if (total === 0) return [0];

    const maxSteps = 55;
    const stride = Math.max(1, Math.ceil(total / maxSteps));
    const counts = [0];
    for (let k = stride; k < total; k += stride) {
      counts.push(k);
    }
    counts.push(total);
    return counts;
  }

  function getPreviewSize() {
    const cfg = getRatioCfg();
    const maxDim = 420;
    const scale = Math.min(maxDim / cfg.W, maxDim / cfg.H);
    return {
      w: Math.max(2, Math.round((cfg.W * scale) / 2) * 2),
      h: Math.max(2, Math.round((cfg.H * scale) / 2) * 2)
    };
  }

  function setExportProgress(visible, pct, statusText) {
    const wrap = document.getElementById('co-export-progress-wrap');
    const fill = document.getElementById('co-export-progress-fill');
    const lbl = document.getElementById('co-export-status');
    if (wrap) wrap.classList.toggle('hidden', !visible);
    if (fill) fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (lbl && statusText) lbl.textContent = statusText;
  }

  function setExportButtonsDisabled(disabled) {
    ['btn-co-export-png', 'btn-co-export-gif', 'btn-co-export-video', 'btn-co-export-close'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = disabled;
    });
  }

  function startExportPreviewLoop() {
    stopExportPreviewLoop();
    const modal = document.getElementById('cutout-export-modal');
    const previewCv = document.getElementById('co-export-preview-canvas');
    if (!modal || !previewCv || modal.classList.contains('hidden')) return;

    const counts = buildTimelineCounts();
    const { w, h } = getPreviewSize();
    const cfgSpd = SPEED_CONFIGS[exportSpeed] || SPEED_CONFIGS.normal;

    if (counts.length <= 1) {
      renderToCanvas(previewCv, true, 0, w, h);
      return;
    }

    const revealMs = (counts.length - 1) * cfgSpd.stepMs;
    const totalLoopMs = cfgSpd.introMs + revealMs + cfgSpd.holdMs;
    const startTime = performance.now();
    let lastDrawnIdx = -1;

    function tick(now) {
      if (modal.classList.contains('hidden')) {
        previewAnimId = null;
        return;
      }
      const elapsed = (now - startTime) % totalLoopMs;
      let stepIdx = 0;
      if (elapsed < cfgSpd.introMs) {
        stepIdx = 0;
      } else if (elapsed < cfgSpd.introMs + revealMs) {
        stepIdx = 1 + Math.min(counts.length - 2, Math.floor((elapsed - cfgSpd.introMs) / cfgSpd.stepMs));
      } else {
        stepIdx = counts.length - 1;
      }

      if (stepIdx !== lastDrawnIdx) {
        lastDrawnIdx = stepIdx;
        renderToCanvas(previewCv, true, counts[stepIdx], w, h);
      }
      previewAnimId = requestAnimationFrame(tick);
    }

    previewAnimId = requestAnimationFrame(tick);
  }

  function stopExportPreviewLoop() {
    if (previewAnimId !== null) {
      cancelAnimationFrame(previewAnimId);
      previewAnimId = null;
    }
  }

  function openExportModal() {
    const modal = document.getElementById('cutout-export-modal');
    if (!modal) {
      exportPNG();
      return;
    }
    const sub = document.getElementById('co-export-sub');
    if (sub) {
      sub.textContent = state.stamps.length > 0
        ? `animating ${state.stamps.length} cutout shape${state.stamps.length > 1 ? 's' : ''} from start to finish`
        : 'add shapes on canvas for animated video / gif, or save static png';
    }
    setExportProgress(false, 0, '');
    setExportButtonsDisabled(false);
    modal.classList.remove('hidden');
    startExportPreviewLoop();
  }

  function closeExportModal() {
    if (isExportingMedia) return;
    stopExportPreviewLoop();
    const modal = document.getElementById('cutout-export-modal');
    if (modal) modal.classList.add('hidden');
  }

  /* ---- Pure-JS Animated GIF89a Encoder (Median-Cut 256 Colors + LZW) ---- */
  function buildMedianCutPalette(rgbaData) {
    const hist = new Uint32Array(32768);
    const totalPx = rgbaData.length >> 2;
    const step = totalPx > 120000 ? 2 : 1;
    for (let i = 0; i < rgbaData.length; i += 4 * step) {
      const r5 = rgbaData[i] >> 3;
      const g5 = rgbaData[i + 1] >> 3;
      const b5 = rgbaData[i + 2] >> 3;
      hist[(r5 << 10) | (g5 << 5) | b5]++;
    }

    const bins = [];
    for (let idx = 0; idx < 32768; idx++) {
      if (hist[idx] > 0) {
        bins.push({
          idx,
          r: (idx >> 10) & 31,
          g: (idx >> 5) & 31,
          b: idx & 31,
          count: hist[idx]
        });
      }
    }

    if (bins.length === 0) {
      bins.push({ idx: 0, r: 0, g: 0, b: 0, count: 1 });
    }

    function boxStats(box) {
      let minR = 31, maxR = 0, minG = 31, maxG = 0, minB = 31, maxB = 0, pop = 0;
      for (let i = 0; i < box.length; i++) {
        const p = box[i];
        if (p.r < minR) minR = p.r;
        if (p.r > maxR) maxR = p.r;
        if (p.g < minG) minG = p.g;
        if (p.g > maxG) maxG = p.g;
        if (p.b < minB) minB = p.b;
        if (p.b > maxB) maxB = p.b;
        pop += p.count;
      }
      return {
        box,
        pop,
        rSpan: maxR - minR,
        gSpan: maxG - minG,
        bSpan: maxB - minB
      };
    }

    const boxes = [boxStats(bins)];
    while (boxes.length < 256) {
      let bestIdx = -1;
      let bestScore = -1;
      for (let i = 0; i < boxes.length; i++) {
        const st = boxes[i];
        if (st.box.length < 2) continue;
        const maxSpan = Math.max(st.rSpan, st.gSpan, st.bSpan);
        if (maxSpan === 0) continue;
        const score = maxSpan * st.pop;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;

      const target = boxes.splice(bestIdx, 1)[0];
      const ch = target.rSpan >= target.gSpan && target.rSpan >= target.bSpan
        ? 'r'
        : (target.gSpan >= target.bSpan ? 'g' : 'b');

      target.box.sort((a, b) => a[ch] - b[ch]);
      let halfPop = target.pop / 2;
      let acc = 0;
      let split = 1;
      for (let i = 0; i < target.box.length - 1; i++) {
        acc += target.box[i].count;
        if (acc >= halfPop) {
          split = i + 1;
          break;
        }
      }
      boxes.push(boxStats(target.box.slice(0, split)));
      boxes.push(boxStats(target.box.slice(split)));
    }

    const palette = new Uint8Array(256 * 3);
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i].box;
      let sr = 0, sg = 0, sb = 0, sc = 0;
      for (let j = 0; j < box.length; j++) {
        const p = box[j];
        sr += ((p.r << 3) | (p.r >> 2)) * p.count;
        sg += ((p.g << 3) | (p.g >> 2)) * p.count;
        sb += ((p.b << 3) | (p.b >> 2)) * p.count;
        sc += p.count;
      }
      palette[i * 3] = Math.round(sr / sc);
      palette[i * 3 + 1] = Math.round(sg / sc);
      palette[i * 3 + 2] = Math.round(sb / sc);
    }

    const lut = new Uint8Array(32768);
    lut.fill(255);
    for (let i = 0; i < bins.length; i++) {
      const p = bins[i];
      const pr = (p.r << 3) | (p.r >> 2);
      const pg = (p.g << 3) | (p.g >> 2);
      const pb = (p.b << 3) | (p.b >> 2);
      let bestP = 0;
      let bestD = Infinity;
      for (let c = 0; c < boxes.length; c++) {
        const dr = pr - palette[c * 3];
        const dg = pg - palette[c * 3 + 1];
        const db = pb - palette[c * 3 + 2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) {
          bestD = d;
          bestP = c;
        }
      }
      lut[p.idx] = bestP;
    }

    return { palette, lut, colorCount: boxes.length };
  }

  function mapFrameToIndexed(rgbaData, palObj) {
    const len = rgbaData.length >> 2;
    const out = new Uint8Array(len);
    const { lut, palette, colorCount } = palObj;

    for (let i = 0, px = 0; i < rgbaData.length; i += 4, px++) {
      const key = ((rgbaData[i] >> 3) << 10) | ((rgbaData[i + 1] >> 3) << 5) | (rgbaData[i + 2] >> 3);
      let idx = lut[key];
      if (idx === 255 && colorCount < 256) {
        const r = rgbaData[i], g = rgbaData[i + 1], b = rgbaData[i + 2];
        let bestP = 0, bestD = Infinity;
        for (let c = 0; c < colorCount; c++) {
          const dr = r - palette[c * 3];
          const dg = g - palette[c * 3 + 1];
          const db = b - palette[c * 3 + 2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestD) { bestD = d; bestP = c; }
        }
        lut[key] = bestP;
        idx = bestP;
      }
      out[px] = idx;
    }
    return out;
  }

  function lzwCompressFrame(indexedPixels, minCodeSize) {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    const bytes = [];
    let curByte = 0;
    let curBits = 0;

    function writeBits(code, width) {
      curByte |= (code << curBits);
      curBits += width;
      while (curBits >= 8) {
        bytes.push(curByte & 0xff);
        curByte >>= 8;
        curBits -= 8;
      }
    }

    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    let dict = new Map();

    writeBits(clearCode, codeSize);
    let prefix = indexedPixels[0];

    for (let i = 1; i < indexedPixels.length; i++) {
      const k = indexedPixels[i];
      const key = (prefix << 8) | k;
      const match = dict.get(key);
      if (match !== undefined) {
        prefix = match;
      } else {
        writeBits(prefix, codeSize);
        if (nextCode < 4096) {
          dict.set(key, nextCode);
          if (nextCode === (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
          nextCode++;
        } else {
          writeBits(clearCode, codeSize);
          dict.clear();
          codeSize = minCodeSize + 1;
          nextCode = eoiCode + 1;
        }
        prefix = k;
      }
    }

    writeBits(prefix, codeSize);
    writeBits(eoiCode, codeSize);
    if (curBits > 0) bytes.push(curByte & 0xff);
    return new Uint8Array(bytes);
  }

  function encodeGIFBlob(frames, width, height) {
    const out = [];
    const pushStr = s => { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i)); };
    const push16 = v => { out.push(v & 0xff, (v >> 8) & 0xff); };

    // Build global palette from final frame so all cutout photo/color pixels are well-represented
    const palObj = buildMedianCutPalette(frames[frames.length - 1].rgba);

    // Header + Logical Screen Descriptor
    pushStr('GIF89a');
    push16(width);
    push16(height);
    out.push(0xF7, 0x00, 0x00); // Global color table (256 entries)

    for (let i = 0; i < palObj.palette.length; i++) {
      out.push(palObj.palette[i]);
    }

    // Netscape 2.0 Infinite Loop Application Extension
    out.push(0x21, 0xFF, 0x0B);
    pushStr('NETSCAPE2.0');
    out.push(0x03, 0x01, 0x00, 0x00, 0x00);

    for (let f = 0; f < frames.length; f++) {
      const fr = frames[f];
      // Graphic Control Extension
      out.push(0x21, 0xF9, 0x04, 0x04);
      push16(fr.delayCs);
      out.push(0x00, 0x00);

      // Image Descriptor
      out.push(0x2C);
      push16(0);
      push16(0);
      push16(width);
      push16(height);
      out.push(0x00);

      // LZW Image Data
      const minCodeSize = 8;
      out.push(minCodeSize);
      const indexed = mapFrameToIndexed(fr.rgba, palObj);
      const lzw = lzwCompressFrame(indexed, minCodeSize);
      for (let pos = 0; pos < lzw.length; pos += 255) {
        const chunkLen = Math.min(255, lzw.length - pos);
        out.push(chunkLen);
        for (let j = 0; j < chunkLen; j++) {
          out.push(lzw[pos + j]);
        }
      }
      out.push(0x00); // Block terminator
    }

    out.push(0x3B); // GIF Trailer
    return new Blob([new Uint8Array(out)], { type: 'image/gif' });
  }

  async function exportGIF() {
    if (isExportingMedia) return;
    if (state.stamps.length === 0) {
      if (window.toast) window.toast('add some cutout shapes first before exporting GIF!');
      return;
    }

    isExportingMedia = true;
    setExportButtonsDisabled(true);
    setExportProgress(true, 5, 'preparing GIF frames...');

    try {
      const counts = buildTimelineCounts();
      const cfgSpd = SPEED_CONFIGS[exportSpeed] || SPEED_CONFIGS.normal;
      const { w, h } = getPreviewSize();
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const octx = off.getContext('2d', { willReadFrequently: true });

      const frames = [];
      for (let i = 0; i < counts.length; i++) {
        renderToCanvas(off, true, counts[i], w, h);
        const rgba = octx.getImageData(0, 0, w, h).data;
        let delayCs = Math.round(cfgSpd.stepMs / 10);
        if (i === 0) delayCs = Math.round(cfgSpd.introMs / 10);
        if (i === counts.length - 1) delayCs = Math.round(cfgSpd.holdMs / 10);
        frames.push({ rgba: new Uint8ClampedArray(rgba), delayCs });

        const pct = 10 + Math.round(((i + 1) / counts.length) * 55);
        setExportProgress(true, pct, `capturing frame ${i + 1} / ${counts.length}...`);
        await new Promise(r => setTimeout(r, 0));
      }

      setExportProgress(true, 75, 'encoding animated GIF...');
      await new Promise(r => setTimeout(r, 15));

      const blob = encodeGIFBlob(frames, w, h);
      setExportProgress(true, 100, 'GIF ready!');

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = 'cut-out-' + state.ratio.replace(':', 'x') + '-' + Date.now() + '.gif';
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      if (window.toast) window.toast('animated GIF saved to downloads!');
    } catch (err) {
      console.error('GIF export failed:', err);
      if (window.toast) window.toast('failed to export GIF');
    } finally {
      isExportingMedia = false;
      setExportButtonsDisabled(false);
      setTimeout(() => setExportProgress(false, 0, ''), 900);
    }
  }

  function pickSupportedVideoMime() {
    if (typeof MediaRecorder === 'undefined') return null;
    const candidates = [
      { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
      { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
      { mime: 'video/mp4', ext: 'mp4' },
      { mime: 'video/webm;codecs=vp9', ext: 'webm' },
      { mime: 'video/webm;codecs=vp8', ext: 'webm' },
      { mime: 'video/webm', ext: 'webm' }
    ];
    for (let i = 0; i < candidates.length; i++) {
      if (!MediaRecorder.isTypeSupported || MediaRecorder.isTypeSupported(candidates[i].mime)) {
        return candidates[i];
      }
    }
    return { mime: '', ext: 'webm' };
  }

  async function exportVideo() {
    if (isExportingMedia) return;
    if (state.stamps.length === 0) {
      if (window.toast) window.toast('add some cutout shapes first before exporting video!');
      return;
    }

    const mimeInfo = pickSupportedVideoMime();
    if (!mimeInfo || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
      if (window.toast) window.toast('video recording not supported in this browser — exporting GIF instead');
      return exportGIF();
    }

    isExportingMedia = true;
    setExportButtonsDisabled(true);
    setExportProgress(true, 2, 'starting video recording...');

    try {
      const cfg = getRatioCfg();
      const recCv = document.createElement('canvas');
      recCv.width = cfg.W;
      recCv.height = cfg.H;

      const counts = buildTimelineCounts();
      const cfgSpd = SPEED_CONFIGS[exportSpeed] || SPEED_CONFIGS.normal;
      const revealMs = Math.max(1, (counts.length - 1) * cfgSpd.stepMs);
      const totalMs = cfgSpd.introMs + revealMs + cfgSpd.holdMs;

      // Render initial frame before starting captureStream
      renderToCanvas(recCv, true, counts[0]);

      const stream = recCv.captureStream(30);
      const options = mimeInfo.mime ? { mimeType: mimeInfo.mime, videoBitsPerSecond: 8000000 } : { videoBitsPerSecond: 8000000 };
      const recorder = new MediaRecorder(stream, options);
      const chunks = [];

      recorder.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const stoppedPromise = new Promise((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = ev => reject(ev.error || new Error('MediaRecorder error'));
      });

      recorder.start(100);
      const startTime = performance.now();
      let lastIdx = -1;

      await new Promise(resolveLoop => {
        function frameLoop(now) {
          const elapsed = now - startTime;
          let stepIdx = 0;
          if (elapsed < cfgSpd.introMs) {
            stepIdx = 0;
          } else if (elapsed < cfgSpd.introMs + revealMs) {
            stepIdx = 1 + Math.min(counts.length - 2, Math.floor((elapsed - cfgSpd.introMs) / cfgSpd.stepMs));
          } else {
            stepIdx = counts.length - 1;
          }

          if (stepIdx !== lastIdx) {
            lastIdx = stepIdx;
            renderToCanvas(recCv, true, counts[stepIdx]);
          } else {
            // Keep offscreen canvas stream dirty so intro & end-hold durations record accurately
            const rctx = recCv.getContext('2d');
            rctx.drawImage(recCv, 0, 0, 1, 1, 0, 0, 1, 1);
            const track = stream.getVideoTracks()[0];
            if (track && typeof track.requestFrame === 'function') {
              track.requestFrame();
            }
          }

          const pct = Math.min(98, Math.round((elapsed / totalMs) * 100));
          setExportProgress(true, pct, `recording timelapse... ${pct}%`);

          if (elapsed >= totalMs) {
            resolveLoop();
          } else {
            requestAnimationFrame(frameLoop);
          }
        }
        requestAnimationFrame(frameLoop);
      });

      recorder.stop();
      await stoppedPromise;

      const blobType = mimeInfo.mime || 'video/webm';
      const blob = new Blob(chunks, { type: blobType });
      setExportProgress(true, 100, 'video ready!');

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = 'cut-out-' + state.ratio.replace(':', 'x') + '-' + Date.now() + '.' + mimeInfo.ext;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      if (window.toast) window.toast(`timelapse video (.${mimeInfo.ext}) saved to downloads!`);
    } catch (err) {
      console.error('Video export failed:', err);
      if (window.toast) window.toast('video recording failed — try export gif');
    } finally {
      isExportingMedia = false;
      setExportButtonsDisabled(false);
      setTimeout(() => setExportProgress(false, 0, ''), 900);
    }
  }

  /* ============================================================
     UI EVENT BINDINGS
     ============================================================ */
  function bindEvents() {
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
    document.getElementById('btn-cutout-swap')?.addEventListener('click', () => {
      state.swapped = !state.swapped;
      render();
    });

    // Split ratio slider & presets
    const splitSlider = document.getElementById('co-range-split');
    const splitVal = document.getElementById('val-co-split');
    const splitPresetBtns = document.querySelectorAll('#co-split-presets [data-co-split]');

    function applySplitPct(val) {
      const clamped = Math.max(15, Math.min(85, Math.round(Number(val) || 50)));
      state.splitPct = clamped;
      if (splitSlider) splitSlider.value = String(clamped);
      if (splitVal) splitVal.textContent = `${clamped}% / ${100 - clamped}%`;
      splitPresetBtns.forEach(b => {
        b.classList.toggle('active', Number(b.dataset.coSplit) === clamped);
      });
      render();
    }

    splitSlider?.addEventListener('input', e => {
      applySplitPct(e.target.value);
    });

    splitPresetBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        applySplitPct(btn.dataset.coSplit);
      });
    });

    // Play actions (sprinkle, undo, restart, export modal)
    document.getElementById('btn-cutout-sprinkle')?.addEventListener('click', sprinkle);
    document.getElementById('btn-cutout-undo')?.addEventListener('click', undo);
    document.getElementById('btn-cutout-restart')?.addEventListener('click', restart);
    document.getElementById('btn-cutout-open-export')?.addEventListener('click', openExportModal);

    // Export modal bindings
    document.getElementById('btn-co-export-close')?.addEventListener('click', closeExportModal);
    document.getElementById('btn-co-export-png')?.addEventListener('click', () => {
      exportPNG();
    });
    document.getElementById('btn-co-export-gif')?.addEventListener('click', exportGIF);
    document.getElementById('btn-co-export-video')?.addEventListener('click', exportVideo);
    document.getElementById('btn-co-add-zine')?.addEventListener('click', () => {
      closeExportModal();
      addToZine();
    });

    document.querySelectorAll('#co-speed-switcher [data-co-speed]').forEach(btn => {
      btn.addEventListener('click', () => {
        exportSpeed = btn.dataset.coSpeed || 'normal';
        document.querySelectorAll('#co-speed-switcher [data-co-speed]').forEach(b => {
          b.classList.toggle('active', b === btn);
        });
        startExportPreviewLoop();
      });
    });

    const exportModalEl = document.getElementById('cutout-export-modal');
    if (exportModalEl) {
      exportModalEl.addEventListener('click', e => {
        if (e.target === exportModalEl) closeExportModal();
      });
    }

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

    // Shape chips & constellation bar
    const shapeChips = document.querySelectorAll('#co-shape-chips [data-co-shape]');
    const shapeLbl = document.getElementById('text-co-shape');
    const constellationBar = document.getElementById('co-constellation-bar');
    shapeChips.forEach(chip => {
      chip.addEventListener('click', () => {
        state.shape = chip.dataset.coShape;
        if (state.shape === 'constellation') {
          state.currentChainId++;
        }
        shapeChips.forEach(c => c.classList.toggle('active', c === chip));
        if (shapeLbl) shapeLbl.textContent = state.shape;
        if (constellationBar) {
          constellationBar.classList.toggle('hidden', state.shape !== 'constellation');
        }
        render();
      });
    });

    document.getElementById('btn-co-new-chain')?.addEventListener('click', () => {
      state.currentChainId++;
      if (window.toast) window.toast('new constellation line started');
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

    // Interactive Canvas Drawing (Click & Drag on either side -> mirrors on both!)
    if (canvasEl) {
      canvasEl.addEventListener('dblclick', () => {
        if (state.shape === 'constellation') {
          state.currentChainId++;
        }
      });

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
        const cfg = getRatioCfg();
        hoverHalfNorm = canvasPointToHalfNorm(pt.x, pt.y, cfg.W, cfg.H);

        // In constellation mode, drag doesn't spam points — click places vertices cleanly
        if (isDrawing && state.shape !== 'constellation') {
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
        hoverHalfNorm = null;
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
    exportGIF,
    exportVideo,
    openExportModal,
    closeExportModal,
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

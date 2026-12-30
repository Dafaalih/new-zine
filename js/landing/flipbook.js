(function() {
  'use strict';

  /* ============================================================
     3D INTERACTIVE FLIPBOOK PREVIEW MODULE — flipbook.js
     Buttery Smooth 3D Page Flip, Zero Layout Shifts, No Emojis
     ============================================================ */

  const SHEET = { W: 1748, H: 1240, FW: 437, FH: 620 };

  // Page frames matching standard 8-page mini-zine reading order
  const ZINE8_ORDER = [
    { page: 1, label: 'Front Cover', col: 1, row: 1 },
    { page: 2, label: 'Page 2', col: 2, row: 1 },
    { page: 3, label: 'Page 3', col: 3, row: 1 },
    { page: 4, label: 'Page 4', col: 3, row: 0 },
    { page: 5, label: 'Page 5', col: 2, row: 0 },
    { page: 6, label: 'Page 6', col: 1, row: 0 },
    { page: 7, label: 'Page 7', col: 0, row: 0 },
    { page: 8, label: 'Back Cover', col: 0, row: 1 }
  ];

  /* SVG Icons (Strictly no emojis) */
  const ICONS = {
    view3D: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
    viewFlat: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="12" y1="4" x2="12" y2="20"/></svg>',
    soundOn: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
    soundOff: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>',
    export: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    arrowLeft: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
    arrowRight: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>'
  };

  let modalEl = null;
  let pageImages = []; // Array of { num, label, dataUrl } in reading order (0 to 7)
  let currentSpread = 0; // 0: Cover, 1: Spread 2-3, 2: Centerfold 4-5, 3: Spread 6-7, 4: Back Cover
  const totalSpreads = 5;
  let soundEnabled = true;
  let is3DAngled = true;
  let autoPlayTimer = null;
  let isAnimating = false;

  /* ============================================================
     PROCEDURAL REALISTIC PAPER FLIP SOUND (Web Audio API)
     ============================================================ */
  // desir kertas yang naik lalu turun, tanpa bunyi saat mendarat
  function paperSwish(ctx) {
    const sr = ctx.sampleRate, dur = 0.95, buf = ctx.createBuffer(1, Math.floor(sr * dur), sr), d = buf.getChannelData(0);
    let low = 0, grain = 1;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, w = Math.random() * 2 - 1;
      if (i % 220 === 0) grain = 0.55 + Math.random() * 0.75;              // gemerisik serat
      low += 0.12 * (w - low);
      const swish = t < 0.75 ? Math.pow(Math.sin(Math.PI * t / 0.75), 1.6) : 0;
      d[i] = (w - low) * swish * (0.8 + grain * 0.2) * 0.045;
    }
    const src = ctx.createBufferSource(); src.buffer = buf;
    src.playbackRate.value = 0.94 + Math.random() * 0.12;                  // tiap halaman sedikit beda
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
    src.connect(lp); lp.connect(ctx.destination); src.start();
  }

  function playPaperSound() {
    if (!soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!window.__zineAudioCtx) window.__zineAudioCtx = new AudioCtx();
      const ctx = window.__zineAudioCtx;
      if (ctx.state === 'suspended') ctx.resume();

      paperSwish(ctx);
    } catch (e) { /* audio muted or unsupported */ }
  }

  /* ============================================================
     ACCURATE FULL-RES PAGE EXTRACTION
     Ensures every page is sliced properly and rendered upright
     ============================================================ */
  function extractPages() {
    const pages = [];
    const fmt = window.ZineApp?.getFormat?.() || 'zine8';
    const sheetCanvas = window.ZineApp?.getSheetCanvas?.();
    const allPages = window.ZineApp?.getPages?.() || [];

    if (fmt === 'zine8' && sheetCanvas) {
      // 1. SAVE CANVAS VIEWPORT AND DIMENSIONS
      const prevVpt = sheetCanvas.viewportTransform ? sheetCanvas.viewportTransform.slice() : [1, 0, 0, 1, 0, 0];
      const prevW = sheetCanvas.getWidth();
      const prevH = sheetCanvas.getHeight();

      // 2. DISCARD ACTIVE SELECTION
      const activeObj = sheetCanvas.getActiveObject();
      if (activeObj) sheetCanvas.discardActiveObject();

      // 3. HIDE HELPER LABELS & BADGES
      const hiddenObjs = [];
      sheetCanvas.getObjects().forEach(o => {
        if (o.name && (o.name.startsWith('label-') || o.name.startsWith('badge-'))) {
          if (o.visible) {
            o.visible = false;
            hiddenObjs.push(o);
          }
        }
      });

      // 4. RESET TO 1:1 BASE DIMENSIONS
      sheetCanvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
      sheetCanvas.setDimensions({ width: SHEET.W, height: SHEET.H });
      sheetCanvas.renderAll();

      // Render clean full-res sheet
      const renderedSheet = sheetCanvas.toCanvasElement(3);

      // 5. RESTORE CANVAS STATE IMMEDIATELY
      hiddenObjs.forEach(o => { o.visible = true; });
      if (activeObj) sheetCanvas.setActiveObject(activeObj);
      sheetCanvas.setViewportTransform(prevVpt);
      sheetCanvas.setDimensions({ width: prevW, height: prevH });
      sheetCanvas.renderAll();

      // 6. SLICE EACH OF THE 8 PAGES
      const fw = SHEET.FW; // 437
      const fh = SHEET.FH; // 620
      const scaleX = renderedSheet.width / SHEET.W;
      const scaleY = renderedSheet.height / SHEET.H;

      ZINE8_ORDER.forEach((item, idx) => {
        const cv = document.createElement('canvas');
        cv.width = fw * 3;
        cv.height = fh * 3;
        const ctx = cv.getContext('2d');
        ctx.scale(3, 3);

        // Pure white background
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, fw, fh);

        const sx = item.col * SHEET.FW * scaleX;
        const sy = item.row * SHEET.FH * scaleY;
        const sw = fw * scaleX;
        const sh = fh * scaleY;

        // baris atas lembar cetak posisinya terbalik (karena dilipat), tegakkan di flipbook
        if (item.row === 0) {
          ctx.translate(fw, fh);
          ctx.rotate(Math.PI);
        }

        // Draw page slice with accurate pixel coordinates
        ctx.drawImage(renderedSheet, sx, sy, sw, sh, 0, 0, fw, fh);

        pages.push({
          num: idx + 1,
          label: item.label,
          dataUrl: cv.toDataURL('image/jpeg', 0.95)
        });
      });
    } else {
      allPages.forEach((p, idx) => {
        if (!p.canvas) return;
        const prevVpt = p.canvas.viewportTransform ? p.canvas.viewportTransform.slice() : [1, 0, 0, 1, 0, 0];
        const prevW = p.canvas.getWidth();
        const prevH = p.canvas.getHeight();
        const baseW = window.ZineApp?.getState?.()?.pageW || p.canvas.width || 495;
        const baseH = window.ZineApp?.getState?.()?.pageH || p.canvas.height || 700;

        p.canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
        p.canvas.setDimensions({ width: baseW, height: baseH });
        p.canvas.renderAll();

        const dataUrl = p.canvas.toDataURL({ format: 'jpeg', quality: 0.95, multiplier: 2 });

        p.canvas.setViewportTransform(prevVpt);
        p.canvas.setDimensions({ width: prevW, height: prevH });
        p.canvas.renderAll();

        pages.push({
          num: idx + 1,
          label: idx === 0 ? 'Front Cover' : (idx === allPages.length - 1 ? 'Back Cover' : 'Page ' + (idx + 1)),
          dataUrl: dataUrl
        });
      });
    }

    return pages;
  }

  /* ============================================================
     SPREAD DATA GETTER
     ============================================================ */
  function getSpreadPages(spreadIdx) {
    if (!pageImages.length) return { left: null, right: null };

    if (spreadIdx === 0) {
      // Cover (Front cover on right, inside book base on left)
      return { left: null, right: pageImages[0] };
    } else if (spreadIdx === totalSpreads - 1) {
      // Back Cover (Back cover on left, inside book base on right)
      return { left: pageImages[pageImages.length - 1], right: null };
    } else {
      // Open Spreads:
      // Spread 1 -> P2, P3
      // Spread 2 -> P4, P5 (Centerfold)
      // Spread 3 -> P6, P7
      const leftIdx = (spreadIdx - 1) * 2 + 1;
      const rightIdx = leftIdx + 1;
      return {
        left: pageImages[leftIdx] || null,
        right: pageImages[rightIdx] || null,
        isCenterfold: (spreadIdx === 2)
      };
    }
  }

  /* ============================================================
     BUILD MODAL DOM
     ============================================================ */
  function createModal() {
    if (modalEl) return;

    modalEl = document.createElement('div');
    modalEl.id = 'flipbookOverlay';
    modalEl.className = 'flipbook-overlay hidden';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    modalEl.setAttribute('aria-label', '3D Zine Flipbook');

    modalEl.innerHTML = `
      <div class="flipbook-container">
        <!-- Top Navigation Bar -->
        <header class="flipbook-header">
          <div class="fb-head-left">
            <span class="fb-badge">3D Flipbook</span>
            <span class="fb-zine-title" id="fbZineTitle">8-Page Folded Mini Zine</span>
            <span class="fb-pages-indicator" id="fbPagesIndicator">8 Pages</span>
          </div>

          <div class="fb-head-right">
            <button type="button" class="fb-tool-btn ${is3DAngled ? 'active' : ''}" id="fbViewToggle" title="Toggle 3D View vs Flat View">
              <span class="fb-icon-wrap" id="fbViewIcon">${is3DAngled ? ICONS.view3D : ICONS.viewFlat}</span>
              <span class="fb-tool-label" id="fbViewLabel">${is3DAngled ? '3D view' : 'flat view'}</span>
            </button>
            <button type="button" class="fb-tool-btn ${soundEnabled ? 'active' : ''}" id="fbSoundToggle" title="Toggle sound effects">
              <span class="fb-icon-wrap" id="fbSoundIcon">${soundEnabled ? ICONS.soundOn : ICONS.soundOff}</span>
              <span class="fb-tool-label">sound</span>
            </button>
            <button type="button" class="fb-tool-btn" id="fbAutoToggle" title="Auto-flip pages">
              <span class="fb-icon-wrap" id="fbAutoIcon">${ICONS.play}</span>
              <span class="fb-tool-label">auto</span>
            </button>
            <button type="button" class="fb-tool-btn" id="fbPhotoBtn" title="Simpan tampilan buku sebagai foto" aria-haspopup="true" aria-expanded="false">
              <span class="fb-icon-wrap">${ICONS.export}</span>
              <span class="fb-tool-label">save photos</span>
            </button>
            <button type="button" class="fb-tool-btn" id="fbVideoBtn" title="Simpan preview 3D sebagai video">
              <span class="fb-icon-wrap">${ICONS.export}</span>
              <span class="fb-tool-label" id="fbVideoLabel">export video</span>
            </button>
            <button type="button" class="fb-close-btn" id="fbCloseBtn" aria-label="Close flipbook">
              ${ICONS.close}
            </button>
          </div>
        </header>

        <!-- Main Viewport -->
        <main class="flipbook-viewport ${is3DAngled ? 'mode-3d' : 'mode-flat'}" id="fbViewport">
          <!-- Ambient Studio Lighting -->
          <div class="fb-ambient-glow" aria-hidden="true"></div>

          <div class="fb-photo-menu" id="fbPhotoMenu" hidden></div>
          <canvas class="fb-canvas" id="fbCanvas" aria-label="Halaman zine"></canvas>

          <!-- Side Floating Nav Arrows -->
          <button type="button" class="fb-nav-arrow fb-prev" id="fbPrevBtn" title="Previous page (Left Arrow)">
            ${ICONS.arrowLeft}
          </button>
          <button type="button" class="fb-nav-arrow fb-next" id="fbNextBtn" title="Next page (Right Arrow)">
            ${ICONS.arrowRight}
          </button>
        </main>

        <!-- Bottom Controls & Spread Navigator -->
        <footer class="flipbook-footer">
          <div class="fb-spread-pills" id="fbSpreadPills" role="tablist"></div>
          <div class="fb-footer-hint">
            <span>Click right page to open / next · Click left page to go back · Keyboard ← →</span>
          </div>
        </footer>
      </div>
    `;

    document.body.appendChild(modalEl);
    bindEvents();
    initBook();
    injectStyles();
  }

  /* ============================================================
     BUKU (CANVAS): lembaran melengkung, bisa digeser
     ============================================================ */
  const CURL = 1.3, SPEED = 26, STRIPS = 48;
  let cv, g, src = [], pages = [], W, H, PW, PH, dpr, RATIO = 1.414;
  let flat = false;
  let pos = 0, vel = 0, target = 0, drag = null, last = 0, raf = 0;
  const leaves = () => totalSpreads - 1;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* Pre-render tiap halaman sesuai ukuran layar supaya tajam dan ringan */
function bake(){
  pages = src.map((img, n) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(PW*dpr)); c.height = Math.max(1, Math.round(PH*dpr));
    const s = Math.max(c.width/img.width, c.height/img.height);
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.drawImage(img, (c.width-img.width*s)/2, (c.height-img.height*s)/2, img.width*s, img.height*s);
    const spine = n % 2 ? c.width : 0, end = n % 2 ? c.width*.89 : c.width*.11;
    const sh = x.createLinearGradient(spine,0,end,0);
    sh.addColorStop(0,'rgba(0,0,0,.15)'); sh.addColorStop(.35,'rgba(0,0,0,.05)'); sh.addColorStop(1,'rgba(0,0,0,0)');
    x.fillStyle = sh; x.fillRect(Math.min(spine,end), 0, c.width*.11, c.height);
    return c;
  });
}

function resize(){
  if(recording) return;
  dpr = Math.min(devicePixelRatio || 1, 2);
  W = cv.clientWidth; H = cv.clientHeight;
  if(!W || !H || !src.length) return;
  cv.style.background = 'transparent'; cv.style.borderRadius = '0';
  cv.width = Math.round(W*dpr); cv.height = Math.round(H*dpr);
  PW = Math.max(40, Math.floor(Math.min((W - (W > 700 ? 160 : 56))/2, (H-16)/1.2/RATIO)));
  PH = Math.round(PW*RATIO);
  bake(); draw();
}

function page(img, x, y, w, h){
  if(img) g.drawImage(img, x, y, w, h);
}

/* Lembaran dibalik digambar sebagai satu jaring WebGL: tanpa celah, urutan depth per piksel */
let leafGL = null;
function initLeafGL(){
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl', {antialias:true, premultipliedAlpha:true});
  const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec4 p;attribute vec3 a;varying vec3 v;void main(){v=a;gl_Position=p;}'));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec3 v;uniform sampler2D f,b;void main(){float s=sin(v.z);s*=s;vec3 c=gl_FrontFacing?mix(texture2D(b,vec2(1.0-v.x,v.y)).rgb,vec3(1.0),s*.18):texture2D(f,v.xy).rgb*(1.0-s*.2);gl_FragColor=vec4(c,1.0);}'));
  gl.linkProgram(pr); gl.useProgram(pr);
  gl.uniform1i(gl.getUniformLocation(pr,'f'), 0); gl.uniform1i(gl.getUniformLocation(pr,'b'), 1);
  gl.enable(gl.DEPTH_TEST);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  [['p',4,0],['a',3,16]].forEach(([n,size,off]) => { const l = gl.getAttribLocation(pr,n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l,size,gl.FLOAT,false,28,off); });
  return {c, gl, tex: new WeakMap()};
}
function drawLeaf(top, bot, D, ph, cx, front, back){
  const {c, gl, tex} = leafGL || (leafGL = initLeafGL());
  const cw = Math.round(W*dpr), ch = Math.round(H*dpr);
  if(c.width !== cw || c.height !== ch){ c.width = cw; c.height = ch; }
  gl.viewport(0,0,cw,ch); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  [front, back].forEach((img, unit) => {
    gl.activeTexture(gl.TEXTURE0+unit);
    let t = img && tex.get(img);
    if(!t){
      t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img || new ImageData(new Uint8ClampedArray([255,255,255,255]),1,1));
      [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      if(img) tex.set(img, t);
    }
    gl.bindTexture(gl.TEXTURE_2D, t);
  });
  const ROWS = 16, data = [];
  const vert = (i, j) => {
    const r = j/ROWS, A = top[i], B = bot[i];
    const x = A.x+(B.x-A.x)*r, z = A.z+(B.z-A.z)*r, w = (D-z)/D;
    const sx = cx + x/w, sy = H/2 + (r-.5)*ph/w;
    data.push((sx/W*2-1)*w, (1-sy/H*2)*w, -z/(PW*3)*w, w, i/STRIPS, r, A.a+(B.a-A.a)*r);
  };
  for(let j=0;j<ROWS;j++) for(let i=0;i<STRIPS;i++){
    vert(i,j); vert(i+1,j); vert(i,j+1); vert(i+1,j); vert(i+1,j+1); vert(i,j+1);
  }
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW);
  gl.drawArrays(gl.TRIANGLES, 0, data.length/7);
  g.drawImage(c, 0, 0, W, H);
}

/* Satu bayangan untuk seluruh siluet (halaman diam + lembaran), jadi tidak melompat saat mendarat */
function bookShadow(){
  if(flat) return;
  g.save(); g.setTransform(1,0,0,1,0,0);
  g.globalCompositeOperation = 'destination-over';
  g.shadowColor = 'rgba(0,0,0,.26)'; g.shadowBlur = 56*dpr; g.shadowOffsetY = 24*dpr;
  g.drawImage(g.canvas, 0, 0);
  g.restore();
}

function draw(){
  g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
  const n = leaves(), k = clamp(Math.floor(pos), 0, n-1), t = clamp(pos-k, 0, 1);
  const snap = v => Math.round(v*dpr)/dpr;
  // buku tertutup digeser ke tengah
  const shift = pos < 1 ? -(1-pos)*PW/2 : pos > n-1 ? (pos-n+1)*PW/2 : 0;
  const pw = snap(PW), ph = snap(PH);
  const cx = snap(W/2 + shift), y = snap((H-ph)/2);
  const L = pages[2*k-1], R = t > 0 ? pages[2*k+2] : pages[2*k];

  const seamFix = (L && R) ? (1 / dpr) : 0;
  page(L, cx - pw, y, pw + seamFix, ph);
  page(R, cx, y, pw, ph);
  if(L && R){
    g.fillStyle = 'rgba(0,0,0,.09)';
    g.fillRect(cx - 0.5 / dpr, y, 1 / dpr, ph);
  }
  if(t <= 0) return bookShadow();

  // lembaran yang sedang dibalik: lentur, sudut atas terangkat lebih dulu
  const bend = Math.sin(t*Math.PI), D = pw*(is3DAngled ? 5 : 9), ds = pw/STRIPS;

  // bayangan lembaran yang jatuh ke halaman di bawahnya
  const edge = cx + Math.cos(t*Math.PI)*pw*.9, sw = pw*.45*bend;
  if(sw > 1){
    const gr = g.createLinearGradient(edge-sw, 0, edge+sw, 0);
    gr.addColorStop(0,'rgba(0,0,0,0)'); gr.addColorStop(.5,`rgba(0,0,0,${.22*bend})`); gr.addColorStop(1,'rgba(0,0,0,0)');
    g.fillStyle = gr; g.globalCompositeOperation = 'source-atop'; g.fillRect(Math.max(cx-pw, edge-sw), y, Math.min(sw*2, cx+pw-Math.max(cx-pw, edge-sw)), ph);
    g.globalCompositeOperation = 'source-over';
  }

  // rantai strip untuk tepi atas dan bawah, dengan kelengkungan berbeda
  const chain = lead => {
    const th = clamp(t + lead*bend, 0, 1)*Math.PI, pts = [{x:0, z:0, a:th}];
    let x = 0, z = 0;
    for(let i=0;i<STRIPS;i++){
      const a = th - CURL*Math.sin(th)*((i+.5)/STRIPS)**1.6;
      x += Math.cos(a)*ds; z += Math.sin(a)*ds; pts.push({x, z, a});
    }
    return pts;
  };
  const top = chain(.09), bot = chain(-.05), mid = H/2;
  drawLeaf(top, bot, D, ph, cx, pages[2*k], pages[2*k+1]);
  bookShadow();
}

  function go(to) {
    if (recording) return;
    to = clamp(to, 0, leaves());
    if (to !== target) playPaperSound();
    target = currentSpread = to;
    updatePills();
    updateNavButtons();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { pos = to; vel = 0; return draw(); }
    run();
  }
function run(){ if(!raf){ last = performance.now(); raf = requestAnimationFrame(tick); } }
function tick(now){
  const dt = Math.min((now-last)/1000, 1/30); last = now;
  vel += (SPEED*(target-pos) - 2*Math.sqrt(SPEED)*vel)*dt;   // pegas tanpa pantulan
  vel = clamp(vel, -3.5, 3.5);
  pos = clamp(pos + vel*dt, 0, leaves());
  if(Math.abs(target-pos) < .002 && Math.abs(vel) < .02){ pos = target; vel = 0; raf = 0; }
  else raf = requestAnimationFrame(tick);
  draw();
}

  function initBook() {
    cv = modalEl.querySelector('#fbCanvas');
    g = cv.getContext('2d');
cv.onpointerdown = e => {
  if (recording) return;
  cv.setPointerCapture(e.pointerId); cancelAnimationFrame(raf); raf = 0; vel = 0;
  drag = {x:e.clientX, start:pos, moved:false, v:0, px:pos, t:e.timeStamp};
};
cv.onpointermove = e => {
  if(!drag) return;
  const dx = e.clientX-drag.x; if(Math.abs(dx) > 5) drag.moved = true;
  if(!drag.moved) return;
  const base = Math.round(drag.start);
  pos = clamp(drag.start - dx/(PW*1.6), Math.max(0,base-1), Math.min(leaves(),base+1));
  drag.v = (pos-drag.px)/Math.max(1, e.timeStamp-drag.t)*1000; drag.px = pos; drag.t = e.timeStamp;
  draw();
};
cv.onpointerup = e => {
  if(!drag) return;
  const d = drag; drag = null;
  if(!d.moved){
    const right = e.clientX - cv.getBoundingClientRect().left > W/2 || target === 0;
    return go(Math.round(d.start) + (right && target < leaves() ? 1 : -1));
  }
  vel = clamp(d.v, -3.5, 3.5);
  go(Math.round(pos + clamp(d.v*.2, -.5, .5))); run();
};
cv.onpointercancel = () => { drag = null; go(Math.round(pos)); run(); };

    new ResizeObserver(resize).observe(cv);
  }

  async function applyStaticSpread(spreadIdx) {
    cancelAnimationFrame(raf); raf = 0; vel = 0; drag = null;
    src = [];
    pos = target = currentSpread = spreadIdx;
    updatePills();
    updateNavButtons();
    const imgs = await Promise.all(pageImages.map(async p => {
      const i = new Image(); i.src = p.dataUrl; await i.decode(); return i;
    }));
    src = imgs;
    RATIO = src[0].height / src[0].width;
    resize();
  }

  function flipToSpread(from, to) { go(to); }

  /* ============================================================
     EXPORT VIDEO (1920x1080): cover -> semua halaman -> back
     ============================================================ */
  let recording = false, cancelRec = false;
  const HOLD = 1.1, TURN = 1.2;

  async function saveVideo(blob, filename) {
    if (window.claude?.use) {
      const downloads = await window.claude.use('downloads');
      if (downloads) return downloads.save({ filename, data: blob });
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  /* MP4 utuh (bukan terfragmentasi), supaya durasinya terbaca di semua pemutar */
  function buildMp4(samples, avcC, width, height, fps) {
    const u16 = v => [(v >> 8) & 255, v & 255];
    const u32 = v => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    const str = t => Array.from(t, c => c.charCodeAt(0));
    const zero = n => new Array(n).fill(0);
    const box = (type, ...parts) => {
      const body = parts.flatMap(p => Array.from(p));
      return u32(body.length + 8).concat(str(type), body);
    };
    const full = (type, flags, ...parts) => box(type, u32(flags), ...parts);
    const matrix = [...u32(0x10000), ...zero(12), ...u32(0x10000), ...zero(12), ...u32(0x40000000)];
    const n = samples.length, dur = Math.round(n * 1000 / fps), scale = fps * 1000;
    const keys = samples.map((c, i) => c.key ? i + 1 : 0).filter(Boolean);

    const ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41'));
    const moov = offset => box('moov',
      full('mvhd', 0, u32(0), u32(0), u32(1000), u32(dur), u32(0x10000), u16(0x100), zero(10), matrix, zero(24), u32(2)),
      box('trak',
        full('tkhd', 3, u32(0), u32(0), u32(1), u32(0), u32(dur), zero(16), matrix, u32(width * 65536), u32(height * 65536)),
        box('mdia',
          full('mdhd', 0, u32(0), u32(0), u32(scale), u32(n * 1000), u16(0x55c4), u16(0)),
          full('hdlr', 0, u32(0), str('vide'), zero(12), str('Video'), [0]),
          box('minf',
            full('vmhd', 1, zero(8)),
            box('dinf', full('dref', 0, u32(1), full('url ', 1))),
            box('stbl',
              full('stsd', 0, u32(1), box('avc1', zero(6), u16(1), zero(16), u16(width), u16(height),
                u32(0x480000), u32(0x480000), u32(0), u16(1), zero(32), u16(24), u16(0xffff), box('avcC', avcC))),
              full('stts', 0, u32(1), u32(n), u32(1000)),
              full('stss', 0, u32(keys.length), keys.flatMap(u32)),
              full('stsc', 0, u32(1), u32(1), u32(n), u32(1)),
              full('stsz', 0, u32(0), u32(n), samples.flatMap(c => u32(c.data.length))),
              full('stco', 0, u32(1), u32(offset)))))));

    const offset = ftyp.length + moov(0).length + 8;
    const size = samples.reduce((a, c) => a + c.data.length, 8);
    return new Blob([new Uint8Array(ftyp), new Uint8Array(moov(offset)),
      new Uint8Array([...u32(size), ...str('mdat')]), ...samples.map(c => c.data)], { type: 'video/mp4' });
  }

  // render frame demi frame (tidak tergantung kecepatan perangkat)
  async function encodeMp4(out, total, frame, progress) {
    if (!window.VideoEncoder) return null;
    const fps = 60;
    const config = { codec: 'avc1.64002a', width: 1920, height: 1080, bitrate: 12000000, framerate: fps, avc: { format: 'avc' } };
    if (!(await VideoEncoder.isConfigSupported(config)).supported) return null;

    const samples = [];
    let avcC = null, failed = null;
    const encoder = new VideoEncoder({
      output(chunk, meta) {
        if (meta?.decoderConfig?.description) {
          const d = meta.decoderConfig.description;
          avcC = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
        }
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        samples.push({ data, key: chunk.type === 'key' });
      },
      error(e) { failed = e; }
    });
    encoder.configure(config);

    const count = Math.round(total * fps);
    for (let i = 0; i < count && !cancelRec && !failed; i++) {
      frame(i / fps);
      const vf = new VideoFrame(out, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      encoder.encode(vf, { keyFrame: i % fps === 0 });
      vf.close();
      if (i % 4 === 0) {
        progress(i / count);
        do { await new Promise(r => setTimeout(r, 0)); } while (encoder.encodeQueueSize > 8 && !failed);
      }
    }
    if (failed) return null;
    await encoder.flush();
    encoder.close();
    return avcC ? buildMp4(samples, avcC, 1920, 1080, fps) : null;
  }

  async function exportVideo() {
    if (recording || !src.length) return;
    const label = modalEl.querySelector('#fbVideoLabel');
    const mime = window.MediaRecorder && ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
      .find(t => MediaRecorder.isTypeSupported(t));
    if (!mime && !window.VideoEncoder) { label.textContent = 'browser tidak mendukung'; return; }

    stopAutoPlay();
    cancelAnimationFrame(raf); raf = 0; drag = null;
    recording = true; cancelRec = false;

    const out = document.createElement('canvas');
    out.width = 1920; out.height = 1080;
    const octx = out.getContext('2d');
    const screen = { g, W, H, PW, PH, dpr, pos: target };
    const n = leaves(), total = (n + 1) * HOLD + n * TURN;

    const isLight = () => window.ZineTheme
      ? window.ZineTheme.isLight()
      : Boolean(document.getElementById('screen-editor')?.classList.contains('editor-light-mode'));

    function paintThemedBg(ctx, w, h) {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.45, Math.max(w, h) * 0.65);
      if (isLight()) {
        grad.addColorStop(0, '#f5f5f7');
        grad.addColorStop(1, '#e4e4e9');
      } else {
        grad.addColorStop(0, '#14151a');
        grad.addColorStop(1, '#0a0b0e');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // gambar satu frame video, lalu kembalikan ukuran layar
    function frame(t) {
      const k = Math.min(Math.floor(t / (HOLD + TURN)), n);
      const u = Math.max(0, Math.min((t - k * (HOLD + TURN) - HOLD) / TURN, 1));
      pos = Math.min(k + 0.5 - Math.cos(Math.PI * u) / 2, n);
      const keep = { g, W, H, PW, PH, dpr };
      g = octx; W = 1920; H = 1080; dpr = 1;
      PW = Math.min(820, 870 / RATIO); PH = PW * RATIO;
      draw();
      octx.globalCompositeOperation = 'destination-over';
      paintThemedBg(octx, 1920, 1080);
      octx.globalCompositeOperation = 'source-over';
      ({ g, W, H, PW, PH, dpr } = keep);
    }

    // halaman dirender ulang pada ukuran video supaya tajam
    PW = Math.min(820, 870 / RATIO); PH = PW * RATIO; dpr = 1;
    bake();
    frame(0);

    const progress = p => { label.textContent = 'merekam ' + Math.round(p * 100) + '%'; };
    let blob = null;
    try { blob = await encodeMp4(out, total, frame, progress); } catch (e) { blob = null; }
    if (!blob && !cancelRec) {
      // cadangan untuk browser tanpa encoder H.264
    const stream = out.captureStream(60);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12000000 });
    const chunks = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise(r => { rec.onstop = r; });
    rec.start();

    await new Promise(done => {
      let start = 0;
      requestAnimationFrame(function step(now) {
        if (!start) start = now;
        const t = (now - start) / 1000;
        if (cancelRec || t >= total) return done();
        frame(t);
        progress(t / total);
        requestAnimationFrame(step);
      });
    });

    rec.stop();
    await stopped;
    stream.getTracks().forEach(t => t.stop());

      blob = new Blob(chunks, { type: mime.split(';')[0] });
    }

    ({ g, W, H, PW, PH, dpr } = screen);
    pos = target = screen.pos; vel = 0;
    recording = false;
    label.textContent = 'export video';
    resize();

    if (cancelRec) return;
    const ext = blob.type === 'video/mp4' ? 'mp4' : 'webm';
    try {
      await saveVideo(blob, 'flipbook-zine.' + ext);
    } catch (e) {
      label.textContent = 'gagal menyimpan';
    }
  }

  /* ============================================================
     SAVE FOTO PER HALAMAN (JPG), atau semuanya dalam satu ZIP
     ============================================================ */
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = d => { let c = 0xffffffff; for (const b of d) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  function makeZip(files) {   // ZIP tanpa kompresi (JPG memang sudah terkompres)
    const enc = new TextEncoder(), parts = [], central = [];
    const u16 = v => [v & 255, (v >> 8) & 255];
    const u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data), len = f.data.length;
      const head = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
        ...u32(crc), ...u32(len), ...u32(len), ...u16(name.length), ...u16(0), ...name]);
      central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
        ...u32(crc), ...u32(len), ...u32(len), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name]));
      parts.push(head, f.data);
      offset += head.length + len;
    }
    const size = central.reduce((a, c) => a + c.length, 0);
    const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(size), ...u32(offset), ...u16(0)]);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  }

  const spreadLabel = k => k === 0 ? 'Cover' : k === leaves() ? 'Back' : 'p. ' + 2 * k + '\u2013' + (2 * k + 1) + (k === 2 ? ' (Centerfold)' : '');
  const spreadFile = k => String(k + 1).padStart(2, '0') + '-' + (k === 0 ? 'cover' : k === leaves() ? 'back' : 'p' + 2 * k + '-' + (2 * k + 1)) + '.jpg';

  function isFlipbookLight() {
    return window.ZineTheme
      ? window.ZineTheme.isLight()
      : Boolean(document.getElementById('screen-editor')?.classList.contains('editor-light-mode'));
  }

  function fillThemedExportBg(ctx, w, h) {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.45, Math.max(w, h) * 0.65);
    if (isFlipbookLight()) {
      grad.addColorStop(0, '#f5f5f7');
      grad.addColorStop(1, '#e4e4e9');
    } else {
      grad.addColorStop(0, '#14151a');
      grad.addColorStop(1, '#0a0b0e');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  // gambar satu tampilan buku (persis seperti di preview) pada resolusi tinggi
  function renderSpread(k) {
    const out = document.createElement('canvas');
    out.width = 3000; out.height = 2000;
    const octx = out.getContext('2d');
    const keep = { g, W, H, PW, PH, dpr, pos, vel };
    g = octx; W = 3000; H = 2000; dpr = 1;
    PH = 1400; PW = PH / RATIO;
    if (PW > 1100) { PW = 1100; PH = PW * RATIO; }
    bake();
    pos = k; vel = 0;
    draw();
    octx.globalCompositeOperation = 'destination-over';
    fillThemedExportBg(octx, W, H);
    octx.globalCompositeOperation = 'source-over';
    ({ g, W, H, PW, PH, dpr, pos, vel } = keep);
    bake();
    draw();
    return new Promise(res => out.toBlob(res, 'image/jpeg', 0.95));
  }

  // satu gambar berisi semua tampilan buku (cover, tiap spread, back) berdampingan
  function renderFull() {
    const keep = { g, W, H, PW, PH, dpr, pos, vel };
    const n = leaves(), cols = 2, rows = Math.ceil(n / cols), gap = 32, pad = 120;
    PH = 1000; PW = PH / RATIO;
    const tw = Math.round(PW * 2), th = PH;
    const out = document.createElement('canvas');
    out.width = cols * tw + (cols - 1) * gap + pad * 2;
    const gridH = rows * th + (rows - 1) * gap;
    out.height = Math.max(gridH + pad * 2, Math.round(out.width * 1.25));   // minimal rasio 4:5
    const top = Math.round((out.height - gridH) / 2);                        // ruang kosong atas = bawah
    const octx = out.getContext('2d');
    fillThemedExportBg(octx, out.width, out.height);

    const tile = document.createElement('canvas');
    tile.width = tw; tile.height = th;
    g = tile.getContext('2d'); W = tw; H = th; dpr = 1; vel = 0; flat = true;
    bake();
    for (let k = 0; k < n; k++) {
      if (k === 0) {
        // cover belakang + depan jadi satu tampilan (back di kiri, front di kanan)
        g.clearRect(0, 0, tw, th);
        g.drawImage(pages[pages.length - 1], 0, 0, PW, PH);
        g.drawImage(pages[0], PW, 0, PW, PH);
      } else { pos = k; draw(); }
      const r = Math.floor(k / cols), inRow = Math.min(cols, n - r * cols);
      const x0 = pad + (cols - inRow) * (tw + gap) / 2;      // baris terakhir ditengahkan
      octx.drawImage(tile, Math.round(x0 + (k % cols) * (tw + gap)), top + r * (th + gap));
    }
    flat = false;
    ({ g, W, H, PW, PH, dpr, pos, vel } = keep);
    bake(); draw();
    return new Promise(res => out.toBlob(res, 'image/jpeg', 0.92));
  }

  async function savePhotos(which) {
    const label = modalEl.querySelector('#fbPhotoBtn .fb-tool-label');
    if (recording || !src.length) return;
    cancelAnimationFrame(raf); raf = 0; drag = null;
    try {
      if (which === 'all') {
        const files = [];
        for (let k = 0; k <= leaves(); k++) {
          const blob = await renderSpread(k);
          files.push({ name: spreadFile(k), data: new Uint8Array(await blob.arrayBuffer()) });
        }
        files.push({ name: String(leaves() + 2).padStart(2, '0') + '-full-overview.jpg', data: new Uint8Array(await (await renderFull()).arrayBuffer()) });
        await saveVideo(makeZip(files), 'flipbook-zine-spreads.zip');
      } else if (which === 'full') {
        await saveVideo(await renderFull(), 'flipbook-zine-full.jpg');
      } else {
        await saveVideo(await renderSpread(which), spreadFile(which));
      }
    } catch (e) {
      label.textContent = 'gagal menyimpan';
      setTimeout(() => { label.textContent = 'save photos'; }, 2500);
    }
    if (Math.abs(target - pos) > 0.002) run();
  }

  function initPhotoMenu() {
    const btn = modalEl.querySelector('#fbPhotoBtn'), menu = modalEl.querySelector('#fbPhotoMenu');
    const hide = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (!menu.hidden) return hide();
      menu.innerHTML = Array.from({ length: leaves() + 1 }, (_, k) =>
        '<button type="button" class="fb-tool-btn" data-page="' + k + '"><span class="fb-tool-label">' + spreadLabel(k) + '</span></button>').join('') +
        '<button type="button" class="fb-tool-btn fb-photo-all" data-page="full"><span class="fb-tool-label">full overview (semua tampilan)</span></button>' +
        '<button type="button" class="fb-tool-btn primary fb-photo-all" data-page="all"><span class="fb-tool-label">all (.zip)</span></button>';
      menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
    });
    menu.addEventListener('click', e => {
      const b = e.target.closest('[data-page]');
      if (!b) return;
      savePhotos(['all', 'full'].includes(b.dataset.page) ? b.dataset.page : +b.dataset.page);
      hide();
    });
    modalEl.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) hide(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  }

  /* ============================================================
     SPREAD NAVIGATION
     ============================================================ */
  function nextSpread() {
    if (isAnimating) return;
    if (currentSpread >= totalSpreads - 1) {
      if (autoPlayTimer) {
        // Smooth loop back to cover
        flipToSpread(currentSpread, 0, 'prev');
      }
      return;
    }
    flipToSpread(currentSpread, currentSpread + 1, 'next');
  }

  function prevSpread() {
    if (isAnimating) return;
    if (currentSpread <= 0) return;
    flipToSpread(currentSpread, currentSpread - 1, 'prev');
  }

  function goToSpread(targetIdx) {
    if (isAnimating || targetIdx === currentSpread) return;
    const dir = targetIdx > currentSpread ? 'next' : 'prev';
    flipToSpread(currentSpread, targetIdx, dir);
  }

  function updatePills() {
    const pillsContainer = document.querySelector('#fbSpreadPills');
    if (!pillsContainer) return;

    const labels = [
      'Cover',
      'p. 2 — 3',
      'p. 4 — 5 (Centerfold)',
      'p. 6 — 7',
      'Back'
    ];

    let html = '';
    labels.forEach((lbl, idx) => {
      const active = (idx === currentSpread) ? 'active' : '';
      html += `<button type="button" class="fb-pill ${active}" data-spread="${idx}">${lbl}</button>`;
    });

    pillsContainer.innerHTML = html;

    pillsContainer.querySelectorAll('.fb-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        goToSpread(parseInt(btn.dataset.spread, 10));
      });
    });
  }

  function updateNavButtons() {
    const prevBtn = document.querySelector('#fbPrevBtn');
    const nextBtn = document.querySelector('#fbNextBtn');
    if (prevBtn) prevBtn.disabled = (currentSpread === 0);
    if (nextBtn) nextBtn.disabled = (currentSpread === totalSpreads - 1);
  }

  /* ============================================================
     VIEW MODE TOGGLE: 3D ANGLED vs FLAT SPREAD
     ============================================================ */
  function toggleViewMode() {
    if (recording) return;
    is3DAngled = !is3DAngled;
    const vp = document.querySelector('#fbViewport');
    const toggleBtn = document.querySelector('#fbViewToggle');
    const icon = document.querySelector('#fbViewIcon');
    const label = document.querySelector('#fbViewLabel');
    if (vp) {
      vp.classList.toggle('mode-3d', is3DAngled);
      vp.classList.toggle('mode-flat', !is3DAngled);
    }
    if (toggleBtn) toggleBtn.classList.toggle('active', is3DAngled);
    if (icon) icon.innerHTML = is3DAngled ? ICONS.view3D : ICONS.viewFlat;
    if (label) label.textContent = is3DAngled ? '3D view' : 'flat view';
    draw();
  }

  /* ============================================================
     AUTOPLAY
     ============================================================ */
  function toggleAutoPlay() {
    if (autoPlayTimer) stopAutoPlay();
    else startAutoPlay();
  }

  function startAutoPlay() {
    const autoIcon = document.querySelector('#fbAutoIcon');
    const autoBtn = document.querySelector('#fbAutoToggle');
    if (autoIcon) autoIcon.innerHTML = ICONS.pause;
    if (autoBtn) autoBtn.classList.add('active');

    autoPlayTimer = setInterval(() => {
      if (currentSpread < totalSpreads - 1) {
        nextSpread();
      } else {
        // Smooth loop back to Cover
        goToSpread(0);
      }
    }, 2400);
  }

  function stopAutoPlay() {
    if (autoPlayTimer) {
      clearInterval(autoPlayTimer);
      autoPlayTimer = null;
    }
    const autoIcon = document.querySelector('#fbAutoIcon');
    const autoBtn = document.querySelector('#fbAutoToggle');
    if (autoIcon) autoIcon.innerHTML = ICONS.play;
    if (autoBtn) autoBtn.classList.remove('active');
  }

  /* ============================================================
     EVENT BINDINGS
     ============================================================ */
  function bindEvents() {
    const closeBtn = document.querySelector('#fbCloseBtn');
    const prevBtn = document.querySelector('#fbPrevBtn');
    const nextBtn = document.querySelector('#fbNextBtn');
    const soundToggle = document.querySelector('#fbSoundToggle');
    const viewToggle = document.querySelector('#fbViewToggle');
    const autoToggle = document.querySelector('#fbAutoToggle');
    const pageRightWrap = document.querySelector('#fbPageRightWrap');
    const pageLeftWrap = document.querySelector('#fbPageLeftWrap');

    if (closeBtn) closeBtn.addEventListener('click', closeFlipbook);
    if (prevBtn) prevBtn.addEventListener('click', prevSpread);
    if (nextBtn) nextBtn.addEventListener('click', nextSpread);
    if (viewToggle) viewToggle.addEventListener('click', toggleViewMode);

    if (pageRightWrap) pageRightWrap.addEventListener('click', nextSpread);
    if (pageLeftWrap) pageLeftWrap.addEventListener('click', prevSpread);

    if (soundToggle) {
      soundToggle.addEventListener('click', () => {
        soundEnabled = !soundEnabled;
        const icon = document.querySelector('#fbSoundIcon');
        if (icon) icon.innerHTML = soundEnabled ? ICONS.soundOn : ICONS.soundOff;
        soundToggle.classList.toggle('active', soundEnabled);
        if (soundEnabled) playPaperSound();
      });
    }

    modalEl.querySelector('#fbVideoBtn').addEventListener('click', exportVideo);
    initPhotoMenu();
    if (autoToggle) autoToggle.addEventListener('click', toggleAutoPlay);


    // Keyboard support
    window.addEventListener('keydown', e => {
      if (!modalEl || modalEl.classList.contains('hidden')) return;

      if (e.key === 'Escape') {
        closeFlipbook();
      } else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        nextSpread();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        prevSpread();
      }
    });

    modalEl.addEventListener('click', e => {
      if (e.target === modalEl) closeFlipbook();
    });
  }

  /* ============================================================
     PUBLIC API
     ============================================================ */
  function openFlipbook() {
    createModal();

    const titleEl = document.querySelector('#fbZineTitle');
    const projTitle = window.ZineApp?.getState?.()?.projectTitle;
    if (titleEl) {
      titleEl.textContent = projTitle ? `${projTitle} · 3D Booklet` : '8-Page Folded Mini Zine';
    }

    pageImages = extractPages();
    if (!pageImages || !pageImages.length) {
      if (window.ZineApp?.toast) window.ZineApp.toast('Canvas is not ready yet');
      return;
    }

    const isLight = window.ZineTheme
      ? window.ZineTheme.isLight()
      : Boolean(document.getElementById('screen-editor')?.classList.contains('editor-light-mode'));
    modalEl.classList.toggle('editor-light-mode', isLight);

    modalEl.classList.remove('hidden');
    document.body.style.overflow = 'hidden';

    currentSpread = 0;
    applyStaticSpread(0);
  }

  function closeFlipbook() {
    if (!modalEl) return;
    stopAutoPlay();
    cancelRec = true;
    modalEl.classList.add('hidden');
    document.body.style.overflow = '';
  }

  /* ============================================================
     INJECT PREMIUM 3D BOOK STYLES (No Layout Shifts, Real Flips)
     ============================================================ */
  function injectStyles() {
    const existing = document.querySelector('#flipbook-styles');
    if (existing) existing.remove();

    const css = `
      .flipbook-overlay {
        position: fixed;
        inset: 0;
        z-index: 9999;
        background: radial-gradient(circle at 50% 45%, #14151a 0%, #0a0b0e 100%);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 1;
        transition: opacity 0.25s ease;
      }
      .flipbook-overlay.hidden {
        display: none !important;
        opacity: 0;
        pointer-events: none;
      }

      .flipbook-container {
        position: relative;
        width: 100vw;
        height: 100vh;
        height: 100dvh;
        max-width: 1360px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 16px 28px;
        box-sizing: border-box;
      }

      /* Header */
      .flipbook-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        z-index: 10;
        flex-shrink: 0;
      }
      .fb-head-left {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .fb-badge {
        font-family: var(--font-ui);
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        background: rgba(255, 255, 255, 0.08);
        color: #ffffff;
        padding: 4px 10px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        font-weight: 700;
        box-shadow: none;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .fb-zine-title {
        font-family: var(--font-ui);
        font-size: 15px;
        font-weight: 600;
        color: #ffffff;
        letter-spacing: -0.01em;
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .fb-pages-indicator {
        font-family: var(--font-ui);
        font-size: 11px;
        color: rgba(255, 255, 255, 0.6);
        background: rgba(255, 255, 255, 0.07);
        border: 1px solid rgba(255, 255, 255, 0.12);
        padding: 3px 8px;
        border-radius: 6px;
        white-space: nowrap;
        flex-shrink: 0;
      }

      .fb-head-right {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }
      .fb-tool-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.16);
        color: #ffffff;
        font-family: var(--font-ui);
        font-size: 12px;
        font-weight: 600;
        padding: 5px 12px;
        height: 32px;
        box-sizing: border-box;
        border-radius: 7px;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .fb-tool-btn:hover {
        background: rgba(255, 255, 255, 0.16);
        border-color: rgba(255, 255, 255, 0.3);
      }
      .fb-tool-btn.primary {
        background: #ffffff;
        border-color: #ffffff;
        color: #000000;
        font-weight: 700;
      }
      .fb-tool-btn.primary:hover {
        background: #e6e6e6;
        border-color: #e6e6e6;
      }
      .fb-tool-btn.active {
        background: #ffffff;
        border-color: #ffffff;
        color: #000000;
        font-weight: 700;
        box-shadow: 0 1px 6px rgba(0, 0, 0, 0.35);
      }
      .fb-icon-wrap {
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .fb-close-btn {
        width: 32px;
        height: 32px;
        border-radius: 7px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.16);
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .fb-close-btn:hover {
        background: rgba(255, 255, 255, 0.18);
        border-color: rgba(255, 255, 255, 0.35);
      }

      /* Viewport */
      .flipbook-viewport {
        position: relative;
        flex: 1;
        min-height: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        user-select: none;
      }

      .flipbook-viewport.mode-3d {
        perspective: 1800px;
        perspective-origin: 50% 48%;
      }
      .flipbook-viewport.mode-flat {
        perspective: none;
      }

      .fb-ambient-glow {
        position: absolute;
        inset: 0;
        background: radial-gradient(ellipse at 50% 50%, rgba(255, 255, 255, 0.02) 0%, transparent 65%);
        pointer-events: none;
      }

      /* ============================================================
         THE FIXED BOOK STAGE (ALWAYS 680px x 480px)
         Zero layout jumps or size snaps!
         ============================================================ */
      .fb-stage-wrap {
        position: relative;
        width: 680px;
        height: 480px;
        display: flex;
        align-items: center;
        justify-content: center;
        transform-style: preserve-3d;
      }

      .flipbook-viewport.mode-3d .fb-stage-wrap {
        transform: rotateX(6deg);
      }
      .flipbook-viewport.mode-flat .fb-stage-wrap {
        transform: none !important;
      }

      /* Ground Shadow */
      .fb-book-ground-shadow {
        position: absolute;
        bottom: -24px;
        left: 50%;
        transform: translateX(-50%);
        width: 660px;
        height: 38px;
        background: radial-gradient(ellipse at 50% 50%, rgba(0, 0, 0, 0.72) 0%, rgba(0, 0, 0, 0.25) 50%, transparent 75%);
        filter: blur(9px);
        pointer-events: none;
        z-index: 0;
      }

      /* Subtle paper deck peeking out behind (only 8px rounded edge) */
      .fb-paper-deck {
        position: absolute;
        top: 6px;
        bottom: 6px;
        width: 330px;
        background: #ffffff;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
        opacity: 0.94;
        pointer-events: none;
        display: none;
        z-index: 1;
      }
      .fb-paper-deck.visible {
        display: block;
      }
      .fb-deck-right {
        right: -8px;
        border-radius: 0 16px 16px 0;
      }
      .fb-deck-left {
        left: -8px;
        border-radius: 16px 0 0 16px;
      }

      /* The Book Spread Container */
      .fb-book-spread {
        position: relative;
        width: 680px;
        height: 480px;
        display: flex;
        z-index: 2;
        transform-style: preserve-3d;
      }

      /* Wing Left & Right */
      .fb-page-wing {
        position: relative;
        width: 340px;
        height: 480px;
        cursor: pointer;
        box-sizing: border-box;
      }

      .fb-wing-clip {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #ffffff;
        box-shadow: 0 18px 45px rgba(0, 0, 0, 0.55);
        transition: box-shadow 0.2s ease;
      }

      .fb-wing-left .fb-wing-clip {
        border-radius: 16px 0 0 16px;
      }
      .fb-wing-right .fb-wing-clip {
        border-radius: 0 16px 16px 0;
      }

      /* Desk backplate when page is closed */
      .fb-wing-clip.is-empty {
        background: rgba(255, 255, 255, 0.02);
        box-shadow: none;
        border: 1px dashed rgba(255, 255, 255, 0.08);
      }

      .fb-page-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
        background: #ffffff;
      }

      /* Center Spine Crease Line */
      .fb-center-spine {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 50%;
        width: 32px;
        transform: translateX(-50%);
        background: linear-gradient(
          to right,
          rgba(0, 0, 0, 0.24) 0%,
          rgba(0, 0, 0, 0.08) 30%,
          rgba(255, 255, 255, 0.12) 50%,
          rgba(0, 0, 0, 0.08) 70%,
          rgba(0, 0, 0, 0.24) 100%
        );
        pointer-events: none;
        z-index: 6;
      }

      .fb-inner-spine-shadow.left {
        position: absolute;
        top: 0;
        bottom: 0;
        right: 0;
        width: 32px;
        background: linear-gradient(to left, rgba(0, 0, 0, 0.22) 0%, transparent 100%);
        pointer-events: none;
        z-index: 4;
      }
      .fb-inner-spine-shadow.right {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 0;
        width: 32px;
        background: linear-gradient(to right, rgba(0, 0, 0, 0.22) 0%, transparent 100%);
        pointer-events: none;
        z-index: 4;
      }

      .fb-paper-glare {
        position: absolute;
        inset: 0;
        background: linear-gradient(135deg, rgba(255, 255, 255, 0.1) 0%, transparent 55%);
        pointer-events: none;
      }

      .fb-page-footer-num {
        position: absolute;
        bottom: 10px;
        left: 14px;
        right: 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-family: var(--font-ui);
        font-size: 10px;
        font-weight: 700;
        color: rgba(0, 0, 0, 0.45);
        letter-spacing: 0.06em;
        text-transform: uppercase;
        pointer-events: none;
        z-index: 5;
      }
      .centerfold-tag {
        color: #333333;
        font-weight: 800;
      }

      /* ============================================================
         3D TURNING PAGE LEAF (REALISTIC PAGE CURL / FLIP)
         ============================================================ */
      .fb-turning-leaf {
        position: absolute;
        top: 0;
        width: 340px;
        height: 480px;
        transform-style: preserve-3d;
        pointer-events: none;
        z-index: 20;
      }

      /* Next Page Turn (From Right to Left) */
      .fb-turning-leaf.is-turning-next {
        left: 340px;
        transform-origin: left center;
        transform: rotateY(0deg);
      }
      .fb-turning-leaf.is-turning-next.animate {
        transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
        transform: rotateY(-180deg);
      }

      /* Prev Page Turn (From Left to Right) */
      .fb-turning-leaf.is-turning-prev {
        left: 0;
        transform-origin: right center;
        transform: rotateY(0deg);
      }
      .fb-turning-leaf.is-turning-prev.animate {
        transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
        transform: rotateY(180deg);
      }

      .fb-leaf-face {
        position: absolute;
        inset: 0;
        backface-visibility: hidden;
        -webkit-backface-visibility: hidden;
        overflow: hidden;
        background: #ffffff;
      }

      .fb-turning-leaf.is-turning-next .fb-leaf-front {
        border-radius: 0 16px 16px 0;
        transform: rotateY(0deg);
        box-shadow: 8px 18px 45px rgba(0, 0, 0, 0.45);
      }
      .fb-turning-leaf.is-turning-next .fb-leaf-back {
        border-radius: 16px 0 0 16px;
        transform: rotateY(180deg);
        box-shadow: -8px 18px 45px rgba(0, 0, 0, 0.45);
      }

      .fb-turning-leaf.is-turning-prev .fb-leaf-front {
        border-radius: 16px 0 0 16px;
        transform: rotateY(0deg);
        box-shadow: -8px 18px 45px rgba(0, 0, 0, 0.45);
      }
      .fb-turning-leaf.is-turning-prev .fb-leaf-back {
        border-radius: 0 16px 16px 0;
        transform: rotateY(-180deg);
        box-shadow: 8px 18px 45px rgba(0, 0, 0, 0.45);
      }

      .fb-leaf-shading {
        position: absolute;
        inset: 0;
        background: rgba(0, 0, 0, 0.3);
        pointer-events: none;
        opacity: 0;
        transition: opacity 0.28s ease;
      }
      .fb-turning-leaf.animate .fb-leaf-shading {
        opacity: 0.28;
      }

      .fb-photo-menu { position: absolute; top: 8px; right: 16px; z-index: 30; display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 10px; width: min(340px, calc(100% - 32px)); background: rgba(18, 19, 22, .96); border: 1px solid rgba(255, 255, 255, .12); border-radius: 16px; box-shadow: 0 18px 50px rgba(0, 0, 0, .5); }
      .fb-photo-menu[hidden] { display: none; }
      .fb-photo-menu .fb-tool-btn { justify-content: center; width: 100%; }
      .fb-photo-menu .fb-photo-all { grid-column: 1 / -1; }
      .fb-canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: grab; }
      .fb-canvas:active { cursor: grabbing; }

      /* Nav Arrows */
      .fb-nav-arrow {
        position: absolute;
        top: 50%;
        transform: translateY(-50%);
        width: 40px;
        height: 40px;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.16);
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: all 0.15s ease;
        z-index: 10;
      }
      .fb-nav-arrow:hover:not(:disabled) {
        background: #ffffff;
        color: #000000;
        border-color: #ffffff;
        transform: translateY(-50%) scale(1.05);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
      }
      .fb-nav-arrow:disabled {
        opacity: 0.18;
        cursor: not-allowed;
      }
      .fb-nav-arrow.fb-prev { left: 24px; }
      .fb-nav-arrow.fb-next { right: 24px; }

      /* Footer */
      .flipbook-footer {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        z-index: 10;
        flex-shrink: 0;
      }
      .fb-spread-pills {
        display: flex;
        align-items: center;
        gap: 6px;
        background: rgba(255, 255, 255, 0.06);
        padding: 4px;
        border-radius: 7px;
        border: 1px solid rgba(255, 255, 255, 0.14);
      }
      .fb-pill {
        background: transparent;
        border: none;
        color: rgba(255, 255, 255, 0.65);
        font-family: var(--font-ui);
        font-size: 11px;
        font-weight: 600;
        padding: 4px 12px;
        height: 26px;
        box-sizing: border-box;
        border-radius: 5px;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .fb-pill:hover {
        color: #ffffff;
        background: rgba(255, 255, 255, 0.12);
      }
      .fb-pill.active {
        background: #ffffff;
        color: #0a0a0e;
        font-weight: 700;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
      }
      .fb-footer-hint {
        font-family: var(--font-ui);
        font-size: 11px;
        color: rgba(255, 255, 255, 0.4);
        text-align: center;
      }

      /* Responsive adjustments */
      @media (max-width: 980px) {
        .flipbook-container {
          padding: 12px 16px;
        }
        .flipbook-header {
          flex-wrap: wrap;
          gap: 10px;
        }
        .fb-head-left {
          width: 100%;
          padding-right: 40px;
          box-sizing: border-box;
        }
        .fb-head-right {
          width: 100%;
          flex-wrap: wrap;
          justify-content: center;
          gap: 6px;
        }
        .fb-close-btn {
          position: absolute;
          top: 12px;
          right: 14px;
          z-index: 25;
        }
      }

      @media (max-width: 820px) {
        .fb-stage-wrap,
        .fb-book-spread {
          width: 90vw;
          height: calc(90vw * 0.706);
        }
        .fb-page-wing,
        .fb-turning-leaf,
        .fb-paper-deck {
          width: 45vw;
          height: 100%;
        }
        .fb-turning-leaf.is-turning-next {
          left: 45vw;
        }
        .flipbook-container {
          padding: 10px 12px calc(12px + env(safe-area-inset-bottom, 0px));
        }
        .fb-zine-title {
          font-size: 13px;
        }
        .fb-tool-btn {
          padding: 4px 9px;
          height: 30px;
          font-size: 11px;
          gap: 5px;
        }
        .fb-nav-arrow {
          width: 34px;
          height: 34px;
          background: rgba(16, 17, 22, 0.75);
          backdrop-filter: blur(6px);
        }
        .fb-nav-arrow.fb-prev { left: 6px; }
        .fb-nav-arrow.fb-next { right: 6px; }
        .fb-spread-pills {
          max-width: 100%;
          overflow-x: auto;
          justify-content: center;
          justify-content: safe center;
          scrollbar-width: none;
          box-sizing: border-box;
        }
        .fb-spread-pills::-webkit-scrollbar {
          display: none;
        }
        .fb-pill {
          flex-shrink: 0;
          white-space: nowrap;
          padding: 4px 9px;
          font-size: 10.5px;
        }
        .fb-footer-hint {
          font-size: 10px;
          line-height: 1.35;
        }
        .fb-photo-menu {
          right: 12px;
          width: min(320px, calc(100% - 24px));
        }
      }

      @media (max-width: 480px) {
        .fb-badge {
          font-size: 10px;
          padding: 3px 7px;
        }
        .fb-pages-indicator {
          display: none;
        }
      }

      /* ============================================================
         LIGHT MODE (follows Landing Page / Zine Editor theme)
         ============================================================ */
      .flipbook-overlay.editor-light-mode {
        background: radial-gradient(circle at 50% 45%, #f5f5f7 0%, #e4e4e9 100%);
      }
      .flipbook-overlay.editor-light-mode .fb-ambient-glow {
        background: radial-gradient(ellipse at 50% 50%, rgba(255, 255, 255, 0.55) 0%, transparent 65%);
      }
      .flipbook-overlay.editor-light-mode .fb-badge {
        background: rgba(24, 24, 27, 0.06);
        color: #18181b;
        border-color: rgba(24, 24, 27, 0.14);
      }
      .flipbook-overlay.editor-light-mode .fb-zine-title {
        color: #18181b;
      }
      .flipbook-overlay.editor-light-mode .fb-pages-indicator {
        color: #52525b;
        background: rgba(24, 24, 27, 0.05);
        border-color: rgba(24, 24, 27, 0.12);
      }
      .flipbook-overlay.editor-light-mode .fb-tool-btn {
        background: rgba(255, 255, 255, 0.82);
        border-color: #d4d4d8;
        color: #18181b;
      }
      .flipbook-overlay.editor-light-mode .fb-tool-btn:hover {
        background: #ffffff;
        border-color: #a1a1aa;
      }
      .flipbook-overlay.editor-light-mode .fb-tool-btn.primary,
      .flipbook-overlay.editor-light-mode .fb-tool-btn.active {
        background: #18181b;
        border-color: #18181b;
        color: #ffffff;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.16);
      }
      .flipbook-overlay.editor-light-mode .fb-tool-btn.primary:hover,
      .flipbook-overlay.editor-light-mode .fb-tool-btn.active:hover {
        background: #27272a;
        border-color: #27272a;
      }
      .flipbook-overlay.editor-light-mode .fb-close-btn {
        background: rgba(255, 255, 255, 0.82);
        border-color: #d4d4d8;
        color: #18181b;
      }
      .flipbook-overlay.editor-light-mode .fb-close-btn:hover {
        background: #18181b;
        border-color: #18181b;
        color: #ffffff;
      }
      .flipbook-overlay.editor-light-mode .fb-nav-arrow {
        background: rgba(255, 255, 255, 0.86);
        border-color: #d4d4d8;
        color: #18181b;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.08);
      }
      .flipbook-overlay.editor-light-mode .fb-nav-arrow:hover:not(:disabled) {
        background: #18181b;
        color: #ffffff;
        border-color: #18181b;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
      }
      .flipbook-overlay.editor-light-mode .fb-spread-pills {
        background: rgba(255, 255, 255, 0.78);
        border-color: #d4d4d8;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.06);
      }
      .flipbook-overlay.editor-light-mode .fb-pill {
        color: #52525b;
      }
      .flipbook-overlay.editor-light-mode .fb-pill:hover {
        color: #18181b;
        background: rgba(24, 24, 27, 0.07);
      }
      .flipbook-overlay.editor-light-mode .fb-pill.active {
        background: #18181b;
        color: #ffffff;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16);
      }
      .flipbook-overlay.editor-light-mode .fb-footer-hint {
        color: #62626a;
      }
      .flipbook-overlay.editor-light-mode .fb-photo-menu {
        background: rgba(251, 251, 252, 0.98);
        border-color: #d4d4d8;
        box-shadow: 0 18px 42px rgba(0, 0, 0, 0.14);
      }
      .flipbook-overlay.editor-light-mode .fb-book-ground-shadow {
        background: radial-gradient(ellipse at 50% 50%, rgba(0, 0, 0, 0.24) 0%, rgba(0, 0, 0, 0.08) 50%, transparent 75%);
      }
      .flipbook-overlay.editor-light-mode .fb-wing-clip.is-empty {
        background: rgba(24, 24, 27, 0.03);
        border-color: rgba(24, 24, 27, 0.12);
      }
    `;

    const style = document.createElement('style');
    style.id = 'flipbook-styles';
    style.textContent = css;
    document.head.appendChild(style);
  }

  /* ============================================================
     EXPOSE GLOBAL
     ============================================================ */
  window.ZineFlipbook = {
    open: openFlipbook,
    close: closeFlipbook,
    renderSpread: applyStaticSpread,
    nextSpread: nextSpread,
    prevSpread: prevSpread
  };

})();
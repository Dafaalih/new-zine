/* Fold preview: 8 langkah melipat mini zine (butuh three.js r128) */
(() => {
const H = 620 / 437, PI = Math.PI, rad = PI / 180;
const STEPS = ['Fold paper in half', 'Crease in half both ways', 'Cut along folded edge, stopping halfway',
  'Open, then fold along long edge', 'Push both sides inwards', 'Keep pushing to create an “X”',
  'Close to form pages', 'Go forth & make art!'];
// [row, col] untuk halaman 1..8 (row 0 = baris atas lembar)
const CELLS = [[1,1],[1,2],[1,3],[0,3],[0,2],[0,1],[0,0],[1,0]];
const clamp = x => Math.min(1, Math.max(0, x));
const ease = x => (x = clamp(x), x * x * (3 - 2 * x));
const lerp = (a, b, k) => a + (b - a) * k;
const there = k => Math.sin(PI * clamp(k)); // lipat lalu buka lagi

// posisi satu sudut kertas. u: -2..2, v: -H..H, t: 0..8
function point(u, v, row, col, t) {
  const s = Math.floor(Math.min(t, 7.999)), k = t - s;
  let x = u, y = v, z = 0;
  const half = a => { if (col < 2) { x = u * Math.cos(a); z = -u * Math.sin(a) + .02 * a / PI; } };
  if (s === 0) half(PI * there(k));
  if (s === 1) {
    if (k < .5) { if (row === 0) { const a = PI * there(k * 2); y = v * Math.cos(a); z = v * Math.sin(a) + .02 * a / PI; } }
    else if (col === 0 || col === 3) { const a = PI * there(k * 2 - 1), d = Math.abs(u) - 1;
      x = Math.sign(u) * (1 + d * Math.cos(a)); z = d * Math.sin(a) + .02 * a / PI; }
  }
  if (s === 2) half(PI * ease(k * 2.5));
  if (s === 3) {
    if (k < .4) half(PI * (1 - ease(k / .4)));
    else if (row === 0) { const a = PI * ease((k - .4) / .6); y = v * Math.cos(a); z = -v * Math.sin(a); }
  }
  if (s >= 4) {
    const front = row === 1, side = front ? 1 : -1;
    y = front ? v : -v;
    const th = s === 4 ? 45 * rad * ease(k) : s === 5 ? lerp(45, 90, ease(k)) * rad : PI / 2;
    const a = Math.cos(th), d = Math.sin(th);
    const P = [[-1 - a, 0], [-a, 0], [0, side * d], [a, 0], [a + 1, 0]];
    [x, z] = P[u + 2];
    if (s >= 6) { // semua "sayap" X dirapatkan jadi buku
      const q = s === 6 ? ease(k) : 1;
      const spine = [u === -1, u === -1 || (u === 0 && col === 2), u === 1 || (u === 0 && col === 1), u === 1];
      const r = spine[col] ? 0 : 1;
      const [from, to] = col === 0 ? [-180, -1.5] : col === 3 ? [0, .5] : front ? [90, 1.5] : [-90, -.5];
      const ang = lerp(from, to, q) * rad;
      x = r * Math.cos(ang); z = r * Math.sin(ang);
    }
  }
  return new THREE.Vector3(x, y + H / 2 * (s >= 4 ? 1 : s === 3 ? ease((k - .4) / .6) : 0), z);
}

let el, renderer, scene, camera, group, panels, cut, raf, t = 0, playing = false, last = 0, yaw = 0, pitch = 0;
let lastW = 0, lastH = 0, lastStepIdx = -1, lastPlayingState = null;

const FV_ICONS = {
  play: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
  pause: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>',
  reset: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  close: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
};

function isLightMode() {
  return window.ZineTheme
    ? window.ZineTheme.isLight()
    : Boolean(document.getElementById('screen-editor')?.classList.contains('editor-light-mode'));
}

function injectStyles() {
  const existing = document.getElementById('foldview-styles');
  if (existing) existing.remove();

  const style = document.createElement('style');
  style.id = 'foldview-styles';
  style.textContent = `
    .foldview-overlay {
      position: fixed;
      inset: 0;
      z-index: 10000;
      background: radial-gradient(circle at 50% 45%, #14151a 0%, #0a0b0e 100%);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      display: none;
      flex-direction: column;
      font-family: var(--font-ui);
      color: #ffffff;
      user-select: none;
    }
    .foldview-overlay.is-open {
      display: flex;
    }
    .foldview-container {
      position: relative;
      width: 100vw;
      height: 100vh;
      height: 100dvh;
      max-width: 1360px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 16px 28px;
      box-sizing: border-box;
    }
    .fv-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      z-index: 10;
      flex-shrink: 0;
    }
    .fv-head-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1 1 auto;
    }
    .fv-badge {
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
      white-space: nowrap;
      flex-shrink: 0;
    }
    .fv-title {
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
    .fv-step-indicator {
      font-family: var(--font-ui);
      font-size: 11px;
      color: rgba(255, 255, 255, 0.65);
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.12);
      padding: 3px 8px;
      border-radius: 6px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .fv-head-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .fv-tool-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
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
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .fv-tool-btn:hover {
      background: rgba(255, 255, 255, 0.16);
      border-color: rgba(255, 255, 255, 0.3);
    }
    .fv-tool-btn.primary {
      background: #ffffff;
      border-color: #ffffff;
      color: #000000;
      font-weight: 700;
    }
    .fv-tool-btn.primary:hover {
      background: #e6e6e6;
      border-color: #e6e6e6;
    }
    .fv-close-btn {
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
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .fv-close-btn:hover {
      background: rgba(255, 255, 255, 0.18);
      border-color: rgba(255, 255, 255, 0.35);
    }
    .fv-stage {
      position: relative;
      flex: 1;
      min-height: 0;
      touch-action: none;
      cursor: grab;
    }
    .fv-stage:active {
      cursor: grabbing;
    }
    .fv-stage canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
    .fv-footer {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      z-index: 10;
      flex-shrink: 0;
      padding-top: 6px;
    }
    .fv-range-wrap {
      width: min(460px, 90vw);
      display: flex;
      align-items: center;
    }
    .fv-range {
      -webkit-appearance: none;
      appearance: none;
      width: 100%;
      height: 6px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: linear-gradient(90deg, #ffffff var(--fv-fill, 0%), rgba(255, 255, 255, 0.1) var(--fv-fill, 0%));
      outline: none;
      cursor: pointer;
    }
    .fv-range::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #ffffff;
      border: 2px solid #0a0b0e;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
      cursor: pointer;
    }
    .fv-range::-moz-range-thumb {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #ffffff;
      border: 2px solid #0a0b0e;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
      cursor: pointer;
    }
    .fv-step-pills {
      display: flex;
      align-items: center;
      gap: 5px;
      background: rgba(255, 255, 255, 0.06);
      padding: 4px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      max-width: 100%;
      overflow-x: auto;
      scrollbar-width: none;
      box-sizing: border-box;
    }
    .fv-step-pills::-webkit-scrollbar {
      display: none;
    }
    .fv-pill {
      background: transparent;
      border: none;
      color: rgba(255, 255, 255, 0.65);
      font-family: var(--font-ui);
      font-size: 11px;
      font-weight: 600;
      min-width: 34px;
      height: 26px;
      padding: 0 10px;
      border-radius: 6px;
      cursor: pointer;
      flex-shrink: 0;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .fv-pill:hover {
      color: #ffffff;
      background: rgba(255, 255, 255, 0.12);
    }
    .fv-pill.active {
      background: #ffffff;
      color: #0a0a0e;
      font-weight: 700;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
    }
    .fv-footer-hint {
      font-family: var(--font-ui);
      font-size: 11px;
      color: rgba(255, 255, 255, 0.42);
      text-align: center;
    }

    /* Light Mode (follows Landing Page / Zine Editor theme) */
    .foldview-overlay.editor-light-mode {
      background: radial-gradient(circle at 50% 45%, #f5f5f7 0%, #e4e4e9 100%);
      color: #18181b;
    }
    .foldview-overlay.editor-light-mode .fv-badge {
      background: rgba(24, 24, 27, 0.06);
      color: #18181b;
      border-color: rgba(24, 24, 27, 0.14);
    }
    .foldview-overlay.editor-light-mode .fv-title {
      color: #18181b;
    }
    .foldview-overlay.editor-light-mode .fv-step-indicator {
      color: #52525b;
      background: rgba(24, 24, 27, 0.05);
      border-color: rgba(24, 24, 27, 0.12);
    }
    .foldview-overlay.editor-light-mode .fv-tool-btn,
    .foldview-overlay.editor-light-mode .fv-close-btn {
      background: rgba(255, 255, 255, 0.84);
      border-color: #d4d4d8;
      color: #18181b;
    }
    .foldview-overlay.editor-light-mode .fv-tool-btn:hover,
    .foldview-overlay.editor-light-mode .fv-close-btn:hover {
      background: #18181b;
      border-color: #18181b;
      color: #ffffff;
    }
    .foldview-overlay.editor-light-mode .fv-tool-btn.primary {
      background: #18181b;
      border-color: #18181b;
      color: #ffffff;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.16);
    }
    .foldview-overlay.editor-light-mode .fv-tool-btn.primary:hover {
      background: #27272a;
      border-color: #27272a;
    }
    .foldview-overlay.editor-light-mode .fv-range {
      border-color: #d4d4d8;
      background: linear-gradient(90deg, #18181b var(--fv-fill, 0%), rgba(24, 24, 27, 0.12) var(--fv-fill, 0%));
    }
    .foldview-overlay.editor-light-mode .fv-range::-webkit-slider-thumb {
      background: #18181b;
      border-color: #ffffff;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
    }
    .foldview-overlay.editor-light-mode .fv-range::-moz-range-thumb {
      background: #18181b;
      border-color: #ffffff;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
    }
    .foldview-overlay.editor-light-mode .fv-step-pills {
      background: rgba(255, 255, 255, 0.78);
      border-color: #d4d4d8;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.06);
    }
    .foldview-overlay.editor-light-mode .fv-pill {
      color: #52525b;
    }
    .foldview-overlay.editor-light-mode .fv-pill:hover {
      color: #18181b;
      background: rgba(24, 24, 27, 0.07);
    }
    .foldview-overlay.editor-light-mode .fv-pill.active {
      background: #18181b;
      color: #ffffff;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16);
    }
    .foldview-overlay.editor-light-mode .fv-footer-hint {
      color: #62626a;
    }

    @media (max-width: 768px) {
      .foldview-container {
        padding: 12px 14px calc(14px + env(safe-area-inset-bottom, 0px));
      }
      .fv-header {
        flex-wrap: wrap;
        gap: 10px;
      }
      .fv-head-left {
        width: 100%;
        padding-right: 40px;
        box-sizing: border-box;
      }
      .fv-head-right {
        width: 100%;
        justify-content: flex-start;
      }
      .fv-close-btn {
        position: absolute;
        top: 12px;
        right: 14px;
        z-index: 20;
      }
      .fv-step-indicator {
        display: none;
      }
      .fv-title {
        font-size: 13px;
      }
      .fv-badge {
        font-size: 10px;
        padding: 3px 7px;
      }
      .fv-pill {
        min-width: 30px;
        padding: 0 8px;
      }
    }
  `;
  document.head.appendChild(style);
}

function build() {
  injectStyles();
  el = document.createElement('div');
  el.id = 'foldviewOverlay';
  el.className = 'foldview-overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', '3D fold preview');
  el.innerHTML = `
    <div class="foldview-container">
      <header class="fv-header">
        <div class="fv-head-left">
          <span class="fv-badge">fold preview</span>
          <strong class="fv-title" data-cap></strong>
          <span class="fv-step-indicator" data-step-ind>Step 1 / 8</span>
        </div>
        <div class="fv-head-right">
          <button type="button" class="fv-tool-btn primary" data-play>
            <span data-play-icon>${FV_ICONS.pause}</span>
            <span data-play-label>pause</span>
          </button>
          <button type="button" class="fv-tool-btn" data-reset title="Reset camera angle">
            ${FV_ICONS.reset}
            <span>reset view</span>
          </button>
          <button type="button" class="fv-close-btn" data-close aria-label="Close fold preview">
            ${FV_ICONS.close}
          </button>
        </div>
      </header>
      <main class="fv-stage" data-stage></main>
      <footer class="fv-footer">
        <div class="fv-range-wrap">
          <input class="fv-range" data-range type="range" min="0" max="8" step="0.005" value="0" aria-label="fold progress">
        </div>
        <div class="fv-step-pills" role="tablist" aria-label="fold steps">
          ${STEPS.map((s, i) => `<button type="button" class="fv-pill" data-step="${i}" title="${i + 1}. ${s}">${i + 1}</button>`).join('')}
        </div>
        <div class="fv-footer-hint">Drag to rotate 3D · Click steps 1–8 to jump · Esc to close</div>
      </footer>
    </div>
  `;
  document.body.appendChild(el);
  const q = s => el.querySelector(s);
  q('[data-close]').onclick = close;
  q('[data-play]').onclick = () => { if (!playing && t >= 8) t = 0; playing = !playing; };
  q('[data-reset]').onclick = () => { yaw = 0; pitch = 0; };
  q('[data-range]').oninput = e => { playing = false; t = +e.target.value; };
  el.querySelectorAll('[data-step]').forEach(n => n.onclick = () => { t = +n.dataset.step; playing = 'step'; });
  const stage = q('[data-stage]');
  let drag;
  stage.onpointerdown = e => { drag = [e.clientX, e.clientY]; stage.setPointerCapture(e.pointerId); };
  stage.onpointerup = stage.onpointercancel = () => drag = null;
  stage.onpointermove = e => { if (!drag) return; yaw += (e.clientX - drag[0]) * .008; pitch += (e.clientY - drag[1]) * .008; drag = [e.clientX, e.clientY]; };
  addEventListener('keydown', e => { if (e.key === 'Escape' && el && el.classList.contains('is-open')) close(); });
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  stage.appendChild(renderer.domElement);
  renderer.domElement.style.display = 'block';
  camera = new THREE.PerspectiveCamera(32, 1, .1, 100);
}

function makeScene(pages) {
  scene = new THREE.Scene(); group = new THREE.Group(); scene.add(group);
  panels = CELLS.map(([row, col], i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    // baris atas dicetak terbalik pada lembar
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(row ? [0,1, 0,0, 1,1, 1,0] : [1,0, 1,1, 0,0, 0,1]), 2));
    g.setIndex([0,1,2, 2,1,3]);
    const map = new THREE.TextureLoader().load(pages[i].dataUrl);
    group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map })));
    group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xf1f0ea, side: THREE.BackSide })));
    const edge = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x777770 }));
    group.add(edge);
    return { row, col, g, edge };
  });
  cut = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xd92d20, depthTest: false }));
  group.add(cut);
}

function pose() {
  for (const { row, col, g, edge } of panels) {
    const u = col - 2, top = row ? 0 : H, bot = row ? -H : 0;
    const c = [[u, top], [u, bot], [u + 1, top], [u + 1, bot]].map(([a, b]) => point(a, b, row, col, t));
    const n = c[1].clone().sub(c[0]).cross(c[2].clone().sub(c[0])).normalize().multiplyScalar(.004);
    c.forEach((p, i) => { p.add(n); g.attributes.position.setXYZ(i, p.x, p.y, p.z); });
    g.attributes.position.needsUpdate = true; g.computeBoundingSphere();
    edge.geometry.setFromPoints([c[0], c[1], c[3], c[2]]);
  }
  // garis gunting muncul di langkah 3
  cut.visible = t >= 2 && t < 3;
  if (cut.visible) {
    const p = point(0, 0, 1, 1, t), end = point(-1, 0, 1, 1, t).lerp(point(1, 0, 1, 2, t), .5);
    cut.geometry.setFromPoints([p, p.clone().lerp(end, clamp((t - 2.4) / .5))]);
  }
  // kamera: tampak depan saat datar, dari atas saat bentuk X
  const up = ease(t - 3.6) * (1 - ease(t - 6.3));
  const ry = yaw + lerp(0, -.5, up), rx = Math.max(-1.5, Math.min(1.5, pitch + lerp(.12, .85, up)));
  const box = new THREE.Box3();
  panels.forEach(p => box.expandByObject(group.children[panels.indexOf(p) * 3]));
  const mid = box.getCenter(new THREE.Vector3());
  const dist = Math.max(8, 9 / Math.max(camera.aspect, .1));
  camera.position.set(Math.sin(ry) * Math.cos(rx), Math.sin(rx), Math.cos(ry) * Math.cos(rx)).multiplyScalar(dist).add(mid);
  camera.lookAt(mid);
}

function loop(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (playing) {
    const stop = playing === 'step' ? Math.floor(t) + 1 : 8;
    const next = t + dt / 2.2;
    if (next >= stop) { t = stop === 8 ? 8 : stop - .001; playing = false; } else t = next;
  }
  const stage = renderer.domElement.parentNode, w = stage.clientWidth, h = stage.clientHeight;
  if (w > 0 && h > 0 && (w !== lastW || h !== lastH)) {
    lastW = w; lastH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  pose(); renderer.render(scene, camera);
  const s = Math.min(7, Math.floor(t));
  if (s !== lastStepIdx) {
    lastStepIdx = s;
    el.querySelector('[data-cap]').textContent = `${s + 1}. ${STEPS[s]}`;
    const ind = el.querySelector('[data-step-ind]');
    if (ind) ind.textContent = `Step ${s + 1} / 8`;
    el.querySelectorAll('[data-step]').forEach((btn, i) => {
      const isAct = i === s;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    });
  }
  const rangeEl = el.querySelector('[data-range]');
  if (rangeEl) {
    rangeEl.value = t;
    rangeEl.style.setProperty('--fv-fill', `${Math.max(0, Math.min(100, (t / 8) * 100)).toFixed(2)}%`);
  }
  const isPlayingNow = Boolean(playing);
  if (isPlayingNow !== lastPlayingState) {
    lastPlayingState = isPlayingNow;
    const pIcon = el.querySelector('[data-play-icon]');
    const pLabel = el.querySelector('[data-play-label]');
    if (pIcon) pIcon.innerHTML = isPlayingNow ? FV_ICONS.pause : FV_ICONS.play;
    if (pLabel) pLabel.textContent = isPlayingNow ? 'pause' : 'play';
  }
  raf = requestAnimationFrame(loop);
}

function open() {
  const toast = m => window.ZineApp?.toast?.(m);
  if (!window.THREE) return toast('3D library failed to load');
  if ((window.ZineApp?.getFormat?.() || 'zine8') !== 'zine8') return toast('Fold preview is only for the 8-page mini zine');
  const pages = window.ZineFlipbook?.getPages?.();
  if (!pages || pages.length !== 8) return toast('Canvas is not ready yet');
  if (!el) build();
  el.classList.toggle('editor-light-mode', isLightMode());
  makeScene(pages);
  t = yaw = pitch = 0; lastW = lastH = 0; lastStepIdx = -1; lastPlayingState = null;
  playing = true;
  el.classList.add('is-open');
  document.body.style.overflow = 'hidden';
  last = performance.now(); raf = requestAnimationFrame(loop);
}

function close() {
  cancelAnimationFrame(raf);
  playing = false;
  if (el) el.classList.remove('is-open');
  document.body.style.overflow = '';
  if (scene) {
    scene.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
  }
}

document.querySelector('#btn-fold')?.addEventListener('click', open);
})();

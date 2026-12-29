// Pen Plotter Studio: Objects on the bed, zoom and pan
/* =========================================================================
   4. MAIN BED OBJECTS, RENDERING, INTERACTION & MARLIN G-CODE
   ========================================================================= */
function getSelectedObject() {
  return state.drawnObjects.find(o => o.id === state.selectedObjId) || null;
}

function createObjectFromPaths(type, rawPaths) {
  const b = getBounds(rawPaths);
  const w = Math.max(0.1, b.w);
  const h = Math.max(0.1, b.h);
  const normPaths = mapPathsKeepFill(rawPaths, path =>
    path.map(p => ({ nx: (p.x - b.minX) / w, ny: (p.y - b.minY) / h }))
  );
  return {
    id: nextObjId++,
    type,
    x: b.minX,
    y: b.minY,
    w,
    h,
    aspect: w / h,
    pen: rawPaths.some(p => p._pen) ? null : state.activePen,
    normPaths
  };
}

function createExactShapeObject(type, x, y, w, h) {
  if (type === 'rect') {
    return {
      id: nextObjId++, type: 'rect', pen: state.activePen, x, y, w, h, aspect: w / h,
      normPaths: [[{ nx: 0, ny: 0 }, { nx: 1, ny: 0 }, { nx: 1, ny: 1 }, { nx: 0, ny: 1 }, { nx: 0, ny: 0 }]]
    };
  }
  if (type === 'circle') {
    const steps = 96;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      pts.push({ nx: 0.5 + 0.5 * Math.cos(ang), ny: 0.5 + 0.5 * Math.sin(ang) });
    }
    return { id: nextObjId++, type: 'circle', pen: state.activePen, x, y, w, h, aspect: w / h, normPaths: [pts] };
  }
  if (type === 'line') {
    return {
      id: nextObjId++, type: 'line', pen: state.activePen, x, y, w, h, aspect: w / Math.max(0.1, h),
      normPaths: [[{ nx: 0, ny: 0 }, { nx: 1, ny: 1 }]]
    };
  }
  return null;
}

function objectToWorldPaths(obj) {
  return mapPathsKeepFill(obj.normPaths, poly =>
    poly.map(p => ({ x: obj.x + p.nx * obj.w, y: obj.y + p.ny * obj.h }))
  );
}

function selectObject(id) {
  state.selectedObjId = id;
  syncObjectPanel();
  render();
}

function syncObjectPanel() {
  const obj = getSelectedObject();
  const panel = document.getElementById('objectControlsPanel');
  updatePenUi(getSettings());
  if (!obj) {
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  document.getElementById('objTypeLabel').textContent = TYPE_NAMES[obj.type] || 'Object';
  document.getElementById('objW').value = Number(obj.w.toFixed(2));
  document.getElementById('objH').value = Number(obj.h.toFixed(2));
  document.getElementById('objX').value = Number(obj.x.toFixed(2));
  document.getElementById('objY').value = Number(obj.y.toFixed(2));
}

/* ZOOMEN EN SCHUIVEN op het bed. zoom 1 = hele bed past; pan = verschuiving in pixels */
const VIEW_PAD = { L: 38, R: 18, T: 26, B: 32 }, ZOOM_MIN = 0.5, ZOOM_MAX = 40;
const view = { zoom: 1, panX: 0, panY: 0, base: 2.5, w: 600, h: 600, panning: null, pinch: null, space: false, raf: 0 };
function applyView(s) {
  const px = view.base * view.zoom, bw = s.bedX * px, bh = s.bedY * px;
  const fitX = VIEW_PAD.L + (view.w - VIEW_PAD.L - VIEW_PAD.R - bw) / 2, fitY = VIEW_PAD.T + (view.h - VIEW_PAD.T - VIEW_PAD.B - bh) / 2;
  const keep = 80;                                       // altijd een stukje bed in beeld houden
  state.padL = Math.max(keep - bw, Math.min(view.w - keep, fitX + view.panX));
  state.padT = Math.max(keep - bh, Math.min(view.h - keep, fitY + view.panY));
  view.panX = state.padL - fitX; view.panY = state.padT - fitY;
  state.pxPerMm = px;
  document.getElementById('btnZoomReset').textContent = `${Math.round(view.zoom * 100)}%`;
}
function redrawView() {
  if (view.raf) return;
  view.raf = requestAnimationFrame(() => { view.raf = 0; render(); });
}
// Zoom zo dat het punt onder de muis op zijn plek blijft
function zoomAt(factor, x = view.w / 2, y = view.h / 2) {
  const s = getSettings(), mm = pxToMm(x, y, s);
  view.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, view.zoom * factor));
  applyView(s);
  const q = mmToPx(mm.x, mm.y, s);
  view.panX += x - q.x; view.panY += y - q.y;
  applyView(s); redrawView();
}
function panBy(dx, dy) { view.panX += dx; view.panY += dy; applyView(getSettings()); redrawView(); }
function resetView() { view.zoom = 1; view.panX = view.panY = 0; applyView(getSettings()); redrawView(); }
function toolCursor() { return view.space ? 'grab' : state.tool === 'select' ? 'default' : 'crosshair'; }
function startPan(e) { view.panning = { x: e.clientX, y: e.clientY }; canvas.style.cursor = 'grabbing'; }

function initView() {
  const typing = () => document.activeElement && (/^(TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || (document.activeElement.tagName === 'INPUT' && !/^(range|checkbox|radio)$/.test(document.activeElement.type)));
  const busy = () => typing() || hwState.open || window.__artStudioOpen || document.querySelector('.modal-backdrop:not(.hidden)');
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const p = getPointerPx(e), unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    zoomAt(Math.exp(-Math.max(-240, Math.min(240, e.deltaY * unit)) * (e.ctrlKey ? 0.008 : 0.0018)), p.x, p.y);
  }, { passive: false });
  window.addEventListener('mousemove', e => {
    if (!view.panning) return;
    const dx = e.clientX - view.panning.x, dy = e.clientY - view.panning.y;
    view.panning = { x: e.clientX, y: e.clientY };
    panBy(dx, dy);
  });
  const endPan = () => { if (view.panning) { view.panning = null; canvas.style.cursor = toolCursor(); } };
  window.addEventListener('mouseup', endPan);
  window.addEventListener('blur', () => { view.space = false; endPan(); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('auxclick', e => e.preventDefault());
  // Twee vingers: zoomen en schuiven tegelijk
  const two = (e) => {
    const r = canvas.getBoundingClientRect(), [a, b] = e.touches;
    return { x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top, d: Math.max(10, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) };
  };
  window.addEventListener('touchmove', e => {
    if (view.pinch && e.touches.length === 2) {
      e.preventDefault();
      const n = two(e), o = view.pinch; view.pinch = n;
      panBy(n.x - o.x, n.y - o.y); zoomAt(n.d / o.d, n.x, n.y);
    } else if (view.panning && e.touches.length === 1) {
      e.preventDefault();
      const t = e.touches[0], o = view.panning; view.panning = { x: t.clientX, y: t.clientY };
      panBy(t.clientX - o.x, t.clientY - o.y);
    }
  }, { passive: false });
  view.startPinch = (e) => { view.panning = null; view.pinch = two(e); };
  const endTouch = (e) => { if (!e.touches.length) { view.pinch = null; view.panning = null; } };
  window.addEventListener('touchend', endTouch); window.addEventListener('touchcancel', endTouch);
  window.addEventListener('keydown', e => {
    if (busy() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space' && !/^(BUTTON|INPUT)$/.test(document.activeElement.tagName)) {
      e.preventDefault(); view.space = true; if (!view.panning) canvas.style.cursor = 'grab';
    } else if (e.key === '+' || e.key === '=') zoomAt(1.25);
    else if (e.key === '-') zoomAt(0.8);
    else if (e.key === '0') resetView();
  });
  window.addEventListener('keyup', e => { if (e.code === 'Space') { view.space = false; if (!view.panning) canvas.style.cursor = toolCursor(); } });
  document.getElementById('btnZoomIn').addEventListener('click', () => zoomAt(1.4));
  document.getElementById('btnZoomOut').addEventListener('click', () => zoomAt(1 / 1.4));
  document.getElementById('btnZoomReset').addEventListener('click', resetView);
}

function resizeCanvas() {
  const s = getSettings();
  const availW = Math.max(280, canvasStage.clientWidth - 20);
  const shell = window.matchMedia('(min-width: 1181px)').matches;
  const availH = shell ? Math.max(260, canvasStage.clientHeight - 20) : Math.min(window.innerHeight * 0.70, 680);
  view.base = Math.max(0.8, Math.min((availW - VIEW_PAD.L - VIEW_PAD.R) / s.bedX, (availH - VIEW_PAD.T - VIEW_PAD.B) / s.bedY));
  const cssW = Math.round(availW);
  const cssH = Math.round(shell ? availH : Math.min(availH, s.bedY * view.base + VIEW_PAD.T + VIEW_PAD.B));
  view.w = cssW; view.h = cssH;
  applyView(s);
  const dpr = window.devicePixelRatio || 1;

  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  render();
}

function mmToPx(xMm, yMm, s) {
  return { x: state.padL + xMm * state.pxPerMm, y: state.padT + (s.bedY - yMm) * state.pxPerMm };
}
function pxToMm(xPx, yPx, s) {
  return { x: (xPx - state.padL) / state.pxPerMm, y: s.bedY - (yPx - state.padT) / state.pxPerMm };
}
function getBoxHandlesPx(box, s) {
  return {
    nw: mmToPx(box.x, box.y + box.h, s),
    ne: mmToPx(box.x + box.w, box.y + box.h, s),
    sw: mmToPx(box.x, box.y, s),
    se: mmToPx(box.x + box.w, box.y, s)
  };
}

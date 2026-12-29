// Pen Plotter Studio: Maths, smoothing, path order, settings storage
/* =========================================================================
   3. SHARED MATH, SMOOTHING, OPTIMIZATION & STORAGE
   ========================================================================= */
function numSet(id, def, min, max) {
  const v = parseFloat(document.getElementById(id).value);
  return Math.min(max, Math.max(min, Number.isFinite(v) ? v : def));
}
function getSettings() {
  return {
    bedX: Math.max(50, parseFloat(document.getElementById('setBedX').value) || 220),
    bedY: Math.max(50, parseFloat(document.getElementById('setBedY').value) || 246),
    homeX: (() => { const v = parseFloat(document.getElementById('setHomeX').value); return Number.isFinite(v) ? v : 218; })(),
    homeY: (() => { const v = parseFloat(document.getElementById('setHomeY').value); return Number.isFinite(v) ? v : -246; })(),
    invertY: document.getElementById('setInvertY').checked,
    useG92: document.getElementById('setG92').checked,
    offX: parseFloat(document.getElementById('setOffX').value) || 0,
    offY: parseFloat(document.getElementById('setOffY').value) || 0,
    servoPin: parseInt(document.getElementById('setServoPin').value, 10) || 1,
    penUp: parseInt(document.getElementById('setPenUp').value, 10) || 95,
    penDown: parseInt(document.getElementById('setPenDown').value, 10) || 65,
    delay: Math.max(0, (() => { const v = parseInt(document.getElementById('setDelay').value, 10); return Number.isFinite(v) ? v : 100; })()),
    drawF: Math.max(50, parseInt(document.getElementById('setDrawF').value, 10) || 4500),
    travelF: Math.max(50, parseInt(document.getElementById('setTravelF').value, 10) || 5500),
    useM400: document.getElementById('setM400').checked,
    optimize: document.getElementById('setOptimize').checked,
    fillOrder: document.getElementById('setFillOrder').value || 'outline_first',
    margin: numSet('setMargin', 0, 0, 100),
    accelOn: document.getElementById('setAccelOn').checked,
    accelDraw: Math.round(numSet('setAccelDraw', 500, 20, 20000)),
    accelTravel: Math.round(numSet('setAccelTravel', 1000, 20, 20000)),
    corners: document.getElementById('setCorners').checked,
    cornerMode: document.getElementById('setCornerMode').value === 'stop' ? 'stop' : 'lift',
    cornerAngle: numSet('setCornerAngle', 45, 5, 175),
    cornerSpace: numSet('setCornerSpace', 1, 0, 50),
    cornerDwell: Math.round(numSet('setCornerDwell', 50, 0, 5000)),
    cornerUpMs: Math.round(numSet('setCornerUpMs', 100, 0, 5000)),
    cornerDownMs: Math.round(numSet('setCornerDownMs', 100, 0, 5000)),
    cornerLift: numSet('setCornerLift', 100, 20, 100),
    cornerOver: numSet('setCornerOver', 0, 0, 5),
    cornerSlow: numSet('setCornerSlow', 100, 10, 100),
    cornerSlowMm: numSet('setCornerSlowMm', 2, 0.1, 50),
    cornerFill: document.getElementById('setCornerFill').checked,
    passes: Math.round(numSet('setPasses', 1, 1, 10)),
    bridge: numSet('setBridge', 0, 0, 10),
    minPath: numSet('setMinPath', 0, 0, 100),
    startCode: document.getElementById('setStartCode').value,
    endCode: document.getElementById('setEndCode').value,
    useM84: document.getElementById('setM84').checked,
    useM282: document.getElementById('setM282').checked,
    music: document.getElementById('setMusic').checked,
    musicSong: document.getElementById('setMusicSong').value || 'klaar',
    musicTempo: parseFloat(document.getElementById('setMusicTempo').value) || 1,
    musicOctave: parseInt(document.getElementById('setMusicOctave').value, 10) || 0,
    musicBoost: parseFloat(document.getElementById('setMusicBoost').value) || 1,
    musicMotors: document.getElementById('setMusicMotors').value || 'both',
    stepsX: Math.max(1, parseFloat(document.getElementById('setStepsX').value) || 80),
    stepsY: Math.max(1, parseFloat(document.getElementById('setStepsY').value) || 80),
    multicolor: document.getElementById('setMulticolor').checked,
    pens: readPens(),
    colorMode: document.getElementById('setColorMode').value === 'pause' ? 'pause' : 'files',
    colorPause: document.getElementById('setColorPause').value,
    colorOwn: document.getElementById('setColorOwn').value,
    colorHome: document.getElementById('setColorHome').checked,
    colorBeep: document.getElementById('setColorBeep').checked,
    showTravel: document.getElementById('chkShowTravel').checked
  };
}

let toastTimer = null;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function fmt(n) { return Number(n.toFixed(3)).toString(); }
// drawing mm (paper X0 Y0 bottom-left) -> machine coordinates (Y can run negative when "Y-as omgekeerd" is on)
function machX(s, x) { return x + s.offX; }
function machY(s, y) { return s.invertY ? s.offY - y : y + s.offY; }
// machine -> drawing (used to show Home on the preview)
function drawY(s, my) { return s.invertY ? s.offY - my : my - s.offY; }

// Machine-instellingen (bed, home, offset, servo, snelheid) onthouden in de browser
const MACHINE_STORAGE_KEY = 'plotter_machine_settings_v3';
const MACHINE_IDS = ['setBedX', 'setBedY', 'setHomeX', 'setHomeY', 'setOffX', 'setOffY', 'setServoPin', 'setDelay', 'setPenUp', 'setPenDown', 'setDrawF', 'setTravelF', 'setM400', 'setOptimize', 'setFillOrder', 'setM84', 'setM282', 'setInvertY', 'setG92', 'setMusic', 'setMusicSong', 'setMusicTempo', 'setMusicOctave', 'setMusicMotors', 'setMusicBoost', 'setStepsX', 'setStepsY',
  'setMulticolor', 'setPens', 'setColorMode', 'setColorPause', 'setColorOwn', 'setColorHome', 'setColorBeep',
  'setMargin', 'setAccelOn', 'setAccelDraw', 'setAccelTravel', 'setCorners', 'setCornerMode', 'setCornerAngle', 'setCornerSpace', 'setCornerDwell', 'setCornerUpMs', 'setCornerDownMs', 'setCornerLift', 'setCornerOver', 'setCornerSlow', 'setCornerSlowMm', 'setCornerFill', 'setPasses', 'setBridge', 'setMinPath', 'setStartCode', 'setEndCode'];
let machineSaveTimer = null;
function scheduleSaveMachineSettings() {
  clearTimeout(machineSaveTimer);
  machineSaveTimer = setTimeout(saveMachineSettingsNow, 400);
}
function saveMachineSettingsNow() {
  clearTimeout(machineSaveTimer);
  try {
    const o = {};
    for (const id of MACHINE_IDS) { const el = document.getElementById(id); if (el) o[id] = el.type === 'checkbox' ? el.checked : el.value; }
    localStorage.setItem(MACHINE_STORAGE_KEY, JSON.stringify(o));
  } catch {}
}
// config.js (los bestand, mag ontbreken) bepaalt de standaardwaarden; wat iemand in de app wijzigt gaat daarna voor
const cfgKey = (id) => id.charAt(3).toLowerCase() + id.slice(4);          // setBedX -> bedX
(function applyConfig() {
  const c = window.PLOTTER_CONFIG;
  if (!c || typeof c !== 'object') return;
  for (const id of MACHINE_IDS) {
    const el = document.getElementById(id), v = c[cfgKey(id)];
    if (!el || v === undefined || v === null) continue;
    if (el.type === 'checkbox') el.checked = el.defaultChecked = !!v;
    else if (el.tagName === 'SELECT') {
      const o = [...el.options].find(x => x.value === String(v));
      if (o) { for (const x of el.options) x.defaultSelected = x === o; el.value = o.value; }
    } else { const t = typeof v === 'object' ? JSON.stringify(v) : String(v); el.defaultValue = t; el.value = t; }
  }
})();
function buildConfigFile() {
  const o = {};
  for (const id of MACHINE_IDS) {
    const el = document.getElementById(id);
    if (!el || (id === 'setMusicSong' && !Object.prototype.hasOwnProperty.call(MUSIC_SONGS, el.value))) continue;
    if (id === 'setPens') { o.pens = readPens(); continue; }
    o[cfgKey(id)] = el.type === 'checkbox' ? el.checked : (el.type === 'number' || el.type === 'range') && el.value !== '' ? Number(el.value) : el.value;
  }
  return '// Pen Plotter Studio: default settings for this plotter.\n// Put this file next to index.html.\nwindow.PLOTTER_CONFIG = ' + JSON.stringify(o, null, 2) + ';\n';
}
(function loadMachineSettings() {
  try {
    const o = JSON.parse(localStorage.getItem(MACHINE_STORAGE_KEY) || 'null');
    if (!o) return;
    for (const id of MACHINE_IDS) {
      const el = document.getElementById(id);
      if (!el || o[id] === undefined) continue;
      if (el.type === 'checkbox') el.checked = !!o[id]; else el.value = o[id];
    }
    if (!getSong(document.getElementById('setMusicSong').value)) document.getElementById('setMusicSong').value = 'klaar';
  } catch {}
})();
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
// Vul-/arceerlijnen krijgen een markering (_fill) zodat de volgorde omtrek ↔ vulling instelbaar is
function markFill(p) { if (p) p._fill = true; return p; }
function keepFill(src, dst) { if (src && dst) { if (src._fill) dst._fill = true; if (src._pen) dst._pen = src._pen; } return dst; }
function mapPathsKeepFill(paths, fn) { return paths.map((p, i) => keepFill(p, fn(p, i))); }
// Omtrek en vulling apart samenvoegen (anders raken ze aan elkaar vast)
function joinPathsByRole(paths, tol) {
  if (paths.some(p => p._pen)) {                         // elke kleur apart samenvoegen
    const byPen = new Map();
    for (const p of paths) { if (!byPen.has(p._pen)) byPen.set(p._pen, []); byPen.get(p._pen).push(p); }
    return [...byPen].flatMap(([pen, list]) => joinPathsByRole(list.map(p => { p._pen = undefined; return p; }), tol).map(p => { p._pen = pen; return p; }));
  }
  const outl = [], fill = [];
  for (const p of paths) (p._fill ? fill : outl).push(p);
  if (!fill.length) return joinPaths(paths, tol);
  return joinPaths(outl, tol).concat(joinPaths(fill, tol).map(markFill));
}
function pathLength(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]);
  return l;
}
function clampToBed(p, s) {
  return { x: Math.max(0, Math.min(s.bedX, p.x)), y: Math.max(0, Math.min(s.bedY, p.y)) };
}
function mulberry32(a) {
  return function() {
    let t = a += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Natural handwriting variation: every occurrence of a letter gets its own slightly different shape ----
function gaussRng(rng) { return (rng() + rng() + rng() - 1.5) / 0.75; }   // ~N(0,1) clipped to +-2
function varyGlyphStrokes(strokes, gw, rng, amt) {
  // strokes: [[ [nx,ny], ... ], ...] in glyph units (x 0..gw, y 0..1). amt: 0..1
  if (!strokes || amt <= 0.001) return strokes;
  const A = amt;
  // global per-letter transform: size, aspect, rotation, shear
  const sx = 1 + gaussRng(rng) * 0.05 * A, sy = 1 + gaussRng(rng) * 0.05 * A;
  const rot = gaussRng(rng) * 0.045 * A, shear = gaussRng(rng) * 0.06 * A;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  // smooth low-frequency warp field (two waves per axis, random phase/frequency)
  const f = () => 2.2 + rng() * 3.2, ph = () => rng() * Math.PI * 2;
  const wx1 = { f: f(), p: ph(), a: gaussRng(rng) * 0.032 * A }, wx2 = { f: f(), p: ph(), a: gaussRng(rng) * 0.018 * A };
  const wy1 = { f: f(), p: ph(), a: gaussRng(rng) * 0.026 * A }, wy2 = { f: f(), p: ph(), a: gaussRng(rng) * 0.014 * A };
  const cx = gw / 2, cy = 0.5;
  const out = [];
  for (const st of strokes) {
    if (!st || st.length < 1) continue;
    // per-stroke small offset (crossbars never land in exactly the same place twice)
    const ox = gaussRng(rng) * 0.016 * A, oy = gaussRng(rng) * 0.016 * A;
    // resample long segments so the warp bends them smoothly (max ~0.07 units per piece)
    const pts = [st[0]];
    for (let i = 1; i < st.length; i++) {
      const a = st[i - 1], b = st[i];
      const n = Math.max(1, Math.min(24, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.07)));
      for (let k = 1; k <= n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    out.push(pts.map(([x, y]) => {
      let dx = wx1.a * Math.sin(wx1.f * y + wx1.p) + wx2.a * Math.sin(wx2.f * x + wx2.p);
      let dy = wy1.a * Math.sin(wy1.f * x + wy1.p) + wy2.a * Math.sin(wy2.f * y + wy2.p);
      let px = (x - cx) * sx, py = (y - cy) * sy;
      px += shear * (0.5 - y);                       // slant like a hand does
      const rx = px * cr - py * sr, ry = px * sr + py * cr;
      return [cx + rx + dx + ox, cy + ry + dy + oy];
    }));
  }
  return out;
}

function parseSheetCharList(str) {
  const seen = new Set();
  const out = [];
  for (const ch of (str || '')) {
    if (/\s/.test(ch)) continue;
    if (!seen.has(ch)) { seen.add(ch); out.push(ch); }
  }
  return out;
}

function getBounds(paths) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const path of paths) {
    for (const p of path) {
      if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
    }
  }
  if (!isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0, w: 0, h: 0 };
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

function smoothPolyline(pts, iterations = 1) {
  if (pts.length < 4 || iterations <= 0) return pts;
  const isClosed = dist(pts[0], pts[pts.length - 1]) < 0.35;
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    const next = [];
    if (!isClosed) next.push(cur[0]);
    for (let i = 0; i < cur.length - 1; i++) {
      const p0 = cur[i], p1 = cur[i + 1];
      next.push({ x: 0.75 * p0.x + 0.25 * p1.x, y: 0.75 * p0.y + 0.25 * p1.y });
      next.push({ x: 0.25 * p0.x + 0.75 * p1.x, y: 0.25 * p0.y + 0.75 * p1.y });
    }
    if (isClosed && next.length > 0) next.push({ x: next[0].x, y: next[0].y });
    else next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur;
}

function simplifyPolyline(pts, tol) {
  if (pts.length <= 2 || tol <= 0) return pts;
  const sqTol = tol * tol;
  function sqSegDist(p, p1, p2) {
    let x = p1.x, y = p1.y, dx = p2.x - x, dy = p2.y - y;
    if (dx !== 0 || dy !== 0) {
      const t = ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) { x = p2.x; y = p2.y; }
      else if (t > 0) { x += dx * t; y += dy * t; }
    }
    return (p.x - x) ** 2 + (p.y - y) ** 2;
  }
  function dp(arr, first, last, out) {
    let maxSq = sqTol, idx = -1;
    for (let i = first + 1; i < last; i++) {
      const sq = sqSegDist(arr[i], arr[first], arr[last]);
      if (sq > maxSq) { maxSq = sq; idx = i; }
    }
    if (idx !== -1) { dp(arr, first, idx, out); out.push(arr[idx]); dp(arr, idx, last, out); }
  }
  const res = [pts[0]];
  dp(pts, 0, pts.length - 1, res);
  res.push(pts[pts.length - 1]);
  return res;
}

function optimizePaths(paths, startPt = { x: 0, y: 0 }) {
  const n = paths.length;
  if (n <= 1) return paths.map(p => keepFill(p, [...p]));
  if (n < 200) {
    const rem = paths.map(p => keepFill(p, [...p]));
    const out = [];
    let curr = { x: startPt.x, y: startPt.y };
    while (rem.length > 0) {
      let bestIdx = 0, bestDist = Infinity, rev = false;
      for (let i = 0; i < rem.length; i++) {
        const p = rem[i];
        const d0 = dist(curr, p[0]);
        if (d0 < bestDist) { bestDist = d0; bestIdx = i; rev = false; }
        const d1 = dist(curr, p[p.length - 1]);
        if (d1 < bestDist) { bestDist = d1; bestIdx = i; rev = true; }
      }
      const chosen = rem.splice(bestIdx, 1)[0];
      if (rev) chosen.reverse();
      out.push(chosen);
      curr = chosen[chosen.length - 1];
    }
    return out;
  }
  // Snelle nearest-neighbour via ruimtelijk raster (duizenden paden zonder haperen)
  let minX = startPt.x, minY = startPt.y, maxX = startPt.x, maxY = startPt.y;
  for (const p of paths) {
    for (const q of [p[0], p[p.length - 1]]) {
      if (q.x < minX) minX = q.x; if (q.y < minY) minY = q.y;
      if (q.x > maxX) maxX = q.x; if (q.y > maxY) maxY = q.y;
    }
  }
  const spanX = Math.max(1e-3, maxX - minX), spanY = Math.max(1e-3, maxY - minY);
  const cell = Math.max(0.25, Math.sqrt((spanX * spanY) / n) * 1.2);
  const gw = Math.ceil(spanX / cell) + 1, gh = Math.ceil(spanY / cell) + 1;
  const cells = new Array(gw * gh);
  const cx = (x) => Math.min(gw - 1, Math.max(0, Math.floor((x - minX) / cell)));
  const cy = (y) => Math.min(gh - 1, Math.max(0, Math.floor((y - minY) / cell)));
  for (let i = 0; i < n; i++) {
    const p = paths[i];
    for (let e = 0; e < 2; e++) {
      const q = e ? p[p.length - 1] : p[0];
      const k = cy(q.y) * gw + cx(q.x);
      (cells[k] || (cells[k] = [])).push(i * 2 + e);
    }
  }
  const used = new Uint8Array(n);
  const out = [];
  let cur = { x: startPt.x, y: startPt.y };
  const maxR = Math.max(gw, gh);
  for (let done = 0; done < n; done++) {
    const ccx = cx(cur.x), ccy = cy(cur.y);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= maxR; r++) {
      for (let y = ccy - r; y <= ccy + r; y++) {
        if (y < 0 || y >= gh) continue;
        const edgeRow = (y === ccy - r || y === ccy + r);
        const stepX = edgeRow ? 1 : Math.max(1, 2 * r);
        for (let x = ccx - r; x <= ccx + r; x += stepX) {
          if (x < 0 || x >= gw) continue;
          const arr = cells[y * gw + x];
          if (!arr) continue;
          let wIdx = 0;
          for (let k = 0; k < arr.length; k++) {
            const code = arr[k];
            const pi = code >> 1;
            if (used[pi]) continue;
            arr[wIdx++] = code;
            const p = paths[pi];
            const q = (code & 1) ? p[p.length - 1] : p[0];
            const d = (q.x - cur.x) * (q.x - cur.x) + (q.y - cur.y) * (q.y - cur.y);
            if (d < bd) { bd = d; best = code; }
          }
          arr.length = wIdx;
        }
      }
      if (best >= 0 && Math.sqrt(bd) <= r * cell) break;
    }
    if (best < 0) break;
    const pi = best >> 1;
    used[pi] = 1;
    const chosen = keepFill(paths[pi], [...paths[pi]]);
    if (best & 1) chosen.reverse();
    out.push(chosen);
    cur = chosen[chosen.length - 1];
  }
  return out;
}

// Knip lijnen netjes af op de bedrand (i.p.v. punten tegen de rand te drukken)
function clipPolylineToRect(pts, x0, y0, x1, y1) {
  let allIn = true;
  for (const p of pts) { if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) { allIn = false; break; } }
  if (allIn) return [pts];
  const out = [];
  let cur = null;
  const clipSeg = (a, b) => {
    let t0 = 0, t1 = 1;
    const dx = b.x - a.x, dy = b.y - a.y;
    const P = [-dx, dx, -dy, dy], Q = [a.x - x0, x1 - a.x, a.y - y0, y1 - a.y];
    for (let k = 0; k < 4; k++) {
      if (Math.abs(P[k]) < 1e-12) { if (Q[k] < 0) return null; }
      else {
        const t = Q[k] / P[k];
        if (P[k] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
        else { if (t < t0) return null; if (t < t1) t1 = t; }
      }
    }
    return [{ x: a.x + t0 * dx, y: a.y + t0 * dy, _c: t0 > 0 }, { x: a.x + t1 * dx, y: a.y + t1 * dy, _c: t1 < 1 }];
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = clipSeg(pts[i], pts[i + 1]);
    if (!seg) { if (cur && cur.length >= 2) out.push(cur); cur = null; continue; }
    const A = { x: seg[0].x, y: seg[0].y }, B = { x: seg[1].x, y: seg[1].y };
    if (!cur || seg[0]._c) { if (cur && cur.length >= 2) out.push(cur); cur = [A]; }
    cur.push(B);
    if (seg[1]._c) { if (cur.length >= 2) out.push(cur); cur = null; }
  }
  if (cur && cur.length >= 2) out.push(cur);
  return out;
}

function loadStorage() {
  try {
    const f = localStorage.getItem(FONT_STORAGE_KEY);
    if (f) state.customGlyphs = JSON.parse(f) || {};
  } catch {}
  try {
    const c = localStorage.getItem(SHEET_STORAGE_KEY);
    if (c) {
      const parsed = JSON.parse(c);
      if (parsed && parsed.chars) Object.assign(state.sheetCfg, parsed);
    }
  } catch {}
  syncHwSheetInputsUI();
  updateCustomFontBadges();
}

function saveCustomFont() {
  try { localStorage.setItem(FONT_STORAGE_KEY, JSON.stringify(state.customGlyphs)); } catch {}
  updateCustomFontBadges();
}

function saveSheetCfg() {
  try { localStorage.setItem(SHEET_STORAGE_KEY, JSON.stringify(state.sheetCfg)); } catch {}
}

function updateCustomFontBadges() {
  const count = Object.keys(state.customGlyphs).filter(k => state.customGlyphs[k] && state.customGlyphs[k].s && state.customGlyphs[k].s.length > 0).length;
  document.getElementById('badgeCustomFontHeader').textContent = `Handschrift: ${count} tekens`;
  document.getElementById('badgeHwModalCount').textContent = `Handschrift: ${count} tekens`;
  const fk = document.getElementById('hwTxtFont').value;
  document.getElementById('hwFontCustomHint').textContent = fk === 'my_handwriting' ? `${count} geladen` : '';
}

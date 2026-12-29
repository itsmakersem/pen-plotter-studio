// Pen Plotter Studio: Several pen colours
/* =========================================================================
   MEERDERE KLEUREN
   Elke pen heeft een vast nummer (id). Een object heeft een pen, of null = de kleuren uit het bestand zelf.
   Een lijn die uit een SVG of afbeelding komt draagt zijn eigen kleur mee als _pen (zie keepFill).
   ========================================================================= */
const MAX_PENS = 12;
const DEFAULT_PENS = [{ id: 1, c: '#17181c', n: '' }, { id: 2, c: '#d3222a', n: '' }, { id: 3, c: '#1f4fd8', n: '' }, { id: 4, c: '#13803c', n: '' }];
const EXTRA_COLORS = ['#e8730c', '#7a2fc4', '#0e93a8', '#d6349a', '#f2b807', '#7a4a21', '#7d8590', '#75c52a'];
let penCache = { json: null, pens: DEFAULT_PENS };
function readPens() {
  const json = document.getElementById('setPens').value;
  if (penCache.json === json) return penCache.pens;
  let pens = [];
  try {
    const seen = new Set();
    for (const p of JSON.parse(json)) {
      const id = Math.round(Number(p.id));
      if (!(id > 0) || seen.has(id) || !/^#[0-9a-f]{6}$/i.test(p.c) || pens.length >= MAX_PENS) continue;
      seen.add(id); pens.push({ id, c: p.c.toLowerCase(), n: String(p.n || '').slice(0, 24) });
    }
  } catch {}
  penCache = { json, pens: pens.length ? pens : DEFAULT_PENS.map(p => ({ ...p })) };
  return penCache.pens;
}
const hexRgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function colorName(hex) {
  const [r, g, b] = hexRgb(hex).map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.13) return mx < 0.3 ? 'Zwart' : mx > 0.92 ? 'Wit' : 'Grijs';
  let h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60;
  if (h >= 12 && h < 45 && mx < 0.65) return 'Bruin';
  return h < 12 || h >= 345 ? 'Rood' : h < 40 ? 'Oranje' : h < 68 ? 'Geel' : h < 165 ? 'Groen' : h < 200 ? 'Turquoise' : h < 252 ? 'Blauw' : h < 292 ? 'Paars' : 'Roze';
}
const penName = (p) => p.n.trim() || tr(colorName(p.c));
const penById = (pens, id) => pens.find(p => p.id === id) || pens[0];

/* Welke pen past het best? Een lichte tint telt als dezelfde inkt, dunner op wit papier:
   vergelijk met de lijn papier -> penkleur. a = hoeveel inkt (0..1) */
function inkMatch(r, g, b, rgbs, paper = 255) {
  let best = 0, bd = Infinity, a = 0;
  for (let k = 0; k < rgbs.length; k++) {
    const c = rgbs[k], dx = c[0] - paper, dy = c[1] - paper, dz = c[2] - paper, L = dx * dx + dy * dy + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((r - paper) * dx + (g - paper) * dy + (b - paper) * dz) / L));
    const ex = r - paper - t * dx, ey = g - paper - t * dy, ez = b - paper - t * dz, d = ex * ex + ey * ey + ez * ez;
    if (d < bd) { bd = d; best = k; a = t; }
  }
  return { k: best, a };
}
function penForCss(css, pens) {
  const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(css || '');
  return pens[m ? inkMatch(+m[1], +m[2], +m[3], pens.map(p => hexRgb(p.c))).k : 0].id;
}
/* Splitst de pixels van een afbeelding per pen. Geeft per gebruikte pen een grijsbeeld: zwart = volle inkt */
function splitPixelsByPen(data, w, h, pens, invert) {
  const N = w * h, label = new Uint8Array(N), ink = new Float32Array(N), rgbs = pens.map(p => hexRgb(p.c)), paper = invert ? 0 : 255;
  for (let i = 0; i < N; i++) {
    const al = data[i * 4 + 3] / 255, o = paper * (1 - al);
    const m = inkMatch(data[i * 4] * al + o, data[i * 4 + 1] * al + o, data[i * 4 + 2] * al + o, rgbs, paper);
    label[i] = m.k; ink[i] = m.a < 0.1 ? 0 : m.a;
  }
  // randpixels volgen hun buren, anders krijgt elke vorm een rafelrand in een andere kleur
  const clean = label.slice(), votes = new Float32Array(pens.length), R = 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!ink[i]) continue;
    votes.fill(0);
    for (let yy = Math.max(0, y - R); yy <= Math.min(h - 1, y + R); yy++) for (let xx = Math.max(0, x - R); xx <= Math.min(w - 1, x + R); xx++) { const j = yy * w + xx; votes[label[j]] += ink[j]; }
    let b = label[i]; for (let k = 0; k < votes.length; k++) if (votes[k] > votes[b] * 1.0001) b = k;
    clean[i] = b;
  }
  const count = new Float32Array(pens.length);
  for (let i = 0; i < N; i++) if (ink[i] > 0.3) count[clean[i]]++;
  const out = [];
  pens.forEach((p, k) => {
    if (count[k] < Math.max(6, N * 0.00008)) return;
    // alleen het stuk waar deze kleur zit, dat scheelt veel rekenwerk
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (clean[i] === k && ink[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    x0 = Math.max(0, x0 - 24); y0 = Math.max(0, y0 - 24); x1 = Math.min(w - 1, x1 + 24); y1 = Math.min(h - 1, y1 + 24);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, d = new Uint8ClampedArray(cw * ch * 4).fill(255);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const i = (y + y0) * w + x + x0, j = (y * cw + x) * 4;
      if (clean[i] === k && ink[i]) d[j] = d[j + 1] = d[j + 2] = 255 * (1 - ink[i]);
    }
    out.push({ pen: p.id, data: d, w: cw, h: ch, x: x0, y: y0 });
  });
  return out;
}

/* ---------- Kiezen op het scherm ---------- */
const hasOwnColors = (paths) => !!paths && paths.some(p => p._pen);
const penTarget = () => getSelectedObject() || (state.media.type ? state.media : null);
function choosePen(id) {
  const t = penTarget();
  if (id !== null) state.activePen = id;
  if (t) t.pen = id;
  if (t && t === state.media) processMedia(); else rebuildPipeline();
}
function savePens(pens) {
  const el = document.getElementById('setPens');
  el.value = JSON.stringify(pens);
  el.dispatchEvent(new Event('change', { bubbles: true }));
  if (state.media.type && document.getElementById('setMulticolor').checked) scheduleMediaProcess(60);
}
let penBarKey = '', penListKey = '';
function updatePenUi(s) {
  const $ = (id) => document.getElementById(id), pens = s.pens, on = s.multicolor;
  $('penBar').classList.toggle('hidden', !on);
  $('colorOptions').disabled = !on;
  $('colorPauseOptions').classList.toggle('hidden', s.colorMode !== 'pause');
  $('colorOwnWrap').classList.toggle('hidden', s.colorPause !== 'own');
  document.querySelectorAll('input[name="colorMode"]').forEach(r => { r.checked = r.value === s.colorMode; });
  $('sum-color').textContent = on ? `${pens.length} ${pens.length === 1 ? 'pen' : 'pennen'}, ${s.colorMode === 'pause' ? 'pauze per kleur' : 'bestand per kleur'}` : 'Uit';

  if (!pens.some(p => p.id === state.activePen)) state.activePen = pens[0].id;
  const t = penTarget(), own = !!t && (t === state.media || hasOwnColors(t.normPaths));
  const cur = t ? (t.pen ? penById(pens, t.pen).id : own ? null : pens[0].id) : state.activePen;
  const key = JSON.stringify([on, pens, cur, own, PlotterLang.current]);
  if (key !== penBarKey) {
    penBarKey = key;
    $('penBarFor').textContent = t ? (t === state.media ? 'Kleur van deze afbeelding' : 'Kleur van dit object') : 'Kleur om mee te tekenen';
    $('penSwatches').replaceChildren(...(own ? [null] : []).concat(pens).map(p => {
      const b = document.createElement('button'); b.type = 'button';
      b.className = 'pen-swatch' + (p ? '' : ' own'); b.setAttribute('aria-pressed', p ? p.id === cur : cur === null);
      if (p) { b.classList.add('no-translate'); b.style.setProperty('--pen', p.c); b.title = penName(p); b.setAttribute('aria-label', penName(p)); }
      else b.textContent = 'Uit bestand';
      b.addEventListener('click', () => choosePen(p ? p.id : null));
      return b;
    }));
  }
  const listKey = JSON.stringify([pens, PlotterLang.current]);
  if (listKey !== penListKey && !($('penList').contains(document.activeElement) && document.activeElement.matches('input'))) {
    penListKey = listKey;
    const change = (fn) => { const next = readPens().map(p => ({ ...p })); fn(next); savePens(next); };
    $('penList').replaceChildren(...pens.map((p, i) => {
      const row = document.createElement('div'); row.className = 'pen-row no-translate';
      row.innerHTML = '<span class="pen-num"></span><input type="color"><input type="text" maxlength="24"><button type="button" class="up">&uarr;</button><button type="button" class="down">&darr;</button><button type="button" class="del">&times;</button>';
      const [num, col, name, up, down, del] = row.children;
      num.textContent = i + 1; col.value = p.c; name.value = p.n; name.placeholder = tr(colorName(p.c));
      const label = (e, t2) => { e.title = tr(t2); e.setAttribute('aria-label', `${tr(t2)}: ${penName(p)}`); };
      label(col, 'Kleur kiezen'); label(name, 'Naam van de pen'); label(up, 'Eerder tekenen'); label(down, 'Later tekenen'); label(del, 'Pen weghalen');
      up.disabled = i === 0; down.disabled = i === pens.length - 1; del.disabled = pens.length === 1;
      col.addEventListener('change', () => { col.blur(); change(n => { n[i].c = col.value; }); });
      name.addEventListener('change', () => change(n => { n[i].n = name.value; }));
      name.addEventListener('blur', () => setTimeout(() => updatePenUi(getSettings()), 200));
      up.addEventListener('click', () => change(n => n.splice(i - 1, 0, n.splice(i, 1)[0])));
      down.addEventListener('click', () => change(n => n.splice(i + 1, 0, n.splice(i, 1)[0])));
      del.addEventListener('click', () => change(n => n.splice(i, 1)));
      return row;
    }));
    $('btnAddPen').disabled = pens.length >= MAX_PENS;
  }
}
// Onder de downloadknop: per kleur hoeveel er getekend wordt, en een eigen knop als het losse bestanden zijn
let penExportKey = '';
function updatePenExports(s) {
  const box = document.getElementById('penExports'), used = s.multicolor ? usedPens(s) : [];
  const lens = used.map(p => state.finalPaths.reduce((a, q) => q._pen === p.id ? a + pathLength(q) : a, 0));
  const files = s.colorMode !== 'pause' && used.length > 1;
  const key = JSON.stringify([used, lens.map(Math.round), files, PlotterLang.current]);
  document.getElementById('btnDownloadText').textContent = files ? `Download ${used.length} bestanden` : 'Download G-code';
  if (key === penExportKey) return;
  penExportKey = key;
  box.classList.toggle('hidden', !used.length);
  box.replaceChildren(...used.map((p, i) => {
    const row = document.createElement(files ? 'button' : 'div'); row.className = 'pen-export no-translate';
    if (files) { row.type = 'button'; row.title = tr('Alleen deze kleur downloaden'); row.addEventListener('click', () => { const f = gcodeFiles()[i]; saveTextFile(f.text, f.name); }); }
    row.innerHTML = '<i></i><span></span><small></small>';
    row.children[0].style.setProperty('--pen', p.c); row.children[1].textContent = `${i + 1}. ${penName(p)}`; row.children[2].textContent = fmtLen(lens[i]);
    return row;
  }));
}
function usedPens(s) {
  const ids = new Set(state.finalPaths.map(p => p._pen));
  return s.pens.filter(p => ids.has(p.id));
}
(function initColors() {
  const $ = (id) => document.getElementById(id);
  $('btnAddPen').addEventListener('click', () => {
    const pens = readPens().map(p => ({ ...p })), used = pens.map(p => p.c);
    const c = DEFAULT_PENS.map(p => p.c).concat(EXTRA_COLORS).find(x => !used.includes(x)) || '#7d8590';
    pens.push({ id: Math.max(...pens.map(p => p.id)) + 1, c, n: '' }); savePens(pens);
  });
  $('setMulticolor').addEventListener('change', () => { if (state.media.type) processMedia(); });
  document.querySelectorAll('input[name="colorMode"]').forEach(r => r.addEventListener('change', () => {
    $('setColorMode').value = r.value; $('setColorMode').dispatchEvent(new Event('change', { bubbles: true }));
  }));
  $('btnColorTest').addEventListener('click', () => saveTextFile(generatePauseTest(), 'pauzetest.gcode'));
})();

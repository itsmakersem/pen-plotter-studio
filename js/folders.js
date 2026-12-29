// Pen Plotter Studio: Settings folders, canvas drawing, mouse and touch input
/* =========================================================================
   MAPPEN MET INSTELLINGEN
   ========================================================================= */
const FOLDER_KEY = 'plotter_folders_v1';
let folderOpen = {};
try { folderOpen = JSON.parse(localStorage.getItem(FOLDER_KEY) || '{}') || {}; } catch {}
function setFolder(f, open, remember = true) {
  f.classList.toggle('open', open);
  f.querySelector('.folder-toggle').setAttribute('aria-expanded', open);
  if (!remember) return;
  folderOpen[f.dataset.folder] = open;
  try { localStorage.setItem(FOLDER_KEY, JSON.stringify(folderOpen)); } catch {}
}
// Groepen in de studio's (kopje + inhoud) worden ook mappen; elementen en hun knoppen blijven dezelfde
function foldStudio(root, prefix, openNames) {
  const skip = /Statistieken|3 stappen|Foto van|Variaties|^Generator|Oefenvel Informatie|Bibliotheek/i;
  const chev = document.querySelector('#mainFolders .chev');
  [...root.querySelectorAll('.section-title')].forEach((t, n) => {
    const name = t.firstElementChild ? t.firstElementChild.textContent.trim() : '';
    if (!name || skip.test(name) || t.closest('.center-panel')) return;
    const card = t.parentElement.classList.contains('subcard') ? t.parentElement : null;
    const f = document.createElement('section'), id = `${prefix}-${n}`;
    f.className = 'folder'; f.dataset.folder = id;
    f.innerHTML = `<div class="folder-head"><button type="button" class="folder-toggle" aria-expanded="false" aria-controls="fb-${id}"><span class="folder-text"><span class="folder-name"></span></span></button></div><div class="folder-body" id="fb-${id}"></div>`;
    f.querySelector('.folder-name').textContent = name;
    f.querySelector('.folder-toggle').append(chev.cloneNode(true));
    const body = f.lastElementChild, items = [];
    for (let e = t.nextElementSibling; e; e = e.nextElementSibling) {
      if (!card && (e.matches('.section-title, button.primary, .folder') || (e.matches('.subcard') && e.querySelector(':scope > .section-title')))) break;
      items.push(e);
    }
    const extras = [...t.children].slice(1);
    (card || t).before(f);
    for (const x of extras) if (x.matches('button') || x.querySelector('button')) {
      x.style.cssText = 'display:flex; gap:6px; align-self:flex-start;'; body.append(x);
    } else { x.classList.add('folder-sum'); f.querySelector('.folder-text').append(x); }
    body.append(...items);
    (card || t).remove();
    setFolder(f, openNames.test(name), false);
  });
}
function initFolders() {
  const $ = (id) => document.getElementById(id);
  foldStudio($('hwStudioModal'), 'hw', /Tekst Invoer|Lettertype &|Positie op|Oefenvel Samen|Raster Ko/i);
  foldStudio($('artStudioModal'), 'art', /Parameters|Kunstvlak/i);
  document.querySelectorAll('.folder').forEach(f => {
    if (f.dataset.folder in folderOpen) setFolder(f, !!folderOpen[f.dataset.folder], false);
    f.querySelector('.folder-toggle').addEventListener('click', () => { setFolder(f, !f.classList.contains('open')); syncFoldAll(); });
  });
  const mains = [...document.querySelectorAll('#mainFolders > .folder')];
  const syncFoldAll = () => { $('btnFoldAll').textContent = mains.some(f => f.classList.contains('open')) ? 'Alles dicht' : 'Alles open'; };
  $('btnFoldAll').addEventListener('click', () => {
    const open = !mains.some(f => f.classList.contains('open'));
    mains.forEach(f => setFolder(f, open)); syncFoldAll();
  });
  syncFoldAll();
  // Zoeken
  $('setSearch').addEventListener('input', () => {
    const q = $('setSearch').value.trim().toLowerCase();
    let any = false;
    for (const f of mains) {
      let hit = false;
      f.querySelectorAll('.field, .checkbox-row, .folder-body button').forEach(e => {
        const lab = e.matches('.field') ? e.querySelector('label') : e;
        const h = !!q && lab.textContent.toLowerCase().includes(q);
        e.classList.toggle('hit', h); hit = hit || h;
      });
      const named = f.querySelector('.folder-name').textContent.toLowerCase().includes(q);
      f.classList.toggle('hidden', !!q && !hit && !named);
      f.querySelectorAll('.folder').forEach(g => setFolder(g, q ? !!g.querySelector('.hit') : !!folderOpen[g.dataset.folder], false));
      any = any || !q || hit || named;
      setFolder(f, q ? hit || named : !!(folderOpen[f.dataset.folder] ?? f.dataset.folder === 'corner'), false);
    }
    $('setNoHit').classList.toggle('hidden', any);
    syncFoldAll();
  });
  // Hoek-keuze (kaartjes) koppelen aan de bewaarde instelling
  document.querySelectorAll('input[name="cornerMode"]').forEach(r => r.addEventListener('change', () => {
    $('setCornerMode').value = r.value; $('setCornerMode').dispatchEvent(new Event('change'));
  }));
  $('setCornerAngle').addEventListener('input', () => { $('cornerAngleVal').textContent = `${$('setCornerAngle').value}°`; });
  $('btnCornerTest').addEventListener('click', () => saveTextFile(generateCornerTest(), 'hoektest.gcode'));
  $('btnPenTest').addEventListener('click', () => saveTextFile(generatePenHeightTestGcode(), 'penhoogte_test.gcode'));
  $('btnFrameTest').addEventListener('click', () => {
    if (!state.finalPaths.length) { showToast('Zet eerst een tekening op het bed'); return; }
    saveTextFile(generateFrameTest(), 'kader_test.gcode');
  });
  $('btnSaveConfig').addEventListener('click', () => saveTextFile(buildConfigFile(), 'config.js'));
  $('btnResetSettings').addEventListener('click', () => {
    if (!confirm('Alle machine-instellingen (bed, pen, snelheid, hoeken, muziek, G-code) terugzetten naar standaard? Je tekening, liedjes en handschrift blijven staan.')) return;
    for (const id of MACHINE_IDS) {
      const e = $(id);
      if (e.type === 'checkbox') e.checked = e.defaultChecked;
      else if (e.tagName === 'SELECT') e.value = (([...e.options].find(o => o.defaultSelected)) || e.options[0]).value;
      else e.value = e.defaultValue;
    }
    resizeCanvas(); rebuildPipeline(); showToast('Machine-instellingen staan weer op standaard');
  });
  // Klik op een label = naar het invoerveld
  document.querySelectorAll('.field').forEach(f => {
    const l = f.querySelector('label'), i = f.querySelector('input[id], select[id], textarea[id]');
    if (l && i && !l.htmlFor && !l.contains(i)) l.htmlFor = i.id;
  });
}
function updateFolders(s) {
  const $ = (id) => document.getElementById(id), sum = (id, t) => { $('sum-' + id).textContent = t; };
  const n = (state.cornerPts || []).length, lift = s.cornerMode === 'lift';
  const extra = n * (s.cornerDwell + (lift ? s.cornerUpMs + s.cornerDownMs : 0)) / 1000;
  sum('corner', s.corners ? `${lift ? 'Pen optillen' : 'Stoppen'} vanaf ${s.cornerAngle}°` : 'Uit');
  sum('bed', `${s.bedX} × ${s.bedY} mm` + (s.offX || s.offY ? `, papier ${fmt(s.offX)} / ${fmt(s.offY)}` : ''));
  sum('home', `X${s.homeX} Y${s.homeY}`);
  sum('pen', `Omhoog ${s.penUp}, omlaag ${s.penDown}`);
  sum('speed', `Tekenen ${s.drawF}, verplaatsen ${s.travelF}`);
  sum('order', [s.optimize ? 'Kortste route' : 'Volgorde van tekenen', s.passes > 1 ? `${s.passes}× per lijn` : ''].filter(Boolean).join(', '));
  sum('music', s.music ? getSong(getMusicKey(s)).name : 'Uit');
  sum('code', [s.useM400 && 'M400', s.useM282 && 'M282', s.useM84 && 'M84', (s.startCode.trim() || s.endCode.trim()) && 'eigen code'].filter(Boolean).join(', ') || 'Basis');
  sum('test', 'Hoeken, kader en penhoogte');
  $('cornerOptions').disabled = !s.corners;
  $('accelOptions').disabled = !s.accelOn;
  $('cornerLiftOptions').classList.toggle('hidden', !lift);
  $('setCornerSlowMm').disabled = s.cornerSlow >= 100;
  $('cornerAngleVal').textContent = `${s.cornerAngle}°`;
  document.querySelectorAll('input[name="cornerMode"]').forEach(r => { r.checked = r.value === s.cornerMode; });
  $('cornerCount').textContent = !state.finalPaths.length ? 'Zet iets op het bed om de hoeken te zien.'
    : n ? `${n} ${n === 1 ? 'hoek' : 'hoeken'} in deze tekening, ongeveer ${extra < 90 ? Math.max(1, Math.round(extra)) + ' s' : Math.round(extra / 60) + ' min'} extra.` : 'Geen scherpe hoeken in deze tekening.';
}

function fmtLen(mm) { return mm >= 1000 ? `${(mm / 1000).toLocaleString(PlotterLang.current, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m` : `${Math.round(mm)} mm`; }
function rebuildPipeline() {
  const s = getSettings();
  document.getElementById('badgeBed').textContent = `Bed: ${s.bedX} × ${s.bedY} mm`;
  document.getElementById('badgeHome').textContent = `Home: X${s.homeX} Y${s.homeY}`;
  document.getElementById('badgeOrigin').textContent = `Origin: X${fmt(s.offX)} Y${fmt(s.offY)}`;
  scheduleSaveMachineSettings();

  const objPaths = [];
  const penOf = s.multicolor ? (pen, path) => { path._pen = penById(s.pens, pen || path._pen).id; return path; } : (pen, path) => path;
  for (const obj of state.drawnObjects) {
    objPaths.push(...objectToWorldPaths(obj).map(p => penOf(obj.pen, p)));
  }

  const mg = Math.min(s.margin, s.bedX / 2 - 1, s.bedY / 2 - 1);
  const combined = [];
  const mediaPaths = s.multicolor ? state.mediaPaths.map(p => penOf(state.media.pen, keepFill(p, p.slice()))) : state.mediaPaths;
  for (const path of objPaths.concat(mediaPaths)) {
    if (!path || path.length < 2) continue;
    for (const piece of clipPolylineToRect(path, mg, mg, s.bedX - mg, s.bedY - mg)) {
      if (piece.length >= 2 && (!s.minPath || pathLength(piece) >= s.minPath)) combined.push(keepFill(path, piece));
    }
  }

  // Volgorde: eerst omtrek → dan vulling (of andersom, of gemengd)
  const homePt = { x: s.homeX - s.offX, y: drawY(s, s.homeY) }; // home in tekeningcoördinaten
  const originPt = { x: 0, y: 0 };
  const endOf = (list, start) => list.length ? list[list.length - 1][list[list.length - 1].length - 1] : start;
  const arrange = (list, start) => {
    const outlinePaths = list.filter(p => !p._fill);
    const fillPaths = list.filter(p => p._fill);
    if (s.fillOrder === 'mixed' || !fillPaths.length || !outlinePaths.length) return s.optimize ? optimizePaths(list, start) : list;
    const [firstGrp, secondGrp] = s.fillOrder === 'fill_first' ? [fillPaths, outlinePaths] : [outlinePaths, fillPaths];
    if (!s.optimize) return firstGrp.concat(secondGrp);
    const a = optimizePaths(firstGrp, start);
    return a.concat(optimizePaths(secondGrp, endOf(a, start)));
  };
  if (!s.multicolor) state.finalPaths = arrange(combined, originPt);
  else {                                                 // per kleur, in de volgorde van de pennen
    state.finalPaths = [];
    for (const pen of s.pens) {
      const list = combined.filter(p => p._pen === pen.id);
      if (!list.length) continue;
      const start = !state.finalPaths.length || s.colorMode === 'files' ? originPt : s.colorHome ? homePt : endOf(state.finalPaths, originPt);
      state.finalPaths = state.finalPaths.concat(arrange(list, start));
    }
  }

  const strokes = buildStrokes(state.finalPaths, s);
  const cornerPts = [];
  let penCycles = 0, slowDist = 0;
  const segs = [];
  let drawDist = 0, travelDist = 0, cum = 0;
  let segPen = 0;
  function pushSeg(a, b, isDraw) {
    const len = dist(a, b);
    if (len < 0.001) return;
    cum += len;
    if (isDraw) drawDist += len; else travelDist += len;
    segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, isDraw, len, cum, pen: segPen });
  }

  if (state.finalPaths.length > 0) {
    pushSeg(homePt, originPt, false);
    let curr = originPt;
    for (const st of strokes) {
      if (st.pen !== segPen) {
        if (segPen && s.colorMode === 'files') { pushSeg(curr, homePt, false); pushSeg(homePt, originPt, false); curr = originPt; }
        else if (segPen && s.colorHome) { pushSeg(curr, homePt, false); curr = homePt; }
        segPen = st.pen;
      }
      pushSeg(curr, st.pieces[0].pts[0], st.bridge);
      if (!st.bridge) penCycles += 2;
      curr = st.pieces[0].pts[0];
      for (const p of st.pieces) {
        if (p.corner) { cornerPts.push(p.pts[0]); pushSeg(curr, p.pts[0], false); }
        for (const r of slowRuns(p, s)) if (r.slow) slowDist += pathLength(r.pts);
        for (let i = 0; i < p.pts.length - 1; i++) pushSeg(p.pts[i], p.pts[i + 1], true);
        curr = p.pts[p.pts.length - 1];
      }
    }
    pushSeg(curr, homePt, false);
  }

  state.simSegs = segs;
  state.simTotalLen = cum;
  if (state.simDist > cum) {
    state.simDist = 0;
    document.getElementById('simSlider').value = 0;
    document.getElementById('simPct').textContent = '0%';
  }

  state.cornerPts = cornerPts;
  const cornerMs = s.cornerDwell + (s.cornerMode === 'lift' ? s.cornerUpMs + s.cornerDownMs : 0);
  const totalMin = (drawDist / s.drawF) + slowDist / s.drawF * (100 / s.cornerSlow - 1) + (cornerPts.length * cornerMs) / 60000 + (travelDist / s.travelF) + ((penCycles * s.delay) / 60000);
  const totalSec = Math.round(totalMin * 60 + (s.music && state.finalPaths.length ? getMusicSeconds(s) / s.musicBoost : 0));
  syncMusicPanel(s);
  const mm = Math.floor(totalSec / 60);
  const ss = (totalSec % 60).toString().padStart(2, '0');

  document.getElementById('statPaths').textContent = state.finalPaths.length;
  document.getElementById('statDraw').textContent = fmtLen(drawDist);
  document.getElementById('statTravel').textContent = fmtLen(travelDist);
  document.getElementById('statTime').textContent = `${mm}:${ss}`;

  const offInfo = document.getElementById('offsetInfo');
  if (state.finalPaths.length) {
    const b = getBounds(state.finalPaths);
    const mya = machY(s, b.minY), myb = machY(s, b.maxY);
    const x0 = b.minX + s.offX, x1 = b.maxX + s.offX, y0 = Math.min(mya, myb), y1 = Math.max(mya, myb);
    const neg = x0 < -0.001 || (!s.invertY && y0 < -0.001);
    offInfo.textContent = `Tekening in machine: X ${x0.toFixed(1)}–${x1.toFixed(1)} · Y ${y0.toFixed(1)}–${y1.toFixed(1)} mm` + (neg ? ' — let op: negatieve coördinaten (Marlin kan dit afkappen)' : '');
    offInfo.style.color = neg ? '#fdba74' : '#93c5fd';
  } else {
    offInfo.textContent = `Papier X0 Y0 = machine X${fmt(s.offX)} Y${fmt(s.offY)}`;
    offInfo.style.color = '#93c5fd';
  }
  updateFolders(s);
  updatePenUi(s); updatePenExports(s);

  render();
}

function drawSelectionBox(box, s, colorStroke, colorBadgeText) {
  const h = getBoxHandlesPx(box, s);
  const boxW = h.ne.x - h.nw.x;
  const boxH = h.sw.y - h.nw.y;

  ctx.save();
  ctx.strokeStyle = colorStroke;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 3]);
  ctx.strokeRect(h.nw.x, h.nw.y, boxW, boxH);
  ctx.setLineDash([]);

  const label = `${box.w.toFixed(1)} × ${box.h.toFixed(1)} mm (X:${box.x.toFixed(1)} Y:${box.y.toFixed(1)})`;
  ctx.font = 'bold 10px monospace';
  const tw = ctx.measureText(label).width + 12;
  const lx = Math.max(4, Math.min(view.w - tw - 4, Math.max(state.padL, Math.min(state.padL + s.bedX * state.pxPerMm - tw, h.nw.x + boxW / 2 - tw / 2))));
  const ly = Math.max(4, state.padT + 4, h.nw.y - 22);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(lx, ly, tw, 18);
  ctx.fillStyle = colorBadgeText;
  ctx.textAlign = 'center';
  ctx.fillText(label, lx + tw / 2, ly + 12);

  const handleSize = 9;
  for (const pt of [h.nw, h.ne, h.sw, h.se]) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = colorStroke;
    ctx.lineWidth = 2;
    ctx.fillRect(pt.x - handleSize / 2, pt.y - handleSize / 2, handleSize, handleSize);
    ctx.strokeRect(pt.x - handleSize / 2, pt.y - handleSize / 2, handleSize, handleSize);
  }
  ctx.restore();
}

function render() {
  const s = getSettings();
  const bedWpx = s.bedX * state.pxPerMm;
  const bedHpx = s.bedY * state.pxPerMm;
  ctx.clearRect(0, 0, view.w, view.h);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(state.padL, state.padT, bedWpx, bedHpx);

  // Raster: hoe verder ingezoomd, hoe fijner (10, 5 en 1 mm)
  ctx.lineWidth = 1;
  const ppm = state.pxPerMm, bedR = state.padL + bedWpx, bedB = state.padT + bedHpx;
  const grid = ppm >= 9 ? 1 : ppm >= 5 ? 5 : 10;
  const vx0 = Math.max(0, Math.floor(-state.padL / ppm / grid) * grid), vx1 = Math.min(s.bedX, (view.w - state.padL) / ppm);
  const vy0 = Math.max(0, Math.floor((bedB - view.h) / ppm / grid) * grid), vy1 = Math.min(s.bedY, bedB / ppm);
  const top = Math.max(0, state.padT), bot = Math.min(view.h, bedB), left = Math.max(0, state.padL), right = Math.min(view.w, bedR);
  const shade = (v) => v % 50 === 0 ? '#c9d3e4' : v % 10 === 0 ? (grid < 10 ? '#dbe2ee' : '#eef2f7') : '#f0f3f8';
  for (let x = vx0; x <= vx1; x += grid) {
    const px = mmToPx(x, 0, s).x;
    ctx.strokeStyle = shade(x); ctx.beginPath(); ctx.moveTo(px, top); ctx.lineTo(px, bot); ctx.stroke();
  }
  for (let y = vy0; y <= vy1; y += grid) {
    const py = mmToPx(0, y, s).y;
    ctx.strokeStyle = shade(y); ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(right, py); ctx.stroke();
  }

  ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.5;
  ctx.strokeRect(state.padL, state.padT, bedWpx, bedHpx);

  const m = state.media;
  const showProcessed = m.type === 'raster' && rasterCache.preview && document.getElementById('vecShowProcessed').checked;
  if (showProcessed) {
    ctx.save();
    ctx.beginPath(); ctx.rect(state.padL, state.padT, bedWpx, bedHpx); ctx.clip();
    const tl = mmToPx(m.x, m.y + m.h, s);
    ctx.globalAlpha = 0.5;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(rasterCache.preview, tl.x, tl.y, m.w * state.pxPerMm, m.h * state.pxPerMm);
    ctx.restore();
  } else if (m.type === 'raster' && m.imgEl && document.getElementById('vecShowOriginal').checked) {
    ctx.save();
    ctx.beginPath(); ctx.rect(state.padL, state.padT, bedWpx, bedHpx); ctx.clip();
    const centerPx = mmToPx(m.x + m.w / 2, m.y + m.h / 2, s);
    ctx.translate(centerPx.x, centerPx.y);
    ctx.rotate((m.rotation * Math.PI) / 180);
    ctx.globalAlpha = 0.22;
    const isRotated = (m.rotation % 180 !== 0);
    const drawW = (isRotated ? m.h : m.w) * state.pxPerMm;
    const drawH = (isRotated ? m.w : m.h) * state.pxPerMm;
    ctx.drawImage(m.imgEl, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  if (s.showTravel && state.simSegs.length > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(249, 115, 22, 0.48)'; ctx.lineWidth = 1.0; ctx.setLineDash([4, 4]);
    ctx.beginPath();
    for (const seg of state.simSegs) {
      if (!seg.isDraw) {
        const p1 = mmToPx(seg.x1, seg.y1, s), p2 = mmToPx(seg.x2, seg.y2, s);
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y);
      }
    }
    ctx.stroke(); ctx.restore();
  }

  ctx.save();
  ctx.strokeStyle = '#1e3a8a'; ctx.lineWidth = 1.25; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  let inkPen = 0;
  for (const path of state.finalPaths) {
    if (path.length < 2) continue;
    if (s.multicolor && path._pen !== inkPen) {          // de lijnen staan al per kleur bij elkaar
      ctx.stroke(); ctx.beginPath(); inkPen = path._pen;
      ctx.strokeStyle = penById(s.pens, inkPen).c; ctx.lineWidth = 1.5;
    }
    const p0 = mmToPx(path[0].x, path[0].y, s);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < path.length; i++) {
      const pi = mmToPx(path[i].x, path[i].y, s);
      ctx.lineTo(pi.x, pi.y);
    }
  }
  ctx.stroke(); ctx.restore();

  if (s.margin > 0) {
    const m0 = mmToPx(s.margin, s.bedY - s.margin, s);
    ctx.save(); ctx.strokeStyle = '#94a0b8'; ctx.lineWidth = 1; ctx.setLineDash([2, 4]);
    ctx.strokeRect(m0.x, m0.y, (s.bedX - 2 * s.margin) * state.pxPerMm, (s.bedY - 2 * s.margin) * state.pxPerMm); ctx.restore();
  }
  if (state.cornerPts && state.cornerPts.length && document.getElementById('chkShowCorners').checked) {
    ctx.save(); ctx.strokeStyle = '#e0457b'; ctx.lineWidth = 1.4; ctx.beginPath();
    const r = state.cornerPts.length > 800 ? 1.6 : 3.2;
    for (const c of state.cornerPts) { const q = mmToPx(c.x, c.y, s); ctx.moveTo(q.x + r, q.y); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); }
    ctx.stroke(); ctx.restore();
  }

  if (state.isDrawing && state.currentStroke.length >= 2) {
    ctx.save();
    ctx.strokeStyle = s.multicolor ? penById(s.pens, state.activePen).c : '#3b82f6'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath();
    const p0 = mmToPx(state.currentStroke[0].x, state.currentStroke[0].y, s);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < state.currentStroke.length; i++) {
      const pi = mmToPx(state.currentStroke[i].x, state.currentStroke[i].y, s);
      ctx.lineTo(pi.x, pi.y);
    }
    ctx.stroke(); ctx.restore();
  }

  if (m.type && state.tool === 'select' && !state.selectedObjId) {
    drawSelectionBox(m, s, '#3b82f6', '#93c5fd');
  }

  const selObj = getSelectedObject();
  if (selObj && state.tool === 'select') {
    drawSelectionBox(selObj, s, '#10b981', '#6ee7b7');
  }

  const homePx = mmToPx(Math.max(0, Math.min(s.bedX, s.homeX - s.offX)), Math.max(0, Math.min(s.bedY, drawY(s, s.homeY))), s);
  const originPx = mmToPx(0, 0, s);

  ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(homePx.x, homePx.y, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f87171'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(`HOME (X${s.homeX}, Y${s.homeY})`, state.padL + 6, state.padT - 9);

  ctx.fillStyle = '#3b82f6'; ctx.beginPath(); ctx.arc(originPx.x, originPx.y, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#60a5fa'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText((s.offX || s.offY) ? `ORIGIN (X0, Y0) = machine X${fmt(s.offX)} Y${fmt(s.offY)}` : 'ORIGIN (X0, Y0)', state.padL + 6, state.padT + bedHpx + 26);

  if (s.music) {
    const mp = getMusicPos(s), q = mmToPx(mp.x, mp.y, s), right = mp.x > s.bedX * 0.75;
    ctx.fillStyle = '#9333ea'; ctx.beginPath(); ctx.arc(q.x, q.y, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.font = 'bold 10px sans-serif'; ctx.textAlign = right ? 'right' : 'left';
    ctx.fillText(tr('MUZIEK'), q.x + (right ? -9 : 9), q.y + (mp.y > s.bedY - 8 ? 14 : mp.y < 8 ? -8 : 3.5));
    ctx.textAlign = 'left';
  }

  drawRulers(s);

  if (state.simSegs.length > 0 && (state.simRunning || state.simDist > 0)) {
    const pen = getSimPenPos(state.simDist);
    if (pen) {
      const pp = mmToPx(pen.x, pen.y, s);
      ctx.save();
      if (pen.isDraw) {
        ctx.fillStyle = 'rgba(59, 130, 246, 0.28)'; ctx.beginPath(); ctx.arc(pp.x, pp.y, 11, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = s.multicolor && pen.pen ? penById(s.pens, pen.pen).c : '#2563eb'; ctx.beginPath(); ctx.arc(pp.x, pp.y, 5, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#f97316'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(pp.x, pp.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
  }
}

// Maatgetallen blijven aan de rand van het beeld staan als je inzoomt
function drawRulers(s) {
  const ppm = state.pxPerMm, bedB = state.padT + s.bedY * ppm;
  const lab = [1, 2, 5, 10, 20, 50, 100].find(n => n * ppm >= 34) || 100;
  const ly = Math.min(view.h - 6, bedB + 14), lx = Math.max(26, state.padL - 6);
  const inX = ly < bedB + 13, inY = lx > state.padL - 5;
  ctx.save();
  ctx.font = '10px monospace';
  if (inX) { ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.fillRect(0, view.h - 18, view.w, 18); }
  if (inY) { ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.fillRect(0, 0, 31, inX ? view.h - 18 : view.h); }
  ctx.textAlign = 'center'; ctx.fillStyle = inX ? '#475569' : '#94a0b8';
  const xs = [], ys = [];
  for (let x = 0; x <= s.bedX; x += lab) xs.push(x);
  for (let y = 0; y <= s.bedY; y += lab) ys.push(y);
  if ((s.bedX - xs[xs.length - 1]) * ppm > 24) xs.push(s.bedX);
  for (const x of xs) { const px = mmToPx(x, 0, s).x; if (px > (inY ? 40 : -10) && px < view.w + 10) ctx.fillText(x, px, ly); }
  ctx.textAlign = 'right'; ctx.fillStyle = inY ? '#475569' : '#94a0b8';
  for (const y of ys) { const py = mmToPx(0, y, s).y; if (py > 4 && py < view.h - (inX ? 22 : 2)) ctx.fillText(y, lx, py + 3); }
  ctx.restore();
}

function getPointerPx(e) {
  const rect = canvas.getBoundingClientRect();
  const cx = e.touches ? e.touches[0].clientX : e.clientX;
  const cy = e.touches ? e.touches[0].clientY : e.clientY;
  return { x: cx - rect.left, y: cy - rect.top };
}

function hitTestBox(px, box, s) {
  const h = getBoxHandlesPx(box, s);
  const r = 10;
  for (const key of ['nw', 'ne', 'sw', 'se']) {
    if (Math.abs(px.x - h[key].x) <= r && Math.abs(px.y - h[key].y) <= r) return key;
  }
  const pad = 4;
  if (px.x >= h.nw.x - pad && px.x <= h.ne.x + pad && px.y >= h.nw.y - pad && px.y <= h.sw.y + pad) return 'move';
  return null;
}

// Quick Text Tool on Main Bed (supports My Handwriting, Single-Line & System Outline fonts)
function generateSystemOutlineText(lines, fontKey, sizeMm, lineStepMm, align, isBold, slantDeg, fillMode, hatchSpacing) {
  const fontFamily = SYSTEM_FONT_MAP[fontKey] || 'Arial, sans-serif';
  const fontPx = 150;
  const isItalic = Math.abs(slantDeg) >= 6;
  const fontCss = `${isItalic ? 'italic ' : ''}${isBold ? 'bold ' : ''}${fontPx}px ${fontFamily}`;

  const mc = document.createElement('canvas');
  const mctx = mc.getContext('2d');
  mctx.font = fontCss;
  let maxLineW = 40;
  const lineWidths = lines.map(l => {
    const w = mctx.measureText(l || ' ').width;
    if (w > maxLineW) maxLineW = w;
    return w;
  });

  const pad = Math.ceil(fontPx * 0.4);
  const pxPerMm = (fontPx * 0.72) / sizeMm;
  const lineStepPx = Math.round(lineStepMm * pxPerMm);
  const cw = Math.min(3400, Math.ceil(maxLineW) + pad * 2);
  const ch = Math.min(3400, Math.ceil(lines.length * lineStepPx + fontPx * 0.8) + pad);

  const off = document.createElement('canvas');
  off.width = cw; off.height = ch;
  const octx = off.getContext('2d');
  octx.fillStyle = '#ffffff'; octx.fillRect(0, 0, cw, ch);
  octx.fillStyle = '#000000'; octx.font = fontCss; octx.textBaseline = 'alphabetic';

  lines.forEach((line, idx) => {
    let tx = pad;
    if (align === 'center') tx = pad + (maxLineW - lineWidths[idx]) / 2;
    else if (align === 'right') tx = pad + (maxLineW - lineWidths[idx]);
    octx.fillText(line, tx, pad + fontPx + idx * lineStepPx);
  });

  const data = octx.getImageData(0, 0, cw, ch).data;
  let minX = cw, minY = ch, maxX = 0, maxY = 0;
  for (let y = 0; y < ch; y++) {
    const r = y * cw;
    for (let x = 0; x < cw; x++) {
      if (data[(r + x) * 4] < 230) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return [];

  const margin = 3;
  const x0 = Math.max(0, minX - margin), y0 = Math.max(0, minY - margin);
  const w = Math.min(cw - x0, (maxX - minX) + 1 + margin * 2);
  const h = Math.min(ch - y0, (maxY - minY) + 1 + margin * 2);
  const gray = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      gray[y * w + x] = data[((y0 + y) * cw + (x0 + x)) * 4];

  const mmPerPx = 1 / pxPerMm;
  const box = { x: 0, y: 0, w: (w - 1) * mmPerPx, h: (h - 1) * mmPerPx };
  const rawChains = extractMarchingSquares(gray, w, h, 145, box, mmPerPx, mmPerPx);
  const paths = [];
  for (const c of rawChains) {
    const simp = simplifyPolyline(c, 0.08);
    if (simp.length >= 2 && pathLength(simp) >= 0.25) paths.push(simp);
  }

  const nOutlinePaths = paths.length;
  if (fillMode !== 'none') {
    const addHoriz = () => {
      const stepY = Math.max(1.2, hatchSpacing / mmPerPx);
      let rev = false;
      for (let y = 0; y < h; y += stepY) {
        const yi = Math.min(h - 1, Math.round(y));
        let inRun = false, sx = 0;
        const runs = [];
        for (let x = 0; x < w; x++) {
          const dark = gray[yi * w + x] < 145;
          if (dark && !inRun) { inRun = true; sx = x; }
          else if (!dark && inRun) { inRun = false; if (x - sx >= 2) runs.push([sx, x - 1]); }
        }
        if (inRun && w - sx >= 2) runs.push([sx, w - 1]);
        if (rev) runs.reverse();
        for (const [x1, x2] of runs) {
          const py = box.h - yi * mmPerPx;
          const p1 = { x: x1 * mmPerPx, y: py }, p2 = { x: x2 * mmPerPx, y: py };
          paths.push(rev ? [p2, p1] : [p1, p2]);
        }
        rev = !rev;
      }
    };
    const addDiag = (dir) => {
      const step = Math.max(1.5, (hatchSpacing * Math.SQRT2) / mmPerPx);
      let rev = false;
      if (dir === 1) {
        for (let d = -h; d < w; d += step) {
          let inRun = false, a = null, b = null;
          const runs = [];
          for (let y = Math.max(0, -Math.round(d)); y <= Math.min(h - 1, Math.round(w - 1 - d)); y++) {
            const x = Math.round(d + y);
            if (x < 0 || x >= w) continue;
            const dark = gray[y * w + x] < 145;
            if (dark && !inRun) { inRun = true; a = { x, y }; b = { x, y }; }
            else if (dark && inRun) { b = { x, y }; }
            else if (!dark && inRun) { inRun = false; if (dist(a, b) >= 1.2) runs.push([a, b]); }
          }
          if (inRun && dist(a, b) >= 1.2) runs.push([a, b]);
          if (rev) runs.reverse();
          for (const [pA, pB] of runs) {
            const pt1 = { x: pA.x * mmPerPx, y: box.h - pA.y * mmPerPx }, pt2 = { x: pB.x * mmPerPx, y: box.h - pB.y * mmPerPx };
            paths.push(rev ? [pt2, pt1] : [pt1, pt2]);
          }
          rev = !rev;
        }
      } else {
        for (let d = 0; d < w + h; d += step) {
          let inRun = false, a = null, b = null;
          const runs = [];
          for (let y = Math.max(0, Math.round(d - w + 1)); y <= Math.min(h - 1, Math.round(d)); y++) {
            const x = Math.round(d - y);
            if (x < 0 || x >= w) continue;
            const dark = gray[y * w + x] < 145;
            if (dark && !inRun) { inRun = true; a = { x, y }; b = { x, y }; }
            else if (dark && inRun) { b = { x, y }; }
            else if (!dark && inRun) { inRun = false; if (dist(a, b) >= 1.2) runs.push([a, b]); }
          }
          if (inRun && dist(a, b) >= 1.2) runs.push([a, b]);
          if (rev) runs.reverse();
          for (const [pA, pB] of runs) {
            const pt1 = { x: pA.x * mmPerPx, y: box.h - pA.y * mmPerPx }, pt2 = { x: pB.x * mmPerPx, y: box.h - pB.y * mmPerPx };
            paths.push(rev ? [pt2, pt1] : [pt1, pt2]);
          }
          rev = !rev;
        }
      }
    };
    if (fillMode === 'horiz') addHoriz();
    else if (fillMode === 'diag') addDiag(1);
    else if (fillMode === 'cross') { addDiag(1); addDiag(-1); }
  }
  for (let i = nOutlinePaths; i < paths.length; i++) markFill(paths[i]);
  return paths;
}

function placeQuickVectorText(str, originMm, sizeMm, centerOnBed = false) {
  const rawTxt = (str || '').trim();
  if (!rawTxt) { showToast('Typ eerst een tekst'); return; }

  const fontKey = document.getElementById('textFont').value || 'plotter_sans';
  const isBold = document.getElementById('btnTextBold').classList.contains('active');
  const isItalic = document.getElementById('btnTextItalic').classList.contains('active');
  const doFill = document.getElementById('textFill').checked;

  let added = [];
  const isSingleLine = ['my_handwriting', 'plotter_sans', 'plotter_narrow'].includes(fontKey);

  if (isSingleLine) {
    const widthScale = fontKey === 'plotter_narrow' ? 0.72 : 1.0;
    const letterSp = sizeMm * 0.14;
    const wordSp = sizeMm * 0.52;
    const slant = isItalic ? 0.25 : 0;
    const boldOffsets = isBold ? [-0.24, 0, 0.24] : [0];

    let cx = originMm.x;
    const qVar = fontKey === 'my_handwriting' ? (parseFloat(document.getElementById('textVar').value) || 0) / 100 : 0;
    const qRng = mulberry32(Math.floor(Math.random() * 1e9));
    for (const ch of rawTxt) {
      if (ch === ' ') { cx += wordSp * (1 + gaussRng(qRng) * 0.08 * qVar); continue; }
      const g = (fontKey === 'my_handwriting' && state.customGlyphs[ch] && state.customGlyphs[ch].s && state.customGlyphs[ch].s.length > 0)
        ? state.customGlyphs[ch]
        : (BASE_FONT[ch] || BASE_FONT[ch.toUpperCase()] || BASE_FONT[' ']);
      if (g && g.s) {
        const sc = 1 + gaussRng(qRng) * 0.05 * qVar;
        const yd = gaussRng(qRng) * 0.035 * sizeMm * qVar;
        const strokes = varyGlyphStrokes(g.s, g.w, qRng, qVar);
        for (const st of strokes) {
          for (const offX of boldOffsets) {
            added.push(st.map(([nx, ny]) => ({
              x: cx + nx * widthScale * sizeMm * sc + (1 - ny) * sizeMm * slant + offX,
              y: originMm.y + (1 - ny * sc) * sizeMm + yd
            })));
          }
        }
      }
      cx += g.w * widthScale * sizeMm + letterSp + gaussRng(qRng) * 0.03 * sizeMm * qVar;
    }
  } else {
    added = generateSystemOutlineText([rawTxt], fontKey, sizeMm, sizeMm * 1.4, 'left', isBold, isItalic ? 14 : 0, doFill ? 'diag' : 'none', 0.8);
    if (added.length > 0) {
      const b = getBounds(added);
      added = mapPathsKeepFill(added, poly => poly.map(p => ({ x: originMm.x + (p.x - b.minX), y: originMm.y + (p.y - b.minY) })));
    }
  }

  if (added.length > 0) {
    const obj = createObjectFromPaths('text', added);
    if (centerOnBed) {
      const s = getSettings();
      obj.x = (s.bedX - obj.w) / 2;
      obj.y = (s.bedY - obj.h) / 2;
    }
    state.drawnObjects.push(obj);
    setTool('select');
    selectObject(obj.id);
    rebuildPipeline();
    showToast(`Tekst "${rawTxt}" geplaatst`);
  } else {
    showToast('Kon geen tekstpaden genereren');
  }
}

function onPointerDown(e) {
  if (e.touches && e.touches.length === 2) {             // tweede vinger: stop met tekenen en ga zoomen
    e.preventDefault();
    state.isDrawing = false; state.currentStroke = []; state.transformMode = state.transformTarget = state.transformInit = null;
    view.startPinch(e); render(); return;
  }
  if (view.pinch) return;
  if (!e.touches && (e.button === 1 || e.button === 2 || view.space)) { e.preventDefault(); if (!state.isDrawing && !state.transformMode) startPan(e); return; }
  if (e.button) return;
  const s = getSettings();
  const px = getPointerPx(e);
  const mm = pxToMm(px.x, px.y, s);

  if (state.tool === 'select') {
    const selObj = getSelectedObject();
    if (selObj) {
      const hit = hitTestBox(px, selObj, s);
      if (hit) {
        e.preventDefault();
        state.transformTarget = 'object';
        state.transformMode = hit;
        state.transformInit = { startMm: mm, x: selObj.x, y: selObj.y, w: selObj.w, h: selObj.h };
        return;
      }
    }

    for (let i = state.drawnObjects.length - 1; i >= 0; i--) {
      const obj = state.drawnObjects[i];
      const hit = hitTestBox(px, obj, s);
      if (hit) {
        e.preventDefault();
        selectObject(obj.id);
        state.transformTarget = 'object';
        state.transformMode = hit;
        state.transformInit = { startMm: mm, x: obj.x, y: obj.y, w: obj.w, h: obj.h };
        return;
      }
    }

    if (state.media.type) {
      const hit = hitTestBox(px, state.media, s);
      if (hit) {
        e.preventDefault();
        selectObject(null);
        state.transformTarget = 'media';
        state.transformMode = hit;
        state.transformInit = { startMm: mm, x: state.media.x, y: state.media.y, w: state.media.w, h: state.media.h };
        return;
      }
    }

    selectObject(null);
    startPan(e.touches ? e.touches[0] : e);               // leeg stuk vastpakken = schuiven
    return;
  }

  e.preventDefault();
  const pt = clampToBed(mm, s);

  if (state.tool === 'text') {
    const txt = document.getElementById('textInput').value;
    const size = parseFloat(document.getElementById('textSize').value) || 16;
    placeQuickVectorText(txt, pt, size);
    return;
  }

  state.isDrawing = true;
  state.dragStartMm = pt;
  state.currentStroke = [pt];
}

function applyBoxTransform(target, init, dx, dy, mode, lock, s) {
  if (mode === 'move') {
    target.x = Math.max(-target.w + 2, Math.min(s.bedX - 2, init.x + dx));
    target.y = Math.max(-target.h + 2, Math.min(s.bedY - 2, init.y + dy));
  } else {
    let newX = init.x, newY = init.y, newW = init.w, newH = init.h;
    const minSize = 2;
    const aspect = init.w / Math.max(0.1, init.h);

    if (mode === 'ne') {
      newW = Math.max(minSize, init.w + dx);
      newH = lock ? newW / aspect : Math.max(minSize, init.h + dy);
    } else if (mode === 'se') {
      newW = Math.max(minSize, init.w + dx);
      newH = lock ? newW / aspect : Math.max(minSize, init.h - dy);
      newY = (init.y + init.h) - newH;
    } else if (mode === 'nw') {
      newW = Math.max(minSize, init.w - dx);
      newH = lock ? newW / aspect : Math.max(minSize, init.h + dy);
      newX = (init.x + init.w) - newW;
    } else if (mode === 'sw') {
      newW = Math.max(minSize, init.w - dx);
      newH = lock ? newW / aspect : Math.max(minSize, init.h - dy);
      newX = (init.x + init.w) - newW;
      newY = (init.y + init.h) - newH;
    }
    target.x = newX; target.y = newY; target.w = newW; target.h = newH;
    target.aspect = newW / Math.max(0.1, newH);
  }
}

function onPointerMove(e) {
  if (view.panning || view.pinch || view.space) return;
  if (e.touches && !e.touches.length) return;
  const s = getSettings();
  const px = getPointerPx(e);
  const mm = pxToMm(px.x, px.y, s);
  const clamped = clampToBed(mm, s);
  document.getElementById('coordsReadout').textContent =
    `X: ${clamped.x.toFixed(1)} mm  |  Y: ${clamped.y.toFixed(1)} mm`;

  if (state.tool === 'select' && !state.transformMode) {
    let hit = null;
    const selObj = getSelectedObject();
    if (selObj) hit = hitTestBox(px, selObj, s);
    if (!hit) {
      for (let i = state.drawnObjects.length - 1; i >= 0; i--) {
        hit = hitTestBox(px, state.drawnObjects[i], s);
        if (hit) break;
      }
    }
    if (!hit && state.media.type) hit = hitTestBox(px, state.media, s);

    if (hit === 'move') canvas.style.cursor = 'move';
    else if (hit === 'nw' || hit === 'se') canvas.style.cursor = 'nwse-resize';
    else if (hit === 'ne' || hit === 'sw') canvas.style.cursor = 'nesw-resize';
    else canvas.style.cursor = 'default';
  }

  if (state.transformMode && state.transformInit) {
    e.preventDefault();
    const init = state.transformInit;
    const dx = mm.x - init.startMm.x;
    const dy = mm.y - init.startMm.y;

    if (state.transformTarget === 'object') {
      const obj = getSelectedObject();
      if (obj) {
        const lock = document.getElementById('objLockAspect').checked;
        applyBoxTransform(obj, init, dx, dy, state.transformMode, lock, s);
        syncObjectPanel();
        rebuildPipeline();
      }
    } else if (state.transformTarget === 'media') {
      const lock = document.getElementById('imgLockAspect').checked;
      applyBoxTransform(state.media, init, dx, dy, state.transformMode, lock, s);
      syncMediaInputsFromState();
      if (state.transformMode === 'move') processMedia();
      else { scheduleMediaProcess(120); render(); }
    }
    return;
  }

  if (!state.isDrawing) return;
  e.preventDefault();

  if (state.tool === 'pen') {
    const last = state.currentStroke[state.currentStroke.length - 1];
    if (dist(last, clamped) >= Math.min(0.4, 2 / state.pxPerMm)) state.currentStroke.push(clamped);
  } else if (state.tool === 'line') {
    state.currentStroke = [state.dragStartMm, clamped];
  } else if (state.tool === 'rect') {
    const a = state.dragStartMm;
    state.currentStroke = [
      { x: a.x, y: a.y }, { x: clamped.x, y: a.y },
      { x: clamped.x, y: clamped.y }, { x: a.x, y: clamped.y },
      { x: a.x, y: a.y }
    ];
  } else if (state.tool === 'circle') {
    const c = state.dragStartMm;
    const r = dist(c, clamped);
    const steps = Math.max(32, Math.min(96, Math.round(r * 2)));
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      pts.push(clampToBed({ x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r }, s));
    }
    state.currentStroke = pts;
  }
  render();
}

function onPointerUp() {
  if (state.transformMode) {
    const wasMedia = (state.transformTarget === 'media');
    state.transformMode = null;
    state.transformTarget = null;
    state.transformInit = null;
    if (wasMedia) processMedia();
    else rebuildPipeline();
    return;
  }
  if (!state.isDrawing) return;
  state.isDrawing = false;

  if (state.currentStroke.length >= 2) {
    const stroke = (state.tool === 'pen')
      ? simplifyPolyline(state.currentStroke, Math.min(0.25, 1 / state.pxPerMm))
      : state.currentStroke;
    if (stroke.length >= 2 && pathLength(stroke) >= 0.5) {
      const obj = createObjectFromPaths(state.tool, [stroke]);
      state.drawnObjects.push(obj);
      selectObject(obj.id);
      rebuildPipeline();
    }
  }
  state.currentStroke = [];
}

initView();
canvas.addEventListener('mousedown', onPointerDown);
window.addEventListener('mousemove', onPointerMove);
window.addEventListener('mouseup', onPointerUp);
canvas.addEventListener('touchstart', onPointerDown, { passive: false });
window.addEventListener('touchmove', onPointerMove, { passive: false });
window.addEventListener('touchend', onPointerUp);

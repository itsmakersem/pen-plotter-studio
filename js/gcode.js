// Pen Plotter Studio: Plot plan, sharp corners and G-code output
/* =========================================================================
   PLOTPLAN: scherpe hoeken, meerdere keren tekenen, kleine sprongen overbruggen
   Elke lijn wordt een 'stroke' met stukken; tussen de stukken zit een hoek-actie.
   ========================================================================= */
// Draaihoek (0 = rechtdoor, 180 = terug) op punt i, gemeten over maximaal 'win' mm aan beide kanten,
// zodat een hoek met een piepklein tussenstukje ook als één hoek telt.
function turnAngle(pts, i, win, closed) {
  const n = pts.length;
  const walk = (dir) => {
    let left = win, k = i, cur = pts[i];
    for (let guard = 0; guard < n; guard++) {
      let nk = k + dir;
      if (closed) { if (nk < 0) nk = n - 2; else if (nk > n - 1) nk = 1; }
      else if (nk < 0 || nk > n - 1) break;
      const nx = pts[nk], d = dist(cur, nx);
      if (d >= left) return { x: cur.x + (nx.x - cur.x) * left / d, y: cur.y + (nx.y - cur.y) * left / d };
      left -= d; cur = nx; k = nk;
    }
    return cur;
  };
  const a = walk(-1), b = walk(1), p = pts[i];
  const ux = p.x - a.x, uy = p.y - a.y, vx = b.x - p.x, vy = b.y - p.y;
  if (Math.hypot(ux, uy) < 1e-6 || Math.hypot(vx, vy) < 1e-6) return 0;
  return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) * 180 / Math.PI;
}
const CORNER_WIN = 0.3;
function isClosedPath(pts) { return pts.length > 3 && dist(pts[0], pts[pts.length - 1]) < 0.02; }
function findCorners(pts, s) {
  const closed = isClosedPath(pts), n = pts.length, cand = [];
  const at = new Float64Array(n);
  for (let i = 1; i < n; i++) at[i] = at[i - 1] + dist(pts[i - 1], pts[i]);
  for (let i = 1; i < n - 1; i++) {
    const ang = turnAngle(pts, i, CORNER_WIN, closed);
    if (ang >= s.cornerAngle - 0.01) cand.push({ i, ang });
  }
  const joint = closed && turnAngle(pts, 0, CORNER_WIN, true) >= s.cornerAngle - 0.01;
  // Scherpste hoek wint als er meerdere vlak bij elkaar liggen
  const gap = Math.max(CORNER_WIN, s.cornerSpace), taken = [];
  if (joint) taken.push(0, at[n - 1]);
  const keep = [];
  for (const c of cand.sort((a, b) => b.ang - a.ang || a.i - b.i)) {
    // binair zoeken in de gesorteerde lijst van gekozen hoeken
    let lo = 0, hi = taken.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (taken[m] < at[c.i]) lo = m + 1; else hi = m; }
    if (lo < taken.length && taken[lo] - at[c.i] < gap - 1e-6) continue;
    if (lo > 0 && at[c.i] - taken[lo - 1] < gap - 1e-6) continue;
    taken.splice(lo, 0, at[c.i]); keep.push(c.i);
  }
  return { closed, joint, idx: keep.sort((a, b) => a - b) };
}
function extendPt(from, to, mm, s) {
  const d = dist(from, to);
  if (d < 1e-6 || mm <= 0) return { x: to.x, y: to.y };
  return clampToBed({ x: to.x + (to.x - from.x) * mm / d, y: to.y + (to.y - from.y) * mm / d }, s);
}
function buildStrokes(paths, s) {
  const out = [];
  let pen = null;
  for (const path of paths) {
    if (!path || path.length < 2) continue;
    const on = s.corners && (s.cornerFill || !path._fill);
    const c = on ? findCorners(path, s) : { closed: isClosedPath(path), joint: false, idx: [] };
    const cuts = [0, ...c.idx, path.length - 1];
    let base = [];
    for (let k = 0; k < cuts.length - 1; k++) base.push({ pts: path.slice(cuts[k], cuts[k + 1] + 1), startC: k > 0 || c.joint, endC: k < cuts.length - 2 || c.joint });
    if (on && s.cornerMode === 'lift' && s.cornerOver > 0) {
      base = base.map(p => {
        const q = p.pts.slice(), m = q.length;
        const first = p.startC ? extendPt(p.pts[1], p.pts[0], s.cornerOver, s) : null;
        const last = p.endC ? extendPt(p.pts[m - 2], p.pts[m - 1], s.cornerOver, s) : null;
        if (first) q.unshift(first);
        if (last) q.push(last);
        return { ...p, pts: q };
      });
    }
    const pieces = [];
    for (let pass = 0; pass < s.passes; pass++) {
      const back = !c.closed && pass % 2 === 1;
      const seq = back ? base.slice().reverse().map(p => ({ pts: p.pts.slice().reverse(), startC: p.endC, endC: p.startC })) : base;
      seq.forEach((p, k) => pieces.push({ ...p, corner: k > 0 || (pass > 0 && c.joint) }));   // corner = hoek-actie vóór dit stuk
    }
    const start = pieces[0].pts[0];
    const bridge = !!pen && s.bridge > 0 && dist(pen.p, start) <= s.bridge && pen.fill === !!path._fill && !(s.multicolor && pen.ink !== path._pen);
    out.push({ pieces, bridge, pen: s.multicolor ? path._pen : 0 });
    const lp = pieces[pieces.length - 1].pts;
    pen = { p: lp[lp.length - 1], fill: !!path._fill, ink: path._pen };
  }
  return out;
}
// Knip een stuk op in snel/langzaam rond de hoeken
function slowRuns(p, s) {
  const L = pathLength(p.pts), mm = Math.min(s.cornerSlowMm, L / 2);
  if (!s.corners || s.cornerSlow >= 100 || mm <= 0.01 || (!p.startC && !p.endC)) return [{ pts: p.pts, slow: false }];
  const a = p.startC ? mm : 0, b = p.endC ? L - mm : L;
  const marks = [a, b].filter(v => v > 1e-6 && v < L - 1e-6);
  const runs = []; let cur = [p.pts[0]], pos = 0, m = 0;
  const push = (end) => { const mid = (end.from + end.to) / 2; runs.push({ pts: cur, slow: mid < a || mid > b }); };
  let from = 0;
  for (let i = 1; i < p.pts.length; i++) {
    const A = p.pts[i - 1], B = p.pts[i], d = dist(A, B);
    while (m < marks.length && marks[m] <= pos + d + 1e-9) {
      const t = d ? (marks[m] - pos) / d : 0, q = { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t };
      if (dist(cur[cur.length - 1], q) > 1e-4) cur.push(q);
      if (cur.length > 1) push({ from, to: marks[m] });
      from = marks[m]; cur = [q]; m++;
    }
    if (dist(cur[cur.length - 1], B) > 1e-4) cur.push(B);
    pos += d;
  }
  if (cur.length > 1) push({ from, to: L });
  return runs;
}
function cornerUpAngle(s) { return Math.round(s.penDown + (s.penUp - s.penDown) * s.cornerLift / 100); }

// Schrijft de strokes als G-code. De pen is omhoog bij het begin en omlaag na de laatste lijn.
function emitStrokes(lines, s, strokes, pens) {
  const MX = (x) => fmt(machX(s, x)), MY = (y) => fmt(machY(s, y));
  const wait = (ms) => { if (ms > 0) lines.push(`G4 P${ms}`); };
  strokes.forEach((st, idx) => {
    const start = st.pieces[0].pts[0];
    if (st.bridge) lines.push(`G1 X${MX(start.x)} Y${MY(start.y)} F${s.drawF} ; Kleine sprong, pen blijft omlaag`);
    else {
      if (idx > 0) pens.up('Pen omhoog voor travel move');
      lines.push(`G0 X${MX(start.x)} Y${MY(start.y)} F${s.travelF} ; Travel move`);
      pens.down('Pen omlaag voor lijn');
    }
    let at = start;
    for (const p of st.pieces) {
      const p0 = p.pts[0];
      if (p.corner) {
        lines.push('M400 ; Scherpe hoek');                 // altijd wachten tot de kop echt op de hoek staat
        wait(s.cornerDwell);
        if (s.cornerMode === 'lift') {
          lines.push(`M280 P${s.servoPin} S${cornerUpAngle(s)}`); wait(s.cornerUpMs);
          if (dist(at, p0) > 0.0005) lines.push(`G0 X${MX(p0.x)} Y${MY(p0.y)} F${s.travelF}`, 'M400');
          lines.push(`M280 P${s.servoPin} S${s.penDown}`); wait(s.cornerDownMs);
        }
      }
      for (const r of slowRuns(p, s)) {
        const F = r.slow ? Math.max(50, Math.round(s.drawF * s.cornerSlow / 100)) : s.drawF;
        for (let i = 1; i < r.pts.length; i++) lines.push(`G1 X${MX(r.pts[i].x)} Y${MY(r.pts[i].y)}${i === 1 ? ' F' + F : ''}`);
      }
      at = p.pts[p.pts.length - 1];
    }
  });
}
function customLines(txt, title) {
  const l = String(txt || '').split(/\r?\n/).map(t => t.trim()).filter(Boolean);
  return l.length ? [`; --- ${title} ---`, ...l] : [];
}
// Alle lijnen, met een pauze tussen de kleuren
function emitDrawing(lines, s, strokes, pens) {
  const used = s.multicolor ? s.pens.filter(p => strokes.some(st => st.pen === p.id)) : [];
  if (used.length < 2) { emitStrokes(lines, s, strokes, pens); return; }
  lines.push(HOLD_MOTORS);
  used.forEach((p, i) => {
    if (i > 0) emitPenChange(lines, s, pens, p, i + 1, used.length);
    else lines.push(`; Kleur 1 van ${used.length}: ${asciiName(p)}`);
    emitStrokes(lines, s, strokes.filter(st => st.pen === p.id), pens);
  });
}
const HOLD_MOTORS = 'M84 S1800 ; Motoren 30 minuten vasthouden, zodat de positie klopt na het wisselen';
const asciiName = (p) => penName(p).normalize('NFD').replace(/[^\w -]/g, '').trim() || `Pen ${p.id}`;
function emitPenChange(lines, s, pens, p, nr, total) {
  lines.push(`; Kleur ${nr} van ${total}: ${asciiName(p)}`);
  pens.up('Pen omhoog');
  if (s.colorHome) lines.push(`G0 X${fmt(s.homeX)} Y${fmt(s.homeY)} F${s.travelF} ; Naar Home om de pen te wisselen`);
  lines.push('M400', `M117 Pen ${nr}: ${asciiName(p)}`);
  if (s.colorBeep) lines.push('M300 S1200 P250');
  if (s.colorPause === 'own') lines.push(...customLines(s.colorOwn, 'Eigen pauze-code'));
  else lines.push(`${s.colorPause === 'M25' ? 'M25' : 'M0'} ; Wissel de pen en ga verder`);
}
// Compleet bestand: begin, tekening, einde
function buildGcode(s, strokes, opt = {}) {
  const lines = [];
  const servo = (angle) => (comment) => {
    if (s.useM400) lines.push('M400');
    lines.push(`M280 P${s.servoPin} S${angle}${comment ? ' ; ' + comment : ''}`);
    if (s.delay > 0) lines.push(`G4 P${s.delay}`);
    if (s.useM400) lines.push('M400');
  };
  const pens = { up: servo(s.penUp), down: servo(s.penDown) };
  lines.push(`; ${opt.title || 'Pen Plotter Studio'}`);
  lines.push(`; Bed: ${s.bedX}x${s.bedY} mm | Home: X${s.homeX} Y${s.homeY} | Origin X${fmt(s.offX)} Y${fmt(s.offY)} | Y${s.invertY ? ' inverted' : ' normal'} | Paths: ${strokes.length}`);
  lines.push('G21', 'G90');
  if (s.accelOn) lines.push(`M204 P${s.accelDraw} T${s.accelTravel} ; Versnelling tekenen / verplaatsen`);
  pens.up('Pen omhoog bij start');
  if (s.useG92) lines.push(`G92 X${fmt(s.homeX)} Y${fmt(s.homeY)} ; Pen staat nu op Home`);
  lines.push(...customLines(s.startCode, 'Eigen begin-code'));
  lines.push(`G0 X${fmt(s.offX)} Y${fmt(s.offY)} F${s.travelF} ; Naar ORIGIN (papier X0 Y0), pen omhoog`);
  if (s.useM400) lines.push('M400');
  if (opt.body) opt.body(lines, pens); else emitDrawing(lines, s, strokes, pens);
  pens.up('Klaar: pen omhoog');
  if (s.music && !opt.noMusic && !opt.hold) lines.push(...buildMusicLines(s));
  lines.push(`G0 X${fmt(s.homeX)} Y${fmt(s.homeY)} F${s.travelF} ; Terug naar HOME met pen omhoog`);
  if (s.useM400) lines.push('M400');
  lines.push(...customLines(s.endCode, 'Eigen eind-code'));
  if (opt.hold) lines.push(HOLD_MOTORS);                  // er komt nog een kleur: positie en servo vasthouden
  if (s.useM282 && !opt.hold) lines.push(`M282 P${s.servoPin} ; Servo uitschakelen (detach)`);
  if (s.useM84 && !opt.hold) lines.push('M84 ; Stappenmotoren uitschakelen');
  return translateComments(lines).join('\n') + '\n';
}
// Commentaar achter een ; staat in de taal van de app (Nederlands) of in het Engels
function translateComments(lines) {
  return lines.map(l => { const i = l.indexOf('; '); return i < 0 ? l : l.slice(0, i + 2) + tr(l.slice(i + 2)); });
}
function gcodeBaseName() {
  const name = document.getElementById('gcodeFileName').value.trim() || 'tekening';
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\.gcode$/i, '').trim() || 'tekening';
}
// Eén bestand, of met "bestand per kleur" een bestand voor elke pen die gebruikt wordt
function gcodeFiles() {
  const s = getSettings(), base = gcodeBaseName(), used = s.multicolor && s.colorMode === 'files' ? usedPens(s) : [];
  if (used.length < 2) return [{ name: base + '.gcode', text: buildGcode(s, buildStrokes(state.finalPaths, s)), pen: used[0] || null }];
  return used.map((p, i) => ({
    pen: p, name: `${base}_${i + 1}_${asciiName(p).replace(/\s+/g, '-').toLowerCase()}.gcode`,
    text: buildGcode(s, buildStrokes(state.finalPaths.filter(q => q._pen === p.id), s), { title: `Pen Plotter Studio - kleur ${i + 1} van ${used.length}: ${asciiName(p)}`, hold: i < used.length - 1 })
  }));
}
function generateGcode() { return gcodeFiles()[0].text; }
// Kleine test: rijdt naar het papier, pauzeert zoals bij een kleurwissel en gaat weer verder
function generatePauseTest() {
  const s = getSettings(), at = (x, y) => `G0 X${fmt(machX(s, x))} Y${fmt(machY(s, y))} F${s.travelF}`;
  return buildGcode(s, [], {
    title: 'Pen Plotter Studio - pauzetest (pen blijft omhoog)', noMusic: true,
    body: (out, pens) => { out.push(HOLD_MOTORS, at(20, 20)); emitPenChange(out, s, pens, s.pens[1] || s.pens[0], 2, 2); out.push(at(40, 40), 'M400'); }
  });
}

// Testblad: links zonder hoekhulp, midden met stoppen, rechts met pen optillen
function generateCornerTest() {
  const s = { ...getSettings(), passes: 1, bridge: 0, cornerSpace: 1 };
  s.cornerAngle = Math.min(s.cornerAngle, 60);
  const w = 20, gap = 8, x0 = (s.bedX - 3 * w - 2 * gap) / 2, y0 = s.bedY / 2 - 22;
  const variants = [{ corners: false }, { corners: true, cornerMode: 'stop' }, { corners: true, cornerMode: 'lift' }];
  const code = buildGcode(s, [0, 1, 2], {
    title: 'Pen Plotter Studio - hoektest: 1 streepje = uit, 2 = stoppen, 3 = pen optillen', noMusic: true,
    body: (out, pens) => variants.forEach((v, k) => {
      const x = x0 + k * (w + gap), P = (a) => a.map(([px, py]) => ({ x: x + px, y: y0 + py }));
      const paths = [
        P([[0, 24], [20, 24], [20, 44], [0, 44], [0, 24]]),
        P([[0, 6], [5, 20], [10, 6], [15, 20], [20, 6]])
      ];
      for (let t = 0; t <= k; t++) paths.push(P([[8 + t * 2, 0], [8 + t * 2, 3]]));
      const vs = { ...s, ...v };
      if (k > 0) pens.up('Pen omhoog');
      emitStrokes(out, vs, buildStrokes(paths, vs), pens);
    })
  });
  return code;
}
// Loopt met de pen omhoog langs de rand van de tekening
function generateFrameTest() {
  const s = getSettings(), b = getBounds(state.finalPaths);
  const pts = [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY], [b.minX, b.minY]];
  return buildGcode(s, [], {
    title: 'Pen Plotter Studio - kader aflopen (pen blijft omhoog)', noMusic: true,
    body: (out) => { for (const [x, y] of pts) out.push(`G0 X${fmt(machX(s, x))} Y${fmt(machY(s, y))} F${s.travelF}`, 'M400', 'G4 P400'); }
  });
}
function saveTextFile(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  showToast(`${name} gedownload`);
}

/* ---------- Venster met de G-code. Bij losse bestanden kies je bovenin de kleur ---------- */
let gcodeView = { files: [], at: 0 };
function showGcodeFile(i) {
  gcodeView.at = i;
  document.getElementById('gcodeText').textContent = gcodeView.files[i].text;
  document.querySelectorAll('#gcodeTabs button').forEach((b, k) => b.setAttribute('aria-pressed', k === i));
}
function openGcodeView() {
  gcodeView.files = gcodeFiles();
  const tabs = document.getElementById('gcodeTabs'), many = gcodeView.files.length > 1;
  tabs.classList.toggle('hidden', !many);
  tabs.replaceChildren(...(many ? gcodeView.files : []).map((f, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.innerHTML = '<i></i><span></span>';
    b.firstChild.style.setProperty('--pen', f.pen.c); b.lastChild.textContent = `${i + 1}. ${penName(f.pen)}`;
    b.addEventListener('click', () => showGcodeFile(i));
    return b;
  }));
  document.getElementById('gcodeModal').classList.remove('hidden');
  showGcodeFile(0);
}
function copyText(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed'; ta.style.left = '-9999px';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); showToast('G-code gekopieerd naar klembord!'); }
  catch { showToast('Kopiëren mislukt'); }
  document.body.removeChild(ta);
}
function copyGcode() {
  if (state.finalPaths.length === 0) { showToast('Geen paden om te kopiëren'); return; }
  const files = gcodeFiles();
  if (files.length > 1) { openGcodeView(); showToast('Kies hier de kleur die je wilt kopiëren'); return; }
  copyText(files[0].text);
}
async function downloadGcode() {
  if (state.finalPaths.length === 0) { showToast('Geen paden om te downloaden'); return; }
  const files = gcodeFiles();
  if (files.length === 1) { saveTextFile(files[0].text, files[0].name); return; }
  if (window.plotterDesktop) {                           // Windows-app: één keer een map kiezen
    if (await window.plotterDesktop.saveFiles(files.map(f => ({ name: f.name, text: f.text })))) showToast(`${files.length} bestanden bewaard, voor elke kleur één`);
    return;
  }
  for (const f of files) { saveTextFile(f.text, f.name); await new Promise(r => setTimeout(r, 350)); }
  showToast(`${files.length} bestanden gedownload, voor elke kleur één`);
}

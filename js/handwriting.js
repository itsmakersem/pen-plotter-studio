// Pen Plotter Studio: Handwriting studio: practice sheets, scanning, text layout
/* =========================================================================
   6. HANDSCHRIFT STUDIO ENGINE (HOMOGRAPHY, ZHANG-SUEN, LINED PAPER, SPLITTER)
   ========================================================================= */
const hwPreviewCanvas = document.getElementById('hwPreviewCanvas');
const hwPreviewCtx = hwPreviewCanvas.getContext('2d');
const hwCanvasStage = document.getElementById('hwCanvasStage');
const hwUploadCanvas = document.getElementById('hwUploadPhotoCanvas');
const hwUploadCtx = hwUploadCanvas.getContext('2d');
const hwUploadStage = document.getElementById('hwUploadCanvasStage');
const hwTestCanvas = document.getElementById('hwTestCanvas');
const hwTestCtx = hwTestCanvas.getContext('2d');
const hwTouchUpCanvas = document.getElementById('hwTouchUpCanvas');
const hwTouchUpCtx = hwTouchUpCanvas.getContext('2d');

function computeHomography(srcPts, dstPts) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const x = srcPts[i].x, y = srcPts[i].y;
    const u = dstPts[i].x, v = dstPts[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
    }
    [A[col], A[pivot]] = [A[pivot], A[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    const div = A[col][col] || 1e-12;
    for (let c = col; c < n; c++) A[col][c] /= div;
    b[col] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col];
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

function applyHomography(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return {
    x: (H[0] * x + H[1] * y + H[2]) / w,
    y: (H[3] * x + H[4] * y + H[5]) / w
  };
}

function sampleBilinearLum(sdata, sw, sh, sx, sy) {
  const x = Math.max(0, Math.min(sw - 1.001, sx));
  const y = Math.max(0, Math.min(sh - 1.001, sy));
  const x0 = x | 0, y0 = y | 0;
  const fx = x - x0, fy = y - y0;
  const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy, w11 = fx * fy;
  const i00 = (y0 * sw + x0) * 4;
  const i10 = i00 + 4;
  const i01 = i00 + sw * 4;
  const i11 = i01 + 4;
  const r = sdata[i00] * w00 + sdata[i10] * w10 + sdata[i01] * w01 + sdata[i11] * w11;
  const g = sdata[i00 + 1] * w00 + sdata[i10 + 1] * w10 + sdata[i01 + 1] * w01 + sdata[i11 + 1] * w11;
  const b = sdata[i00 + 2] * w00 + sdata[i10 + 2] * w10 + sdata[i01 + 2] * w01 + sdata[i11 + 2] * w11;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const inkMin = Math.min(r, g, b);
  return lum * 0.72 + inkMin * 0.28;
}

function morphClose3x3(bin, w, h) {
  const dil = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const r = y * w;
    for (let x = 1; x < w - 1; x++) {
      if (
        bin[r + x] || bin[r - 1 + x] || bin[r + 1 + x] ||
        bin[r - w + x] || bin[r - w - 1 + x] || bin[r - w + 1 + x] ||
        bin[r + w + x] || bin[r + w - 1 + x] || bin[r + w + 1 + x]
      ) dil[r + x] = 1;
    }
  }
  const ero = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const r = y * w;
    for (let x = 1; x < w - 1; x++) {
      if (
        dil[r + x] && dil[r - 1 + x] && dil[r + 1 + x] &&
        dil[r - w + x] && dil[r - w - 1 + x] && dil[r - w + 1 + x] &&
        dil[r + w + x] && dil[r + w - 1 + x] && dil[r + w + 1 + x]
      ) ero[r + x] = 1;
    }
  }
  return ero;
}

function computeOtsuThreshold(grayArr) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < grayArr.length; i++) {
    hist[Math.max(0, Math.min(255, grayArr[i] | 0))]++;
  }
  const total = grayArr.length;
  if (total === 0) return 175;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, maxVar = -1, bestT = 175;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > maxVar) { maxVar = v; bestT = t; }
  }
  return bestT;
}

function extractCellBinary(sdata, sw, sh, toSrcH, c, r, cellRes, inset, mask, thresh, localNorm, doMorphClose) {
  const raw = new Float32Array(cellRes * cellRes);
  const valid = new Uint8Array(cellRes * cellRes);
  const interiorSamples = [];

  for (let py = 0; py < cellRes; py++) {
    const lv = py / (cellRes - 1);
    for (let px = 0; px < cellRes; px++) {
      const lu = px / (cellRes - 1);
      const idx = py * cellRes + px;
      if (lu < inset || lu > 1 - inset || lv < inset || lv > 1 - inset || (lu < mask && lv < mask)) {
        raw[idx] = 255;
        valid[idx] = 0;
        continue;
      }
      const sp = applyHomography(toSrcH, c * cellRes + px, r * cellRes + py);
      const lum = sampleBilinearLum(sdata, sw, sh, sp.x, sp.y);
      raw[idx] = lum;
      valid[idx] = 1;
      interiorSamples.push(lum);
    }
  }

  let bgLum = 245;
  if (localNorm && interiorSamples.length > 10) {
    interiorSamples.sort((a, b) => a - b);
    bgLum = interiorSamples[Math.min(interiorSamples.length - 1, Math.floor(interiorSamples.length * 0.85))];
  }
  const scaleFactor = localNorm ? (245 / Math.max(45, bgLum)) : 1.0;

  const norm = new Float32Array(cellRes * cellRes);
  for (let i = 0; i < raw.length; i++) {
    norm[i] = valid[i] ? Math.min(255, raw[i] * scaleFactor) : 255;
  }

  const smoothed = blurGray(norm, cellRes, cellRes);
  let bin = new Uint8Array(cellRes * cellRes);
  for (let i = 0; i < smoothed.length; i++) {
    if (valid[i] && smoothed[i] < thresh) bin[i] = 1;
  }
  if (doMorphClose) bin = morphClose3x3(bin, cellRes, cellRes);

  let inkCount = 0;
  for (let i = 0; i < bin.length; i++) if (bin[i]) inkCount++;
  return { bin, gray: smoothed, inkCount };
}

function extractCenterlineZhangSuen(binIn, w, h) {
  const img = new Uint8Array(binIn);
  let changed = true, iter = 0;
  const toRemove = [];
  while (changed && iter < 80) {
    changed = false; iter++;
    for (let step = 0; step < 2; step++) {
      toRemove.length = 0;
      for (let y = 1; y < h - 1; y++) {
        const r = y * w;
        for (let x = 1; x < w - 1; x++) {
          const idx = r + x;
          if (!img[idx]) continue;
          const p2 = img[idx - w], p3 = img[idx - w + 1], p4 = img[idx + 1];
          const p5 = img[idx + w + 1], p6 = img[idx + w], p7 = img[idx + w - 1];
          const p8 = img[idx - 1], p9 = img[idx - w - 1];
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const A = (p2 === 0 && p3 === 1 ? 1 : 0) + (p3 === 0 && p4 === 1 ? 1 : 0) +
                    (p4 === 0 && p5 === 1 ? 1 : 0) + (p5 === 0 && p6 === 1 ? 1 : 0) +
                    (p6 === 0 && p7 === 1 ? 1 : 0) + (p7 === 0 && p8 === 1 ? 1 : 0) +
                    (p8 === 0 && p9 === 1 ? 1 : 0) + (p9 === 0 && p2 === 1 ? 1 : 0);
          if (A !== 1) continue;
          if (step === 0) {
            if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
          } else {
            if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
          }
          toRemove.push(idx);
        }
      }
      if (toRemove.length > 0) {
        changed = true;
        for (let i = 0; i < toRemove.length; i++) img[toRemove[i]] = 0;
      }
    }
  }

  const dirs = [[1,0],[0,1],[-1,0],[0,-1],[1,1],[-1,1],[-1,-1],[1,-1]];

  for (let pass = 0; pass < 2; pass++) {
    const spurs = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (!img[idx]) continue;
        const nbs = [];
        for (const [dx, dy] of dirs) {
          const ni = (y + dy) * w + (x + dx);
          if (img[ni]) nbs.push(ni);
        }
        if (nbs.length === 1) {
          const n1 = nbs[0];
          const nx = n1 % w, ny = (n1 / w) | 0;
          let deg1 = 0;
          for (const [dx, dy] of dirs) if (img[(ny + dy) * w + (nx + dx)]) deg1++;
          if (deg1 >= 3) spurs.push(idx);
        }
      }
    }
    for (const s of spurs) img[s] = 0;
  }

  const visited = new Uint8Array(w * h);
  const degree = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!img[i]) continue;
      let deg = 0;
      for (const [dx, dy] of dirs) if (img[(y + dy) * w + (x + dx)]) deg++;
      degree[i] = deg;
    }
  }

  const chains = [];
  const traceFrom = (sx, sy) => {
    const chain = [];
    let cx = sx, cy = sy;
    while (true) {
      visited[cy * w + cx] = 1;
      chain.push({ x: cx, y: cy });
      let found = false;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx, ny = cy + dy;
        if (nx > 0 && nx < w - 1 && ny > 0 && ny < h - 1) {
          const ni = ny * w + nx;
          if (img[ni] && !visited[ni]) { cx = nx; cy = ny; found = true; break; }
        }
      }
      if (!found) break;
    }
    if (chain.length >= 2) chains.push(chain);
    else if (chain.length === 1) {
      const p = chain[0];
      chains.push([
        { x: p.x - 0.6, y: p.y },
        { x: p.x + 0.6, y: p.y },
        { x: p.x, y: p.y + 0.6 }
      ]);
    }
  };

  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++)
      if (img[y * w + x] && !visited[y * w + x] && degree[y * w + x] === 1) traceFrom(x, y);

  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++)
      if (img[y * w + x] && !visited[y * w + x]) traceFrom(x, y);

  let merged = true;
  while (merged && chains.length > 1) {
    merged = false;
    for (let i = 0; i < chains.length && !merged; i++) {
      for (let j = i + 1; j < chains.length && !merged; j++) {
        const a = chains[i], b = chains[j];
        const dEE = dist(a[a.length - 1], b[0]);
        const dES = dist(a[a.length - 1], b[b.length - 1]);
        const dSE = dist(a[0], b[b.length - 1]);
        const dSS = dist(a[0], b[0]);
        const minD = Math.min(dEE, dES, dSE, dSS);
        if (minD <= 2.5) {
          if (minD === dEE) chains[i] = [...a, ...b];
          else if (minD === dES) chains[i] = [...a, ...[...b].reverse()];
          else if (minD === dSE) chains[i] = [...b, ...a];
          else chains[i] = [...[...b].reverse(), ...a];
          chains.splice(j, 1);
          merged = true;
        }
      }
    }
  }
  return chains;
}

// Lined-Paper & Page Splitter in Handschrift Studio
function addRoundedRectPath(x1, y1, x2, y2, r) {
  const rr = Math.min(r, (x2 - x1) / 3, (y2 - y1) / 3);
  const pts = [];
  const arc = (cx, cy, a0, a1) => {
    for (let i = 0; i <= 6; i++) {
      const a = a0 + (a1 - a0) * (i / 6);
      pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr });
    }
  };
  arc(x2 - rr, y1 + rr, -Math.PI / 2, 0);
  arc(x2 - rr, y2 - rr, 0, Math.PI / 2);
  arc(x1 + rr, y2 - rr, Math.PI / 2, Math.PI);
  arc(x1 + rr, y1 + rr, Math.PI, Math.PI * 1.5);
  pts.push({ ...pts[0] });
  return pts;
}

function getHwLinedConfig() {
  const preset = document.getElementById('hwLinedPreset').value;
  const isLined = preset !== 'none';
  const spacing = Math.max(3, parseFloat(document.getElementById('hwLinedSpacing').value) || 8);
  const topOffset = Math.max(2, parseFloat(document.getElementById('hwLinedTopOffset').value) || 18);
  const yNudge = parseFloat(document.getElementById('hwLinedYNudge').value) || 0;
  const xNudge = parseFloat(document.getElementById('hwLinedXNudge').value) || 0;
  const leftMargin = Math.max(2, parseFloat(document.getElementById('hwLinedLeftMargin').value) || 22);
  const rightMargin = Math.max(2, parseFloat(document.getElementById('hwLinedRightMargin').value) || 12);
  const lockNotebook = isLined && document.getElementById('hwChkLockNotebook').checked;
  const wordWrap = document.getElementById('hwChkWordWrap').checked;
  const autoSplit = document.getElementById('hwChkAutoSplit').checked;
  return { preset, isLined, spacing, topOffset, yNudge, xNudge, leftMargin, rightMargin, lockNotebook, wordWrap, autoSplit };
}

function measureHwLineMm(line, fontKey, sizeMm, letterSpMm, wordSpMm) {
  const isSingleLine = ['my_handwriting', 'plotter_sans', 'plotter_narrow', 'plotter_mono', 'plotter_round'].includes(fontKey);
  if (!isSingleLine) return line.length * sizeMm * 0.56;
  const widthScale = fontKey === 'plotter_narrow' ? 0.72 : (fontKey === 'plotter_round' ? 1.08 : 1.0);
  const isMono = (fontKey === 'plotter_mono');
  let w = 0, count = 0;
  for (const ch of line) {
    if (ch === ' ') { w += wordSpMm; count++; }
    else {
      const g = (fontKey === 'my_handwriting' && state.customGlyphs[ch] && state.customGlyphs[ch].s && state.customGlyphs[ch].s.length > 0)
        ? state.customGlyphs[ch]
        : (BASE_FONT[ch] || BASE_FONT[ch.toUpperCase()] || BASE_FONT[' ']);
      const gw = isMono ? 0.72 : g.w * widthScale;
      w += gw * sizeMm + letterSpMm;
      count++;
    }
  }
  if (count > 0) w -= letterSpMm;
  return Math.max(0, w);
}

function computeHwParts() {
  const rawText = document.getElementById('hwTxtInput').value || '';
  const fontKey = document.getElementById('hwTxtFont').value;
  const sizeMm = parseFloat(document.getElementById('hwFontSize').value) || 14;
  const letterSpMm = parseFloat(document.getElementById('hwLetterSpacing').value) || 1.8;
  const wordSpMm = parseFloat(document.getElementById('hwWordSpacing').value) || 8.0;
  const lineH = parseFloat(document.getElementById('hwLineHeight').value) || 1.45;
  const bed = getSettings();
  const lc = getHwLinedConfig();

  const availW = Math.max(20, bed.bedX - lc.leftMargin - lc.rightMargin);
  const rawLines = rawText.split('\n');
  let wrappedLines = [];

  if (lc.wordWrap) {
    for (const para of rawLines) {
      if (para.trim() === '') { wrappedLines.push(''); continue; }
      const words = para.split(/\s+/);
      let cur = '';
      for (const word of words) {
        const candidate = cur ? `${cur} ${word}` : word;
        if (measureHwLineMm(candidate, fontKey, sizeMm, letterSpMm, wordSpMm) <= availW) {
          cur = candidate;
        } else {
          if (cur) wrappedLines.push(cur);
          cur = word;
        }
      }
      if (cur) wrappedLines.push(cur);
    }
  } else {
    wrappedLines = rawLines;
  }

  if (!wrappedLines.length) wrappedLines = [''];

  const stepMm = lc.lockNotebook ? lc.spacing : (sizeMm * lineH);
  const topPad = lc.isLined ? lc.topOffset : 12;
  const availH = Math.max(stepMm, bed.bedY - topPad - 12);
  const linesPerPart = lc.autoSplit ? Math.max(1, Math.floor(availH / stepMm) + 1) : wrappedLines.length;

  const parts = [];
  const ranges = [];
  for (let i = 0; i < wrappedLines.length; i += linesPerPart) {
    const chunk = wrappedLines.slice(i, i + linesPerPart);
    parts.push(chunk);
    ranges.push([i + 1, i + chunk.length]);
  }

  hwState.parts = parts;
  hwState.partLineRanges = ranges;
  if (hwState.activePart >= parts.length) hwState.activePart = Math.max(0, parts.length - 1);
  updateHwPartNavUI();
}

function updateHwPartNavUI() {
  const total = hwState.parts.length;
  const nav = document.getElementById('hwPartNavBar');
  const sendAllBtn = document.getElementById('hwBtnSendAllPartsToBed');
  const sendLabel = document.getElementById('hwBtnSendLabel');

  if (hwState.tab === 'text' && total > 1) {
    nav.classList.remove('hidden');
    sendAllBtn.classList.remove('hidden');
    document.getElementById('hwPartStatusBadge').textContent = `Deel ${hwState.activePart + 1} van ${total}`;
    const r = hwState.partLineRanges[hwState.activePart] || [1, 1];
    document.getElementById('hwPartLineRange').textContent = `Regels ${r[0]}–${r[1]}`;
    document.getElementById('hwBtnPartPrev').disabled = (hwState.activePart === 0);
    document.getElementById('hwBtnPartNext').disabled = (hwState.activePart >= total - 1);
    sendLabel.textContent = `Plaats Deel ${hwState.activePart + 1} op Plotterbed`;
    sendAllBtn.textContent = `Plaats alle delen op bed (${total} delen)`;
  } else {
    nav.classList.add('hidden');
    sendAllBtn.classList.add('hidden');
    sendLabel.textContent = 'Plaats op Plotterbed';
  }
}

function generateHwTextLocalSpace(linesOverride = null, partIndex = 0) {
  const lines = linesOverride || hwState.parts[hwState.activePart] || [''];
  const fontKey = document.getElementById('hwTxtFont').value;
  const sizeMm = parseFloat(document.getElementById('hwFontSize').value) || 14;
  const letterSpMm = parseFloat(document.getElementById('hwLetterSpacing').value) || 1.8;
  const wordSpMm = parseFloat(document.getElementById('hwWordSpacing').value) || 8.0;
  const lineH = parseFloat(document.getElementById('hwLineHeight').value) || 1.45;
  const slantDeg = parseFloat(document.getElementById('hwTextSlant').value) || 0;
  const isBold = document.getElementById('hwBtnBold').classList.contains('active');
  const organic = (parseFloat(document.getElementById('hwOrganicVar').value) || 0) / 100;
  const shapeVar = fontKey === 'my_handwriting' ? (parseFloat(document.getElementById('hwShapeVar').value) || 0) / 100 : 0;
  const wobble = (parseFloat(document.getElementById('hwStrokeWobble').value) || 0) / 100;
  const arcVal = parseFloat(document.getElementById('hwTextArc').value) || 0;
  const rotDeg = parseFloat(document.getElementById('hwTextRot').value) || 0;
  const frameStyle = document.getElementById('hwFrameStyle').value;
  const framePad = parseFloat(document.getElementById('hwFramePad').value) || 6;
  const lc = getHwLinedConfig();
  const bed = getSettings();

  const stepMm = lc.lockNotebook ? lc.spacing : (sizeMm * lineH);
  const rng = mulberry32(hwState.seed + partIndex * 997);
  const isSingleLine = ['my_handwriting', 'plotter_sans', 'plotter_narrow', 'plotter_mono', 'plotter_round'].includes(fontKey);

  let pathsYDown = [];

  if (!isSingleLine) {
    const fillMode = document.getElementById('hwOutlineFill').value;
    const hatchSp = parseFloat(document.getElementById('hwHatchSpacing').value) || 0.8;
    const sysPathsYUp = generateSystemOutlineText(lines, fontKey, sizeMm, stepMm, hwState.align, isBold, slantDeg, fillMode, hatchSp);
    if (sysPathsYUp.length > 0) {
      const b = getBounds(sysPathsYUp);
      pathsYDown = mapPathsKeepFill(sysPathsYUp, poly => poly.map(p => ({ x: p.x - b.minX, y: b.maxY - p.y })));
    }
  } else {
    const widthScale = fontKey === 'plotter_narrow' ? 0.72 : (fontKey === 'plotter_round' ? 1.08 : 1.0);
    const isMono = (fontKey === 'plotter_mono');
    const slantTan = Math.tan((slantDeg * Math.PI) / 180);
    const boldOffsets = isBold ? [-0.24, 0, 0.24] : [0];

    const getGlyph = (ch) => {
      if (fontKey === 'my_handwriting' && state.customGlyphs[ch] && state.customGlyphs[ch].s && state.customGlyphs[ch].s.length > 0) {
        return state.customGlyphs[ch];
      }
      return BASE_FONT[ch] || BASE_FONT[ch.toUpperCase()] || BASE_FONT[' '];
    };

    const lineInfos = lines.map(line => {
      let totalW = 0;
      const chars = [];
      for (const ch of line) {
        if (ch === ' ') {
          chars.push({ ch, adv: wordSpMm, glyph: null });
          totalW += wordSpMm;
        } else {
          const g = getGlyph(ch);
          const gw = isMono ? 0.72 : g.w * widthScale;
          const adv = gw * sizeMm + letterSpMm;
          chars.push({ ch, adv, glyph: g });
          totalW += adv;
        }
      }
      if (chars.length > 0) totalW -= letterSpMm;
      return { totalW: Math.max(0, totalW), chars };
    });

    const availW = Math.max(20, bed.bedX - lc.leftMargin - lc.rightMargin);
    const maxLineW = lc.lockNotebook ? availW : Math.max(1, ...lineInfos.map(l => l.totalW));

    lineInfos.forEach((info, lineIdx) => {
      let curX = 0;
      // slow baseline wave per line, like a real hand drifting up and down
      const wavePh = rng() * 6.28, waveLen = sizeMm * (5 + rng() * 4), waveAmp = 0.05 * sizeMm * organic;
      let drift = 0;
      if (hwState.align === 'center') curX = (maxLineW - info.totalW) / 2;
      else if (hwState.align === 'right') curX = maxLineW - info.totalW;
      const baseY = lineIdx * stepMm;

      for (const item of info.chars) {
        if (!item.glyph || !item.glyph.s) { curX += item.adv; continue; }
        const g = item.glyph;
        const scaleJ = 1 + gaussRng(rng) * 0.045 * organic;
        drift = drift * 0.7 + gaussRng(rng) * 0.03 * sizeMm * organic;
        const yDrift = drift + Math.sin(curX / waveLen * 6.28 + wavePh) * waveAmp;
        const tiltJ = gaussRng(rng) * 0.06 * organic;
        const spJ = gaussRng(rng) * 0.04 * sizeMm * organic;
        const gStrokes = shapeVar > 0 ? varyGlyphStrokes(g.s, g.w, rng, shapeVar) : g.s;

        for (const st of gStrokes) {
          for (const offX of boldOffsets) {
            let pts = st.map(([nx, ny]) => {
              const sx = nx * widthScale * sizeMm * scaleJ;
              const sy = ny * sizeMm * scaleJ;
              const sl = (1 - ny) * sizeMm * (slantTan + tiltJ);
              return { x: curX + sx + sl + offX, y: baseY + sy + yDrift };
            });
            if (fontKey === 'plotter_round' && pts.length >= 3) pts = smoothPolyline(pts, 1);
            pathsYDown.push(pts);
          }
        }
        curX += item.adv + spJ;
      }
    });
  }

  if (pathsYDown.length === 0) return null;

  if (wobble > 0) {
    const amp = wobble * 0.45;
    pathsYDown = mapPathsKeepFill(pathsYDown, poly => {
      const out = [poly[0]];
      for (let i = 1; i < poly.length; i++) {
        const a = poly[i - 1], b = poly[i];
        const steps = Math.max(1, Math.min(10, Math.ceil(dist(a, b) / 1.8)));
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const isEnd = (s === steps && i === poly.length - 1);
          out.push({
            x: a.x + (b.x - a.x) * t + (isEnd ? 0 : (rng() - 0.5) * amp),
            y: a.y + (b.y - a.y) * t + (isEnd ? 0 : (rng() - 0.5) * amp)
          });
        }
      }
      return out;
    });
  }

  if (Math.abs(arcVal) > 0.5 && !lc.lockNotebook) {
    const b = getBounds(pathsYDown);
    const cx = (b.minX + b.maxX) / 2;
    const radius = Math.max(25, (b.w * 1.4) / (Math.abs(arcVal) / 45));
    const sign = arcVal > 0 ? 1 : -1;
    pathsYDown = mapPathsKeepFill(pathsYDown, poly =>
      poly.map(p => {
        const dx = p.x - cx, dy = p.y - b.minY;
        const ang = dx / radius, r = radius + sign * dy;
        return { x: cx + Math.sin(ang) * r, y: b.minY + sign * (r - Math.cos(ang) * r) + (sign > 0 ? dy : 0) };
      })
    );
  }

  if (frameStyle !== 'none') {
    const b = getBounds(pathsYDown);
    const x1 = b.minX - framePad, y1 = b.minY - framePad;
    const x2 = b.maxX + framePad, y2 = b.maxY + framePad;
    if (frameStyle === 'rect') {
      pathsYDown.push([{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }, { x: x1, y: y1 }]);
    } else if (frameStyle === 'rounded') {
      pathsYDown.push(addRoundedRectPath(x1, y1, x2, y2, Math.min(8, framePad * 0.9)));
    } else if (frameStyle === 'double') {
      pathsYDown.push([{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }, { x: x1, y: y1 }]);
      const g = 2.0;
      pathsYDown.push([{ x: x1 - g, y: y1 - g }, { x: x2 + g, y: y1 - g }, { x: x2 + g, y: y2 + g }, { x: x1 - g, y: y2 + g }, { x: x1 - g, y: y1 - g }]);
    }
  }

  if (Math.abs(rotDeg) > 0.1 && !lc.lockNotebook) {
    const b = getBounds(pathsYDown);
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    const rad = (rotDeg * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    pathsYDown = mapPathsKeepFill(pathsYDown, poly =>
      poly.map(p => {
        const dx = p.x - cx, dy = p.y - cy;
        return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
      })
    );
  }

  const fb = getBounds(pathsYDown);
  const w = Math.max(0.1, fb.w), h = Math.max(0.1, fb.h);
  const baseLockedX = lc.leftMargin + lc.xNudge + fb.minX;
  const baseLockedY = (bed.bedY - lc.topOffset + lc.yNudge) - (fb.maxY - sizeMm);
  const lineIdx = hwState.lineOffsetIndex || 0;
  const lockedX = baseLockedX;
  const lockedY = baseLockedY - lineIdx * lc.spacing;

  return {
    w, h, lockedX, lockedY, baseLockedX, baseLockedY,
    normPaths: mapPathsKeepFill(pathsYDown, poly =>
      poly.map(p => ({ nx: (p.x - fb.minX) / w, ny: 1 - (p.y - fb.minY) / h }))
    )
  };
}

function rebuildHwTextVectors(keepCenter = true) {
  computeHwParts();
  const res = generateHwTextLocalSpace(hwState.parts[hwState.activePart], hwState.activePart);
  const bed = getSettings();
  const lc = getHwLinedConfig();
  if (!res || !res.normPaths.length) {
    hwState.textNormPaths = []; hwState.finalPaths = [];
    updateHwPreviewStats(); return;
  }
  const oldCx = hwState.textBox.x + hwState.textBox.w / 2;
  const oldCy = hwState.textBox.y + hwState.textBox.h / 2;
  hwState.textNormPaths = res.normPaths;
  hwState.textBox.w = res.w; hwState.textBox.h = res.h;
  hwState.baseLockedX = res.baseLockedX;
  hwState.baseLockedY = res.baseLockedY;

  if (lc.lockNotebook) {
    const minK = Math.ceil((res.baseLockedY - (bed.bedY - res.h)) / lc.spacing);
    const maxK = Math.floor(res.baseLockedY / lc.spacing);
    if (minK <= maxK) {
      hwState.lineOffsetIndex = Math.max(minK, Math.min(maxK, hwState.lineOffsetIndex || 0));
    }
    const snappedY = res.baseLockedY - (hwState.lineOffsetIndex || 0) * lc.spacing;
    hwState.textBox.x = Math.max(0, Math.min(bed.bedX - res.w, res.lockedX));
    hwState.textBox.y = Math.max(0, Math.min(bed.bedY - res.h, snappedY));
  } else if (keepCenter) {
    hwState.textBox.x = Math.max(0, Math.min(bed.bedX - res.w, oldCx - res.w / 2));
    hwState.textBox.y = Math.max(0, Math.min(bed.bedY - res.h, oldCy - res.h / 2));
  }
  syncHwPositionInputs();
  updateHwWorldPathsFromTextBox();
}

function syncHwPositionInputs() {
  document.getElementById('hwPosX').value = Number(hwState.textBox.x.toFixed(1));
  document.getElementById('hwPosY').value = Number(hwState.textBox.y.toFixed(1));
}

function syncHwServoControlsFromMain() {
  const penDown = Math.max(0, Math.min(180, parseInt(document.getElementById('setPenDown').value, 10) || 65));
  const penUp = Math.max(0, Math.min(180, parseInt(document.getElementById('setPenUp').value, 10) || 95));
  document.getElementById('hwPenDownSlider').value = penDown;
  document.getElementById('hwPenDownNum').value = penDown;
  document.getElementById('hwPenDownVal').textContent = penDown;
  document.getElementById('hwPenUpSlider').value = penUp;
  document.getElementById('hwPenUpNum').value = penUp;
  document.getElementById('hwPenUpVal').textContent = penUp;
  document.getElementById('hwServoSyncStatus').textContent =
    `Gesynchroniseerd met Marlin servo: omlaag S${penDown} / omhoog S${penUp}`;
}

function applyHwPenServoAngles(newDown, newUp) {
  const d = Math.max(0, Math.min(180, parseInt(newDown, 10) || 0));
  const u = Math.max(0, Math.min(180, parseInt(newUp, 10) || 0));
  document.getElementById('setPenDown').value = d;
  document.getElementById('setPenUp').value = u;
  syncHwServoControlsFromMain();
  rebuildPipeline();
}

function setHwVerticalOffset(newOffsetMm) {
  const bed = getSettings();
  const clampedOffset = Math.max(-150, Math.min(150, Number(newOffsetMm) || 0));
  const prevOffset = hwState.lastYOffset || 0;
  const deltaY = clampedOffset - prevOffset;
  hwState.lastYOffset = clampedOffset;

  document.getElementById('hwYOffsetNum').value = Number(clampedOffset.toFixed(1));
  document.getElementById('hwYOffsetSlider').value = Math.max(-50, Math.min(50, clampedOffset));
  document.getElementById('hwYOffsetVal').textContent = `${clampedOffset >= 0 ? '+' : ''}${clampedOffset.toFixed(1)} mm`;

  const lc = getHwLinedConfig();
  if (lc.lockNotebook) {
    rebuildHwTextVectors(true);
  } else {
    hwState.textBox.y = Math.max(0, Math.min(bed.bedY - hwState.textBox.h, hwState.textBox.y + deltaY));
    syncHwPositionInputs();
    updateHwWorldPathsFromTextBox();
  }
}

function generatePenHeightTestGcode() {
  const s = getSettings();
  const cx = fmt(machX(s, s.bedX / 2));
  const cy = fmt(machY(s, s.bedY / 2));
  return [
    '; Marlin Pen Hoogte Test (Handschrift Studio)',
    `G21`,
    `G90`,
    `M400`,
    `M280 P${s.servoPin} S${s.penUp} ; Pen omhoog (S${s.penUp})`,
    `G4 P${s.delay}`,
    ...(s.useG92 ? [`G92 X${fmt(s.homeX)} Y${fmt(s.homeY)}`] : []),
    `G0 X${cx} Y${cy} F${s.travelF}`,
    `M400`,
    `M280 P${s.servoPin} S${s.penDown} ; Pen omlaag testen (S${s.penDown})`,
    `G4 P600`,
    `G1 X${fmt(machX(s, s.bedX / 2 + 15))} Y${cy} F${s.drawF} ; Korte testlijn 15 mm`,
    `M400`,
    `M280 P${s.servoPin} S${s.penUp} ; Pen weer omhoog (S${s.penUp})`,
    `G4 P${s.delay}`,
    `G0 X${fmt(s.homeX)} Y${fmt(s.homeY)} F${s.travelF}`,
    `M400`,
    s.useM282 ? `M282 P${s.servoPin}` : '; Servo actief',
    s.useM84 ? 'M84' : '; Motoren actief'
  ].join('\n') + '\n';
}

function updateHwWorldPathsFromTextBox() {
  const b = hwState.textBox;
  hwState.finalPaths = mapPathsKeepFill(hwState.textNormPaths, poly =>
    poly.map(p => ({ x: b.x + p.nx * b.w, y: b.y + p.ny * b.h }))
  );
  updateHwPreviewStats();
}

// Sheet Builder (Tab 2)
function syncHwSheetInputsUI() {
  const c = state.sheetCfg;
  const list = parseSheetCharList(c.chars);
  document.getElementById('hwSheetPreset').value = c.preset;
  document.getElementById('hwUploadPreset').value = c.preset;
  document.getElementById('hwSheetCharsInput').value = c.chars;
  document.getElementById('hwUploadCharsInput').value = c.chars;
  document.getElementById('hwSheetCols').value = c.cols;
  document.getElementById('hwUploadCols').value = c.cols;
  document.getElementById('hwSheetRows').value = c.rows;
  document.getElementById('hwUploadRows').value = c.rows;
  document.getElementById('hwSheetMargin').value = c.margin;
  document.getElementById('hwSheetCharCount').textContent = `${list.length} tekens`;
  const bed = getSettings();
  document.getElementById('hwSheetBedReadout').value = `${bed.bedX} × ${bed.bedY}`;
}

function generatePlotterSheetPaths() {
  const bed = getSettings();
  const chars = parseSheetCharList(state.sheetCfg.chars);
  const cols = Math.max(4, Math.min(14, state.sheetCfg.cols || 10));
  const rows = Math.max(1, Math.min(16, state.sheetCfg.rows || Math.ceil(chars.length / cols)));
  const margin = Math.max(4, Math.min(35, state.sheetCfg.margin || 12));

  const W = Math.max(40, bed.bedX - margin * 2);
  const H = Math.max(40, bed.bedY - margin * 2);
  const cellW = W / cols, cellH = H / rows;
  const x0 = margin, y0 = margin, x1 = x0 + W, y1 = y0 + H;
  const paths = [];

  const drawBrackets = document.getElementById('hwChkBrackets').checked;
  const drawLabels = document.getElementById('hwChkCornerLabels').checked;
  const drawTicks = document.getElementById('hwChkBaselineTicks').checked;
  const serpentine = document.getElementById('hwChkSerpentine').checked;

  if (drawBrackets) {
    const arm = Math.min(7, cellW * 0.35, cellH * 0.35);
    paths.push([{ x: x0, y: y1 - arm }, { x: x0, y: y1 }, { x: x0 + arm, y: y1 }]);
    paths.push([{ x: x1 - arm, y: y1 }, { x: x1, y: y1 }, { x: x1, y: y1 - arm }]);
    paths.push([{ x: x1, y: y0 + arm }, { x: x1, y: y0 }, { x: x1 - arm, y: y0 }]);
    paths.push([{ x: x0 + arm, y: y0 }, { x: x0, y: y0 }, { x: x0, y: y0 + arm }]);
  }

  for (let r = 0; r <= rows; r++) {
    const y = y0 + r * cellH;
    paths.push((serpentine && r % 2 === 1) ? [{ x: x1, y }, { x: x0, y }] : [{ x: x0, y }, { x: x1, y }]);
  }
  for (let c = 0; c <= cols; c++) {
    const x = x0 + c * cellW;
    paths.push((serpentine && c % 2 === 1) ? [{ x, y: y1 }, { x, y: y0 }] : [{ x, y: y0 }, { x, y: y1 }]);
  }

  const lblSize = Math.min(3.2, cellH * 0.14, cellW * 0.16);
  const maxCells = Math.min(chars.length, cols * rows);
  for (let i = 0; i < maxCells; i++) {
    const ch = chars[i];
    const r = Math.floor(i / cols), c = i % cols;
    const bx = x0 + c * cellW;
    const byTop = y1 - r * cellH;

    if (drawTicks) {
      const baseY = byTop - cellH * 0.72;
      paths.push([{ x: bx, y: baseY }, { x: bx + 1.3, y: baseY }]);
      paths.push([{ x: bx + cellW - 1.3, y: baseY }, { x: bx + cellW, y: baseY }]);
    }

    if (drawLabels) {
      const g = BASE_FONT[ch];
      if (g && g.s) {
        const lx = bx + 1.3, lyTop = byTop - 1.3;
        for (const st of g.s) {
          paths.push(st.map(([nx, ny]) => ({ x: lx + nx * lblSize, y: lyTop - ny * lblSize })));
        }
      }
    }
  }

  document.getElementById('hwSheetStatCell').textContent = `${cellW.toFixed(1)} × ${cellH.toFixed(1)} mm`;
  document.getElementById('hwSheetStatChars').textContent = `${maxCells}`;
  return paths;
}

function rebuildHwSheetPreview() {
  hwState.finalPaths = generatePlotterSheetPaths();
  updateHwPreviewStats();
}

function updateHwPreviewStats() {
  let drawDist = 0;
  for (const p of hwState.finalPaths) drawDist += pathLength(p);
  document.getElementById('hwStatPaths').textContent = hwState.finalPaths.length;
  document.getElementById('hwStatDraw').textContent = `${Math.round(drawDist)} mm`;
  document.getElementById('hwSheetStatPaths').textContent = hwState.finalPaths.length;
  document.getElementById('hwSheetStatDraw').textContent = `${Math.round(drawDist)} mm`;
  renderHwPreviewCanvas();
}

// Studio Preview Canvas (Tab 1 & Tab 2)
function resizeHwPreviewCanvas() {
  if (!hwState.open || hwState.tab === 'upload') return;
  const bed = getSettings();
  const availW = Math.max(280, hwCanvasStage.clientWidth - 20);
  const availH = Math.min(window.innerHeight * 0.65, 580);
  const scaleX = (availW - hwState.padL - hwState.padR) / bed.bedX;
  const scaleY = (availH - hwState.padT - hwState.padB) / bed.bedY;
  hwState.pxPerMm = Math.max(0.8, Math.min(scaleX, scaleY));

  const cssW = Math.round(bed.bedX * hwState.pxPerMm + hwState.padL + hwState.padR);
  const cssH = Math.round(bed.bedY * hwState.pxPerMm + hwState.padT + hwState.padB);
  const dpr = window.devicePixelRatio || 1;

  hwPreviewCanvas.style.width = cssW + 'px';
  hwPreviewCanvas.style.height = cssH + 'px';
  hwPreviewCanvas.width = Math.round(cssW * dpr);
  hwPreviewCanvas.height = Math.round(cssH * dpr);
  hwPreviewCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  renderHwPreviewCanvas();
}

function hwMmToPx(xMm, yMm, bed) {
  return { x: hwState.padL + xMm * hwState.pxPerMm, y: hwState.padT + (bed.bedY - yMm) * hwState.pxPerMm };
}
function hwPxToMm(xPx, yPx, bed) {
  return { x: (xPx - hwState.padL) / hwState.pxPerMm, y: bed.bedY - (yPx - hwState.padT) / hwState.pxPerMm };
}
function hwGetBoxHandlesPx(box, bed) {
  return {
    nw: hwMmToPx(box.x, box.y + box.h, bed),
    ne: hwMmToPx(box.x + box.w, box.y + box.h, bed),
    sw: hwMmToPx(box.x, box.y, bed),
    se: hwMmToPx(box.x + box.w, box.y, bed)
  };
}

function renderHwPreviewCanvas() {
  const bed = getSettings();
  const bedWpx = bed.bedX * hwState.pxPerMm, bedHpx = bed.bedY * hwState.pxPerMm;
  const cssW = bedWpx + hwState.padL + hwState.padR, cssH = bedHpx + hwState.padT + hwState.padB;

  hwPreviewCtx.clearRect(0, 0, cssW, cssH);
  hwPreviewCtx.fillStyle = '#ffffff';
  hwPreviewCtx.fillRect(hwState.padL, hwState.padT, bedWpx, bedHpx);

  hwPreviewCtx.lineWidth = 1;
  for (let x = 0; x <= bed.bedX; x += 10) {
    const px = hwMmToPx(x, 0, bed).x;
    hwPreviewCtx.strokeStyle = (x % 50 === 0) ? '#dbe2ee' : '#eef2f7';
    hwPreviewCtx.beginPath(); hwPreviewCtx.moveTo(px, hwState.padT); hwPreviewCtx.lineTo(px, hwState.padT + bedHpx); hwPreviewCtx.stroke();
    if (x % 20 === 0 || x === bed.bedX) {
      hwPreviewCtx.fillStyle = '#94a0b8'; hwPreviewCtx.font = '10px monospace'; hwPreviewCtx.textAlign = 'center';
      hwPreviewCtx.fillText(x, px, hwState.padT + bedHpx + 14);
    }
  }
  for (let y = 0; y <= bed.bedY; y += 10) {
    const py = hwMmToPx(0, y, bed).y;
    hwPreviewCtx.strokeStyle = (y % 50 === 0) ? '#dbe2ee' : '#eef2f7';
    hwPreviewCtx.beginPath(); hwPreviewCtx.moveTo(hwState.padL, py); hwPreviewCtx.lineTo(hwState.padL + bedWpx, py); hwPreviewCtx.stroke();
    if (y % 20 === 0 || y === bed.bedY) {
      hwPreviewCtx.fillStyle = '#94a0b8'; hwPreviewCtx.font = '10px monospace'; hwPreviewCtx.textAlign = 'right';
      hwPreviewCtx.fillText(y, hwState.padL - 6, py + 3);
    }
  }
  hwPreviewCtx.strokeStyle = '#64748b'; hwPreviewCtx.lineWidth = 1.5;
  hwPreviewCtx.strokeRect(hwState.padL, hwState.padT, bedWpx, bedHpx);

  if (hwState.tab === 'text') {
    const lc = getHwLinedConfig();
    if (lc.isLined) {
      hwPreviewCtx.save();
      hwPreviewCtx.beginPath(); hwPreviewCtx.rect(hwState.padL, hwState.padT, bedWpx, bedHpx); hwPreviewCtx.clip();
      const marginX = hwMmToPx(lc.leftMargin + lc.xNudge, 0, bed).x;
      hwPreviewCtx.strokeStyle = 'rgba(244, 63, 94, 0.35)';
      hwPreviewCtx.lineWidth = 1.2;
      hwPreviewCtx.beginPath(); hwPreviewCtx.moveTo(marginX, hwState.padT); hwPreviewCtx.lineTo(marginX, hwState.padT + bedHpx); hwPreviewCtx.stroke();

      const activeLineIdx = lc.lockNotebook ? (hwState.lineOffsetIndex || 0) : -1;
      let lineIdx = 0;
      for (let yMm = bed.bedY - lc.topOffset + lc.yNudge; yMm >= 6; yMm -= lc.spacing) {
        if (yMm <= bed.bedY - 2) {
          const py = hwMmToPx(0, yMm, bed).y;
          const isActiveLine = (lineIdx === activeLineIdx);
          hwPreviewCtx.strokeStyle = isActiveLine ? 'rgba(16, 185, 129, 0.75)' : 'rgba(59, 130, 246, 0.28)';
          hwPreviewCtx.lineWidth = isActiveLine ? 1.8 : 1.0;
          hwPreviewCtx.beginPath(); hwPreviewCtx.moveTo(hwState.padL, py); hwPreviewCtx.lineTo(hwState.padL + bedWpx, py); hwPreviewCtx.stroke();
          if (lineIdx === 0 || lineIdx === 9 || isActiveLine) {
            hwPreviewCtx.fillStyle = isActiveLine ? '#059669' : 'rgba(59, 130, 246, 0.65)';
            hwPreviewCtx.font = isActiveLine ? 'bold 9px monospace' : '9px monospace';
            hwPreviewCtx.textAlign = 'left';
            hwPreviewCtx.fillText(`L${lineIdx + 1}`, hwState.padL + 3, py - 2);
          }
        }
        lineIdx++;
      }
      hwPreviewCtx.restore();
    }
  }

  hwPreviewCtx.save();
  hwPreviewCtx.strokeStyle = '#1e3a8a'; hwPreviewCtx.lineWidth = 1.25; hwPreviewCtx.lineCap = 'round'; hwPreviewCtx.lineJoin = 'round';
  hwPreviewCtx.beginPath();
  for (const path of hwState.finalPaths) {
    if (path.length < 2) continue;
    const p0 = hwMmToPx(path[0].x, path[0].y, bed);
    hwPreviewCtx.moveTo(p0.x, p0.y);
    for (let i = 1; i < path.length; i++) {
      const pi = hwMmToPx(path[i].x, path[i].y, bed);
      hwPreviewCtx.lineTo(pi.x, pi.y);
    }
  }
  hwPreviewCtx.stroke(); hwPreviewCtx.restore();

  if (hwState.tab === 'text' && hwState.finalPaths.length > 0) {
    const box = hwState.textBox;
    const h = hwGetBoxHandlesPx(box, bed);
    const bw = h.ne.x - h.nw.x, bh = h.sw.y - h.nw.y;
    hwPreviewCtx.save();
    hwPreviewCtx.strokeStyle = '#10b981'; hwPreviewCtx.lineWidth = 1.5; hwPreviewCtx.setLineDash([5, 3]);
    hwPreviewCtx.strokeRect(h.nw.x, h.nw.y, bw, bh);
    hwPreviewCtx.setLineDash([]);

    const lcLabel = getHwLinedConfig();
    const regelTag = lcLabel.lockNotebook ? ` | Regel ${(hwState.lineOffsetIndex || 0) + 1}` : '';
    const label = `${box.w.toFixed(1)} × ${box.h.toFixed(1)} mm (X:${box.x.toFixed(1)} Y:${box.y.toFixed(1)}${regelTag})`;
    hwPreviewCtx.font = 'bold 10px monospace';
    const tw = hwPreviewCtx.measureText(label).width + 12;
    const lx = Math.max(hwState.padL, Math.min(hwState.padL + bedWpx - tw, h.nw.x + bw / 2 - tw / 2));
    const ly = Math.max(hwState.padT + 4, h.nw.y - 22);
    hwPreviewCtx.fillStyle = '#1e293b'; hwPreviewCtx.fillRect(lx, ly, tw, 18);
    hwPreviewCtx.fillStyle = '#6ee7b7'; hwPreviewCtx.textAlign = 'center';
    hwPreviewCtx.fillText(label, lx + tw / 2, ly + 12);

    const hs = 9;
    for (const pt of [h.nw, h.ne, h.sw, h.se]) {
      hwPreviewCtx.fillStyle = '#ffffff'; hwPreviewCtx.strokeStyle = '#10b981'; hwPreviewCtx.lineWidth = 2;
      hwPreviewCtx.fillRect(pt.x - hs / 2, pt.y - hs / 2, hs, hs);
      hwPreviewCtx.strokeRect(pt.x - hs / 2, pt.y - hs / 2, hs, hs);
    }
    hwPreviewCtx.restore();
  }

  const originPx = hwMmToPx(0, 0, bed);
  hwPreviewCtx.fillStyle = '#3b82f6'; hwPreviewCtx.beginPath(); hwPreviewCtx.arc(originPx.x, originPx.y, 4.5, 0, Math.PI * 2); hwPreviewCtx.fill();
  hwPreviewCtx.fillStyle = '#60a5fa'; hwPreviewCtx.font = 'bold 10px sans-serif'; hwPreviewCtx.textAlign = 'left';
  hwPreviewCtx.fillText('ORIGIN (X0, Y0)', hwState.padL + 6, hwState.padT + bedHpx + 26);
}

function getHwBedPtr(e) {
  const r = hwPreviewCanvas.getBoundingClientRect();
  const cx = e.touches ? e.touches[0].clientX : e.clientX;
  const cy = e.touches ? e.touches[0].clientY : e.clientY;
  return { x: cx - r.left, y: cy - r.top };
}
function hitHwTextBox(px, bed) {
  if (hwState.tab !== 'text' || !hwState.finalPaths.length) return null;
  const h = hwGetBoxHandlesPx(hwState.textBox, bed);
  for (const k of ['nw', 'ne', 'sw', 'se']) {
    if (Math.abs(px.x - h[k].x) <= 11 && Math.abs(px.y - h[k].y) <= 11) return k;
  }
  if (px.x >= h.nw.x - 4 && px.x <= h.ne.x + 4 && px.y >= h.nw.y - 4 && px.y <= h.sw.y + 4) return 'move';
  return null;
}
hwPreviewCanvas.addEventListener('mousedown', e => {
  const bed = getSettings(), px = getHwBedPtr(e), hit = hitHwTextBox(px, bed);
  if (!hit) return;
  e.preventDefault();
  hwState.dragMode = hit;
  hwState.dragInit = { startMm: hwPxToMm(px.x, px.y, bed), ...hwState.textBox };
});
hwPreviewCanvas.addEventListener('touchstart', e => {
  const bed = getSettings(), px = getHwBedPtr(e), hit = hitHwTextBox(px, bed);
  if (!hit) return;
  e.preventDefault();
  hwState.dragMode = hit;
  hwState.dragInit = { startMm: hwPxToMm(px.x, px.y, bed), ...hwState.textBox };
}, { passive: false });

window.addEventListener('mousemove', e => {
  if (!hwState.open || hwState.tab === 'upload') return;
  const bed = getSettings(), px = getHwBedPtr(e), mm = hwPxToMm(px.x, px.y, bed);
  const cx = Math.max(0, Math.min(bed.bedX, mm.x)), cy = Math.max(0, Math.min(bed.bedY, mm.y));
  document.getElementById('hwCoordsReadout').textContent = `X: ${cx.toFixed(1)} mm  |  Y: ${cy.toFixed(1)} mm`;
  if (!hwState.dragMode) {
    const hit = hitHwTextBox(px, bed);
    hwPreviewCanvas.style.cursor = hit === 'move' ? 'move' : (hit === 'nw' || hit === 'se' ? 'nwse-resize' : (hit ? 'nesw-resize' : 'default'));
    return;
  }
  e.preventDefault();
  const init = hwState.dragInit, dx = mm.x - init.startMm.x, dy = mm.y - init.startMm.y;
  const aspect = init.w / Math.max(0.1, init.h);
  if (hwState.dragMode === 'move') {
    const lc = getHwLinedConfig();
    const rawX = init.x + dx;
    const rawY = init.y + dy;
    if (lc.lockNotebook && lc.spacing > 0) {
      const baseX = Math.max(0, Math.min(bed.bedX - init.w, hwState.baseLockedX));
      const snappedX = (Math.abs(rawX - baseX) < 6.0) ? baseX : Math.max(0, Math.min(bed.bedX - init.w, rawX));
      const minK = Math.ceil((hwState.baseLockedY - (bed.bedY - init.h)) / lc.spacing);
      const maxK = Math.floor(hwState.baseLockedY / lc.spacing);
      let k = Math.round((hwState.baseLockedY - rawY) / lc.spacing);
      if (minK <= maxK) k = Math.max(minK, Math.min(maxK, k));
      hwState.lineOffsetIndex = k;
      const snappedY = Math.max(0, Math.min(bed.bedY - init.h, hwState.baseLockedY - k * lc.spacing));
      hwState.textBox.x = snappedX;
      hwState.textBox.y = snappedY;
    } else {
      hwState.textBox.x = Math.max(0, Math.min(bed.bedX - init.w, rawX));
      hwState.textBox.y = Math.max(0, Math.min(bed.bedY - init.h, rawY));
    }
  } else {
    let nw = init.w, nh = init.h, nx = init.x, ny = init.y;
    if (hwState.dragMode === 'ne') { nw = Math.max(5, init.w + dx); nh = nw / aspect; }
    else if (hwState.dragMode === 'se') { nw = Math.max(5, init.w + dx); nh = nw / aspect; ny = (init.y + init.h) - nh; }
    else if (hwState.dragMode === 'nw') { nw = Math.max(5, init.w - dx); nh = nw / aspect; nx = (init.x + init.w) - nw; }
    else if (hwState.dragMode === 'sw') { nw = Math.max(5, init.w - dx); nh = nw / aspect; nx = (init.x + init.w) - nw; ny = (init.y + init.h) - nh; }
    hwState.textBox = { x: nx, y: ny, w: nw, h: nh };
  }
  syncHwPositionInputs();
  updateHwWorldPathsFromTextBox();
});
window.addEventListener('touchmove', e => {
  if (!hwState.dragMode) return;
  e.preventDefault();
  const bed = getSettings(), px = getHwBedPtr(e), mm = hwPxToMm(px.x, px.y, bed);
  const init = hwState.dragInit, dx = mm.x - init.startMm.x, dy = mm.y - init.startMm.y;
  const aspect = init.w / Math.max(0.1, init.h);
  if (hwState.dragMode === 'move') {
    const lc = getHwLinedConfig();
    const rawX = init.x + dx;
    const rawY = init.y + dy;
    if (lc.lockNotebook && lc.spacing > 0) {
      const baseX = Math.max(0, Math.min(bed.bedX - init.w, hwState.baseLockedX));
      const snappedX = (Math.abs(rawX - baseX) < 6.0) ? baseX : Math.max(0, Math.min(bed.bedX - init.w, rawX));
      const minK = Math.ceil((hwState.baseLockedY - (bed.bedY - init.h)) / lc.spacing);
      const maxK = Math.floor(hwState.baseLockedY / lc.spacing);
      let k = Math.round((hwState.baseLockedY - rawY) / lc.spacing);
      if (minK <= maxK) k = Math.max(minK, Math.min(maxK, k));
      hwState.lineOffsetIndex = k;
      const snappedY = Math.max(0, Math.min(bed.bedY - init.h, hwState.baseLockedY - k * lc.spacing));
      hwState.textBox.x = snappedX;
      hwState.textBox.y = snappedY;
    } else {
      hwState.textBox.x = Math.max(0, Math.min(bed.bedX - init.w, rawX));
      hwState.textBox.y = Math.max(0, Math.min(bed.bedY - init.h, rawY));
    }
  } else {
    let nw = init.w, nh = init.h, nx = init.x, ny = init.y;
    if (hwState.dragMode === 'ne') { nw = Math.max(5, init.w + dx); nh = nw / aspect; }
    else if (hwState.dragMode === 'se') { nw = Math.max(5, init.w + dx); nh = nw / aspect; ny = (init.y + init.h) - nh; }
    else if (hwState.dragMode === 'nw') { nw = Math.max(5, init.w - dx); nh = nw / aspect; nx = (init.x + init.w) - nw; }
    else if (hwState.dragMode === 'sw') { nw = Math.max(5, init.w - dx); nh = nw / aspect; nx = (init.x + init.w) - nw; ny = (init.y + init.h) - nh; }
    hwState.textBox = { x: nx, y: ny, w: nw, h: nh };
  }
  syncHwPositionInputs();
  updateHwWorldPathsFromTextBox();
}, { passive: false });
window.addEventListener('mouseup', () => { hwState.dragMode = null; hwState.dragInit = null; });
window.addEventListener('touchend', () => { hwState.dragMode = null; hwState.dragInit = null; });

// Tab 3: Upload & Extraction
function setHwPhotoSourceCanvas(srcCanvas) {
  hwState.photoCanvasSrc = srcCanvas;
  const sctx = srcCanvas.getContext('2d');
  hwState.photoImgData = sctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height).data;
  hwState.corners = [{ u: 0.06, v: 0.06 }, { u: 0.94, v: 0.06 }, { u: 0.94, v: 0.94 }, { u: 0.06, v: 0.94 }];
  hwState.lastExtractedPreview = [];
  document.getElementById('hwCenterEmptyDrop').classList.add('hidden');
  hwUploadCanvas.classList.remove('hidden');
  document.getElementById('hwOvShowMask').checked = true;
  renderHwUploadOverlay();
}

function loadHwUploadedPhoto(file) {
  if (!file || !file.type.startsWith('image/')) { showToast('Upload een PNG of JPG foto'); return; }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    setHwPhotoSourceCanvas(c);
    showToast('Foto geladen — sleep de 4 groene hoeken op de L-markeringen');
  };
  img.src = url;
}

function rotateHwPhoto90() {
  const src = hwState.photoCanvasSrc;
  if (!src) return;
  const dst = document.createElement('canvas');
  dst.width = src.height; dst.height = src.width;
  const dctx = dst.getContext('2d');
  dctx.translate(dst.width / 2, dst.height / 2);
  dctx.rotate(Math.PI / 2);
  dctx.drawImage(src, -src.width / 2, -src.height / 2);
  setHwPhotoSourceCanvas(dst);
  showToast('Foto 90° geroteerd');
}

function loadHwDemoHandwrittenSheet() {
  const chars = parseSheetCharList(state.sheetCfg.chars);
  const cols = Math.max(4, Math.min(14, state.sheetCfg.cols || 10));
  const rows = Math.max(1, Math.min(16, state.sheetCfg.rows || Math.ceil(chars.length / cols)));
  const W = 1100, H = Math.round(W * (rows / cols) * 1.15);
  const pad = 65;
  const gw = W - pad * 2, gh = H - pad * 2;
  const cw = gw / cols, ch = gh / rows;

  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#f8f7f3'; g.fillRect(0, 0, W, H);

  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, 'rgba(255,255,255,0.2)');
  grad.addColorStop(1, 'rgba(130,125,115,0.28)');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);

  g.strokeStyle = '#64748b'; g.lineWidth = 1.6;
  for (let r = 0; r <= rows; r++) {
    g.beginPath(); g.moveTo(pad, pad + r * ch); g.lineTo(pad + gw, pad + r * ch); g.stroke();
  }
  for (let col = 0; col <= cols; col++) {
    g.beginPath(); g.moveTo(pad + col * cw, pad); g.lineTo(pad + col * cw, pad + gh); g.stroke();
  }

  g.strokeStyle = '#0f172a'; g.lineWidth = 4;
  const arm = 22;
  const brk = (pts) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); };
  brk([[pad, pad + arm], [pad, pad], [pad + arm, pad]]);
  brk([[pad + gw - arm, pad], [pad + gw, pad], [pad + gw, pad + arm]]);
  brk([[pad + gw, pad + gh - arm], [pad + gw, pad + gh], [pad + gw - arm, pad + gh]]);
  brk([[pad + arm, pad + gh], [pad, pad + gh], [pad, pad + gh - arm]]);

  const rng = mulberry32(42);
  const maxCells = Math.min(chars.length, cols * rows);
  for (let i = 0; i < maxCells; i++) {
    const chChar = chars[i];
    const r = Math.floor(i / cols), col = i % cols;
    const bx = pad + col * cw, by = pad + r * ch;

    g.fillStyle = '#475569'; g.font = 'bold 11px monospace';
    g.fillText(chChar, bx + 5, by + 13);

    const glyph = BASE_FONT[chChar];
    if (glyph && glyph.s) {
      const capH = ch * 0.46;
      const ox = bx + (cw - glyph.w * capH) / 2 + (rng() - 0.5) * 4;
      const oy = by + ch * 0.26 + (rng() - 0.5) * 3;
      g.strokeStyle = '#111827'; g.lineWidth = 3.2; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath();
      for (const st of glyph.s) {
        st.forEach(([nx, ny], idx) => {
          const jx = (rng() - 0.5) * 2.5, jy = (rng() - 0.5) * 2.5;
          const x = ox + nx * capH + (1 - ny) * capH * 0.14 + jx;
          const y = oy + ny * capH + jy;
          if (idx === 0) g.moveTo(x, y); else g.lineTo(x, y);
        });
      }
      g.stroke();
    }
  }

  setHwPhotoSourceCanvas(c);
  hwState.corners = [
    { u: pad / W, v: pad / H },
    { u: (pad + gw) / W, v: pad / H },
    { u: (pad + gw) / W, v: (pad + gh) / H },
    { u: pad / W, v: (pad + gh) / H }
  ];
  renderHwUploadOverlay();
  showToast('Demo handschrift vel geladen! Klik op "Extraheer & Opslaan"');
}

function getHwSheetHomography(dstW, dstH) {
  const src = hwState.photoCanvasSrc;
  if (!src) return null;
  const dstPts = [{ x: 0, y: 0 }, { x: dstW, y: 0 }, { x: dstW, y: dstH }, { x: 0, y: dstH }];
  const srcPts = hwState.corners.map(c => ({ x: c.u * src.width, y: c.v * src.height }));
  return {
    toSrc: computeHomography(dstPts, srcPts),
    toDst: computeHomography(srcPts, dstPts)
  };
}

let hwOverlayTimer = null;
function scheduleHwOverlayRender(ms = 35) {
  clearTimeout(hwOverlayTimer);
  hwOverlayTimer = setTimeout(renderHwUploadOverlay, ms);
}

function renderHwUploadOverlay() {
  const src = hwState.photoCanvasSrc;
  if (!src) return;
  const availW = Math.max(300, hwUploadStage.clientWidth - 20);
  const maxH = Math.min(window.innerHeight * 0.62, 560);
  const sc = Math.min(availW / src.width, maxH / src.height, 1);
  const cw = Math.round(src.width * sc), ch = Math.round(src.height * sc);
  hwUploadCanvas.width = cw; hwUploadCanvas.height = ch;

  hwUploadCtx.clearRect(0, 0, cw, ch);
  hwUploadCtx.drawImage(src, 0, 0, cw, ch);

  const cols = Math.max(4, Math.min(14, state.sheetCfg.cols || 10));
  const rows = Math.max(1, Math.min(16, state.sheetCfg.rows || 7));
  const chars = parseSheetCharList(state.sheetCfg.chars);
  const maxCells = Math.min(chars.length, cols * rows);
  const inset = (parseInt(document.getElementById('hwExtInset').value, 10) || 10) / 100;
  const mask = (parseInt(document.getElementById('hwExtMask').value, 10) || 25) / 100;
  const thresh = parseInt(document.getElementById('hwExtThresh').value, 10) || 175;
  const localNorm = document.getElementById('hwExtLocalNorm').checked;
  const doMorphClose = document.getElementById('hwExtMorphClose').checked;
  const showGrid = document.getElementById('hwOvShowGrid').checked;
  const showMask = document.getElementById('hwOvShowMask').checked;
  const showVec = document.getElementById('hwOvShowVec').checked;

  const H = computeHomography(
    [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
    hwState.corners.map(c => ({ x: c.u * cw, y: c.v * ch }))
  );
  const mapPt = (u, v) => applyHomography(H, u, v);

  const q0 = mapPt(0, 0), q1 = mapPt(1, 0), q2 = mapPt(1, 1), q3 = mapPt(0, 1);
  hwUploadCtx.save();
  hwUploadCtx.strokeStyle = '#10b981'; hwUploadCtx.lineWidth = 2;
  hwUploadCtx.beginPath(); hwUploadCtx.moveTo(q0.x, q0.y); hwUploadCtx.lineTo(q1.x, q1.y);
  hwUploadCtx.lineTo(q2.x, q2.y); hwUploadCtx.lineTo(q3.x, q3.y); hwUploadCtx.closePath(); hwUploadCtx.stroke();

  const detBadge = document.getElementById('hwDetectedCountBadge');
  if (hwState.photoImgData) {
    const prevRes = 44;
    const prevHom = getHwSheetHomography(cols * prevRes, rows * prevRes);
    let detectedCells = 0;

    if (showMask) hwUploadCtx.fillStyle = 'rgba(16, 185, 129, 0.72)';

    for (let i = 0; i < maxCells; i++) {
      const r = Math.floor(i / cols), c = i % cols;
      const { bin, inkCount } = extractCellBinary(
        hwState.photoImgData, src.width, src.height,
        prevHom.toSrc, c, r, prevRes, inset, mask, thresh, localNorm, doMorphClose
      );
      if (inkCount >= 3) detectedCells++;

      if (showMask && inkCount > 0) {
        const u0 = c / cols, u1 = (c + 1) / cols, v0 = r / rows, v1 = (r + 1) / rows;
        const du = (u1 - u0) / (prevRes - 1), dv = (v1 - v0) / (prevRes - 1);
        for (let py = 0; py < prevRes; py++) {
          const rowOff = py * prevRes;
          for (let px = 0; px < prevRes; px++) {
            if (bin[rowOff + px]) {
              const dp = mapPt(u0 + px * du, v0 + py * dv);
              hwUploadCtx.fillRect(dp.x - 1.2, dp.y - 1.2, 2.5, 2.5);
            }
          }
        }
      }
    }
    detBadge.textContent = `Herkend: ${detectedCells} / ${maxCells} tekens`;
    detBadge.classList.remove('hidden');
  }

  if (showGrid) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u0 = c / cols, u1 = (c + 1) / cols, v0 = r / rows, v1 = (r + 1) / rows;
        const p00 = mapPt(u0, v0), p10 = mapPt(u1, v0), p11 = mapPt(u1, v1), p01 = mapPt(u0, v1);

        hwUploadCtx.strokeStyle = 'rgba(56, 189, 248, 0.72)'; hwUploadCtx.lineWidth = 1;
        hwUploadCtx.beginPath(); hwUploadCtx.moveTo(p00.x, p00.y); hwUploadCtx.lineTo(p10.x, p10.y);
        hwUploadCtx.lineTo(p11.x, p11.y); hwUploadCtx.lineTo(p01.x, p01.y); hwUploadCtx.closePath(); hwUploadCtx.stroke();

        if (mask > 0) {
          const m10 = mapPt(u0 + (u1 - u0) * mask, v0);
          const m11 = mapPt(u0 + (u1 - u0) * mask, v0 + (v1 - v0) * mask);
          const m01 = mapPt(u0, v0 + (v1 - v0) * mask);
          hwUploadCtx.fillStyle = 'rgba(250, 204, 21, 0.24)';
          hwUploadCtx.beginPath(); hwUploadCtx.moveTo(p00.x, p00.y); hwUploadCtx.lineTo(m10.x, m10.y);
          hwUploadCtx.lineTo(m11.x, m11.y); hwUploadCtx.lineTo(m01.x, m01.y); hwUploadCtx.closePath(); hwUploadCtx.fill();
        }

        const idx = r * cols + c;
        if (idx < chars.length) {
          const lp = mapPt(u0 + (u1 - u0) * 0.84, v0 + (v1 - v0) * 0.16);
          hwUploadCtx.fillStyle = '#38bdf8'; hwUploadCtx.font = 'bold 10px monospace'; hwUploadCtx.textAlign = 'center';
          hwUploadCtx.fillText(chars[idx], lp.x, lp.y);
        }
      }
    }
  }

  if (showVec && hwState.lastExtractedPreview.length > 0) {
    hwUploadCtx.strokeStyle = '#ef4444'; hwUploadCtx.lineWidth = 1.8;
    hwUploadCtx.beginPath();
    for (const item of hwState.lastExtractedPreview) {
      const u0 = item.c / cols, u1 = (item.c + 1) / cols;
      const v0 = item.r / rows, v1 = (item.r + 1) / rows;
      for (const st of item.cellStrokes) {
        st.forEach((pt, i) => {
          const dp = mapPt(u0 + pt.u * (u1 - u0), v0 + pt.v * (v1 - v0));
          if (i === 0) hwUploadCtx.moveTo(dp.x, dp.y); else hwUploadCtx.lineTo(dp.x, dp.y);
        });
      }
    }
    hwUploadCtx.stroke();
  }

  const labels = ['LB', 'RB', 'RO', 'LO'];
  hwState.corners.forEach((pt, idx) => {
    const hx = pt.u * cw, hy = pt.v * ch;
    hwUploadCtx.fillStyle = hwState.draggingCorner === idx ? '#3b82f6' : '#10b981';
    hwUploadCtx.strokeStyle = '#ffffff'; hwUploadCtx.lineWidth = 2;
    hwUploadCtx.beginPath(); hwUploadCtx.arc(hx, hy, 8, 0, Math.PI * 2); hwUploadCtx.fill(); hwUploadCtx.stroke();
    hwUploadCtx.fillStyle = '#ffffff'; hwUploadCtx.font = 'bold 10px monospace'; hwUploadCtx.textAlign = 'left';
    hwUploadCtx.fillText(labels[idx], hx + 11, hy + 4);
  });
  hwUploadCtx.restore();
}

function runHwOtsuAutoThreshold() {
  const src = hwState.photoCanvasSrc;
  if (!src || !hwState.photoImgData) { showToast('Upload eerst een foto'); return; }
  const cols = Math.max(4, Math.min(14, state.sheetCfg.cols || 10));
  const rows = Math.max(1, Math.min(16, state.sheetCfg.rows || 7));
  const inset = (parseInt(document.getElementById('hwExtInset').value, 10) || 10) / 100;
  const mask = (parseInt(document.getElementById('hwExtMask').value, 10) || 25) / 100;

  const sampleRes = 48;
  const hom = getHwSheetHomography(cols * sampleRes, rows * sampleRes);
  const normPixels = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cellVals = [];
      for (let py = 0; py < sampleRes; py++) {
        const lv = py / (sampleRes - 1);
        for (let px = 0; px < sampleRes; px++) {
          const lu = px / (sampleRes - 1);
          if (lu < inset || lu > 1 - inset || lv < inset || lv > 1 - inset || (lu < mask && lv < mask)) continue;
          const sp = applyHomography(hom.toSrc, c * sampleRes + px, r * sampleRes + py);
          cellVals.push(sampleBilinearLum(hwState.photoImgData, src.width, src.height, sp.x, sp.y));
        }
      }
      if (cellVals.length > 10) {
        const sorted = [...cellVals].sort((a, b) => a - b);
        const bgLum = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.85))];
        const sf = 245 / Math.max(45, bgLum);
        for (const v of cellVals) normPixels.push(Math.min(255, v * sf));
      }
    }
  }

  const otsu = computeOtsuThreshold(normPixels);
  const t = Math.max(90, Math.min(225, Math.round(otsu + 6)));
  document.getElementById('hwExtThresh').value = t;
  document.getElementById('hwExtThreshVal').textContent = t;
  renderHwUploadOverlay();
  showToast(`Automatische drempel ingesteld op ${t}`);
}

function extractAndSaveHwCustomSheet() {
  const src = hwState.photoCanvasSrc;
  if (!src || !hwState.photoImgData) { showToast('Upload eerst een foto'); return; }
  const chars = parseSheetCharList(state.sheetCfg.chars);
  const cols = Math.max(4, Math.min(14, state.sheetCfg.cols || 10));
  const rows = Math.max(1, Math.min(16, state.sheetCfg.rows || Math.ceil(chars.length / cols)));

  const vecMode = document.getElementById('hwExtVectorMode').value;
  const thresh = parseInt(document.getElementById('hwExtThresh').value, 10) || 175;
  const inset = (parseInt(document.getElementById('hwExtInset').value, 10) || 10) / 100;
  const mask = (parseInt(document.getElementById('hwExtMask').value, 10) || 25) / 100;
  const simpTol = parseFloat(document.getElementById('hwExtSimplify').value) || 0.22;
  const minLen = parseFloat(document.getElementById('hwExtMinLen').value) || 1.5;
  const doSmooth = document.getElementById('hwExtSmooth').checked;
  const localNorm = document.getElementById('hwExtLocalNorm').checked;
  const doMorphClose = document.getElementById('hwExtMorphClose').checked;

  const cellRes = 136;
  const hom = getHwSheetHomography(cols * cellRes, rows * cellRes);
  if (!hom) return;

  hwState.lastExtractedPreview = [];
  let extractedCount = 0;
  const maxCells = Math.min(chars.length, cols * rows);

  for (let i = 0; i < maxCells; i++) {
    const ch = chars[i];
    const r = Math.floor(i / cols), c = i % cols;

    const { bin, gray, inkCount } = extractCellBinary(
      hwState.photoImgData, src.width, src.height,
      hom.toSrc, c, r, cellRes, inset, mask, thresh, localNorm, doMorphClose
    );
    if (inkCount < 4) continue;

    let chains = (vecMode === 'centerline')
      ? extractCenterlineZhangSuen(bin, cellRes, cellRes)
      : extractMarchingSquares(gray, cellRes, cellRes, thresh, { x: 0, y: 0, w: cellRes - 1, h: cellRes - 1 }, 1, 1)
          .map(poly => poly.map(p => ({ x: p.x, y: (cellRes - 1) - p.y })));

    const cleaned = [];
    for (let chn of chains) {
      if (chn.length < 2) continue;
      if (doSmooth) chn = smoothPolyline(chn, 1);
      chn = simplifyPolyline(chn, simpTol * 3.0);
      if (chn.length >= 2 && pathLength(chn) >= minLen) cleaned.push(chn);
    }
    if (!cleaned.length) continue;

    hwState.lastExtractedPreview.push({
      r, c,
      cellStrokes: cleaned.map(poly => poly.map(p => ({ u: p.x / (cellRes - 1), v: p.y / (cellRes - 1) })))
    });

    const b = getBounds(cleaned);
    const capUnit = 0.46 * cellRes;
    const basePx = 0.72 * cellRes;
    const isNarrowPunct = ".,'!:;iIl|".includes(ch);
    const minW = isNarrowPunct ? 0.14 : 0.22;
    const wNorm = Math.max(minW, b.w / capUnit);

    const normStrokes = cleaned.map(poly =>
      poly.map(pt => [
        Number(((pt.x - b.minX) / capUnit).toFixed(3)),
        Number((1.0 + (pt.y - basePx) / capUnit).toFixed(3))
      ])
    );
    state.customGlyphs[ch] = { w: Number(wNorm.toFixed(3)), s: normStrokes };
    extractedCount++;
  }

  saveCustomFont();
  renderHwUploadOverlay();
  renderHwGlyphLibrary();
  renderHwTestCanvas();
  document.getElementById('hwTxtFont').value = 'my_handwriting';
  document.getElementById('textFont').value = 'my_handwriting';
  updateCustomFontBadges();
  showToast(`${extractedCount} / ${maxCells} tekens opgeslagen in Mijn Handschrift!`);
}

// 4-Corner Dragging on Photo Canvas
function getHwUploadPtr(e) {
  const r = hwUploadCanvas.getBoundingClientRect();
  const cx = e.touches ? e.touches[0].clientX : e.clientX;
  const cy = e.touches ? e.touches[0].clientY : e.clientY;
  return {
    u: Math.max(0, Math.min(1, (cx - r.left) / Math.max(1, r.width))),
    v: Math.max(0, Math.min(1, (cy - r.top) / Math.max(1, r.height))),
    pxX: ((cx - r.left) / Math.max(1, r.width)) * hwUploadCanvas.width,
    pxY: ((cy - r.top) / Math.max(1, r.height)) * hwUploadCanvas.height
  };
}
hwUploadCanvas.addEventListener('mousedown', e => {
  if (!hwState.photoCanvasSrc) return;
  const p = getHwUploadPtr(e);
  let best = -1, bd = 24;
  hwState.corners.forEach((c, i) => {
    const d = Math.hypot(c.u * hwUploadCanvas.width - p.pxX, c.v * hwUploadCanvas.height - p.pxY);
    if (d < bd) { bd = d; best = i; }
  });
  if (best !== -1) { e.preventDefault(); hwState.draggingCorner = best; hwUploadCanvas.style.cursor = 'grabbing'; renderHwUploadOverlay(); }
});
hwUploadCanvas.addEventListener('touchstart', e => {
  if (!hwState.photoCanvasSrc) return;
  const p = getHwUploadPtr(e);
  let best = -1, bd = 28;
  hwState.corners.forEach((c, i) => {
    const d = Math.hypot(c.u * hwUploadCanvas.width - p.pxX, c.v * hwUploadCanvas.height - p.pxY);
    if (d < bd) { bd = d; best = i; }
  });
  if (best !== -1) { e.preventDefault(); hwState.draggingCorner = best; renderHwUploadOverlay(); }
}, { passive: false });
window.addEventListener('mousemove', e => {
  if (hwState.draggingCorner === -1) return;
  e.preventDefault();
  const p = getHwUploadPtr(e);
  hwState.corners[hwState.draggingCorner] = { u: p.u, v: p.v };
  scheduleHwOverlayRender(15);
});
window.addEventListener('touchmove', e => {
  if (hwState.draggingCorner === -1) return;
  e.preventDefault();
  const p = getHwUploadPtr(e);
  hwState.corners[hwState.draggingCorner] = { u: p.u, v: p.v };
  scheduleHwOverlayRender(15);
}, { passive: false });
window.addEventListener('mouseup', () => { if (hwState.draggingCorner !== -1) { hwState.draggingCorner = -1; hwUploadCanvas.style.cursor = 'grab'; renderHwUploadOverlay(); } });
window.addEventListener('touchend', () => { if (hwState.draggingCorner !== -1) { hwState.draggingCorner = -1; renderHwUploadOverlay(); } });

// Custom Font Library & Touch-Up Pad
function renderHwGlyphLibrary() {
  const grid = document.getElementById('hwGlyphLibGrid');
  grid.innerHTML = '';
  const chars = parseSheetCharList(state.sheetCfg.chars);
  for (const ch of chars) {
    const g = state.customGlyphs[ch];
    const has = !!(g && g.s && g.s.length);
    const cell = document.createElement('div');
    cell.className = 'glyph-thumb' + (has ? ' has-glyph' : '');
    cell.title = `Klik om "${ch}" te tekenen of bij te werken`;

    const c = document.createElement('canvas');
    c.width = 40; c.height = 40;
    const gctx = c.getContext('2d');
    if (has) {
      gctx.strokeStyle = '#1e3a8a'; gctx.lineWidth = 1.6; gctx.lineCap = 'round'; gctx.lineJoin = 'round';
      gctx.beginPath();
      const sc = 24, ox = (40 - (g.w || 0.6) * sc) / 2, baseY = 30;
      for (const st of g.s) {
        st.forEach(([nx, ny], i) => {
          const x = ox + nx * sc, y = baseY - (1 - ny) * sc;
          if (i === 0) gctx.moveTo(x, y); else gctx.lineTo(x, y);
        });
      }
      gctx.stroke();
    } else {
      gctx.fillStyle = '#cbd5e1'; gctx.font = '18px sans-serif'; gctx.textAlign = 'center';
      gctx.fillText(ch, 20, 26);
    }
    const lbl = document.createElement('span'); lbl.textContent = ch;
    cell.appendChild(c); cell.appendChild(lbl);
    cell.addEventListener('click', () => openHwTouchUpModal(ch));
    grid.appendChild(cell);
  }
}

function renderHwTestCanvas() {
  const rect = hwTestCanvas.getBoundingClientRect();
  const w = Math.max(200, Math.round(rect.width || 260)), h = 64;
  const dpr = window.devicePixelRatio || 1;
  hwTestCanvas.width = w * dpr; hwTestCanvas.height = h * dpr;
  hwTestCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  hwTestCtx.fillStyle = '#ffffff'; hwTestCtx.fillRect(0, 0, w, h);

  const txt = document.getElementById('hwTestInput').value || '';
  const sz = 26;
  let cx = 10, baseY = 44;
  hwTestCtx.strokeStyle = '#1e3a8a'; hwTestCtx.lineWidth = 1.5; hwTestCtx.lineCap = 'round'; hwTestCtx.lineJoin = 'round';
  hwTestCtx.beginPath();
  for (const ch of txt) {
    if (ch === ' ') { cx += sz * 0.55; continue; }
    const g = (state.customGlyphs[ch] && state.customGlyphs[ch].s && state.customGlyphs[ch].s.length)
      ? state.customGlyphs[ch] : (BASE_FONT[ch] || BASE_FONT[ch.toUpperCase()]);
    if (!g) { cx += sz * 0.4; continue; }
    for (const st of g.s) {
      st.forEach(([nx, ny], i) => {
        const x = cx + nx * sz, y = baseY - (1 - ny) * sz;
        if (i === 0) hwTestCtx.moveTo(x, y); else hwTestCtx.lineTo(x, y);
      });
    }
    cx += (g.w + 0.18) * sz;
  }
  hwTestCtx.stroke();
}

const TU_CAP = 0.18, TU_X = 0.42, TU_BASE = 0.72, TU_DESC = 0.90;
function openHwTouchUpModal(ch) {
  hwState.touchUpChar = ch;
  document.getElementById('hwTouchUpTitle').textContent = `Teken bijwerken: "${ch}"`;
  const S = 360, capH = (TU_BASE - TU_CAP) * S, baseY = TU_BASE * S;
  const g = state.customGlyphs[ch];
  hwState.touchUpStrokesPx = [];
  if (g && g.s && g.s.length) {
    const sx = (S - (g.w || 0.6) * capH) / 2;
    hwState.touchUpStrokesPx = g.s.map(st => st.map(([nx, ny]) => ({ x: sx + nx * capH, y: baseY - (1 - ny) * capH })));
  }
  document.getElementById('hwTouchUpModal').classList.remove('hidden');
  renderHwTouchUpPad();
}

function renderHwTouchUpPad() {
  const S = 360;
  hwTouchUpCtx.clearRect(0, 0, S, S);
  hwTouchUpCtx.fillStyle = '#ffffff'; hwTouchUpCtx.fillRect(0, 0, S, S);
  const drawGuide = (f, col, lbl, dash = true) => {
    const y = f * S;
    hwTouchUpCtx.save(); hwTouchUpCtx.strokeStyle = col; hwTouchUpCtx.lineWidth = dash ? 1 : 1.5;
    if (dash) hwTouchUpCtx.setLineDash([5, 4]);
    hwTouchUpCtx.beginPath(); hwTouchUpCtx.moveTo(0, y); hwTouchUpCtx.lineTo(S, y); hwTouchUpCtx.stroke();
    hwTouchUpCtx.setLineDash([]); hwTouchUpCtx.fillStyle = col; hwTouchUpCtx.font = 'bold 10px monospace';
    hwTouchUpCtx.fillText(lbl, 6, y - 4); hwTouchUpCtx.restore();
  };
  drawGuide(TU_CAP, '#94a3b8', 'BOVENLIJN');
  drawGuide(TU_X, '#cbd5e1', 'X-HOOGTE');
  drawGuide(TU_BASE, '#3b82f6', 'SCHRIJFLIJN', false);
  drawGuide(TU_DESC, '#94a3b8', 'STAART');

  const drawList = (list, col) => {
    hwTouchUpCtx.save(); hwTouchUpCtx.strokeStyle = col; hwTouchUpCtx.lineWidth = 2.6;
    hwTouchUpCtx.lineCap = 'round'; hwTouchUpCtx.lineJoin = 'round';
    hwTouchUpCtx.beginPath();
    for (const st of list) {
      if (st.length < 2) continue;
      hwTouchUpCtx.moveTo(st[0].x, st[0].y);
      for (let i = 1; i < st.length; i++) hwTouchUpCtx.lineTo(st[i].x, st[i].y);
    }
    hwTouchUpCtx.stroke(); hwTouchUpCtx.restore();
  };
  drawList(hwState.touchUpStrokesPx, '#1e3a8a');
  if (hwState.touchUpDrawing && hwState.touchUpCurStroke.length >= 2) drawList([hwState.touchUpCurStroke], '#3b82f6');
}

const getTuPt = e => {
  const r = hwTouchUpCanvas.getBoundingClientRect();
  const cx = e.touches ? e.touches[0].clientX : e.clientX;
  const cy = e.touches ? e.touches[0].clientY : e.clientY;
  return { x: ((cx - r.left) / r.width) * 360, y: ((cy - r.top) / r.height) * 360 };
};
hwTouchUpCanvas.addEventListener('mousedown', e => { e.preventDefault(); hwState.touchUpDrawing = true; hwState.touchUpCurStroke = [getTuPt(e)]; renderHwTouchUpPad(); });
hwTouchUpCanvas.addEventListener('touchstart', e => { e.preventDefault(); hwState.touchUpDrawing = true; hwState.touchUpCurStroke = [getTuPt(e)]; renderHwTouchUpPad(); }, { passive: false });
window.addEventListener('mousemove', e => {
  if (!hwState.touchUpDrawing) return; e.preventDefault();
  const pt = getTuPt(e), last = hwState.touchUpCurStroke[hwState.touchUpCurStroke.length - 1];
  if (dist(last, pt) >= 2.0) { hwState.touchUpCurStroke.push(pt); renderHwTouchUpPad(); }
});
window.addEventListener('touchmove', e => {
  if (!hwState.touchUpDrawing) return; e.preventDefault();
  const pt = getTuPt(e), last = hwState.touchUpCurStroke[hwState.touchUpCurStroke.length - 1];
  if (dist(last, pt) >= 2.0) { hwState.touchUpCurStroke.push(pt); renderHwTouchUpPad(); }
}, { passive: false });
const endTuStroke = () => {
  if (!hwState.touchUpDrawing) return;
  hwState.touchUpDrawing = false;
  if (hwState.touchUpCurStroke.length >= 2) {
    const pts = simplifyPolyline(smoothPolyline(hwState.touchUpCurStroke, 1), 1.8);
    if (pts.length >= 2) hwState.touchUpStrokesPx.push(pts);
  }
  hwState.touchUpCurStroke = [];
  renderHwTouchUpPad();
};
window.addEventListener('mouseup', endTuStroke);
window.addEventListener('touchend', endTuStroke);

document.getElementById('hwBtnPadUndo').addEventListener('click', () => { hwState.touchUpStrokesPx.pop(); renderHwTouchUpPad(); });
document.getElementById('hwBtnPadClear').addEventListener('click', () => { hwState.touchUpStrokesPx = []; renderHwTouchUpPad(); });
document.getElementById('hwBtnPadSave').addEventListener('click', () => {
  const ch = hwState.touchUpChar;
  const S = 360, capH = (TU_BASE - TU_CAP) * S, baseY = TU_BASE * S;
  if (!hwState.touchUpStrokesPx.length) {
    delete state.customGlyphs[ch];
  } else {
    const b = getBounds(hwState.touchUpStrokesPx);
    state.customGlyphs[ch] = {
      w: Number(Math.max(0.16, b.w / capH).toFixed(3)),
      s: hwState.touchUpStrokesPx.map(poly => poly.map(p => [
        Number(((p.x - b.minX) / capH).toFixed(3)),
        Number((1 - (baseY - p.y) / capH).toFixed(3))
      ]))
    };
  }
  saveCustomFont(); renderHwGlyphLibrary(); renderHwTestCanvas();
  document.getElementById('hwTouchUpModal').classList.add('hidden');
  showToast(`"${ch}" opgeslagen in Mijn Handschrift`);
});
document.getElementById('hwBtnCloseTouchUp').addEventListener('click', () => document.getElementById('hwTouchUpModal').classList.add('hidden'));

// Send generated paths from Handschrift Studio directly onto Main Marlin Bed!
function sendPathsToMainPlotterBed(paths, labelMsg) {
  if (!paths || !paths.length) { showToast('Geen lijnen om op het bed te plaatsen'); return; }
  const obj = createObjectFromPaths('text', paths);
  state.drawnObjects.push(obj);
  closeHwStudio();
  setTool('select');
  selectObject(obj.id);
  rebuildPipeline();
  showToast(labelMsg || 'Geplaatst op het plotterbed!');
}

function openHwStudio(initialTab = 'text') {
  hwState.open = true;
  syncHwServoControlsFromMain();
  document.getElementById('hwStudioModal').classList.remove('hidden');
  setHwTab(initialTab);
}

function closeHwStudio() {
  hwState.open = false;
  document.getElementById('hwStudioModal').classList.add('hidden');
}

function setHwTab(tab) {
  hwState.tab = tab;
  document.querySelectorAll('#hwStudioTabs button').forEach(b => b.classList.toggle('active', b.dataset.hwtab === tab));
  document.getElementById('hwLeftText').classList.toggle('hidden', tab !== 'text');
  document.getElementById('hwLeftSheet').classList.toggle('hidden', tab !== 'sheet');
  document.getElementById('hwLeftUpload').classList.toggle('hidden', tab !== 'upload');

  document.getElementById('hwRightText').classList.toggle('hidden', tab !== 'text');
  document.getElementById('hwRightSheet').classList.toggle('hidden', tab !== 'sheet');
  document.getElementById('hwRightUpload').classList.toggle('hidden', tab !== 'upload');

  const showBed = (tab === 'text' || tab === 'sheet');
  document.getElementById('hwCenterBedView').classList.toggle('hidden', !showBed);
  document.getElementById('hwCenterUploadView').classList.toggle('hidden', showBed);

  if (tab === 'text') {
    rebuildHwTextVectors(true);
    resizeHwPreviewCanvas();
  } else if (tab === 'sheet') {
    document.getElementById('hwPartNavBar').classList.add('hidden');
    rebuildHwSheetPreview();
    resizeHwPreviewCanvas();
  } else if (tab === 'upload') {
    document.getElementById('hwPartNavBar').classList.add('hidden');
    renderHwGlyphLibrary();
    renderHwTestCanvas();
    if (hwState.photoCanvasSrc) renderHwUploadOverlay();
  }
}

// Pen Plotter Studio: SVG import and turning images into lines
/* =========================================================================
   5. SVG & RASTER VECTORIZATION ENGINE (MAIN BED)
   ========================================================================= */
let mediaTimer = null;
function scheduleMediaProcess(ms = 110) {
  clearTimeout(mediaTimer);
  mediaTimer = setTimeout(processMedia, ms);
}

function syncMediaInputsFromState() {
  const m = state.media;
  document.getElementById('imgW').value = m.w.toFixed(1);
  document.getElementById('imgH').value = m.h.toFixed(1);
  document.getElementById('imgX').value = m.x.toFixed(1);
  document.getElementById('imgY').value = m.y.toFixed(1);
  const pct = Math.round((m.w / Math.max(1, m.baseW)) * 100);
  document.getElementById('imgScalePct').value = Math.max(10, Math.min(250, pct));
  document.getElementById('imgScalePctVal').textContent = `${pct}%`;
}

function fitMediaToBed(margin = 15) {
  const s = getSettings();
  const m = state.media;
  if (!m.type) return;
  const maxW = Math.max(20, s.bedX - margin * 2);
  const maxH = Math.max(20, s.bedY - margin * 2);
  let w = maxW, h = w / m.aspect;
  if (h > maxH) { h = maxH; w = h * m.aspect; }
  m.w = w; m.h = h; m.baseW = w;
  m.x = (s.bedX - w) / 2; m.y = (s.bedY - h) / 2;
  syncMediaInputsFromState();
  processMedia();
}

function setSuggestedFileName(fileName) {
  if (!fileName) return;
  const base = fileName.replace(/\.[^/.]+$/, '').replace(/[<>:"/\\|?*]/g, '_').trim();
  if (base) document.getElementById('gcodeFileName').value = base;
}

let mediaImgCounter = 0;

function loadFile(file) {
  if (!file) return;
  if (file.name) setSuggestedFileName(file.name);
  const lname = (file.name || '').toLowerCase();
  const isSvg = file.type === 'image/svg+xml' || lname.endsWith('.svg');

  if (isSvg) {
    const reader = new FileReader();
    reader.onload = (ev) => parseSvgInitial(ev.target.result, file.name || 'geplakte.svg');
    reader.onerror = () => showToast('Kon SVG-bestand niet lezen');
    reader.readAsText(file);
  } else if ((file.type || '').startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(lname)) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      state.media.type = 'raster'; state.media.pen = null;
      state.media.name = file.name || 'geplakte_afbeelding.png';
      state.media.imgEl = img;
      state.media.imgId = ++mediaImgCounter;
      state.media.rotation = 0;
      state.media.aspect = img.width / Math.max(1, img.height);
      URL.revokeObjectURL(url);

      document.getElementById('imageControlsPanel').classList.remove('hidden');
      document.getElementById('rasterSettings').classList.remove('hidden');
      document.getElementById('svgSettings').classList.add('hidden');
      document.getElementById('imgFileName').textContent = state.media.name;

      // Automatische drempel (Otsu) op het voorbewerkte beeld
      try {
        const P = getRasterParams();
        const pre = getPreprocessed(state.media, P);
        if (pre) {
          const t = Math.max(15, Math.min(240, computeOtsuThreshold(pre.gray)));
          if (threshGroupOf(P.mode) === 'tone') {
            document.getElementById('vecThresh').value = t;
            document.getElementById('vecThreshVal').textContent = t;
          } else {
            threshMemory.tone = t;
          }
        }
      } catch (err) { console.warn(err); }

      selectObject(null);
      setTool('select');
      fitMediaToBed(15);
      showToast('Afbeelding geladen — drempel automatisch ingesteld');
    };
    img.onerror = () => { URL.revokeObjectURL(url); showToast('Kon afbeelding niet laden'); };
    img.src = url;
  } else {
    showToast('Gebruik PNG, JPG, WebP, GIF of SVG');
  }
}

/* ---------- SVG: eigen pad-parser met adaptieve curve-benadering ---------- */
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

function flattenSvgPathData(d, tol) {
  const subs = [];
  let cur = null;
  let i = 0;
  const n = d.length;
  const numRe = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;
  const isSep = c => c === ' ' || c === ',' || c === '\n' || c === '\r' || c === '\t' || c === '\f';
  const skip = () => { while (i < n && isSep(d[i])) i++; };
  const readNum = () => {
    skip(); numRe.lastIndex = i;
    const mm = numRe.exec(d);
    if (!mm) return null;
    i = numRe.lastIndex;
    return parseFloat(mm[0]);
  };
  const readFlag = () => {
    skip();
    const c = d[i];
    if (c === '0' || c === '1') { i++; return c === '1' ? 1 : 0; }
    return null;
  };

  let x = 0, y = 0, sx = 0, sy = 0;
  let lastC2 = null, lastQ = null;
  tol = Math.max(1e-6, tol);

  const startSub = (px, py) => {
    if (cur && cur.pts.length >= 2) subs.push(cur);
    cur = { pts: [{ x: px, y: py }], closed: false };
  };
  const lineTo = (px, py) => {
    if (!cur) startSub(x, y);
    const last = cur.pts[cur.pts.length - 1];
    if (Math.abs(last.x - px) > 1e-12 || Math.abs(last.y - py) > 1e-12) cur.pts.push({ x: px, y: py });
  };
  const cubic = (x0, y0, x1, y1, x2, y2, x3, y3, depth) => {
    const dx = x3 - x0, dy = y3 - y0;
    const dd = Math.hypot(dx, dy);
    let d1, d2;
    if (dd < 1e-12) { d1 = Math.hypot(x1 - x0, y1 - y0); d2 = Math.hypot(x2 - x0, y2 - y0); }
    else {
      d1 = Math.abs((x1 - x3) * dy - (y1 - y3) * dx) / dd;
      d2 = Math.abs((x2 - x3) * dy - (y2 - y3) * dx) / dd;
    }
    if (depth >= 16 || (d1 + d2) <= tol) { lineTo(x3, y3); return; }
    const x01 = (x0 + x1) / 2, y01 = (y0 + y1) / 2;
    const x12 = (x1 + x2) / 2, y12 = (y1 + y2) / 2;
    const x23 = (x2 + x3) / 2, y23 = (y2 + y3) / 2;
    const xa = (x01 + x12) / 2, ya = (y01 + y12) / 2;
    const xb = (x12 + x23) / 2, yb = (y12 + y23) / 2;
    const xm = (xa + xb) / 2, ym = (ya + yb) / 2;
    cubic(x0, y0, x01, y01, xa, ya, xm, ym, depth + 1);
    cubic(xm, ym, xb, yb, x23, y23, x3, y3, depth + 1);
  };
  const quad = (x0, y0, qx, qy, x3, y3) => {
    cubic(x0, y0, x0 + 2 / 3 * (qx - x0), y0 + 2 / 3 * (qy - y0), x3 + 2 / 3 * (qx - x3), y3 + 2 / 3 * (qy - y3), x3, y3, 0);
  };
  const arc = (x0, y0, rx, ry, phiDeg, fa, fs, x1, y1) => {
    if (x0 === x1 && y0 === y1) return;
    rx = Math.abs(rx); ry = Math.abs(ry);
    if (rx < 1e-12 || ry < 1e-12) { lineTo(x1, y1); return; }
    const phi = (phiDeg * Math.PI) / 180, cp = Math.cos(phi), sp = Math.sin(phi);
    const dx2 = (x0 - x1) / 2, dy2 = (y0 - y1) / 2;
    const x1p = cp * dx2 + sp * dy2, y1p = -sp * dx2 + cp * dy2;
    const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
    const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    let coef = den === 0 ? 0 : Math.sqrt(Math.max(0, num / den));
    if (fa === fs) coef = -coef;
    const cxp = coef * (rx * y1p) / ry, cyp = coef * -(ry * x1p) / rx;
    const cx = cp * cxp - sp * cyp + (x0 + x1) / 2;
    const cy = sp * cxp + cp * cyp + (y0 + y1) / 2;
    const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const th1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dth = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!fs && dth > 0) dth -= 2 * Math.PI;
    else if (fs && dth < 0) dth += 2 * Math.PI;
    const rmax = Math.max(rx, ry);
    const stepA = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tol / rmax)));
    const segs = Math.max(2, Math.min(1440, Math.ceil(Math.abs(dth) / Math.max(1e-4, stepA))));
    for (let k = 1; k < segs; k++) {
      const t = th1 + (dth * k) / segs;
      const ex = rx * Math.cos(t), ey = ry * Math.sin(t);
      lineTo(cp * ex - sp * ey + cx, sp * ex + cp * ey + cy);
    }
    lineTo(x1, y1);
  };

  let cmd = null;
  let guard = 0;
  while (i < n && guard++ < 5e6) {
    skip();
    if (i >= n) break;
    const ch = d[i];
    if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z')) {
      cmd = ch; i++;
      if (cmd === 'Z' || cmd === 'z') {
        if (cur) {
          const f = cur.pts[0];
          lineTo(f.x, f.y);
          cur.closed = true;
          if (cur.pts.length >= 2) subs.push(cur);
          cur = null;
        }
        x = sx; y = sy; lastC2 = null; lastQ = null;
        continue;
      }
    } else if (cmd === null || cmd === 'Z' || cmd === 'z') {
      break;
    }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    let ok = true;
    switch (C) {
      case 'M': {
        const a = readNum(), b = readNum();
        if (a === null || b === null) { ok = false; break; }
        x = ox + a; y = oy + b; sx = x; sy = y;
        startSub(x, y);
        cmd = rel ? 'l' : 'L';
        lastC2 = null; lastQ = null;
        break;
      }
      case 'L': {
        const a = readNum(), b = readNum();
        if (a === null || b === null) { ok = false; break; }
        x = ox + a; y = oy + b; lineTo(x, y);
        lastC2 = null; lastQ = null;
        break;
      }
      case 'H': {
        const a = readNum(); if (a === null) { ok = false; break; }
        x = ox + a; lineTo(x, y); lastC2 = null; lastQ = null; break;
      }
      case 'V': {
        const a = readNum(); if (a === null) { ok = false; break; }
        y = oy + a; lineTo(x, y); lastC2 = null; lastQ = null; break;
      }
      case 'C': {
        const v = [readNum(), readNum(), readNum(), readNum(), readNum(), readNum()];
        if (v.some(q => q === null)) { ok = false; break; }
        const x1 = ox + v[0], y1 = oy + v[1], x2 = ox + v[2], y2 = oy + v[3], x3 = ox + v[4], y3 = oy + v[5];
        if (!cur) startSub(x, y);
        cubic(x, y, x1, y1, x2, y2, x3, y3, 0);
        lastC2 = { x: x2, y: y2 }; lastQ = null; x = x3; y = y3;
        break;
      }
      case 'S': {
        const v = [readNum(), readNum(), readNum(), readNum()];
        if (v.some(q => q === null)) { ok = false; break; }
        const x1 = lastC2 ? 2 * x - lastC2.x : x, y1 = lastC2 ? 2 * y - lastC2.y : y;
        const x2 = ox + v[0], y2 = oy + v[1], x3 = ox + v[2], y3 = oy + v[3];
        if (!cur) startSub(x, y);
        cubic(x, y, x1, y1, x2, y2, x3, y3, 0);
        lastC2 = { x: x2, y: y2 }; lastQ = null; x = x3; y = y3;
        break;
      }
      case 'Q': {
        const v = [readNum(), readNum(), readNum(), readNum()];
        if (v.some(q => q === null)) { ok = false; break; }
        const qx = ox + v[0], qy = oy + v[1], x3 = ox + v[2], y3 = oy + v[3];
        if (!cur) startSub(x, y);
        quad(x, y, qx, qy, x3, y3);
        lastQ = { x: qx, y: qy }; lastC2 = null; x = x3; y = y3;
        break;
      }
      case 'T': {
        const a = readNum(), b = readNum();
        if (a === null || b === null) { ok = false; break; }
        const qx = lastQ ? 2 * x - lastQ.x : x, qy = lastQ ? 2 * y - lastQ.y : y;
        const x3 = ox + a, y3 = oy + b;
        if (!cur) startSub(x, y);
        quad(x, y, qx, qy, x3, y3);
        lastQ = { x: qx, y: qy }; lastC2 = null; x = x3; y = y3;
        break;
      }
      case 'A': {
        const rx = readNum(), ry = readNum(), rot = readNum();
        const fa = readFlag(), fs = readFlag();
        const a = readNum(), b = readNum();
        if ([rx, ry, rot, fa, fs, a, b].some(q => q === null)) { ok = false; break; }
        const x3 = ox + a, y3 = oy + b;
        if (!cur) startSub(x, y);
        arc(x, y, rx, ry, rot, fa, fs, x3, y3);
        x = x3; y = y3; lastC2 = null; lastQ = null;
        break;
      }
      default: ok = false;
    }
    if (!ok) break;
  }
  if (cur && cur.pts.length >= 2) subs.push(cur);
  return subs;
}

function svgElementToSubpaths(el, tol) {
  const tag = (el.localName || el.tagName || '').toLowerCase();
  const L = (name) => { try { return el[name].baseVal.value; } catch { return parseFloat(el.getAttribute(name)) || 0; } };
  const f = (v) => Number.isFinite(v) ? v : 0;
  if (tag === 'path') return flattenSvgPathData(el.getAttribute('d') || '', tol);
  if (tag === 'rect') {
    const x = f(L('x')), y = f(L('y')), w = f(L('width')), h = f(L('height'));
    if (w <= 0 || h <= 0) return [];
    let rx = el.hasAttribute('rx') ? f(L('rx')) : null;
    let ry = el.hasAttribute('ry') ? f(L('ry')) : null;
    if (rx === null && ry !== null) rx = ry;
    if (ry === null && rx !== null) ry = rx;
    rx = Math.min(Math.max(0, rx || 0), w / 2); ry = Math.min(Math.max(0, ry || 0), h / 2);
    const dd = (rx > 0 && ry > 0)
      ? `M${x + rx},${y} H${x + w - rx} A${rx},${ry} 0 0 1 ${x + w},${y + ry} V${y + h - ry} A${rx},${ry} 0 0 1 ${x + w - rx},${y + h} H${x + rx} A${rx},${ry} 0 0 1 ${x},${y + h - ry} V${y + ry} A${rx},${ry} 0 0 1 ${x + rx},${y} Z`
      : `M${x},${y} H${x + w} V${y + h} H${x} Z`;
    return flattenSvgPathData(dd, tol);
  }
  if (tag === 'circle') {
    const cx = f(L('cx')), cy = f(L('cy')), r = f(L('r'));
    if (r <= 0) return [];
    return flattenSvgPathData(`M${cx + r},${cy} A${r},${r} 0 1 1 ${cx - r},${cy} A${r},${r} 0 1 1 ${cx + r},${cy} Z`, tol);
  }
  if (tag === 'ellipse') {
    const cx = f(L('cx')), cy = f(L('cy'));
    let rx = el.hasAttribute('rx') ? f(L('rx')) : null, ry = el.hasAttribute('ry') ? f(L('ry')) : null;
    if (rx === null) rx = ry || 0; if (ry === null) ry = rx || 0;
    if (rx <= 0 || ry <= 0) return [];
    return flattenSvgPathData(`M${cx + rx},${cy} A${rx},${ry} 0 1 1 ${cx - rx},${cy} A${rx},${ry} 0 1 1 ${cx + rx},${cy} Z`, tol);
  }
  if (tag === 'line') {
    return [{ pts: [{ x: f(L('x1')), y: f(L('y1')) }, { x: f(L('x2')), y: f(L('y2')) }], closed: false }];
  }
  if (tag === 'polyline' || tag === 'polygon') {
    const pts = [];
    const raw = (el.getAttribute('points') || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
    for (let k = 0; k + 1 < raw.length; k += 2) pts.push({ x: parseFloat(raw[k]), y: parseFloat(raw[k + 1]) });
    if (pts.length < 2) return [];
    if (tag === 'polygon') { pts.push({ ...pts[0] }); return [{ pts, closed: true }]; }
    return [{ pts, closed: false }];
  }
  return [];
}

function svgLengthToMm(str) {
  if (!str) return null;
  const mm = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(mm|cm|in|pt|pc|px|q)?\s*$/i.exec(String(str));
  if (!mm) return null;
  const v = parseFloat(mm[1]);
  const unit = (mm[2] || 'px').toLowerCase();
  const f = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, q: 0.25 }[unit];
  return v > 0 ? v * f : null;
}

function sanitizeSvgTree(root) {
  const stats = { text: 0, image: 0 };
  root.querySelectorAll('text').forEach(() => stats.text++);
  root.querySelectorAll('image').forEach(() => stats.image++);
  root.querySelectorAll('script, foreignObject, iframe, object, embed, audio, video, image, animate, animateTransform, animateMotion, set').forEach(n => n.remove());
  const all = [root, ...root.querySelectorAll('*')];
  for (const node of all) {
    for (const attr of Array.from(node.attributes || [])) {
      const nm = attr.name.toLowerCase();
      if (nm.startsWith('on')) node.removeAttribute(attr.name);
      else if ((nm === 'href' || nm === 'xlink:href') && /^\s*javascript:/i.test(attr.value)) node.removeAttribute(attr.name);
    }
  }
  return stats;
}

function expandSvgUses(svgEl, lookupRoot) {
  let expanded = 0;
  for (let round = 0; round < 8; round++) {
    const uses = Array.from(svgEl.querySelectorAll('use'));
    if (!uses.length) break;
    for (const u of uses) {
      const href = u.getAttribute('href') || u.getAttributeNS(XLINK_NS, 'href') || u.getAttribute('xlink:href') || '';
      const target = href.startsWith('#') ? lookupRoot.getElementById(href.slice(1)) : null;
      if (!target || target.contains(u)) { u.remove(); continue; }
      const g = document.createElementNS(SVG_NS, 'g');
      for (const attr of Array.from(u.attributes)) {
        const nm = attr.name;
        if (['href', 'xlink:href', 'x', 'y', 'width', 'height', 'transform', 'id'].includes(nm)) continue;
        g.setAttribute(nm, attr.value);
      }
      const ux = parseFloat(u.getAttribute('x')) || 0, uy = parseFloat(u.getAttribute('y')) || 0;
      const tr = `${u.getAttribute('transform') || ''}${(ux || uy) ? ` translate(${ux} ${uy})` : ''}`.trim();
      if (tr) g.setAttribute('transform', tr);

      let clone = target.cloneNode(true);
      clone.removeAttribute('id');
      const tname = (clone.localName || '').toLowerCase();
      if (tname === 'symbol' || tname === 'svg') {
        const sg = document.createElementNS(SVG_NS, 'g');
        const vb = (clone.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(parseFloat);
        const uw = parseFloat(u.getAttribute('width')), uh = parseFloat(u.getAttribute('height'));
        if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
          let t = '';
          if (uw > 0 && uh > 0) {
            const sc = Math.min(uw / vb[2], uh / vb[3]);
            t = `translate(${(uw - vb[2] * sc) / 2} ${(uh - vb[3] * sc) / 2}) scale(${sc}) `;
          }
          t += `translate(${-vb[0]} ${-vb[1]})`;
          sg.setAttribute('transform', t);
        }
        for (const attr of Array.from(clone.attributes)) {
          if (['viewBox', 'width', 'height', 'x', 'y', 'id', 'preserveAspectRatio'].includes(attr.name)) continue;
          if (!sg.hasAttribute(attr.name)) sg.setAttribute(attr.name, attr.value);
        }
        while (clone.firstChild) sg.appendChild(clone.firstChild);
        clone = sg;
      }
      g.appendChild(clone);
      u.replaceWith(g);
      expanded++;
    }
  }
  return expanded;
}

function parseCssColorLum(str) {
  if (!str || str === 'none') return 1;
  if (str.startsWith('url(')) return 0.5;
  const mm = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?/i.exec(str);
  if (!mm) return 0;
  let a = 1;
  if (mm[4] !== undefined) a = mm[4].endsWith('%') ? parseFloat(mm[4]) / 100 : parseFloat(mm[4]);
  const lum = (0.299 * mm[1] + 0.587 * mm[2] + 0.114 * mm[3]) / 255;
  return 1 - (1 - lum) * a;
}

function parseSvgInitial(svgText, name) {
  let srcRoot = null;
  try {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    if (doc && !doc.querySelector('parsererror') && doc.documentElement && doc.documentElement.localName === 'svg') srcRoot = doc.documentElement;
  } catch {}
  if (!srcRoot) {
    try {
      const hdoc = new DOMParser().parseFromString(svgText, 'text/html');
      srcRoot = hdoc.querySelector('svg');
    } catch {}
  }
  if (!srcRoot) { showToast('Ongeldig SVG-bestand'); return; }

  const origW = srcRoot.getAttribute('width'), origH = srcRoot.getAttribute('height');
  const vbRaw = (srcRoot.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(parseFloat);
  const vb = (vbRaw.length === 4 && vbRaw.every(Number.isFinite) && vbRaw[2] > 0 && vbRaw[3] > 0) ? vbRaw : null;

  // Fysieke maat (mm per gebruikerseenheid)
  const wMm = svgLengthToMm(origW), hMm = svgLengthToMm(origH);
  let mmPerUnit = 25.4 / 96, nativeKnown = false;
  if (vb && wMm && hMm) { mmPerUnit = Math.min(wMm / vb[2], hMm / vb[3]); nativeKnown = true; }
  else if (!vb && wMm && hMm) { mmPerUnit = 25.4 / 96; nativeKnown = true; }
  // Alleen automatisch op ware grootte plaatsen bij echte fysieke eenheden (mm/cm/in/pt)
  const physUnits = /(mm|cm|in|pt|pc|q)\s*$/i;
  const nativePhysical = nativeKnown && physUnits.test(origW || '') && physUnits.test(origH || '');

  const stats = sanitizeSvgTree(srcRoot);

  // In een shadow-root meten: CSS uit de SVG lekt niet naar de app en omgekeerd
  const host = document.getElementById('svgMeasureBox');
  const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '';
  const svgEl = document.importNode(srcRoot, true);
  shadow.appendChild(svgEl);

  if (vb) {
    const sc = 1000 / Math.max(vb[2], vb[3]);
    svgEl.setAttribute('width', String(vb[2] * sc));
    svgEl.setAttribute('height', String(vb[3] * sc));
  } else {
    if (!svgLengthToMm(origW)) svgEl.setAttribute('width', '1000');
    if (!svgLengthToMm(origH)) svgEl.setAttribute('height', '1000');
  }
  svgEl.style.overflow = 'visible';

  const usesExpanded = expandSvgUses(svgEl, shadow);

  let rootInv = null;
  try { const rc = svgEl.getScreenCTM(); if (rc) rootInv = rc.inverse(); } catch {}

  let bbMax = 1000;
  try { const bb = svgEl.getBBox(); if (bb && bb.width + bb.height > 0) bbMax = Math.max(bb.width, bb.height); } catch {}
  const tolRoot = Math.max(1e-6, bbMax / 6000);

  const styleCache = new Map();
  const getCs = (node) => { let cs = styleCache.get(node); if (!cs) { cs = window.getComputedStyle(node); styleCache.set(node, cs); } return cs; };
  const isHiddenByAncestors = (el) => {
    for (let node = el; node && node !== svgEl.parentNode; node = node.parentNode) {
      if (node.nodeType !== 1) break;
      const cs = getCs(node);
      if (cs.display === 'none' || parseFloat(cs.opacity) === 0) return true;
    }
    return false;
  };

  const shapes = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let skippedInvisible = 0;

  const els = svgEl.querySelectorAll('path, rect, circle, ellipse, line, polyline, polygon');
  els.forEach(el => {
    if (el.closest('defs, clipPath, mask, symbol, marker, pattern, linearGradient, radialGradient, filter')) return;
    if (isHiddenByAncestors(el)) { skippedInvisible++; return; }
    const cs = getCs(el);
    if (cs.visibility === 'hidden' || cs.visibility === 'collapse') { skippedInvisible++; return; }

    const sw = parseFloat(cs.strokeWidth);
    const hasStroke = cs.stroke && cs.stroke !== 'none' && !(sw === 0) && parseFloat(cs.strokeOpacity) !== 0;
    const hasFill = cs.fill && cs.fill !== 'none' && parseFloat(cs.fillOpacity) !== 0;
    if (!hasStroke && !hasFill) { skippedInvisible++; return; }

    let relMat = null;
    try {
      const ctm = el.getScreenCTM();
      if (rootInv && ctm) relMat = rootInv.multiply(ctm);
    } catch {}
    const sc = relMat ? Math.sqrt(Math.abs(relMat.a * relMat.d - relMat.b * relMat.c)) || 1 : 1;
    const subs = svgElementToSubpaths(el, tolRoot / sc);
    if (!subs.length) return;

    const tsubs = subs.map(sub => ({
      closed: sub.closed,
      pts: sub.pts.map(p => {
        const q = relMat
          ? { x: relMat.a * p.x + relMat.c * p.y + relMat.e, y: relMat.b * p.x + relMat.d * p.y + relMat.f }
          : { x: p.x, y: p.y };
        if (q.x < minX) minX = q.x; if (q.y < minY) minY = q.y;
        if (q.x > maxX) maxX = q.x; if (q.y > maxY) maxY = q.y;
        return q;
      })
    }));

    const fillOp = (parseFloat(cs.fillOpacity) || 1) * (parseFloat(cs.opacity) || 1);
    const lumRaw = parseCssColorLum(cs.fill);
    shapes.push({
      subs: tsubs,
      hasStroke: !!hasStroke,
      hasFill: !!hasFill,
      evenOdd: cs.fillRule === 'evenodd',
      strokeCss: cs.stroke, fillCss: cs.fill,
      fillLum: 1 - (1 - lumRaw) * Math.min(1, fillOp)
    });
  });

  shadow.innerHTML = '';

  if (!shapes.length || !isFinite(minX)) {
    const why = stats.text ? ` (${stats.text} tekst-elementen: zet tekst eerst om naar paden)` : '';
    showToast('Geen tekenbare vectorpaden gevonden in SVG' + why);
    return;
  }

  const spanW = Math.max(1e-6, maxX - minX), spanH = Math.max(1e-6, maxY - minY);
  // Lijntjes zonder breedte of hoogte (bv. 1 horizontale lijn) goed afhandelen
  const sw = Math.max(spanW, spanH * 1e-3), sh = Math.max(spanH, spanW * 1e-3);
  state.media.svgShapes = shapes.map(sh0 => ({
    ...sh0,
    subs: sh0.subs.map(sub => ({
      closed: sub.closed,
      pts: sub.pts.map(p => ({ nx: (p.x - minX) / sw, ny: 1 - (p.y - minY) / sh }))
    }))
  }));
  state.media.svgNative = { w: sw * mmPerUnit, h: sh * mmPerUnit, known: nativeKnown };
  state.media._svgKey = null;
  state.media.pen = null; state.media.type = 'svg';
  state.media.name = name;
  state.media.imgEl = null;
  state.media.rotation = 0;
  state.media.aspect = sw / sh;

  const totalSubs = shapes.reduce((a, s0) => a + s0.subs.length, 0);
  const filled = shapes.filter(s0 => s0.hasFill).length;
  const notes = [];
  notes.push(`<strong style="color:var(--text-main)">${shapes.length}</strong> vormen · ${totalSubs} paden${filled ? ` · ${filled} gevuld` : ''}`);
  notes.push(`Ware grootte: ${state.media.svgNative.w.toFixed(1)} × ${state.media.svgNative.h.toFixed(1)} mm${nativeKnown ? '' : ' (geschat, 96 dpi)'}`);
  if (usesExpanded) notes.push(`${usesExpanded} &lt;use&gt;-verwijzingen uitgevouwen`);
  if (skippedInvisible) notes.push(`${skippedInvisible} onzichtbare elementen overgeslagen`);
  if (stats.text) notes.push(`<span style="color:#fdba74">${stats.text} tekst-element(en) overgeslagen — zet tekst om naar paden (Inkscape: Pad &rarr; Object naar pad)</span>`);
  if (stats.image) notes.push(`<span style="color:#fdba74">${stats.image} ingesloten afbeelding(en) overgeslagen</span>`);
  document.getElementById('svgInfo').innerHTML = notes.join('<br>');

  const btnNative = document.getElementById('btnSvgNativeSize');
  btnNative.textContent = `Ware grootte gebruiken (${state.media.svgNative.w.toFixed(1)} × ${state.media.svgNative.h.toFixed(1)} mm)`;
  btnNative.classList.remove('hidden');

  // Auto: arceren aanzetten voor SVG's die alleen uit vulling bestaan (iconen/logo's)
  const onlyFills = shapes.every(s0 => !s0.hasStroke);
  const autoHatch = !!(onlyFills && filled);
  document.getElementById('svgFillHatch').checked = autoHatch;
  document.getElementById('svgHatchWrap').classList.toggle('hidden', !autoHatch);

  document.getElementById('imageControlsPanel').classList.remove('hidden');
  document.getElementById('rasterSettings').classList.add('hidden');
  document.getElementById('svgSettings').classList.remove('hidden');
  document.getElementById('imgFileName').textContent = name;
  selectObject(null);
  setTool('select');

  const s = getSettings();
  const nat = state.media.svgNative;
  if (nativePhysical && nat.w >= 3 && nat.h >= 3 && nat.w <= s.bedX && nat.h <= s.bedY) {
    applySvgNativeSize();
    showToast(`SVG geladen op ware grootte (${nat.w.toFixed(1)} × ${nat.h.toFixed(1)} mm)`);
  } else {
    fitMediaToBed(15);
    showToast(`SVG geladen (${shapes.length} vormen, ${totalSubs} paden)`);
  }
}

function applySvgNativeSize() {
  const m = state.media;
  if (m.type !== 'svg' || !m.svgNative) return;
  const s = getSettings();
  const rot = (m.rotation % 180 !== 0);
  const w = rot ? m.svgNative.h : m.svgNative.w;
  const h = rot ? m.svgNative.w : m.svgNative.h;
  const cx = m.w ? m.x + m.w / 2 : s.bedX / 2, cy = m.h ? m.y + m.h / 2 : s.bedY / 2;
  m.w = w; m.h = h; m.baseW = w;
  m.x = Math.max(0, Math.min(s.bedX - w, cx - w / 2));
  m.y = Math.max(0, Math.min(s.bedY - h, cy - h / 2));
  if (w > s.bedX || h > s.bedY) { m.x = (s.bedX - w) / 2; m.y = (s.bedY - h) / 2; }
  syncMediaInputsFromState();
  processMedia();
}

function rotateNormPoint(nx, ny, rot) {
  if (rot === 90) return { rx: ny, ry: 1 - nx };
  if (rot === 180) return { rx: 1 - nx, ry: 1 - ny };
  if (rot === 270) return { rx: 1 - ny, ry: nx };
  return { rx: nx, ry: ny };
}

function blurGray(src, w, h) {
  const dst = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const ym = (y - 1) * w, y0 = y * w, yp = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      dst[y0 + x] = (
        src[ym + x - 1] + 2 * src[ym + x] + src[ym + x + 1] +
        2 * src[y0 + x - 1] + 4 * src[y0 + x] + 2 * src[y0 + x + 1] +
        src[yp + x - 1] + 2 * src[yp + x] + src[yp + x + 1]
      ) / 16;
    }
  }
  for (let x = 0; x < w; x++) { dst[x] = src[x]; dst[(h - 1) * w + x] = src[(h - 1) * w + x]; }
  for (let y = 0; y < h; y++) { dst[y * w] = src[y * w]; dst[y * w + w - 1] = src[y * w + w - 1]; }
  return dst;
}

function extractMarchingSquares(gray, w, h, level, m, mmPerPxX, mmPerPxY) {
  const segs = [];
  const interp = (v1, v2) => {
    const d = v2 - v1;
    if (Math.abs(d) < 1e-6) return 0.5;
    return Math.max(0.001, Math.min(0.999, (level - v1) / d));
  };
  for (let y = 0; y < h - 1; y++) {
    const row0 = y * w, row1 = (y + 1) * w;
    for (let x = 0; x < w - 1; x++) {
      const tl = gray[row0 + x], tr = gray[row0 + x + 1], br = gray[row1 + x + 1], bl = gray[row1 + x];
      const idx = (tl < level ? 8 : 0) | (tr < level ? 4 : 0) | (br < level ? 2 : 0) | (bl < level ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      const top = () => ({ x: x + interp(tl, tr), y: y });
      const right = () => ({ x: x + 1, y: y + interp(tr, br) });
      const bottom = () => ({ x: x + interp(bl, br), y: y + 1 });
      const left = () => ({ x: x, y: y + interp(tl, bl) });
      switch (idx) {
        case 1: case 14: segs.push([left(), bottom()]); break;
        case 2: case 13: segs.push([bottom(), right()]); break;
        case 3: case 12: segs.push([left(), right()]); break;
        case 4: case 11: segs.push([top(), right()]); break;
        case 5: {
          const avg = (tl + tr + br + bl) * 0.25;
          if (avg < level) { segs.push([left(), top()]); segs.push([bottom(), right()]); }
          else { segs.push([left(), bottom()]); segs.push([top(), right()]); }
          break;
        }
        case 6: case 9: segs.push([top(), bottom()]); break;
        case 7: case 8: segs.push([left(), top()]); break;
        case 10: {
          const avg = (tl + tr + br + bl) * 0.25;
          if (avg < level) { segs.push([left(), bottom()]); segs.push([top(), right()]); }
          else { segs.push([left(), top()]); segs.push([bottom(), right()]); }
          break;
        }
      }
    }
  }
  const keyOf = p => Math.round(p.x * 1000) * 8388608 + Math.round(p.y * 1000);
  const adj = new Map();
  for (let i = 0; i < segs.length; i++) {
    const k1 = keyOf(segs[i][0]), k2 = keyOf(segs[i][1]);
    if (!adj.has(k1)) adj.set(k1, []);
    if (!adj.has(k2)) adj.set(k2, []);
    adj.get(k1).push(i); adj.get(k2).push(i);
  }
  const used = new Uint8Array(segs.length);
  const chains = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const poly = [segs[i][0], segs[i][1]];
    let curKey = keyOf(poly[poly.length - 1]);
    while (true) {
      const list = adj.get(curKey);
      let nextIdx = -1;
      if (list) for (const sIdx of list) if (!used[sIdx]) { nextIdx = sIdx; break; }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      const seg = segs[nextIdx];
      const nextPt = (keyOf(seg[0]) === curKey) ? seg[1] : seg[0];
      poly.push(nextPt); curKey = keyOf(nextPt);
    }
    curKey = keyOf(poly[0]);
    const head = [];
    while (true) {
      const list = adj.get(curKey);
      let nextIdx = -1;
      if (list) for (const sIdx of list) if (!used[sIdx]) { nextIdx = sIdx; break; }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      const seg = segs[nextIdx];
      const nextPt = (keyOf(seg[0]) === curKey) ? seg[1] : seg[0];
      head.push(nextPt); curKey = keyOf(nextPt);
    }
    const full = head.length ? head.reverse().concat(poly) : poly;
    chains.push(full.map(p => ({ x: m.x + p.x * mmPerPxX, y: m.y + m.h - p.y * mmPerPxY })));
  }
  return chains;
}

/* ---------- Gedeelde vector-hulpfuncties ---------- */
function joinPaths(paths, tol) {
  if (!(tol > 0) || paths.length < 2) return paths;
  const cell = tol;
  const grid = new Map();
  const keyOf = (cx, cy) => cx * 73856093 ^ cy * 19349663;
  const used = new Uint8Array(paths.length);
  const add = (pi, end) => {
    const p = end ? paths[pi][paths[pi].length - 1] : paths[pi][0];
    const k = keyOf(Math.floor(p.x / cell), Math.floor(p.y / cell));
    let arr = grid.get(k); if (!arr) { arr = []; grid.set(k, arr); }
    arr.push(pi * 2 + end);
  };
  for (let i = 0; i < paths.length; i++) { add(i, 0); add(i, 1); }
  const tol2 = tol * tol;
  const findNear = (pt) => {
    const cx = Math.floor(pt.x / cell), cy = Math.floor(pt.y / cell);
    let best = -1, bd = tol2;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const arr = grid.get(keyOf(cx + dx, cy + dy));
      if (!arr) continue;
      for (const code of arr) {
        const pi = code >> 1;
        if (used[pi]) continue;
        const path = paths[pi];
        const q = (code & 1) ? path[path.length - 1] : path[0];
        const d = (q.x - pt.x) * (q.x - pt.x) + (q.y - pt.y) * (q.y - pt.y);
        if (d <= bd) { bd = d; best = code; }
      }
    }
    return best;
  };
  const out = [];
  for (let i = 0; i < paths.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    let chain = paths[i].slice();
    const isClosed = (c) => c.length > 2 && Math.abs(c[0].x - c[c.length - 1].x) < 1e-9 && Math.abs(c[0].y - c[c.length - 1].y) < 1e-9;
    if (!isClosed(chain)) {
      for (let g = 0; g < 1e6; g++) {
        const code = findNear(chain[chain.length - 1]);
        if (code < 0) break;
        const pi = code >> 1; used[pi] = 1;
        const seg = paths[pi];
        if (code & 1) { for (let k = seg.length - 2; k >= 0; k--) chain.push(seg[k]); }
        else { for (let k = 1; k < seg.length; k++) chain.push(seg[k]); }
      }
      const head = [];
      for (let g = 0; g < 1e6; g++) {
        const code = findNear(head.length ? head[head.length - 1] : chain[0]);
        if (code < 0) break;
        const pi = code >> 1; used[pi] = 1;
        const seg = paths[pi];
        // 'head' wordt achterstevoren opgebouwd en straks omgedraaid
        if (code & 1) { for (let k = seg.length - 2; k >= 0; k--) head.push(seg[k]); }
        else { for (let k = 1; k < seg.length; k++) head.push(seg[k]); }
      }
      if (head.length) chain = head.reverse().concat(chain);
    }
    out.push(chain);
  }
  return out;
}

function dedupePaths(paths) {
  const seen = new Set();
  const out = [];
  const r = (v) => Math.round(v * 50);
  for (const p of paths) {
    if (p.length < 2) continue;
    const a = p[0], b = p[p.length - 1], mid = p[p.length >> 1];
    const e1 = `${r(a.x)},${r(a.y)}`, e2 = `${r(b.x)},${r(b.y)}`;
    const k = `${p.length}|${e1 < e2 ? e1 + '|' + e2 : e2 + '|' + e1}|${r(mid.x)},${r(mid.y)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

// Scanline-arcering binnen (gesloten) polygonen, met even-odd of nonzero vulregel
function hatchPolygonsMm(polys, spacing, angleDeg, evenOdd) {
  const out = [];
  if (!(spacing > 0.05)) return out;
  const a = (angleDeg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const edges = [];
  let ymin = Infinity, ymax = -Infinity;
  for (const poly of polys) {
    if (poly.length < 3) continue;
    const rp = poly.map(p => ({ x: p.x * ca + p.y * sa, y: -p.x * sa + p.y * ca }));
    const n = rp.length;
    const closedAlready = Math.abs(rp[0].x - rp[n - 1].x) < 1e-9 && Math.abs(rp[0].y - rp[n - 1].y) < 1e-9;
    const cnt = closedAlready ? n - 1 : n;
    for (let i = 0; i < cnt; i++) {
      const p = rp[i], q = rp[(i + 1) % n];
      if (Math.abs(p.y - q.y) < 1e-12) continue;
      const up = q.y > p.y;
      const y0 = up ? p.y : q.y, y1 = up ? q.y : p.y;
      const x0 = up ? p.x : q.x;
      const slope = up ? (q.x - p.x) / (q.y - p.y) : (p.x - q.x) / (p.y - q.y);
      edges.push({ y0, y1, x0, slope, w: up ? 1 : -1 });
      if (y0 < ymin) ymin = y0; if (y1 > ymax) ymax = y1;
    }
  }
  if (!edges.length) return out;
  edges.sort((e1, e2) => e1.y0 - e2.y0);
  let rev = false;
  let startIdx = 0;
  const active = [];
  const first = Math.ceil(ymin / spacing) * spacing; // vast raster -> nette uitlijning tussen vormen
  for (let y = first; y <= ymax; y += spacing) {
    while (startIdx < edges.length && edges[startIdx].y0 <= y) active.push(edges[startIdx++]);
    const xs = [];
    for (let k = active.length - 1; k >= 0; k--) {
      const e = active[k];
      if (e.y1 <= y) { active.splice(k, 1); continue; }
      if (e.y0 <= y) xs.push({ x: e.x0 + (y - e.y0) * e.slope, w: e.w });
    }
    if (xs.length < 2) continue;
    xs.sort((p, q) => p.x - q.x);
    const segs = [];
    if (evenOdd) {
      for (let k = 0; k + 1 < xs.length; k += 2) segs.push([xs[k].x, xs[k + 1].x]);
    } else {
      let wind = 0;
      for (let k = 0; k < xs.length - 1; k++) {
        wind += xs[k].w;
        if (wind !== 0) segs.push([xs[k].x, xs[k + 1].x]);
      }
    }
    // aangrenzende stukjes samenvoegen
    const merged = [];
    for (const sgm of segs) {
      if (sgm[1] - sgm[0] < 1e-6) continue;
      if (merged.length && sgm[0] - merged[merged.length - 1][1] < 1e-6) merged[merged.length - 1][1] = sgm[1];
      else merged.push(sgm.slice());
    }
    if (rev) merged.reverse();
    for (const [x0, x1] of merged) {
      const A = { x: (rev ? x1 : x0) * ca - y * sa, y: (rev ? x1 : x0) * sa + y * ca };
      const B = { x: (rev ? x0 : x1) * ca - y * sa, y: (rev ? x0 : x1) * sa + y * ca };
      out.push([A, B]);
    }
    rev = !rev;
  }
  return out;
}

/* ---------- Raster: voorbewerking ---------- */
function getRasterParams() {
  const v = (id) => document.getElementById(id);
  return {
    mode: v('vecMode').value,
    res: parseInt(v('vecRes').value, 10) || 700,
    thresh: parseInt(v('vecThresh').value, 10) || 140,
    levels: parseInt(v('vecLevels').value, 10) || 6,
    spacing: parseFloat(v('vecSpacing').value) || 1.0,
    speckle: parseInt(v('vecSpeckle').value, 10) || 0,
    spur: parseInt(v('vecSpur').value, 10) || 0,
    simplify: parseFloat(v('vecSimplify').value) || 0,
    minLen: parseFloat(v('vecMinLen').value) || 0,
    detail: parseFloat(v('vecDetail').value) || 0,
    pen: parseFloat(v('vecPen').value) || 1,
    fill: v('vecFill').checked,
    smooth: v('vecSmooth').checked,
    join: v('vecJoin').checked,
    bright: parseFloat(v('vecBright').value) || 0,
    contrast: parseFloat(v('vecContrast').value) || 0,
    gamma: parseFloat(v('vecGamma').value) || 1,
    blur: parseFloat(v('vecBlur').value) || 0,
    autoLevels: v('vecAutoLevels').checked,
    invert: v('vecInvert').checked
  };
}

function gaussianBlur(src, w, h, sigma) {
  if (!(sigma > 0.15)) return Float32Array.from(src);
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(r * 2 + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k[i + r] = v; sum += v; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i < 0 ? 0 : (x + i >= w ? w - 1 : x + i);
        acc += src[row + xx] * k[i + r];
      }
      tmp[row + x] = acc;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i < 0 ? 0 : (y + i >= h ? h - 1 : y + i);
        acc += tmp[yy * w + x] * k[i + r];
      }
      dst[y * w + x] = acc;
    }
  }
  return dst;
}

const rasterCache = { preKey: null, pre: null, vecKey: null, paths: [], preview: null, info: '' };

/* ---------- Fijne omzetter: tekst & kleine details ---------- */
const FINE_MODES = ['smart', 'fine_outline', 'fine_center'];

function applyTone(gray, P) {
  if (P.bright === 0 && P.contrast === 0 && Math.abs(P.gamma - 1) <= 0.001) return gray;
  const c = P.contrast * 2.55, cf = (259 * (c + 255)) / (255 * (259 - c));
  const lut = new Float32Array(256);
  for (let t = 0; t < 256; t++) {
    const v = Math.max(0, Math.min(255, cf * (t - 128) + 128 + P.bright * 1.28));
    lut[t] = 255 * Math.pow(v / 255, 1 / P.gamma);
  }
  for (let i = 0; i < gray.length; i++) gray[i] = lut[Math.max(0, Math.min(255, gray[i] | 0))];
  return gray;
}

function boxMean(src, w, h, r) {
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w; let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[o + Math.max(0, Math.min(w - 1, i))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = sum / (2 * r + 1);
      sum += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += tmp[Math.max(0, Math.min(h - 1, i)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / (2 * r + 1);
      sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return dst;
}

// Maakt van een kleurenfoto een 'inktkaart': 255 = papier, 0 = inkt.
// Corrigeert schaduw, ziet gekleurde tekst en draait wit-op-donker vanzelf om.
function inkMap(data, w, h, invert) {
  const N = w * h, lum = new Float32Array(N), hist = new Uint32Array(256);
  for (let i = 0; i < N; i++) {
    lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    hist[lum[i] | 0]++;
  }
  let med = 0; for (let a = 0; med < 255; med++) { a += hist[med]; if (a >= N / 2) break; }
  if ((med < 110) !== !!invert) for (let i = 0; i < N; i++) lum[i] = 255 - lum[i];
  // papierhelderheid per blok (90e percentiel), daarna vloeiend uitgesmeerd
  const B = Math.max(8, Math.round(Math.max(w, h) / 40)), gw = Math.ceil(w / B), gh = Math.ceil(h / B);
  const grid = new Float32Array(gw * gh); let top = 1;
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const hh = new Uint32Array(256); let n = 0;
    const x0 = Math.max(0, (gx - 1) * B), x1 = Math.min(w, (gx + 2) * B), y0 = Math.max(0, (gy - 1) * B), y1 = Math.min(h, (gy + 2) * B);
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { hh[lum[y * w + x] | 0]++; n++; }
    let v = 255, a = 0; for (; v > 0; v--) { a += hh[v]; if (a >= n * 0.1) break; }
    grid[gy * gw + gx] = v; if (v > top) top = v;
  }
  // Schaduw verloopt geleidelijk, een donker vlak begint abrupt. Vanaf het lichtste blok naar buiten werken:
  // een buurblok dat plots veel donkerder is telt als inkt en krijgt de papierkleur van zijn buur.
  const done = new Uint8Array(grid.length), bucket = Array.from({ length: 256 }, () => []);
  for (let i = 0; i < grid.length; i++) if (grid[i] === top) { done[i] = 1; bucket[top].push(i); }
  for (let v = top; v >= 0; v--) for (let k = 0; k < bucket[v].length; k++) {
    const i = bucket[v][k], gx = i % gw, gy = (i / gw) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = gx + dx, y = gy + dy; if (x < 0 || y < 0 || x >= gw || y >= gh) continue;
      const j = y * gw + x; if (done[j]) continue; done[j] = 1;
      if (grid[j] < v * 0.8) grid[j] = v;
      bucket[Math.min(v, grid[j])].push(j);
    }
  }
  const g2 = boxMean(grid, gw, gh, 1);
  // achtergrondkleur (voor gekleurde tekst met weinig helderheidsverschil)
  let sb = 0, sr = 0, cnt = 0;
  for (let i = 0; i < N; i += 7) if (lum[i] > top * 0.8) { const Y = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]; sb += data[i * 4 + 2] - Y; sr += data[i * 4] - Y; cnt++; }
  sb /= cnt || 1; sr /= cnt || 1;
  const out = new Float32Array(N);
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(gh - 1, (y + 0.5) / B - 0.5)), iy = Math.min(gh - 1, fy | 0), jy = Math.min(gh - 1, iy + 1), ty = fy - iy;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(gw - 1, (x + 0.5) / B - 0.5)), ix = Math.min(gw - 1, fx | 0), jx = Math.min(gw - 1, ix + 1), tx = fx - ix;
      const bg = (g2[iy * gw + ix] * (1 - tx) + g2[iy * gw + jx] * tx) * (1 - ty) + (g2[jy * gw + ix] * (1 - tx) + g2[jy * gw + jx] * tx) * ty;
      const i = y * w + x, Y = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
      const chroma = Math.hypot(data[i * 4 + 2] - Y - sb, data[i * 4] - Y - sr);
      out[i] = Math.max(0, Math.min(255, lum[i] / Math.max(1, bg) * 255 - Math.max(0, chroma - 25) * 0.8));
    }
  }
  return out;
}

// Drempel die meebeweegt met de omgeving: gaatjes in letters blijven open en dunne grijze lijntjes blijven staan.
// Uitkomst: < 128 = inkt. Tussenwaarden blijven bewaard, zodat de rand nauwkeuriger is dan een hele pixel.
function fineField(gray, w, h, P) {
  const mean = boxMean(gray, w, h, Math.max(4, Math.round(Math.max(w, h) * 0.007)));
  const a = P.detail / 100, f = new Float32Array(w * h), bin = new Uint8Array(w * h);
  for (let i = 0; i < f.length; i++) {
    const t = Math.min(P.thresh + a * (mean[i] - P.thresh), 222);
    f[i] = Math.max(0, Math.min(255, 128 + gray[i] - t));
    bin[i] = f[i] < 128 ? 1 : 0;
  }
  const before = bin.slice();
  removeSmallBlobs(bin, w, h, P.speckle, 1);
  removeSmallBlobs(bin, w, h, Math.min(P.speckle, 12), 0);
  for (let i = 0; i < f.length; i++) if (bin[i] !== before[i]) f[i] = bin[i] ? 118 : 138;
  return { f, bin };
}

// Afstand tot de rand (chamfer 3-4, in pixels)
function inkRadius(bin, w, h) {
  const d = new Float32Array(w * h), D = 1.36, big = 1e6;
  for (let i = 0; i < d.length; i++) d[i] = bin[i] ? big : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : d[y * w + x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + D, at(x + 1, y - 1) + D); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + D, at(x - 1, y + 1) + D); }
  return d;
}

// Verdeelt de vormen: dunne (halve dikte <= maxR) krijgen een enkele lijn, dikke een omtrek.
// Letters die naast elkaar staan worden samen beoordeeld, zodat een woord een stijl houdt.
function splitByWidth(bin, skel, rad, w, h, maxR) {
  const label = new Int32Array(w * h), queue = new Int32Array(w * h), comps = [null];
  for (let s = 0; s < bin.length; s++) {
    if (!bin[s] || label[s]) continue;
    const id = comps.length, rs = []; let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    queue[n++] = s; label[s] = id;
    for (let k = 0; k < n; k++) {
      const i = queue[k], x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (skel[i]) rs.push(rad[i]);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx; if (bin[j] && !label[j]) { label[j] = id; queue[n++] = j; }
      }
    }
    rs.sort((p, q) => p - q);
    const r = rs.length ? rs[Math.floor(rs.length * 0.75)] : 1e9, rMax = rs.length ? rs[rs.length - 1] : 1e9;
    comps.push({ x0, x1, y0, y1, H: y1 - y0 + 1, r, rMax, g: id });
  }
  const find = (i) => { while (comps[i].g !== i) { comps[i].g = comps[comps[i].g].g; i = comps[i].g; } return i; };
  const order = comps.slice(1).map((c, k) => k + 1).sort((a, b) => comps[a].x0 - comps[b].x0);
  const maxH = 0.25 * h;
  for (let a = 0; a < order.length; a++) {
    const A = comps[order[a]]; if (A.H > maxH) continue;
    for (let b = a + 1; b < order.length; b++) {
      const Bc = comps[order[b]];
      if (Bc.x0 - A.x1 > A.H * 0.6) break;
      if (Bc.H > maxH || Math.max(A.H, Bc.H) > 2 * Math.min(A.H, Bc.H) || Math.max(A.r, Bc.r) > 1.8 * Math.min(A.r, Bc.r)) continue;
      if (Math.min(A.y1, Bc.y1) - Math.max(A.y0, Bc.y0) < 0.5 * Math.min(A.H, Bc.H) || Bc.x0 - A.x1 > 0.6 * Math.min(A.H, Bc.H)) continue;
      comps[find(order[a])].g = find(order[b]);
    }
  }
  const groups = new Map();
  for (let i = 1; i < comps.length; i++) { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(comps[i]); }
  for (const list of groups.values()) {
    const mid = (key) => { const v = list.map(c => c[key]).sort((p, q) => p - q); return v[v.length >> 1]; };
    const isThin = mid('r') <= maxR && mid('rMax') <= maxR * 2.2;
    for (const c of list) c.thin = isThin;
  }
  const thin = new Uint8Array(w * h), thick = new Uint8Array(w * h);
  for (let i = 0; i < label.length; i++) if (label[i]) (comps[label[i]].thin ? thin : thick)[i] = 1;
  return { thin, thick };
}

// Skelet -> vloeiende lijnen; lijneinden lopen door tot het echte einde van de streep
function fineCenterlines(skel, bin, rad, w, h, P, scale) {
  const all = traceSkeletonGraph(skel, w, h, 0);
  const deg = (p) => { let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && skel[(p.y + dy) * w + p.x + dx]) n++; return n; };
  const ink = (x, y) => { const xx = Math.round(x), yy = Math.round(y); return xx >= 0 && yy >= 0 && xx < w && yy < h && bin[yy * w + xx]; };
  const extend = (c) => {                                   // verleng voorbij c[0]
    const p = c[0], r = rad[p.y * w + p.x]; if (deg(p) > 1) return null;
    const q = c[Math.min(c.length - 1, Math.max(3, Math.round(r * 1.5)))], L = Math.hypot(p.x - q.x, p.y - q.y) || 1;
    const ux = (p.x - q.x) / L, uy = (p.y - q.y) / L; let t = 0;
    while (t < r * 1.3 && ink(p.x + ux * (t + 0.5), p.y + uy * (t + 0.5))) t += 0.5;
    return t > 0.4 ? { x: p.x + ux * t, y: p.y + uy * t } : null;
  };
  // Zijtakje = artefact als het niet verder komt dan de rand van de streep waar het uit groeit
  const chains = all.filter(c => {
    const a = c[0], b = c[c.length - 1], da = deg(a), db = deg(b);
    if (!P.spur || !((da === 1 && db >= 3) || (db === 1 && da >= 3))) return true;
    const node = da === 1 ? b : a, tip = da === 1 ? a : b;
    return Math.hypot(node.x - tip.x, node.y - tip.y) > rad[node.y * w + node.x] * (P.spur / 6) * 0.6;
  });
  const win = Math.max(2, Math.round((scale || 1) * 1.2));
  const out = [];
  for (const c of chains) {
    const closed = c.length > 3 && c[0].x === c[c.length - 1].x && c[0].y === c[c.length - 1].y;
    const a = closed ? null : extend(c), b = closed ? null : extend(c.slice().reverse());
    let pts = c;
    if (P.smooth && c.length > 4) {                         // glijdend gemiddelde haalt de pixeltrapjes weg
      const n = closed ? c.length - 1 : c.length;
      for (let pass = 0; pass < 2; pass++) {
        const src = pts;
        pts = src.map((p, i) => {
          if (!closed && (i === 0 || i === n - 1)) return p;
          const R = closed ? Math.min(win, (n - 1) >> 2) : Math.min(win, i, n - 1 - i); let sx = 0, sy = 0;
          for (let k = -R; k <= R; k++) { const q = src[closed ? (i + k + 4 * n) % n : i + k]; sx += q.x; sy += q.y; }
          return { x: sx / (2 * R + 1), y: sy / (2 * R + 1) };
        });
      }
    }
    if (a) pts = [a, ...pts]; if (b) pts = [...pts, b];
    out.push(pts);
  }
  // losse puntjes (i-punt, leesteken) waarvan het skelet 1 pixel is
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (!skel[i] || deg({ x, y })) continue;
    const r = Math.max(0.6, rad[i] * 0.6), ring = [];
    for (let k = 0; k <= 8; k++) ring.push({ x: x + r * Math.cos(k * Math.PI / 4), y: y + r * Math.sin(k * Math.PI / 4) });
    ring.dot = true; out.push(ring);
  }
  return out;
}

function preprocessRaster(m, P, pens) {
  const img = m.imgEl;
  const isRot = (m.rotation % 180 !== 0);
  const srcW = isRot ? img.height : img.width;
  const srcH = isRot ? img.width : img.height;
  const fine = FINE_MODES.includes(P.mode);
  const scale = Math.min(fine ? 4 : 2, P.res / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * scale));
  const h = Math.max(16, Math.round(srcH * scale));

  const off = document.createElement('canvas');
  off.width = w; off.height = h;
  const octx = off.getContext('2d', { willReadFrequently: true });
  if (fine) { octx.fillStyle = '#fff'; octx.fillRect(0, 0, w, h); } else octx.clearRect(0, 0, w, h);
  octx.save(); octx.translate(w / 2, h / 2); octx.rotate((m.rotation * Math.PI) / 180);
  const dw = isRot ? h : w, dh = isRot ? w : h;
  octx.imageSmoothingEnabled = true; octx.imageSmoothingQuality = 'high';
  octx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  octx.restore();

  const data = octx.getImageData(0, 0, w, h).data;
  const pre = grayFromPixels(data, w, h, P, fine, scale);
  if (pens) {
    const flat = { ...P, invert: false, autoLevels: false, split: true };
    const layers = splitPixelsByPen(data, w, h, pens, P.invert);
    if (layers.length) pre.layers = layers.map(l => ({ pen: l.pen, x: l.x, y: l.y, pre: grayFromPixels(l.data, l.w, l.h, flat, fine, scale) }));
  }
  return pre;
}
function grayFromPixels(data, w, h, P, fine, scale) {
  if (fine) return { gray: gaussianBlur(applyTone(P.split ? Float32Array.from({ length: w * h }, (_, i) => data[i * 4]) : inkMap(data, w, h, P.invert), P), w, h, P.blur * (1 + Math.max(0, scale - 1) * 0.35)), w, h, scale };
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3] / 255;
    const lum = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    let v = P.invert ? (255 - lum) * a + 255 * (1 - a) : lum * a + 255 * (1 - a);
    gray[i] = v;
  }

  if (P.autoLevels) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i++) hist[gray[i] | 0]++;
    const total = gray.length;
    let lo = 0, hi = 255, acc = 0;
    for (let t = 0; t < 256; t++) { acc += hist[t]; if (acc >= total * 0.005) { lo = t; break; } }
    acc = 0;
    for (let t = 255; t >= 0; t--) { acc += hist[t]; if (acc >= total * 0.005) { hi = t; break; } }
    if (hi - lo > 12) {
      const f = 255 / (hi - lo);
      for (let i = 0; i < gray.length; i++) gray[i] = Math.max(0, Math.min(255, (gray[i] - lo) * f));
    }
  }

  applyTone(gray, P);

  return { gray: gaussianBlur(gray, w, h, P.blur), w, h };
}

function getPreprocessed(m, P) {
  if (m.type !== 'raster' || !m.imgEl) return null;
  const preKey = [m.imgId, m.rotation, P.res, P.bright, P.contrast, P.gamma, P.blur, P.autoLevels, P.invert, FINE_MODES.includes(P.mode), useOwnColors(m) ? setPensKey() : ''].join('|');
  if (rasterCache.preKey !== preKey) {
    rasterCache.pre = preprocessRaster(m, P, useOwnColors(m) ? readPens() : null);
    rasterCache.preKey = preKey;
    rasterCache.vecKey = null;
  }
  return rasterCache.pre;
}

/* ---------- Raster: binaire opschoning, skelet & randen ---------- */
function binarize(gray, level) {
  const bin = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) bin[i] = gray[i] < level ? 1 : 0;
  return bin;
}

function removeSmallBlobs(bin, w, h, minArea, target) {
  if (minArea <= 1) return bin;
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const comp = new Int32Array(w * h);
  const eight = target === 1;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || bin[s] !== target) continue;
    let sp = 0, cn = 0, border = false;
    stack[sp++] = s; seen[s] = 1;
    while (sp > 0) {
      const idx = stack[--sp];
      comp[cn++] = idx;
      const x = idx % w, y = (idx / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          if (!eight && dx && dy) continue;
          const xx = x + dx; if (xx < 0 || xx >= w) continue;
          const ni = yy * w + xx;
          if (!seen[ni] && bin[ni] === target) { seen[ni] = 1; stack[sp++] = ni; }
        }
      }
    }
    if (cn < minArea && !(target === 0 && border)) {
      for (let k = 0; k < cn; k++) bin[comp[k]] = 1 - target;
    }
  }
  return bin;
}

function thinZhangSuen(binIn, w, h) {
  const img = new Uint8Array(binIn);
  for (let x = 0; x < w; x++) { img[x] = 0; img[(h - 1) * w + x] = 0; }
  for (let y = 0; y < h; y++) { img[y * w] = 0; img[y * w + w - 1] = 0; }
  let list = [];
  for (let i = 0; i < img.length; i++) if (img[i]) list.push(i);
  let changed = true, iter = 0;
  const rem = [];
  while (changed && iter++ < 400) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      rem.length = 0;
      for (let li = 0; li < list.length; li++) {
        const idx = list[li];
        if (!img[idx]) continue;
        const p2 = img[idx - w], p3 = img[idx - w + 1], p4 = img[idx + 1], p5 = img[idx + w + 1];
        const p6 = img[idx + w], p7 = img[idx + w - 1], p8 = img[idx - 1], p9 = img[idx - w - 1];
        const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (B < 2 || B > 6) continue;
        const A = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
        if (A !== 1) continue;
        if (step === 0) { if (p2 && p4 && p6) continue; if (p4 && p6 && p8) continue; }
        else { if (p2 && p4 && p8) continue; if (p2 && p6 && p8) continue; }
        rem.push(idx);
      }
      if (rem.length) { changed = true; for (const r of rem) img[r] = 0; }
    }
    list = list.filter(i => img[i]);
  }
  // trapjes opruimen: pixels verwijderen die alleen een diagonale hoek vormen
  for (const idx of list) {
    if (!img[idx]) continue;
    const n = img[idx - w], e = img[idx + 1], s = img[idx + w], wv = img[idx - 1];
    const ne = img[idx - w + 1], se = img[idx + w + 1], sw = img[idx + w - 1], nw = img[idx - w - 1];
    if ((n && e && !s && !wv && !sw) || (e && s && !n && !wv && !nw) || (s && wv && !n && !e && !ne) || (wv && n && !e && !s && !se)) img[idx] = 0;
  }
  return img;
}

function traceSkeletonGraph(img, w, h, spurLen) {
  const nb = [-w, 1, w, -1, -w + 1, w + 1, w - 1, -w - 1]; // 4-buren eerst
  const deg = new Uint8Array(w * h);
  const fg = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!img[i]) continue;
      let d = 0;
      for (let k = 0; k < 8; k++) if (img[i + nb[k]]) d++;
      deg[i] = d;
      fg.push(i);
    }
  }
  const isNode = (i) => deg[i] !== 2;
  const visited = new Uint8Array(w * h);
  const nodePairs = new Set();
  const chains = [];
  const toPt = (i) => ({ x: i % w, y: (i / w) | 0 });

  const walk = (start, first) => {
    const chain = [start, first];
    if (isNode(first)) {
      const key = start < first ? `${start}_${first}` : `${first}_${start}`;
      if (nodePairs.has(key)) return null;
      nodePairs.add(key);
      return { idx: chain, a: start, b: first };
    }
    visited[first] = 1;
    let prev = start, cur = first;
    for (let g = 0; g < w * h; g++) {
      let next = -1;
      for (let k = 0; k < 8; k++) {
        const ni = cur + nb[k];
        if (ni === prev || !img[ni]) continue;
        if (isNode(ni)) { if (ni !== start || chain.length > 3) { next = ni; break; } continue; }
        if (!visited[ni]) { next = ni; break; }
      }
      if (next < 0) break;
      chain.push(next);
      if (isNode(next)) break;
      visited[next] = 1;
      prev = cur; cur = next;
    }
    return { idx: chain, a: start, b: chain[chain.length - 1] };
  };

  for (const i of fg) {
    if (!isNode(i) || deg[i] === 0) continue;
    for (let k = 0; k < 8; k++) {
      const ni = i + nb[k];
      if (!img[ni]) continue;
      if (!isNode(ni) && visited[ni]) continue;
      const res = walk(i, ni);
      if (!res) continue;
      const da = deg[res.a], db = deg[res.b];
      const isSpur = spurLen > 0 && res.idx.length < spurLen && ((da === 1 && db >= 3) || (db === 1 && da >= 3));
      if (!isSpur) chains.push(res.idx.map(toPt));
    }
  }
  // gesloten lussen (alleen graad-2 pixels)
  for (const i of fg) {
    if (visited[i] || isNode(i)) continue;
    const chain = [i];
    visited[i] = 1;
    let prev = -1, cur = i;
    for (let g = 0; g < w * h; g++) {
      let next = -1;
      for (let k = 0; k < 8; k++) {
        const ni = cur + nb[k];
        if (ni !== prev && img[ni] && !visited[ni] && !isNode(ni)) { next = ni; break; }
      }
      if (next < 0) break;
      visited[next] = 1; chain.push(next); prev = cur; cur = next;
    }
    if (chain.length >= 3) { chain.push(i); chains.push(chain.map(toPt)); }
  }
  return chains;
}

function cannyEdges(gray, w, h, sens) {
  const mag = new Float32Array(w * h), dir = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = -gray[i - w - 1] + gray[i - w + 1] - 2 * gray[i - 1] + 2 * gray[i + 1] - gray[i + w - 1] + gray[i + w + 1];
      const gy = -gray[i - w - 1] - 2 * gray[i - w] - gray[i - w + 1] + gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1];
      mag[i] = Math.hypot(gx, gy);
      let ang = Math.atan2(gy, gx) * (180 / Math.PI);
      if (ang < 0) ang += 180;
      dir[i] = (ang < 22.5 || ang >= 157.5) ? 0 : (ang < 67.5 ? 1 : (ang < 112.5 ? 2 : 3));
    }
  }
  const nms = new Float32Array(w * h);
  const vals = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, v = mag[i];
      if (v < 4) continue;
      let n1, n2;
      const d = dir[i];
      if (d === 0) { n1 = mag[i - 1]; n2 = mag[i + 1]; }
      else if (d === 1) { n1 = mag[i - w - 1]; n2 = mag[i + w + 1]; }
      else if (d === 2) { n1 = mag[i - w]; n2 = mag[i + w]; }
      else { n1 = mag[i - w + 1]; n2 = mag[i + w - 1]; }
      if (v >= n1 && v > n2) { nms[i] = v; vals.push(v); }
    }
  }
  if (!vals.length) return new Uint8Array(w * h);
  const sample = vals.length > 200000 ? vals.filter((_, k) => k % Math.ceil(vals.length / 200000) === 0) : vals;
  sample.sort((p, q) => p - q);
  const frac = 0.03 + 0.42 * (sens / 255); // gevoeligheid: deel van de randpixels dat 'sterk' is
  const high = Math.max(20, sample[Math.min(sample.length - 1, Math.floor(sample.length * (1 - frac)))]);
  const low = high * 0.45;
  const edge = new Uint8Array(w * h);
  const stack = [];
  for (let i = 0; i < w * h; i++) if (nms[i] >= high) { edge[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w, y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 1 || yy < 1 || xx >= w - 1 || yy >= h - 1) continue;
      const ni = yy * w + xx;
      if (!edge[ni] && nms[ni] >= low) { edge[ni] = 1; stack.push(ni); }
    }
  }
  return edge;
}

function contourField(field, w, h, level, mmX, mmY, Hmm) {
  const W2 = w + 2, H2 = h + 2;
  const padded = new Float32Array(W2 * H2).fill(255);
  for (let y = 0; y < h; y++) padded.set(field.subarray(y * w, y * w + w), (y + 1) * W2 + 1);
  return extractMarchingSquares(padded, W2, H2, level, { x: -mmX, y: 0, w: 0, h: Hmm + mmY }, mmX, mmY);
}

/* ---------- Raster: toonarcering, golflijnen, spiraal ---------- */
function makeSampler(pre, Wmm, Hmm) {
  const { gray, w, h } = pre;
  const sx = (w - 1) / Wmm, sy = (h - 1) / Hmm;
  return (X, Yd) => {
    if (X < 0 || Yd < 0 || X > Wmm || Yd > Hmm) return -1;
    const px = Math.round(X * sx), py = Math.round(Yd * sy);
    return gray[py * w + px];
  };
}

function hatchToneField(sample, Wmm, Hmm, stepMm, level, angleDeg, spacing, phase = 0.5) {
  const out = [];
  const a = (angleDeg * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a);
  const nx = -dy, ny = dx;
  const corners = [[0, 0], [Wmm, 0], [0, Hmm], [Wmm, Hmm]];
  let tmin = Infinity, tmax = -Infinity, smin = Infinity, smax = -Infinity;
  for (const [cx, cy] of corners) {
    const t = cx * nx + cy * ny, s = cx * dx + cy * dy;
    tmin = Math.min(tmin, t); tmax = Math.max(tmax, t); smin = Math.min(smin, s); smax = Math.max(smax, s);
  }
  const gap = Math.max(stepMm * 2.5, 0.35);
  const minRun = Math.max(stepMm * 2, 0.3);
  let rev = false;
  for (let t = Math.ceil(tmin / spacing) * spacing + spacing * (phase - 0.5); t <= tmax; t += spacing) {
    const runs = [];
    let rs = null, last = null;
    for (let s = smin; s <= smax; s += stepMm) {
      const X = t * nx + s * dx, Y = t * ny + s * dy;
      const g = sample(X, Y);
      const dark = g >= 0 && g < level;
      if (dark) { if (rs === null) rs = s; last = s; }
      else if (rs !== null && s - last > gap) { runs.push([rs, last]); rs = null; }
    }
    if (rs !== null) runs.push([rs, last]);
    const good = runs.filter(r => r[1] - r[0] >= minRun);
    if (!good.length) continue;
    if (rev) good.reverse();
    for (const [s0, s1] of good) {
      const A = { x: t * nx + s0 * dx, y: Hmm - (t * ny + s0 * dy) };
      const B = { x: t * nx + s1 * dx, y: Hmm - (t * ny + s1 * dy) };
      out.push(rev ? [B, A] : [A, B]);
    }
    rev = !rev;
  }
  return out;
}

function squiggleLines(sample, Wmm, Hmm, stepMm, spacing, whiteCut) {
  const out = [];
  const amp = spacing * 0.47;
  const ds = Math.min(stepMm, spacing / 10);
  let rev = false;
  for (let yRow = spacing / 2; yRow <= Hmm; yRow += spacing) {
    let cur = [], phase = 0;
    const xs0 = rev ? Wmm : 0, xs1 = rev ? 0 : Wmm, dir = rev ? -1 : 1;
    for (let x = xs0; dir > 0 ? x <= xs1 : x >= xs1; x += dir * ds) {
      const g = sample(x, yRow);
      const d = g < 0 ? 0 : Math.max(0, Math.min(1, (whiteCut - g) / whiteCut));
      if (d < 0.03) {
        if (cur.length >= 2) out.push(cur);
        cur = []; phase = 0;
        continue;
      }
      const wl = spacing * (1.15 - 0.8 * d);
      phase += (2 * Math.PI * ds) / wl;
      cur.push({ x, y: Hmm - (yRow + amp * d * Math.sin(phase)) });
    }
    if (cur.length >= 2) out.push(cur);
    rev = !rev;
  }
  return out;
}

function spiralLine(sample, Wmm, Hmm, stepMm, spacing, whiteCut) {
  const out = [];
  const cx = Wmm / 2, cy = Hmm / 2;
  const maxR = Math.hypot(Wmm, Hmm) / 2;
  const amp = spacing * 0.45;
  const ds = Math.min(stepMm, spacing / 8);
  let theta = 0, phase = 0, cur = [];
  const k = spacing / (2 * Math.PI);
  let r = spacing * 0.5;
  let guard = 0;
  while (r < maxR && guard++ < 3e6) {
    const X = cx + r * Math.cos(theta), Y = cy + r * Math.sin(theta);
    const g = sample(X, Y);
    const d = g < 0 ? 0 : Math.max(0, Math.min(1, (whiteCut - g) / whiteCut));
    if (d < 0.03) {
      if (cur.length >= 2) out.push(cur);
      cur = [];
    } else {
      const wl = spacing * (1.15 - 0.8 * d);
      phase += (2 * Math.PI * ds) / wl;
      const rr = r + amp * d * Math.sin(phase);
      cur.push({ x: cx + rr * Math.cos(theta), y: Hmm - (cy + rr * Math.sin(theta)) });
    }
    const dth = ds / Math.max(r, spacing * 0.5);
    theta += dth;
    r = spacing * 0.5 + k * theta;
  }
  if (cur.length >= 2) out.push(cur);
  return out;
}

/* ---------- Raster: hoofd-vectorisatie ---------- */
function vectorizeRaster(pre, Wmm, Hmm, P) {
  const { gray, w, h } = pre;
  const mmX = Wmm / (w - 1), mmY = Hmm / (h - 1);
  const pxMm = Math.max(mmX, mmY);
  const stepMm = Math.max(0.05, Math.min(mmX, mmY) * 0.7);
  const sample = makeSampler(pre, Wmm, Hmm);
  let curves = [];   // vloeiend te maken lijnen
  let straight = []; // arcering (recht houden)
  let previewSrc = gray;
  let joinTol = pxMm * 1.6;

  const pxToMm = (chains) => chains.map(c => c.map(p => ({ x: p.x * mmX, y: Hmm - p.y * mmY })));
  const tonalLayers = (base, spacing, layers) => {
    const defs = [
      { lv: base * 1.35, ang: 45 }, { lv: base, ang: 135 },
      { lv: base * 0.68, ang: 0 }, { lv: base * 0.4, ang: 90 }
    ].slice(4 - layers);
    defs.forEach((L, idx) => straight.push(...hatchToneField(sample, Wmm, Hmm, stepMm, Math.min(252, L.lv), L.ang, spacing, 0.5 + idx * 0.25)));
  };

  switch (P.mode) {
    case 'smart': case 'fine_outline': case 'fine_center': {
      const { f, bin } = fineField(gray, w, h, P);
      previewSrc = f;
      const outline = (field) => {
        const cs = contourField(field, w, h, 128, mmX, mmY, Hmm);
        curves.push(...cs);
        if (P.fill) straight.push(...hatchPolygonsMm(cs.filter(c => c.length >= 3), P.spacing, 45, true));
      };
      if (P.mode === 'fine_outline') { outline(f); joinTol = 0; break; }
      const skel = thinZhangSuen(bin, w, h), rad = inkRadius(bin, w, h);
      let use = skel;
      if (P.mode === 'smart') {
        const { thin, thick } = splitByWidth(bin, skel, rad, w, h, Math.max(1.2, P.pen / 2 / pxMm));
        const field = new Float32Array(w * h);
        // houd de zachte rand (1-2 px) rond dikke vormen vast, wis de rest
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const i = y * w + x; let near = thick[i];
          if (!near && !thin[i]) for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && thick[yy * w + xx]) { near = 1; break; } }
          field[i] = near ? f[i] : 255;
        }
        outline(field);
        use = skel.map((v, i) => v && thin[i] ? 1 : 0);
      }
      const lines = fineCenterlines(use, bin, rad, w, h, P, pre.scale);
      const conv = pxToMm(lines);
      conv.forEach((c, i) => { if (lines[i].dot) c.dot = true; });
      const dots = conv.filter(c => c.dot), open = conv.filter(c => !c.dot);
      curves = curves.concat(P.join ? joinPaths(open, pxMm * 1.6) : open, dots);
      joinTol = 0;
      break;
    }
    case 'contour_hd': {
      let bin = binarize(gray, P.thresh);
      removeSmallBlobs(bin, w, h, P.speckle, 1);
      removeSmallBlobs(bin, w, h, P.speckle, 0);
      const field = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) field[i] = bin[i] ? 0 : 255;
      previewSrc = field;
      curves = contourField(gaussianBlur(field, w, h, 0.85), w, h, 127.5, mmX, mmY, Hmm);
      break;
    }
    case 'centerline': {
      let bin = binarize(gray, P.thresh);
      removeSmallBlobs(bin, w, h, P.speckle, 1);
      removeSmallBlobs(bin, w, h, Math.max(4, P.speckle), 0);
      const field = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) field[i] = bin[i] ? 0 : 255;
      previewSrc = field;
      const skel = thinZhangSuen(bin, w, h);
      curves = pxToMm(traceSkeletonGraph(skel, w, h, P.spur));
      joinTol = pxMm * 2.3;
      break;
    }
    case 'canny_hd': {
      const edges = cannyEdges(gray, w, h, P.thresh);
      removeSmallBlobs(edges, w, h, Math.max(6, P.spur + 2), 1);
      const skel = thinZhangSuen(edges, w, h);
      curves = pxToMm(traceSkeletonGraph(skel, w, h, P.spur));
      joinTol = pxMm * 2.3;
      break;
    }
    case 'levels': {
      const n = Math.max(2, P.levels);
      for (let k = 1; k <= n; k++) curves.push(...contourField(gray, w, h, (255 * k) / (n + 1), mmX, mmY, Hmm));
      break;
    }
    case 'multitone': tonalLayers(P.thresh, P.spacing, 4); joinTol = pxMm * 1.2; break;
    case 'sketch_hd': {
      const edges = cannyEdges(gray, w, h, Math.min(245, P.thresh * 0.75));
      removeSmallBlobs(edges, w, h, Math.max(8, P.spur + 4), 1);
      curves = pxToMm(traceSkeletonGraph(thinZhangSuen(edges, w, h), w, h, Math.max(P.spur, 4)));
      tonalLayers(P.thresh, P.spacing * 1.15, 3);
      joinTol = pxMm * 2.0;
      break;
    }
    case 'hatch_h': straight = hatchToneField(sample, Wmm, Hmm, stepMm, P.thresh, 0, P.spacing); joinTol = pxMm * 1.2; break;
    case 'hatch_d': straight = hatchToneField(sample, Wmm, Hmm, stepMm, P.thresh, 45, P.spacing); joinTol = pxMm * 1.2; break;
    case 'crosshatch':
      straight = hatchToneField(sample, Wmm, Hmm, stepMm, P.thresh, 45, P.spacing)
        .concat(hatchToneField(sample, Wmm, Hmm, stepMm, P.thresh, 135, P.spacing));
      joinTol = pxMm * 1.2;
      break;
    case 'squiggle': {
      const cut = Math.min(255, P.thresh + 90);
      curves = squiggleLines(sample, Wmm, Hmm, stepMm, P.spacing, cut);
      joinTol = 0;
      break;
    }
    case 'spiral': {
      const cut = Math.min(255, P.thresh + 90);
      curves = spiralLine(sample, Wmm, Hmm, stepMm, P.spacing, cut);
      joinTol = 0;
      break;
    }
  }

  const isWave = (P.mode === 'squiggle' || P.mode === 'spiral');
  const isFine = FINE_MODES.includes(P.mode);
  const isSkeleton = ['centerline', 'canny_hd', 'sketch_hd'].includes(P.mode);
  if (P.join && joinTol > 0 && curves.length > 1) curves = joinPaths(curves, joinTol);

  const out = [];
  for (let c of curves) {
    if (c.length < 2) continue;
    if (c.dot) { out.push(c); continue; }
    if (P.smooth && !isWave && !isFine && c.length >= 4) c = smoothPolyline(c, isSkeleton ? 2 : 1);
    c = simplifyPolyline(c, isWave ? Math.min(P.simplify, 0.05) : P.simplify);
    if (c.length >= 2 && pathLength(c) >= P.minLen) out.push(c);
  }
  for (const sgm of straight) if (pathLength(sgm) >= Math.max(0.2, P.minLen * 0.5)) out.push(markFill(sgm));
  const final = (P.join && straight.length > 1 && joinTol > 0) ? joinPathsByRole(out, Math.min(joinTol, 0.15)) : out;

  // voorvertoning van het bewerkte beeld
  let preview = null;
  try {
    const pc = document.createElement('canvas');
    pc.width = w; pc.height = h;
    const pctx = pc.getContext('2d');
    const id = pctx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const v = Math.max(0, Math.min(255, previewSrc[i]));
      id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255;
    }
    pctx.putImageData(id, 0, 0);
    preview = pc;
  } catch {}
  return { paths: final, preview };
}

// Kleuren uit het bestand gebruiken: alleen met meerdere kleuren aan en zolang er geen vaste pen gekozen is
const useOwnColors = (m) => document.getElementById('setMulticolor').checked && !m.pen;
const setPensKey = () => readPens().map(p => p.id + p.c).join();
function vectorizeLayers(whole, Wmm, Hmm, P) {
  const paths = [], mmX = Wmm / (whole.w - 1), mmY = Hmm / (whole.h - 1);
  const preview = document.createElement('canvas');
  preview.width = whole.w; preview.height = whole.h;
  const pc = preview.getContext('2d');
  pc.fillStyle = '#fff'; pc.fillRect(0, 0, whole.w, whole.h); pc.globalCompositeOperation = 'darken';
  for (const l of whole.layers) {
    const res = vectorizeRaster(l.pre, (l.pre.w - 1) * mmX, (l.pre.h - 1) * mmY, P);
    const dx = l.x * mmX, dy = (whole.h - l.y - l.pre.h) * mmY;
    for (const p of res.paths) { const q = keepFill(p, p.map(v => ({ x: v.x + dx, y: v.y + dy }))); q._pen = l.pen; paths.push(q); }
    if (res.preview) pc.drawImage(res.preview, l.x, l.y);
  }
  return { paths, preview };
}

function processMedia() {
  const m = state.media;
  if (!m.type) { state.mediaPaths = []; rebuildPipeline(); return; }

  if (m.type === 'svg') {
    const svgTol = parseFloat(document.getElementById('svgSimplify').value) || 0;
    const drawOutlines = document.getElementById('svgDrawOutlines').checked;
    const doHatch = document.getElementById('svgFillHatch').checked;
    const hatchSp = parseFloat(document.getElementById('svgHatchSpacing').value) || 0.6;
    const hatchAng = parseFloat(document.getElementById('svgHatchAngle').value) || 0;
    const hatchCross = document.getElementById('svgHatchCross').checked;
    const skipWhite = document.getElementById('svgHatchSkipWhite').checked;
    const doJoin = document.getElementById('svgJoin').checked;
    const own = useOwnColors(m), pens = readPens();
    const key = [m.name, m.svgShapes.length, m.rotation, m.w.toFixed(3), m.h.toFixed(3), svgTol, drawOutlines, doHatch, hatchSp, hatchAng, hatchCross, skipWhite, doJoin, own ? setPensKey() : ''].join('|');

    if (m._svgKey !== key) {
      const mapPt = (p) => { const { rx, ry } = rotateNormPoint(p.nx, p.ny, m.rotation); return { x: rx * m.w, y: ry * m.h }; };
      let paths = [];
      for (const shp of m.svgShapes) {
        const polys = shp.subs.map(sub => sub.pts.map(mapPt)), first = paths.length;
        if (shp.hasStroke) {
          for (const p of polys) paths.push(p);
        } else if (drawOutlines || !doHatch) {
          for (let k = 0; k < polys.length; k++) {
            const p = polys[k];
            if (!shp.subs[k].closed && p.length > 2) p.push({ ...p[0] });
            paths.push(p);
          }
        }
        const lines = paths.length;
        if (doHatch && shp.hasFill && !(skipWhite && shp.fillLum > 0.9)) {
          const closedPolys = polys.filter(p => p.length >= 3);
          paths.push(...hatchPolygonsMm(closedPolys, hatchSp, hatchAng, shp.evenOdd).map(markFill));
          if (hatchCross) paths.push(...hatchPolygonsMm(closedPolys, hatchSp, hatchAng + 90, shp.evenOdd).map(markFill));
        }
        if (own) {
          const linePen = penForCss(shp.hasStroke ? shp.strokeCss : shp.fillCss, pens), fillPen = penForCss(shp.fillCss, pens);
          for (let k = first; k < paths.length; k++) paths[k]._pen = k < lines ? linePen : fillPen;
        }
      }
      paths = mapPathsKeepFill(paths, p => svgTol > 0 ? simplifyPolyline(p, svgTol) : p).filter(p => p.length >= 2 && pathLength(p) > 1e-4);
      paths = dedupePaths(paths);
      if (doJoin) paths = joinPathsByRole(paths, 0.02);
      m._svgPaths = paths;
      m._svgKey = key;
    }
    state.mediaPaths = mapPathsKeepFill(m._svgPaths, p => p.map(q => ({ x: q.x + m.x, y: q.y + m.y })));
    rebuildPipeline();
    return;
  }

  if (!m.imgEl) return;
  const P = getRasterParams();
  const pre = getPreprocessed(m, P);
  if (!pre) return;
  const vecKey = rasterCache.preKey + '|' + [P.mode, P.detail, P.pen, P.fill, P.thresh, P.levels, P.spacing, P.speckle, P.spur, P.simplify, P.minLen, P.smooth, P.join, m.w.toFixed(3), m.h.toFixed(3)].join('|');
  if (rasterCache.vecKey !== vecKey) {
    const t0 = performance.now();
    const res = pre.layers ? vectorizeLayers(pre, m.w, m.h, P) : vectorizeRaster(pre, m.w, m.h, P);
    rasterCache.paths = res.paths;
    rasterCache.preview = res.preview;
    rasterCache.vecKey = vecKey;
    let total = 0, pts = 0;
    for (const p of res.paths) { total += pathLength(p); pts += p.length; }
    const ms = Math.round(performance.now() - t0);
    rasterCache.info = `${res.paths.length} lijnen · ${(total / 1000).toFixed(2)} m · ${pts} punten · ${pre.w}×${pre.h}px · ${ms} ms`;
    const infoEl = document.getElementById('vecInfo');
    infoEl.textContent = rasterCache.info;
    infoEl.style.color = res.paths.length > 40000 ? '#fdba74' : '#93c5fd';
  }
  state.mediaPaths = mapPathsKeepFill(rasterCache.paths, p => p.map(q => ({ x: q.x + m.x, y: q.y + m.y })));
  rebuildPipeline();
}

// Simulation Engine
function getSimPenPos(d) {
  if (state.simSegs.length === 0) return null;
  if (d <= 0) return { x: state.simSegs[0].x1, y: state.simSegs[0].y1, isDraw: false };
  for (const seg of state.simSegs) {
    if (d <= seg.cum) {
      const t = seg.len > 0 ? (d - (seg.cum - seg.len)) / seg.len : 1;
      return { x: seg.x1 + (seg.x2 - seg.x1) * t, y: seg.y1 + (seg.y2 - seg.y1) * t, isDraw: seg.isDraw, pen: seg.pen };
    }
  }
  const last = state.simSegs[state.simSegs.length - 1];
  return { x: last.x2, y: last.y2, isDraw: false };
}

function updateSimUI(pen) {
  const pct = state.simTotalLen > 0 ? Math.min(100, Math.round((state.simDist / state.simTotalLen) * 100)) : 0;
  document.getElementById('simSlider').value = Math.round(pct * 10);
  document.getElementById('simPct').textContent = `${pct}%`;
  const badge = document.getElementById('simBadge');
  if (!pen || (!state.simRunning && state.simDist === 0)) { badge.textContent = 'Gereed'; badge.className = 'sim-badge'; }
  else if (pen.isDraw) { badge.textContent = 'Pen omlaag'; badge.className = 'sim-badge down'; }
  else { badge.textContent = 'Pen omhoog'; badge.className = 'sim-badge up'; }
}

function simLoop(ts) {
  if (!state.simRunning) return;
  if (!state.simLastTs) state.simLastTs = ts;
  const dt = Math.min(0.1, (ts - state.simLastTs) / 1000);
  state.simLastTs = ts;
  const s = getSettings();
  const mult = parseFloat(document.getElementById('simSpeed').value) || 5;
  const pen = getSimPenPos(state.simDist);
  const speedMmS = ((pen && pen.isDraw ? s.drawF : s.travelF) / 60) * mult;
  state.simDist += speedMmS * dt;
  if (state.simDist >= state.simTotalLen) { state.simDist = state.simTotalLen; stopSim(false); }
  updateSimUI(getSimPenPos(state.simDist));
  render();
  if (state.simRunning) state.simRaf = requestAnimationFrame(simLoop);
}

function startSim() {
  if (state.simSegs.length === 0) { showToast('Teken of laad eerst iets om te simuleren'); return; }
  if (state.simDist >= state.simTotalLen) state.simDist = 0;
  state.simRunning = true; state.simLastTs = 0;
  document.getElementById('iconPlay').classList.add('hidden');
  document.getElementById('iconPause').classList.remove('hidden');
  document.getElementById('simBtnText').textContent = 'Pauze';
  state.simRaf = requestAnimationFrame(simLoop);
}

function stopSim(reset = false) {
  state.simRunning = false;
  if (state.simRaf) cancelAnimationFrame(state.simRaf);
  document.getElementById('iconPlay').classList.remove('hidden');
  document.getElementById('iconPause').classList.add('hidden');
  document.getElementById('simBtnText').textContent = 'Simulatie';
  if (reset) { state.simDist = 0; updateSimUI(null); }
  render();
}

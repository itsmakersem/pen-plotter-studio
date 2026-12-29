// Pen Plotter Studio: Generative art studio
/* =========================================================================
   8. GENERATIEVE KUNST STUDIO
   Elke generator levert paden in lokale mm-coördinaten binnen het kunstvlak
   (x 0..W, y 0..H, y omhoog). Daarna: rotatie, masker, vereenvoudiging,
   samenvoegen en kader, en tot slot verplaatsing naar de positie op het bed.
   ========================================================================= */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const ART_STORAGE_KEY = 'plotter_art_cfg_v1';

  /* ---------- Hulpfuncties ---------- */
  function makeNoise2D(seed) {
    const rng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
    const perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
    const GX = [1, -1, 1, -1, 1, -1, 0, 0], GY = [1, 1, -1, -1, 0, 0, 1, -1];
    const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
    const n2 = (x, y) => {
      const X = Math.floor(x), Y = Math.floor(y);
      const xf = x - X, yf = y - Y, xi = X & 255, yi = Y & 255;
      const g = (h, dx, dy) => GX[h & 7] * dx + GY[h & 7] * dy;
      const aa = perm[perm[xi] + yi], ab = perm[perm[xi] + yi + 1];
      const ba = perm[perm[xi + 1] + yi], bb = perm[perm[xi + 1] + yi + 1];
      const u = fade(xf), v = fade(yf);
      const x1 = g(aa, xf, yf) + u * (g(ba, xf - 1, yf) - g(aa, xf, yf));
      const x2 = g(ab, xf, yf - 1) + u * (g(bb, xf - 1, yf - 1) - g(ab, xf, yf - 1));
      return x1 + v * (x2 - x1);
    };
    const fbm = (x, y, oct = 1) => {
      let a = 1, f = 1, s = 0, n = 0;
      for (let i = 0; i < oct; i++) { s += a * n2(x * f + i * 17.3, y * f - i * 9.1); n += a; a *= 0.5; f *= 2; }
      return s / n;
    };
    return { n2, fbm };
  }

  function fitPaths(paths, W, H, pad = 0) {
    const b = getBounds(paths);
    if (b.w < 1e-9 && b.h < 1e-9) return paths;
    const sc = Math.min((W - 2 * pad) / Math.max(1e-9, b.w), (H - 2 * pad) / Math.max(1e-9, b.h));
    const ox = (W - b.w * sc) / 2 - b.minX * sc, oy = (H - b.h * sc) / 2 - b.minY * sc;
    return paths.map(p => p.map(q => ({ x: q.x * sc + ox, y: q.y * sc + oy })));
  }

  function circlePts(cx, cy, r, segs) {
    const n = segs || Math.max(12, Math.min(720, Math.ceil(TAU * r / 0.5)));
    const pts = [];
    for (let i = 0; i <= n; i++) { const a = (i / n) * TAU; pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }); }
    return pts;
  }

  function rotatePaths(paths, cx, cy, deg) {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return paths.map(p => p.map(q => { const dx = q.x - cx, dy = q.y - cy; return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c }; }));
  }

  function clipPathsToCircle(paths, cx, cy, R) {
    const out = [];
    const R2 = R * R;
    const inside = p => (p.x - cx) * (p.x - cx) + (p.y - cy) * (p.y - cy) <= R2;
    const hits = (a, b) => {
      const dx = b.x - a.x, dy = b.y - a.y, fx = a.x - cx, fy = a.y - cy;
      const A = dx * dx + dy * dy; if (A < 1e-12) return [];
      const B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - R2;
      const disc = B * B - 4 * A * C; if (disc < 0) return [];
      const sq = Math.sqrt(disc);
      return [(-B - sq) / (2 * A), (-B + sq) / (2 * A)].filter(t => t >= 0 && t <= 1);
    };
    const at = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    for (const path of paths) {
      let cur = inside(path[0]) ? [path[0]] : null;
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i], ia = inside(a), ib = inside(b);
        if (ia && ib) { if (!cur) cur = [a]; cur.push(b); continue; }
        const ts = hits(a, b);
        if (ia && !ib) {
          if (!cur) cur = [a];
          cur.push(at(a, b, ts.length ? Math.max(...ts) : 1));
          if (cur.length >= 2) out.push(cur);
          cur = null;
        } else if (!ia && ib) {
          cur = [at(a, b, ts.length ? Math.min(...ts) : 0), b];
        } else if (ts.length === 2) {
          out.push([at(a, b, ts[0]), at(a, b, ts[1])]);
        }
      }
      if (cur && cur.length >= 2) out.push(cur);
    }
    return out;
  }

  const rnd = (rng, lo, hi) => lo + rng() * (hi - lo);

  /* ---------- Generatoren ---------- */
  const LSYS = {
    hilbert:    { name: 'Hilbert',               axiom: 'A',         rules: { A: '+BF-AFA-FB+', B: '-AF+BFB+FA-' }, angle: 90, fwd: 'F', max: 8 },
    moore:      { name: 'Moore (gesloten)',      axiom: 'LFL+F+LFL', rules: { L: '-RF+LFL+FR-', R: '+LF-RFR-FL+' }, angle: 90, fwd: 'F', max: 7 },
    peano:      { name: 'Peano',                 axiom: 'X',         rules: { X: 'XFYFX+F+YFXFY-F-XFYFX', Y: 'YFXFY-F-XFYFX+F+YFXFY' }, angle: 90, fwd: 'F', max: 5 },
    gosper:     { name: 'Gosper (flowsnake)',    axiom: 'A',         rules: { A: 'A-B--B+A++AA+B-', B: '+A-BB--B-A++A+B' }, angle: 60, fwd: 'AB', max: 5 },
    koch:       { name: 'Koch-sneeuwvlok',       axiom: 'F--F--F',   rules: { F: 'F+F--F+F' }, angle: 60, fwd: 'F', max: 7 },
    sierpinski: { name: 'Sierpinski-pijlpunt',   axiom: 'A',         rules: { A: 'B-A-B', B: 'A+B+A' }, angle: 60, fwd: 'AB', max: 9 },
    dragon:     { name: 'Drakenkromme',          axiom: 'FX',        rules: { X: 'X+YF+', Y: '-FX-Y' }, angle: 90, fwd: 'F', max: 15 }
  };

  const GENERATORS = [
    /* ---- Velden & lijnen ---- */
    {
      id: 'flowfield', group: 'Velden & lijnen', name: 'Stroomveld',
      desc: 'Lijnen volgen een onzichtbaar stromingsveld (Perlin-ruis) en houden onderling een vaste afstand aan. Het klassieke plotterkunstwerk.',
      params: [
        { id: 'lines', label: 'Aantal startpunten', min: 50, max: 4000, step: 10, value: 900, rand: [300, 1800] },
        { id: 'sep', label: 'Lijnafstand', min: 0.6, max: 8, step: 0.1, value: 1.8, unit: 'mm', rand: [1.2, 3.5] },
        { id: 'len', label: 'Max. lijnlengte', min: 5, max: 400, step: 5, value: 140, unit: 'mm', rand: [40, 260] },
        { id: 'scale', label: 'Ruisschaal', min: 0.002, max: 0.06, step: 0.001, value: 0.012, rand: [0.005, 0.025] },
        { id: 'turns', label: 'Draaiing', min: 0.2, max: 4, step: 0.05, value: 1.2, rand: [0.5, 2.5] },
        { id: 'oct', label: 'Detail (octaven)', min: 1, max: 5, step: 1, value: 2 },
        { id: 'seeding', label: 'Startpunten', type: 'select', value: 'random', options: [['random', 'Willekeurig'], ['grid', 'Raster (gelijkmatig)']] }
      ],
      gen(P, { W, H, rng, noise }) {
        const sep = P.sep, stopD = sep * 0.7, step = Math.max(0.2, Math.min(1, sep * 0.4));
        const maxSteps = Math.ceil(P.len / step);
        const cell = sep, gw = Math.ceil(W / cell) + 2, gh = Math.ceil(H / cell) + 2;
        const grid = new Array(gw * gh);
        const ang = (x, y) => noise.fbm(x * P.scale, y * P.scale, P.oct) * TAU * P.turns;
        const isFree = (x, y, d) => {
          const cx = Math.floor(x / cell), cy = Math.floor(y / cell), d2 = d * d;
          for (let j = cy - 1; j <= cy + 1; j++) {
            if (j < 0 || j >= gh) continue;
            for (let i = cx - 1; i <= cx + 1; i++) {
              if (i < 0 || i >= gw) continue;
              const arr = grid[j * gw + i]; if (!arr) continue;
              for (let k = 0; k < arr.length; k += 2) {
                const dx = arr[k] - x, dy = arr[k + 1] - y;
                if (dx * dx + dy * dy < d2) return false;
              }
            }
          }
          return true;
        };
        const addPts = pts => { for (const p of pts) { const k = Math.floor(p.y / cell) * gw + Math.floor(p.x / cell); (grid[k] || (grid[k] = [])).push(p.x, p.y); } };
        const trace = (sx, sy, dir) => {
          const pts = []; let x = sx, y = sy;
          for (let i = 0; i < maxSteps; i++) {
            const a1 = ang(x, y);
            const mx = x + Math.cos(a1) * step * 0.5 * dir, my = y + Math.sin(a1) * step * 0.5 * dir;
            const a2 = ang(mx, my);
            const nx = x + Math.cos(a2) * step * dir, ny = y + Math.sin(a2) * step * dir;
            if (nx < 0 || ny < 0 || nx > W || ny > H || !isFree(nx, ny, stopD)) break;
            pts.push({ x: nx, y: ny }); x = nx; y = ny;
          }
          return pts;
        };
        const seeds = [];
        if (P.seeding === 'grid') {
          const g = Math.sqrt((W * H) / Math.max(1, P.lines));
          for (let y = g / 2; y < H; y += g) for (let x = g / 2; x < W; x += g) seeds.push([x + (rng() - 0.5) * g * 0.6, y + (rng() - 0.5) * g * 0.6]);
        } else {
          for (let i = 0; i < P.lines; i++) seeds.push([rng() * W, rng() * H]);
        }
        const out = [], minLen = Math.max(sep * 2, 1.5);
        for (const [sx, sy] of seeds) {
          if (sx < 0 || sy < 0 || sx > W || sy > H || !isFree(sx, sy, sep)) continue;
          const fw = trace(sx, sy, 1), bw = trace(sx, sy, -1);
          const line = bw.reverse().concat([{ x: sx, y: sy }], fw);
          if (line.length >= 2 && pathLength(line) >= minLen) { addPts(line); out.push(line); }
        }
        return out;
      }
    },
    {
      id: 'waves', group: 'Velden & lijnen', name: 'Interferentiegolven',
      desc: 'Evenwijdige lijnen die vervormen door golven uit een paar willekeurige bronnen, zoals rimpelingen in een vijver.',
      params: [
        { id: 'lines', label: 'Aantal lijnen', min: 10, max: 220, step: 1, value: 85, rand: [40, 140] },
        { id: 'sources', label: 'Golfbronnen', min: 1, max: 8, step: 1, value: 3, rand: [1, 5] },
        { id: 'amp', label: 'Amplitude', min: 0, max: 15, step: 0.1, value: 3.5, unit: 'mm', rand: [1.5, 6] },
        { id: 'wl', label: 'Golflengte', min: 2, max: 60, step: 0.5, value: 14, unit: 'mm', rand: [6, 30] },
        { id: 'decay', label: 'Uitdoving met afstand', min: 0, max: 1, step: 0.01, value: 0.4 },
        { id: 'dir', label: 'Richting', type: 'select', value: 'h', options: [['h', 'Horizontaal'], ['v', 'Verticaal']] }
      ],
      gen(P, { W, H, rng }) {
        const vert = P.dir === 'v';
        const LW = vert ? H : W, LH = vert ? W : H;
        const srcs = Array.from({ length: P.sources }, () => ({ x: rng() * LW, y: rng() * LH, ph: rng() * TAU, f: 0.8 + rng() * 0.4 }));
        const diag = Math.hypot(LW, LH), norm = 1 / Math.sqrt(P.sources);
        const out = [];
        for (let i = 0; i < P.lines; i++) {
          const y0 = (i + 0.5) * LH / P.lines, pts = [];
          for (let x = 0; x <= LW + 1e-9; x += 0.4) {
            let s = 0;
            for (const sr of srcs) {
              const d = Math.hypot(x - sr.x, y0 - sr.y);
              s += Math.sin(d / (P.wl * sr.f) * TAU + sr.ph) / (1 + P.decay * (d / diag) * 6);
            }
            pts.push({ x: Math.min(x, LW), y: y0 + P.amp * s * norm });
          }
          if (i % 2) pts.reverse();
          out.push(vert ? pts.map(p => ({ x: p.y, y: p.x })) : pts);
        }
        return out;
      }
    },
    {
      id: 'ridges', group: 'Velden & lijnen', name: 'Heuvelruggen',
      desc: 'Gestapelde lijnen met pieken, waarbij verborgen lijnen netjes wegvallen. Bekend van de Joy Division-albumhoes.',
      params: [
        { id: 'rows', label: 'Aantal rijen', min: 8, max: 150, step: 1, value: 60, rand: [35, 90] },
        { id: 'amp', label: 'Piekhoogte', min: 2, max: 80, step: 0.5, value: 22, unit: 'mm', rand: [12, 40] },
        { id: 'scale', label: 'Ruisschaal', min: 0.005, max: 0.15, step: 0.001, value: 0.045, rand: [0.025, 0.08] },
        { id: 'focus', label: 'Concentratie in midden', min: 0, max: 1, step: 0.01, value: 0.8 },
        { id: 'peak', label: 'Scherpte van pieken', min: 1, max: 5, step: 0.1, value: 2.2, rand: [1.4, 3.5] },
        { id: 'rowVar', label: 'Verschil per rij', min: 0.02, max: 1, step: 0.01, value: 0.18, rand: [0.08, 0.35] },
        { id: 'occlude', label: 'Verborgen lijnen weglaten', type: 'check', value: true }
      ],
      gen(P, { W, H, noise }) {
        const step = 0.4, n = Math.ceil(W / step) + 1;
        const hz = new Float32Array(n).fill(-1e9);
        const rows = Math.max(2, P.rows), amp = Math.min(P.amp, H * 0.9);
        const spacing = (H - amp) / (rows - 1);
        const out = [];
        for (let j = 0; j < rows; j++) {
          const base = j * spacing;
          let run = null;
          for (let i = 0; i < n; i++) {
            const x = Math.min(W, i * step);
            const env = 1 - P.focus + P.focus * Math.exp(-Math.pow((x - W / 2) / (W * 0.2), 2));
            let nv = (noise.fbm(x * P.scale, j * P.rowVar + 7.7, 3) + 1) / 2;
            nv = Math.pow(Math.max(0, Math.min(1, nv)), P.peak);
            const y = base + amp * env * nv * 1.6;
            const vis = !P.occlude || y >= hz[i] - 0.02;
            if (vis) { if (!run) run = []; run.push({ x, y: Math.min(H, y) }); }
            else if (run) { if (run.length >= 2) out.push(run); run = null; }
            if (y > hz[i]) hz[i] = y;
          }
          if (run && run.length >= 2) out.push(run);
        }
        return out;
      }
    },
    {
      id: 'topo', group: 'Velden & lijnen', name: 'Topografische kaart',
      desc: 'Hoogtelijnen van een verzonnen landschap of eiland, gemaakt uit gelaagde ruis.',
      params: [
        { id: 'levels', label: 'Aantal hoogtelijnen', min: 4, max: 80, step: 1, value: 22, rand: [14, 40] },
        { id: 'scale', label: 'Landschapsschaal', min: 0.004, max: 0.08, step: 0.001, value: 0.013, rand: [0.008, 0.03] },
        { id: 'oct', label: 'Ruwheid (octaven)', min: 1, max: 6, step: 1, value: 3 },
        { id: 'res', label: 'Resolutie', min: 0.3, max: 2, step: 0.05, value: 0.6, unit: 'mm' },
        { id: 'island', label: 'Eiland (randen lopen af)', type: 'check', value: true },
        { id: 'smooth', label: 'Lijnen vloeiend afronden', type: 'check', value: true }
      ],
      gen(P, { W, H, noise }) {
        let res = P.res;
        if ((W / res) * (H / res) > 500000) res = Math.sqrt((W * H) / 500000);
        const gw = Math.max(8, Math.ceil(W / res) + 1), gh = Math.max(8, Math.ceil(H / res) + 1);
        const mmX = W / (gw - 1), mmY = H / (gh - 1);
        const vals = new Float32Array(gw * gh);
        let lo = Infinity, hi = -Infinity;
        for (let j = 0; j < gh; j++) {
          for (let i = 0; i < gw; i++) {
            const x = i * mmX, y = j * mmY;
            let v = noise.fbm(x * P.scale, y * P.scale, P.oct);
            if (P.island) { const dx = x / W - 0.5, dy = y / H - 0.5; v = v * 0.9 + 0.35 - 2.2 * (dx * dx + dy * dy); }
            vals[j * gw + i] = v;
            if (v < lo) lo = v; if (v > hi) hi = v;
          }
        }
        const span = Math.max(1e-9, hi - lo);
        for (let k = 0; k < vals.length; k++) vals[k] = 255 * (1 - (vals[k] - lo) / span);
        const out = [];
        for (let k = 1; k <= P.levels; k++) {
          const chains = extractMarchingSquares(vals, gw, gh, (255 * k) / (P.levels + 1), { x: 0, y: 0, w: W, h: H }, mmX, mmY);
          for (let c of chains) {
            if (c.length < 2) continue;
            if (P.smooth && c.length >= 4) c = smoothPolyline(c, 1);
            out.push(c);
          }
        }
        return out;
      }
    },

    /* ---- Geometrie & slingers ---- */
    {
      id: 'spiro', group: 'Geometrie & slingers', name: 'Spirograaf', seedless: () => true,
      desc: 'Een tandwiel rolt binnen of buiten een grote ring: één lange doorlopende lijn. Met lagen krijg je mandala-achtige vormen.',
      params: [
        { id: 'type', label: 'Type', type: 'select', value: 'hypo', options: [['hypo', 'Binnen de ring (hypotrochoïde)'], ['epi', 'Buiten de ring (epitrochoïde)']] },
        { id: 'R', label: 'Grote ring (tanden)', min: 20, max: 160, step: 1, value: 96, rand: [60, 150] },
        { id: 'r', label: 'Klein wiel (tanden)', min: 3, max: 150, step: 1, value: 37, rand: [8, 90] },
        { id: 'd', label: 'Pengat (% van wiel)', min: 5, max: 200, step: 1, value: 70, rand: [40, 140] },
        { id: 'layers', label: 'Aantal lagen', min: 1, max: 16, step: 1, value: 1, rand: [1, 6] },
        { id: 'rot', label: 'Rotatie per laag', min: 0, max: 90, step: 0.5, value: 6, unit: '°' },
        { id: 'shrink', label: 'Pen-krimp per laag', min: 0, max: 0.9, step: 0.01, value: 0.15 }
      ],
      gen(P, { W, H }) {
        const gcd = (a, b) => (b ? gcd(b, a % b) : a);
        const R = Math.round(P.R);
        let r = Math.round(P.r);
        if (P.type === 'hypo' && r === R) r = R - 1;
        const turns = r / gcd(R, r);
        const k = P.type === 'epi' ? (R + r) / r : (R - r) / r;
        const base = P.type === 'epi' ? R + r : R - r;
        const steps = Math.min(90000, Math.max(1500, Math.round(turns * 900)));
        const out = [];
        for (let L = 0; L < P.layers; L++) {
          const d = r * (P.d / 100) * (1 - P.shrink * L / Math.max(1, P.layers));
          const rot = (L * P.rot * Math.PI) / 180, cr = Math.cos(rot), sr = Math.sin(rot);
          const pts = [];
          for (let i = 0; i <= steps; i++) {
            const t = (i / steps) * turns * TAU;
            const x = base * Math.cos(t) + (P.type === 'epi' ? -d : d) * Math.cos(k * t);
            const y = base * Math.sin(t) - d * Math.sin(k * t);
            pts.push({ x: x * cr - y * sr, y: x * sr + y * cr });
          }
          out.push(pts);
        }
        return fitPaths(out, W, H);
      }
    },
    {
      id: 'harmono', group: 'Geometrie & slingers', name: 'Harmonograaf',
      desc: 'Simuleert slingers die langzaam uitdempen, zoals de Victoriaanse tekenmachine. Kleine ontstemming geeft de mooiste bewegingen.',
      params: [
        { id: 'fx', label: 'Frequentie X', min: 1, max: 9, step: 1, value: 2, rand: [1, 5] },
        { id: 'fy', label: 'Frequentie Y', min: 1, max: 9, step: 1, value: 3, rand: [1, 5] },
        { id: 'detune', label: 'Ontstemming', min: 0, max: 0.06, step: 0.001, value: 0.01, rand: [0.002, 0.025] },
        { id: 'damp', label: 'Demping', min: 0, max: 0.03, step: 0.0005, value: 0.006, rand: [0.002, 0.012] },
        { id: 'dur', label: 'Duur', min: 20, max: 400, step: 5, value: 160, rand: [100, 260] },
        { id: 'mix', label: 'Tweede slinger', min: 0, max: 1, step: 0.01, value: 0.6 },
        { id: 'spin', label: 'Draaiend papier', min: 0, max: 0.05, step: 0.001, value: 0, rand: [0, 0.015] }
      ],
      gen(P, { W, H, rng }) {
        const j = () => 1 + (rng() * 2 - 1) * P.detune;
        const f1 = P.fx * j(), f2 = P.fy * j(), f3 = P.fy * j(), f4 = P.fx * j();
        const p1 = rng() * TAU, p2 = rng() * TAU, p3 = rng() * TAU, p4 = rng() * TAU;
        const dt = 0.012, n = Math.min(40000, Math.ceil(P.dur / dt));
        const pts = [];
        for (let i = 0; i <= n; i++) {
          const t = i * dt, e = Math.exp(-P.damp * t);
          let x = (Math.sin(f1 * t + p1) + P.mix * Math.sin(f2 * t + p2)) * e;
          let y = (Math.sin(f3 * t + p3) + P.mix * Math.sin(f4 * t + p4)) * e;
          if (P.spin) { const a = P.spin * t, c = Math.cos(a), s = Math.sin(a); const xx = x * c - y * s; y = x * s + y * c; x = xx; }
          pts.push({ x, y });
        }
        return fitPaths([pts], W, H);
      }
    },
    {
      id: 'rings', group: 'Geometrie & slingers', name: 'Vervormde ringen',
      desc: 'Concentrische ringen die door ruis golven en van binnen naar buiten langzaam van vorm veranderen.',
      params: [
        { id: 'rings', label: 'Aantal ringen', min: 5, max: 250, step: 1, value: 80, rand: [40, 120] },
        { id: 'dist', label: 'Vervorming', min: 0, max: 0.8, step: 0.01, value: 0.28, rand: [0.1, 0.5] },
        { id: 'ns', label: 'Golfschaal', min: 0.2, max: 5, step: 0.05, value: 1.3, rand: [0.6, 2.5] },
        { id: 'flow', label: 'Verloop tussen ringen', min: 0, max: 0.3, step: 0.005, value: 0.04, rand: [0.01, 0.08] },
        { id: 'inner', label: 'Binnenste ring', min: 0, max: 80, step: 1, value: 6, unit: '%' }
      ],
      gen(P, { W, H, noise }) {
        const cx = W / 2, cy = H / 2, Rmax = Math.min(W, H) / 2 / (1 + P.dist);
        const out = [];
        for (let k = 0; k < P.rings; k++) {
          const t = P.rings === 1 ? 1 : k / (P.rings - 1);
          const r = Rmax * (P.inner / 100 + (1 - P.inner / 100) * t);
          if (r < 0.3) continue;
          const segs = Math.max(48, Math.ceil((TAU * r * (1 + P.dist)) / 0.5)), pts = [];
          for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * TAU;
            const nv = noise.fbm(Math.cos(a) * P.ns + 50 + k * P.flow, Math.sin(a) * P.ns + 50 + k * P.flow, 2);
            const rr = r * (1 + P.dist * nv * 1.6);
            pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr });
          }
          out.push(pts);
        }
        return out;
      }
    },
    {
      id: 'moire', group: 'Geometrie & slingers', name: 'Moiré',
      desc: 'Twee bijna identieke lijnenpatronen over elkaar heen. De kleine verschuiving tovert golvende interferentiepatronen tevoorschijn.',
      params: [
        { id: 'type', label: 'Patroon', type: 'select', value: 'conc', options: [['conc', 'Concentrische cirkels'], ['lines', 'Evenwijdige lijnen'], ['radial', 'Stralen']] },
        { id: 'count', label: 'Dichtheid', min: 10, max: 200, step: 1, value: 70, rand: [40, 110] },
        { id: 'offset', label: 'Verschuiving', min: 0, max: 1, step: 0.01, value: 0.12, rand: [0.04, 0.3] }
      ],
      gen(P, { W, H, rng }) {
        const cx = W / 2, cy = H / 2, R = Math.hypot(W, H) / 2;
        const th = rng() * TAU;
        const c2 = { x: cx + Math.cos(th) * P.offset * W * 0.35, y: cy + Math.sin(th) * P.offset * H * 0.35 };
        const out = [];
        if (P.type === 'conc') {
          for (const c of [{ x: cx, y: cy }, c2]) {
            const Rc = Math.max(Math.hypot(c.x, c.y), Math.hypot(W - c.x, c.y), Math.hypot(c.x, H - c.y), Math.hypot(W - c.x, H - c.y));
            const gap = R / P.count;
            for (let r = gap; r <= Rc; r += gap) out.push(circlePts(c.x, c.y, r));
          }
        } else if (P.type === 'lines') {
          const a0 = rng() * Math.PI, spacing = (2 * R) / P.count;
          for (const a of [a0, a0 + P.offset * 0.35]) {
            const dx = Math.cos(a), dy = Math.sin(a), nx = -dy, ny = dx;
            let k = 0;
            for (let o = -R; o <= R; o += spacing, k++) {
              const A = { x: cx + nx * o - dx * R, y: cy + ny * o - dy * R }, B = { x: cx + nx * o + dx * R, y: cy + ny * o + dy * R };
              out.push(k % 2 ? [B, A] : [A, B]);
            }
          }
        } else {
          const n = P.count * 3;
          for (const c of [{ x: cx, y: cy }, c2]) {
            for (let i = 0; i < n; i++) {
              const a = (i / n) * TAU;
              out.push([{ x: c.x, y: c.y }, { x: c.x + Math.cos(a) * R * 1.6, y: c.y + Math.sin(a) * R * 1.6 }]);
            }
          }
        }
        return out;
      }
    },

    /* ---- Patronen & tegels ---- */
    {
      id: 'truchet', group: 'Patronen & tegels', name: 'Truchet-tegels',
      desc: 'Tegels die willekeurig gekanteld worden. De bogen sluiten precies op elkaar aan en vormen lange slingerende linten.',
      params: [
        { id: 'style', label: 'Tegelstijl', type: 'select', value: 'arcs', options: [['arcs', 'Kwartbogen (Smith)'], ['diag', 'Diagonalen (10 PRINT)']] },
        { id: 'cell', label: 'Tegelgrootte', min: 3, max: 40, step: 0.5, value: 11, unit: 'mm', rand: [6, 20] },
        { id: 'bands', label: 'Lijnen per band', min: 1, max: 7, step: 1, value: 3, rand: [1, 5], show: P => P.style === 'arcs' },
        { id: 'width', label: 'Bandbreedte', min: 0, max: 100, step: 1, value: 60, unit: '%', show: P => P.style === 'arcs' },
        { id: 'bias', label: 'Kans op kanteling', min: 0, max: 1, step: 0.01, value: 0.5 }
      ],
      gen(P, { W, H, rng }) {
        const s = P.cell, cols = Math.max(1, Math.floor(W / s)), rows = Math.max(1, Math.floor(H / s));
        const ox = (W - cols * s) / 2, oy = (H - rows * s) / 2;
        const out = [];
        const radii = [];
        if (P.style === 'arcs') {
          const L = P.bands, gap = L > 1 ? (s * 0.38 * (P.width / 100)) / (L - 1) : 0;
          for (let i = 0; i < L; i++) radii.push(s / 2 + (i - (L - 1) / 2) * gap);
        }
        const arc = (cx, cy, r, a0) => {
          const n = Math.max(6, Math.ceil((r * Math.PI / 2) / 0.6)), pts = [];
          for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * Math.PI / 2; pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }); }
          return pts;
        };
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const x0 = ox + c * s, y0 = oy + r * s, x1 = x0 + s, y1 = y0 + s;
            const flip = rng() < P.bias;
            if (P.style === 'diag') {
              out.push(flip ? [{ x: x0, y: y0 }, { x: x1, y: y1 }] : [{ x: x0, y: y1 }, { x: x1, y: y0 }]);
            } else {
              for (const rad of radii) {
                if (flip) { out.push(arc(x0, y0, rad, 0)); out.push(arc(x1, y1, rad, Math.PI)); }
                else { out.push(arc(x1, y0, rad, Math.PI / 2)); out.push(arc(x0, y1, rad, Math.PI * 1.5)); }
              }
            }
          }
        }
        return out;
      }
    },
    {
      id: 'maze', group: 'Patronen & tegels', name: 'Doolhof',
      desc: 'Een perfect doolhof (precies één route) met ingang linksboven en uitgang rechtsonder. Optioneel met de oplossing erin getekend.',
      params: [
        { id: 'cell', label: 'Gangbreedte', min: 2.5, max: 25, step: 0.5, value: 7, unit: 'mm', rand: [4, 12] },
        { id: 'straight', label: 'Rechte gangen', min: 0, max: 0.95, step: 0.01, value: 0.3 },
        { id: 'solution', label: 'Toon oplossing', type: 'check', value: false }
      ],
      gen(P, { W, H, rng }) {
        const cs = P.cell, cols = Math.max(2, Math.floor(W / cs)), rows = Math.max(2, Math.floor(H / cs));
        const ox = (W - cols * cs) / 2, oy = (H - rows * cs) / 2, N = rows * cols;
        const E = new Uint8Array(N).fill(1), S = new Uint8Array(N).fill(1), vis = new Uint8Array(N);
        const lastDir = new Int8Array(N).fill(-1);
        const DR = [0, 1, 0, -1], DC = [1, 0, -1, 0];
        const stack = [0]; vis[0] = 1;
        while (stack.length) {
          const cur = stack[stack.length - 1], r = (cur / cols) | 0, c = cur % cols;
          const opts = [];
          for (let d = 0; d < 4; d++) {
            const nr = r + DR[d], nc = c + DC[d];
            if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !vis[nr * cols + nc]) opts.push(d);
          }
          if (!opts.length) { stack.pop(); continue; }
          const ld = lastDir[cur];
          const d = (ld >= 0 && opts.includes(ld) && rng() < P.straight) ? ld : opts[Math.floor(rng() * opts.length)];
          if (d === 0) E[cur] = 0; else if (d === 1) S[cur] = 0; else if (d === 2) E[cur - 1] = 0; else S[cur - cols] = 0;
          const nxt = (r + DR[d]) * cols + (c + DC[d]);
          vis[nxt] = 1; lastDir[nxt] = d; stack.push(nxt);
        }
        const X = i => ox + i * cs, Y = j => H - oy - j * cs;
        const out = [];
        for (let j = 0; j <= rows; j++) {
          let start = -1;
          for (let c = 0; c <= cols; c++) {
            const wall = c < cols && (j === 0 ? c !== 0 : j === rows ? c !== cols - 1 : S[(j - 1) * cols + c] === 1);
            if (wall && start < 0) start = c;
            if (!wall && start >= 0) { out.push([{ x: X(start), y: Y(j) }, { x: X(c), y: Y(j) }]); start = -1; }
          }
        }
        for (let i = 0; i <= cols; i++) {
          let start = -1;
          for (let r = 0; r <= rows; r++) {
            const wall = r < rows && (i === 0 || i === cols || E[r * cols + i - 1] === 1);
            if (wall && start < 0) start = r;
            if (!wall && start >= 0) { out.push([{ x: X(i), y: Y(start) }, { x: X(i), y: Y(r) }]); start = -1; }
          }
        }
        if (P.solution) {
          const prev = new Int32Array(N).fill(-1), q = [0]; prev[0] = 0;
          for (let qi = 0; qi < q.length; qi++) {
            const cur = q[qi], r = (cur / cols) | 0, c = cur % cols;
            const nb = [];
            if (c < cols - 1 && !E[cur]) nb.push(cur + 1);
            if (c > 0 && !E[cur - 1]) nb.push(cur - 1);
            if (r < rows - 1 && !S[cur]) nb.push(cur + cols);
            if (r > 0 && !S[cur - cols]) nb.push(cur - cols);
            for (const n of nb) if (prev[n] < 0) { prev[n] = cur; q.push(n); }
          }
          const route = [];
          for (let cur = N - 1; ; cur = prev[cur]) { route.push(cur); if (cur === 0 || prev[cur] < 0) break; }
          route.reverse();
          const pts = [{ x: X(0.5), y: Y(0) + cs * 0.4 }];
          for (const cell of route) pts.push({ x: X((cell % cols) + 0.5), y: Y(((cell / cols) | 0) + 0.5) });
          pts.push({ x: X(cols - 0.5), y: Y(rows) - cs * 0.4 });
          out.push(simplifyPolyline(pts, 0.01));
        }
        return out;
      }
    },
    {
      id: 'schotter', group: 'Patronen & tegels', name: 'Schotter (Nees)',
      desc: 'Naar het beroemde plotterwerk van Georg Nees (1968): bovenaan perfecte orde, naar beneden toe steeds meer chaos.',
      params: [
        { id: 'cols', label: 'Kolommen', min: 4, max: 30, step: 1, value: 12, rand: [8, 18] },
        { id: 'rows', label: 'Rijen', min: 4, max: 50, step: 1, value: 22, rand: [12, 30] },
        { id: 'chaos', label: 'Chaos', min: 0, max: 2.5, step: 0.05, value: 1, rand: [0.6, 1.6] },
        { id: 'curve', label: 'Groei van chaos', min: 0.5, max: 3, step: 0.05, value: 1.3 },
        { id: 'shape', label: 'Vorm', type: 'select', value: 'square', options: [['square', 'Vierkanten'], ['circle', 'Cirkels'], ['tri', 'Driehoeken']] }
      ],
      gen(P, { W, H, rng }) {
        const s = Math.min(W / P.cols, H / P.rows), ox = (W - P.cols * s) / 2, oy = (H - P.rows * s) / 2;
        const out = [];
        for (let r = 0; r < P.rows; r++) {
          const dis = P.chaos * Math.pow(P.rows > 1 ? r / (P.rows - 1) : 0, P.curve);
          for (let c = 0; c < P.cols; c++) {
            const cx = ox + (c + 0.5) * s + (rng() * 2 - 1) * dis * s * 0.35;
            const cy = H - oy - (r + 0.5) * s + (rng() * 2 - 1) * dis * s * 0.35;
            const rot = (rng() * 2 - 1) * dis * Math.PI / 4;
            if (P.shape === 'circle') { out.push(circlePts(cx, cy, s * 0.45 * (1 - dis * 0.15 * rng()))); continue; }
            const n = P.shape === 'tri' ? 3 : 4, rad = P.shape === 'tri' ? s * 0.55 : s * Math.SQRT1_2 * 0.98;
            const a0 = P.shape === 'tri' ? Math.PI / 2 : Math.PI / 4;
            const pts = [];
            for (let k = 0; k <= n; k++) { const a = a0 + rot + (k / n) * TAU; pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad }); }
            out.push(pts);
          }
        }
        return out;
      }
    },
    {
      id: 'lsys', group: 'Patronen & tegels', name: 'Fractale curve', seedless: P => !(P.wobble > 0),
      desc: 'Ruimtevullende en zelfgelijkende curves (L-systemen) zoals Hilbert, Gosper en de drakenkromme. Vaak één enkele doorlopende lijn.',
      params: [
        { id: 'curve', label: 'Curve', type: 'select', value: 'hilbert', options: Object.entries(LSYS).map(([k, v]) => [k, v.name]) },
        { id: 'order', label: 'Diepte (orde)', min: 1, max: 15, step: 1, value: 5, rand: [3, 6] },
        { id: 'wobble', label: 'Organische vervorming', min: 0, max: 1, step: 0.01, value: 0, rand: [0, 0.5] },
        { id: 'round', label: 'Hoeken afronden', type: 'check', value: false }
      ],
      gen(P, { W, H, noise }) {
        const L = LSYS[P.curve] || LSYS.hilbert;
        const order = Math.min(L.max, Math.max(1, Math.round(P.order)));
        let str = L.axiom;
        for (let i = 0; i < order; i++) {
          let nxt = '';
          for (const ch of str) nxt += (L.rules[ch] !== undefined ? L.rules[ch] : ch);
          str = nxt;
        }
        const turn = L.angle * Math.PI / 180;
        let x = 0, y = 0, a = 0;
        let pts = [{ x, y }];
        for (const ch of str) {
          if (L.fwd.includes(ch)) { x += Math.cos(a); y += Math.sin(a); pts.push({ x, y }); }
          else if (ch === '+') a += turn;
          else if (ch === '-') a -= turn;
        }
        pts = simplifyPolyline(pts, 1e-6);
        if (P.wobble > 0) {
          const b = getBounds([pts]), sc = 4 / Math.max(1, b.w, b.h) * Math.sqrt(pts.length);
          pts = pts.map(p => ({ x: p.x + P.wobble * 0.45 * noise.n2(p.x * sc * 0.3, p.y * sc * 0.3), y: p.y + P.wobble * 0.45 * noise.n2(p.x * sc * 0.3 + 31, p.y * sc * 0.3 - 17) }));
        }
        if (P.round) pts = smoothPolyline(pts, 2);
        return fitPaths([pts], W, H);
      }
    },

    /* ---- Natuur & groei ---- */
    {
      id: 'tree', group: 'Natuur & groei', name: 'Fractale boom',
      desc: 'Een boom die zich steeds opnieuw vertakt, met toeval in hoek en lengte. Takken worden zoveel mogelijk in één pennenstreek getekend.',
      params: [
        { id: 'depth', label: 'Vertakkingsdiepte', min: 2, max: 14, step: 1, value: 10, rand: [7, 11] },
        { id: 'angle', label: 'Takhoek', min: 5, max: 70, step: 0.5, value: 22, unit: '°', rand: [14, 38] },
        { id: 'ratio', label: 'Lengte per tak', min: 0.5, max: 0.88, step: 0.01, value: 0.74, rand: [0.66, 0.8] },
        { id: 'rand', label: 'Toeval', min: 0, max: 1, step: 0.01, value: 0.3, rand: [0.1, 0.6] },
        { id: 'branches', label: 'Takken per knoop', min: 2, max: 4, step: 1, value: 2 },
        { id: 'bend', label: 'Wind', min: -20, max: 20, step: 0.5, value: 0, unit: '°', rand: [-6, 6] },
        { id: 'leaves', label: 'Blaadjes aan de uiteinden', type: 'check', value: false }
      ],
      gen(P, { W, H, rng }) {
        const maxDepth = Math.min(P.depth, Math.floor(Math.log(60000) / Math.log(P.branches)));
        const spread = P.angle * Math.PI / 180, bend = P.bend * Math.PI / 180;
        const paths = [], leaves = [];
        const grow = (x, y, a, len, depth, path) => {
          const aa = a + (rng() * 2 - 1) * P.rand * spread * 0.6 + bend;
          const ll = len * (1 + (rng() * 2 - 1) * P.rand * 0.35);
          const nx = x + Math.cos(aa) * ll, ny = y + Math.sin(aa) * ll;
          path.push({ x: nx, y: ny });
          if (depth <= 0) { if (P.leaves) leaves.push(circlePts(nx, ny, ll * 0.5, 10)); return; }
          const nb = P.branches;
          for (let b = 0; b < nb; b++) {
            if (b > 0 && P.rand > 0 && depth < maxDepth - 1 && rng() < P.rand * 0.12) continue;
            const off = (b / (nb - 1) - 0.5) * 2 * spread;
            const child = b === 0 ? path : [{ x: nx, y: ny }];
            if (b > 0) paths.push(child);
            grow(nx, ny, aa + off, ll * P.ratio, depth - 1, child);
          }
        };
        const root = [{ x: 0, y: 0 }];
        paths.push(root);
        grow(0, 0, Math.PI / 2, 1, maxDepth, root);
        return fitPaths(paths.concat(leaves).filter(p => p.length >= 2), W, H);
      }
    },
    {
      id: 'phyllo', group: 'Natuur & groei', name: 'Fyllotaxis',
      desc: 'Het patroon van zonnebloempitten: elk punt draait de gulden hoek (137,5°) verder. Verander de hoek een fractie voor heel andere patronen.',
      params: [
        { id: 'count', label: 'Aantal punten', min: 50, max: 3000, step: 10, value: 900, rand: [400, 1600] },
        { id: 'angle', label: 'Draaihoek', min: 136.5, max: 138.5, step: 0.001, value: 137.508, unit: '°', rand: [137.3, 137.7] },
        { id: 'dot', label: 'Stipgrootte', min: 0.2, max: 5, step: 0.1, value: 1.4, unit: 'mm', rand: [0.8, 2.4] },
        { id: 'grow', label: 'Groei naar buiten', min: 0, max: 1, step: 0.01, value: 0.6 },
        { id: 'shape', label: 'Weergave', type: 'select', value: 'dots', options: [['dots', 'Cirkeltjes'], ['arms', 'Spiraalarmen'], ['cross', 'Kruisjes']] },
        { id: 'fib', label: 'Armen (Fibonacci)', type: 'select', value: '21', options: [['8', '8'], ['13', '13'], ['21', '21'], ['34', '34'], ['55', '55']], show: P => P.shape === 'arms' }
      ],
      gen(P, { W, H }) {
        const n = Math.round(P.count), ga = P.angle * Math.PI / 180;
        const maxDot = P.dot * (1 + P.grow);
        const Rm = Math.max(1, Math.min(W, H) / 2 - maxDot / 2), c = Rm / Math.sqrt(n);
        const cx = W / 2, cy = H / 2, pts = [];
        for (let i = 1; i <= n; i++) { const r = c * Math.sqrt(i), t = i * ga; pts.push({ x: cx + Math.cos(t) * r, y: cy + Math.sin(t) * r, f: Math.sqrt(i / n) }); }
        const out = [];
        if (P.shape === 'arms') {
          const F = parseInt(P.fib, 10) || 21;
          for (let s = 0; s < F; s++) { const arm = []; for (let i = s; i < pts.length; i += F) arm.push({ x: pts[i].x, y: pts[i].y }); if (arm.length >= 2) out.push(arm); }
        } else {
          for (const p of pts) {
            const size = P.dot * ((1 - P.grow) + P.grow * 2 * p.f) / 2;
            if (P.shape === 'cross') {
              out.push([{ x: p.x - size, y: p.y - size }, { x: p.x + size, y: p.y + size }]);
              out.push([{ x: p.x - size, y: p.y + size }, { x: p.x + size, y: p.y - size }]);
            } else out.push(circlePts(p.x, p.y, Math.max(0.1, size), Math.max(8, Math.ceil(TAU * size / 0.35))));
          }
        }
        return out;
      }
    },
    {
      id: 'pack', group: 'Natuur & groei', name: 'Cirkelpakking',
      desc: 'Cirkels die elkaar nét niet raken en de ruimte vullen, van groot naar klein. Vul ze met ringen of een spiraal voor meer textuur.',
      params: [
        { id: 'count', label: 'Max. aantal cirkels', min: 20, max: 2500, step: 10, value: 500, rand: [150, 900] },
        { id: 'rMin', label: 'Kleinste straal', min: 0.4, max: 10, step: 0.1, value: 1, unit: 'mm' },
        { id: 'rMax', label: 'Grootste straal', min: 2, max: 70, step: 0.5, value: 26, unit: 'mm', rand: [10, 40] },
        { id: 'pad', label: 'Tussenruimte', min: 0, max: 4, step: 0.1, value: 0.8, unit: 'mm' },
        { id: 'fill', label: 'Opvulling', type: 'select', value: 'single', options: [['single', 'Alleen omtrek'], ['conc', 'Concentrische ringen'], ['spiral', 'Spiraal']] },
        { id: 'gap', label: 'Ringafstand', min: 0.4, max: 5, step: 0.1, value: 1.3, unit: 'mm', show: P => P.fill !== 'single' }
      ],
      gen(P, { W, H, rng, mask }) {
        const rMax = Math.max(P.rMin, P.rMax), cell = 2 * rMax + P.pad + 1e-6;
        const gw = Math.ceil(W / cell) + 1, gh = Math.ceil(H / cell) + 1, grid = new Array(gw * gh);
        const circ = mask === 'circle', ccx = W / 2, ccy = H / 2, CR = Math.min(W, H) / 2;
        const circles = [];
        const tries = P.count * 40;
        for (let t = 0; t < tries && circles.length < P.count; t++) {
          const x = rng() * W, y = rng() * H;
          let r = circ ? CR - Math.hypot(x - ccx, y - ccy) : Math.min(x, W - x, y, H - y);
          r = Math.min(r, rMax);
          if (r < P.rMin) continue;
          const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
          for (let j = gy - 1; j <= gy + 1 && r >= P.rMin; j++) {
            if (j < 0 || j >= gh) continue;
            for (let i = gx - 1; i <= gx + 1; i++) {
              if (i < 0 || i >= gw) continue;
              const arr = grid[j * gw + i]; if (!arr) continue;
              for (const o of arr) { const d = Math.hypot(x - o.x, y - o.y) - o.r - P.pad; if (d < r) r = d; }
            }
          }
          if (r < P.rMin) continue;
          const c = { x, y, r };
          circles.push(c);
          (grid[gy * gw + gx] || (grid[gy * gw + gx] = [])).push(c);
        }
        const out = [];
        for (const c of circles) {
          if (P.fill === 'spiral' && c.r > P.gap * 1.5) {
            const pts = [], turnsMax = c.r / P.gap, a0 = rng() * TAU;
            for (let th = 0; th <= turnsMax * TAU; ) {
              const rr = (th / TAU) * P.gap;
              pts.push({ x: c.x + Math.cos(th + a0) * rr, y: c.y + Math.sin(th + a0) * rr });
              th += Math.min(0.5, 0.5 / Math.max(0.3, rr));
            }
            out.push(pts);
            out.push(circlePts(c.x, c.y, c.r));
          } else if (P.fill === 'conc') {
            for (let rr = c.r; rr > 0.3; rr -= P.gap) out.push(circlePts(c.x, c.y, rr));
          } else out.push(circlePts(c.x, c.y, c.r));
        }
        return out;
      }
    }
  ];
  const GEN_MAP = Object.fromEntries(GENERATORS.map(g => [g.id, g]));

  /* ---------- State ---------- */
  const artState = {
    open: false,
    gen: 'flowfield',
    params: {},
    seed: 1234,
    box: { x: 15, y: 15, w: 180, h: 180 },
    mask: 'rect', frame: 'none', rotation: 0, simplify: 0.03, join: true,
    localPaths: [], paths: [],
    padL: 38, padR: 18, padT: 26, padB: 32, pxPerMm: 2.3,
    drag: null, thumbToken: 0, thumbSeeds: [], regenTimer: null, statsTimer: null, saveTimer: null
  };

  const $ = id => document.getElementById(id);
  const cvs = $('artPreviewCanvas');
  const cctx = cvs.getContext('2d');
  const stage = $('artCanvasStage');

  function defaultsFor(def) { const o = {}; for (const p of def.params) o[p.id] = p.value; return o; }
  function paramsFor(id) {
    const def = GEN_MAP[id];
    if (!artState.params[id]) artState.params[id] = defaultsFor(def);
    const cur = artState.params[id];
    for (const p of def.params) if (cur[p.id] === undefined) cur[p.id] = p.value;
    return cur;
  }

  function loadArtCfg() {
    try {
      const raw = localStorage.getItem(ART_STORAGE_KEY);
      if (!raw) return;
      const c = JSON.parse(raw);
      if (c && typeof c === 'object') {
        if (GEN_MAP[c.gen]) artState.gen = c.gen;
        if (c.params && typeof c.params === 'object') artState.params = c.params;
        if (Number.isFinite(c.seed)) artState.seed = c.seed;
        if (c.box && Number.isFinite(c.box.w)) artState.box = c.box;
        for (const k of ['mask', 'frame', 'rotation', 'simplify', 'join']) if (c[k] !== undefined) artState[k] = c[k];
      }
    } catch {}
  }
  function saveArtCfg() {
    clearTimeout(artState.saveTimer);
    artState.saveTimer = setTimeout(() => {
      try {
        const { gen, params, seed, box, mask, frame, rotation, simplify, join } = artState;
        localStorage.setItem(ART_STORAGE_KEY, JSON.stringify({ gen, params, seed, box, mask, frame, rotation, simplify, join }));
      } catch {}
    }, 300);
  }

  /* ---------- Genereren + nabewerking ---------- */
  function finishPaths(raw, W, H) {
    let out = raw.filter(p => p && p.length >= 2);
    if (artState.rotation) out = rotatePaths(out, W / 2, H / 2, artState.rotation);
    if (artState.mask === 'rect') {
      const clipped = [];
      for (const p of out) for (const piece of clipPolylineToRect(p, 0, 0, W, H)) if (piece.length >= 2) clipped.push(piece);
      out = clipped;
    } else if (artState.mask === 'circle') {
      out = clipPathsToCircle(out, W / 2, H / 2, Math.min(W, H) / 2);
    }
    if (artState.simplify > 0) out = out.map(p => simplifyPolyline(p, artState.simplify));
    out = out.filter(p => p.length >= 2 && pathLength(p) >= 0.15);
    if (artState.join && out.length > 1) out = joinPaths(out, 0.06);
    if (artState.frame !== 'none') {
      const insets = artState.frame === 'double' ? [0, 1.6] : [0];
      for (const g of insets) {
        if (artState.mask === 'circle') out.push(circlePts(W / 2, H / 2, Math.min(W, H) / 2 - g));
        else out.push([{ x: g, y: g }, { x: W - g, y: g }, { x: W - g, y: H - g }, { x: g, y: H - g }, { x: g, y: g }]);
      }
    }
    return out;
  }

  function generateLocal(genId, seed, W, H, override) {
    const def = GEN_MAP[genId];
    const P = override || paramsFor(genId);
    const ctx = { W, H, rng: mulberry32((seed * 2654435761) >>> 0), noise: makeNoise2D(seed), mask: artState.mask };
    return finishPaths(def.gen(P, ctx) || [], W, H);
  }

  function translateLocal() {
    const b = artState.box;
    artState.paths = artState.localPaths.map(p => p.map(q => ({ x: q.x + b.x, y: q.y + b.y })));
  }

  function regenerate() {
    clearTimeout(artState.regenTimer);
    const t0 = performance.now();
    try {
      artState.localPaths = generateLocal(artState.gen, artState.seed, artState.box.w, artState.box.h);
    } catch (err) {
      console.error(err);
      artState.localPaths = [];
      showToast('Generator gaf een fout: ' + (err && err.message ? err.message : err));
    }
    const ms = Math.round(performance.now() - t0);
    translateLocal();
    $('artGenTimeBadge').textContent = `${GEN_MAP[artState.gen].name} · seed ${artState.seed} · ${ms} ms`;
    renderArtCanvas();
    scheduleStats();
    saveArtCfg();
  }
  function scheduleRegen(ms = 70) { clearTimeout(artState.regenTimer); artState.regenTimer = setTimeout(regenerate, ms); }

  function scheduleStats() { clearTimeout(artState.statsTimer); artState.statsTimer = setTimeout(updateStats, 180); }
  function updateStats() {
    const s = getSettings();
    const paths = artState.paths;
    let draw = 0, pts = 0;
    for (const p of paths) { draw += pathLength(p); pts += p.length; }
    let travel = 0;
    if (paths.length) {
      const ordered = optimizePaths(paths, { x: 0, y: 0 });
      let cur = { x: 0, y: 0 };
      for (const p of ordered) { travel += dist(cur, p[0]); cur = p[p.length - 1]; }
    }
    const min = draw / s.drawF + travel / s.travelF + (paths.length * 2 * s.delay) / 60000;
    const sec = Math.round(min * 60), h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), ss = String(sec % 60).padStart(2, '0');
    $('artStatPaths').textContent = paths.length.toLocaleString(PlotterLang.current);
    $('artStatDraw').textContent = `${(draw / 1000).toFixed(2)} m`;
    $('artStatTravel').textContent = `${(travel / 1000).toFixed(2)} m`;
    $('artStatTime').textContent = h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
    const warn = $('artStatWarn');
    const msgs = [];
    if (pts > 250000) msgs.push(`Erg veel punten (${pts.toLocaleString(PlotterLang.current)}): verhoog de vereenvoudiging of verlaag de dichtheid.`);
    if (paths.length > 6000) msgs.push(`${paths.length.toLocaleString(PlotterLang.current)} pen-liften: elke lift kost ${2 * s.delay} ms servotijd.`);
    warn.textContent = msgs.map(tr).join(' ');
    warn.classList.toggle('hidden', !msgs.length);
  }

  /* ---------- Parameter-UI ---------- */
  function fmtParam(p, v) {
    if (p.type) return '';
    const dec = p.step >= 1 ? 0 : Math.min(4, Math.max(1, Math.ceil(-Math.log10(p.step))));
    return `${Number(v).toFixed(dec)}${p.unit ? (p.unit === '°' || p.unit === '%' ? p.unit : ' ' + p.unit) : ''}`;
  }

  function buildGenGrid() {
    const grid = $('artGenGrid');
    grid.innerHTML = '';
    let lastGroup = null;
    for (const g of GENERATORS) {
      if (g.group !== lastGroup) {
        const h = document.createElement('div'); h.className = 'art-group'; h.textContent = g.group; grid.appendChild(h);
        lastGroup = g.group;
      }
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = g.name; b.dataset.gen = g.id;
      b.addEventListener('click', () => selectGenerator(g.id));
      grid.appendChild(b);
    }
  }

  function buildParamControls() {
    const def = GEN_MAP[artState.gen];
    const P = paramsFor(artState.gen);
    const wrap = $('artParams');
    wrap.innerHTML = '';
    for (const p of def.params) {
      let el;
      if (p.type === 'check') {
        el = document.createElement('label');
        el.className = 'checkbox-row';
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!P[p.id];
        cb.addEventListener('change', () => { P[p.id] = cb.checked; updateParamVisibility(); scheduleRegen(20); });
        el.appendChild(cb); el.appendChild(document.createTextNode(' ' + p.label));
      } else {
        el = document.createElement('div');
        el.className = 'field';
        const lab = document.createElement('label');
        lab.textContent = p.label + ' ';
        el.appendChild(lab);
        if (p.type === 'select') {
          const sel = document.createElement('select');
          for (const [v, t] of p.options) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
          sel.value = P[p.id];
          sel.addEventListener('change', () => { P[p.id] = sel.value; updateParamVisibility(); scheduleRegen(20); });
          el.appendChild(sel);
        } else {
          const val = document.createElement('span'); val.className = 'val'; val.textContent = fmtParam(p, P[p.id]);
          lab.appendChild(val);
          const rg = document.createElement('input');
          rg.type = 'range'; rg.min = p.min; rg.max = p.max; rg.step = p.step; rg.value = P[p.id];
          rg.addEventListener('input', () => { P[p.id] = parseFloat(rg.value); val.textContent = fmtParam(p, P[p.id]); scheduleRegen(); });
          el.appendChild(rg);
        }
      }
      el.dataset.param = p.id;
      wrap.appendChild(el);
    }
    updateParamVisibility();
  }

  function updateParamVisibility() {
    const def = GEN_MAP[artState.gen], P = paramsFor(artState.gen);
    for (const p of def.params) {
      const el = $('artParams').querySelector(`[data-param="${p.id}"]`);
      if (el) el.classList.toggle('hidden', !!(p.show && !p.show(P)));
    }
  }

  function selectGenerator(id) {
    if (!GEN_MAP[id]) return;
    artState.gen = id;
    document.querySelectorAll('#artGenGrid button').forEach(b => b.classList.toggle('active', b.dataset.gen === id));
    $('artGenDesc').textContent = GEN_MAP[id].desc;
    buildParamControls();
    regenerate();
    newVariations();
  }

  function setSeed(v) {
    artState.seed = Math.max(0, Math.min(999999, Math.round(Number(v) || 0)));
    $('artSeed').value = artState.seed;
    regenerate();
  }

  function randomParamSet(def, base, rng) {
    const P = { ...base };
    for (const p of def.params) {
      if (p.type === 'select') { if (!p.fixed) P[p.id] = p.options[Math.floor(rng() * p.options.length)][0]; }
      else if (p.type === 'check') { /* laat schakelaars staan */ }
      else {
        const [lo, hi] = p.rand || [p.min, p.max];
        const v = lo + rng() * (hi - lo);
        P[p.id] = Math.max(p.min, Math.min(p.max, Math.round(v / p.step) * p.step));
        P[p.id] = Number(P[p.id].toFixed(6));
      }
    }
    return P;
  }

  function randomizeParams() {
    const def = GEN_MAP[artState.gen];
    const rng = mulberry32((Math.random() * 4294967296) >>> 0);
    artState.params[artState.gen] = randomParamSet(def, paramsFor(artState.gen), rng);
    buildParamControls();
    artState.seed = Math.floor(rng() * 999999);
    $('artSeed').value = artState.seed;
    regenerate();
    newVariations();
  }

  /* ---------- Variaties (thumbnails) ---------- */
  function newVariations() {
    const def = GEN_MAP[artState.gen], base = paramsFor(artState.gen);
    const seedless = def.seedless && def.seedless(base);
    const rng = mulberry32((Math.random() * 4294967296) >>> 0);
    artState.thumbSeeds = Array.from({ length: 6 }, (_, i) => seedless
      ? { seed: artState.seed, params: randomParamSet(def, base, rng), label: `variant ${i + 1}` }
      : { seed: Math.floor(Math.random() * 999999), params: null });
    renderVariations();
  }
  function renderVariations() {
    const grid = $('artThumbGrid');
    grid.innerHTML = '';
    const token = ++artState.thumbToken;
    const W = artState.box.w, H = artState.box.h;
    const items = artState.thumbSeeds.map(({ seed, params, label }) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'art-thumb';
      b.title = params ? 'Deze instellingen overnemen' : `Seed ${seed} overnemen`;
      const c = document.createElement('canvas'); c.width = 160; c.height = 160;
      const lbl = document.createElement('span'); lbl.textContent = label || `seed ${seed}`;
      b.appendChild(c); b.appendChild(lbl);
      b.addEventListener('click', () => {
        if (params) { artState.params[artState.gen] = { ...params }; buildParamControls(); regenerate(); newVariations(); }
        else setSeed(seed);
      });
      grid.appendChild(b);
      const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 160, 160);
      g.fillStyle = '#94a3b8'; g.font = '11px sans-serif'; g.textAlign = 'center'; g.fillText(tr('bezig…'), 80, 84);
      return { seed, params, c };
    });
    let i = 0;
    const next = () => {
      if (token !== artState.thumbToken || i >= items.length) return;
      const { seed, params, c } = items[i++];
      let paths = [];
      try { paths = generateLocal(artState.gen, seed, W, H, params); } catch (e) { console.warn(e); }
      drawThumb(c, paths, W, H);
      setTimeout(next, 0);
    };
    setTimeout(next, 30);
  }
  function drawThumb(c, paths, W, H) {
    const g = c.getContext('2d'), S = c.width, pad = 8;
    const sc = Math.min((S - pad * 2) / W, (S - pad * 2) / H);
    const ox = (S - W * sc) / 2, oy = (S - H * sc) / 2;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#1e3a8a'; g.lineWidth = 0.7; g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath();
    for (const p of paths) {
      g.moveTo(ox + p[0].x * sc, oy + (H - p[0].y) * sc);
      for (let k = 1; k < p.length; k++) g.lineTo(ox + p[k].x * sc, oy + (H - p[k].y) * sc);
    }
    g.stroke();
  }

  /* ---------- Bed-voorbeeld ---------- */
  function mm2px(x, y, bed) { return { x: artState.padL + x * artState.pxPerMm, y: artState.padT + (bed.bedY - y) * artState.pxPerMm }; }
  function px2mm(x, y, bed) { return { x: (x - artState.padL) / artState.pxPerMm, y: bed.bedY - (y - artState.padT) / artState.pxPerMm }; }

  function resizeArtCanvas() {
    if (!artState.open) return;
    const bed = getSettings();
    const availW = Math.max(280, stage.clientWidth - 20);
    const availH = Math.min(window.innerHeight * 0.58, 560);
    artState.pxPerMm = Math.max(0.8, Math.min((availW - artState.padL - artState.padR) / bed.bedX, (availH - artState.padT - artState.padB) / bed.bedY));
    const cssW = Math.round(bed.bedX * artState.pxPerMm + artState.padL + artState.padR);
    const cssH = Math.round(bed.bedY * artState.pxPerMm + artState.padT + artState.padB);
    const dpr = window.devicePixelRatio || 1;
    cvs.style.width = cssW + 'px'; cvs.style.height = cssH + 'px';
    cvs.width = Math.round(cssW * dpr); cvs.height = Math.round(cssH * dpr);
    cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderArtCanvas();
  }

  function renderArtCanvas() {
    if (!artState.open) return;
    const bed = getSettings(), k = artState.pxPerMm;
    const bw = bed.bedX * k, bh = bed.bedY * k;
    cctx.clearRect(0, 0, bw + artState.padL + artState.padR, bh + artState.padT + artState.padB);
    cctx.fillStyle = '#ffffff'; cctx.fillRect(artState.padL, artState.padT, bw, bh);
    cctx.lineWidth = 1;
    for (let x = 0; x <= bed.bedX; x += 10) {
      const px = mm2px(x, 0, bed).x;
      cctx.strokeStyle = x % 50 === 0 ? '#dbe2ee' : '#eef2f7';
      cctx.beginPath(); cctx.moveTo(px, artState.padT); cctx.lineTo(px, artState.padT + bh); cctx.stroke();
      if (x % 20 === 0 || x === bed.bedX) { cctx.fillStyle = '#94a0b8'; cctx.font = '10px monospace'; cctx.textAlign = 'center'; cctx.fillText(x, px, artState.padT + bh + 14); }
    }
    for (let y = 0; y <= bed.bedY; y += 10) {
      const py = mm2px(0, y, bed).y;
      cctx.strokeStyle = y % 50 === 0 ? '#dbe2ee' : '#eef2f7';
      cctx.beginPath(); cctx.moveTo(artState.padL, py); cctx.lineTo(artState.padL + bw, py); cctx.stroke();
      if (y % 20 === 0 || y === bed.bedY) { cctx.fillStyle = '#94a0b8'; cctx.font = '10px monospace'; cctx.textAlign = 'right'; cctx.fillText(y, artState.padL - 6, py + 3); }
    }
    cctx.strokeStyle = '#64748b'; cctx.lineWidth = 1.5; cctx.strokeRect(artState.padL, artState.padT, bw, bh);

    // al geplaatste objecten op het bed (licht, ter oriëntatie bij stapelen)
    if (state.finalPaths.length) {
      cctx.save();
      cctx.strokeStyle = 'rgba(100, 116, 139, 0.35)'; cctx.lineWidth = 0.8;
      cctx.beginPath();
      for (const p of state.finalPaths) {
        const a = mm2px(p[0].x, p[0].y, bed); cctx.moveTo(a.x, a.y);
        for (let i = 1; i < p.length; i++) { const q = mm2px(p[i].x, p[i].y, bed); cctx.lineTo(q.x, q.y); }
      }
      cctx.stroke(); cctx.restore();
    }

    cctx.save();
    cctx.beginPath(); cctx.rect(artState.padL, artState.padT, bw, bh); cctx.clip();
    cctx.strokeStyle = '#1e3a8a'; cctx.lineWidth = 1.1; cctx.lineCap = 'round'; cctx.lineJoin = 'round';
    cctx.beginPath();
    for (const p of artState.paths) {
      const a = mm2px(p[0].x, p[0].y, bed); cctx.moveTo(a.x, a.y);
      for (let i = 1; i < p.length; i++) { const q = mm2px(p[i].x, p[i].y, bed); cctx.lineTo(q.x, q.y); }
    }
    cctx.stroke();
    cctx.restore();

    // kunstvlak-kader
    const b = artState.box, tl = mm2px(b.x, b.y + b.h, bed);
    cctx.save();
    cctx.strokeStyle = '#a855f7'; cctx.lineWidth = 1.5; cctx.setLineDash([5, 3]);
    cctx.strokeRect(tl.x, tl.y, b.w * k, b.h * k);
    if (artState.mask === 'circle') {
      const c = mm2px(b.x + b.w / 2, b.y + b.h / 2, bed);
      cctx.beginPath(); cctx.arc(c.x, c.y, Math.min(b.w, b.h) / 2 * k, 0, TAU); cctx.stroke();
    }
    cctx.setLineDash([]);
    const label = `${b.w.toFixed(1)} × ${b.h.toFixed(1)} mm (X:${b.x.toFixed(1)} Y:${b.y.toFixed(1)})`;
    cctx.font = 'bold 10px monospace';
    const tw = cctx.measureText(label).width + 12;
    const lx = Math.max(artState.padL, Math.min(artState.padL + bw - tw, tl.x + (b.w * k) / 2 - tw / 2));
    const ly = Math.max(artState.padT + 4, tl.y - 22);
    cctx.fillStyle = '#1e293b'; cctx.fillRect(lx, ly, tw, 18);
    cctx.fillStyle = '#e9d5ff'; cctx.textAlign = 'center'; cctx.fillText(label, lx + tw / 2, ly + 12);
    cctx.restore();

    const o = mm2px(0, 0, bed);
    cctx.fillStyle = '#3b82f6'; cctx.beginPath(); cctx.arc(o.x, o.y, 4.5, 0, TAU); cctx.fill();
    cctx.fillStyle = '#60a5fa'; cctx.font = 'bold 10px sans-serif'; cctx.textAlign = 'left';
    cctx.fillText('ORIGIN (X0, Y0)', artState.padL + 6, artState.padT + bh + 26);
  }

  function syncBoxInputs() {
    const b = artState.box;
    $('artW').value = Number(b.w.toFixed(1)); $('artH').value = Number(b.h.toFixed(1));
    $('artX').value = Number(b.x.toFixed(1)); $('artY').value = Number(b.y.toFixed(1));
  }

  function ptr(e) {
    const r = cvs.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX, cy = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: cx - r.left, y: cy - r.top };
  }
  function insideBox(px, bed) {
    const b = artState.box, tl = mm2px(b.x, b.y + b.h, bed), br = mm2px(b.x + b.w, b.y, bed);
    return px.x >= tl.x - 4 && px.x <= br.x + 4 && px.y >= tl.y - 4 && px.y <= br.y + 4;
  }
  function dragStart(e) {
    const bed = getSettings(), p = ptr(e);
    if (!insideBox(p, bed)) return;
    e.preventDefault();
    artState.drag = { start: px2mm(p.x, p.y, bed), x: artState.box.x, y: artState.box.y };
  }
  function dragMove(e) {
    if (!artState.open) return;
    const bed = getSettings(), p = ptr(e), mm = px2mm(p.x, p.y, bed);
    $('artCoordsReadout').textContent = `X: ${Math.max(0, Math.min(bed.bedX, mm.x)).toFixed(1)} mm  |  Y: ${Math.max(0, Math.min(bed.bedY, mm.y)).toFixed(1)} mm`;
    if (!artState.drag) { cvs.style.cursor = insideBox(p, bed) ? 'move' : 'default'; return; }
    e.preventDefault();
    const b = artState.box;
    b.x = Math.max(-b.w + 5, Math.min(bed.bedX - 5, artState.drag.x + mm.x - artState.drag.start.x));
    b.y = Math.max(-b.h + 5, Math.min(bed.bedY - 5, artState.drag.y + mm.y - artState.drag.start.y));
    syncBoxInputs(); translateLocal(); renderArtCanvas();
  }
  function dragEnd() { if (artState.drag) { artState.drag = null; scheduleStats(); saveArtCfg(); } }
  cvs.addEventListener('mousedown', dragStart);
  cvs.addEventListener('touchstart', dragStart, { passive: false });
  window.addEventListener('mousemove', dragMove);
  window.addEventListener('touchmove', e => { if (artState.drag) dragMove(e); }, { passive: false });
  window.addEventListener('mouseup', dragEnd);
  window.addEventListener('touchend', dragEnd);

  /* ---------- Open / sluiten / plaatsen ---------- */
  function openArtStudio() {
    artState.open = true; window.__artStudioOpen = true;
    $('artStudioModal').classList.remove('hidden');
    const bed = getSettings();
    const b = artState.box;
    if (b.x + b.w > bed.bedX + 1 || b.y + b.h > bed.bedY + 1) fitBoxToBed();
    $('artSeed').value = artState.seed;
    $('artMask').value = artState.mask; $('artFrame').value = artState.frame;
    $('artRotation').value = artState.rotation; $('artRotationVal').textContent = `${artState.rotation}°`;
    $('artSimplify').value = artState.simplify; $('artSimplifyVal').textContent = `${Number(artState.simplify).toFixed(2)} mm`;
    $('artJoin').checked = !!artState.join;
    syncBoxInputs();
    resizeArtCanvas();
    selectGenerator(artState.gen);
  }
  function closeArtStudio() {
    artState.open = false; window.__artStudioOpen = false;
    artState.thumbToken++;
    $('artStudioModal').classList.add('hidden');
  }
  function fitBoxToBed(margin = 15) {
    const bed = getSettings();
    artState.box = { x: margin, y: margin, w: Math.max(10, bed.bedX - margin * 2), h: Math.max(10, bed.bedY - margin * 2) };
  }

  function placeOnBed(keepOpen) {
    if (!artState.paths.length) { showToast('Geen lijnen om te plaatsen'); return; }
    const obj = createObjectFromPaths('art', artState.paths.map(p => p.map(q => ({ x: q.x, y: q.y }))));
    state.drawnObjects.push(obj);
    const name = GEN_MAP[artState.gen].name;
    if (!keepOpen) { closeArtStudio(); setTool('select'); selectObject(obj.id); }
    rebuildPipeline();
    if (keepOpen) { renderArtCanvas(); showToast(`${name} toegevoegd als laag — kies gerust een volgende generator`); }
    else showToast(`${name} (seed ${artState.seed}) op het plotterbed geplaatst!`);
  }

  function downloadArtSvg() {
    if (!artState.paths.length) { showToast('Geen lijnen om te downloaden'); return; }
    const b = artState.box, W = b.w, H = b.h, parts = [];
    for (const p of artState.localPaths) {
      let d = `M ${fmt(p[0].x)} ${fmt(H - p[0].y)}`;
      for (let i = 1; i < p.length; i++) d += ` L ${fmt(p[i].x)} ${fmt(H - p[i].y)}`;
      parts.push(`  <path d="${d}" />`);
    }
    const svg = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(W)}mm" height="${fmt(H)}mm" viewBox="0 0 ${fmt(W)} ${fmt(H)}">`,
      `  <g fill="none" stroke="#1e3a8a" stroke-width="0.35" stroke-linecap="round" stroke-linejoin="round">`,
      ...parts, '  </g>', '</svg>'
    ].join('\n') + '\n';
    const name = `kunst_${artState.gen}_seed${artState.seed}.svg`;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`${name} gedownload!`);
  }

  /* ---------- Bindings ---------- */
  $('btnOpenArtStudio').addEventListener('click', openArtStudio);
  $('btnCloseArtStudio').addEventListener('click', closeArtStudio);
  $('artBtnRandomize').addEventListener('click', randomizeParams);
  $('artBtnDefaults').addEventListener('click', () => { artState.params[artState.gen] = defaultsFor(GEN_MAP[artState.gen]); buildParamControls(); regenerate(); newVariations(); });
  $('artBtnNewSeed').addEventListener('click', () => setSeed(Math.floor(Math.random() * 999999)));
  $('artBtnSeedPrev').addEventListener('click', () => setSeed(artState.seed - 1));
  $('artBtnSeedNext').addEventListener('click', () => setSeed(artState.seed + 1));
  $('artSeed').addEventListener('change', e => setSeed(e.target.value));
  $('artBtnVariations').addEventListener('click', newVariations);

  const onBoxInput = () => {
    const b = artState.box;
    b.w = Math.max(10, parseFloat($('artW').value) || b.w);
    b.h = Math.max(10, parseFloat($('artH').value) || b.h);
    b.x = parseFloat($('artX').value) || 0;
    b.y = parseFloat($('artY').value) || 0;
    scheduleRegen(150);
  };
  ['artW', 'artH'].forEach(id => $(id).addEventListener('change', () => { onBoxInput(); renderVariations(); }));
  ['artX', 'artY'].forEach(id => $(id).addEventListener('input', () => {
    artState.box.x = parseFloat($('artX').value) || 0; artState.box.y = parseFloat($('artY').value) || 0;
    translateLocal(); renderArtCanvas(); scheduleStats(); saveArtCfg();
  }));
  $('artBtnCenter').addEventListener('click', () => {
    const bed = getSettings(), b = artState.box;
    b.x = (bed.bedX - b.w) / 2; b.y = (bed.bedY - b.h) / 2;
    syncBoxInputs(); translateLocal(); renderArtCanvas(); scheduleStats(); saveArtCfg();
  });
  $('artBtnFill').addEventListener('click', () => { fitBoxToBed(15); syncBoxInputs(); regenerate(); renderVariations(); });
  $('artBtnSquare').addEventListener('click', () => {
    const b = artState.box, s = Math.min(b.w, b.h), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    artState.box = { x: cx - s / 2, y: cy - s / 2, w: s, h: s };
    syncBoxInputs(); regenerate(); renderVariations();
  });

  $('artMask').addEventListener('change', e => { artState.mask = e.target.value; regenerate(); renderVariations(); });
  $('artFrame').addEventListener('change', e => { artState.frame = e.target.value; regenerate(); renderVariations(); });
  $('artRotation').addEventListener('input', e => { artState.rotation = parseFloat(e.target.value) || 0; $('artRotationVal').textContent = `${artState.rotation}°`; scheduleRegen(); });
  $('artSimplify').addEventListener('input', e => { artState.simplify = parseFloat(e.target.value) || 0; $('artSimplifyVal').textContent = `${artState.simplify.toFixed(2)} mm`; scheduleRegen(); });
  $('artJoin').addEventListener('change', e => { artState.join = e.target.checked; scheduleRegen(20); });

  $('artBtnPlace').addEventListener('click', () => placeOnBed(false));
  $('artBtnAdd').addEventListener('click', () => placeOnBed(true));
  $('artBtnSvg').addEventListener('click', downloadArtSvg);

  window.addEventListener('keydown', e => {
    if (!artState.open) return;
    if (e.key === 'Escape') { closeArtStudio(); return; }
    if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox') return;
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); setSeed(Math.floor(Math.random() * 999999)); }
  });
  window.addEventListener('resize', () => { if (artState.open) resizeArtCanvas(); });

  loadArtCfg();
  buildGenGrid();

  // Voor testen / scripting vanuit de console
  window.ArtStudio = { open: openArtStudio, close: closeArtStudio, select: selectGenerator, setSeed, generators: GENERATORS, state: artState, generateLocal };
})();
  

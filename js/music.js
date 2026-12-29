// Pen Plotter Studio: Music played by the stepper motors
/* =========================================================================
   MUZIEK NA AFLOOP (stappenmotoren als luidspreker)
   Notatie: noot + octaaf [: duur in tellen], R = rust, T = tempo (bpm), | = maatstreep
   ========================================================================= */
const MUSIC_SONGS = {
  klaar: { name: 'Kort klaar-signaal', bpm: 200, n: 'C5:.5 E5:.5 G5:.5 C6:1 G5:.5 C6:2' }
};
const MUSIC_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// Eigen liedjes: { id: { name, bpm, n } }, bewaard in de browser
const CUSTOM_SONGS_KEY = 'plotter_custom_songs_v1';
let customSongs = {};
function getSong(k) {
  if (Object.prototype.hasOwnProperty.call(MUSIC_SONGS, k)) return MUSIC_SONGS[k];
  return Object.prototype.hasOwnProperty.call(customSongs, k) ? customSongs[k] : null;
}
function renderCustomSongOptions() {
  const grp = document.getElementById('musicCustomGroup');
  grp.replaceChildren(...Object.entries(customSongs).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, song]) => {
    const o = document.createElement('option'); o.value = id; o.textContent = song.name; return o;
  }));
  grp.hidden = !grp.children.length;
}
function storeCustomSongs(next) {
  try { localStorage.setItem(CUSTOM_SONGS_KEY, JSON.stringify(next)); } catch { return false; }
  customSongs = next;
  return true;
}
(function loadCustomSongs() {
  try {
    const o = JSON.parse(localStorage.getItem(CUSTOM_SONGS_KEY) || '{}');
    for (const [id, x] of Object.entries(o)) {
      if (x && typeof x.name === 'string' && typeof x.n === 'string' && x.bpm > 0) customSongs[id] = x;
    }
  } catch {}
  renderCustomSongOptions();
})();
function getMusicKey(s) { return getSong(s.musicSong) ? s.musicSong : 'klaar'; }
// Geeft [{ f: Hz (0 = rust), t: seconden }]
function getMusicNotes(s, song = getSong(getMusicKey(s))) {
  let bpm = song.bpm;
  const out = [];
  for (const tok of song.n.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    if (tok[0] === 'T') { bpm = parseFloat(tok.slice(1)); continue; }
    const m = /^([A-GR])([#b]?)(\d?)(?::([\d.]+))?$/.exec(tok);
    if (!m) continue;
    const t = (m[4] ? parseFloat(m[4]) : 1) * 60 / bpm / s.musicTempo;
    if (m[1] === 'R') { out.push({ f: 0, t }); continue; }
    const midi = 12 * (parseInt(m[3], 10) + 1) + MUSIC_SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (song.tr || 0) + 12 * s.musicOctave;
    out.push({ f: 440 * Math.pow(2, (midi - 69) / 12), t });
  }
  return out;
}
function getMusicSeconds(s) { return getMusicNotes(s).reduce((a, n) => a + n.t, 0); }

// Toonhoogte = stappen per seconde. De pen beweegt rond het midden van het bed.
// Omkeren en stilstaan kost de plotter tijd (afremmen + optrekken). Daarom: alleen omkeren bij
// een herhaalde noot of aan de rand, en korte rusten opvullen met de noot ervoor.
const MUSIC_SHORT_REST = 0.15;
function getPlotterNotes(s) {
  const out = [];
  for (const n of getMusicNotes(s)) {
    const prev = out[out.length - 1], t = n.t / s.musicBoost;
    if (!n.f && prev && (!prev.f || t <= MUSIC_SHORT_REST)) prev.t += t;
    else out.push({ f: n.f, t });
  }
  return out;
}
// Tijdens de muziek staat de toolhead rechtsboven op het bed (mm, X0 Y0 = linksonder)
function getMusicPos(s) {
  const hx = s.homeX - s.offX;
  return { x: hx > s.bedX / 2 ? Math.min(s.bedX, hx) : s.bedX, y: s.bedY };   // niet voorbij Home
}
function buildMusicLines(s) {
  const pos = getMusicPos(s);
  const cx = machX(s, pos.x), cy = machY(s, pos.y);
  const title = getSong(getMusicKey(s)).name.replace('–', '-').normalize('NFD').replace(/[^\x20-\x7e]/g, '');
  const lines = [`; --- Muziek: ${title} (pen omhoog) ---`,
    `G0 X${fmt(cx)} Y${fmt(cy)} F${s.travelF} ; Naar de muziekplek`, 'M400', 'G4 P400'];
  const kx = s.musicMotors === 'y' ? 0 : 1 / s.stepsX;
  const ky = s.musicMotors === 'x' ? 0 : (s.musicMotors === 'oct' ? 0.5 : 1) / s.stepsY;
  // Beweeg op elke as naar de kant met de meeste ruimte, en blijf altijd binnen het bed (max. 40 mm)
  const sx = pos.x <= s.bedX / 2 ? 1 : -1, sy = pos.y <= s.bedY / 2 ? 1 : -1;
  const room = (dir) => {
    const rx = dir * sx > 0 ? s.bedX - pos.x : pos.x, ry = dir * sy > 0 ? s.bedY - pos.y : pos.y;
    return Math.min(kx ? Math.min(40, rx) / kx : Infinity, ky ? Math.min(40, ry) / ky : Infinity);
  };
  const roomPos = room(1), roomNeg = room(-1);            // in stappen
  const vx = sx * kx, vy = (s.invertY ? -sy : sy) * ky;
  let p = 0, d = 1, lastF = 0;                            // p = positie in stappen; X en Y keren samen om
  const free = () => d > 0 ? roomPos - p : roomNeg + p;
  for (const n of getPlotterNotes(s)) {
    if (!n.f) { lines.push(`G4 P${Math.round(n.t * 1000)}`); lastF = 0; continue; }
    const F = fmt(n.f * Math.hypot(kx, ky) * 60);
    let left = n.f * n.t;
    if (lastF && Math.abs(n.f - lastF) < 0.01) d = -d;    // herhaalde noot: omkeren houdt ze los van elkaar
    if (free() < left && roomPos + roomNeg - free() > free()) d = -d;   // te weinig ruimte: andere kant op
    while (left > 0.5) {
      const go = Math.min(left, free());
      if (go > 0.5) { p += d * go; left -= go; lines.push(`G1 X${fmt(cx + p * vx)} Y${fmt(cy + p * vy)} F${F}`); }
      if (left > 0.5) d = -d;
    }
    lastF = n.f;
  }
  lines.push('M400', '; --- Einde muziek ---');
  return lines;
}

// Alleen de muziek, om te testen zonder te tekenen
function generateMusicTestGcode() {
  const s = getSettings();
  return [
    '; Marlin Pen Plotter Studio - muziektest', 'G21', 'G90', 'M400',
    `M280 P${s.servoPin} S${s.penUp} ; Pen omhoog`, `G4 P${s.delay}`,
    ...(s.useG92 ? [`G92 X${fmt(s.homeX)} Y${fmt(s.homeY)} ; Pen staat nu op Home`] : []),
    ...buildMusicLines(s),
    `G0 X${fmt(s.homeX)} Y${fmt(s.homeY)} F${s.travelF} ; Terug naar HOME`, 'M400',
    ...(s.useM282 ? [`M282 P${s.servoPin}`] : []), ...(s.useM84 ? ['M84'] : [])
  ].join('\n') + '\n';
}

// Voorbeluisteren in de browser
let musicAudio = null;
function stopMusicPreview() {
  if (!musicAudio) return;
  clearTimeout(musicAudio.timer); musicAudio.ctx.close(); musicAudio.btn.textContent = 'Beluister'; musicAudio = null;
}
function playMusicPreview(btn, notes, voices) {
  if (musicAudio) { const same = musicAudio.btn === btn; stopMusicPreview(); if (same) return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { showToast('Deze browser kan geen geluid afspelen'); return; }
  const ctx = new AC();
  const gain = ctx.createGain(); gain.gain.value = 0; gain.connect(ctx.destination);
  let t = ctx.currentTime + 0.1;
  const oscs = voices.map(k => { const o = ctx.createOscillator(); o.type = 'square'; o.connect(gain); o.start(); return { o, k }; });
  for (const n of notes) {
    if (n.f) {
      for (const v of oscs) v.o.frequency.setValueAtTime(n.f * v.k, t);
      gain.gain.setValueAtTime(0.06, t);
      gain.gain.setValueAtTime(0, t + Math.max(n.t * 0.6, n.t - 0.025));
    }
    t += n.t;
  }
  musicAudio = { ctx, btn, timer: setTimeout(stopMusicPreview, (t - ctx.currentTime + 0.2) * 1000) };
  btn.textContent = 'Stop';
}
function toggleMusicPreview() {
  const s = getSettings();
  playMusicPreview(document.getElementById('btnMusicPlay'), getMusicNotes(s), s.musicMotors === 'oct' ? [1, 0.5] : [1]);
}

/* ---- Editor voor eigen liedjes ---- */
const SONG_PLAIN = { musicTempo: 1, musicOctave: 0 };
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
let songEditId = null, songDur = 1, songOriginal = '', songBeepCtx = null;
const songEl = (id) => document.getElementById(id);
function fmtDur(d) { return d === 1 ? '' : ':' + Number(d.toFixed(3)).toString(); }
function midiName(m) { return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); }

// RTTTL (oude Nokia-ringtones): naam:d=4,o=5,b=120:8c6,8p,...
function parseRtttl(txt) {
  const m = /^([^:]*):([^:]*):([\s\S]+)$/.exec(txt.trim());
  if (!m || !/[dob]\s*=\s*\d/i.test(m[2])) return null;
  const def = { d: 4, o: 6, b: 63 };
  for (const p of m[2].split(',')) { const q = /^\s*([dob])\s*=\s*(\d+)\s*$/i.exec(p); if (q) def[q[1].toLowerCase()] = +q[2]; }
  const out = [];
  for (const raw of m[3].split(',')) {
    const t = raw.trim().toLowerCase(); if (!t) continue;
    const q = /^(\d*)([a-hp])(#|_)?(\.?)(\d?)(\.?)$/.exec(t);
    if (!q) return null;
    const len = +(q[1] || def.d); if (!len) return null;
    const dur = 4 / len * (q[4] || q[6] ? 1.5 : 1);
    out.push((q[2] === 'p' ? 'R' : (q[2] === 'h' ? 'B' : q[2].toUpperCase()) + (q[3] ? '#' : '') + (q[5] || def.o)) + fmtDur(dur));
  }
  return out.length ? { name: m[1].trim(), bpm: def.b, n: out.join(' ') } : null;
}

// Controleert de getypte noten; geeft { n, bad, count }
function checkSongText(txt) {
  const ok = [], bad = []; let count = 0;
  for (const raw of txt.replace(/,/g, ' ').split(/\s+/)) {
    if (!raw) continue;
    const tok = raw[0].toUpperCase() + raw.slice(1).toLowerCase();
    const note = /^([A-G][#b]?[2-7]|R)(?::(\d+\.?\d*|\.\d+))?$/.exec(tok);
    const tempo = /^T(\d{2,3})$/.exec(tok);
    if (tok === '|' || (tempo && +tempo[1] >= 20)) ok.push(tok);
    else if (note && (note[2] === undefined || (+note[2] >= 0.05 && +note[2] <= 32))) { ok.push(tok); if (tok[0] !== 'R') count++; }
    else bad.push(raw);
  }
  return { n: ok.join(' '), bad, count };
}
function songBpm() { const v = parseFloat(songEl('songBpm').value); return Math.min(400, Math.max(20, Number.isFinite(v) ? v : 120)); }
function updateSongInfo() {
  const c = checkSongText(songEl('songNotes').value), el = songEl('songInfo');
  if (c.bad.length) {
    el.textContent = `Dit begrijp ik niet: ${c.bad.slice(0, 4).join('  ')}${c.bad.length > 4 ? ' …' : ''}`; el.style.color = '#fdba74';
  } else {
    const sec = Math.round(getMusicNotes(SONG_PLAIN, { bpm: songBpm(), n: c.n }).reduce((a, n) => a + n.t, 0));
    el.textContent = c.count ? `${c.count} noten · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : 'Nog geen noten'; el.style.color = '#93c5fd';
  }
  return c;
}
function songState() { return JSON.stringify([songEl('songName').value, songEl('songBpm').value, songEl('songNotes').value]); }
function openSongEditor(id, song) {
  stopMusicPreview();
  songEditId = id;
  songEl('songTitle').textContent = id ? 'Eigen liedje bewerken' : 'Eigen liedje maken';
  songEl('songName').value = song.name; songEl('songBpm').value = song.bpm; songEl('songNotes').value = song.n;
  songEl('btnSongDelete').classList.toggle('hidden', !id);
  songOriginal = songState();
  updateSongInfo();
  songEl('songModal').classList.remove('hidden');
  songEl('songName').focus();
}
function closeSongEditor(force) {
  if (!force && songState() !== songOriginal && !confirm('Je wijzigingen zijn niet opgeslagen. Toch sluiten?')) return;
  stopMusicPreview();
  songEl('songModal').classList.add('hidden');
}
function editSelectedSong() {
  const key = getMusicKey(getSettings()), song = getSong(key);
  if (customSongs[key]) { openSongEditor(key, song); return; }
  // Ingebouwd liedje: kopie maken, met de transpositie verwerkt in de noten
  const n = song.n.split(/\s+/).map(tok => {
    const m = /^([A-G])([#b]?)(\d)(:.*)?$/.exec(tok);
    if (!m || !song.tr) return tok;
    return midiName(12 * (+m[3] + 1) + MUSIC_SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + song.tr) + (m[4] || '');
  }).join(' ');
  openSongEditor(null, { name: song.name + ' (kopie)', bpm: song.bpm, n });
}
function saveSong() {
  const name = songEl('songName').value.replace(/\s+/g, ' ').trim();
  const c = updateSongInfo();
  if (!name) { showToast('Geef je liedje eerst een naam'); songEl('songName').focus(); return; }
  if (c.bad.length) { showToast('Verbeter eerst de noten die niet kloppen'); songEl('songNotes').focus(); return; }
  if (!c.count) { showToast('Voeg eerst noten toe'); return; }
  const twin = Object.keys(customSongs).find(k => k !== songEditId && customSongs[k].name.toLowerCase() === name.toLowerCase());
  if (twin) { showToast('Je hebt al een liedje met deze naam'); songEl('songName').focus(); return; }
  const id = songEditId || 'eigen_' + Date.now().toString(36);
  if (!storeCustomSongs({ ...customSongs, [id]: { name, bpm: songBpm(), n: c.n } })) { showToast('Opslaan mislukt: de browser staat geen opslag toe'); return; }
  renderCustomSongOptions();
  songEl('setMusicSong').value = id;
  closeSongEditor(true);
  rebuildPipeline();
  showToast(`"${name}" opgeslagen!`);
}
function deleteSong() {
  if (!songEditId || !confirm(`"${customSongs[songEditId].name}" verwijderen?`)) return;
  const next = { ...customSongs }; delete next[songEditId];
  if (!storeCustomSongs(next)) { showToast('Verwijderen mislukt'); return; }
  renderCustomSongOptions();
  songEl('setMusicSong').value = 'klaar';
  closeSongEditor(true);
  rebuildPipeline();
  showToast('Liedje verwijderd');
}
function addSongToken(tok) {
  const ta = songEl('songNotes');
  ta.value = (ta.value.trimEnd() + ' ' + tok).trimStart();
  ta.scrollTop = ta.scrollHeight;
  updateSongInfo();
}
function beepNote(midi) {
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  if (!songBeepCtx) songBeepCtx = new AC();
  const c = songBeepCtx, o = c.createOscillator(), g = c.createGain();
  c.resume();
  o.type = 'square'; o.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
  g.gain.setValueAtTime(0.06, c.currentTime); g.gain.setValueAtTime(0, c.currentTime + 0.18);
  o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.2);
}
function buildPiano() {
  const box = songEl('songPiano'), base = 12 * (parseInt(songEl('songOctave').value, 10) + 1);
  const keys = []; let white = 0;
  for (let i = 0; i <= 24; i++) {
    const name = NOTE_NAMES[i % 12], black = name.length > 1, b = document.createElement('button');
    b.type = 'button'; b.className = 'song-key' + (black ? ' black' : '');
    b.style.left = `${(black ? white - 0.31 : white) * 100 / 15}%`;
    b.textContent = black ? '' : midiName(base + i);
    b.title = midiName(base + i); b.setAttribute('aria-label', midiName(base + i));
    b.addEventListener('click', () => { beepNote(base + i); addSongToken(midiName(base + i) + fmtDur(songDur)); });
    keys.push(b); if (!black) white++;
  }
  box.replaceChildren(...keys);
}
function initSongEditor() {
  songEl('btnSongNew').addEventListener('click', () => openSongEditor(null, { name: '', bpm: 120, n: '' }));
  songEl('btnSongEdit').addEventListener('click', editSelectedSong);
  songEl('btnSongClose').addEventListener('click', () => closeSongEditor());
  songEl('btnSongSave').addEventListener('click', saveSong);
  songEl('btnSongDelete').addEventListener('click', deleteSong);
  songEl('btnSongRest').addEventListener('click', () => addSongToken('R' + fmtDur(songDur)));
  songEl('btnSongUndo').addEventListener('click', () => { const ta = songEl('songNotes'); ta.value = ta.value.trimEnd().replace(/\S+$/, '').trimEnd(); updateSongInfo(); });
  songEl('btnSongPlay').addEventListener('click', (e) => {
    const c = updateSongInfo();
    if (!c.count) { showToast('Voeg eerst noten toe'); return; }
    playMusicPreview(e.currentTarget, getMusicNotes(SONG_PLAIN, { bpm: songBpm(), n: c.n }), [1]);
  });
  songEl('songOctave').addEventListener('change', buildPiano);
  songEl('songBpm').addEventListener('input', updateSongInfo);
  songEl('songNotes').addEventListener('input', () => {
    const r = parseRtttl(songEl('songNotes').value);
    if (r) {
      songEl('songNotes').value = r.n; songEl('songBpm').value = r.bpm;
      if (!songEl('songName').value.trim()) songEl('songName').value = r.name;
      showToast('Ringtone omgezet naar noten');
    }
    updateSongInfo();
  });
  songEl('songDurs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-dur]'); if (!b) return;
    songDur = parseFloat(b.dataset.dur);
    songEl('songDurs').querySelectorAll('button').forEach(x => { x.classList.toggle('primary', x === b); x.setAttribute('aria-pressed', x === b); });
  });
  // Sneltoetsen van het tekenbed (Delete, pijltjes) uitschakelen zolang de editor open is
  window.addEventListener('keydown', (e) => {
    if (songEl('songModal').classList.contains('hidden')) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeSongEditor(); }
  }, true);
  buildPiano();
}
function syncMusicPanel(s) {
  document.getElementById('musicOptions').classList.toggle('hidden', !s.music);
  const sec = Math.round(getMusicSeconds(s));
  document.getElementById('musicInfo').textContent =
    `${getSong(getMusicKey(s)).name} · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

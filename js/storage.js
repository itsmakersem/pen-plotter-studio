// Pen Plotter Studio: Automatic saving and backup files
/* =========================================================================
   ALLES BEWAREN: elke instelling automatisch + back-up als bestand
   ========================================================================= */
(() => {
  'use strict';
  const UI_KEY = 'plotter_ui_settings_v1';
  const BACKUP_KEYS = [MACHINE_STORAGE_KEY, CUSTOM_SONGS_KEY, FONT_STORAGE_KEY, SHEET_STORAGE_KEY, 'plotter_art_cfg_v1', 'plotter_servo_95_65', UI_KEY];
  // Niet bewaren: positie/maat van wat nu op het bed ligt, en velden die elders al bewaard worden
  const SKIP = /^(obj|img[WHXYSL]|sim(Slider)|song|hwPos|hwPen|hwYOffset|hwSheet|hwUpload|hwTestInput|art|set|lang|backup)/;
  const els = [...document.querySelectorAll('input[id], select[id], textarea[id]')].filter(e => e.type !== 'file' && !e.disabled && !SKIP.test(e.id));
  const TOGGLES = ['btnTextBold', 'btnTextItalic', 'hwBtnBold'];
  const $ = (id) => document.getElementById(id);
  let timer = null, frozen = false;

  function saveNow() {
    clearTimeout(timer); timer = null;
    if (frozen) return;
    const o = { v: {}, on: {}, align: hwState.align, seed: hwState.seed };
    for (const e of els) o.v[e.id] = e.type === 'checkbox' ? e.checked : e.value;
    for (const id of TOGGLES) o.on[id] = $(id).classList.contains('active');
    try { localStorage.setItem(UI_KEY, JSON.stringify(o)); $('saveWarning').classList.add('hidden'); }
    catch { $('saveWarning').classList.remove('hidden'); }
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(saveNow, 300); };

  (function restore() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(UI_KEY) || 'null'); } catch {}
    if (!o || !o.v) return;
    const put = () => {
      for (const e of els) {
        const v = o.v[e.id]; if (v === undefined) continue;
        if (e.type === 'checkbox') { e.checked = !!v; continue; }
        const old = e.value; e.value = v;
        if (e.tagName === 'SELECT' && e.selectedIndex < 0) e.value = old;
      }
    };
    put();
    for (const e of els) if (e.type === 'range') e.dispatchEvent(new Event('input'));   // waarden naast de schuiven
    put();
    for (const id of TOGGLES) if (o.on) $(id).classList.toggle('active', !!o.on[id]);
    if (['left', 'center', 'right'].includes(o.align)) hwState.align = o.align;
    if (Number.isFinite(o.seed)) hwState.seed = o.seed;
    document.querySelectorAll('#hwAlignGroup button').forEach(b => b.classList.toggle('active', b.dataset.align === hwState.align));
    // onderdelen tonen/verbergen die van een keuze afhangen
    lastVecMode = $('vecMode').value; updateSpacingVisibility(); updateQuickTextFillVisibility(); updateHwOutlineVis();
    $('svgHatchWrap').classList.toggle('hidden', !$('svgFillHatch').checked);
    $('hwFramePadWrap').classList.toggle('hidden', $('hwFrameStyle').value === 'none');
    const lp = $('hwLinedPreset').value;
    $('hwLinedParamsWrap').classList.toggle('hidden', lp === 'none');
    $('hwLinedBadgeHint').textContent = lp === 'none' ? '' : lp === 'custom' ? 'Aangepast' : lp;
    render();
  })();

  try { localStorage.setItem('plotter_test', '1'); localStorage.removeItem('plotter_test'); } catch { $('saveWarning').classList.remove('hidden'); }
  document.addEventListener('input', later); document.addEventListener('change', later); document.addEventListener('click', later);
  const flush = () => { if (frozen) return; saveNow(); saveMachineSettingsNow(); };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

  $('btnBackupSave').addEventListener('click', () => {
    flush();
    const data = {};
    for (const k of BACKUP_KEYS) { try { const v = localStorage.getItem(k); if (v !== null) data[k] = v; } catch {} }
    if (!Object.keys(data).length) { showToast('Er is nog niets bewaard in deze browser'); return; }
    const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'pen-plotter-studio', version: 1, date: day, data }, null, 1)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `plotter_studio_backup_${day}.json`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    showToast('Back-up gedownload. Bewaar dit bestand goed!');
  });
  $('btnBackupLoad').addEventListener('click', () => $('backupFile').click());
  $('backupFile').addEventListener('change', async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    let b;
    try {
      b = JSON.parse(await file.text());
      if (b.app !== 'pen-plotter-studio' || !b.data) throw 0;
      for (const [k, v] of Object.entries(b.data)) { if (typeof v !== 'string') throw 0; if (k !== 'plotter_servo_95_65') JSON.parse(v); }
    } catch { showToast('Dit is geen geldige back-up van Pen Plotter Studio'); return; }
    if (!confirm('Alle instellingen, liedjes en je handschrift worden vervangen door de back-up. De tekening op het bed gaat verloren. Doorgaan?')) return;
    frozen = true; clearTimeout(timer); clearTimeout(machineSaveTimer);
    const old = {};
    try {
      for (const k of BACKUP_KEYS) old[k] = localStorage.getItem(k);
      for (const k of BACKUP_KEYS) { if (k in b.data) localStorage.setItem(k, b.data[k]); else localStorage.removeItem(k); }
    } catch {
      for (const k in old) { try { old[k] === null ? localStorage.removeItem(k) : localStorage.setItem(k, old[k]); } catch {} }
      frozen = false; showToast('Terugzetten mislukt; er is niets veranderd'); return;
    }
    location.reload();
  });
})();
  

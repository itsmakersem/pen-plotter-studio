// Pen Plotter Studio: Buttons, inputs and start-up
/* =========================================================================
   7. ALL EVENT BINDINGS (MAIN STUDIO + HANDSCHRIFT STUDIO)
   ========================================================================= */
function setTool(toolName) {
  state.tool = toolName;
  document.querySelectorAll('#toolGrid button[data-tool]').forEach(b => {
    b.classList.toggle('active', b.dataset.tool === toolName);
  });
  document.getElementById('textToolPanel').classList.toggle('hidden', toolName !== 'text');

  const showExact = ['rect', 'circle', 'line'].includes(toolName);
  document.getElementById('exactShapePanel').classList.toggle('hidden', !showExact);
  if (showExact) {
    document.getElementById('exactShapeTitle').textContent = `Exacte ${TYPE_NAMES[toolName].toLowerCase()} plaatsen`;
  }

  canvas.style.cursor = (toolName === 'select') ? 'default' : 'crosshair';
  render();
}

document.querySelectorAll('#toolGrid button[data-tool]').forEach(btn => {
  btn.addEventListener('click', () => setTool(btn.dataset.tool));
});

document.getElementById('btnOpenHandwritingStudio').addEventListener('click', () => openHwStudio('text'));
document.getElementById('btnOpenHwFromQuickText').addEventListener('click', () => {
  document.getElementById('hwTxtInput').value = document.getElementById('textInput').value || 'Hallo Plotter!';
  openHwStudio('text');
});
document.getElementById('btnCloseHwStudio').addEventListener('click', closeHwStudio);
document.querySelectorAll('#hwStudioTabs button').forEach(btn => {
  btn.addEventListener('click', () => setHwTab(btn.dataset.hwtab));
});

// Main Studio Shape & Object Inspector Bindings
document.getElementById('btnPlaceExactShape').addEventListener('click', () => {
  const w = Math.max(0.5, parseFloat(document.getElementById('newShapeW').value) || 100);
  const h = Math.max(0.5, parseFloat(document.getElementById('newShapeH').value) || 100);
  const x = parseFloat(document.getElementById('newShapeX').value) || 0;
  const y = parseFloat(document.getElementById('newShapeY').value) || 0;
  const obj = createExactShapeObject(state.tool, x, y, w, h);
  if (obj) {
    state.drawnObjects.push(obj);
    setTool('select');
    selectObject(obj.id);
    rebuildPipeline();
    showToast(`${TYPE_NAMES[obj.type]} (${w} × ${h} mm) geplaatst`);
  }
});

document.getElementById('objW').addEventListener('input', e => {
  const obj = getSelectedObject(); if (!obj) return;
  const val = Math.max(0.5, parseFloat(e.target.value) || 0.5);
  obj.w = val;
  if (document.getElementById('objLockAspect').checked) {
    obj.h = val / Math.max(0.01, obj.aspect);
    document.getElementById('objH').value = Number(obj.h.toFixed(2));
  } else obj.aspect = obj.w / Math.max(0.01, obj.h);
  rebuildPipeline();
});

document.getElementById('objH').addEventListener('input', e => {
  const obj = getSelectedObject(); if (!obj) return;
  const val = Math.max(0.5, parseFloat(e.target.value) || 0.5);
  obj.h = val;
  if (document.getElementById('objLockAspect').checked) {
    obj.w = val * Math.max(0.01, obj.aspect);
    document.getElementById('objW').value = Number(obj.w.toFixed(2));
  } else obj.aspect = obj.w / Math.max(0.01, obj.h);
  rebuildPipeline();
});

document.getElementById('objX').addEventListener('input', e => {
  const obj = getSelectedObject(); if (!obj) return;
  obj.x = parseFloat(e.target.value) || 0; rebuildPipeline();
});
document.getElementById('objY').addEventListener('input', e => {
  const obj = getSelectedObject(); if (!obj) return;
  obj.y = parseFloat(e.target.value) || 0; rebuildPipeline();
});

function rotateSelectedObject90() {
  const obj = getSelectedObject(); if (!obj) return;
  const cx = obj.x + obj.w / 2, cy = obj.y + obj.h / 2;
  obj.normPaths = mapPathsKeepFill(obj.normPaths, poly => poly.map(p => ({ nx: p.ny, ny: 1 - p.nx })));
  const oldW = obj.w; obj.w = obj.h; obj.h = oldW;
  obj.aspect = obj.w / Math.max(0.01, obj.h);
  obj.x = cx - obj.w / 2; obj.y = cy - obj.h / 2;
  syncObjectPanel(); rebuildPipeline();
  showToast('Object 90° geroteerd');
}

document.getElementById('btnObjRotate').addEventListener('click', rotateSelectedObject90);
document.getElementById('btnObjCenter').addEventListener('click', () => {
  const obj = getSelectedObject(); if (!obj) return;
  const s = getSettings();
  obj.x = (s.bedX - obj.w) / 2; obj.y = (s.bedY - obj.h) / 2;
  syncObjectPanel(); rebuildPipeline();
});
document.getElementById('btnObjDuplicate').addEventListener('click', () => {
  const obj = getSelectedObject(); if (!obj) return;
  const copy = {
    ...obj, id: nextObjId++, x: obj.x + 10, y: obj.y + 10,
    normPaths: mapPathsKeepFill(obj.normPaths, poly => poly.map(p => ({ ...p })))
  };
  state.drawnObjects.push(copy); selectObject(copy.id); rebuildPipeline();
  showToast('Object gedupliceerd');
});
document.getElementById('btnObjDelete').addEventListener('click', () => {
  if (!state.selectedObjId) return;
  state.drawnObjects = state.drawnObjects.filter(o => o.id !== state.selectedObjId);
  selectObject(null); rebuildPipeline();
  showToast('Object verwijderd');
});

window.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!document.getElementById('hwTouchUpModal').classList.contains('hidden')) {
      document.getElementById('hwTouchUpModal').classList.add('hidden'); return;
    }
    if (hwState.open) { closeHwStudio(); return; }
  }
  if (hwState.open || window.__artStudioOpen) return;
  if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
  if (e.key.startsWith('Arrow') && state.tool === 'select') {
    const target = getSelectedObject() || (state.media.type ? state.media : null);
    if (target) {
      e.preventDefault();
      const stepMm = e.shiftKey ? 10 : (e.altKey ? 0.1 : 1);
      if (e.key === 'ArrowLeft') target.x -= stepMm;
      if (e.key === 'ArrowRight') target.x += stepMm;
      if (e.key === 'ArrowUp') target.y += stepMm;
      if (e.key === 'ArrowDown') target.y -= stepMm;
      if (target === state.media) { syncMediaInputsFromState(); processMedia(); }
      else { syncObjectPanel(); rebuildPipeline(); }
      return;
    }
  }
  if (!state.selectedObjId) return;
  if (e.key === 'Delete' || e.key === 'Backspace') {
    state.drawnObjects = state.drawnObjects.filter(o => o.id !== state.selectedObjId);
    selectObject(null); rebuildPipeline();
  } else if (e.key === 'r' || e.key === 'R') {
    rotateSelectedObject90();
  }
});

function updateQuickTextFillVisibility() {
  const fontKey = document.getElementById('textFont').value;
  const isSingleLine = ['my_handwriting', 'plotter_sans', 'plotter_narrow'].includes(fontKey);
  document.getElementById('textFillWrap').classList.toggle('hidden', isSingleLine);
}
document.getElementById('textFont').addEventListener('change', updateQuickTextFillVisibility);
document.getElementById('btnTextBold').addEventListener('click', e => e.currentTarget.classList.toggle('active'));
document.getElementById('btnTextItalic').addEventListener('click', e => e.currentTarget.classList.toggle('active'));
document.getElementById('btnPlaceTextCenter').addEventListener('click', () => {
  const txt = document.getElementById('textInput').value;
  const size = parseFloat(document.getElementById('textSize').value) || 16;
  placeQuickVectorText(txt, { x: 0, y: 0 }, size, true);
});
document.getElementById('textSize').addEventListener('input', e => {
  document.getElementById('textSizeVal').textContent = `${e.target.value} mm`;
});
updateQuickTextFillVisibility();

document.getElementById('btnUndo').addEventListener('click', () => {
  if (state.drawnObjects.length > 0) {
    const removed = state.drawnObjects.pop();
    if (removed.id === state.selectedObjId) selectObject(null);
    rebuildPipeline();
  }
});

document.getElementById('btnClearAll').addEventListener('click', () => {
  state.drawnObjects = []; selectObject(null);
  state.media.type = null; state.media.imgEl = null; state.mediaPaths = [];
  document.getElementById('imageControlsPanel').classList.add('hidden');
  stopSim(true); rebuildPipeline();
  showToast('Alles gewist');
});

// Main Dropzone & Paste
const dropZone = document.getElementById('dropZone');
const fileInput = document.getElementById('fileInput');
dropZone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', e => { if (e.target.files[0]) { loadFile(e.target.files[0]); e.target.value = ''; } });

[dropZone, canvasStage].forEach(el => {
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('dragover'); });
  el.addEventListener('dragleave', () => el.classList.remove('dragover'));
  el.addEventListener('drop', e => {
    e.preventDefault(); el.classList.remove('dragover');
    if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
  });
});

window.addEventListener('paste', e => {
  if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  const items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  const txt = e.clipboardData.getData && e.clipboardData.getData('text/plain');
  if (txt && /<svg[\s>]/i.test(txt) && !(hwState.open && hwState.tab === 'upload')) {
    e.preventDefault();
    parseSvgInitial(txt, 'geplakte.svg');
    return;
  }
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) {
        if (hwState.open && hwState.tab === 'upload') loadHwUploadedPhoto(f);
        else loadFile(f);
        return;
      }
    }
  }
});

// Media Inputs
document.getElementById('imgW').addEventListener('input', e => {
  const val = Math.max(5, parseFloat(e.target.value) || 5);
  state.media.w = val;
  if (document.getElementById('imgLockAspect').checked) {
    state.media.h = val / state.media.aspect;
    document.getElementById('imgH').value = state.media.h.toFixed(1);
  }
  const pct = Math.round((val / Math.max(1, state.media.baseW)) * 100);
  document.getElementById('imgScalePct').value = Math.max(10, Math.min(250, pct));
  document.getElementById('imgScalePctVal').textContent = `${pct}%`;
  scheduleMediaProcess();
});
document.getElementById('imgH').addEventListener('input', e => {
  const val = Math.max(5, parseFloat(e.target.value) || 5);
  state.media.h = val;
  if (document.getElementById('imgLockAspect').checked) {
    state.media.w = val * state.media.aspect;
    document.getElementById('imgW').value = state.media.w.toFixed(1);
    const pct = Math.round((state.media.w / Math.max(1, state.media.baseW)) * 100);
    document.getElementById('imgScalePct').value = Math.max(10, Math.min(250, pct));
    document.getElementById('imgScalePctVal').textContent = `${pct}%`;
  }
  scheduleMediaProcess();
});
document.getElementById('imgScalePct').addEventListener('input', e => {
  const pct = parseFloat(e.target.value) || 100;
  document.getElementById('imgScalePctVal').textContent = `${pct}%`;
  state.media.w = state.media.baseW * (pct / 100);
  if (document.getElementById('imgLockAspect').checked) state.media.h = state.media.w / state.media.aspect;
  document.getElementById('imgW').value = state.media.w.toFixed(1);
  document.getElementById('imgH').value = state.media.h.toFixed(1);
  scheduleMediaProcess();
});
document.getElementById('imgX').addEventListener('input', e => { state.media.x = parseFloat(e.target.value) || 0; scheduleMediaProcess(); });
document.getElementById('imgY').addEventListener('input', e => { state.media.y = parseFloat(e.target.value) || 0; scheduleMediaProcess(); });
document.getElementById('btnImgFit').addEventListener('click', () => fitMediaToBed(15));
document.getElementById('btnImgCenter').addEventListener('click', () => {
  const s = getSettings();
  state.media.x = (s.bedX - state.media.w) / 2;
  state.media.y = (s.bedY - state.media.h) / 2;
  syncMediaInputsFromState(); processMedia();
});
document.getElementById('btnImgRotate').addEventListener('click', () => {
  const m = state.media; if (!m.type) return;
  m.rotation = (m.rotation + 90) % 360; m.aspect = 1 / m.aspect;
  const cx = m.x + m.w / 2, cy = m.y + m.h / 2, oldW = m.w;
  m.w = m.h; m.h = oldW; m.baseW = m.w; m.x = cx - m.w / 2; m.y = cy - m.h / 2;
  syncMediaInputsFromState(); processMedia();
});
document.getElementById('btnImgRemove').addEventListener('click', () => {
  state.media.type = null; state.media.imgEl = null; state.media.svgShapes = []; state.media._svgKey = null; state.mediaPaths = [];
  document.getElementById('imageControlsPanel').classList.add('hidden');
  rebuildPipeline(); showToast('Afbeelding verwijderd');
});

const VEC_MODE_HINTS = {
  smart: 'Kiest per vorm: dunne lijnen en kleine letters krijgen één strakke lijn, dikke letters en logo\'s een omtrek. Beste keuze voor de meeste afbeeldingen.',
  fine_outline: 'Volgt de rand van elke vorm nauwkeuriger dan een pixel. Kleine gaatjes in letters (a, e, o) blijven open.',
  fine_center: 'Eén lijn door het midden van elke streep, tot in de uiteinden. Mooi voor heel kleine tekst en lijntekeningen.',
  contour_hd: 'Volgt de buitenrand van donkere vlakken. Ideaal voor logo\'s, silhouetten en tekst.',
  centerline: 'Maakt één lijn door het midden van elke streep (geen dubbele omtrek). Ideaal voor lijntekeningen, strips, schetsen en handschrift.',
  canny_hd: 'Detecteert randen in foto\'s. Verhoog de gevoeligheid voor meer detail, verhoog ruisonderdrukking tegen rommel.',
  levels: 'Tekent lijnen op meerdere helderheidsniveaus, zoals een hoogtekaart. Mooi voor portretten.',
  multitone: 'Tot 4 lagen arcering in verschillende richtingen: hoe donkerder, hoe meer lagen. Beste keuze voor foto\'s.',
  sketch_hd: 'Combinatie van randen en lichte toonarcering — lijkt op een potloodschets.',
  hatch_h: 'Horizontale lijnen in alle vlakken donkerder dan de drempel.',
  hatch_d: 'Diagonale lijnen in alle vlakken donkerder dan de drempel.',
  crosshatch: 'Twee diagonale richtingen over elkaar in donkere vlakken.',
  squiggle: 'Doorlopende golflijnen: donkerder = grotere en snellere golven. Weinig pen-liften, snel te plotten.',
  spiral: 'Eén doorlopende spiraal vanuit het midden met golfjes voor donkere delen.'
};

function updateSpacingVisibility() {
  const mode = document.getElementById('vecMode').value;
  const show = (id, on) => document.getElementById(id).classList.toggle('hidden', !on);
  show('vecSpacingWrap', ['multitone', 'sketch_hd', 'hatch_h', 'hatch_d', 'crosshatch', 'squiggle', 'spiral'].includes(mode) || (['smart', 'fine_outline'].includes(mode) && document.getElementById('vecFill').checked));
  show('vecFineWrap', FINE_MODES.includes(mode));
  show('vecPenWrap', mode === 'smart');
  show('vecFillRow', mode !== 'fine_center');
  show('vecLevelsWrap', mode === 'levels');
  show('vecSpeckleWrap', ['contour_hd', 'centerline', ...FINE_MODES].includes(mode));
  show('vecSpurWrap', ['centerline', 'canny_hd', 'sketch_hd', 'smart', 'fine_center'].includes(mode));
  show('vecThreshWrap', mode !== 'levels');
  show('btnVecAutoThresh', ['contour_hd', 'centerline', 'hatch_h', 'hatch_d', 'crosshatch', 'multitone', ...FINE_MODES].includes(mode));
  const label = (mode === 'canny_hd' || mode === 'sketch_hd') ? 'Randgevoeligheid'
    : (mode === 'squiggle' || mode === 'spiral') ? 'Witgrens'
    : (mode === 'multitone') ? 'Donkerte-drempel' : 'Drempelwaarde';
  document.getElementById('vecThreshLabel').textContent = label;
  document.getElementById('vecModeHint').textContent = VEC_MODE_HINTS[mode] || '';
}
const threshGroupOf = (mode) => (mode === 'canny_hd' || mode === 'sketch_hd') ? 'edge' : ((mode === 'squiggle' || mode === 'spiral') ? 'wave' : 'tone');
const threshMemory = { tone: null, edge: 70, wave: 150 };
const setVecValue = (id, v, valId, txt) => { document.getElementById(id).value = v; document.getElementById(valId).textContent = txt; };
function applyVecPreset(fine) {
  const p = fine ? [2400, 0.4, 0.02, 0.2, 4, 0.6] : [700, 1, 0.08, 0.6, 12, 1];
  setVecValue('vecRes', p[0], 'vecResVal', `${p[0]} px`);
  setVecValue('vecBlur', p[1], 'vecBlurVal', `${p[1].toFixed(1)} px`);
  setVecValue('vecSimplify', p[2], 'vecSimplifyVal', `${p[2].toFixed(2)} mm`);
  setVecValue('vecMinLen', p[3], 'vecMinLenVal', `${p[3].toFixed(1)} mm`);
  setVecValue('vecSpeckle', p[4], 'vecSpeckleVal', `${p[4]} px`);
  setVecValue('vecSpacing', p[5], 'vecSpacingVal', `${p[5].toFixed(2)} mm`);
}
function autoVecThreshold() {
  const pre = getPreprocessed(state.media, getRasterParams()); if (!pre) return null;
  const t = Math.max(15, Math.min(240, computeOtsuThreshold(pre.gray)));
  setVecValue('vecThresh', t, 'vecThreshVal', t);
  return t;
}
let lastVecMode = document.getElementById('vecMode').value;
document.getElementById('vecMode').addEventListener('change', () => {
  const newMode = document.getElementById('vecMode').value;
  const gOld = threshGroupOf(lastVecMode), gNew = threshGroupOf(newMode);
  if (gOld !== gNew) {
    threshMemory[gOld] = parseInt(document.getElementById('vecThresh').value, 10);
    if (threshMemory[gNew] !== null) {
      document.getElementById('vecThresh').value = threshMemory[gNew];
      document.getElementById('vecThreshVal').textContent = threshMemory[gNew];
    }
  }
  const fine = FINE_MODES.includes(newMode);
  if (fine !== FINE_MODES.includes(lastVecMode)) {
    applyVecPreset(fine);
    if (gNew === 'tone' && state.media.type === 'raster') autoVecThreshold();
  }
  lastVecMode = newMode;
  updateSpacingVisibility(); scheduleMediaProcess(30);
});

const bindVec = (id, valId, fmtFn, delay = 90) => {
  document.getElementById(id).addEventListener('input', e => {
    document.getElementById(valId).textContent = fmtFn(e.target.value);
    scheduleMediaProcess(delay);
  });
};
bindVec('vecDetail', 'vecDetailVal', v => `${v}%`);
bindVec('vecPen', 'vecPenVal', v => `${parseFloat(v).toFixed(1)} mm`);
document.getElementById('vecFill').addEventListener('change', () => { updateSpacingVisibility(); scheduleMediaProcess(30); });
document.getElementById('btnVecBest').addEventListener('click', () => {
  document.getElementById('vecMode').value = 'smart'; lastVecMode = 'smart';
  applyVecPreset(true);
  setVecValue('vecDetail', 60, 'vecDetailVal', '60%'); setVecValue('vecPen', 1, 'vecPenVal', '1.0 mm'); setVecValue('vecSpur', 6, 'vecSpurVal', '6 px');
  document.getElementById('vecSmooth').checked = document.getElementById('vecJoin').checked = document.getElementById('vecAutoLevels').checked = true;
  document.getElementById('btnVecResetPre').click();
  autoVecThreshold(); updateSpacingVisibility(); processMedia();
  showToast('Beste instellingen voor tekst en details gezet');
});
// SVG-export: elke lijn een pad, ware grootte in mm
function buildLineSvg(paths, box) {
  const line = p => {
    const a = p[0], b = p[p.length - 1], closed = p.length > 3 && Math.hypot(a.x - b.x, a.y - b.y) < 0.005;
    const pts = (closed ? p.slice(0, -1) : p).map(q => `${fmt(q.x - box.x)} ${fmt(box.y + box.h - q.y)}`);
    return `<path d="M${pts.join('L')}${closed ? 'Z' : ''}"/>`;
  };
  const all = paths.filter(p => p.length > 1), s = getSettings();
  let body = all.map(line).join('\n');
  if (s.multicolor) {                                    // elke kleur een eigen laag
    const own = (p) => penById(s.pens, p._pen || state.media.pen).id;
    body = s.pens.filter(q => all.some(p => own(p) === q.id)).map(q => `<g id="pen-${q.id}" stroke="${q.c}">\n${all.filter(p => own(p) === q.id).map(line).join('\n')}\n</g>`).join('\n');
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(box.w)}mm" height="${fmt(box.h)}mm" viewBox="0 0 ${fmt(box.w)} ${fmt(box.h)}">\n<g fill="none" stroke="#000" stroke-width="0.3" stroke-linecap="round" stroke-linejoin="round">\n${body}\n</g>\n</svg>\n`;
}
const svgBaseName = () => (document.getElementById('gcodeFileName').value.trim() || 'tekening').replace(/[<>:"/\\|?*]/g, '_').replace(/\.gcode$/i, '');
document.getElementById('btnVecSvg').addEventListener('click', () => {
  if (!state.mediaPaths.length) { showToast('Nog geen lijnen om te bewaren'); return; }
  const m = state.media;
  downloadHwSvgFile(buildLineSvg(state.mediaPaths, { x: m.x, y: m.y, w: m.w, h: m.h }), svgBaseName() + '.svg');
});
document.getElementById('btnBedSvg').addEventListener('click', () => {
  if (!state.finalPaths.length) { showToast('Het bed is nog leeg'); return; }
  const s = getSettings();
  downloadHwSvgFile(buildLineSvg(state.finalPaths, { x: 0, y: 0, w: s.bedX, h: s.bedY }), svgBaseName() + '_bed.svg');
});
bindVec('vecRes', 'vecResVal', v => `${v} px`, 160);
bindVec('vecThresh', 'vecThreshVal', v => v);
bindVec('vecLevels', 'vecLevelsVal', v => v);
bindVec('vecSpacing', 'vecSpacingVal', v => `${parseFloat(v).toFixed(2)} mm`);
bindVec('vecSpeckle', 'vecSpeckleVal', v => `${v} px`);
bindVec('vecSpur', 'vecSpurVal', v => `${v} px`);
bindVec('vecSimplify', 'vecSimplifyVal', v => `${parseFloat(v).toFixed(2)} mm`);
bindVec('vecMinLen', 'vecMinLenVal', v => `${parseFloat(v).toFixed(1)} mm`);
bindVec('vecBright', 'vecBrightVal', v => v, 120);
bindVec('vecContrast', 'vecContrastVal', v => v, 120);
bindVec('vecGamma', 'vecGammaVal', v => parseFloat(v).toFixed(2), 120);
bindVec('vecBlur', 'vecBlurVal', v => `${parseFloat(v).toFixed(1)} px`, 120);
['vecSmooth', 'vecInvert', 'vecJoin', 'vecAutoLevels'].forEach(id => document.getElementById(id).addEventListener('change', () => scheduleMediaProcess(30)));
document.getElementById('vecShowOriginal').addEventListener('change', render);
document.getElementById('vecShowProcessed').addEventListener('change', render);

document.getElementById('btnVecResetPre').addEventListener('click', () => {
  const set = (id, v, valId, txt) => { document.getElementById(id).value = v; document.getElementById(valId).textContent = txt; };
  set('vecBright', 0, 'vecBrightVal', '0');
  set('vecContrast', 0, 'vecContrastVal', '0');
  set('vecGamma', 1, 'vecGammaVal', '1.00');
  const fineBlur = FINE_MODES.includes(document.getElementById('vecMode').value) ? 0.4 : 1;
  set('vecBlur', fineBlur, 'vecBlurVal', `${fineBlur.toFixed(1)} px`);
  document.getElementById('vecAutoLevels').checked = true;
  document.getElementById('vecInvert').checked = false;
  scheduleMediaProcess(30);
});

document.getElementById('btnVecAutoThresh').addEventListener('click', () => {
  const m = state.media;
  if (m.type !== 'raster') return;
  const pre = getPreprocessed(m, getRasterParams());
  if (!pre) return;
  const t = Math.max(15, Math.min(240, computeOtsuThreshold(pre.gray)));
  document.getElementById('vecThresh').value = t;
  document.getElementById('vecThreshVal').textContent = t;
  processMedia();
  showToast(`Drempel automatisch ingesteld op ${t} (Otsu)`);
});

// SVG-instellingen
bindVec('svgSimplify', 'svgSimplifyVal', v => `${parseFloat(v).toFixed(2)} mm`, 60);
bindVec('svgHatchSpacing', 'svgHatchSpacingVal', v => `${parseFloat(v).toFixed(2)} mm`, 60);
bindVec('svgHatchAngle', 'svgHatchAngleVal', v => `${v}°`, 60);
['svgDrawOutlines', 'svgHatchCross', 'svgHatchSkipWhite', 'svgJoin'].forEach(id => document.getElementById(id).addEventListener('change', () => scheduleMediaProcess(20)));
document.getElementById('svgFillHatch').addEventListener('change', e => {
  document.getElementById('svgHatchWrap').classList.toggle('hidden', !e.target.checked);
  scheduleMediaProcess(20);
});
document.getElementById('btnSvgNativeSize').addEventListener('click', () => { applySvgNativeSize(); showToast('Ware grootte uit SVG toegepast'); });

// Huidige afbeelding/SVG vastzetten als los object
document.getElementById('btnImgCommit').addEventListener('click', () => {
  const m = state.media;
  if (!m.type || !state.mediaPaths.length) { showToast('Geen lijnen om vast te zetten'); return; }
  const obj = createObjectFromPaths(m.type === 'svg' ? 'svg' : 'image', mapPathsKeepFill(state.mediaPaths, p => p.map(q => ({ x: q.x, y: q.y }))));
  if (m.pen) obj.pen = m.pen;
  state.drawnObjects.push(obj);
  m.type = null; m.imgEl = null; m.svgShapes = []; m._svgKey = null; state.mediaPaths = [];
  document.getElementById('imageControlsPanel').classList.add('hidden');
  setTool('select');
  selectObject(obj.id);
  rebuildPipeline();
  showToast('Vastgezet als object — je kunt nu nog een afbeelding of SVG importeren');
});

initFolders();
initSongEditor();
document.getElementById('btnMusicPlay').addEventListener('click', toggleMusicPreview);
['setMusic', 'setMusicSong', 'setMusicTempo', 'setMusicOctave', 'setMusicMotors'].forEach(id =>
  document.getElementById(id).addEventListener('change', () => { if (musicAudio) stopMusicPreview(); }));
document.getElementById('btnMusicTest').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([generateMusicTestGcode()], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; 
  const key = getMusicKey(getSettings());
  const fileKey = customSongs[key] ? (customSongs[key].name.normalize('NFD').replace(/[^\w -]/g, '').trim().replace(/\s+/g, '_') || 'eigen') : key;
  a.download = `muziek_${fileKey}.gcode`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`${a.download} gedownload!`);
});
document.querySelectorAll('.setting-input').forEach(el => {
  el.addEventListener('change', () => { resizeCanvas(); rebuildPipeline(); });
});
document.getElementById('chkShowTravel').addEventListener('change', render);
document.getElementById('chkShowCorners').addEventListener('change', render);

document.getElementById('btnSimPlay').addEventListener('click', () => { if (state.simRunning) stopSim(false); else startSim(); });
document.getElementById('btnSimStop').addEventListener('click', () => stopSim(true));
document.getElementById('simSlider').addEventListener('input', e => {
  stopSim(false);
  state.simDist = (parseInt(e.target.value, 10) / 1000) * state.simTotalLen;
  updateSimUI(getSimPenPos(state.simDist));
  render();
});

document.getElementById('btnDownload').addEventListener('click', downloadGcode);
document.getElementById('btnCopy').addEventListener('click', copyGcode);
document.getElementById('btnModalCopy').addEventListener('click', () => copyText(gcodeView.files[gcodeView.at].text));
document.getElementById('btnModalDownload').addEventListener('click', () => { const f = gcodeView.files[gcodeView.at]; saveTextFile(f.text, f.name); });
document.getElementById('btnView').addEventListener('click', openGcodeView);
document.getElementById('btnCloseModal').addEventListener('click', () => {
  document.getElementById('gcodeModal').classList.add('hidden');
});

// Handschrift Studio Bindings (Tab 1, 2, 3)
const updateHwOutlineVis = () => {
  const fk = document.getElementById('hwTxtFont').value;
  const isSingle = ['my_handwriting', 'plotter_sans', 'plotter_narrow', 'plotter_mono', 'plotter_round'].includes(fk);
  document.getElementById('hwOutlineFillBox').classList.toggle('hidden', isSingle);
  updateCustomFontBadges();
};
['hwTxtInput', 'hwTxtFont', 'hwOutlineFill'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => { updateHwOutlineVis(); rebuildHwTextVectors(true); });
});

document.getElementById('hwBtnSample').addEventListener('click', () => {
  document.getElementById('hwTxtInput').value = 'De snelle bruine vos\nspringt over 123 luie honden!';
  rebuildHwTextVectors(true);
});

document.getElementById('hwBtnLongEssay').addEventListener('click', () => {
  document.getElementById('hwTxtInput').value =
    'Beste Pen Plotter,\n\n' +
    'Langere teksten of notities met de hand schrijven kost veel tijd. Door een langere tekst automatisch te verdelen over gelinieerde pagina-delen van 8 mm wordt het plotten van nette aantekeningen heel eenvoudig. Elke regel blijft exact op de schrijflijnen staan met natuurlijke lettervariatie.\n\n' +
    'Wanneer Deel 1 klaar is op je plotterbed, leg je eenvoudig een nieuw vel papier neer en plaats je Deel 2.';
  document.getElementById('hwLinedPreset').value = '8mm';
  applyHwLinedPreset('8mm', false);
  document.getElementById('hwChkAutoSplit').checked = true;
  hwState.activePart = 0;
  rebuildHwTextVectors(true);
  showToast('Voorbeeldtekst met 8 mm schrijflijnen & pagina-splitter geladen');
});

function applyHwLinedPreset(preset, doRebuild = true) {
  const isLined = preset !== 'none';
  document.getElementById('hwLinedParamsWrap').classList.toggle('hidden', !isLined);
  document.getElementById('hwLinedBadgeHint').textContent = isLined ? (preset === 'custom' ? 'Aangepast' : preset) : '';

  if (isLined) {
    if (preset === '7mm') document.getElementById('hwLinedSpacing').value = 7;
    else if (preset === '8mm') document.getElementById('hwLinedSpacing').value = 8;
    else if (preset === '10mm') document.getElementById('hwLinedSpacing').value = 10;

    const sp = parseFloat(document.getElementById('hwLinedSpacing').value) || 8;
    const suggestedSize = Number((sp * 0.62).toFixed(1));
    document.getElementById('hwFontSize').value = suggestedSize;
    document.getElementById('hwFontSizeVal').textContent = `${suggestedSize.toFixed(1)} mm`;

    document.getElementById('hwChkLockNotebook').checked = true;
    document.getElementById('hwChkWordWrap').checked = true;
    hwState.align = 'left';
    document.querySelectorAll('#hwAlignGroup button').forEach(b => b.classList.toggle('active', b.dataset.align === 'left'));
    updateA4ToggleButtonLabel();
  }
  if (doRebuild) rebuildHwTextVectors(true);
}

let bedBeforeA4 = [220, 246];
function updateA4ToggleButtonLabel() {
  const s = getSettings();
  const isA4 = (Math.round(s.bedX) === 210 && Math.round(s.bedY) === 297);
  const btn = document.getElementById('hwBtnToggleA4');
  if (btn) {
    btn.textContent = isA4 ? `Bed: ${bedBeforeA4[0]}×${bedBeforeA4[1]} mm` : 'A4: 210×297 mm';
  }
}

document.getElementById('hwBtnToggleA4').addEventListener('click', () => {
  const s = getSettings();
  const isA4 = (Math.round(s.bedX) === 210 && Math.round(s.bedY) === 297);
  if (isA4) {
    document.getElementById('setBedX').value = bedBeforeA4[0];
    document.getElementById('setBedY').value = bedBeforeA4[1];
    showToast(`Plotterbed ingesteld op ${bedBeforeA4[0]} × ${bedBeforeA4[1]} mm`);
  } else {
    bedBeforeA4 = [s.bedX, s.bedY];
    document.getElementById('setBedX').value = 210;
    document.getElementById('setBedY').value = 297;
    showToast('Plotterbed ingesteld op A4 (210 × 297 mm)');
  }
  updateA4ToggleButtonLabel();
  syncHwSheetInputsUI();
  resizeCanvas();
  rebuildPipeline();
  rebuildHwTextVectors(true);
  resizeHwPreviewCanvas();
});

document.querySelectorAll('.nudge-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const targetId = btn.dataset.target;
    const delta = parseFloat(btn.dataset.delta) || 0;
    const el = document.getElementById(targetId);
    if (!el) return;
    const min = el.min !== '' ? parseFloat(el.min) : -Infinity;
    const max = el.max !== '' ? parseFloat(el.max) : Infinity;
    const next = Math.max(min, Math.min(max, Number(((parseFloat(el.value) || 0) + delta).toFixed(2))));
    el.value = next;
    if (targetId === 'hwLinedYNudge') {
      document.getElementById('hwLinedYNudgeVal').textContent = `${next > 0 ? '+' : ''}${next.toFixed(1)} mm`;
    } else if (targetId === 'hwLinedXNudge') {
      document.getElementById('hwLinedXNudgeVal').textContent = `${next > 0 ? '+' : ''}${next.toFixed(1)} mm`;
    }
    rebuildHwTextVectors(true);
  });
});

document.getElementById('hwLinedYNudge').addEventListener('input', e => {
  const v = parseFloat(e.target.value) || 0;
  document.getElementById('hwLinedYNudgeVal').textContent = `${v > 0 ? '+' : ''}${v.toFixed(1)} mm`;
  rebuildHwTextVectors(true);
});

document.getElementById('hwLinedXNudge').addEventListener('input', e => {
  const v = parseFloat(e.target.value) || 0;
  document.getElementById('hwLinedXNudgeVal').textContent = `${v > 0 ? '+' : ''}${v.toFixed(1)} mm`;
  rebuildHwTextVectors(true);
});

document.getElementById('hwBtnTestLineAlignGcode').addEventListener('click', () => {
  const s = getSettings();
  const lc = getHwLinedConfig();
  const yd1 = Math.max(2, Math.min(s.bedY - 2, s.bedY - lc.topOffset + lc.yNudge));
  const yd10 = Math.max(2, Math.min(s.bedY - 2, yd1 - 9 * lc.spacing));
  const y1 = machY(s, yd1), y10 = machY(s, yd10);
  const baseLeft = lc.leftMargin + lc.xNudge;
  const xStart = Math.max(2, Math.min(s.bedX - 6, baseLeft - 6)) + s.offX;
  const xEnd = Math.max(2, Math.min(s.bedX - 2, baseLeft - 2)) + s.offX;

  const lines = [
    '; Marlin Pen Plotter Studio - Lijn-uitlijning Test (Lijn 1 & Lijn 10)',
    `; Bed: ${s.bedX}x${s.bedY} mm | Offset: X${fmt(s.offX)} Y${fmt(s.offY)} | TopOffset: ${lc.topOffset} mm | X-Nudge: ${lc.xNudge} mm | Y-Nudge: ${lc.yNudge} mm | Spacing: ${lc.spacing} mm`,
    'G21',
    'G90',
    `M280 P${s.servoPin} S${s.penUp} ; Pen omhoog`,
    `G4 P${s.delay}`,
    ...(s.useG92 ? [`G92 X${fmt(s.homeX)} Y${fmt(s.homeY)}`] : []),
    `G0 X${fmt(xStart)} Y${fmt(y1)} F${s.travelF} ; Ga naar Lijn 1`,
    'M400',
    `M280 P${s.servoPin} S${s.penDown} ; Pen omlaag Lijn 1`,
    `G4 P${s.delay}`,
    `G1 X${fmt(xEnd)} Y${fmt(y1)} F${s.drawF} ; Tikje Lijn 1`,
    'M400',
    `M280 P${s.servoPin} S${s.penUp} ; Pen omhoog`,
    `G4 P${s.delay}`,
    `G0 X${fmt(xStart)} Y${fmt(y10)} F${s.travelF} ; Ga naar Lijn 10`,
    'M400',
    `M280 P${s.servoPin} S${s.penDown} ; Pen omlaag Lijn 10`,
    `G4 P${s.delay}`,
    `G1 X${fmt(xEnd)} Y${fmt(y10)} F${s.drawF} ; Tikje Lijn 10`,
    'M400',
    `M280 P${s.servoPin} S${s.penUp} ; Pen omhoog`,
    `G4 P${s.delay}`,
    `G0 X${fmt(s.homeX)} Y${fmt(s.homeY)} F${s.travelF} ; Terug naar home`,
    'M400'
  ];
  if (s.useM282) lines.push(`M282 P${s.servoPin}`);
  if (s.useM84) lines.push('M84');

  const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'test_lijn1_en_lijn10.gcode';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('test_lijn1_en_lijn10.gcode gedownload!');
});

document.getElementById('hwLinedPreset').addEventListener('change', e => applyHwLinedPreset(e.target.value, true));
['hwLinedSpacing', 'hwLinedTopOffset', 'hwLinedLeftMargin', 'hwLinedRightMargin'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => rebuildHwTextVectors(true));
});
['hwChkLockNotebook', 'hwChkWordWrap', 'hwChkAutoSplit'].forEach(id => {
  document.getElementById(id).addEventListener('change', () => rebuildHwTextVectors(true));
});

document.getElementById('hwBtnPartPrev').addEventListener('click', () => {
  if (hwState.activePart > 0) { hwState.activePart--; rebuildHwTextVectors(true); }
});
document.getElementById('hwBtnPartNext').addEventListener('click', () => {
  if (hwState.activePart < hwState.parts.length - 1) { hwState.activePart++; rebuildHwTextVectors(true); }
});

document.getElementById('hwBtnBold').addEventListener('click', e => { e.currentTarget.classList.toggle('active'); rebuildHwTextVectors(true); });
document.getElementById('hwBtnRot90').addEventListener('click', () => {
  const el = document.getElementById('hwTextRot');
  const next = ((parseInt(el.value, 10) || 0) + 90) % 360;
  el.value = next; document.getElementById('hwRotVal').textContent = `${next}°`;
  rebuildHwTextVectors(true);
});
document.getElementById('hwFrameStyle').addEventListener('change', e => {
  document.getElementById('hwFramePadWrap').classList.toggle('hidden', e.target.value === 'none');
  rebuildHwTextVectors(true);
});
document.getElementById('hwBtnRerollSeed').addEventListener('click', () => { hwState.seed = Math.floor(Math.random() * 999999); rebuildHwTextVectors(true); });

const bindHwSlider = (id, valId, fmtFn, cb) => {
  document.getElementById(id).addEventListener('input', e => {
    document.getElementById(valId).textContent = fmtFn(e.target.value);
    cb(e.target.value);
  });
};
bindHwSlider('hwFontSize', 'hwFontSizeVal', v => `${Number(v).toFixed(1)} mm`, () => rebuildHwTextVectors(true));
bindHwSlider('hwLetterSpacing', 'hwLetterSpacingVal', v => `${Number(v).toFixed(1)} mm`, () => rebuildHwTextVectors(true));
bindHwSlider('hwWordSpacing', 'hwWordSpacingVal', v => `${Number(v).toFixed(1)} mm`, () => rebuildHwTextVectors(true));
bindHwSlider('hwLineHeight', 'hwLineHeightVal', v => `${Number(v).toFixed(2)}×`, () => rebuildHwTextVectors(true));
bindHwSlider('hwTextSlant', 'hwSlantVal', v => `${v}°`, () => rebuildHwTextVectors(true));
bindHwSlider('hwHatchSpacing', 'hwHatchSpacingVal', v => `${Number(v).toFixed(1)} mm`, () => rebuildHwTextVectors(true));
bindHwSlider('hwOrganicVar', 'hwOrganicVal', v => `${v}%`, () => rebuildHwTextVectors(true));
bindHwSlider('hwShapeVar', 'hwShapeVal', v => `${v}%`, () => rebuildHwTextVectors(true));
bindHwSlider('textVar', 'textVarVal', v => `${v}%`, () => {});
bindHwSlider('hwStrokeWobble', 'hwWobbleVal', v => `${v}%`, () => rebuildHwTextVectors(true));
bindHwSlider('hwTextArc', 'hwArcVal', v => `${v}%`, () => rebuildHwTextVectors(true));
bindHwSlider('hwTextRot', 'hwRotVal', v => `${v}°`, () => rebuildHwTextVectors(true));
bindHwSlider('hwFramePad', 'hwFramePadVal', v => `${v} mm`, () => rebuildHwTextVectors(true));

document.querySelectorAll('#hwAlignGroup button').forEach(btn => {
  btn.addEventListener('click', () => {
    hwState.align = btn.dataset.align;
    document.querySelectorAll('#hwAlignGroup button').forEach(b => b.classList.toggle('active', b === btn));
    rebuildHwTextVectors(true);
  });
});

document.getElementById('hwPosX').addEventListener('input', e => { hwState.textBox.x = parseFloat(e.target.value) || 0; updateHwWorldPathsFromTextBox(); });
document.getElementById('hwPosY').addEventListener('input', e => { hwState.textBox.y = parseFloat(e.target.value) || 0; updateHwWorldPathsFromTextBox(); });
document.getElementById('hwBtnCenterBed').addEventListener('click', () => {
  const bed = getSettings();
  hwState.textBox.x = (bed.bedX - hwState.textBox.w) / 2;
  hwState.textBox.y = (bed.bedY - hwState.textBox.h) / 2;
  syncHwPositionInputs(); updateHwWorldPathsFromTextBox();
});
document.getElementById('hwBtnFitBed').addEventListener('click', () => {
  const bed = getSettings();
  const maxW = Math.max(20, bed.bedX - 24), maxH = Math.max(20, bed.bedY - 24);
  const aspect = hwState.textBox.w / Math.max(0.1, hwState.textBox.h);
  let w = maxW, h = w / aspect;
  if (h > maxH) { h = maxH; w = h * aspect; }
  hwState.textBox = { x: (bed.bedX - w) / 2, y: (bed.bedY - h) / 2, w, h };
  syncHwPositionInputs(); updateHwWorldPathsFromTextBox();
});

// Pen Hoogte & Verticale Positie (Omhoog / Omlaag) Event Bindings
document.getElementById('hwYOffsetSlider').addEventListener('input', e => setHwVerticalOffset(parseFloat(e.target.value)));
document.getElementById('hwYOffsetNum').addEventListener('input', e => setHwVerticalOffset(parseFloat(e.target.value)));
document.getElementById('hwBtnNudgeDown').addEventListener('click', () => setHwVerticalOffset((hwState.lastYOffset || 0) - 1));
document.getElementById('hwBtnNudgeUp').addEventListener('click', () => setHwVerticalOffset((hwState.lastYOffset || 0) + 1));
document.getElementById('hwBtnResetYOffset').addEventListener('click', () => { hwState.lineOffsetIndex = 0; setHwVerticalOffset(0); });

document.getElementById('hwPenDownSlider').addEventListener('input', e => {
  applyHwPenServoAngles(e.target.value, document.getElementById('hwPenUpNum').value);
});
document.getElementById('hwPenDownNum').addEventListener('input', e => {
  applyHwPenServoAngles(e.target.value, document.getElementById('hwPenUpNum').value);
});
document.getElementById('hwPenUpSlider').addEventListener('input', e => {
  applyHwPenServoAngles(document.getElementById('hwPenDownNum').value, e.target.value);
});
document.getElementById('hwPenUpNum').addEventListener('input', e => {
  applyHwPenServoAngles(document.getElementById('hwPenDownNum').value, e.target.value);
});

document.getElementById('hwBtnCopyServoTest').addEventListener('click', () => {
  const ta = document.createElement('textarea');
  ta.value = generatePenHeightTestGcode();
  ta.style.position = 'fixed'; ta.style.left = '-9999px';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); showToast('Pen-hoogte test G-code gekopieerd!'); }
  catch { showToast('Kopiëren mislukt'); }
  document.body.removeChild(ta);
});

document.getElementById('hwBtnDownloadServoTest').addEventListener('click', () => {
  const blob = new Blob([generatePenHeightTestGcode()], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'pen_hoogte_test.gcode';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('pen_hoogte_test.gcode gedownload!');
});

// Send Tab 1 Text to Main Bed
document.getElementById('hwBtnSendToMainBed').addEventListener('click', () => {
  const label = hwState.parts.length > 1
    ? `Deel ${hwState.activePart + 1} op het plotterbed geplaatst!`
    : 'Handschrift / tekst op het plotterbed geplaatst!';
  sendPathsToMainPlotterBed(hwState.finalPaths, label);
});

document.getElementById('hwBtnSendAllPartsToBed').addEventListener('click', () => {
  if (!hwState.parts.length) return;
  const bed = getSettings();
  const lc = getHwLinedConfig();
  let placed = 0;
  hwState.parts.forEach((partLines, idx) => {
    const res = generateHwTextLocalSpace(partLines, idx);
    if (!res || !res.normPaths.length) return;
    const bx = lc.lockNotebook ? Math.max(0, Math.min(bed.bedX - res.w, res.lockedX)) : Math.max(0, (bed.bedX - res.w) / 2);
    const by = lc.lockNotebook ? Math.max(0, Math.min(bed.bedY - res.h, res.lockedY)) : Math.max(0, (bed.bedY - res.h) / 2);
    const paths = mapPathsKeepFill(res.normPaths, poly => poly.map(p => ({ x: bx + p.nx * res.w, y: by + p.ny * res.h })));
    const obj = createObjectFromPaths('text', paths);
    state.drawnObjects.push(obj);
    placed++;
  });
  if (placed > 0) {
    closeHwStudio();
    setTool('select');
    selectObject(state.drawnObjects[state.drawnObjects.length - 1].id);
    rebuildPipeline();
    showToast(`${placed} pagina-delen op het plotterbed geplaatst!`);
  }
});

// Optional SVG Download inside Studio
function generateHwSvgString(paths, forceFullBed = false) {
  const bed = getSettings();
  const mode = forceFullBed ? 'bed' : document.getElementById('hwExportMode').value;
  let W = bed.bedX, H = bed.bedY, offX = 0, offY = 0;
  if (mode === 'tight' && paths.length > 0) {
    const b = getBounds(paths);
    const pad = 1.0;
    W = Math.max(2, b.w + pad * 2); H = Math.max(2, b.h + pad * 2);
    offX = b.minX - pad; offY = b.minY - pad;
  }
  const lines = [];
  for (const poly of paths) {
    if (poly.length < 2) continue;
    let d = `M ${fmt(poly[0].x - offX)} ${fmt(H - (poly[0].y - offY))}`;
    for (let i = 1; i < poly.length; i++) d += ` L ${fmt(poly[i].x - offX)} ${fmt(H - (poly[i].y - offY))}`;
    lines.push(`  <path d="${d}" fill="none" stroke="#1e3a8a" stroke-width="0.4" stroke-linecap="round" stroke-linejoin="round" />`);
  }
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(W)}mm" height="${fmt(H)}mm" viewBox="0 0 ${fmt(W)} ${fmt(H)}">`,
    ...lines,
    `</svg>`
  ].join('\n') + '\n';
}

function downloadHwSvgFile(svgText, fileName) {
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`${fileName} gedownload!`);
}

document.getElementById('hwBtnDownloadSvg').addEventListener('click', () => {
  if (!hwState.finalPaths.length) { showToast('Geen lijnen om te downloaden'); return; }
  downloadHwSvgFile(generateHwSvgString(hwState.finalPaths), 'handschrift_tekst.svg');
});

// Tab 2: Sheet Builder Bindings
const applyHwSheetPreset = (val) => {
  state.sheetCfg.preset = val;
  if (SHEET_PRESETS[val]) {
    state.sheetCfg.chars = SHEET_PRESETS[val].chars;
    state.sheetCfg.cols = SHEET_PRESETS[val].cols;
    state.sheetCfg.rows = Math.ceil(parseSheetCharList(state.sheetCfg.chars).length / state.sheetCfg.cols);
  }
  saveSheetCfg(); syncHwSheetInputsUI();
  if (hwState.tab === 'sheet') rebuildHwSheetPreview();
  if (hwState.tab === 'upload') { renderHwUploadOverlay(); renderHwGlyphLibrary(); }
};
document.getElementById('hwSheetPreset').addEventListener('change', e => applyHwSheetPreset(e.target.value));
document.getElementById('hwUploadPreset').addEventListener('change', e => applyHwSheetPreset(e.target.value));

const onHwCharsEdited = (val) => {
  state.sheetCfg.preset = 'custom';
  state.sheetCfg.chars = val;
  const n = parseSheetCharList(val).length;
  state.sheetCfg.rows = Math.max(1, Math.ceil(n / Math.max(1, state.sheetCfg.cols)));
  saveSheetCfg(); syncHwSheetInputsUI();
  if (hwState.tab === 'sheet') rebuildHwSheetPreview();
  if (hwState.tab === 'upload') { renderHwUploadOverlay(); renderHwGlyphLibrary(); }
};
document.getElementById('hwSheetCharsInput').addEventListener('input', e => onHwCharsEdited(e.target.value));
document.getElementById('hwUploadCharsInput').addEventListener('input', e => onHwCharsEdited(e.target.value));

const onHwColsEdited = (val) => {
  state.sheetCfg.cols = Math.max(4, Math.min(14, parseInt(val, 10) || 10));
  state.sheetCfg.rows = Math.max(1, Math.ceil(parseSheetCharList(state.sheetCfg.chars).length / state.sheetCfg.cols));
  saveSheetCfg(); syncHwSheetInputsUI();
  if (hwState.tab === 'sheet') rebuildHwSheetPreview();
  if (hwState.tab === 'upload') renderHwUploadOverlay();
};
const onHwRowsEdited = (val) => {
  state.sheetCfg.rows = Math.max(1, Math.min(16, parseInt(val, 10) || 7));
  saveSheetCfg(); syncHwSheetInputsUI();
  if (hwState.tab === 'sheet') rebuildHwSheetPreview();
  if (hwState.tab === 'upload') renderHwUploadOverlay();
};
document.getElementById('hwSheetCols').addEventListener('input', e => onHwColsEdited(e.target.value));
document.getElementById('hwUploadCols').addEventListener('input', e => onHwColsEdited(e.target.value));
document.getElementById('hwSheetRows').addEventListener('input', e => onHwRowsEdited(e.target.value));
document.getElementById('hwUploadRows').addEventListener('input', e => onHwRowsEdited(e.target.value));

document.getElementById('hwBtnAutoGrid').addEventListener('click', () => {
  const n = Math.max(1, parseSheetCharList(state.sheetCfg.chars).length);
  state.sheetCfg.cols = Math.max(4, Math.min(14, Math.ceil(Math.sqrt(n * 1.35))));
  state.sheetCfg.rows = Math.ceil(n / state.sheetCfg.cols);
  saveSheetCfg(); syncHwSheetInputsUI(); rebuildHwSheetPreview();
});
document.getElementById('hwSheetMargin').addEventListener('input', e => {
  state.sheetCfg.margin = Math.max(4, Math.min(35, parseFloat(e.target.value) || 12));
  saveSheetCfg(); rebuildHwSheetPreview();
});
['hwChkBrackets', 'hwChkCornerLabels', 'hwChkBaselineTicks', 'hwChkSerpentine'].forEach(id => {
  document.getElementById(id).addEventListener('change', rebuildHwSheetPreview);
});

document.getElementById('hwBtnSendSheetToBed').addEventListener('click', () => {
  sendPathsToMainPlotterBed(generatePlotterSheetPaths(), 'Oefenvel op het plotterbed geplaatst! Download nu de G-code.');
});
document.getElementById('hwBtnDownloadSheetSvg').addEventListener('click', () => {
  downloadHwSvgFile(generateHwSvgString(generatePlotterSheetPaths(), true), 'mijn_handschrift_oefenvel.svg');
});
document.getElementById('hwBtnNextToUpload').addEventListener('click', () => setHwTab('upload'));

// Tab 3: Upload & Extraction Bindings
const hwUploadDrop = document.getElementById('hwUploadDropZone');
const hwCenterDrop = document.getElementById('hwCenterEmptyDrop');
const hwUploadFile = document.getElementById('hwUploadFileInput');

hwUploadDrop.addEventListener('click', () => hwUploadFile.click());
hwCenterDrop.addEventListener('click', e => { if (e.target.id !== 'hwBtnLoadDemoSheet') hwUploadFile.click(); });
document.getElementById('hwBtnLoadDemoSheet').addEventListener('click', e => { e.stopPropagation(); loadHwDemoHandwrittenSheet(); });

[hwUploadDrop, hwCenterDrop, hwUploadStage].forEach(el => {
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('dragover'); });
  el.addEventListener('dragleave', () => el.classList.remove('dragover'));
  el.addEventListener('drop', e => {
    e.preventDefault(); el.classList.remove('dragover');
    if (e.dataTransfer.files[0]) loadHwUploadedPhoto(e.dataTransfer.files[0]);
  });
});
hwUploadFile.addEventListener('change', e => { if (e.target.files[0]) { loadHwUploadedPhoto(e.target.files[0]); e.target.value = ''; } });

bindHwSlider('hwExtThresh', 'hwExtThreshVal', v => v, () => scheduleHwOverlayRender(30));
bindHwSlider('hwExtInset', 'hwExtInsetVal', v => `${v}%`, () => scheduleHwOverlayRender(30));
bindHwSlider('hwExtMask', 'hwExtMaskVal', v => `${v}%`, () => scheduleHwOverlayRender(30));
bindHwSlider('hwExtSimplify', 'hwExtSimplifyVal', v => Number(v).toFixed(2), () => {});
bindHwSlider('hwExtMinLen', 'hwExtMinLenVal', v => `${Number(v).toFixed(1)} px`, () => {});
['hwExtLocalNorm', 'hwExtMorphClose', 'hwOvShowGrid', 'hwOvShowMask', 'hwOvShowVec'].forEach(id => {
  document.getElementById(id).addEventListener('change', () => scheduleHwOverlayRender(20));
});

document.getElementById('hwBtnOtsuThresh').addEventListener('click', runHwOtsuAutoThreshold);
document.getElementById('hwBtnExtractAll').addEventListener('click', extractAndSaveHwCustomSheet);
document.getElementById('hwBtnResetCorners').addEventListener('click', () => {
  hwState.corners = [{ u: 0.06, v: 0.06 }, { u: 0.94, v: 0.06 }, { u: 0.94, v: 0.94 }, { u: 0.06, v: 0.94 }];
  renderHwUploadOverlay();
});
document.getElementById('hwBtnRotatePhoto').addEventListener('click', rotateHwPhoto90);
document.getElementById('hwBtnClearPhoto').addEventListener('click', () => {
  hwState.photoCanvasSrc = null; hwState.photoImgData = null; hwState.lastExtractedPreview = [];
  hwUploadCanvas.classList.add('hidden');
  document.getElementById('hwDetectedCountBadge').classList.add('hidden');
  document.getElementById('hwCenterEmptyDrop').classList.remove('hidden');
});

document.getElementById('hwTestInput').addEventListener('input', renderHwTestCanvas);
document.getElementById('hwBtnExportJson').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state.customGlyphs, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'mijn_handschrift_font.json';
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  showToast('mijn_handschrift_font.json geëxporteerd!');
});
document.getElementById('hwBtnImportJson').addEventListener('click', () => document.getElementById('hwJsonFileInput').click());
document.getElementById('hwJsonFileInput').addEventListener('change', e => {
  const f = e.target.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const parsed = JSON.parse(ev.target.result);
      if (parsed && typeof parsed === 'object') {
        state.customGlyphs = parsed; saveCustomFont(); renderHwGlyphLibrary(); renderHwTestCanvas();
        showToast('Eigen handschrift geïmporteerd!');
      }
    } catch { showToast('Ongeldig JSON-bestand'); }
  };
  reader.readAsText(f); e.target.value = '';
});
document.getElementById('hwBtnClearFont').addEventListener('click', () => {
  state.customGlyphs = {}; saveCustomFont(); renderHwGlyphLibrary(); renderHwTestCanvas();
  showToast('Mijn Handschrift gewist');
});
document.getElementById('hwBtnUseFontInText').addEventListener('click', () => {
  document.getElementById('hwTxtFont').value = 'my_handwriting';
  updateHwOutlineVis();
  setHwTab('text');
});

// Resize & Boot
updateSpacingVisibility();
window.addEventListener('resize', () => {
  resizeCanvas();
  if (hwState.open) {
    if (hwState.tab === 'upload' && hwState.photoCanvasSrc) renderHwUploadOverlay();
    else resizeHwPreviewCanvas();
  }
});

window.addEventListener('load', () => {
  loadStorage();
  updateHwOutlineVis();
  rebuildHwTextVectors(false);
  if (!getHwLinedConfig().lockNotebook) {
    const bed = getSettings();
    hwState.textBox.x = Math.max(0, (bed.bedX - hwState.textBox.w) / 2);
    hwState.textBox.y = Math.max(0, (bed.bedY - hwState.textBox.h) / 2);
    syncHwPositionInputs();
    updateHwWorldPathsFromTextBox();
  }
  resizeCanvas();
  rebuildPipeline();
});
  

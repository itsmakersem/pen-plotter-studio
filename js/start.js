// Pen Plotter Studio: Shortcuts and language start-up
// Sneltoets: Ctrl+Z = ongedaan, Escape sluit het G-code-venster
window.addEventListener('keydown', e => {
  const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing && !hwState.open && !window.__artStudioOpen) {
    e.preventDefault(); document.getElementById('btnUndo').click();
  }
  if (e.key === 'Escape') document.getElementById('gcodeModal').classList.add('hidden');
});

// Taal: keuzelijst vullen en vertaling starten (na de mappen, die de Nederlandse namen gebruiken)
(() => {
  const sel = document.getElementById('langSelect');
  for (const l of PlotterLang.list) {
    const o = document.createElement('option');
    o.value = l.code; o.textContent = l.name; o.className = 'no-translate'; sel.append(o);
  }
  const show = () => { document.getElementById('sum-lang').textContent = PlotterLang.list.find(l => l.code === PlotterLang.current).name; };
  PlotterLang.start();
  const file = document.getElementById('gcodeFileName');
  if (file.value === 'tekening' && PlotterLang.current !== 'nl') file.value = 'drawing';
  sel.value = PlotterLang.choice; show();
  rebuildPipeline();
  sel.addEventListener('change', () => { PlotterLang.set(sel.value); show(); rebuildPipeline(); });
})();

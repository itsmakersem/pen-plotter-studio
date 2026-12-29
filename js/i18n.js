// Pen Plotter Studio: languages
// The app itself is written in Dutch. Every text on the page is looked up in the chosen
// language file (lang/xx.js) and replaced. New texts are picked up automatically.
const PlotterLang = (() => {
  const KEY = 'plotter_lang_v1';
  const NUM = /-?\d+(?:[.,:]\d+)*/g;
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const langs = { nl: { name: 'Nederlands', text: {}, patterns: [] } };
  const missing = new Set();               // texts without a translation, handy for translators
  const seenText = new WeakMap(), seenAttr = new WeakMap();
  let current = 'nl', choice = 'auto', cache = new Map(), observer = null;

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function add(code, name, text) {
    const patterns = [];
    for (const [from, to] of Object.entries(text)) {
      if (!from.includes('{*}')) continue;
      const kinds = from.match(/\{\*?\}/g);
      const re = from.split(/\{\*?\}/).map(escapeRe).reduce((a, part, i) => a + (kinds[i - 1] === '{*}' ? '(.+)' : '(-?\\d+(?:[.,:]\\d+)*)') + part);
      patterns.push({ re: new RegExp('^' + re + '$'), to, quoted: from.includes('"{*}"') });
    }
    patterns.sort((a, b) => b.re.source.length - a.re.source.length);
    langs[code] = { name, text, patterns };
  }

  const fill = (to, values) => { let i = 0; return to.replace(/\{\*?\}/g, () => values[i++] ?? ''); };

  function find(s) {
    const L = langs[current];
    if (Object.hasOwn(L.text, s)) return L.text[s];
    const key = s.replace(NUM, '{}');
    if (Object.hasOwn(L.text, key)) return fill(L.text[key], s.match(NUM) || []);
    for (const p of L.patterns) {
      const m = p.re.exec(s);
      if (m) return fill(p.to, m.slice(1).map(v => p.quoted ? v : find(v) ?? v));
    }
    for (const sep of [' · ', ', ']) {     // "Shortest route, 2x per line": translate the parts
      if (!s.includes(sep)) continue;
      const parts = s.split(sep).map(p => find(p));
      if (parts.some(p => p !== null)) return s.split(sep).map((p, i) => parts[i] ?? p).join(sep);
    }
    return null;
  }

  // Translate one text. Unknown texts stay as they are.
  function tr(text) {
    if (current === 'nl' || typeof text !== 'string') return text;
    if (cache.has(text)) return cache.get(text);
    const core = text.replace(/\s+/g, ' ').trim();
    let out = text;
    if (/\p{L}{2}/u.test(core)) {
      const hit = find(core);
      if (hit === null) missing.add(core);
      else out = text.match(/^\s*/)[0] + hit + text.match(/\s*$/)[0];
    }
    if (cache.size > 4000) cache.clear();
    cache.set(text, out);
    return out;
  }

  const skip = (el) => !el || /^(SCRIPT|STYLE|TEXTAREA)$/.test(el.tagName) || el.closest('.no-translate, #gcodeText, #imgFileName');

  function doText(node) {
    if (skip(node.parentElement)) return;
    const seen = seenText.get(node);
    const src = seen && seen.out === node.nodeValue ? seen.src : node.nodeValue;
    const out = tr(src);
    seenText.set(node, { src, out });
    if (out !== node.nodeValue) node.nodeValue = out;
  }
  function doAttr(el, name) {
    const value = el.getAttribute(name);
    if (!value || el.closest('.no-translate')) return;
    const all = seenAttr.get(el) || {}, seen = all[name];
    const src = seen && seen.out === value ? seen.src : value;
    const out = tr(src);
    all[name] = { src, out }; seenAttr.set(el, all);
    if (out !== value) el.setAttribute(name, out);
  }
  function walk(root) {
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) doText(w.currentNode);
    for (const a of ATTRS) {
      if (root.hasAttribute(a)) doAttr(root, a);
      root.querySelectorAll(`[${a}]`).forEach(el => doAttr(el, a));
    }
  }

  function pick(wanted) {
    if (wanted && wanted !== 'auto' && langs[wanted]) return wanted;
    for (const l of navigator.languages || [navigator.language || 'en']) {
      const code = l.toLowerCase().split('-')[0];
      if (langs[code]) return code;
    }
    return 'en';
  }
  function apply() {
    current = pick(choice);
    cache = new Map();
    document.documentElement.lang = current;
    walk(document.body);
  }
  function set(code) {
    choice = code;
    try { localStorage.setItem(KEY, code); } catch {}
    apply();
  }
  function start() {
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch {}
    choice = saved || (window.PLOTTER_CONFIG && window.PLOTTER_CONFIG.language) || 'auto';
    if (choice !== 'auto' && !langs[choice]) choice = 'auto';
    const ask = window.confirm.bind(window);
    window.confirm = (msg) => ask(tr(msg));
    apply();
    observer = new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doAttr(m.target, m.attributeName);
        else m.addedNodes.forEach(walk);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  return { add, tr, set, start, missing, get current() { return current; }, get choice() { return choice; }, get list() { return Object.entries(langs).map(([code, l]) => ({ code, name: l.name })); } };
})();
const tr = PlotterLang.tr;

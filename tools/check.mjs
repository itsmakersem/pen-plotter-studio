// Checks the language files. Run: node tools/check.mjs
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const dir = new URL('../lang/', import.meta.url);
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const langs = {};
let errors = 0;
const fail = (msg) => { errors++; console.error('ERROR  ' + msg); };

for (const file of readdirSync(dir).filter(f => f.endsWith('.js'))) {
  try {
    vm.runInNewContext(readFileSync(new URL(file, dir), 'utf8'), {
      PlotterLang: { add: (code, name, text) => { langs[code] = text; if (file !== code + '.js') fail(`${file}: the code "${code}" does not match the file name`); } }
    });
  } catch (e) { fail(`${file}: ${e.message}`); }
  if (!index.includes(`lang/${file}`)) fail(`${file} is not loaded in index.html`);
}

const count = (s, what) => s.split(what).length - 1;
for (const [code, text] of Object.entries(langs)) {
  let todo = 0;
  for (const key of Object.keys(langs.en)) if (!text[key]) { todo++; console.warn(`TODO   ${code}: ${key}`); }
  for (const [key, value] of Object.entries(text)) {
    if (!(key in langs.en)) fail(`${code}: unknown text "${key}"`);
    for (const p of ['{}', '{*}']) if (count(key, p) !== count(value, p)) fail(`${code}: "${value}" needs ${count(key, p)}x ${p}`);
  }
  console.log(`${code}: ${Object.keys(text).length} texts, ${todo} to translate`);
}
if (errors) { console.error(`${errors} error(s)`); process.exit(1); }
console.log('All good');

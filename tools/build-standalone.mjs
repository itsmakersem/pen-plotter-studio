// Makes one single file with everything inside: dist/pen-plotter-studio.html
// Run: node tools/build-standalone.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
let html = read('index.html');
html = html.replace(/<link rel="stylesheet" href="([^"]+)" \/>/g, (m, f) => `<style>\n${read(f)}</style>`);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, f) => `<script>\n${read(f).replace(/<\/script/gi, '<\\/script')}</script>`);
mkdirSync(new URL('dist/', root), { recursive: true });
writeFileSync(new URL('dist/pen-plotter-studio.html', root), html);
console.log(`dist/pen-plotter-studio.html (${Math.round(html.length / 1024)} KB)`);

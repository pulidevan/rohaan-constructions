// Page-weight budget check on the built site (dist/). Mirrors what a mobile browser downloads on first load:
// HTML + linked JS + preloaded/eager images (smallest AVIF candidate ≥ 412px × 2.625 DPR is approximated by the 768w/1080w AVIF) + fonts used.
import { readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const DIST = 'dist';
const gz = (p) => gzipSync(readFileSync(p), { level: 9 }).length;
const size = (p) => statSync(p).size;
const pages = ['index.html', 'projects/index.html', 'projects/rohaan-elite/index.html', 'thank-you/index.html', 'privacy-policy/index.html', '404.html',
  ...['rohaan-elite', 'rohaan-daisy-garden', 'rohaan-lily-garden', 'rohaan-tulip-garden', 'rohaan-crest', 'premium-plots-perumbakkam'].map((s) => `lp/${s}/index.html`)];

let fail = 0;
const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log('page'.padEnd(44), 'html(gz)', '  js(gz)', '   css*', '  fonts', ' images', '   TOTAL');
for (const page of pages) {
  const html = readFileSync(join(DIST, page), 'utf8');
  const htmlGz = gzipSync(html, { level: 9 }).length;
  const js = [...html.matchAll(/<script[^>]+src="(\/_astro\/[^"]+\.js)"/g)].map((m) => m[1]);
  // follow static imports of each module
  const seen = new Set();
  const walk = (u) => { if (seen.has(u)) return; seen.add(u); const src = readFileSync(join(DIST, u), 'utf8'); for (const m of src.matchAll(/from\s*"\.\/([^"]+\.js)"/g)) walk('/_astro/' + m[1]); };
  js.forEach(walk);
  const jsGz = [...seen].reduce((a, u) => a + gz(join(DIST, u)), 0);
  const inlineJs = [...html.matchAll(/<script(?![^>]*src=)(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('');
  const inlineJsGz = inlineJs ? gzipSync(inlineJs).length : 0;
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('');
  const fonts = [...new Set([...html.matchAll(/\/_astro\/[^)"']+\.woff2/g)].map((m) => m[0]))];
  // fonts actually needed on first paint: Fraunces 600 + Manrope 400/600/700 (all used on every page)
  const fontBytes = fonts.reduce((a, f) => a + size(join(DIST, f)), 0);
  // eager images: the AVIF candidate a 412px-wide, DPR 2.6 phone would pick (~1080w) – a conservative upper bound
  const eager = [...html.matchAll(/<picture>\s*<source type="image\/avif" srcset="([^"]+)"[^>]*>(?:(?!<\/picture>)[\s\S])*?loading="eager"/g)];
  let imgBytes = 0;
  for (const m of eager) {
    const cands = m[1].split(',').map((s) => s.trim().split(' ')[0]);
    const pick = cands.find((c) => /_/.test(c)) && cands[Math.min(cands.length - 1, 2)];
    imgBytes += size(join(DIST, pick));
  }
  // logo (eager <img> webp in nav)
  const logo = html.match(/src="(\/_astro\/logo[^"]+\.webp)"/);
  if (logo) imgBytes += size(join(DIST, logo[1]));
  const total = htmlGz + jsGz + fontBytes + imgBytes;
  const limit = page.startsWith('lp/') ? 200 * 1024 : 350 * 1024;
  const jsTotal = jsGz + inlineJsGz;
  const ok = total < limit && jsTotal < 15 * 1024 && css.length < 25 * 1024;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${page.padEnd(39)} ${kb(htmlGz).padStart(8)} ${kb(jsTotal).padStart(8)} ${kb(css.length).padStart(8)} ${kb(fontBytes).padStart(8)} ${kb(imgBytes).padStart(8)} ${kb(total).padStart(9)}  (limit ${kb(limit)})`);
}
console.log('* CSS is inlined in the HTML (raw size shown, limit 25 KB); it is already counted in html(gz).');
process.exit(fail ? 1 : 0);

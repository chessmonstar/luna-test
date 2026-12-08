// The info pages reader and the old-link check.
import * as cheerio from 'cheerio';
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseInfoPage, headingIds } from '../scripts/parse.mjs';
import { check, fileFor, readPage, reportPage } from '../scripts/check-links.mjs';

let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const O = 'https://lunacycle.com';

// ---------- an info page (Cornerstone web page) ----------
const ship = parseInfoPage(cheerio.load(readFileSync('test/fixtures/info-shipping.html', 'utf8')), O, O + '/shipping/');
ok(ship.title === 'Shipping', 'info title: ' + ship.title);
ok(!/<h2[^>]*>Shipping<\/h2>/.test(ship.html), 'heading that repeats the title is dropped');
ok(!/script|alert|<form|<input|iframe|evil/.test(ship.html), 'info page sanitized: ' + ship.html);
ok(ship.html.includes('href="https://lunacycle.com/returns/"'), 'links made absolute');
ok(ship.html.includes('stencil/1280w/uploaded_images/box.jpg'), 'store image points at the CDN');
ok(ship.html.includes('<h2 id="small-print">Small print</h2>') === false && ship.html.includes('<h5>Small print</h5>'), 'with three or more h2 sections the small headings stay small');
ok(ship.toc.map((t) => t.id).join() === 'bikes,parts,alaska-and-hawaii,parts-2', 'heading ids: ' + ship.toc.map((t) => t.id).join());
ok(ship.html.includes('<h2 id="alaska-and-hawaii">'), 'ids on the headings');
ok(/^We ship from El Segundo, California\. Bikes Bikes ship/.test(ship.desc), 'summary keeps words apart: ' + ship.desc);
ok(ship.words > 20, 'word count');

// a blog post at its own address (lunacycle.com/financing)
const fin = parseInfoPage(cheerio.load(readFileSync('test/fixtures/info-financing.html', 'utf8')), O, O + '/financing/');
ok(fin.title === 'How to set up a payment plan for your Luna bike', 'post-style title: ' + fin.title);
ok(fin.html.includes('Affirm') && fin.html.includes('[[yt:abcdefghijk]]'), 'post-style body + video marker: ' + fin.html);

// sections marked with h6 (the store's returns page) become h2 sections
const ret = parseInfoPage(cheerio.load('<main class="page"><h1 class="page-heading">Returns</h1><div class="page-content"><h6>Where and How:</h6><p>a</p><h6>For our Complete Bikes</h6><p>b</p><h6>Regarding Refunds</h6><p>c</p></div></main>'), O, O + '/returns/');
ok(ret.toc.length === 3 && ret.toc[1].id === 'for-our-complete-bikes', 'small section headings become h2: ' + JSON.stringify(ret.toc));

// nothing to read
const none = parseInfoPage(cheerio.load('<html><body><p>hi</p></body></html>'), O, O + '/x/');
ok(!none.html || none.html.length < 20, 'an empty page gives no body');

// heading ids again (the builder runs this after its own link rewrite)
const h = headingIds('<h2>1. Who we are</h2><p>x</p><h2>Who we are</h2><h2></h2>');
ok(h.toc.length === 2 && h.toc[0].id === 's-1-who-we-are' && h.toc[1].id === 'who-we-are', 'ids from numbers and words: ' + JSON.stringify(h.toc));

// ---------- the old-link check ----------
const dir = join(tmpdir(), 'lt-check-' + process.pid);
rmSync(dir, { recursive: true, force: true });
const put = (path, html) => { const f = fileFor(path, dir); mkdirSync(f.slice(0, f.lastIndexOf('/')), { recursive: true }); writeFileSync(f, html); };
const page = (canon, title = 'Page') => `<!doctype html><html><head><title>${title} | Luna Cycle (test site)</title><link rel="canonical" href="https://lunacycle.com${canon}"></head><body>x</body></html>`;
put('/', page('/', 'Home'));
put('/talaria-xxx-pro/', page('/talaria-xxx-pro/', 'Talaria XXX Pro'));
put('/brands/SU%252dRON.html', page('/brands/SU%252dRON.html', 'SUR-RON'));
put('/brands/Bafang.html', page('/brands/', 'Bafang'));
put('/xxx-pro-parts/', '<!doctype html><html><head><title>XXX Pro parts</title><meta http-equiv="refresh" content="0; url=/luna-test/xxx-oem-parts/?bike=pro"><link rel="canonical" href="/luna-test/xxx-oem-parts/?bike=pro"></head></html>');
put('/financing/', page('/financing/', 'Financing'));
ok(fileFor('/brands/SU%252dRON.html', dir).endsWith('/brands/SU%2dRON.html'), 'file name decoded once');
ok(fileFor('/financing', dir).endsWith('/financing/index.html'), 'folder address');
ok(readPage(page('/a/', 'A &amp; B')).title === 'A & B', 'page title read');

const sm = { fetchedAt: '2026-11-29T00:00:00Z', types: { pages: ['/'], products: ['/talaria-xxx-pro/', '/gone-product/'], brands: ['/brands/SU%252dRON.html', '/brands/Bafang.html'], categories: ['/xxx-pro-parts/'], news: ['/financing/'] } };
process.env.BASE_PATH = '/luna-test/';
const r = await check(sm, { out: dir, hidden: ['/about-us/', '/financing/'] });
const st = Object.fromEntries(r.rows.map((x) => [x.path, x.status]));
ok(st['/'] === 'ok' && st['/talaria-xxx-pro/'] === 'ok' && st['/brands/SU%252dRON.html'] === 'ok', 'same page, same address: ' + JSON.stringify(st));
ok(st['/gone-product/'] === 'missing' && st['/about-us/'] === 'missing', 'no page');
ok(st['/brands/Bafang.html'] === 'canonical', 'canonical points elsewhere');
ok(st['/xxx-pro-parts/'] === 'redirect', 'redirect page');
ok(r.total === 8 && r.ok === 4 && r.missing === 2 && r.redirect === 1 && r.canonical === 1, 'counts: ' + JSON.stringify({ t: r.total, ok: r.ok, m: r.missing }));
ok(r.rows.filter((x) => x.path === '/financing/').length === 1, 'an address listed twice is checked once');
const hidden = r.byType.find((t) => t.type === 'hidden');
ok(hidden && hidden.total === 1 && hidden.missing === 1, 'pages not in the sitemap get their own row');
const html = reportPage(r, '/luna-test/');
ok(html.includes('noindex') && html.includes('Old-link check') && html.includes('/gone-product/') && html.includes('href="/luna-test/site.css"'), 'report page');
ok(!/<script/i.test(html), 'report page runs no script');
rmSync(dir, { recursive: true, force: true });

// ---------- parts apps: newer data than the live theme's, and the chunk's modules ----------
{
  const { withData, newerVersion, entryModules, moduleNeeds } = await import('../scripts/parts.mjs');
  const enc = (d) => JSON.stringify(d).replace(/[\\']/g, '\\$&');
  const chunk = (d) => `"use strict";(self.w=self.w||[]).push([[885],{6216(a,e,t){t.d(e,{A:()=>o})},6251(a,e,t){var n=t(8571);var s=t(6216);const l=JSON.parse('${enc(d)}')}}]);`;
  const live = chunk({ version: 'theme-1.12.0', note: "it's live" });
  ok(newerVersion('theme-1.12.6', 'theme-1.12.0') && !newerVersion('theme-1.12.0', 'theme-1.12.6') && !newerVersion('theme-1.12.6', 'theme-1.12.6') && newerVersion('theme-1.13.0', 'theme-1.12.9'), 'theme versions compare');
  const swapped = withData(live, { version: 'theme-1.12.6', note: "Kyle's" });
  ok(swapped.includes("\"version\":\"theme-1.12.6\"") && swapped.includes("Kyle\\'s") && !swapped.includes('1.12.0'), 'newer data goes into the chunk');
  ok(swapped.startsWith('"use strict";') && swapped.endsWith("')}}]);"), 'the rest of the chunk is kept');
  ok(withData(chunk({ version: 'theme-1.12.6' }), { version: 'theme-1.12.6', x: 1 }) === chunk({ version: 'theme-1.12.6' }), 'once the store has the same version, its own chunk is used');
  ok(entryModules(live).join() === '6216,6251', 'every module of a chunk: ' + entryModules(live).join());
  ok(moduleNeeds(live).sort().join() === '6216,8571', 'modules a chunk asks for: ' + moduleNeeds(live).join());
}

console.log(fails ? `${fails} FAILED` : 'all page and link-check checks pass');
if (fails) process.exit(1);

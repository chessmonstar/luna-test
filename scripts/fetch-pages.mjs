// Copies two things from lunacycle.com, public pages only, no key:
//   data/sitemap.json  every address in the store's sitemap (products, categories, brands, blog,
//                      web pages), plus each brand page's name. The old-link check and the brand
//                      pages read it.
//   data/pages.json    the store's info pages (shipping, returns, about us, privacy, terms,
//                      financing), copied the way the blog is.
// Run by the nightly GitHub Action as its own step, so a failure here never stops the store copy.
// A copy that comes back much smaller than the last one is not saved (the old file stays).
//
//   node scripts/fetch-pages.mjs

import * as cheerio from 'cheerio';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseInfoPage, parseCategory, toPath } from './parse.mjs';

const ORIGIN = 'https://lunacycle.com';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const TYPES = ['pages', 'products', 'categories', 'brands', 'news'];
// Info pages the store has but leaves out of its sitemap (lunacycle.com/shipping/ and /about-us/
// are hidden pages; /financing is a blog post at its own address).
const EXTRA = (process.env.PAGES_EXTRA || '/shipping/,/about-us/,/financing/').split(',').map((s) => s.trim()).filter(Boolean);
// Web pages the test site already builds itself.
const SKIP = new Set(['/', '/support/', '/blog/', '/brands/', '/search/', '/cart/', '/login/', '/sitemap/']);
const MIN_PAGES = Number(process.env.MIN_PAGES || 3);
const MIN_ADDRESSES = Number(process.env.MIN_ADDRESSES || 100);
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xml' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return { html: '', status: 404, url: r.url };
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return { html: await r.text(), status: r.status, url: r.url };
    } catch (e) {
      if (i === 3) { errors.push(url + ' : ' + e.message); return { html: '', status: 0, url }; }
      await sleep(1500 * i);
    }
  }
}

async function pool(items, fn, workers = 3) {
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < items.length) { const x = items[next++]; await fn(x); await sleep(150); }
  }));
}

async function sitemap(type) {
  const out = [];
  for (let page = 1; page <= 40; page++) {
    const { html } = await get(`${ORIGIN}/xmlsitemap.php?type=${type}&page=${page}`);
    const locs = [...html.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&').trim());
    const fresh = locs.map(toPath).filter((p) => p && !out.includes(p));
    if (!fresh.length) break;
    out.push(...fresh);
  }
  return out;
}

async function keepOld(file, field) {
  try { return JSON.parse(await readFile(file, 'utf8'))[field] || 0; } catch { return 0; }
}

async function main() {
  const t0 = Date.now();
  await mkdir('data', { recursive: true });

  // 1. every address in the sitemap
  const types = {};
  for (const t of TYPES) { types[t] = await sitemap(t); console.log(`sitemap ${t}: ${types[t].length}`); }

  // 2. the brand pages: each one's name (an address is often not the name: /talaria/, /luna-cycle-1/)
  // and the products it lists (many products carry no brand of their own, so the page is the list)
  const brandNames = {};
  const brandProducts = {};
  await pool(types.brands.filter((p) => p !== '/brands/'), async (path) => {
    let url = ORIGIN + path;
    const items = [];
    for (let n = 0; url && n < 20; n++) {
      const { html } = await get(url);
      if (!html) break;
      const c = parseCategory(cheerio.load(html), ORIGIN);
      if (n === 0 && c.name) brandNames[path] = c.name;
      for (const card of c.cards) if (card.path && !items.includes(card.path)) items.push(card.path);
      let next = '';
      try { next = c.next ? new URL(c.next, ORIGIN).href : ''; } catch {}
      url = next && next.startsWith(ORIGIN + '/') && next !== url ? next : '';
    }
    if (brandNames[path]) brandProducts[path] = items;
  });

  const total = TYPES.reduce((n, t) => n + types[t].length, 0);
  const oldTotal = await keepOld('data/sitemap.json', 'total');
  if (total >= MIN_ADDRESSES && total >= oldTotal * 0.6) {
    await writeFile('data/sitemap.json', JSON.stringify({ fetchedAt: new Date().toISOString(), origin: ORIGIN, total, types, brandNames, brandProducts }, null, 1));
  } else {
    console.error(`Only ${total} sitemap addresses read (last copy had ${oldTotal}). Keeping the old data/sitemap.json.`);
  }

  // 3. the info pages
  const want = [...new Set([...types.pages, ...EXTRA.map(toPath)])].filter((p) => p && !SKIP.has(p) && !/^\/blog\//.test(p));
  const pages = [];
  await pool(want, async (path) => {
    const got = await get(ORIGIN + path);
    if (!got.html) { if (got.status === 404) errors.push(path + ' : 404'); return; }
    const p = parseInfoPage(cheerio.load(got.html), ORIGIN, ORIGIN + path);
    const landed = toPath(got.url);
    if (p.title && p.html) pages.push({ path, landed: landed !== path ? landed : undefined, inSitemap: TYPES.some((t) => types[t].includes(path)), ...p });
    else errors.push(path + ' : no title or text found');
  });
  pages.sort((a, b) => a.path.localeCompare(b.path));
  const out = { fetchedAt: new Date().toISOString(), origin: ORIGIN, count: pages.length, seconds: Math.round((Date.now() - t0) / 1000), pages, errors: errors.slice(0, 30) };
  console.log(JSON.stringify({ addresses: total, brands: Object.keys(brandNames).length, pages: out.count, seconds: out.seconds, errors: errors.length }));
  const oldPages = await keepOld('data/pages.json', 'count');
  if (pages.length < MIN_PAGES || pages.length < oldPages * 0.6) {
    console.error(`Only ${pages.length} info pages read (last copy had ${oldPages}). Keeping the old data/pages.json.`);
    process.exit(2);
  }
  await writeFile('data/pages.json', JSON.stringify(out, null, 1));
}

main().catch((e) => { console.error(e); process.exit(1); });

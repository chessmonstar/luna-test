// Copies the public catalog of lunacycle.com into data/catalog.json.
// Reads only public pages (sitemaps, category pages, product pages), the way a
// shopper's browser does. No API key. Run by the nightly GitHub Action.
//
//   node scripts/fetch.mjs            -> data/catalog.json
//   LIMIT=40 node scripts/fetch.mjs   -> only the first 40 products (testing)
//   SAMPLES=1 ...                     -> also saves a few raw pages in data/samples/

import * as cheerio from 'cheerio';
import { mkdir, writeFile } from 'node:fs/promises';
import { sanitize, parseProduct, parseCategory, parseHome, toPath } from './parse.mjs';

const ORIGIN = 'https://lunacycle.com';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const LIMIT = Number(process.env.LIMIT || 0);
const SAMPLES = process.env.SAMPLES === '1';
const WORKERS = Number(process.env.WORKERS || 4);
const MIN_PRODUCTS = Number(process.env.MIN_PRODUCTS || 200);

const errors = [];
let requests = 0;

async function get(url, tries = 3) {
  for (let i = 1; i <= tries; i++) {
    try {
      requests++;
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xml' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return { status: 404, text: '' };
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return { status: r.status, text: await r.text(), url: r.url };
    } catch (e) {
      if (i === tries) { errors.push(url + ' : ' + e.message); return { status: 0, text: '' }; }
      await sleep(1500 * i);
    }
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pool(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
      await sleep(120);
    }
  }));
  return out;
}

async function sitemap(type) {
  const urls = [];
  for (let page = 1; page <= 40; page++) {
    const { text } = await get(`${ORIGIN}/xmlsitemap.php?type=${type}&page=${page}`);
    const locs = [...text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&').trim());
    if (!locs.length) break;
    urls.push(...locs);
  }
  return urls;
}

async function main() {
  const t0 = Date.now();
  await mkdir('data/samples', { recursive: true });

  const [productUrls, categoryUrls] = await Promise.all([sitemap('products'), sitemap('categories')]);
  console.log(`sitemap: ${productUrls.length} products, ${categoryUrls.length} categories`);

  // Home page: the store's own top banner and menu.
  const homeHtml = (await get(ORIGIN + '/')).text;
  const home = homeHtml ? parseHome(cheerio.load(homeHtml)) : { banner: '', nav: [] };

  // Category pages (all pages of each), which also say which categories each product is in.
  const cards = new Map(); // product path -> card info
  const cats = [];
  const catPaths = categoryUrls.map(toPath).filter((p) => p && !p.includes('%') && !p.endsWith('.html'));
  await pool(catPaths, async (path) => {
    const cat = { path, name: '', crumbs: [], desc: '', products: [] };
    let url = ORIGIN + path;
    for (let n = 0; n < 40 && url; n++) {
      const { text, status } = await get(url);
      if (!text) { if (status !== 404) cat.error = true; break; }
      if (SAMPLES && n === 0 && ['/parts/', '/e-motos/'].includes(path)) await writeFile(`data/samples/cat${path.replace(/\//g, '_')}.html`, text);
      const c = parseCategory(cheerio.load(text), ORIGIN);
      if (n === 0) { cat.name = c.name; cat.crumbs = c.crumbs; cat.desc = sanitize(c.descHtml, ORIGIN); }
      for (const card of c.cards) {
        if (!card.path) continue;
        if (!cat.products.includes(card.path)) cat.products.push(card.path);
        const prev = cards.get(card.path) || {};
        cards.set(card.path, { ...card, cats: [...new Set([...(prev.cats || []), ...card.cats])] });
      }
      url = c.next ? new URL(c.next, ORIGIN).href : '';
    }
    if (cat.name) cats.push(cat);
  });
  console.log(`categories read: ${cats.length}, product cards: ${cards.size}`);

  // Product pages.
  let paths = [...new Set([...productUrls.map(toPath), ...cards.keys()])].filter(Boolean);
  if (LIMIT) paths = paths.slice(0, LIMIT);
  const sampleWanted = new Set(['/talaria-komodo/', '/talaria-xxx-pro-stem/', '/talaria-sting-swing-arm/', '/eride-pro-4-0/']);
  let done = 0;
  const products = (await pool(paths, async (path) => {
    const { text, status } = await get(ORIGIN + path);
    if (++done % 50 === 0) console.log(`  products ${done}/${paths.length}`);
    const card = cards.get(path);
    if (!text) {
      if (!card || status === 404) return null;
      return { ...card, partial: true }; // keep what the category page said
    }
    if (SAMPLES && sampleWanted.has(path)) await writeFile(`data/samples/p${path.replace(/\//g, '_')}.html`, text);
    const p = parseProduct(cheerio.load(text), ORIGIN, path);
    if (!p.id && !p.name) return card ? { ...card, partial: true } : null;
    p.cats = card ? card.cats : [];
    if (!p.imgs.length && card && card.img) p.imgs = [card.img];
    if (!p.brand && card) p.brand = card.brand;
    return p;
  })).filter(Boolean);

  const catalog = {
    fetchedAt: new Date().toISOString(),
    origin: ORIGIN,
    banner: home.banner,
    nav: home.nav,
    counts: { products: products.length, categories: cats.length, requests, errors: errors.length, seconds: Math.round((Date.now() - t0) / 1000) },
    categories: cats.sort((a, b) => a.path.localeCompare(b.path)),
    products: products.sort((a, b) => a.path.localeCompare(b.path)),
    errors: errors.slice(0, 50),
  };
  console.log(JSON.stringify(catalog.counts));
  if (!LIMIT && products.length < MIN_PRODUCTS) {
    await writeFile('data/catalog.failed.json', JSON.stringify(catalog, null, 1));
    console.error(`Only ${products.length} products read (need ${MIN_PRODUCTS}). Keeping the old data/catalog.json.`);
    process.exit(2);
  }
  await writeFile('data/catalog.json', JSON.stringify(catalog, null, 1));
}

main().catch((e) => { console.error(e); process.exit(1); });

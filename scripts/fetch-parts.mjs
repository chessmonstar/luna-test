// Copies lunacycle.com's parts pages (the Talaria XXX OEM drawings and the Bafang
// BBSHD / BBS02 parts explorer) into data/parts/. Those pages are built into the
// store's theme: their data lives in theme script files, their drawings in the
// theme's img/ folder. Public files only, no key. Run by the nightly GitHub Action.
//
//   node scripts/fetch-parts.mjs    -> data/parts/raw/*  (step 1: what the store serves)

import { mkdir, writeFile } from 'node:fs/promises';

const ORIGIN = 'https://lunacycle.com';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const PAGES = ['/xxx-oem-parts/', '/bbshd-parts/', '/bbs02-parts/', '/bafang-parts/', '/ultra-parts/'];
const CHUNKS = ['talaria-xxx', 'bafang-parts', 'bafang-product', 'bbshd-finder', 'parts-nav'];

async function get(url, binary = false) {
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return binary ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch (e) {
      if (i === 3) { console.log('  failed: ' + url + ' : ' + e.message); return null; }
      await new Promise((res) => setTimeout(res, 1500 * i));
    }
  }
}

// Page HTML with every script removed except JSON data blocks, and anything that
// looks like a token taken out. The repo is public.
function strip(html) {
  return html
    .replace(/<script\b(?![^>]*type=["']application\/(?:ld\+)?json["'])[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '[token removed]');
}

async function main() {
  await mkdir('data/parts/raw', { recursive: true });
  let base = '';
  let css = '';
  for (const p of PAGES) {
    const html = await get(ORIGIN + p);
    if (!html) { console.log('no page ' + p); continue; }
    const m = html.match(/https:\/\/cdn11\.bigcommerce\.com\/s-[a-z0-9]+\/stencil\/[^/"']+\/e\/[^/"']+\//);
    if (m && !base) base = m[0];
    const c = html.match(/<link[^>]*data-stencil-stylesheet[^>]*href="([^"]+)"/) || html.match(/href="([^"]+\/css\/theme-[^"]+\.css)"/);
    if (c && !css) css = c[1];
    await writeFile(`data/parts/raw/page${p.replace(/\//g, '_').replace(/_$/, '')}.html`, strip(html));
    console.log('page ' + p + ' ' + html.length);
  }
  if (!base) throw new Error('theme folder not found in the parts pages');
  console.log('theme ' + base);
  // Every theme script chunk the main bundle can load: the parts data is split
  // across named and numbered chunks.
  const main = await get(base + 'dist/theme-bundle.main.js');
  const ids = new Set(CHUNKS);
  if (main) for (const m of main.matchAll(/\.e\((\d+)\)/g)) ids.add(m[1]);
  for (const c of ids) {
    const js = await get(base + 'dist/theme-bundle.chunk.' + c + '.js');
    if (!js) { console.log('no chunk ' + c); continue; }
    await writeFile(`data/parts/raw/chunk.${c}.js`, js.replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '[token removed]'));
    console.log('chunk ' + c + ' ' + js.length);
  }
  // The theme's stylesheet: the parts pages' own look (txo-, lp-, bf*- classes)
  // is part of it. The build keeps only those rules.
  if (css) {
    const sheet = await get(css);
    if (sheet) { await writeFile('data/parts/raw/theme.css', sheet); console.log('css ' + sheet.length); }
  }
  await writeFile('data/parts/raw/theme.txt', base + '\n');
}

main().catch((e) => { console.error(e); process.exit(1); });

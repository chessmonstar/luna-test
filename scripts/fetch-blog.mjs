// Copies lunacycle.com's blog (every post on /blog/) into data/blog.json.
// Public pages only (the blog sitemap and the post pages), no key. Run by the nightly
// GitHub Action as its own step, so a failure here never stops the store copy.
//
//   node scripts/fetch-blog.mjs   -> data/blog.json

import * as cheerio from 'cheerio';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseBlogPost, toPath } from './parse.mjs';

const ORIGIN = 'https://lunacycle.com';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const WORKERS = 3;
const MIN_POSTS = Number(process.env.MIN_POSTS || 10);
// (posts with text; an embed-only post doesn't count toward the minimum)
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xml' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return '';
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } catch (e) {
      if (i === 3) { errors.push(url + ' : ' + e.message); return ''; }
      await sleep(1500 * i);
    }
  }
}

async function main() {
  const t0 = Date.now();
  const urls = [];
  for (let page = 1; page <= 10; page++) {
    const xml = await get(`${ORIGIN}/xmlsitemap.php?type=news&page=${page}`);
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&').trim());
    if (!locs.length) break;
    urls.push(...locs);
  }
  const paths = [...new Set(urls.map(toPath))].filter((p) => /^\/blog\/[^/]+\/$/.test(p));
  console.log(`blog sitemap: ${paths.length} posts`);

  const posts = [];
  let next = 0;
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    while (next < paths.length) {
      const path = paths[next++];
      const html = await get(ORIGIN + path);
      if (html) {
        const p = parseBlogPost(cheerio.load(html), ORIGIN, ORIGIN + path);
        if (p.title && p.html) posts.push({ path, ...p });
        // a post that is only an embed (an old poll): kept with no text, so its address still has a page
        else if (p.title) posts.push({ path, ...p, html: '', embedOnly: true });
        else errors.push(path + ' : no title found');
      }
      await sleep(150);
    }
  }));
  posts.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.path.localeCompare(b.path));

  const out = { fetchedAt: new Date().toISOString(), origin: ORIGIN, count: posts.length, seconds: Math.round((Date.now() - t0) / 1000), posts, errors: errors.slice(0, 30) };
  console.log(JSON.stringify({ posts: out.count, seconds: out.seconds, errors: errors.length }));
  await mkdir('data', { recursive: true });
  if (posts.filter((x) => x.html).length < MIN_POSTS) {
    let old = 0;
    try { old = JSON.parse(await readFile('data/blog.json', 'utf8')).count || 0; } catch {}
    console.error(`Only ${posts.length} blog posts read (need ${MIN_POSTS}). Keeping the old data/blog.json (${old} posts).`);
    process.exit(2);
  }
  await writeFile('data/blog.json', JSON.stringify(out, null, 1));
}

main().catch((e) => { console.error(e); process.exit(1); });

// The old-link check: does every lunacycle.com address have a page on the new site, at the same
// address, claiming that address as its own (canonical)? That is what keeps Google rankings and
// old links working when the store moves to the new site.
//
// Reads data/sitemap.json (copied by scripts/fetch-pages.mjs) and the built site in dist/, so it
// needs no network. Writes the report to dist/link-check/ (a page) and dist/link-check.json.
//
//   node scripts/check-links.mjs                 (after the build)
//   STRICT=1 node scripts/check-links.mjs        (exit 1 when an address has no page)

import { readFile, writeFile, mkdir, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const ORIGIN = 'https://lunacycle.com';
const OUT = process.env.OUT || 'dist';
const SITEMAP = process.env.SITEMAP || 'data/sitemap.json';
const PAGES = process.env.PAGES || 'data/pages.json';
const BASE = ('/' + (process.env.BASE_PATH || '/').replace(/^\/+|\/+$/g, '') + '/').replace(/\/+/g, '/');
const LABEL = { pages: 'Web pages', products: 'Products', categories: 'Categories', brands: 'Brands', news: 'Blog posts', hidden: 'Pages not in the sitemap' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const unent = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// The file GitHub Pages serves for an address: the address decoded once, index.html for a folder.
export function fileFor(path, out = OUT) {
  const p = dec(path);
  return p.endsWith('.html') ? `${out}${p}` : `${out}${p.endsWith('/') ? p : p + '/'}index.html`;
}

// What one built page says about itself.
export function readPage(html) {
  const canon = unent((html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1] || '');
  const refresh = unent((html.match(/<meta http-equiv="refresh" content="0; url=([^"]*)"/) || [])[1] || '');
  const title = unent((html.match(/<title>([^<]*)<\/title>/) || [])[1] || '').replace(/\s*\|\s*Luna Cycle \(test site\)\s*$/, '');
  return { canon, refresh, title, notFound: /That page isn't on the test site/.test(html) };
}

export async function check(sitemap, { out = OUT, hidden = [] } = {}) {
  const rows = [];
  const types = { ...(sitemap.types || {}) };
  if (hidden.length) types.hidden = hidden;
  const seen = new Set();
  for (const [type, paths] of Object.entries(types)) {
    for (const path of paths || []) {
      if (seen.has(path)) continue;
      seen.add(path);
      const file = fileFor(path, out);
      const row = { type, path };
      if (!existsSync(file)) { row.status = 'missing'; rows.push(row); continue; }
      const pg = readPage(await readFile(file, 'utf8'));
      row.title = pg.title;
      if (pg.notFound) row.status = 'missing';
      else if (pg.refresh) { row.status = 'redirect'; row.to = pg.refresh.replace(BASE.replace(/\/$/, ''), ''); }
      else if (!pg.canon) row.status = 'canonical';
      else {
        let want = ORIGIN + path, got = pg.canon;
        try { want = dec(new URL(want).pathname); got = dec(new URL(got).pathname); } catch {}
        const norm = (p) => (p.endsWith('.html') || p.endsWith('/') ? p : p + '/');
        if (norm(want) === norm(got) && /(^|\.)lunacycle\.com$/.test(new URL(pg.canon, ORIGIN).hostname)) row.status = 'ok';
        else { row.status = 'canonical'; row.canon = pg.canon; }
      }
      rows.push(row);
    }
  }
  const count = (st, type) => rows.filter((r) => (!st || r.status === st) && (!type || r.type === type)).length;
  const byType = Object.keys(types).map((t) => ({ type: t, label: LABEL[t] || t, total: count('', t), ok: count('ok', t), redirect: count('redirect', t), canonical: count('canonical', t), missing: count('missing', t) }));
  return { checkedAt: new Date().toISOString(), sitemapFetchedAt: sitemap.fetchedAt || '', total: rows.length, ok: count('ok'), redirect: count('redirect'), canonical: count('canonical'), missing: count('missing'), byType, rows };
}

function pct(n, d) { return d ? Math.floor((n / d) * 1000) / 10 : 100; }

export function reportPage(r, base = BASE) {
  const u = (p) => base + String(p || '/').replace(/^\/+/, '');
  const covered = r.ok + r.redirect;
  const STATUS = { ok: ['ok', 'Same page'], redirect: ['warn', 'Redirects'], canonical: ['warn', 'Wrong canonical'], missing: ['bad', 'No page'] };
  const problem = r.rows.filter((x) => x.status !== 'ok');
  const rowHtml = (x) => `<tr class="${x.status}"><td><span class="st ${STATUS[x.status][0]}">${STATUS[x.status][1]}</span></td><td><a href="${esc(ORIGIN + x.path)}" rel="noopener">${esc(dec(x.path))}</a></td><td>${x.status === 'missing' ? '<span class="muted">nothing at this address on the new site</span>' : `<a href="${esc(u(x.path))}">${esc(x.title || 'open')}</a>`}${x.to ? ` <span class="muted">→ ${esc(x.to)}</span>` : ''}${x.canon ? ` <span class="muted">says it is ${esc(x.canon)}</span>` : ''}</td><td class="muted">${esc(LABEL[x.type] || x.type)}</td></tr>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Old-link check | Luna Cycle (test site)</title>
<link rel="stylesheet" href="${u('/site.css')}">
<style>
.lc{max-width:1100px;padding-top:28px;padding-bottom:60px}
.lc h1{font-family:var(--head);font-weight:800;font-size:clamp(28px,4vw,40px);margin:6px 0 8px}
.lc .lead{color:var(--ink2);max-width:760px;margin:0 0 24px;line-height:1.6}
.big{display:flex;flex-wrap:wrap;gap:14px;margin:0 0 28px}
.big div{border:1px solid var(--line);border-radius:14px;padding:16px 20px;min-width:170px;background:#fff}
.big b{display:block;font-family:var(--head);font-size:34px;font-weight:800;line-height:1.1}
.big span{color:var(--muted);font-size:14px}
.big .good b{color:var(--ok)}.big .bad b{color:var(--sale)}.big .warn b{color:var(--warn)}
.lc table{width:100%;border-collapse:collapse;font-size:15px;margin:0 0 30px}
.lc th,.lc td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--line);vertical-align:top}
.lc th{font-size:13px;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.04em}
.lc td a{color:var(--accent);word-break:break-all}
.num td:not(:first-child),.num th:not(:first-child){text-align:right}
.st{display:inline-block;border-radius:999px;padding:2px 10px;font-size:13px;font-weight:600;white-space:nowrap}
.st.ok{background:var(--ok-bg);color:var(--ok)}.st.warn{background:var(--warn-bg);color:var(--warn)}.st.bad{background:var(--sale-bg);color:var(--sale)}
.muted{color:var(--muted)}
.lc h2{font-family:var(--head);font-size:22px;margin:30px 0 10px}
.lc details{margin:0 0 30px}.lc summary{cursor:pointer;color:var(--accent);font-weight:600;margin-bottom:10px}
.note{background:var(--panel);border-radius:var(--r);padding:14px 18px;color:var(--ink2);line-height:1.6;font-size:15px}
</style>
</head>
<body>
<header class="lc wrap" style="padding-bottom:0"><a href="${u('/')}" style="font-family:var(--head);font-weight:800;letter-spacing:.08em">LUNA CYCLE</a> <span class="muted">· test site</span></header>
<main class="lc wrap">
<span class="eyebrow">For the move to the new site</span>
<h1>Old-link check</h1>
<p class="lead">Every address in lunacycle.com's sitemap, checked against the new site: is there a page at the same address, and does it tell Google that address is its own? A link that keeps working keeps its Google ranking. Checked ${esc(new Date(r.checkedAt).toUTCString())}, against the sitemap copied ${esc(r.sitemapFetchedAt ? new Date(r.sitemapFetchedAt).toUTCString() : '(unknown)')}.</p>
<div class="big">
<div class="${r.missing ? 'bad' : 'good'}"><b>${pct(covered, r.total)}%</b><span>of ${r.total} addresses have a page</span></div>
<div class="good"><b>${r.ok}</b><span>same page, same address</span></div>
<div class="${r.redirect ? 'warn' : 'good'}"><b>${r.redirect}</b><span>redirect to another page</span></div>
<div class="${r.canonical ? 'warn' : 'good'}"><b>${r.canonical}</b><span>point Google elsewhere</span></div>
<div class="${r.missing ? 'bad' : 'good'}"><b>${r.missing}</b><span>have no page</span></div>
</div>
<table class="num"><thead><tr><th>Kind</th><th>Addresses</th><th>Same page</th><th>Redirect</th><th>Wrong canonical</th><th>No page</th></tr></thead><tbody>
${r.byType.map((t) => `<tr><td>${esc(t.label)}</td><td>${t.total}</td><td>${t.ok}</td><td>${t.redirect}</td><td>${t.canonical}</td><td>${t.missing ? `<b style="color:var(--sale)">${t.missing}</b>` : 0}</td></tr>`).join('')}
</tbody></table>
<h2>${problem.length ? `${problem.length} to look at` : 'Nothing to fix'}</h2>
${problem.length ? `<table><thead><tr><th>Result</th><th>lunacycle.com address</th><th>On the new site</th><th>Kind</th></tr></thead><tbody>${problem.map(rowHtml).join('')}</tbody></table>` : '<p class="muted">Every address in the sitemap has its page on the new site.</p>'}
<details><summary>Every address (${r.total})</summary><table><thead><tr><th>Result</th><th>lunacycle.com address</th><th>On the new site</th><th>Kind</th></tr></thead><tbody>${r.rows.map(rowHtml).join('')}</tbody></table></details>
<p class="note">Not covered here: old addresses that are no longer in the sitemap (removed products, redirects set up in BigCommerce, old links on other websites). Google Search Console's list of pages that get clicks is the way to check those before the switch. "Redirects" is fine on the real site when it is a permanent (301) redirect; this test site can only use a page that forwards.</p>
</main>
</body>
</html>`;
}

function stepSummary(r) {
  const lines = [`### Old-link check: ${pct(r.ok + r.redirect, r.total)}% of ${r.total} lunacycle.com addresses have a page`, '', '| Kind | Addresses | Same page | Redirect | Wrong canonical | No page |', '|---|---|---|---|---|---|'];
  for (const t of r.byType) lines.push(`| ${t.label} | ${t.total} | ${t.ok} | ${t.redirect} | ${t.canonical} | ${t.missing} |`);
  const miss = r.rows.filter((x) => x.status === 'missing').slice(0, 40);
  if (miss.length) { lines.push('', '**No page yet:**', ''); for (const x of miss) lines.push(`- ${dec(x.path)} (${LABEL[x.type] || x.type})`); }
  return lines.join('\n') + '\n';
}

async function main() {
  if (!existsSync(SITEMAP)) { console.error(`No ${SITEMAP}. Run: node scripts/fetch-pages.mjs`); process.exit(process.env.STRICT ? 1 : 0); }
  if (!existsSync(`${OUT}/index.html`)) { console.error(`No ${OUT}/index.html. Build the site first.`); process.exit(1); }
  const sitemap = JSON.parse(await readFile(SITEMAP, 'utf8'));
  let hidden = [];
  if (existsSync(PAGES)) {
    const pg = JSON.parse(await readFile(PAGES, 'utf8'));
    hidden = (pg.pages || []).filter((x) => x.inSitemap === false).map((x) => x.path);
  }
  const r = await check(sitemap, { hidden });
  await mkdir(`${OUT}/link-check`, { recursive: true });
  await writeFile(`${OUT}/link-check/index.html`, reportPage(r));
  await writeFile(`${OUT}/link-check.json`, JSON.stringify(r, null, 1));
  console.log(JSON.stringify({ total: r.total, ok: r.ok, redirect: r.redirect, canonical: r.canonical, missing: r.missing }));
  for (const x of r.rows.filter((y) => y.status !== 'ok').slice(0, 60)) console.log(`${x.status.padEnd(9)} ${dec(x.path)}${x.to ? ' -> ' + x.to : ''}${x.canon ? ' (canonical ' + x.canon + ')' : ''}`);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, stepSummary(r));
  if (process.env.STRICT && r.missing) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });

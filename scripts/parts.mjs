// The parts pages (Talaria XXX OEM drawings, Bafang BBSHD / BBS02) are the live store's own
// apps. This file turns the saved copies (data/parts/raw, made by fetch-parts.mjs) into what the
// test site serves: the page body, a style sheet with only the rules those pages use, and a small
// store file the shim (src/parts-shim.js) answers the apps' requests from.
import * as cheerio from 'cheerio';

// ---------- CSS ----------
// Walk a (minified) stylesheet into rules: {sel, body, media:[...]} and {at, media} for `@x ...;`
export function rules(css) {
  const out = [];
  let i = 0;
  const n = css.length;
  const skipWs = () => { while (i < n && /\s/.test(css[i])) i++; };
  function block(media) {
    while (i < n) {
      skipWs();
      if (css[i] === '}') { i++; return; }
      if (css.startsWith('/*', i)) { const e = css.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      let start = i, depthP = 0, q = null;
      while (i < n) {
        const c = css[i];
        if (q) { if (c === '\\') { i += 2; continue; } if (c === q) q = null; i++; continue; }
        if (c === '"' || c === "'") { q = c; i++; continue; }
        if (c === '(') depthP++; else if (c === ')') depthP--;
        else if (depthP === 0 && (c === '{' || c === ';' || c === '}')) break;
        i++;
      }
      const pre = css.slice(start, i).trim();
      if (css[i] === ';') { i++; out.push({ at: pre, media }); continue; }
      if (css[i] === '}') continue;
      i++; // {
      if (/^@(media|supports|layer|container)/.test(pre)) { block([...media, pre]); continue; }
      let d = 1, bs = i; q = null;
      while (i < n && d > 0) {
        const c = css[i];
        if (q) { if (c === '\\') { i += 2; continue; } if (c === q) q = null; i++; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '{') d++; else if (c === '}') d--;
        i++;
      }
      out.push({ sel: pre, body: css.slice(bs, i - 1), media });
    }
  }
  block([]);
  return out;
}

const splitSel = (sel) => {
  const out = []; let d = 0, s = 0;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--;
    else if (c === ',' && d === 0) { out.push(sel.slice(s, i).trim()); s = i + 1; }
  }
  out.push(sel.slice(s).trim());
  return out.filter(Boolean);
};
const rem = (body) => body.replace(/(-?\d*\.?\d+)rem\b/g, (_, v) => `${+(Number(v) * 14).toFixed(3)}px`);
const absUrls = (body, base) => body.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => {
  if (/^(data:|https?:|\/\/|#)/i.test(u)) return m;
  try { return `url(${q}${new URL(u, base).href}${q})`; } catch { return m; }
});

const PARTS = /\.(txo|bf[a-z]|lp(?![a-z])|lp-|lpn|bbshd)/;
const CORNER = /^\.(card|productGrid|product\b|price|button)/;
const ELEM = /^(a|p|h[1-6]|ul|ol|dl|img|figure|button|select|table|strong|small|details|summary|blockquote|dd|div|dt|form|li|pre|td|th|b|em|i|hr)(:[a-z-]+)?$/;
const HEAD = /^h[1-6]/;

// A style sheet for the parts pages, loaded after site.css. Everything is scoped to .lpx (the
// wrapper around the copied page body) or to the apps' own class names, so the rest of the
// test site keeps its own look.
export function partsCss(css, themeBase) {
  const R = rules(css);
  const base = [], corner = [], parts = [], frames = new Map();
  for (const r of R) {
    if (!r.sel) continue;
    if (/^@(-webkit-)?keyframes\s/.test(r.sel)) { frames.set(r.sel.split(/\s+/)[1], (frames.get(r.sel.split(/\s+/)[1]) || []).concat(r)); continue; }
    if (r.sel.startsWith('@')) continue;
    const subs = splitSel(r.sel);
    if (subs.every((s) => ELEM.test(s))) {
      let body = rem(r.body);
      if (subs.some((s) => HEAD.test(s))) body = body.replace(/(^|;)\s*color:[^;]*/g, '$1');
      if (body.replace(/[;\s]/g, '')) base.push({ sel: subs.map((s) => `:where(.lpx) ${s}`).join(','), body, media: r.media });
      continue;
    }
    const cs = subs.filter((s) => CORNER.test(s));
    if (cs.length) corner.push({ sel: cs.map((s) => `:where(.lpx) ${s}`).join(','), body: rem(r.body), media: r.media });
    const ps = subs.filter((s) => PARTS.test(s) && !/data-theme=["']?dark/.test(s));
    if (ps.length) parts.push({ sel: ps.join(','), body: r.body, media: r.media });
  }
  // the test site's own rules for these generic names step aside inside .lpx
  const resets = [
    { sel: ':where(.lpx) .card', body: 'display:revert;flex-direction:revert;gap:revert;min-width:revert', media: [] },
    { sel: ':where(.lpx) .price', body: 'font-weight:revert;font-size:revert;font-family:revert', media: [] },
    { sel: ':where(.lpx) .product', body: 'display:revert;grid-template-columns:revert;gap:revert;padding-top:revert;padding-bottom:revert;align-items:revert', media: [] },
    { sel: ':where(.lpx) .product', body: 'display:revert;grid-template-columns:revert;gap:revert', media: ['@media (max-width:900px)'] },
    { sel: ':where(.lpx) select', body: 'height:revert;border:revert;border-radius:revert;padding:revert;background:revert;min-width:revert', media: [] },
    { sel: ':where(.lpx) .grid', body: 'display:revert;grid-template-columns:revert;gap:revert', media: [] },
    { sel: ':where(.lpx) :is(h1,h2,h3,h4)', body: 'line-height:inherit;letter-spacing:revert;font-family:revert', media: [] },
  ];
  const head = [{ sel: '.lpx', body: 'font:400 14px/1.5 Inter,Arial,Helvetica,sans-serif;color:inherit', media: [] }];
  const all = [...head, ...base, ...resets, ...corner, ...parts];
  const used = new Set();
  for (const r of all) for (const m of r.body.matchAll(/animation(?:-name)?\s*:([^;}]+)/g)) for (const w of m[1].split(/[\s,]+/)) used.add(w);
  let out = '/* Parts pages: rules copied from the lunacycle.com theme, scoped to .lpx */\n';
  let cur = null, buf = '';
  const flush = () => {
    if (!buf) return;
    out += cur.length ? cur.join('{') + '{' + buf + '}'.repeat(cur.length) + '\n' : buf + '\n';
    buf = '';
  };
  for (const r of all) {
    const key = r.media || [];
    if (!cur || key.join('|') !== cur.join('|')) { flush(); cur = key; }
    buf += `${r.sel}{${absUrls(r.body, themeBase)}}`;
  }
  flush();
  for (const [name, list] of frames) if (used.has(name)) for (const f of list) {
    const m = f.media || [];
    out += (m.length ? m.join('{') + '{' : '') + `${f.sel}{${f.body}}` + '}'.repeat(m.length) + '\n';
  }
  return out;
}

// ---------- page body ----------
// The page's own content (inside #main-content > .container), without the store's breadcrumb,
// scripts, quick-view buttons or the click counter's address, wrapped in <div class="lpx">.
export function partsBody(html, link) {
  const $ = cheerio.load(html);
  const box = $('#main-content > .container').first();
  if (!box.length) return null;
  box.children('nav').remove();
  box.find('script, noscript, style, link').remove();
  box.find('.quickview').remove();
  box.find('[data-collector]').attr('data-collector', '');
  box.find('img').each((_, el) => {
    const im = $(el);
    for (const [from, to] of [['data-src', 'src'], ['data-srcset', 'srcset']]) {
      const v = im.attr(from);
      if (v) { im.attr(to, v); im.removeAttr(from); }
    }
    const cls = (im.attr('class') || '').split(/\s+/).filter((c) => c && !/^lazy/.test(c));
    if (cls.length) im.attr('class', cls.join(' ')); else im.removeAttr('class');
  });
  box.find('a[href]').each((_, el) => { const a = $(el); a.attr('href', link(a.attr('href'))); });
  box.find('form[action]').each((_, el) => { const f = $(el); f.attr('action', link(f.attr('action'))); });
  const title = $('title').first().text().replace(/\s+/g, ' ').trim();
  const desc = $('meta[name="description"]').attr('content') || '';
  return { html: `<div class="lpx">${box.html()}</div>`, title, desc };
}

// ---------- the apps' own data ----------
function jsonLiterals(src) {
  const out = [];
  let i = 0;
  while ((i = src.indexOf("JSON.parse('", i)) >= 0) {
    let j = i + 12, s = '';
    for (; j < src.length; j++) {
      const c = src[j];
      if (c === '\\') {
        const n = src[j + 1];
        if (n === 'u') { s += String.fromCharCode(parseInt(src.slice(j + 2, j + 6), 16)); j += 5; }
        else if (n === 'x') { s += String.fromCharCode(parseInt(src.slice(j + 2, j + 4), 16)); j += 3; }
        else { s += ({ n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' })[n] ?? n; j += 1; }
      } else if (c === "'") break;
      else s += c;
    }
    try { out.push(JSON.parse(s)); } catch { /* not data */ }
    i = j;
  }
  return out;
}
// The first JSON.parse('...') literal in a chunk: where its text starts and ends, and the data in it.
function firstLiteral(src) {
  const i = src.indexOf("JSON.parse('");
  if (i < 0) return null;
  let j = i + 12, s = '';
  for (; j < src.length; j++) {
    const c = src[j];
    if (c === '\\') {
      const n = src[j + 1];
      if (n === 'u') { s += String.fromCharCode(parseInt(src.slice(j + 2, j + 6), 16)); j += 5; }
      else if (n === 'x') { s += String.fromCharCode(parseInt(src.slice(j + 2, j + 4), 16)); j += 3; }
      else { s += ({ n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' })[n] ?? n; j += 1; }
    } else if (c === "'") break;
    else s += c;
  }
  try { return { start: i + 12, end: j, data: JSON.parse(s) }; } catch { return null; }
}
// "theme-1.12.6" > "theme-1.12.0"; a missing version is the oldest
export function newerVersion(a, b) {
  const n = (v) => (String(v || '').match(/\d+/g) || []).map(Number);
  const x = n(a), y = n(b);
  for (let k = 0; k < Math.max(x.length, y.length); k++) if ((x[k] || 0) !== (y[k] || 0)) return (x[k] || 0) > (y[k] || 0);
  return false;
}
// A chunk with its data replaced by newer data (written the way webpack writes a JSON module), or the chunk as it
// is when its own data is as new or newer.
export function withData(src, data, label = '') {
  const lit = firstLiteral(src);
  if (!lit || !data || !newerVersion(data.version, lit.data && lit.data.version)) return src;
  const text = JSON.stringify(data).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029').replace(/[\\']/g, '\\$&');
  if (label) console.log(`parts data: ${label} uses ${data.version} (the store's theme has ${lit.data.version || 'none'})`);
  return src.slice(0, lit.start) + text + src.slice(lit.end);
}

// Product ids (and their store paths) the app knows about, from its built-in data.
export function appProducts(src) {
  const out = new Map();
  for (const lit of jsonLiterals(src)) {
    const p = lit && lit.products;
    if (!p || typeof p !== 'object') continue;
    for (const [k, v] of Object.entries(p)) {
      if (!v || typeof v !== 'object') continue;
      const id = String(v.id ?? k);
      const url = v.url || v.u || '';
      if (/^\d+$/.test(id)) out.set(id, url);
    }
  }
  return out;
}

// ---------- the store file the shim answers from ----------
const textLines = (html, max) => {
  if (!html) return [];
  const $ = cheerio.load(`<div id="d">${html}</div>`, null, false);
  const out = [];
  $('#d').find('li,p,h2,h3,h4').each((_, el) => {
    const e = $(el);
    if (e.find('li,p').length) return;
    const t = e.text().replace(/\s+/g, ' ').trim();
    if (t.length > 2 && out.length < max) out.push(t);
  });
  return out;
};

// The store file the shim answers the apps from (see src/parts-shim.js).
//   apps: [{ src, listing }]  each app chunk that carries product data, and the listing page whose
//          answer should also hold every one of its products the catalog has (the Bafang app looks
//          for prices and stock in its listing pages; lunacycle.com lists most of them in
//          sections the copy doesn't read)
export function partsStore({ products, catByPath, listings, apps = [], pages = [] }) {
  const byId = new Map(products.filter((p) => p.id).map((p) => [String(p.id), p]));
  const want = new Map();
  const catOut = {};
  for (const path of listings) {
    const c = catByPath.get(path);
    const list = c ? (c.items && c.items.length ? c.items : c.all || []).filter((p) => p.id) : [];
    catOut[path] = list.map((p) => String(p.id));
    for (const p of list) want.set(String(p.id), p);
  }
  const alias = {};
  const norm = (url) => {
    try { const x = new URL(url, 'https://lunacycle.com'); return x.pathname + x.search; } catch { return ''; }
  };
  for (const app of apps) {
    const map = appProducts(app.src);
    const fill = app.listing ? (catOut[app.listing] = catOut[app.listing] || []) : null;
    for (const [id, url] of map) {
      const p = byId.get(id);
      if (!p) continue;
      want.set(id, p);
      if (fill && !fill.includes(id)) fill.push(id);
      const n = norm(url);
      if (n && n !== p.path) alias[n] = id;
    }
  }
  const prods = {};
  for (const [id, p] of want) {
    prods[id] = {
      p: p.path, n: p.name, pr: p.price ?? null, w: p.was && p.was > (p.price || 0) ? p.was : null,
      a: p.avail || '?', im: (p.imgs || []).slice(0, 6),
      o: (p.opts || []).map((o) => ({ l: o.label, r: !!o.req, v: (o.values || []).map(([v]) => v) })),
      x: !!(p.otherOpts || p.partial), b: p.brand || '', d: textLines(p.desc, 6),
      c: (p.crumbs || []).map(([n]) => n).filter(Boolean).slice(-2, -1)[0] || '',
    };
  }
  const ids = {};
  for (const p of products) if (p.id && p.path) ids[p.id] = p.path;
  return { pages: [...pages].sort(), cats: catOut, alias, ids, prods };
}

// The module numbers a chunk's code asks for: calls of webpack's require, the third parameter of each module.
export function moduleNeeds(src) {
  const out = new Set();
  const names = new Set([...src.matchAll(/[{,]\d+\(\w+,\w+,([A-Za-z_$][\w$]*)\)\{/g)].map((m) => m[1]));
  for (const r of names) for (const m of src.matchAll(new RegExp(`(?<![\\w$.])${r.replace(/\$/g, '\\$')}\\((\\d+)\\)`, 'g'))) out.add(Number(m[1]));
  return [...out];
}

// The modules a chunk file defines, in order. Since theme 1.12.0 the Talaria chunks start with the product-card
// loader the XXX and Sting pages share, and the page's own code comes after it, so the shim gets every module and
// starts the ones that are pages (a class with onReady).
export function entryModules(src) {
  const head = src.match(/\.push\(\[\[[\d,]+\],\{/);
  if (!head) return [];
  return [...src.slice(head.index).matchAll(/[{,](\d+)\((?:\w+(?:,\w+){0,2})?\)\{/g)].map((m) => Number(m[1]));
}

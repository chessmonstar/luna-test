// Builds the static test site from data/catalog.json into dist/.
//   node scripts/build.mjs
//   BASE_PATH=/luna-test/ node scripts/build.mjs   (GitHub Pages project site)
import { readFile, writeFile, mkdir, cp, rm, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import * as cheerio from 'cheerio';
import { sanitize, headingIds } from './parse.mjs';
import { partsCss, partsBody, partsStore, entryModules, moduleNeeds, withData } from './parts.mjs';

const BASE = ('/' + (process.env.BASE_PATH || '/').replace(/^\/+|\/+$/g, '') + '/').replace(/\/+/g, '/');
const OUT = process.env.OUT || 'dist';
const ORIGIN = 'https://lunacycle.com';
const CDN = process.env.CDN_BASE || 'https://cdn11.bigcommerce.com/s-9vkjq73s/images/stencil/';
const PARTS_URL = 'https://help.lunacycle.com/parts';
const RAW = 'data/parts/raw';
const CATALOG = process.env.CATALOG || 'data/catalog.json';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const u = (path) => BASE + String(path || '/').replace(/^\/+/, '');
const money = (n) => (n === null || n === undefined || isNaN(n)) ? '' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const AVAIL = { in: 'In stock', out: 'Out of stock', pre: 'Preorder', back: 'Backorder', '?': '' };
const WIDTHS = [320, 500, 640, 960, 1280];

function imgSrc(key, w = 640) {
  if (!key) return '';
  if (key.startsWith('abs:')) return key.slice(4);
  return `${CDN}${w}w/${key}`;
}
function img(key, alt, { sizes = '(max-width: 640px) 50vw, 300px', w = 640, eager = false, cls = '' } = {}) {
  if (!key) return `<div class="noimg" role="img" aria-label="${esc(alt)}">No photo</div>`;
  const srcset = key.startsWith('abs:') ? '' : ` srcset="${WIDTHS.map((x) => `${imgSrc(key, x)} ${x}w`).join(', ')}" sizes="${sizes}"`;
  return `<img${cls ? ` class="${cls}"` : ''} src="${esc(imgSrc(key, w))}"${srcset} alt="${esc(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" width="${w}" height="${w}">`;
}

const icon = {
  search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  user: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  cart: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 4h2l2.4 11h11L21 8H6.2"/><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/></svg>',
  menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  chat: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  phone: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/></svg>',
  mail: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  pin: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
  wrench: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>',
  play: '<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30" fill="rgba(14,17,22,.78)"/><path d="M26 20l18 12-18 12z" fill="#fff"/></svg>',
};

// ---------- data ----------
if (!existsSync(CATALOG)) { console.error(`No ${CATALOG}. Run: node scripts/fetch.mjs`); process.exit(1); }
const cat = JSON.parse(await readFile(CATALOG, 'utf8'));
const products = cat.products.map((p) => ({ ...p, imgs: p.imgs && p.imgs.length ? p.imgs : (p.img ? [p.img] : []), opts: p.opts || [], crumbs: p.crumbs || [], cats: p.cats || [] }));
const byPath = new Map(products.map((p) => [p.path, p]));
const cats = (cat.categories || []).filter((c) => c.path && c.name);
const catByPath = new Map(cats.map((c) => [c.path, c]));
// the blog (data/blog.json, copied by scripts/fetch-blog.mjs); the site builds without it
const BLOG_FILE = process.env.BLOG || 'data/blog.json';
const blog = existsSync(BLOG_FILE) ? JSON.parse(await readFile(BLOG_FILE, 'utf8')) : null;
const allPosts = (blog?.posts || []).filter((x) => x.path && x.title && (x.html || x.embedOnly) && !byPath.has(x.path) && !catByPath.has(x.path));
// an embed-only post (an old poll) gets a short page at its address, but no card in the blog
const posts = allPosts.filter((x) => x.html);
const postByPath = new Map(allPosts.map((x) => [x.path, x]));
// the store's info pages and its sitemap (data/pages.json, data/sitemap.json, copied by
// scripts/fetch-pages.mjs); the site builds without them
const PAGES_FILE = process.env.PAGES || 'data/pages.json';
const SITEMAP_FILE = process.env.SITEMAP || 'data/sitemap.json';
const readJson = async (f) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : null);
const infoData = await readJson(PAGES_FILE);
const sitemapData = await readJson(SITEMAP_FILE);
const RESERVED = new Set(['/', '/search/', '/support/', '/blog/', '/brands/']);
const infoPages = (infoData?.pages || []).filter((x) => x.path && x.title && x.html && !RESERVED.has(x.path) && !byPath.has(x.path) && !catByPath.has(x.path) && !postByPath.has(x.path));
// The test site's own info pages (src/pages/*.html, e.g. the parts warranty): a comment at the top
// of each file gives its address and title. A page the store itself has at that address wins.
for (const f of (existsSync('src/pages') ? await readdir('src/pages') : []).filter((n) => n.endsWith('.html')).sort()) {
  const raw = await readFile(`src/pages/${f}`, 'utf8');
  const meta = Object.fromEntries([...raw.matchAll(/<!--\s*(\w+):\s*([\s\S]*?)\s*-->/g)].map((m) => [m[1], m[2]]));
  const html = raw.replace(/<!--[\s\S]*?-->/g, '').trim();
  const path = meta.path || `/${f.replace(/\.html$/, '')}/`;
  if (!meta.title || !html || infoPages.some((x) => x.path === path) || RESERVED.has(path) || byPath.has(path) || catByPath.has(path)) continue;
  infoPages.push({ path, title: meta.title, desc: meta.desc || '', html, ask: meta.ask ? meta.ask + ' ' : '', askLabel: meta.askLabel || '', own: true });
}
const infoByPath = new Map(infoPages.map((x) => [x.path, x]));
// brand pages live at the store's own addresses (/talaria/, /brands/Bafang.html), so an old link
// or a Google result lands on the same page; filled in below once the brands are known
const brandByPath = new Map();
const ourPath = (path) => byPath.has(path) || catByPath.has(path) || path === '/brands/' || postByPath.has(path) || (posts.length > 0 && path === '/blog/') || infoByPath.has(path) || brandByPath.has(path);

// ---------- brands ----------
// brand pages are the test site's own (lunacycle.com/brands/ lists BigCommerce's brand pages)
const FEATURED_BRANDS = ['Talaria', 'ERide', 'Electro & Co', 'Luna Cycle', 'SUR-RON', 'Bafang'];
const brandSlug = (b) => String(b).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const brandPath = (b) => '/brands/' + brandSlug(b) + '/';
const brandList = (() => {
  const m = new Map();
  for (const p of products) { const b = (p.brand || '').trim(); if (!b || !p.path) continue; if (!m.has(b)) m.set(b, []); m.get(b).push(p); }
  const rank = (b) => { const i = FEATURED_BRANDS.findIndex((f) => f.toLowerCase() === b.toLowerCase()); return i < 0 ? 99 : i; };
  return [...m.entries()].map(([name, items]) => ({ name, items, path: brandPath(name) }))
    .filter((b) => brandSlug(b.name))
    .sort((a, b) => rank(a.name) - rank(b.name) || b.items.length - a.items.length || a.name.localeCompare(b.name));
})();
// the store's brand pages (from its sitemap, with each page's name): a brand we sell gets its page
// at that address; a store brand with nothing copied still gets a page there, saying so
const normBrand = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const storeBrands = Object.entries(sitemapData?.brandNames || {}).filter(([p, n]) => p && n && !RESERVED.has(p) && !byPath.has(p) && !catByPath.has(p));
for (const [path, name] of storeBrands) {
  // the products the store's own brand page lists (most parts carry no brand of their own)
  const listed = (sitemapData?.brandProducts?.[path] || []).map((p) => byPath.get(p)).filter(Boolean);
  let b = brandList.find((x) => normBrand(x.name) === normBrand(name) && !x.store);
  if (!b) { b = { name, items: [] }; if (listed.length) brandList.push(b); }
  b.store = path; b.path = path; b.storeListed = sitemapData?.brandProducts?.[path]?.length;
  if (listed.length) b.items = [...new Set([...listed, ...b.items])];
  b.empty = !b.items.length;
  brandByPath.set(path, b);
}
{ // store brands added above go in with the rest: featured first, then by product count
  const rank = (b) => { const i = FEATURED_BRANDS.findIndex((f) => f.toLowerCase() === b.name.toLowerCase()); return i < 0 ? 99 : i; };
  brandList.sort((a, b) => rank(a) - rank(b) || b.items.length - a.items.length || a.name.localeCompare(b.name));
}
const featuredBrands = brandList.filter((b) => FEATURED_BRANDS.some((f) => f.toLowerCase() === b.name.toLowerCase()));
const link = (href) => {
  if (!href) return u('/');
  try {
    const x = new URL(href, ORIGIN);
    if (/(^|\.)lunacycle\.com$/.test(x.hostname)) {
      let p = x.pathname; if (!p.endsWith('/') && !p.endsWith('.html')) p += '/';
      if (p === '/') return u('/');
      if (ourPath(p)) return u(p) + (x.hash || '');
    }
    return x.href;
  } catch { return href; }
};

for (const c of cats) {
  const cr = (c.crumbs || []).filter(([, p]) => p && p !== c.path && catByPath.has(p));
  c.parent = cr.length ? cr[cr.length - 1][1] : null;
  c.items = (c.products || []).map((p) => byPath.get(p)).filter(Boolean);
}
for (const c of cats) c.kids = cats.filter((k) => k.parent === c.path).sort((a, b) => a.name.localeCompare(b.name));
// a parent section with no products of its own (Bafang Parts, BBS02 Parts) shows everything in its sections
const rollUp = (c, depthLeft = 6) => {
  if (c.all) return c.all;
  const seen = new Set(c.items);
  if (depthLeft > 0) for (const k of c.kids) for (const p of rollUp(k, depthLeft - 1)) seen.add(p);
  return (c.all = [...seen]);
};
for (const c of cats) rollUp(c);
const productCats = new Map();
for (const c of cats) for (const p of c.items) { if (!productCats.has(p.path)) productCats.set(p.path, []); productCats.get(p.path).push(c); }
const depth = (c) => { let d = 0, x = c; while (x && x.parent && d < 8) { x = catByPath.get(x.parent); d++; } return d; };

const PART_WORDS = /\b(kit|battery|batteries|charger|motor|wheel|rim|tire|tyre|controller|frame|fork|shock|seat|lever|brake|pad|rotor|chain|sprocket|cable|harness|bolt|screw|nut|bearing|grip|guard|fender|plate|light|display|throttle|key|fob|cover|bracket|mount|spring|axle|hub|spoke|tube|sticker|decal|stand|pedal|crank|part|upgrade|adapter|switch|sensor|gear|belt|clamp|bar|handlebar|swing ?arm|linkage|peg|mirror|horn|lock|bag|helmet|glove|jersey|shirt|hat|tool)s?\b/i;
const isBike = (p) => (p.price || 0) >= 1000 && !PART_WORDS.test(p.name || '');
const inStockFirst = (a, b) => (a.avail === 'in' ? 0 : 1) - (b.avail === 'in' ? 0 : 1);

// ---------- page shell ----------
const fetched = new Date(cat.fetchedAt || Date.now());
const fetchedText = fetched.toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' Pacific';

const navItems = (() => {
  // shop links only: the store's menu also holds policy, forum, blog and support links
  const nav = (cat.nav || []).filter((n) => n.name && !/^(home|shop all)$/i.test(n.name)
    && !/privacy|terms|forum|blog|support|contact|about|faq|warranty|shipping|return/i.test(n.name)).slice(0, 7);
  const blogLink = posts.length ? [{ name: 'Blog', href: u('/blog/'), blog: true }] : [];
  if (nav.length) return [...nav.map((n) => ({ name: n.name, href: /^brands?$/i.test(n.name.trim()) ? u('/brands/') : link(n.href), sale: /sale|black friday|deal/i.test(n.name) })), ...blogLink];
  return [...cats.filter((c) => !c.parent).slice(0, 7).map((c) => ({ name: c.name, href: u(c.path) })), ...blogLink];
})();

// footer links to the info pages the test site has (each one is left out when it isn't copied)
const footInfo = (paths) => paths.filter((p) => infoByPath.has(p)).map((p) => `<a href="${u(p)}">${esc(infoByPath.get(p).title)}</a>`).join('');

function shell({ title, desc = '', canonical = '/', page = 'page', body, crumbs = null, head = '', tail = '' }) {
  const bc = crumbs ? `<nav class="crumbs wrap" aria-label="Breadcrumb"><a href="${u('/')}">Home</a>${crumbs.map(([n, h], i) => `<span aria-hidden="true">/</span>${h && i < crumbs.length - 1 ? `<a href="${esc(h)}">${esc(n)}</a>` : `<span aria-current="page">${esc(n)}</span>`}`).join('')}</nav>` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} | Luna Cycle (test site)</title>
${desc ? `<meta name="description" content="${esc(desc.slice(0, 160))}">` : ''}
<link rel="canonical" href="${esc(ORIGIN + canonical)}">
<link rel="preload" href="${u('/fonts/inter-latin-400-normal.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${u('/fonts/manrope-latin-800-normal.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="preconnect" href="https://cdn11.bigcommerce.com">
<link rel="stylesheet" href="${u('/site.css')}?v=${VERSION}">${head}
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230E1116'/%3E%3Ctext x='16' y='22' font-family='Arial' font-weight='800' font-size='16' text-anchor='middle' fill='%23fff'%3EL%3C/text%3E%3C/svg%3E">
</head>
<body data-page="${page}" data-base="${BASE}" data-origin="${ORIGIN}" data-cdn="${CDN}">
<a class="skip" href="#main">Skip to content</a>
<div class="testbar">Test site for Luna Cycle. Prices and stock copied from lunacycle.com ${esc(fetchedText)}. Checkout happens on <a href="${ORIGIN}/">lunacycle.com</a>.</div>
${cat.banner ? `<div class="promo">${esc(cat.banner)}</div>` : ''}
<header class="site header">
<div class="wrap head">
<button class="iconbtn menu-btn" type="button" aria-label="Menu" aria-expanded="false" aria-controls="mainnav">${icon.menu}</button>
<a class="logo" href="${u('/')}">LUNA CYCLE</a>
<nav id="mainnav" class="mainnav" aria-label="Main">${navItems.map((n) => `<a href="${esc(n.href)}"${n.sale ? ' class="sale"' : ''}>${esc(n.name)}</a>`).join('')}</nav>
<form class="hsearch" role="search" action="${u('/search/')}" method="get"><label>${icon.search}<input type="search" name="q" aria-label="Search products" placeholder="Search bikes, parts or a part number"></label></form>
<div class="icons"><a class="iconbtn" href="${ORIGIN}/login.php" aria-label="Account on lunacycle.com">${icon.user}</a><a class="iconbtn" href="${ORIGIN}/cart.php" aria-label="Cart on lunacycle.com">${icon.cart}</a></div>
</div>
</header>
${bc}
<main id="main">
${body}
</main>
<footer class="site">
<div class="wrap foot">
<div><div class="logo">LUNA CYCLE</div><p>1475 E El Segundo Blvd, El Segundo, CA<br>Phone 866-655-LUNA (866-655-5862)</p></div>
<div><h2>Shop</h2>${navItems.filter((n) => !n.blog).slice(0, 6).map((n) => `<a href="${esc(n.href)}">${esc(n.name)}</a>`).join('')}</div>
<div><h2>Help</h2><a href="${ORIGIN}/support/" data-chat-href="${u('/support/')}">Support</a>${footInfo(['/shipping/', '/returns/', '/warranty/'])}<a href="${PARTS_URL}">Part Finder</a><a href="${link(ORIGIN + '/financing/')}">Financing</a>${posts.length ? `<a href="${u('/blog/')}">Blog</a>` : ''}${footInfo(['/about-us/'])}<a href="${ORIGIN}/cart.php">Cart</a></div>
<div><h2>About this test site</h2><p>A faster copy of lunacycle.com, made to try a new design. It is not indexed by search engines. Prices, photos and stock are copied from lunacycle.com once a day, so they can be up to a day old. Orders are placed on lunacycle.com.</p>${sitemapData ? `<p><a href="${u('/link-check/')}">Old-link check</a>: does every lunacycle.com address have a page here?</p>` : ''}</div>
</div>
<div class="wrap legal">${footInfo(['/privacy-policy/', '/terms-and-conditions/'])}<span>© Luna Cycle, El Segundo, California</span>
</div>
</footer>
${page === 'support' ? '' : `<a class="lt-launch" href="${ORIGIN}/support/">${icon.chat}<span>Chat with us</span></a>`}
<script src="${u('/lunachat.js')}?v=${VERSION}" defer></script>
<script src="${u('/site.js')}?v=${VERSION}" defer></script>${tail}
</body>
</html>`;
}

// ---------- pieces ----------
function priceHtml(p, big = false) {
  if (p.price === null || p.price === undefined) return '<span class="price muted">See price on lunacycle.com</span>';
  const from = p.from ? '<span class="from">From</span> ' : '';
  return `<span class="price${big ? ' big' : ''}">${from}${money(p.price)}</span>${p.was ? ` <s class="was">${money(p.was)}</s>` : ''}`;
}
function card(p, i = 0) {
  const sale = p.was && p.was > p.price;
  return `<a class="card" href="${u(p.path)}" data-i="${i}" data-price="${p.price ?? ''}" data-name="${esc((p.name || '').toLowerCase())}" data-avail="${esc(p.avail || '?')}">
<div class="cimg">${img(p.imgs[0], p.name, { sizes: '(max-width: 560px) 46vw, (max-width: 1000px) 30vw, 280px', w: 500 })}${sale ? '<span class="tag sale">Sale</span>' : ''}${p.avail === 'out' ? '<span class="tag out">Out of stock</span>' : p.avail === 'pre' ? '<span class="tag pre">Preorder</span>' : ''}</div>
<div class="cbody">${p.brand ? `<span class="brand">${esc(p.brand)}</span>` : ''}<span class="cname">${esc(p.name)}</span><span class="cprice">${priceHtml(p)}</span></div>
</a>`;
}
const grid = (list) => `<div class="grid">${list.map(card).join('\n')}</div>`;

function cartUrl(p, qty = 1) {
  return `${ORIGIN}/cart.php?action=add&product_id=${p.id}&qty=${qty}`;
}

function rewriteLinks(html) {
  if (!html) return '';
  const $ = cheerio.load(`<div id="r">${sanitize(html, ORIGIN)}</div>`, null, false);
  $('#r a[href]').each((_, a) => {
    const h = link($(a).attr('href'));
    $(a).attr('href', h);
    if (!h.startsWith(BASE)) { $(a).attr('rel', 'noopener'); }
  });
  $('#r img').each((_, im) => { $(im).attr('loading', 'lazy'); $(im).attr('decoding', 'async'); });
  $('#r table').each((_, t) => { $(t).wrap('<div class="tablewrap"></div>'); });
  // the store types its own bullet or check mark into many list items: drop the second dot
  $('#r ul').each((_, ul) => {
    const lis = $(ul).children('li');
    if (lis.length && lis.toArray().every((li) => /^\s*[•✓✔·▪►\-–]/.test($(li).text()))) $(ul).addClass('plain');
  });
  return $('#r').html();
}

// ---------- pages ----------
async function write(path, html) {
  let p = path;
  try { p = decodeURIComponent(path); } catch {}
  const file = p.endsWith('.html') ? `${OUT}${p}` : `${OUT}${p}index.html`;
  await mkdir(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  await writeFile(file, html);
}

// The "Questions about this part?" card under Add to cart (look B, canvas boards 13 and 14).
// Everyone sees it. With Luna Chat on (team browsers), a question button opens the chat and sends
// the question; for everyone else the buttons go to the Support page on lunacycle.com.
const askKind = (p) => (isBike(p) ? 'bike' : PART_WORDS.test(p.name || '') ? 'part' : 'product');
function askQuestions(p) {
  const n = p.name;
  const ship = p.avail === 'out'
    ? ['When will it be back in stock?', `When will the ${n} be back in stock?`]
    : ['When will it ship?', `When will the ${n} ship?`];
  if (askKind(p) === 'bike') return [ship, ['Can I see it in person?', `Can I see the ${n} in person?`], ['Which one is right for me?', `Is the ${n} the right bike for me?`]];
  return [['Will it fit my bike?', `Will the ${n} fit my bike?`], ship, ['How hard is it to install?', `How hard is the ${n} to install?`]];
}
const arrow = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
function askCard(p) {
  const kind = askKind(p);
  const id = `ask-${(p.id || p.path || '').toString().replace(/[^\w-]/g, '')}`;
  return `<section class="askcard" aria-labelledby="${id}">
<div class="askhead"><span class="askbrand">Luna Support</span><h2 id="${id}">Questions about this ${kind}?</h2><span class="asklive"><span class="dot" aria-hidden="true"></span>Answers in seconds, any time</span></div>
<div class="askbody">
<div class="askqs">${askQuestions(p).map(([label, q]) => `<a class="askq" href="${ORIGIN}/support/" data-chat-send="${esc(q)}">${esc(label)}${arrow}</a>`).join('')}</div>
<form class="askform chat-only" data-name="${esc(p.name)}"><input type="text" name="q" aria-label="Type your own question" placeholder="Or type your own question" maxlength="500" autocomplete="off" enterkeyhint="send"><button type="submit">Ask</button></form>
<a class="asklink chat-off" href="${ORIGIN}/support/">Or chat with Luna Support on lunacycle.com</a>
</div>
<p class="askfoot">A person on our team: Mon to Fri, 10am to 6pm Pacific · <a href="tel:+18666555862">866-655-LUNA</a></p>
</section>`;
}

function productPage(p) {
  const pc = productCats.get(p.path) || [];
  const deepest = pc.slice().sort((a, b) => depth(b) - depth(a))[0];
  const crumbs = (p.crumbs && p.crumbs.length ? p.crumbs.filter(([, h]) => h !== p.path).map(([n, h]) => [n, catByPath.has(h) ? u(h) : (h ? ORIGIN + h : '')]) : deepest ? chain(deepest) : []);
  crumbs.push([p.name, '']);
  const related = deepest ? deepest.items.filter((x) => x.path !== p.path).sort(inStockFirst).slice(0, 8) : [];
  const req = p.opts.filter((o) => o.req);
  const canCart = p.id && p.avail !== 'out' && !p.otherOpts && !p.partial;
  const availText = AVAIL[p.avail || '?'];
  const mainImg = p.imgs[0];
  const gallery = `<div class="gallery">
<div class="gmain" id="gmain">${img(mainImg, p.name, { sizes: '(max-width: 900px) 100vw, 640px', w: 960, eager: true })}</div>
${p.imgs.length > 1 ? `<div class="thumbs" role="list">${p.imgs.map((k, i) => `<button type="button" class="thumb" role="listitem" aria-label="Photo ${i + 1} of ${p.imgs.length}" aria-pressed="${i === 0}" data-src="${esc(imgSrc(k, 960))}" data-srcset="${esc(k.startsWith('abs:') ? '' : WIDTHS.map((x) => `${imgSrc(k, x)} ${x}w`).join(', '))}">${img(k, '', { sizes: '80px', w: 320 })}</button>`).join('')}</div>` : ''}
</div>`;
  const opts = p.opts.map((o) => `<label class="opt">${esc(o.label || 'Option')}${o.req ? '' : ' <span class="muted">(optional)</span>'}<select data-id="${esc(o.id)}" data-label="${esc(o.label)}"${o.req ? ' data-req="1"' : ''}><option value="">Choose…</option>${o.values.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></label>`).join('');
  let buy;
  if (canCart) {
    buy = `<div class="buy" data-product="${p.id}">
${opts}
<div class="buyrow"><label class="qty">Qty<input id="qty" type="number" min="1" max="99" value="1" inputmode="numeric"></label>
<a id="add" class="btn primary" href="${esc(cartUrl(p))}"${req.length ? ' aria-disabled="true" data-blocked="1"' : ''}>${p.avail === 'pre' ? 'Preorder' : 'Add to cart'}</a></div>
<p id="buyhelp" class="help" aria-live="polite">${req.length ? `Choose ${esc(req.map((o) => o.label).join(', '))} first.` : 'Adds this to your cart on lunacycle.com.'}</p>
${p.opts.length ? '<p class="help muted">The price can change with the options you pick. You see the final price in the cart.</p>' : ''}
</div>`;
  } else if (p.avail === 'out') {
    buy = `<div class="buy"><a class="btn ghost" href="${ORIGIN}${p.path}">Get a restock email on lunacycle.com</a></div>`;
  } else {
    buy = `<div class="buy"><a class="btn primary" href="${ORIGIN}${p.path}">Choose options on lunacycle.com</a><p class="help">This one has options this test page can't show yet.</p></div>`;
  }
  const videos = (p.videos || []).map((v) => `<button type="button" class="video" data-yt="${esc(v)}" aria-label="Play video"><img src="https://i.ytimg.com/vi/${esc(v)}/hqdefault.jpg" alt="" loading="lazy" width="480" height="360">${icon.play}</button>`).join('');
  const body = `<div class="wrap product">
${gallery}
<div class="pinfo">
${p.brand ? `<span class="brand">${esc(p.brand)}</span>` : ''}
<h1>${esc(p.name)}</h1>
<div class="pprice">${priceHtml(p, true)}</div>
<div class="stock ${esc(p.avail || '')}">${availText ? `<span class="dot" aria-hidden="true"></span>${availText}${p.stock && p.avail === 'in' && p.stock < 6 ? `, only ${p.stock} left` : ''}` : 'Check stock on lunacycle.com'}</div>
${p.sku ? `<div class="sku">SKU ${esc(p.sku)}</div>` : ''}
${buy}
${askCard(p)}
<ul class="perks"><li>Shipped from El Segundo, California</li>${/talaria/i.test(p.name) ? `<li>Can't name a part? <a href="${PARTS_URL}">Try the Part Finder</a></li>` : ''}</ul>
</div>
</div>
${p.desc || videos ? `<section class="wrap pdesc"><h2>Details</h2>${videos ? `<div class="videos">${videos}</div>` : ''}<div class="rich">${rewriteLinks(p.desc)}</div>${p.partial ? `<p><a href="${ORIGIN}${p.path}">See the full details on lunacycle.com</a></p>` : ''}</section>` : p.partial ? `<section class="wrap pdesc"><p><a href="${ORIGIN}${p.path}">See the full details on lunacycle.com</a></p></section>` : ''}
${related.length ? `<section class="wrap rel"><div class="sechead"><h2>More in ${esc(deepest.name)}</h2><a href="${u(deepest.path)}">See all →</a></div>${grid(related)}</section>` : ''}
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: p.name, sku: p.sku || undefined, brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined, image: p.imgs.slice(0, 3).map((k) => imgSrc(k, 1280)), offers: p.price ? { '@type': 'Offer', price: p.price, priceCurrency: 'USD', url: ORIGIN + p.path, availability: p.avail === 'in' ? 'https://schema.org/InStock' : p.avail === 'out' ? 'https://schema.org/OutOfStock' : undefined } : undefined }).replace(/</g, '\\u003c')}</script>`;
  return shell({ title: p.name, desc: p.short, canonical: p.path, page: 'product', body, crumbs });
}

function chain(c) {
  const out = [];
  let x = c, n = 0;
  while (x && n++ < 8) { out.unshift([x.name, u(x.path)]); x = x.parent ? catByPath.get(x.parent) : null; }
  return out;
}

function categoryPage(c) {
  const crumbs = chain(c); crumbs[crumbs.length - 1] = [c.name, ''];
  const items = c.items.length ? c.items : c.all;
  const kids = c.kids.length ? `<div class="chips" aria-label="Sections">${c.kids.map((k) => `<a class="chip" href="${u(k.path)}">${esc(k.name)}<span class="n">${k.all.length}</span></a>`).join('')}</div>` : '';
  const xxx = c.path !== '/xxx-oem-parts/' && (/xxx/i.test(c.name) || /talaria/i.test(c.name)) ? `<a class="finderband" href="${u('/xxx-oem-parts/')}"><strong>Talaria XXX, XXX Pro or Mini?</strong> Find your part on the factory drawings →</a>`
    : /bafang|bbshd|bbs02/i.test(c.name) && !partsPaths.has(c.path) ? `<a class="finderband" href="${u('/bafang-parts/')}"><strong>Bafang BBSHD or BBS02?</strong> Find your part on the motor drawings →</a>` : '';
  const body = `<div class="wrap cat">
<div class="cathead"><h1>${esc(c.name)}</h1><span class="muted" id="count">${items.length} ${items.length === 1 ? 'product' : 'products'}</span></div>
${kids}${xxx}
${items.length ? `<div class="tools"><label class="check"><input type="checkbox" id="instock"> In stock only</label><label class="sortby">Sort<select id="sort"><option value="feat">Featured</option><option value="plh">Price, low to high</option><option value="phl">Price, high to low</option><option value="az">Name, A to Z</option></select></label></div>
<div id="grid">${grid(items)}</div><p id="none" class="empty" hidden>Nothing in stock here right now. Untick "In stock only" to see everything.</p>` : `<p class="empty">No products listed here right now.</p>`}
${c.desc ? `<div class="rich catdesc">${rewriteLinks(c.desc)}</div>` : ''}
</div>`;
  return shell({ title: c.name, desc: cheerio.load(c.desc || '').text().trim().slice(0, 160), canonical: c.path, page: 'category', body, crumbs });
}

function homePage() {
  const bikes = products.filter((p) => isBike(p) && p.imgs.length).sort((a, b) => inStockFirst(a, b) || (b.price || 0) - (a.price || 0));
  const hero = products.find((p) => /talaria xxx pro\b/i.test(p.name) && isBike(p) && p.imgs.length) || bikes[0];
  const showBikes = bikes.filter((p) => p !== hero).slice(0, 8);
  const brands = featuredBrands;
  const tops = cats.filter((c) => !c.parent && c.items.length).sort((a, b) => b.items.length - a.items.length).slice(0, 8);
  const talariaParts = cats.find((c) => /talaria/i.test(c.name) && /part/i.test(c.name)) || cats.find((c) => /talaria/i.test(c.name));
  const sale = products.filter((p) => p.was && p.was > p.price && p.imgs.length && p.avail !== 'out').sort((a, b) => (b.was - b.price) - (a.was - a.price)).slice(0, 4);
  const body = `${hero ? `<section class="hero"><div class="wrap herogrid">
<div class="herotext"><span class="eyebrow">Featured e-moto</span><h1>${esc(hero.name.replace(/^talaria\s+/i, 'Talaria '))}</h1>
<p>Electric dirt bikes, pit bikes and ebikes. Shop online, or come see them at our showroom in El Segundo, California.</p>
<div class="heroprice">${priceHtml(hero, true)}</div>
<div class="btns"><a class="btn primary" href="${u(hero.path)}">Shop the ${esc(hero.name.replace(/^talaria\s+/i, ''))}</a><a class="btn ghost" href="#bikes">See all bikes</a></div></div>
<div class="heroimg">${img(hero.imgs[0], hero.name, { sizes: '(max-width: 900px) 92vw, 600px', w: 960, eager: true })}</div>
</div></section>` : ''}
${brands.length ? `<section class="wrap brands"><span class="label">Shop by brand</span>${brands.map((b) => `<a class="chip" href="${u(b.path)}">${esc(b.name)}</a>`).join('')}<a class="chip" href="${u('/brands/')}">All brands</a></section>` : ''}
<section id="bikes" class="wrap sec"><div class="sechead"><h2>Shop bikes</h2></div>${grid(showBikes)}</section>
<section class="band"><div class="wrap partsband">
<div><h2>Find parts that fit your bike</h2><p>Talaria XXX, XXX Pro, Mini and Sting MX3, MX4, MX5 owners: tap where it broke and pick the part off Talaria's own factory drawing. Bafang BBSHD and BBS02 motors have their own parts drawings.</p></div>
<div class="btns"><a class="btn primary" href="${u('/xxx-oem-parts/')}">XXX parts on the drawings</a>${partsPaths.has('/mx4-oem-parts/') ? `<a class="btn ghost" href="${u('/mx4-oem-parts/')}">Sting MX3, MX4, MX5 parts</a>` : ''}<a class="btn ghost" href="${u('/bafang-parts/')}">BBSHD and BBS02 parts</a><a class="btn ghost" href="${PARTS_URL}">Ask the Part Finder</a></div>
</div></section>
${sale.length ? `<section class="wrap sec"><div class="sechead"><h2>On sale</h2></div>${grid(sale)}</section>` : ''}
${posts.length >= 3 ? `<section class="wrap sec"><div class="sechead"><h2>From the blog</h2><a href="${u('/blog/')}">All posts →</a></div><div class="posts">${posts.slice(0, 3).map((x) => postCard(x)).join('\n')}</div></section>` : ''}
${tops.length ? `<section class="wrap sec"><div class="sechead"><h2>Shop by category</h2></div><div class="tiles">${tops.map((c) => { const p = c.items.find((x) => x.imgs.length); return `<a class="tile" href="${u(c.path)}"><div class="timg">${p ? img(p.imgs[0], '', { sizes: '200px', w: 320 }) : ''}</div><span class="tname">${esc(c.name)}</span><span class="muted">${c.items.length} products</span></a>`; }).join('')}</div></section>` : ''}`;
  return shell({ title: 'Electric dirt bikes, e-motos and parts', desc: 'Talaria, ERide and Luna e-motos, ebikes and parts.', canonical: '/', page: 'home', body });
}

function brandsPage() {
  const body = `<div class="wrap cat"><div class="cathead"><h1>Brands</h1><span class="muted">${brandList.length} brands</span></div>
<div class="tiles">${brandList.map((b) => { const p = b.items.find((x) => isBike(x) && x.imgs.length) || b.items.find((x) => x.imgs.length); return `<a class="tile" href="${u(b.path)}"><div class="timg">${p ? img(p.imgs[0], '', { sizes: '200px', w: 320 }) : ''}</div><span class="tname">${esc(b.name)}</span><span class="muted">${b.items.length} ${b.items.length === 1 ? 'product' : 'products'}</span></a>`; }).join('')}</div></div>`;
  return shell({ title: 'Brands', desc: 'Shop Luna Cycle by brand: ' + brandList.slice(0, 8).map((b) => b.name).join(', ') + '.', canonical: '/brands/', page: 'brands', body, crumbs: [['Brands', '']] });
}

function brandPage(b) {
  if (b.empty) {
    const body = `<div class="wrap cat"><div class="cathead"><h1>${esc(b.name)}</h1></div>
<p class="empty">${b.storeListed === 0 ? `lunacycle.com lists no ${esc(b.name)} products right now.` : `The test site has no ${esc(b.name)} products copied right now.`} <a class="btn primary" href="${ORIGIN}${esc(b.path)}">See ${esc(b.name)} on lunacycle.com</a> <a class="btn ghost" href="${u('/brands/')}">All brands</a></p></div>`;
    return shell({ title: b.name, desc: `${b.name} at Luna Cycle.`, canonical: b.path, page: 'category', body, crumbs: [['Brands', u('/brands/')], [b.name, '']] });
  }
  const items = [...b.items].sort((x, y) => (isBike(y) ? 1 : 0) - (isBike(x) ? 1 : 0) || inStockFirst(x, y) || (y.price || 0) - (x.price || 0));
  const parts = cats.find((c) => c.name.toLowerCase() === (b.name + ' parts').toLowerCase() || c.name.toLowerCase().replace(/[^a-z]/g, '') === (b.name + 'parts').toLowerCase().replace(/[^a-z]/g, ''));
  const band = /talaria/i.test(b.name) ? `<a class="finderband" href="${u('/xxx-oem-parts/')}"><strong>Talaria XXX, XXX Pro or Mini?</strong> Find your part on the factory drawings →</a>`
    : /bafang/i.test(b.name) ? `<a class="finderband" href="${u('/bafang-parts/')}"><strong>Bafang BBSHD or BBS02?</strong> Find your part on the motor drawings →</a>` : '';
  const body = `<div class="wrap cat">
<div class="cathead"><h1>${esc(b.name)}</h1><span class="muted" id="count">${items.length} ${items.length === 1 ? 'product' : 'products'}</span></div>
${parts ? `<div class="chips" aria-label="Sections"><a class="chip" href="${u(parts.path)}">${esc(parts.name)}<span class="n">${parts.all.length}</span></a></div>` : ''}${band}
<div class="tools"><label class="check"><input type="checkbox" id="instock"> In stock only</label><label class="sortby">Sort<select id="sort"><option value="feat">Featured</option><option value="plh">Price, low to high</option><option value="phl">Price, high to low</option><option value="az">Name, A to Z</option></select></label></div>
<div id="grid">${grid(items)}</div><p id="none" class="empty" hidden>Nothing in stock here right now. Untick "In stock only" to see everything.</p>
</div>`;
  return shell({ title: b.name, desc: b.name + ' at Luna Cycle: ' + items.slice(0, 4).map((p) => p.name).join(', ') + '.', canonical: b.path, page: 'category', body, crumbs: [['Brands', u('/brands/')], [b.name, '']] });
}

function searchPage() {
  const body = `<div class="wrap cat"><div class="cathead"><h1>Search</h1></div>
<form class="bigsearch" role="search" action="${u('/search/')}" method="get"><label>${icon.search}<input id="q" type="search" name="q" aria-label="Search" placeholder="Search bikes, parts or a part number" autofocus></label></form>
<p id="scount" class="muted" aria-live="polite"></p><p id="sask" class="sask chat-only" hidden><button type="button" class="btn primary" data-chat-ask="">${icon.chat}Ask Luna Support</button><span class="muted">Tell us what you're looking for. We'll find it, or tell you where to get it.</span></p><div id="results" class="grid"></div>
<noscript><p>Search needs JavaScript. You can also <a href="${ORIGIN}/search.php">search on lunacycle.com</a>.</p></noscript></div>`;
  return shell({ title: 'Search', canonical: '/search.php', page: 'search', body });
}

function supportPage() {
  // The team's Luna Chat test docks into #lc-dock (only in a browser that opened the test link).
  // Everyone else sees the store's own ways to reach Luna, and the chat on lunacycle.com.
  const topics = [
    ['Where is my order?', 'Where is my order?'],
    ['My bike has a problem', 'My bike has a problem and I need help fixing it.'],
    ['I need a part', 'I need a part for my bike.'],
    ['Help me pick a bike', 'Can you help me pick a bike?'],
  ];
  const card = (ic, h, body, link, label) => `<div class="scard"><span class="sic">${ic}</span><div><h2>${h}</h2><p>${body}</p>${link ? `<a href="${esc(link)}">${label}</a>` : ''}</div></div>`;
  const body = `<div class="wrap support">
<div class="cathead"><h1>Support</h1><p class="muted">Questions about a bike, an order or a part? Here is how to reach us.</p></div>
<div class="sgrid">
<section class="schat" aria-label="Chat with Luna Support">
<div id="lc-dock"></div>
<div class="nochat"><span class="sic">${icon.chat}</span><h2>Chat with Luna Support</h2><p>Our chat answers any time, day or night: order status, troubleshooting, parts and picking a bike. A person joins Monday to Friday, 10am to 6pm Pacific.</p><a class="btn primary" href="${ORIGIN}/support/">Open the chat on lunacycle.com</a></div>
</section>
<aside class="scards">
<div class="stopics chat-only"><h2>Start with a topic</h2><div class="chips">${topics.map(([t, m]) => `<button type="button" class="chip" data-chat-send="${esc(m)}">${esc(t)}</button>`).join('')}</div></div>
${card(icon.phone, 'Call 866-655-LUNA', '(866-655-5862). Our phone assistant answers any time. A person picks up Monday to Friday, 10am to 6pm Pacific.', 'tel:+18666555862', 'Call now')}
${card(icon.mail, 'Email us', 'support@lunacycle.com. We reply during opening hours.', 'mailto:support@lunacycle.com', 'support@lunacycle.com')}
${card(icon.pin, 'Visit the shop', '1475 E El Segundo Blvd, El Segundo, CA. Drop-off and pickup Tuesday to Saturday, 11am to 5pm.', 'https://maps.google.com/?q=1475+E+El+Segundo+Blvd,+El+Segundo,+CA', 'Get directions')}
${card(icon.wrench, 'Find a part', 'Pick the part off the factory drawing for the Talaria XXX family, the Sting and Bafang BBSHD and BBS02 motors.', PARTS_URL, 'Open the Part Finder')}
</aside>
</div>
</div>`;
  return shell({ title: 'Support', desc: 'Chat, call, email or visit Luna Cycle Support.', canonical: '/support/', page: 'support', body, crumbs: [['Support', '']] });
}

// ---------- blog ----------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? `${MON[+m[2] - 1]} ${+m[3]}, ${m[1]}` : ''; };
const readTime = (w) => `${Math.max(1, Math.round((w || 0) / 220))} min read`;
function postCard(x, { big = false, eager = false } = {}) {
  const thumb = x.thumb ? img(x.thumb, '', { sizes: big ? '(max-width: 900px) 92vw, 640px' : '(max-width: 640px) 92vw, (max-width: 1000px) 45vw, 400px', w: big ? 960 : 640, eager, cls: 'pimgi' }) : `<span class="pimgnone" aria-hidden="true">LUNA CYCLE</span>`;
  const H = big ? 'h2' : 'h3';
  return `<a class="pcard${big ? ' big' : ''}" href="${u(x.path)}">
<div class="pimg">${thumb}</div>
<div class="pbody">${x.date ? `<time datetime="${esc(x.date)}">${esc(niceDate(x.date))}</time>` : ''}<${H}>${esc(x.title)}</${H}>${x.excerpt ? `<p>${esc(x.excerpt)}</p>` : ''}<span class="more">Read the post${arrow}</span></div>
</a>`;
}
function postBody(x) {
  let html = rewriteLinks(x.html);
  html = html.replace(/<p>\s*\[\[yt:([\w-]{11})\]\]\s*<\/p>|\[\[yt:([\w-]{11})\]\]/g, (_, a, b) => {
    const v = a || b;
    return `<button type="button" class="video" data-yt="${esc(v)}" aria-label="Play video"><img src="https://i.ytimg.com/vi/${esc(v)}/hqdefault.jpg" alt="" loading="lazy" width="480" height="360">${icon.play}</button>`;
  });
  return html;
}
function blogIndexPage() {
  const [first, ...rest] = posts;
  const body = `<div class="wrap blog">
<div class="bloghead"><span class="eyebrow">From the shop in El Segundo</span><h1>The Luna Cycle blog</h1><p class="muted">New bikes, sales, how-tos and news. ${posts.length} posts.</p></div>
${first ? postCard(first, { big: true, eager: true }) : ''}
${rest.length ? `<div class="posts">${rest.map((x) => postCard(x)).join('\n')}</div>` : ''}
</div>`;
  return shell({ title: 'Blog', desc: 'The Luna Cycle blog: new bikes, sales, how-tos and news from the shop in El Segundo, California.', canonical: '/blog/', page: 'blog', body, crumbs: [['Blog', '']] });
}
function blogPostPage(x, i) {
  const more = posts.filter((y) => y !== x).slice(0, 3);
  // No hero when the post itself opens with a picture (it is usually the same one, maybe as a banner).
  const lead = x.html.includes('<img') ? x.html.split('<img')[0].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim() : 'text';
  if (!x.html) {
    const body = `<article class="wrap post"><header class="posthead"><a class="eyebrow" href="${u('/blog/')}">Blog</a><h1>${esc(x.title)}</h1></header>
<p class="empty">This post is an embed from another website (a poll), so it only shows on lunacycle.com. <a class="btn primary" href="${ORIGIN}${esc(x.path)}">Open it on lunacycle.com</a> <a class="btn ghost" href="${u('/blog/')}">All posts</a></p></article>`;
    return shell({ title: x.title, desc: x.title, canonical: x.path, page: 'post', body, crumbs: [['Blog', u('/blog/')], [x.title, '']] });
  }
  const hero = x.thumb && !x.startsWithImg && lead ? `<div class="posthero">${img(x.thumb, x.title, { sizes: '(max-width: 820px) 92vw, 760px', w: 1280, eager: true })}</div>` : '';
  const meta = [x.date ? `<time datetime="${esc(x.date)}">${esc(niceDate(x.date))}</time>` : '', x.author ? esc(x.author) : '', x.words ? readTime(x.words) : ''].filter(Boolean).join('<span aria-hidden="true"> · </span>');
  const ask = `Question about the blog post "${x.title}": `;
  const body = `<article class="wrap post">
<header class="posthead"><a class="eyebrow" href="${u('/blog/')}">Blog</a><h1>${esc(x.title)}</h1>${meta ? `<p class="meta">${meta}</p>` : ''}</header>
${hero}
<div class="rich postbody">${postBody(x)}</div>
<aside class="postask" aria-label="Questions about this post">
<div><span class="askbrand">Luna Support</span><h2>Questions about this post?</h2><p>Ask about a bike, a part or a sale. The chat answers in seconds, any time.</p></div>
<div class="btns"><a class="btn primary" href="${ORIGIN}/support/" data-chat-ask="${esc(ask)}">${icon.chat}Ask Luna Support</a><a class="btn ghost" href="${ORIGIN}${x.path}">Read it on lunacycle.com</a></div>
</aside>
</article>
${more.length ? `<section class="wrap rel"><div class="sechead"><h2>More from the blog</h2><a href="${u('/blog/')}">All posts →</a></div><div class="posts">${more.map((y) => postCard(y)).join('\n')}</div></section>` : ''}
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: x.title, datePublished: x.date || undefined, author: x.author ? { '@type': 'Organization', name: x.author } : undefined, image: x.thumb ? imgSrc(x.thumb, 1280) : undefined, url: ORIGIN + x.path }).replace(/</g, '\\u003c')}</script>`;
  return shell({ title: x.title, desc: x.excerpt, canonical: x.path, page: 'post', body, crumbs: [['Blog', u('/blog/')], [x.title, '']] });
}

// ---------- info pages (shipping, returns, about us, privacy, terms, financing) ----------
function infoPage(x) {
  const { html, toc } = headingIds(postBody(x), { promote: true });
  const showToc = toc.length >= 4;
  const ask = x.ask || `Question about ${x.title.toLowerCase().startsWith('the ') ? '' : 'the '}${x.title} page: `;
  const others = infoPages.filter((y) => y !== x && !/privacy|terms/i.test(y.path)).slice(0, 4);
  const body = `<article class="wrap post info">
<header class="posthead"><span class="eyebrow">Luna Cycle</span><h1>${esc(x.title)}</h1></header>
${showToc ? `<nav class="ontoc" aria-label="On this page"><h2>On this page</h2><ol>${toc.map((t) => `<li><a href="#${esc(t.id)}">${esc(t.text)}</a></li>`).join('')}</ol></nav>` : ''}
<div class="rich postbody">${html}</div>
<aside class="postask" aria-label="Questions">
<div><span class="askbrand">Luna Support</span><h2>Still have a question?</h2><p>Ask about shipping, returns, an order or a part. The chat answers in seconds, any time.</p></div>
<div class="btns"><a class="btn primary" href="${ORIGIN}/support/" data-chat-ask="${esc(ask)}">${icon.chat}${esc(x.askLabel || 'Ask Luna Support')}</a>${x.own ? '' : `<a class="btn ghost" href="${ORIGIN}${esc(x.path)}">Read it on lunacycle.com</a>`}</div>
</aside>
${others.length ? `<nav class="infomore" aria-label="More help pages">${others.map((y) => `<a href="${u(y.path)}">${esc(y.title)}${arrow}</a>`).join('')}</nav>` : ''}
</article>`;
  return shell({ title: x.title, desc: x.desc, canonical: x.path, page: 'info', body, crumbs: [[x.title, '']] });
}

// ---------- parts pages (the store's own apps) ----------
// pics: the drawings app's pictures, copied by fetch-parts.mjs into data/parts/img/<pics>, served from the test
// site itself (the store's own picture addresses change with every theme upload)
const STING = { store: 'sting', chunks: ['talaria-sting'], pics: 'talaria/sting/' };
const PARTS = [
  { path: '/xxx-oem-parts/', store: 'xxx', chunks: ['talaria-xxx'] },
  { path: '/mx3-oem-parts/', ...STING },
  { path: '/mx4-oem-parts/', ...STING },
  { path: '/mx5-oem-parts/', ...STING },
  { path: '/bafang-parts/', store: 'bafang', chunks: ['bafang-parts'] },
  { path: '/bbshd-parts/', store: 'bafang', chunks: ['bafang-parts'] },
  { path: '/bbs02-parts/', store: 'bafang', chunks: ['bafang-parts'] },
].filter((x) => existsSync(`${RAW}/page${x.path.replace(/\//g, '_').replace(/_$/, '')}.html`) && x.chunks.every((c) => existsSync(`${RAW}/chunk.${c}.js`)));
// A page's chunk asks for modules that sit in the theme's numbered chunks, whose numbers change with each theme
// build (the Bafang data moved from chunk 75 to chunk 620). Each page gets the chunks that hold them,
// first. Only the live theme's chunks count (chunks.json, written by fetch-parts.mjs) when the copy lists them.
{
  const listed = existsSync(`${RAW}/chunks.json`) ? JSON.parse(await readFile(`${RAW}/chunks.json`, 'utf8')).chunks : null;
  const files = existsSync(RAW) ? (await readdir(RAW)).filter((f) => /^chunk\.[\w-]+\.js$/.test(f)).map((f) => f.slice(6, -3)) : [];
  const live = files.filter((c) => !listed || listed.includes(c));
  const src = new Map();
  for (const c of live) src.set(c, await readFile(`${RAW}/chunk.${c}.js`, 'utf8'));
  const holder = new Map();
  for (const [c, s] of src) for (const id of entryModules(s)) if (!holder.has(id)) holder.set(id, c);
  for (const x of PARTS) {
    const want = [];
    const add = (c) => {
      if (want.includes(c) || !src.has(c)) return;
      const s = src.get(c), own = new Set(entryModules(s));
      for (const id of moduleNeeds(s)) if (!own.has(id) && holder.has(id)) add(holder.get(id));
      want.push(c);
    };
    x.chunks.forEach(add);
    x.chunks = want.length ? want : x.chunks;
  }
}
const partsPaths = new Set(PARTS.map((x) => x.path));
const STORES = {
  xxx: { listings: ['/xxx-oem-parts/', '/upgrade-parts/'] },
  sting: { listings: ['/mx3-oem-parts/', '/mx4-oem-parts/', '/mx5-oem-parts/'] },
  // listing: the page whose answer also lists every product the app knows (the app's data is in its pages' chunks)
  bafang: { listings: ['/bbshd-parts/', '/bbs02-parts/', '/accs/', '/displays/', '/cables/', '/install-tools/', '/bbsxx-parts/', '/ultra-parts/', '/bafangparts/', '/bafang-parts/'], listing: '/bafang-parts/' },
};
// A theme chunk as the test site serves it. src/parts-data/<chunk>.json, when there is one, holds newer data for
// that app than the live theme has yet (e.g. a parts check built into a theme that is not applied yet): it replaces
// the chunk's data until the store's own copy is as new (its "version", like "theme-1.12.6").
const chunkCache = new Map();
async function chunkSource(ch) {
  if (chunkCache.has(ch)) return chunkCache.get(ch);
  const src = await readFile(`${RAW}/chunk.${ch}.js`, 'utf8');
  const file = `src/parts-data/${ch}.json`;
  let out = src;
  if (existsSync(file)) out = withData(src, JSON.parse(await readFile(file, 'utf8')), ch);
  chunkCache.set(ch, out);
  return out;
}
const PARTS_FONTS = 'https://fonts.googleapis.com/css?family=Montserrat:700,500%7CInter:400%7CBarlow+Condensed:700&display=swap';

async function partsPage(x) {
  const raw = await readFile(`${RAW}/page${x.path.replace(/\//g, '_').replace(/_$/, '')}.html`, 'utf8');
  const got = partsBody(raw, link);
  if (!got) return null;
  // the app finds its pictures beside the one picture address its mount names (data-img-base)
  if (x.pics && existsSync(`data/parts/img/${x.pics}`)) {
    got.html = got.html.replace(/(data-img-base=")[^"]*\/img\/([^"]*)"/, (m, a, rest) => (rest.startsWith(x.pics) ? `${a}${u('/lpx/img/' + rest)}"` : m));
  }
  const c = catByPath.get(x.path);
  const crumbs = c ? chain(c) : [];
  if (crumbs.length) crumbs[crumbs.length - 1] = [crumbs[crumbs.length - 1][0], ''];
  const runs = [];
  for (const ch of x.chunks) runs.push({ ch, entries: entryModules(await chunkSource(ch)) });
  const cfg = { base: BASE, origin: ORIGIN, cdn: CDN, store: `${u('/lpx/' + x.store + '.json')}?v=${VERSION}`, run: runs.slice(-1).flatMap((r) => r.entries) };
  const head = `\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link rel="stylesheet" href="${PARTS_FONTS}">\n<link rel="stylesheet" href="${u('/lpx/parts.css')}?v=${VERSION}">`;
  const tail = `\n<script>window.LUNA_PARTS=${JSON.stringify(cfg).replace(/</g, '\\u003c')};</script>\n<script src="${u('/lpx/parts-shim.js')}?v=${VERSION}" defer></script>`
    + runs.map((r) => `\n<script src="${u('/lpx/chunk.' + r.ch + '.js')}?v=${VERSION}" defer></script>`).join('');
  const title = (got.title || (c && c.name) || 'Parts').replace(/\s*[-|]\s*Luna Cycle.*$/i, '').trim();
  return shell({ title, desc: got.desc, canonical: x.path, page: 'parts', body: `<div class="partswrap">${got.html}</div>`, crumbs: crumbs.length ? crumbs : null, head, tail });
}
function redirectPage(to, title) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title><meta http-equiv="refresh" content="0; url=${esc(to)}"><link rel="canonical" href="${esc(to)}"></head><body><p><a href="${esc(to)}">${esc(title)}</a></p><script>location.replace(${JSON.stringify(to)}+location.hash)</script></body></html>`;
}

function notFound() {
  return shell({ title: 'Page not found', page: 'nf', body: `<div class="wrap nf"><h1>That page isn't on the test site</h1><p>It may be on the real store. <a class="btn primary" id="nflink" href="${ORIGIN}/">Open it on lunacycle.com</a> <a class="btn ghost" href="${u('/')}">Test site home</a></p></div>` });
}

// ---------- run ----------
const VERSION = (cat.fetchedAt || '').replace(/\D/g, '').slice(0, 12) || String(Date.now());
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await cp('src/fonts', `${OUT}/fonts`, { recursive: true });
await cp('src/site.css', `${OUT}/site.css`);
await cp('src/site.js', `${OUT}/site.js`);
await cp('src/lunachat.js', `${OUT}/lunachat.js`);

await write('/', homePage());
let nCat = 0, nProd = 0;
const special = new Set(['/', '/search/', '/xxx-pro-parts/', ...partsPaths]);
for (const c of cats) { if (special.has(c.path)) continue; await write(c.path, categoryPage(c)); nCat++; }
for (const p of products) { if (!p.path || catByPath.has(p.path) || special.has(p.path)) continue; await write(p.path, productPage(p)); nProd++; }
await write('/search/', searchPage());
if (!catByPath.has('/support/')) await write('/support/', supportPage());
await write('/brands/', brandsPage());
let nPosts = 0;
if (posts.length) { await write('/blog/', blogIndexPage()); for (const x of allPosts) { await write(x.path, blogPostPage(x)); nPosts++; } }
const brandPages = new Set([...brandList, ...brandByPath.values()]);
for (const b of brandPages) if (!byPath.has(b.path) && !catByPath.has(b.path) && !RESERVED.has(b.path)) await write(b.path, brandPage(b));
let nInfo = 0;
for (const x of infoPages) { await write(x.path, infoPage(x)); nInfo++; }
// the parts pages: the store's own apps, with a store file to answer them
let nParts = 0;
if (PARTS.length) {
  await mkdir(`${OUT}/lpx`, { recursive: true });
  const used = new Set(PARTS.flatMap((x) => x.chunks));
  for (const ch of used) await writeFile(`${OUT}/lpx/chunk.${ch}.js`, await chunkSource(ch));
  for (const pics of new Set(PARTS.map((x) => x.pics).filter(Boolean))) {
    if (existsSync(`data/parts/img/${pics}`)) await cp(`data/parts/img/${pics}`, `${OUT}/lpx/img/${pics}`, { recursive: true });
  }
  await cp('src/parts-shim.js', `${OUT}/lpx/parts-shim.js`);
  const themeBase = existsSync(`${RAW}/theme.txt`) ? (await readFile(`${RAW}/theme.txt`, 'utf8')).trim().split(/\s+/)[0] + 'css/theme.css' : '';
  if (existsSync(`${RAW}/theme.css`)) await writeFile(`${OUT}/lpx/parts.css`, partsCss(await readFile(`${RAW}/theme.css`, 'utf8'), themeBase));
  const pages = [...cats.map((c) => c.path), ...partsPaths];
  for (const name of new Set(PARTS.map((x) => x.store))) {
    const st = STORES[name];
    const apps = [];
    for (const ch of new Set(PARTS.filter((x) => x.store === name).flatMap((x) => x.chunks))) apps.push({ src: await chunkSource(ch), listing: st.listing });
    await writeFile(`${OUT}/lpx/${name}.json`, JSON.stringify(partsStore({ products, catByPath, listings: st.listings, apps, pages })));
  }
  for (const x of PARTS) { const html = await partsPage(x); if (html) { await write(x.path, html); nParts++; } else if (catByPath.has(x.path)) await write(x.path, categoryPage(catByPath.get(x.path))); }
}
for (const x of ['/xxx-oem-parts/', '/bafang-parts/', '/bbshd-parts/', '/bbs02-parts/']) if (!partsPaths.has(x) && catByPath.has(x)) { await write(x, categoryPage(catByPath.get(x))); nCat++; }
await write('/xxx-pro-parts/', redirectPage(u('/xxx-oem-parts/') + '?bike=pro', 'Talaria XXX Pro parts'));
await writeFile(`${OUT}/404.html`, notFound());
await writeFile(`${OUT}/search.json`, JSON.stringify(products.filter((p) => p.path && p.name).map((p) => [p.path, p.name, p.brand || '', p.price ?? null, p.imgs[0] || '', p.avail || '?', p.sku || '', p.was || null])));
await writeFile(`${OUT}/robots.txt`, 'User-agent: *\nDisallow: /\n');
await writeFile(`${OUT}/.nojekyll`, '');
await writeFile(`${OUT}/build.json`, JSON.stringify({ builtAt: new Date().toISOString(), fetchedAt: cat.fetchedAt, base: BASE, categories: nCat, products: nProd, posts: nPosts, pages: nInfo, brands: brandPages.size }, null, 1));
console.log(`built ${OUT}/: home, ${nCat} categories, ${nProd} products, search, ${nParts} parts pages, ${nPosts} blog posts, ${nInfo} info pages, ${brandPages.size} brand pages (base ${BASE})`);

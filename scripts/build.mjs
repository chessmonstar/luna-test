// Builds the static test site from data/catalog.json into dist/.
//   node scripts/build.mjs
//   BASE_PATH=/luna-test/ node scripts/build.mjs   (GitHub Pages project site)
import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import * as cheerio from 'cheerio';
import { sanitize } from './parse.mjs';

const BASE = ('/' + (process.env.BASE_PATH || '/').replace(/^\/+|\/+$/g, '') + '/').replace(/\/+/g, '/');
const OUT = process.env.OUT || 'dist';
const ORIGIN = 'https://lunacycle.com';
const CDN = process.env.CDN_BASE || 'https://cdn11.bigcommerce.com/s-9vkjq73s/images/stencil/';
const PARTS_URL = 'https://luna-support-agent-608505638051.us-central1.run.app/parts';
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
  play: '<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30" fill="rgba(14,17,22,.78)"/><path d="M26 20l18 12-18 12z" fill="#fff"/></svg>',
};

// ---------- data ----------
if (!existsSync(CATALOG)) { console.error(`No ${CATALOG}. Run: node scripts/fetch.mjs`); process.exit(1); }
const cat = JSON.parse(await readFile(CATALOG, 'utf8'));
const products = cat.products.map((p) => ({ ...p, imgs: p.imgs && p.imgs.length ? p.imgs : (p.img ? [p.img] : []), opts: p.opts || [], crumbs: p.crumbs || [], cats: p.cats || [] }));
const byPath = new Map(products.map((p) => [p.path, p]));
const cats = (cat.categories || []).filter((c) => c.path && c.name);
const catByPath = new Map(cats.map((c) => [c.path, c]));
const ourPath = (path) => byPath.has(path) || catByPath.has(path);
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
  if (nav.length) return nav.map((n) => ({ name: n.name, href: link(n.href), sale: /sale|black friday|deal/i.test(n.name) }));
  return cats.filter((c) => !c.parent).slice(0, 7).map((c) => ({ name: c.name, href: u(c.path) }));
})();

function shell({ title, desc = '', canonical = '/', page = 'page', body, crumbs = null }) {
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
<link rel="stylesheet" href="${u('/site.css')}?v=${VERSION}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230E1116'/%3E%3Ctext x='16' y='22' font-family='Arial' font-weight='800' font-size='16' text-anchor='middle' fill='%23fff'%3EL%3C/text%3E%3C/svg%3E">
</head>
<body data-page="${page}" data-base="${BASE}" data-origin="${ORIGIN}" data-cdn="${CDN}">
<a class="skip" href="#main">Skip to content</a>
<div class="testbar">Test site for Luna Cycle. Prices and stock copied from lunacycle.com ${esc(fetchedText)}. Checkout happens on <a href="${ORIGIN}/">lunacycle.com</a>.</div>
${cat.banner ? `<div class="promo">${esc(cat.banner)}</div>` : ''}
<header class="site">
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
<div><h2>Shop</h2>${navItems.slice(0, 6).map((n) => `<a href="${esc(n.href)}">${esc(n.name)}</a>`).join('')}</div>
<div><h2>Help</h2><a href="${ORIGIN}/support/">Support</a><a href="${PARTS_URL}">Part Finder</a><a href="${ORIGIN}/financing">Financing</a><a href="${ORIGIN}/cart.php">Cart</a></div>
<div><h2>About this test site</h2><p>A faster copy of lunacycle.com, made to try a new design. It is not indexed by search engines. Prices, photos and stock are copied from lunacycle.com once a day, so they can be up to a day old. Orders are placed on lunacycle.com.</p></div>
</div>
</footer>
<script src="${u('/site.js')}?v=${VERSION}" defer></script>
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
  const file = path.endsWith('.html') ? `${OUT}${path}` : `${OUT}${path}index.html`;
  await mkdir(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  await writeFile(file, html);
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
<ul class="perks"><li>Shipped from El Segundo, California</li><li>Questions? Call 866-655-LUNA or <a href="${ORIGIN}/support/">chat with Luna Support</a></li>${/talaria/i.test(p.name) ? `<li>Can't name a part? <a href="${PARTS_URL}">Try the Part Finder</a></li>` : ''}</ul>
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
  const xxx = /xxx/i.test(c.name) || /talaria/i.test(c.name) ? `<a class="finderband" href="${u('/xxx-pro-parts/')}"><strong>Talaria XXX Pro?</strong> Find your part on the factory drawings →</a>` : '';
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
  const brandCount = {};
  for (const p of products) if (p.brand) brandCount[p.brand] = (brandCount[p.brand] || 0) + 1;
  const brands = Object.entries(brandCount).filter(([, n]) => n >= 4).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([b]) => b);
  const brandHref = (b) => { const c = cats.find((x) => x.name.toLowerCase() === b.toLowerCase() || x.name.toLowerCase() === (b + ' parts').toLowerCase()); return c ? u(c.path) : u('/search/') + '?q=' + encodeURIComponent(b); };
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
${brands.length ? `<section class="wrap brands"><span class="label">Shop by brand</span>${brands.map((b) => `<a class="chip" href="${esc(brandHref(b))}">${esc(b)}</a>`).join('')}</section>` : ''}
<section id="bikes" class="wrap sec"><div class="sechead"><h2>Shop bikes</h2></div>${grid(showBikes)}</section>
<section class="band"><div class="wrap partsband">
<div><h2>Find parts that fit your bike</h2><p>Talaria XXX Pro owners: tap where it broke on the bike and pick the part off Talaria's own factory drawing.</p></div>
<div class="btns"><a class="btn primary" href="${u('/xxx-pro-parts/')}">XXX Pro parts on the drawings</a>${talariaParts ? `<a class="btn ghost" href="${u(talariaParts.path)}">All ${esc(talariaParts.name)}</a>` : ''}<a class="btn ghost" href="${PARTS_URL}">Ask the Part Finder</a></div>
</div></section>
${sale.length ? `<section class="wrap sec"><div class="sechead"><h2>On sale</h2></div>${grid(sale)}</section>` : ''}
${tops.length ? `<section class="wrap sec"><div class="sechead"><h2>Shop by category</h2></div><div class="tiles">${tops.map((c) => { const p = c.items.find((x) => x.imgs.length); return `<a class="tile" href="${u(c.path)}"><div class="timg">${p ? img(p.imgs[0], '', { sizes: '200px', w: 320 }) : ''}</div><span class="tname">${esc(c.name)}</span><span class="muted">${c.items.length} products</span></a>`; }).join('')}</div></section>` : ''}`;
  return shell({ title: 'Electric dirt bikes, e-motos and parts', desc: 'Talaria, ERide and Luna e-motos, ebikes and parts.', canonical: '/', page: 'home', body });
}

function searchPage() {
  const body = `<div class="wrap cat"><div class="cathead"><h1>Search</h1></div>
<form class="bigsearch" role="search" action="${u('/search/')}" method="get"><label>${icon.search}<input id="q" type="search" name="q" aria-label="Search" placeholder="Search bikes, parts or a part number" autofocus></label></form>
<p id="scount" class="muted" aria-live="polite"></p><div id="results" class="grid"></div>
<noscript><p>Search needs JavaScript. You can also <a href="${ORIGIN}/search.php">search on lunacycle.com</a>.</p></noscript></div>`;
  return shell({ title: 'Search', canonical: '/search.php', page: 'search', body });
}

async function xxxPage() {
  const data = JSON.parse(await readFile('src/xxx/xxx-pro.json', 'utf8'));
  const shop = {};
  for (const dg of Object.values(data.dg)) for (const pt of dg.parts) for (const s of [pt.s, pt.u]) {
    if (!s || shop[s]) continue;
    const p = byPath.get('/' + s + '/');
    shop[s] = p ? { n: p.name, p: p.price, w: p.was, a: p.avail, u: u(p.path), i: p.imgs[0] ? imgSrc(p.imgs[0], 320) : '', c: p.id && p.avail !== 'out' && !p.opts.some((o) => o.req) && !p.otherOpts && !p.partial ? cartUrl(p) : '' } : { u: ORIGIN + '/' + s + '/' };
  }
  const bikeSvg = await readFile('src/xxx/bike.svg', 'utf8');
  const nParts = Object.values(data.dg).reduce((n, d) => n + d.parts.length, 0);
  const talariaParts = cats.find((c) => /talaria/i.test(c.name) && /part/i.test(c.name));
  const crumbs = [...(talariaParts ? chain(talariaParts) : [['Parts', '']]), ['XXX Pro parts', '']];
  const all = Object.entries(data.dg).map(([k, d]) => `<details><summary>${esc(d.t)} <span class="muted">(${d.parts.length} parts)</span></summary><table class="ptable"><thead><tr><th>No.</th><th>Part</th><th>Part number</th><th>At Luna</th></tr></thead><tbody>${d.parts.map((pt) => { const s = pt.s && shop[pt.s]; return `<tr><td>${esc(pt.p)}</td><td>${esc(pt.n)}</td><td class="mono">${esc(pt.pn)}</td><td>${s ? `<a href="${esc(s.u)}">${s.p ? money(s.p) : 'View'}</a>` : '<span class="muted">Not sold</span>'}</td></tr>`; }).join('')}</tbody></table></details>`).join('');
  const body = `<div class="wrap xxx">
<div class="cathead"><h1>Talaria XXX Pro parts</h1><span class="muted">${Object.keys(data.dg).length} factory drawings · ${nParts} parts</span></div>
<section class="finder" aria-label="Find your part">
<div class="bikebox">
<div class="ftext"><span class="eyebrow">Part Finder</span><h2>Tap where it broke</h2><p>Pick the spot on your bike to open its factory drawing. Then tap a number on the drawing to see the part, the price and whether it's in stock.</p></div>
<div class="bike" id="bike">${bikeSvg}${data.areas.map((a) => `<button type="button" class="spot" data-area="${esc(a.k)}" style="left:${a.x}%;top:${a.y}%" aria-pressed="false"><span class="sdot" aria-hidden="true"></span><span class="slabel">${esc(a.label)}</span></button>`).join('')}</div>
</div>
<aside class="askbox"><h2>Can't tell which part it is?</h2><p>Luna Support can look at a photo and find it for you.</p><a class="btn primary" id="asklink" href="${PARTS_URL}?bike=pro">Show and tell in the Part Finder</a></aside>
</section>
<section class="drawing" id="drawing" aria-label="Parts drawing" hidden>
<div class="dhead"><div><h2 id="dtitle"></h2><p class="muted">Tap a number on the drawing, or pick the part from the list.</p></div><div class="tabs" id="tabs" role="tablist"></div></div>
<div class="dgrid"><figure class="dfig" id="dfig"><img id="dimg" alt="" width="800" height="800"><div id="hots"></div></figure>
<div class="dside"><div id="pick" class="pick" aria-live="polite"><p class="muted">Pick a number to see the part.</p></div><div class="plist" id="plist"></div></div></div>
</section>
<section class="allparts"><h2>Every XXX Pro part, by drawing</h2>${all}</section>
</div>
<script type="application/json" id="xxx-data">${JSON.stringify({ areas: data.areas, dg: data.dg, shop, img: u('/xxx/'), parts: PARTS_URL }).replace(/</g, '\\u003c')}</script>`;
  return shell({ title: 'Talaria XXX Pro parts with factory drawings', desc: 'Every Talaria XXX Pro part on Talaria\'s factory drawings, with Luna Cycle prices and stock.', canonical: '/talaria-parts/', page: 'xxx', body, crumbs });
}

function notFound() {
  return shell({ title: 'Page not found', page: 'nf', body: `<div class="wrap nf"><h1>That page isn't on the test site</h1><p>It may be on the real store. <a class="btn primary" id="nflink" href="${ORIGIN}/">Open it on lunacycle.com</a> <a class="btn ghost" href="${u('/')}">Test site home</a></p></div>` });
}

// ---------- run ----------
const VERSION = (cat.fetchedAt || '').replace(/\D/g, '').slice(0, 12) || String(Date.now());
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await cp('src/fonts', `${OUT}/fonts`, { recursive: true });
await mkdir(`${OUT}/xxx`, { recursive: true });
for (let i = 1; i <= 22; i++) { const f = `src/xxx/pro-${String(i).padStart(2, '0')}.jpg`; if (existsSync(f)) await cp(f, `${OUT}/xxx/pro-${String(i).padStart(2, '0')}.jpg`); }
await cp('src/site.css', `${OUT}/site.css`);
await cp('src/site.js', `${OUT}/site.js`);

await write('/', homePage());
let nCat = 0, nProd = 0;
for (const c of cats) { if (c.path === '/' || c.path === '/search/' || c.path === '/xxx-pro-parts/') continue; await write(c.path, categoryPage(c)); nCat++; }
for (const p of products) { if (!p.path || p.path === '/' || catByPath.has(p.path) || p.path === '/search/' || p.path === '/xxx-pro-parts/') continue; await write(p.path, productPage(p)); nProd++; }
await write('/search/', searchPage());
await write('/xxx-pro-parts/', await xxxPage());
await writeFile(`${OUT}/404.html`, notFound());
await writeFile(`${OUT}/search.json`, JSON.stringify(products.filter((p) => p.path && p.name).map((p) => [p.path, p.name, p.brand || '', p.price ?? null, p.imgs[0] || '', p.avail || '?', p.sku || '', p.was || null])));
await writeFile(`${OUT}/robots.txt`, 'User-agent: *\nDisallow: /\n');
await writeFile(`${OUT}/.nojekyll`, '');
await writeFile(`${OUT}/build.json`, JSON.stringify({ builtAt: new Date().toISOString(), fetchedAt: cat.fetchedAt, base: BASE, categories: nCat, products: nProd }, null, 1));
console.log(`built ${OUT}/: home, ${nCat} categories, ${nProd} products, search, XXX Pro parts (base ${BASE})`);

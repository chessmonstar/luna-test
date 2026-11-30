// Reads lunacycle.com's own HTML (BigCommerce Stencil theme). Every reader has a
// fallback, so a small theme change loses a field, never the whole product.
import * as cheerio from 'cheerio';

export function toPath(u) {
  try {
    const url = new URL(u, 'https://lunacycle.com');
    if (!/(^|\.)lunacycle\.com$/.test(url.hostname)) return '';
    let p = url.pathname;
    if (!p.endsWith('/') && !p.endsWith('.html')) p += '/';
    return p;
  } catch { return ''; }
}

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const num = (s) => {
  if (s === undefined || s === null || s === '') return null;
  const m = String(s).replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};

// "https://cdn11.bigcommerce.com/s-9vkjq73s/images/stencil/1280x1280/products/2768/17317/X.jpg?c=2"
//   -> "products/2768/17317/X.jpg?c=2" (the builder asks the CDN for the sizes it needs)
export function imgKey(src) {
  if (!src) return '';
  src = src.replace(/&amp;/g, '&');
  const m = src.match(/\/images\/stencil\/[^/]+\/(.+)$/);
  if (m) return m[1];
  if (/^https:\/\//.test(src)) return 'abs:' + src;
  return '';
}

function jsonLd($) {
  const out = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const j = JSON.parse($(el).text());
      (Array.isArray(j) ? j : j['@graph'] || [j]).forEach((x) => out.push(x));
    } catch {}
  });
  return out;
}

function crumbs($) {
  const out = [];
  $('.breadcrumbs .breadcrumb, .breadcrumbs li').each((_, li) => {
    const a = $(li).find('a').first();
    const name = clean(a.text() || $(li).text());
    const href = a.attr('href') || '';
    if (name && !out.find((c) => c[0] === name)) out.push([name, toPath(href)]);
  });
  return out.filter((c) => c[0].toLowerCase() !== 'home');
}

export function parseHome($) {
  const banner = clean($('.banners .banner, .banner--top, [data-banner-location="top"]').first().text()).slice(0, 160);
  const nav = [];
  $('.navPages-list').first().children('.navPages-item').each((_, li) => {
    const a = $(li).children('a').first();
    const name = clean(a.text());
    if (!name) return;
    const kids = [];
    $(li).find('.navPage-subMenu-action, .navPage-childList-action').each((_, k) => {
      const n = clean($(k).text()); const h = $(k).attr('href') || '';
      if (n && !/^all /i.test(n)) kids.push([n, h]);
    });
    nav.push({ name, href: a.attr('href') || '', kids: kids.slice(0, 40) });
  });
  return { banner, nav };
}

export function parseCategory($, origin) {
  const name = clean($('h1.page-heading').first().text() || $('h1').first().text());
  let scope = $('#product-listing-container');
  if (!scope.length || !scope.find('article.card').length) scope = $('.productGrid');
  if (!scope.length || !scope.find('article.card').length) scope = $('main, .page, body').first();
  const cards = [];
  scope.find('article.card').each((_, el) => {
    const c = $(el);
    const a = c.find('a.card-figure__link, .card-title a, a[href]').first();
    const href = a.attr('href') || '';
    const img = c.find('.card-img-container img, img').first();
    const src = img.attr('data-src') || img.attr('src') || (img.attr('srcset') || '').split(' ')[0] || '';
    cards.push({
      id: num(c.attr('data-entity-id')) || num(c.find('[data-product-id]').attr('data-product-id')),
      path: toPath(href),
      name: clean(c.attr('data-name') || c.find('.card-title').text()),
      brand: clean(c.attr('data-product-brand') || c.find('.card-text--brand, [data-test-info-type="brandName"]').text()),
      price: num(c.attr('data-product-price')),
      img: imgKey(src),
      cats: String(c.attr('data-product-category') || '').split(',').map(clean).filter(Boolean),
    });
  });
  const next = $('link[rel="next"]').attr('href') || $('.pagination-item--next a').attr('href') || '';
  const descHtml = $('.page-description, .category-description').first().html() || '';
  return { name, crumbs: crumbs($), cards, next, descHtml };
}

function optionFields($) {
  const opts = [];
  let other = false;
  $('[data-product-attribute]').each((_, el) => {
    const box = $(el);
    const type = box.attr('data-product-attribute') || '';
    const labelEl = box.find('.form-label').first().clone();
    const required = /required/i.test(labelEl.find('small').text()) || box.find('[required]').length > 0;
    labelEl.find('small, [data-option-value]').remove();
    const label = clean(labelEl.text()).replace(/:$/, '');
    const field = box.find('[name^="attribute["]').first();
    const m = (field.attr('name') || '').match(/attribute\[(\d+)\]/);
    if (!m) return;
    const values = [];
    if (box.find('select[name^="attribute["]').length) {
      box.find('select[name^="attribute["] option').each((_, o) => {
        const v = $(o).attr('value');
        if (v) values.push([v, clean($(o).text())]);
      });
    } else if (box.find('input[type="radio"][name^="attribute["]').length) {
      box.find('input[type="radio"][name^="attribute["]').each((_, i) => {
        const v = $(i).attr('value');
        const id = $(i).attr('id');
        let t = id ? clean(box.find(`label[for="${id}"]`).text()) : '';
        if (!t) t = clean($(i).attr('aria-label') || $(i).attr('data-product-attribute-label') || $(i).parent().text());
        if (v !== undefined && v !== '') values.push([v, t || v]);
      });
    }
    const choice = values.length > 0;
    if (!choice) { if (required) other = true; return; }
    opts.push({ id: m[1], label, type, req: required, values: values.slice(0, 60) });
  });
  return { opts, other };
}

export function parseProduct($, origin, path) {
  const ld = jsonLd($).find((x) => x && (x['@type'] === 'Product' || (Array.isArray(x['@type']) && x['@type'].includes('Product')))) || {};
  const offers = Array.isArray(ld.offers) ? ld.offers[0] : ld.offers || {};
  const meta = (p) => $(`meta[property="${p}"]`).attr('content') || $(`meta[name="${p}"]`).attr('content') || '';

  const id = num($('input[name="product_id"]').attr('value')) || num($('[data-product-id]').first().attr('data-product-id')) || num($('[data-entity-id]').first().attr('data-entity-id'));
  const name = clean($('h1.productView-title').first().text() || $('h1').first().text() || ld.name);
  const brand = clean((ld.brand && ld.brand.name) || $('.productView-brand').first().text());

  let price = num(meta('product:price:amount'));
  if (price === null) price = num(offers.price ?? offers.lowPrice);
  if (price === null) price = num($('[data-product-price-without-tax]').first().text());
  let from = false, high = null;
  if (offers['@type'] === 'AggregateOffer' || (offers.lowPrice && offers.highPrice && offers.lowPrice !== offers.highPrice)) {
    from = true; high = num(offers.highPrice);
  }
  let was = num(meta('og:price:standard_amount'));
  const shownWas = num($('[data-product-non-sale-price-without-tax]').first().text()) ?? num($('[data-product-rrp-price-without-tax]').first().text());
  if (!(was > price) && shownWas > price) was = shownWas;
  if (!(was > price)) was = null;

  const availLd = String(offers.availability || '');
  let avail = /InStock|LimitedAvailability|OnlineOnly/.test(availLd) ? 'in' : /OutOfStock|SoldOut|Discontinued/.test(availLd) ? 'out' : /PreOrder|PreSale/.test(availLd) ? 'pre' : /BackOrder/.test(availLd) ? 'back' : '';
  const btn = $('#form-action-addToCart');
  const btnText = clean(btn.attr('value') || btn.text());
  if (/out of stock|sold out/i.test(btnText) || (btn.length && btn.is('[disabled]') && !/add to cart|pre-?order/i.test(btnText))) avail = 'out';
  if (!avail && /pre-?order/i.test(btnText)) avail = 'pre';
  if (!avail && btn.length) avail = 'in';
  if (!avail) avail = '?';
  const stock = num($('[data-product-stock]').first().text());

  const imgs = [];
  $('.productView-thumbnail-link').each((_, a) => {
    const k = imgKey($(a).attr('href') || $(a).attr('data-image-gallery-zoom-image-url') || '');
    if (k && !imgs.includes(k)) imgs.push(k);
  });
  if (!imgs.length) {
    $('[data-image-gallery-new-image-url], .productView-image img, .productView-img-container img').each((_, el) => {
      const k = imgKey($(el).attr('data-image-gallery-new-image-url') || $(el).attr('data-src') || $(el).attr('src'));
      if (k && !imgs.includes(k)) imgs.push(k);
    });
  }
  if (!imgs.length && meta('og:image')) imgs.push(imgKey(meta('og:image')));

  const descEl = $('#tab-description').first().length ? $('#tab-description').first() : $('.productView-description [itemprop="description"], [itemprop="description"]').first();
  const videos = [];
  descEl.find('iframe').each((_, f) => {
    const m = String($(f).attr('src') || '').match(/(?:youtube(?:-nocookie)?\.com\/embed\/|youtu\.be\/)([\w-]{11})/);
    if (m && !videos.includes(m[1])) videos.push(m[1]);
  });
  $('#tab-videos [data-video-id], .productView-videos [data-video-id]').each((_, v) => {
    const vid = $(v).attr('data-video-id');
    if (vid && !videos.includes(vid)) videos.push(vid);
  });
  const { opts, other } = optionFields($);

  return {
    id, path, name, brand,
    sku: clean($('[data-product-sku]').first().text() || ld.sku || ''),
    price, was, from, high, avail, stock,
    imgs: imgs.slice(0, 12),
    crumbs: crumbs($),
    opts, otherOpts: other,
    short: clean(meta('og:description') || meta('description')).slice(0, 300),
    desc: sanitize(descEl.html() || '', origin),
    videos: videos.slice(0, 4),
  };
}

const ALLOWED = new Set(['p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 'h2', 'h3', 'h4', 'h5', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'a', 'img', 'div', 'blockquote', 'hr', 'sup', 'sub']);
const DROP = 'script,style,iframe,object,embed,form,input,button,select,textarea,svg,noscript,link,meta,video,audio,canvas';

// Keeps the text and simple formatting of a description, nothing that runs.
export function sanitize(html, origin = 'https://lunacycle.com') {
  if (!html || !html.trim()) return '';
  const $ = cheerio.load(`<div id="__root">${html}</div>`, null, false);
  const root = $('#__root');
  root.find(DROP).remove();
  root.find('h1').each((_, el) => { el.tagName = 'h2'; });
  root.find('h6').each((_, el) => { el.tagName = 'h5'; });
  // unwrap tags we don't keep (deepest first so their text stays)
  root.find('*').get().reverse().forEach((el) => {
    if (!ALLOWED.has(el.tagName)) $(el).replaceWith($(el).contents());
  });
  root.find('*').each((_, el) => {
    const keep = {};
    const a = el.attribs || {};
    if (el.tagName === 'a' && a.href) {
      try {
        const u = new URL(a.href, origin);
        if (/^https?:$/.test(u.protocol)) keep.href = u.href;
      } catch {}
    }
    if (el.tagName === 'img' && a.src) {
      try {
        const u = new URL(a.src, origin);
        if (u.protocol === 'https:') keep.src = u.href;
      } catch {}
      if (a.alt) keep.alt = a.alt;
      if (/^\d+$/.test(a.width || '')) keep.width = a.width;
      if (/^\d+$/.test(a.height || '')) keep.height = a.height;
    }
    if ((el.tagName === 'td' || el.tagName === 'th')) {
      if (/^\d+$/.test(a.colspan || '')) keep.colspan = a.colspan;
      if (/^\d+$/.test(a.rowspan || '')) keep.rowspan = a.rowspan;
    }
    el.attribs = keep;
  });
  root.find('img:not([src])').remove();
  root.find('p, div, li, h2, h3, h4, h5').each((_, el) => {
    const t = $(el).text().replace(/ /g, ' ').trim();
    if (!t && !$(el).find('img, br, hr').length) $(el).remove();
  });
  return root.html().replace(/(&nbsp;| ){2,}/g, ' ').trim();
}

// ---------- blog posts ----------
// lunacycle.com/blog/<slug>/ (Cornerstone): article.blog > .blog-post-figure (thumbnail)
// + .blog-post-body > header (h1.blog-title, p.blog-date) + div.blog-post (the post).
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const STORE_CDN = 'https://cdn11.bigcommerce.com/s-9vkjq73s/';

// "Sep 27th 2024" or "Posted by Luna Cycle on Nov 26th 2026" -> "2024-09-27"
export function blogDate(s) {
  const m = String(s || '').match(/\b([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (!m || !MONTHS[m[1].toLowerCase()]) return '';
  return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

// a post's image: made absolute (some are written "../../../product_images/..."), and the store's
// own uploads point at the CDN's 1280-wide copy (the CDN never makes a small picture bigger)
export function blogImg(src, pageUrl) {
  if (!src) return '';
  let x;
  try { x = new URL(src.replace(/&amp;/g, '&').trim(), pageUrl); } catch { return ''; }
  if (x.protocol === 'http:' && /(^|\.)(lunacycle\.com|bigcommerce\.com)$/.test(x.hostname)) x.protocol = 'https:';
  const m = x.pathname.match(/\/product_images\/(uploaded_images\/.+)$/) || x.pathname.match(/\/images\/stencil\/[^/]+\/(uploaded_images\/.+)$/);
  if (m && /(^|\.)(lunacycle\.com|bigcommerce\.com)$/.test(x.hostname)) return `${STORE_CDN}images/stencil/1280w/${m[1]}`;
  return x.href;
}

export function parseBlogPost($, origin, pageUrl) {
  const art = $('article.blog').first();
  const root = art.length ? art : $('body');
  const title = clean(root.find('.blog-title').first().text()) || clean($('meta[property="og:title"]').attr('content')) || clean($('h1').first().text());
  const dateText = clean(root.find('.blog-date').first().text());
  const author = (dateText.match(/Posted by\s+(.+?)\s+on\s+[A-Z]/i) || [])[1] || '';
  const th = root.find('.blog-post-figure img, .blog-thumbnail img').first();
  const thumbSrc = (th.attr('data-src') || th.attr('src') || '').replace(/&amp;/g, '&');
  const thumb = /\/images\/stencil\//.test(thumbSrc) ? imgKey(thumbSrc.replace(/\?.*$/, '')) : (blogImg(thumbSrc, pageUrl) ? 'abs:' + blogImg(thumbSrc, pageUrl) : '');
  let body = root.find('.blog-post').first();
  if (!body.length) body = root;
  body.find('.socialLinks, .blog-tags, .tags, script, style, noscript').remove();
  // YouTube embeds become a marker in place; the builder turns it into the play button
  const videos = [];
  body.find('iframe').each((_, f) => {
    const src = $(f).attr('src') || $(f).attr('data-src') || '';
    const m = src.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})/);
    if (m) { videos.push(m[1]); $(f).replaceWith(`<p>[[yt:${m[1]}]]</p>`); }
  });
  body.find('img').each((_, im) => {
    const s = blogImg($(im).attr('data-src') || $(im).attr('src'), pageUrl);
    if (s) $(im).attr('src', s); else $(im).remove();
  });
  const text = clean(body.text().replace(/\[\[yt:[\w-]+\]\]/g, ' '));
  const words = text ? text.split(' ').length : 0;
  let excerpt = text.slice(0, 220);
  if (text.length > 220) excerpt = excerpt.replace(/\s+\S*$/, '') + '…';
  const html = sanitize(body.html() || '', origin);
  const first = cheerio.load(`<div id="f">${html}</div>`, null, false)('#f').children().first();
  const startsWithImg = first.is('img') || (first.find('img').length > 0 && !clean(first.text()));
  return { title, date: blogDate(dateText), author, thumb, html, excerpt, words, videos, startsWithImg };
}

// ---------- info pages (shipping, returns, about us, privacy, terms...) ----------
// lunacycle.com/<page>/ (Cornerstone web page): main.page > h1.page-heading + div.page-content.
// Some info pages are blog posts at their own address (lunacycle.com/financing): those read
// like a post. Returns { title, html, desc, words, toc } or a title with no html when nothing was found.
export function parseInfoPage($, origin, pageUrl) {
  let title = '', body = null;
  const main = $('main.page').first();
  if (main.length && main.find('.page-content').length) {
    title = clean(main.find('h1.page-heading').first().text());
    body = main.find('.page-content').first();
  } else if ($('article.blog').length) {
    const p = parseBlogPost($, origin, pageUrl);
    return finishInfo(p.title, p.html);
  } else {
    body = $('main').first();
    if (!body.length) body = $('.body .container').first();
    title = clean(body.find('h1').first().text());
  }
  if (!title) title = clean($('meta[property="og:title"]').attr('content')) || clean($('title').text()).replace(/\s*[-|]\s*Luna Cycle.*$/i, '');
  if (!body || !body.length) return finishInfo(title, '');
  body.find('script, style, noscript, form, .socialLinks').remove();
  body.find('img').each((_, im) => {
    const s = blogImg($(im).attr('data-src') || $(im).attr('src'), pageUrl);
    if (s) $(im).attr('src', s); else $(im).remove();
  });
  return finishInfo(title, sanitize(body.html() || '', origin), clean($('meta[name="description"]').attr('content')));
}

function finishInfo(title, html, metaDesc = '') {
  title = clean(title);
  if (!html) return { title, html: '', desc: '', words: 0, toc: [] };
  const $ = cheerio.load(`<div id="i">${html}</div>`, null, false);
  const root = $('#i');
  // a first heading that only repeats the page's title goes (the page shows its own h1)
  const first = root.children().first();
  if (first.is('h2, h3') && clean(first.text()).toLowerCase() === title.toLowerCase()) first.remove();
  // The store's shipping and returns pages mark their sections with the smallest heading (h6);
  // a page with fewer than three h2 sections gets every smaller heading as a section heading.
  if (root.find('h2').length < 3) root.find('h3, h4, h5').each((_, h) => { h.tagName = 'h2'; });
  // text with a space after every block, so "Bikes" and the paragraph under it stay two words
  const text = clean(cheerio.load(root.html().replace(/<\/(p|li|h[1-6]|td|th|div|tr|blockquote)>|<br\s*\/?>/gi, '$& '), null, false).text());
  const words = text ? text.split(' ').length : 0;
  let desc = metaDesc || text.slice(0, 160);
  if (!metaDesc && text.length > 160) desc = desc.replace(/\s+\S*$/, '') + '…';
  const { html: out, toc } = headingIds(root.html().trim());
  return { title, html: out, desc, words, toc };
}

// Gives every h2 an id (from its words) and returns the list, for an "On this page" box.
// The builder runs it again after its own link rewrite, which drops attributes it doesn't know.
export function headingIds(html, { promote = false } = {}) {
  const $ = cheerio.load(`<div id="h">${html || ''}</div>`, null, false);
  if (promote && $('#h h2').length < 3) $('#h h3, #h h4, #h h5').each((_, h) => { h.tagName = 'h2'; });
  const toc = [];
  const used = new Set();
  $('#h h2').each((_, h) => {
    const text = clean($(h).text());
    if (!text || text.length > 90) return;
    let id = text.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'section';
    if (/^\d/.test(id)) id = 's-' + id;
    const base = id;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    $(h).attr('id', id);
    toc.push({ id, text });
  });
  return { html: $('#h').html(), toc };
}

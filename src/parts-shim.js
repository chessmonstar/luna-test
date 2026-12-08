/* Runs lunacycle.com's own parts apps (Talaria XXX drawings, Bafang parts explorer) on the test
   site. The apps are the store's theme scripts, copied as they are. They expect to run on the
   store: they ask the store for product listings and product pages, and they write links like
   /talaria-xxx-pro-subframe/. This file:
   1. stands in for the small piece of the theme's webpack loader they need (and its PageManager),
   2. answers their requests from a store file the build wrote (prices and stock from the nightly
      copy of lunacycle.com), never from the real store,
   3. points their links at the test site's own pages, or at lunacycle.com for anything else,
   4. opens lunacycle.com's support page where the store would open the chat window.
   Config: window.LUNA_PARTS = { base, origin, cdn, store, run: [module ids: every module of the page's chunk] } */
(function () {
  'use strict';
  var C = window.LUNA_PARTS || {};
  var BASE = C.base || '/';
  var ORIGIN = C.origin || 'https://lunacycle.com';
  var CDN = C.cdn || 'https://cdn11.bigcommerce.com/s-9vkjq73s/images/stencil/';
  var HOME = location.origin;
  var has = Object.prototype.hasOwnProperty;

  // ---------- 1. webpack loader ----------
  var defs = {}, cache = {};
  function req(id) {
    if (cache[id]) return cache[id].exports;
    var f = defs[id];
    // A module the copied chunks do not hold is the main bundle's PageManager, the only thing the parts apps take
    // from it. Its number changes with theme builds (1238 when this was written, 8571 in theme 1.12.5), so any missing number
    // gets the stand-in.
    if (!f) f = defs[id] = defs[1238];
    var m = cache[id] = { id: id, exports: {} };
    f.call(m.exports, m, m.exports, req);
    return m.exports;
  }
  req.r = function (e) {
    if (typeof Symbol !== 'undefined' && Symbol.toStringTag) Object.defineProperty(e, Symbol.toStringTag, { value: 'Module' });
    Object.defineProperty(e, '__esModule', { value: true });
  };
  req.d = function (e, d) { for (var k in d) if (has.call(d, k) && !has.call(e, k)) Object.defineProperty(e, k, { enumerable: true, get: d[k] }); };
  req.o = function (o, p) { return has.call(o, p); };
  req.n = function (m) { var g = m && m.__esModule ? function () { return m['default']; } : function () { return m; }; req.d(g, { a: g }); return g; };
  req.g = window;
  function PageManager(context) { this.context = context || {}; }
  PageManager.prototype.onReady = function () {};
  defs[1238] = function (m, e) { req.d(e, { A: function () { return PageManager; } }); };
  var q = self.webpackChunkbigcommerce_cornerstone = self.webpackChunkbigcommerce_cornerstone || [];
  function take(item) { var mods = item && item[1]; for (var k in mods) if (has.call(mods, k) && !defs[k]) defs[k] = mods[k]; }
  for (var i = 0; i < q.length; i++) take(q[i]);
  q.push = function (item) { take(item); return Array.prototype.push.call(q, item); };

  // ---------- 2. the store file ----------
  var S = null;
  var storeP = fetch(C.store, { credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function (j) { S = j; return j; })
    .catch(function (e) { console.warn('parts shim: no store file', e); S = { cats: {}, alias: {}, ids: {}, prods: {}, pages: [] }; return S; });
  var pathToId = null, pageSet = null;
  function lookups() {
    if (pathToId) return;
    pathToId = {}; pageSet = {};
    for (var id in S.ids) { pathToId[S.ids[id]] = id; pageSet[S.ids[id]] = 1; }
    (S.pages || []).forEach(function (p) { pageSet[p] = 1; });
  }

  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) { return '$' + Number(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  var imgUrl = function (key, size) { return !key ? '' : key.indexOf('abs:') === 0 ? key.slice(4) : CDN + size + '/' + key; };
  var buyable = function (p) { return p.a !== 'out'; };
  var needsChoice = function (p) { return p.x || (p.o || []).some(function (o) { return o.r; }); };

  // which product a store address means: its path, an old address the app still uses, or products.php?productId=N
  function idFor(url) {
    lookups();
    var m = /[?&]productId=(\d+)/.exec(url.search);
    if (/^\/products\.php$/.test(url.pathname) && m) return m[1];
    var key = url.pathname + url.search;
    if (S.alias[key]) return S.alias[key];
    if (S.alias[url.pathname]) return S.alias[url.pathname];
    var p = url.pathname;
    if (!/\/$/.test(p) && !/\.\w+$/.test(p)) p += '/';
    return pathToId[p] || null;
  }

  function card(id) {
    var p = S.prods[id];
    if (!p) return '';
    var btn = !buyable(p) ? ['Out of stock', p.p] : needsChoice(p) ? ['Choose Options', p.p]
      : ['Add to Cart', ORIGIN + '/cart.php?action=add&product_id=' + id];
    var price = p.pr == null ? '' : '<span data-product-price-without-tax class="price price--withoutTax">' + money(p.pr) + '</span>';
    return '<li class="product"><article class="card" data-entity-id="' + id + '" data-name="' + esc(p.n) + '" data-product-price="' + (p.pr == null ? '' : p.pr) + '" data-product-category="' + esc(p.c) + '">'
      + '<figure class="card-figure"><a href="' + esc(p.p) + '" class="card-figure__link"><div class="card-img-container"><img class="card-image" src="' + esc(imgUrl(p.im[0], '500x659')) + '" alt="' + esc(p.n) + '"></div></a>'
      + '<figcaption class="card-figcaption"><div class="card-figcaption-body"><a class="button button--small card-figcaption-button" href="' + esc(btn[1]) + '">' + btn[0] + '</a></div></figcaption></figure>'
      + '<div class="card-body"><h3 class="card-title"><a href="' + esc(p.p) + '">' + esc(p.n) + '</a></h3><div class="card-text" data-test-info-type="price">' + price + '</div></div></article></li>';
  }
  function listing(path, page, limit) {
    var ids = S.cats[path] || [];
    var part = ids.slice((page - 1) * limit, page * limit);
    return '<!doctype html><html><body><ul class="productGrid">' + part.map(card).join('') + '</ul></body></html>';
  }
  function productHtml(id) {
    var p = S.prods[id];
    var stock = buyable(p);
    var data = { product_attributes: { instock: stock, purchasable: stock } };
    if (p.pr != null) data.product_attributes.price = { without_tax: { formatted: money(p.pr), value: p.pr, currency: 'USD' } };
    var opts = (p.o || []).map(function (o, i) { return '<div class="form-field" data-product-attribute="set-select"><label class="form-label">' + esc(o.l) + '</label></div>'; }).join('');
    var thumbs = p.im.map(function (k) { return '<a class="productView-thumbnail-link" href="' + esc(imgUrl(k, '1280x1280')) + '" data-image-gallery-new-image-url="' + esc(imgUrl(k, '1280x1280')) + '"></a>'; }).join('');
    return '<!doctype html><html><head><script>var BCData = ' + JSON.stringify(data) + ';</script></head><body>'
      + '<div class="productView"><h1 class="productView-title">' + esc(p.n) + '</h1>'
      + '<figure class="productView-image"><img src="' + esc(imgUrl(p.im[0], '1280x1280')) + '" alt="' + esc(p.n) + '"></figure>'
      + '<ul class="productView-thumbnails">' + thumbs + '</ul>'
      + (opts ? '<div class="productView-options">' + opts + '</div>' : '')
      + '<div id="tab-description">' + (p.d || []).map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') + '</div></div></body></html>';
  }
  function respond(body, type, status) { return new Response(body, { status: status || 200, headers: { 'content-type': type || 'text/html; charset=utf-8' } }); }

  function header(init, input, name) {
    var h = (init && init.headers) || (input && input.headers);
    if (!h) return '';
    if (typeof h.get === 'function') return h.get(name) || '';
    for (var k in h) if (k.toLowerCase() === name) return h[k];
    return '';
  }

  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var raw = typeof input === 'string' ? input : input && input.url;
    var url;
    try { url = new URL(raw, location.href); } catch (e) { return realFetch(input, init); }
    var store = url.origin === HOME ? url.pathname.indexOf(BASE) !== 0 : /(^|\.)lunacycle\.com$/.test(url.hostname);
    if (!store) return realFetch(input, init);
    return storeP.then(function () {
      var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      var attr = /^\/remote\/v1\/product-attributes\/(\d+)/.exec(url.pathname);
      if (attr) {
        var p = S.prods[attr[1]];
        var all = [];
        if (p && buyable(p)) (p.o || []).forEach(function (o) { all = all.concat(o.v || []); });
        return respond(JSON.stringify({ data: { purchasable: !!(p && buyable(p)), instock: !!(p && buyable(p)), in_stock_attributes: all.map(Number).concat(all.map(String)) } }), 'application/json'); // the app's data may hold either
      }
      if (method !== 'GET') return respond('Not on the test site', 'text/plain', 404);
      if (/render_with/.test(header(init, input, 'stencil-options'))) {
        var page = Number(url.searchParams.get('page')) || 1;
        var limit = 100;
        try { limit = JSON.parse(header(init, input, 'stencil-config')).category.products.limit || 100; } catch (e) { /* default */ }
        var path = url.pathname; if (!/\/$/.test(path)) path += '/';
        return respond(listing(path, page, limit));
      }
      var id = idFor(url);
      if (id && S.prods[id]) return respond(productHtml(id));
      return respond('Not on the test site', 'text/plain', 404);
    });
  };

  // ---------- 3. links ----------
  function fix(a) {
    var h = a.getAttribute('href');
    if (!h || h.charAt(0) === '#' || /^(mailto|tel|javascript|data):/i.test(h) || h.indexOf(BASE) === 0) return;
    var url;
    try { url = new URL(h, location.href); } catch (e) { return; }
    var store = url.origin === HOME ? url.pathname.indexOf(BASE) !== 0 : /(^|\.)lunacycle\.com$/.test(url.hostname) && !/^help\./.test(url.hostname);
    if (!store || !S) return;
    lookups();
    var id = idFor(url);
    var path = url.pathname; if (!/\/$/.test(path) && !/\.\w+$/.test(path)) path += '/';
    var to;
    if (id && S.ids[id]) to = BASE + S.ids[id].replace(/^\//, '') + url.hash;
    else if (pageSet[path]) to = BASE + path.replace(/^\//, '') + url.search + url.hash;
    else to = ORIGIN + url.pathname + url.search + url.hash;
    if (to !== h) a.setAttribute('href', to);
  }
  function sweep(root) {
    if (!S) return;
    if (root.nodeType !== 1) return;
    if (root.tagName === 'A') fix(root);
    var list = root.querySelectorAll ? root.querySelectorAll('a[href]') : [];
    for (var i = 0; i < list.length; i++) fix(list[i]);
  }
  new MutationObserver(function (recs) {
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.type === 'attributes') fix(r.target);
      else for (var j = 0; j < r.addedNodes.length; j++) sweep(r.addedNodes[j]);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });

  // ---------- 4. the chat window ----------
  if (!window.fcWidget) {
    var support = function () { location.href = ORIGIN + '/support/'; };
    window.fcWidget = { open: support, show: support, close: function () {}, hide: function () {}, on: function () {}, isOpen: function () { return false; }, isLoaded: function () { return true; }, user: { setProperties: function () {}, get: function () { return Promise.resolve({}); } } };
  }

  // ---------- start the apps ----------
  var started = false;
  function start() {
    if (started) return;
    started = true;
    storeP.then(function () {
      sweep(document.body);
      (C.run || []).forEach(function (id) {
        try {
          var mod = req(id);
          var Page = mod && (mod['default'] || mod.A);
          // only a page class (the chunk's other modules are helpers, e.g. the shared product-card loader)
          if (typeof Page === 'function' && Page.prototype && typeof Page.prototype.onReady === 'function') new Page({}).onReady();
        } catch (e) { console.error('parts shim: module ' + id + ' failed', e); }
      });
    });
  }
  // this file runs before the app chunks (all are deferred, in order); DOMContentLoaded comes after them
  if (document.readyState === 'complete') start();
  else { document.addEventListener('DOMContentLoaded', start); window.addEventListener('load', start); }
})();

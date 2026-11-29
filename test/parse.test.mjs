import * as cheerio from 'cheerio';
import { parseProduct, parseCategory, parseHome, parseBlogPost, blogDate, blogImg, sanitize, toPath, imgKey } from '../scripts/parse.mjs';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const prod = `<html><head><meta property="og:description" content="The trail bike">
<meta property="product:price:amount" content="3499"><meta property="og:price:standard_amount" content="3750">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Talaria XXX Pro","sku":"TXXXP","brand":{"@type":"Brand","name":"Talaria"},"offers":[{"@type":"Offer","price":3499,"availability":"https://schema.org/InStock"}]}</script></head><body>
<nav aria-label="Breadcrumb"><ol class="breadcrumbs"><li class="breadcrumb"><a href="https://lunacycle.com/">Home</a></li><li class="breadcrumb"><a href="https://lunacycle.com/e-motos/">E-Motos</a></li><li class="breadcrumb is-active"><a href="https://lunacycle.com/talaria-xxx-pro-2/"><span>Talaria XXX Pro</span></a></li></ol></nav>
<h1 class="productView-title">Talaria  XXX Pro</h1><h2 class="productView-brand"><a><span>Talaria</span></a></h2>
<span data-product-price-without-tax>$3,499.00</span><dd data-product-sku>TXXXP</dd>
<ul><li><a class="productView-thumbnail-link" href="https://cdn11.bigcommerce.com/s-9vkjq73s/images/stencil/1280x1280/products/2748/17000/a.jpg?c=2"></a></li>
<li><a class="productView-thumbnail-link" href="https://cdn11.bigcommerce.com/s-9vkjq73s/images/stencil/1280x1280/products/2748/17001/b.jpg?c=2"></a></li></ul>
<form><input type="hidden" name="product_id" value="2748">
<div class="form-field" data-product-attribute="set-select"><label class="form-label" for="s123">Color: <small>Required</small></label><select name="attribute[123]" id="s123" required><option value="">Choose Options</option><option value="456">Black</option><option value="457">Red</option></select></div>
<div class="form-field" data-product-attribute="set-rectangle"><label class="form-label">Battery: <small>Required</small><span data-option-value>x</span></label><input type="radio" id="r460" name="attribute[124]" value="460" required><label class="form-option" for="r460"><span>60V 45Ah</span></label><input type="radio" id="r461" name="attribute[124]" value="461"><label for="r461">72V</label></div>
<input id="form-action-addToCart" type="submit" value="Add to Cart"></form>
<div id="tab-description"><h1>Big</h1><p>Great <b onclick="x()">bike</b> <script>alert(1)</script></p><p>&nbsp;</p><iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe><a href="/talaria-xxx-pro-stem/" onclick="x()">stem</a><a href="javascript:alert(1)">bad</a><img src="//cdn11.bigcommerce.com/x.jpg" onerror="y"><table><tr><td colspan="2" style="color:red">a</td></tr></table></div>
</body></html>`;
const p = parseProduct(cheerio.load(prod), 'https://lunacycle.com', '/talaria-xxx-pro-2/');
console.log(JSON.stringify(p, null, 1).slice(0, 1400));
ok(p.id === 2748, 'id'); ok(p.name === 'Talaria XXX Pro', 'name'); ok(p.brand === 'Talaria', 'brand');
ok(p.price === 3499 && p.was === 3750, 'price/was'); ok(p.avail === 'in', 'avail'); ok(p.imgs.length === 2 && p.imgs[0] === 'products/2748/17000/a.jpg?c=2', 'imgs');
ok(p.opts.length === 2 && p.opts[0].label === 'Color' && p.opts[0].req && p.opts[1].values[0][1] === '60V 45Ah', 'opts');
ok(!/script|onclick|onerror|javascript|style=|iframe/.test(p.desc), 'sanitized: ' + p.desc);
ok(p.desc.includes('href="https://lunacycle.com/talaria-xxx-pro-stem/"') && p.desc.includes('<h2>Big</h2>') && p.desc.includes('colspan="2"'), 'desc keeps');
ok(p.videos[0] === 'abcdefghijk', 'video'); ok(p.crumbs.length === 2 && p.crumbs[0][1] === '/e-motos/', 'crumbs');
// out of stock + text option
const out = prod.replace('InStock', 'OutOfStock').replace('value="Add to Cart"', 'value="Out of stock" disabled').replace('</form>', '<div class="form-field" data-product-attribute="input-text"><label class="form-label">Note: <small>Required</small></label><input name="attribute[125]" type="text" required></div></form>');
const p2 = parseProduct(cheerio.load(out), 'https://lunacycle.com', '/x/');
ok(p2.avail === 'out', 'out'); ok(p2.otherOpts === true, 'other opts');
const catHtml = `<html><body><h1 class="page-heading">Talaria Parts</h1><ul class="breadcrumbs"><li class="breadcrumb"><a href="/">Home</a></li><li class="breadcrumb"><a href="/parts/">Parts</a></li><li class="breadcrumb is-active"><a href="/talaria-parts/">Talaria Parts</a></li></ul>
<div class="page-description"><p>All the parts</p></div>
<div id="product-listing-container"><ul class="productGrid"><li><article class="card" data-entity-id="111" data-name="Talaria XXX Pro Stem" data-product-category="Parts, Parts/Talaria Parts" data-product-brand="Talaria" data-product-price="89.99"><figure><a class="card-figure__link" href="https://lunacycle.com/talaria-xxx-pro-stem/"><div class="card-img-container"><img src="https://cdn11.bigcommerce.com/s-9vkjq73s/images/stencil/500x659/products/111/9/stem.jpg?c=2"></div></a></figure><h3 class="card-title"><a>Stem</a></h3></article></li></ul></div>
<link rel="next" href="https://lunacycle.com/talaria-parts/?page=2"></body></html>`;
const c = parseCategory(cheerio.load(catHtml), 'https://lunacycle.com');
console.log(JSON.stringify(c));
ok(c.name === 'Talaria Parts' && c.cards.length === 1 && c.cards[0].path === '/talaria-xxx-pro-stem/' && c.cards[0].price === 89.99 && c.cards[0].img === 'products/111/9/stem.jpg?c=2' && c.cards[0].cats[1] === 'Parts/Talaria Parts', 'category');
ok(c.next.includes('page=2'), 'next');
ok(toPath('https://lunacycle.com/a/b') === '/a/b/' && toPath('https://other.com/x/') === '' && toPath('/x.html') === '/x.html', 'toPath');
const home = parseHome(cheerio.load(`<div class="banners"><div class="banner">Black Friday is live</div></div><ul class="navPages-list"><li class="navPages-item"><a class="navPages-action" href="/e-motos/">E-Motos</a><ul><li><a class="navPage-subMenu-action" href="/talaria/">Talaria</a></li></ul></li><li class="navPages-item"><a href="/parts/">Parts</a></li></ul>`));
console.log(JSON.stringify(home)); ok(home.nav.length === 2 && home.banner === 'Black Friday is live', 'home');

// blog posts
ok(blogDate('Sep 27th 2024') === '2024-09-27' && blogDate('Posted by Luna Cycle on Nov 26th 2026') === '2026-11-26' && blogDate('nothing') === '', 'blog dates');
ok(blogImg('../../../product_images/uploaded_images/x.jpg', 'https://lunacycle.com/blog/a-post/') === 'https://cdn11.bigcommerce.com/s-9vkjq73s/images/stencil/1280w/uploaded_images/x.jpg', 'blog body image -> cdn 1280w');
ok(blogImg('http://lunacycle.com/product_images/uploaded_images/y.png', 'https://lunacycle.com/blog/a/') === 'https://cdn11.bigcommerce.com/s-9vkjq73s/images/stencil/1280w/uploaded_images/y.png', 'blog http image');
const post = `<html><head><meta property="og:title" content="OG title"></head><body><article class="blog">
<div class="blog-post-figure"><figure class="blog-thumbnail"><a href="/blog/drop-1/"><img src="https://cdn11.bigcommerce.com/s-9vkjq73s/images/stencil/500x659/uploaded_images/drop.jpg?t=123"></a></figure></div>
<div class="blog-post-body"><header><h1 class="blog-title"><a href="/blog/drop-1/">Pre Black Friday Sale</a></h1><p class="blog-date">Posted by Luna Cycle on Nov 23rd 2026</p></header>
<div class="blog-post"><p>Drop 1 of 3 is live.</p><p><img src="../../../product_images/uploaded_images/rizzler.jpg" onerror="x"></p>
<iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe><iframe src="https://poll.example.com/x"></iframe>
<p><a href="https://lunacycle.com/electro-co-rizzler/">Rizzler</a> <script>alert(1)</script></p>
<div class="socialLinks">share</div></div></div></article></body></html>`;
const bp = parseBlogPost(cheerio.load(post), 'https://lunacycle.com', 'https://lunacycle.com/blog/drop-1/');
console.log(JSON.stringify(bp).slice(0, 700));
ok(bp.title === 'Pre Black Friday Sale' && bp.date === '2026-11-23' && bp.author === 'Luna Cycle', 'blog title/date/author');
ok(bp.thumb === 'uploaded_images/drop.jpg', 'blog thumb key: ' + bp.thumb);
ok(bp.videos[0] === 'abcdefghijk' && bp.html.includes('[[yt:abcdefghijk]]'), 'blog video marker');
ok(bp.html.includes('stencil/1280w/uploaded_images/rizzler.jpg') && !/onerror|script|iframe|share/.test(bp.html), 'blog body sanitized: ' + bp.html);
ok(bp.html.includes('href="https://lunacycle.com/electro-co-rizzler/"') && bp.excerpt.startsWith('Drop 1 of 3 is live.') && bp.words >= 5 && !bp.startsWithImg, 'blog links/excerpt');
console.log(fails ? `${fails} FAILED` : 'all parse checks pass');
if (fails) process.exit(1);

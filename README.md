# Luna Cycle test site

A fast, static copy of [lunacycle.com](https://lunacycle.com) with a new design, made to test
before anything changes on the real store.

* **Not the real store.** Every page says so, and every page asks search engines not to index it.
* **Real data.** Every night a GitHub Action reads lunacycle.com's public pages (sitemaps, category
  pages, product pages) and saves them in `data/catalog.json`. No API key is used. Prices and stock
  can be up to a day old.
* **Real cart.** "Add to cart" opens the cart on lunacycle.com (`cart.php?action=add`). Checkout,
  accounts and orders all stay on lunacycle.com. Nothing here can take a payment.
* **Parts pages.** The store's own drawing apps run here, copied from its theme each night
  (`scripts/fetch-parts.mjs` → `data/parts/`): Talaria XXX (`/xxx-oem-parts/`), Talaria Sting
  (`/mx3-oem-parts/`, `/mx4-oem-parts/`, `/mx5-oem-parts/`, one page with MX3 / MX4 / MX5 buttons) and
  Bafang (`/bafang-parts/`, `/bbshd-parts/`, `/bbs02-parts/`). `src/parts-shim.js` answers their store
  requests from the copy. `/xxx-pro-parts/` opens the XXX page on the XXX Pro.
* **Newer parts data.** `src/parts-data/<chunk>.json` holds data for a parts app that is newer than the
  live theme's (built into a theme that is not applied yet). The build uses it until the store's own
  copy has the same `version`. Now: `talaria-sting.json`, `theme-1.12.6` (Kyle's Sting parts check,
  Dec 1 2026). Delete it once lunacycle.com runs theme 1.12.6 or later.

## How it runs

`.github/workflows/site.yml`: copy the store (`scripts/fetch.mjs`, which uses `scripts/parse.mjs`),
save the copy in the repo, build the pages (`scripts/build.mjs` → `dist/`), publish on GitHub Pages.
Nightly at about 2:17 am Pacific, on every push to `main` (with the saved copy), and by hand from
the Actions tab ("Run workflow"; tick "samples" to also save a few raw store pages).

If a copy fails or reads too few products, the last good copy is kept and the site is built from it.

Also copied each night: the blog (`scripts/fetch-blog.mjs` → `data/blog.json`), and the store's
sitemap plus its info pages, shipping, returns, about us, privacy, terms and financing
(`scripts/fetch-pages.mjs` → `data/sitemap.json`, `data/pages.json`). Brand pages are built at the
store's own addresses (`/talaria/`, `/brands/Bafang.html`) with the products the store's brand page lists.

After the build, `scripts/check-links.mjs` checks every address in lunacycle.com's sitemap against
the built site (a page at the same address that names that address as its canonical). The report is
the page `/link-check/` on the site, `link-check.json`, and the Action run's summary.

## On your own computer

```
npm ci
node scripts/fetch.mjs          # LIMIT=30 to try a few products
node scripts/fetch-blog.mjs      # optional
node scripts/fetch-pages.mjs     # optional
node scripts/build.mjs
node scripts/check-links.mjs     # optional, after the build
npx http-server dist -p 8080    # then open http://localhost:8080/
```

// Makes a small pretend catalog (test/mock-catalog.json) for building the site offline.
import { readFile, writeFile } from 'node:fs/promises';
const x = JSON.parse(await readFile(new URL('../src/xxx/xxx-pro.json', import.meta.url), 'utf8'));
const slugs = [];
for (const d of Object.values(x.dg)) for (const p of d.parts) if (p.s && !slugs.includes(p.s)) slugs.push(p.s);
const img = (id) => `products/${id}/${id * 3}/photo.jpg?c=2`;
let id = 3000;
const P = (o) => ({ id: ++id, brand: 'Talaria', sku: 'SKU' + id, was: null, from: false, high: null, avail: 'in', stock: null, imgs: [img(id)], crumbs: [], opts: [], otherOpts: false, short: '', desc: '<p>Plain description.</p>', videos: [], ...o });
const products = [
  P({ path: '/talaria-xxx-pro-electric-dirt-bike/', name: 'Talaria XXX Pro', price: 3699, was: 3999, opts: [{ id: '901', label: 'Color', type: 'set-select', req: true, values: [['1', 'Black'], ['2', 'Red']] }], desc: '<h2>The trail e-moto</h2><p>Light and quick.</p><iframe></iframe>', videos: ['dQw4w9WgXcQ'], crumbs: [['E-Motos', '/e-motos/'], ['Talaria XXX Pro', '/talaria-xxx-pro-electric-dirt-bike/']] }),
  P({ path: '/talaria-sting-mx5/', name: 'Talaria Sting MX5 Pro', price: 4899, crumbs: [['E-Motos', '/e-motos/']] }),
  P({ path: '/talaria-komodo/', name: 'Talaria Komodo', price: 6499, avail: 'out', crumbs: [['E-Motos', '/e-motos/']] }),
  P({ path: '/eride-pro-4-0/', name: 'ERide Pro SS 4.0', brand: 'ERide', price: 4999, crumbs: [['E-Motos', '/e-motos/']] }),
  P({ path: '/luna-x2-5/', name: 'Luna X2.5 Enduro', brand: 'Luna', price: 5499, crumbs: [['Ebikes', '/ebikes/']] }),
  P({ path: '/luna-eclipse/', name: 'Luna Eclipse Folding', brand: 'Luna', price: 1999, was: 2499, crumbs: [['Ebikes', '/ebikes/']] }),
  P({ path: '/talaria-xxx-charger/', name: 'Talaria XXX 60V Charger', price: 189, otherOpts: true, crumbs: [['Parts', '/parts/'], ['Talaria Parts', '/talaria-parts/']] }),
];
for (const [i, s] of slugs.slice(0, 60).entries()) {
  const name = 'Talaria ' + s.replace(/^talaria-/, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  products.push(P({ path: `/${s}/`, name, price: 9.99 + i * 3, was: i % 7 === 0 ? 19.99 + i * 3 : null, avail: i % 5 === 3 ? 'out' : 'in', crumbs: [['Parts', '/parts/'], ['Talaria Parts', '/talaria-parts/']], imgs: i % 9 === 8 ? [] : [img(id + 1)] }));
}
const partPaths = products.filter((p) => p.crumbs.some((c) => c[1] === '/talaria-parts/')).map((p) => p.path);
const cats = [
  { path: '/e-motos/', name: 'E-Motos', crumbs: [['E-Motos', '/e-motos/']], desc: '<p>Electric dirt bikes.</p>', products: products.filter((p) => p.crumbs[0]?.[1] === '/e-motos/').map((p) => p.path) },
  { path: '/ebikes/', name: 'Ebikes', crumbs: [['Ebikes', '/ebikes/']], desc: '', products: ['/luna-x2-5/', '/luna-eclipse/'] },
  { path: '/parts/', name: 'Parts', crumbs: [['Parts', '/parts/']], desc: '', products: partPaths.slice(0, 20) },
  { path: '/talaria-parts/', name: 'Talaria Parts', crumbs: [['Parts', '/parts/'], ['Talaria Parts', '/talaria-parts/']], desc: '<p>Factory and upgrade parts for <b>Talaria</b>.</p>', products: partPaths },
];
const cat = { fetchedAt: new Date().toISOString(), origin: 'https://lunacycle.com', banner: 'Black Friday sale is live: see the deals', nav: [{ name: 'E-Motos', href: '/e-motos/', kids: [['Talaria', '/talaria/']] }, { name: 'Ebikes', href: '/ebikes/', kids: [] }, { name: 'Parts', href: '/parts/', kids: [['Talaria Parts', '/talaria-parts/']] }], counts: { products: products.length, categories: cats.length }, categories: cats, products, errors: [] };
await writeFile(new URL('./mock-catalog.json', import.meta.url), JSON.stringify(cat));
console.log('mock catalog:', products.length, 'products,', cats.length, 'categories,', slugs.length, 'slugs in drawings');

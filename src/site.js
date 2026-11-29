// Luna Cycle test site: the little bits that need a script.
(() => {
  const D = document.body.dataset;
  const BASE = D.base || '/';
  const ORIGIN = D.origin || 'https://lunacycle.com';
  const CDN = D.cdn || '';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => (n === null || n === undefined || n === '' || isNaN(n)) ? '' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const img = (key, w) => !key ? '' : key.startsWith('abs:') ? key.slice(4) : `${CDN}${w}w/${key}`;

  // menu on small screens
  const mb = $('.menu-btn'), nav = $('#mainnav');
  if (mb && nav) mb.addEventListener('click', () => { const o = nav.classList.toggle('open'); mb.setAttribute('aria-expanded', o); });

  // YouTube: load the player only when asked
  document.addEventListener('click', (e) => {
    const v = e.target.closest('.video[data-yt]');
    if (!v) return;
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.dataset.yt)}?autoplay=1&rel=0`;
    f.allow = 'autoplay; encrypted-media; picture-in-picture'; f.allowFullscreen = true; f.title = 'Video';
    v.replaceWith(f);
  });

  const page = D.page;

  // ---------- category: sort + in stock ----------
  if (page === 'category') {
    const grid = $('#grid .grid');
    if (grid) {
      const cards = $$('.card', grid);
      const sort = $('#sort'), only = $('#instock'), count = $('#count'), none = $('#none');
      const q = new URLSearchParams(location.search);
      if (q.get('sort')) sort.value = q.get('sort');
      if (q.get('stock') === '1') only.checked = true;
      const run = () => {
        const s = sort.value;
        const list = cards.slice().sort((a, b) => {
          const pa = parseFloat(a.dataset.price), pb = parseFloat(b.dataset.price);
          if (s === 'plh') return (isNaN(pa) ? 1e12 : pa) - (isNaN(pb) ? 1e12 : pb);
          if (s === 'phl') return (isNaN(pb) ? -1 : pb) - (isNaN(pa) ? -1 : pa);
          if (s === 'az') return a.dataset.name.localeCompare(b.dataset.name);
          return a.dataset.i - b.dataset.i;
        });
        let shown = 0;
        list.forEach((c) => { const hide = only.checked && c.dataset.avail === 'out'; c.hidden = hide; if (!hide) shown++; grid.appendChild(c); });
        count.textContent = `${shown} ${shown === 1 ? 'product' : 'products'}`;
        none.hidden = shown > 0;
        const p = new URLSearchParams(location.search);
        s === 'feat' ? p.delete('sort') : p.set('sort', s);
        only.checked ? p.set('stock', '1') : p.delete('stock');
        history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : ''));
      };
      sort.addEventListener('change', run); only.addEventListener('change', run);
      if (sort.value !== 'feat' || only.checked) run();
    }
  }

  // ---------- product: gallery + options -> cart link ----------
  if (page === 'product') {
    const main = $('#gmain img');
    $$('.thumb').forEach((t) => t.addEventListener('click', () => {
      if (!main) return;
      main.src = t.dataset.src;
      if (t.dataset.srcset) main.srcset = t.dataset.srcset; else main.removeAttribute('srcset');
      $$('.thumb').forEach((x) => x.setAttribute('aria-pressed', x === t));
    }));
    const buy = $('.buy[data-product]');
    if (buy) {
      const add = $('#add'), qty = $('#qty'), help = $('#buyhelp');
      const sels = $$('select[data-id]', buy);
      const run = () => {
        const n = Math.max(1, Math.min(99, parseInt(qty.value, 10) || 1));
        let href = `${ORIGIN}/cart.php?action=add&product_id=${buy.dataset.product}&qty=${n}`;
        const missing = [];
        sels.forEach((s) => {
          if (s.value) href += `&attribute%5B${encodeURIComponent(s.dataset.id)}%5D=${encodeURIComponent(s.value)}`;
          else if (s.dataset.req) missing.push(s.dataset.label || 'an option');
        });
        add.href = href;
        if (missing.length) { add.setAttribute('aria-disabled', 'true'); help.textContent = `Choose ${missing.join(', ')} first.`; }
        else { add.removeAttribute('aria-disabled'); help.textContent = 'Adds this to your cart on lunacycle.com.'; }
      };
      sels.forEach((s) => s.addEventListener('change', run));
      qty.addEventListener('input', run);
      add.addEventListener('click', (e) => { if (add.getAttribute('aria-disabled') === 'true') { e.preventDefault(); const s = sels.find((x) => x.dataset.req && !x.value); if (s) s.focus(); } });
      run();
    }
  }

  // ---------- search ----------
  if (page === 'search') {
    const input = $('#q'), out = $('#results'), count = $('#scount');
    let data = null;
    const q0 = new URLSearchParams(location.search).get('q') || '';
    input.value = q0;
    const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w.\- ]+/g, ' ');
    const run = () => {
      if (!data) return;
      const q = norm(input.value).trim();
      const p = new URLSearchParams(location.search); q ? p.set('q', input.value.trim()) : p.delete('q');
      history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : ''));
      const ask = $('#sask');
      if (ask) ask.hidden = true;
      if (!q) { out.innerHTML = ''; count.textContent = `Type to search ${data.length} products.`; return; }
      const words = q.split(/\s+/).filter(Boolean);
      const hits = [];
      for (const r of data) {
        const [path, name, brand, price, key, avail, sku, was] = r;
        const hay = norm(`${name} ${brand} ${sku}`);
        if (!words.every((w) => hay.includes(w))) continue;
        let score = 0;
        const n = norm(name);
        if (n.startsWith(words[0])) score += 3;
        if (sku && norm(sku) === q) score += 10;
        if (avail === 'in') score += 1;
        hits.push([score, r]);
      }
      hits.sort((a, b) => b[0] - a[0]);
      if (ask && !hits.length) { ask.querySelector('[data-chat-ask]').dataset.chatAsk = `I'm looking for: ${input.value.trim().slice(0, 120)}. `; ask.hidden = false; }
      count.textContent = hits.length ? `${hits.length} ${hits.length === 1 ? 'result' : 'results'}${hits.length > 60 ? ', showing 60' : ''}` : 'No matches. Try fewer words, or a part number.';
      out.innerHTML = hits.slice(0, 60).map(([, [path, name, brand, price, key, avail, , was]]) => `<a class="card" href="${BASE}${path.replace(/^\//, '')}"><div class="cimg">${key ? `<img src="${esc(img(key, 500))}" alt="${esc(name)}" loading="lazy" width="500" height="500">` : '<div class="noimg">No photo</div>'}${was && was > price ? '<span class="tag sale">Sale</span>' : ''}${avail === 'out' ? '<span class="tag out">Out of stock</span>' : ''}</div><div class="cbody">${brand ? `<span class="brand">${esc(brand)}</span>` : ''}<span class="cname">${esc(name)}</span><span class="cprice"><span class="price">${money(price)}</span>${was && was > price ? ` <s class="was">${money(was)}</s>` : ''}</span></div></a>`).join('');
    };
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 120); });
    $('.bigsearch').addEventListener('submit', (e) => { e.preventDefault(); run(); });
    count.textContent = 'Loading…';
    fetch(BASE + 'search.json').then((r) => r.json()).then((j) => { data = j; run(); }).catch(() => { count.innerHTML = `Search couldn't load. <a href="${ORIGIN}/search.php?search_query=${encodeURIComponent(q0)}">Search on lunacycle.com</a>`; });
  }

  // ---------- 404: send the same path to the real store ----------
  if (page === 'nf') {
    const a = $('#nflink');
    if (a) { let p = location.pathname; if (BASE !== '/' && p.startsWith(BASE)) p = '/' + p.slice(BASE.length); a.href = ORIGIN + p + location.search; }
  }
})();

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
      count.textContent = hits.length ? `${hits.length} ${hits.length === 1 ? 'result' : 'results'}${hits.length > 60 ? ', showing 60' : ''}` : 'No matches. Try fewer words, or a part number.';
      out.innerHTML = hits.slice(0, 60).map(([, [path, name, brand, price, key, avail, , was]]) => `<a class="card" href="${BASE}${path.replace(/^\//, '')}"><div class="cimg">${key ? `<img src="${esc(img(key, 500))}" alt="${esc(name)}" loading="lazy" width="500" height="500">` : '<div class="noimg">No photo</div>'}${was && was > price ? '<span class="tag sale">Sale</span>' : ''}${avail === 'out' ? '<span class="tag out">Out of stock</span>' : ''}</div><div class="cbody">${brand ? `<span class="brand">${esc(brand)}</span>` : ''}<span class="cname">${esc(name)}</span><span class="cprice"><span class="price">${money(price)}</span>${was && was > price ? ` <s class="was">${money(was)}</s>` : ''}</span></div></a>`).join('');
    };
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 120); });
    $('.bigsearch').addEventListener('submit', (e) => { e.preventDefault(); run(); });
    count.textContent = 'Loading…';
    fetch(BASE + 'search.json').then((r) => r.json()).then((j) => { data = j; run(); }).catch(() => { count.innerHTML = `Search couldn't load. <a href="${ORIGIN}/search.php?search_query=${encodeURIComponent(q0)}">Search on lunacycle.com</a>`; });
  }

  // ---------- XXX Pro parts explorer ----------
  if (page === 'xxx') {
    const X = JSON.parse($('#xxx-data').textContent);
    const sec = $('#drawing'), tabs = $('#tabs'), title = $('#dtitle'), dimg = $('#dimg'), hots = $('#hots'), plist = $('#plist'), pick = $('#pick'), ask = $('#asklink');
    let area = null, dg = null, part = null;
    const areaOf = (k) => X.areas.find((a) => a.k === k);
    const setHash = () => history.replaceState(null, '', '#' + [area && area.k, dg, part].filter(Boolean).join('/'));

    function showPart(p, scroll) {
      part = p; setHash();
      $$('.hot', hots).forEach((h) => { const on = h.dataset.p === p; h.classList.toggle('on', on); h.classList.toggle('ring', on); h.setAttribute('aria-pressed', on); });
      $$('button', plist).forEach((b) => b.setAttribute('aria-pressed', b.dataset.p === p));
      const d = X.dg[dg];
      const pts = d.parts.filter((x) => x.p === p);
      if (!pts.length) { pick.innerHTML = '<p class="muted">Pick a number to see the part.</p>'; return; }
      pick.innerHTML = pts.map((pt) => {
        const s = pt.s ? X.shop[pt.s] : null;
        const up = pt.u ? X.shop[pt.u] : null;
        let stock = '', btns = '';
        if (s && s.n) {
          stock = `<strong>${money(s.p)}</strong>${s.w && s.w > s.p ? ` <s class="was">${money(s.w)}</s>` : ''} · ${s.a === 'in' ? '<span style="color:var(--ok);font-weight:600">In stock</span>' : s.a === 'out' ? '<span style="color:var(--sale);font-weight:600">Out of stock</span>' : s.a === 'pre' ? 'Preorder' : 'Check stock'}`;
          btns = `${s.c ? `<a class="btn primary" href="${esc(s.c)}">Add to cart</a>` : ''}<a class="btn ghost" href="${esc(s.u)}">See the part</a>`;
        } else if (s) {
          btns = `<a class="btn ghost" href="${esc(s.u)}">See it on lunacycle.com</a>`;
        } else {
          stock = '<span class="muted">Luna doesn\'t list this part.</span>';
          btns = `<a class="btn ghost" href="${esc(X.parts)}?bike=pro&amp;area=${esc(area ? area.k : '')}">Ask Luna to get it</a>`;
        }
        const upHtml = up && up.n ? `<p class="meta" style="margin-top:10px">Upgrade: <a href="${esc(up.u)}" style="color:var(--accent);font-weight:600">${esc(up.n)}</a>${up.p ? ` (${money(up.p)})` : ''}</p>` : '';
        return `<div class="row">${s && s.i ? `<div class="pimg"><img src="${esc(s.i)}" alt="" width="84" height="84"></div>` : ''}<div><h3>${esc(pt.n)}</h3><div class="meta">No. ${esc(pt.p)} on the ${esc(d.t)} drawing · Part no. <span class="mono">${esc(pt.pn)}</span></div>${stock ? `<div style="margin-top:6px">${stock}</div>` : ''}${pt.note ? `<p class="meta">${esc(pt.note)}</p>` : ''}${upHtml}<div class="btns">${btns}</div></div></div>`;
      }).join('<hr style="border:0;border-top:1px solid var(--line);margin:14px 0">');
      if (scroll && window.matchMedia('(max-width: 980px)').matches) pick.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const row = $(`button[data-p="${CSS.escape(p)}"]`, plist); if (row) row.scrollIntoView({ block: 'nearest' });
    }

    function showDrawing(k) {
      dg = k; part = null; setHash();
      const d = X.dg[k];
      $$('button', tabs).forEach((b) => b.setAttribute('aria-selected', b.dataset.dg === k));
      dimg.src = `${X.img}pro-${k}.jpg`; dimg.alt = `Talaria factory drawing: ${d.t}`;
      hots.innerHTML = (d.sp || []).map(([p, x, y]) => `<button type="button" class="hot" data-p="${esc(p)}" style="left:${x}%;top:${y}%" aria-label="Part ${esc(p)}" aria-pressed="false"></button>`).join('');
      const seen = new Set();
      plist.innerHTML = d.parts.map((pt) => {
        const s = pt.s ? X.shop[pt.s] : null;
        const first = !seen.has(pt.p); seen.add(pt.p);
        return `<button type="button" data-p="${esc(pt.p)}" aria-pressed="false"${first ? '' : ' data-dup="1"'}><span class="no">${esc(pt.p)}</span><span class="nm">${esc(pt.n)}</span><span class="pr${s && s.n ? '' : ' no-sale'}">${s && s.n ? (s.a === 'out' ? 'Out' : money(s.p)) : 'Not sold'}</span></button>`;
      }).join('');
      pick.innerHTML = '<p class="muted">Pick a number to see the part.</p>';
    }

    function showArea(k, keepDg) {
      area = areaOf(k); if (!area) return;
      $$('.spot').forEach((s) => s.setAttribute('aria-pressed', s.dataset.area === k));
      sec.hidden = false;
      title.textContent = area.label;
      ask.href = `${X.parts}?bike=pro&area=${encodeURIComponent(k)}`;
      tabs.innerHTML = area.dg.filter((d) => X.dg[d]).map((d) => `<button type="button" role="tab" data-dg="${d}" aria-selected="false">${esc(X.dg[d].t)}</button>`).join('');
      showDrawing(keepDg && area.dg.includes(keepDg) ? keepDg : area.dg[0]);
    }

    $$('.spot').forEach((s) => s.addEventListener('click', () => { showArea(s.dataset.area); sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
    tabs.addEventListener('click', (e) => { const b = e.target.closest('button[data-dg]'); if (b) showDrawing(b.dataset.dg); });
    hots.addEventListener('click', (e) => { const b = e.target.closest('.hot'); if (b) showPart(b.dataset.p, true); });
    plist.addEventListener('click', (e) => { const b = e.target.closest('button[data-p]'); if (b) showPart(b.dataset.p, false); });

    const [ha, hd, hp] = decodeURIComponent(location.hash.slice(1)).split('/');
    if (ha && areaOf(ha)) { showArea(ha, hd); if (hp) showPart(hp, false); }
  }

  // ---------- 404: send the same path to the real store ----------
  if (page === 'nf') {
    const a = $('#nflink');
    if (a) { let p = location.pathname; if (BASE !== '/' && p.startsWith(BASE)) p = '/' + p.slice(BASE.length); a.href = ORIGIN + p + location.search; }
  }
})();

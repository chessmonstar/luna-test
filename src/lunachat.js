// Luna Chat on the test site, for the team only.
// A visitor with no pass gets nothing from this file: no request, no window, no change.
// The team opens the test site with the link from the Problem Finder's Luna Chat tab
// (…/luna-test/#lc_preview=<pass>). The pass is taken out of the address bar, kept in this
// browser, and Luna's own chat window loads in the new "dark header" look.
// #lc_preview=off turns it off again in this browser.
(() => {
  const SERVICE = 'https://luna-support-agent-608505638051.us-central1.run.app';
  const KEY_ON = 'lt.chat', KEY_PASS = 'lt.chatpass';
  const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };
  const forget = () => { ls.set(KEY_ON, null); ls.set(KEY_PASS, null); };

  // the pass rides after the # so it never reaches a server or the site's statistics
  const m = /(?:^#|&)lc_preview=([^&]*)/.exec(location.hash || '');
  if (m) {
    const v = decodeURIComponent(m[1] || '');
    if (v === 'off' || v === '0') forget();
    else if (/^t\.[\w.-]{10,400}$/.test(v)) { ls.set(KEY_ON, '1'); ls.set(KEY_PASS, v); }
    const rest = location.hash.replace(/^#/, '').split('&').filter((s) => !/^lc_preview=/.test(s)).join('&');
    try { history.replaceState(null, '', location.pathname + location.search + (rest ? '#' + rest : '')); } catch (e) { /* fine */ }
  }
  if (ls.get(KEY_ON) !== '1') return;
  const HTML = document.documentElement;
  HTML.classList.add('chat-test');    // the Support page shows its dock instead of the plain chat card

  const D = document.body ? document.body.dataset : {};
  const BASE = D.base || '/';
  const ORIGIN = D.origin || 'https://lunacycle.com';
  const page = D.page || '';
  let path = location.pathname;
  if (BASE !== '/' && path.startsWith(BASE)) path = '/' + path.slice(BASE.length);
  const h1 = document.querySelector('main h1');
  const title = ((h1 && h1.textContent) || document.title || '').replace(/\s+/g, ' ').trim().slice(0, 150);
  const dock = document.getElementById('lc-dock');
  let ready = false;

  // a small note in the test bar, so the team knows this browser has the chat on
  const bar = document.querySelector('.testbar');
  if (bar) {
    const s = document.createElement('span');
    s.className = 'chatnote';
    s.innerHTML = ' Luna Chat test is on in this browser. <a href="#lc_preview=off">Turn it off</a>';
    s.querySelector('a').addEventListener('click', (e) => { e.preventDefault(); forget(); location.replace(location.pathname + location.search); });
    bar.appendChild(s);
  }

  window.LunaChatConfig = {
    pass: ls.get(KEY_PASS) || undefined,
    theme: 'ink',
    fonts: false,                        // the site serves Manrope and Inter itself
    label: 'Chat with us',
    side: 'left',                        // where the site's own "Chat with us" button sits
    dock: dock ? '#lc-dock' : undefined,
    page: { url: (ORIGIN + path).slice(0, 300), title, type: page },
    onState(state) {
      if (state === 'ready') {
        ready = true;
        HTML.classList.add('chat-on');
        // links that go to the store's Support page come to the test site's own one instead
        document.querySelectorAll('a[data-chat-href]').forEach((a) => { a.href = a.dataset.chatHref; });
      } else if (state === 'refused' || state === 'error') {
        // refused: the pass ran out or the chat is switched off; error: the service could not be reached.
        // Either way the page carries on with its plain links.
        if (state === 'refused') forget();
        ready = false;
        HTML.classList.remove('chat-on', 'chat-test');
      }
    },
  };

  // buttons and links that talk to the chat once it is ready; until then a link just goes where it points
  document.addEventListener('click', (e) => {
    if (!ready || !window.LunaChat) return;
    const el = e.target.closest('[data-chat-ask],[data-chat-send]');
    if (!el) return;
    e.preventDefault();
    if (el.dataset.chatSend) { window.LunaChat.open(); window.LunaChat.send(el.dataset.chatSend); }
    else window.LunaChat.prefill(el.dataset.chatAsk);
  });

  // the product page's "Or type your own question" box: opens the chat and sends it
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('form.askform');
    if (!f) return;
    e.preventDefault();
    const box = f.querySelector('input[name="q"]');
    const text = ((box && box.value) || '').replace(/\s+/g, ' ').trim();
    if (!text || !ready || !window.LunaChat) return;
    window.LunaChat.open();
    window.LunaChat.send(text);
    box.value = '';
  });

  const s = document.createElement('script');
  s.src = SERVICE + '/lunachat/widget.js';
  s.async = true;
  s.onerror = () => HTML.classList.remove('chat-on', 'chat-test');   // the page keeps its plain links
  document.head.appendChild(s);
})();

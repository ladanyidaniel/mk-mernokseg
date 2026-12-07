// =====================================================================
//  Mezőkovácsházi Mérnökség – közös kliens (API, belépés, fejléc, UI)
// =====================================================================
(function () {
  // ── Téma: alapból sötét, a választást megjegyezzük ─────────────────
  const savedTheme = localStorage.getItem('mk_theme');
  if (savedTheme === 'light') document.documentElement.dataset.theme = 'light';
  function toggleTheme() {
    const light = document.documentElement.dataset.theme !== 'light';
    if (light) document.documentElement.dataset.theme = 'light'; else delete document.documentElement.dataset.theme;
    localStorage.setItem('mk_theme', light ? 'light' : 'dark');
    document.querySelectorAll('[data-theme-btn]').forEach(b => { b.textContent = light ? '🌙' : '☀️'; b.title = light ? 'Sötét téma' : 'Világos téma'; });
  }

  const DEFAULT_API = 'https://mk.gekox1111.workers.dev';
  // Fejlesztéshez: localStorage.setItem('mk_api', 'http://127.0.0.1:8787')
  const API = (localStorage.getItem('mk_api') || DEFAULT_API).replace(/\/$/, '');
  const BASE = location.pathname.replace(/[^/]*$/, ''); // pl. /mk-mernokseg/

  // ── Token: a belépés után a worker a cím végére teszi (#token=… vagy #oldal&token=…)
  function takeParam(name) {
    const re = new RegExp('([#&])' + name + '=([^&#]*)');
    const m = location.hash.match(re);
    if (!m) return null;
    let rest = location.hash.replace(re, '$1').replace(/[#&]+$/, '').replace(/#&/, '#').replace(/&&/, '&');
    rest = rest.replace(/^#(.*)#$/, '#$1');
    history.replaceState(null, '', location.pathname + location.search + (rest.length > 1 ? rest : ''));
    return decodeURIComponent(m[2]);
  }
  const newToken = takeParam('token');
  if (newToken) localStorage.setItem('mk_token', newToken);
  const loginError = takeParam('login_error');

  const token = () => localStorage.getItem('mk_token');

  async function api(path, { method = 'GET', body, form } = {}) {
    const headers = {};
    if (token()) headers.Authorization = 'Bearer ' + token();
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    let res;
    try {
      res = await fetch(API + path, { method, headers, body: payload });
    } catch {
      throw new Error('Nem érjük el a szervert. Ellenőrizd az internetkapcsolatot, majd próbáld újra.');
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && token()) { localStorage.removeItem('mk_token'); MK.user = null; }
    if (!res.ok) throw Object.assign(new Error(data.error || 'Ismeretlen hiba (' + res.status + ')'), { status: res.status });
    return data;
  }

  function loginUrl(next) {
    const rel = next || ('/' + location.pathname.slice(BASE.length) + location.search + location.hash);
    return API + '/login?next=' + encodeURIComponent(rel);
  }

  function logout() {
    localStorage.removeItem('mk_token');
    location.href = BASE;
  }

  // ── Segédek ───────────────────────────────────────────────────────
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TZ = 'Europe/Budapest';
  const fmt = {
    dt: ms => new Date(ms).toLocaleString('hu-HU', { timeZone: TZ, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    time: ms => new Date(ms).toLocaleTimeString('hu-HU', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }),
    day: ms => new Date(ms).toLocaleDateString('hu-HU', { timeZone: TZ, day: 'numeric' }),
    mon: ms => new Date(ms).toLocaleDateString('hu-HU', { timeZone: TZ, month: 'short' }).replace('.', ''),
    wd: ms => new Date(ms).toLocaleDateString('hu-HU', { timeZone: TZ, weekday: 'long' }),
    date: ms => new Date(ms).toLocaleDateString('hu-HU', { timeZone: TZ, year: 'numeric', month: 'long', day: 'numeric' }),
    ago(ms) {
      const s = (Date.now() - ms) / 1000;
      if (s < 60) return 'az imént';
      if (s < 3600) return Math.floor(s / 60) + ' perce';
      if (s < 86400) return Math.floor(s / 3600) + ' órája';
      if (s < 86400 * 7) return Math.floor(s / 86400) + ' napja';
      return fmt.date(ms);
    },
    range(a, b) {
      const sameDay = new Date(a).toDateString() === new Date(b).toDateString();
      return sameDay ? `${fmt.dt(a)} – ${fmt.time(b)}` : `${fmt.dt(a)} – ${fmt.dt(b)}`;
    },
  };

  function toast(msg, type = 'ok') {
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); }
    // nyitott ablak (dialog) fölött is látszódjon: a modális ablak minden más fölé kerül
    const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
    if (box.parentElement !== host) host.appendChild(box);
    const t = document.createElement('div');
    t.className = 'toast' + (type === 'err' ? ' err' : type === 'warn' ? ' warn' : '');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), type === 'err' ? 6000 : 3500);
  }

  function avatar(u, size = 30) {
    if (u && u.avatar) return `<img class="avatar" width="${size}" height="${size}" src="https://cdn.discordapp.com/avatars/${esc(u.id)}/${esc(u.avatar)}.png?size=64" alt="">`;
    const ch = (u?.username || u?.discord_username || '?').slice(0, 1).toUpperCase();
    return `<span class="avatar-fallback" style="width:${size}px;height:${size}px">${esc(ch)}</span>`;
  }

  function roleBadge(u) {
    if (u.isAdmin) return '<span class="role">ADMIN</span>';
    if (u.isSupervisor) return '<span class="role sv">Supervisor</span>';
    if (u.isWorker) return '<span class="role worker">Dolgozó</span>';
    return '';
  }

  // ── Fejléc és lábléc ──────────────────────────────────────────────
  const NAV = [
    ['utinfo.html', 'Útinfó', 'utinfo'],
    ['bejelentes.html', 'Hibabejelentés', 'bejelentes'],
    ['index.html#esemenyek', 'Események', 'esemenyek'],
    ['index.html#csatlakozz', 'Csatlakozz', 'csatlakozz'],
    ['chat.html', 'Segítség', 'chat'],
  ];

  function renderHeader(active) {
    const el = document.getElementById('topbar');
    if (!el) return;
    el.className = 'topbar';
    el.innerHTML = `
      <div class="wrap">
        <a class="brand" href="${BASE}"><img src="${BASE}assets/img/logo.svg" alt="">
          <span>Mezőkovácsházi Mérnökség<small>Magyar Közút · RP szerver</small></span></a>
        <button class="menu-toggle" aria-label="Menü" aria-expanded="false">☰</button>
        <nav class="mainnav" aria-label="Fő menü">
          ${NAV.map(([href, label, key]) => `<a href="${BASE}${href}" ${key === active ? 'aria-current="page"' : ''}>${label}</a>`).join('')}
          <a href="${BASE}dolgozo.html" id="navPanel" hidden ${active === 'panel' ? 'aria-current="page"' : ''}>Dolgozói panel</a>
        </nav>
        <button class="icon-btn" data-theme-btn aria-label="Téma váltása" title="${document.documentElement.dataset.theme === 'light' ? 'Sötét téma' : 'Világos téma'}">${document.documentElement.dataset.theme === 'light' ? '🌙' : '☀️'}</button>
        <div class="userslot" id="userslot"><a class="btn discord sm" href="${loginUrl()}">Belépés Discorddal</a></div>
      </div>`;
    el.querySelector('[data-theme-btn]').addEventListener('click', toggleTheme);
    const t = el.querySelector('.menu-toggle');
    t.addEventListener('click', () => {
      const nav = el.querySelector('.mainnav');
      nav.classList.toggle('open');
      t.setAttribute('aria-expanded', nav.classList.contains('open'));
    });
  }

  function renderUserSlot() {
    const slot = document.getElementById('userslot');
    if (!slot) return;
    const u = MK.user;
    if (!u) { slot.innerHTML = `<a class="btn discord sm" href="${loginUrl()}">Belépés Discorddal</a>`; return; }
    document.getElementById('navPanel')?.toggleAttribute('hidden', !u.isWorker);
    slot.innerHTML = `
      <span class="chip">${avatar(u)}<span class="name">${esc(u.username)}</span>${roleBadge(u)}</span>
      <button class="btn light sm" id="logoutBtn">Kilépés</button>`;
    document.getElementById('logoutBtn').onclick = logout;
  }

  function renderFooter() {
    const el = document.getElementById('footer');
    if (!el) return;
    el.className = 'footer';
    el.innerHTML = `
      <div class="wrap">
        <span>Mezőkovácsházi Mérnökség © ${new Date().getFullYear()} · Roblox szerepjáték, nem a valódi Magyar Közút Nonprofit Zrt. oldala.</span>
        <span><a href="${BASE}terms.html">Felhasználási feltételek</a><a href="${BASE}privacy.html">Adatvédelem</a></span>
      </div>`;
  }

  // ── Indítás ───────────────────────────────────────────────────────
  window.MK = { API, BASE, api, esc, fmt, toast, avatar, roleBadge, loginUrl, logout, renderHeader, renderFooter, toggleTheme, user: null, token };
  MK.ready = (async () => {
    await Promise.resolve();
    if (token()) {
      try { MK.user = await api('/me'); } catch { MK.user = null; }
    }
    renderUserSlot();
    if (loginError) {
      const msgs = { megszakitva: 'A belépést megszakítottad.', lejart: 'A belépési link lejárt, kattints újra a Belépés gombra.', discord: 'A Discord nem engedte a belépést, próbáld újra.' };
      toast(msgs[loginError] || 'A belépés nem sikerült.', 'err');
    }
    return MK.user;
  })();


  document.addEventListener('DOMContentLoaded', () => {
    renderHeader(document.body.dataset.page);
    renderFooter();
    renderUserSlot();
  });
})();

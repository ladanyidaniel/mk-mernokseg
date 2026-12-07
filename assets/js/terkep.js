// =====================================================================
//  Mezőkovácsháza térkép – közös, nagyítható SVG térkép (útinfó, bejelentés, munkalap)
//  Koordináták: a játék világkoordinátái (stud), +X jobbra, +Z lefelé (észak felül)
// =====================================================================
(function () {
  let dataP = null;
  const load = () => dataP ||= fetch((window.MK?.BASE || '') + 'assets/data/mezokova-osm.json?v=1').then(r => r.json());
  const TOWN = [-5000, -6200, 9200, 3600];     // a belterület (kezdő nézet), stud

  // ── Valós térkép (OpenStreetMap) SVG-be ─────────────────────────────
  // stílus: 'terkep' (színes, nyilvános oldalak), 'terv' (mérnöki, tervlap), 'attekinto' (tervező kivágás)
  const UT_W = [32, 25, 21, 14, 11, 7];       // úttípusonkénti szélesség stud-ban (≈ 9, 7, 6, 4, 3, 2 m)
  const STILUS = {
    terkep: { bg: '#f2efe9', zold: ['#d4e9c0', '#c2d8bd'], viz: '#aad3df', epF: '#ddd5cd', epS: '#c9bcb0', cas: '#b9b3a8', ut: ['#f9e7a6', '#ffffff', '#ffffff', '#ffffff', '#c9a97c', '#e7a39a'], rail: '#8b8b8b', nev: '#4a4036', poi: '#7a3e9d' },
    terv: { bg: '#ffffff', zold: ['#f1f5ee', '#eef2ec'], viz: '#e2eef3', epF: '#f2f2f1', epS: '#cfd2d4', cas: '#9aa1aa', ut: ['#dfe2e5', '#e3e6e8', '#e6e8ea', '#eceef0', '#eef0f1', '#f3f4f5'], rail: '#9aa1aa', nev: '#6b7480', poi: '#6b7480' },
    attekinto: { bg: '#f3f4f1', zold: ['#e2ecd9', '#dbe5d4'], viz: '#cfe3ec', epF: '#dcdad6', epS: '#c7c3bd', cas: '#7d848d', ut: ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#e8dcc6', '#eeeeee'], rail: '#8b8b8b', nev: '#3d444c', poi: '#6b4f8f' },
  };
  const pts = (a, i = 0) => { let o = ''; for (; i < a.length; i += 2) o += a[i] + ',' + a[i + 1] + ' '; return o; };
  const dPath = (a, i = 0) => { let o = 'M'; for (; i < a.length; i += 2) o += (i > 0 && o.length > 1 ? ' L' : '') + a[i] + ' ' + a[i + 1]; return o; };
  let idc = 0;
  function osmSvg(d, stilus = 'terkep', { nevek = true, cls = '' } = {}) {
    const S = STILUS[stilus] || STILUS.terkep, pid = 'mkn' + (++idc) + '_';
    const C = k => cls ? ` class="${cls}${k}"` : '';
    let o = '';
    for (const z of d.zold) o += `<polygon points="${pts(z, 1)}" fill="${S.zold[z[0]] || S.zold[0]}"/>`;
    for (const v of d.viz) o += `<polygon points="${pts(v)}" fill="${S.viz}"/>`;
    for (const v of d.patak) o += `<polyline points="${pts(v)}" fill="none" stroke="${S.viz}" stroke-width="10" stroke-linecap="round"/>`;
    o += `<g fill="${S.epF}" stroke="${S.epS}" stroke-width="1.5">${d.epulet.map(e => `<polygon points="${pts(e)}"/>`).join('')}</g>`;
    for (const r of d.vasut) o += `<polyline points="${pts(r, 1)}" fill="none" stroke="${S.rail}" stroke-width="${r[0] ? 6 : 4}"${r[0] ? '' : ' stroke-dasharray="14 10"'}/>`;
    // utak: először a szegélyek (alacsonyabb rangúak alul), aztán a kitöltés
    const order = [...d.ut].sort((a, b) => b[0] - a[0]);
    let cas = '', fill = '';
    for (const u of order) {
      const w = UT_W[u[0]] || 10, p = pts(u, 2);
      if (u[0] <= 3) cas += `<polyline${C('c' + u[0])} points="${p}" stroke-width="${w + 4}"/>`;
      fill += `<polyline${C('f' + u[0])} points="${p}" stroke="${S.ut[u[0]]}" stroke-width="${w}"${u[0] === 4 ? ' stroke-dasharray="18 8"' : u[0] === 5 ? ' stroke-dasharray="6 6"' : ''}/>`;
    }
    o += `<g fill="none" stroke="${S.cas}" stroke-linecap="round" stroke-linejoin="round">${cas}</g><g fill="none" stroke-linecap="round" stroke-linejoin="round">${fill}</g>`;
    if (nevek) {
      let defs = '', tx = '';
      d.nev.forEach((n, i) => {
        let a = n.slice(1);
        if (a[0] > a[a.length - 2]) { const r = []; for (let k = a.length - 2; k >= 0; k -= 2) r.push(a[k], a[k + 1]); a = r; }
        defs += `<path id="${pid}${i}" d="${dPath(a)}"/>`;
        tx += `<text${C('t')} font-family="Arial, sans-serif" font-size="17" font-weight="700" fill="${S.nev}" stroke="${S.bg}" stroke-width="5" paint-order="stroke" dy="6"><textPath href="#${pid}${i}" startOffset="50%" text-anchor="middle">${n[0].replace(/[<&]/g, '')}</textPath></text>`;
      });
      o += `<defs>${defs}</defs><g pointer-events="none">${tx}</g>`;
      o += `<g${C('p')} pointer-events="none" font-family="Arial, sans-serif" font-size="15" font-weight="700" fill="${S.poi}" stroke="${S.bg}" stroke-width="4" paint-order="stroke">${d.poi.map(p => `<circle cx="${p[1]}" cy="${p[2]}" r="6" fill="${S.poi}" stroke="#fff" stroke-width="2"/><text x="${p[1] + 10}" y="${p[2] + 5}">${p[0].replace(/[<&]/g, '')}</text>`).join('')}</g>`;
    }
    return { bg: S.bg, svg: o };
  }
  // Távolról nézve is látszódjanak az utak: legalább ennyi képernyőpixel széles legyen (kitöltés)
  const MIN_PX = [3.4, 2.8, 2.2, 1.5, 1.2, 0.9];
  function dynCss(cls, k) {          // k: hány stud egy képernyőpixel
    let c = '';
    UT_W.forEach((w, i) => {
      const f = Math.max(w, k * MIN_PX[i]);
      c += `.${cls}f${i}{stroke-width:${f.toFixed(1)}}`;
      if (i <= 3) c += `.${cls}c${i}{stroke-width:${(f + Math.max(4, k * 1.4)).toFixed(1)}}`;
    });
    c += `.${cls}t{opacity:${k > 2.2 ? 0 : 1}}.${cls}p{opacity:${k > 3 ? 0 : 1}}`;
    return c;
  }

  const LZ_STYLE = {
    lezart: { stroke: '#dc2626', w: 7, dash: '', halo: '#fff' },
    tereles: { stroke: '#ee7203', w: 5, dash: '14 9', halo: '#fff' },
    munka: { stroke: '#eab308', w: 6, dash: '', halo: '#1f2937' },
  };

  /**
   * create(el, { onClick(world, ev), onView(), start: bounds, minimal })
   * → { svg, layer, px(n), fit(bounds, pad), toWorld(clientX, clientY), redraw() }
   */
  async function create(el, opts = {}) {
    el.classList.add('mkmap');
    el.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mezőkovácsháza térképe" preserveAspectRatio="xMidYMid meet"></svg>
      <div class="mkmap-ui"><button type="button" data-z="in" aria-label="Nagyítás">＋</button><button type="button" data-z="out" aria-label="Kicsinyítés">－</button><button type="button" data-z="fit" aria-label="Az egész település">⤢</button></div>
      <div class="mkmap-load">Térkép betöltése…</div>`;
    const svg = el.querySelector('svg');
    const d = await load();
    el.querySelector('.mkmap-load').remove();
    const cls = 'mko' + (++idc) + '_';
    const m = osmSvg(d, 'terkep', { cls });
    svg.innerHTML = `<style></style><rect x="-60000" y="-60000" width="120000" height="120000" fill="${m.bg}"/><g class="base">${m.svg}</g><g class="layer"></g>`;
    const dyn = svg.querySelector('style');
    el.insertAdjacentHTML('beforeend', '<div class="mkmap-attr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></div>');
    const layer = svg.querySelector('.layer');
    let v = { x: 0, y: 0, w: 1, h: 1 }, ready = false;
    const set = nv => {
      v = nv;
      svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
      dyn.textContent = dynCss(cls, Math.max(v.w / (el.clientWidth || 600), v.h / (el.clientHeight || 400)));
      if (ready) setTimeout(() => opts.onView?.());
    };
    const aspect = () => (el.clientWidth || 600) / (el.clientHeight || 400);
    function fit(b, pad = 0.12) {
      let [x0, z0, x1, z1] = b;
      let w = Math.max(80, x1 - x0), h = Math.max(80, z1 - z0);
      w *= 1 + pad * 2; h *= 1 + pad * 2;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      if (w / h > aspect()) h = w / aspect(); else w = h * aspect();
      set({ x: cx - w / 2, y: cz - h / 2, w, h });
    }
    const px = n => n * v.w / (el.clientWidth || 600);
    function toWorld(cx, cy) {
      const r = svg.getBoundingClientRect();
      const sc = Math.max(v.w / r.width, v.h / r.height);          // meet: a nagyobb arány dönt
      const ox = (r.width - v.w / sc) / 2, oy = (r.height - v.h / sc) / 2;
      return [v.x + (cx - r.left - ox) * sc, v.y + (cy - r.top - oy) * sc];
    }
    function zoomAt(f, cx, cy) {
      const [wx, wz] = cx === undefined ? [v.x + v.w / 2, v.y + v.h / 2] : toWorld(cx, cy);
      const nw = Math.min(60000, Math.max(60, v.w * f)), k = nw / v.w;
      set({ x: wx - (wx - v.x) * k, y: wz - (wz - v.y) * k, w: nw, h: v.h * k });
    }
    svg.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.deltaY > 0 ? 1.18 : 1 / 1.18, e.clientX, e.clientY); }, { passive: false });
    const ptrs = new Map();
    let drag = null, moved = 0, pinch = null;
    svg.addEventListener('pointerdown', e => {
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      svg.setPointerCapture(e.pointerId);
      if (ptrs.size === 1) { drag = { x: e.clientX, y: e.clientY, v: { ...v } }; moved = 0; }
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), v: { ...v } }; drag = null; moved = 99; }
    });
    svg.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const f = pinch.d / Math.max(10, Math.hypot(a[0] - b[0], a[1] - b[1]));
        v = { ...pinch.v }; zoomAt(f, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        return;
      }
      if (!drag) return;
      const r = svg.getBoundingClientRect(), sc = Math.max(v.w / r.width, v.h / r.height);
      moved = Math.max(moved, Math.hypot(e.clientX - drag.x, e.clientY - drag.y));
      if (moved > 4) { set({ ...drag.v, x: drag.v.x - (e.clientX - drag.x) * sc, y: drag.v.y - (e.clientY - drag.y) * sc }); el.classList.add('dragging'); }
    });
    const up = e => {
      const wasClick = drag && moved <= 4 && ptrs.size === 1;
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      if (wasClick && opts.onClick) opts.onClick(toWorld(e.clientX, e.clientY), e);
      if (!ptrs.size) { drag = null; el.classList.remove('dragging'); }
    };
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); drag = null; pinch = null; });
    el.querySelector('.mkmap-ui').addEventListener('click', e => {
      const z = e.target.closest('[data-z]')?.dataset.z;
      if (z === 'in') zoomAt(1 / 1.5); else if (z === 'out') zoomAt(1.5); else if (z === 'fit') fit(opts.start || TOWN, 0.02);
    });
    new ResizeObserver(() => { const c = { x: v.x + v.w / 2, y: v.y + v.h / 2 }; const w = v.w; set({ x: c.x - w / 2, y: c.y - w / aspect() / 2, w, h: w / aspect() }); }).observe(el);
    fit(opts.start || TOWN, 0.02);
    ready = true;
    return { svg, layer, px, fit, toWorld, get view() { return v; } };
  }

  // ── Rajzolás segédek ───────────────────────────────────────────────
  const path = pts => 'M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L');
  /** Egy lezárás (geo) SVG-je az aktuális nagyításhoz. */
  function lezarasSvg(geo, px, { kiemelt = false, id = '' } = {}) {
    if (id && geo.alap !== 'osm') return '';         // régi, játéktérképes rögzítés: a valós térképen nem jelenik meg
    let o = `<g data-id="${id}" class="lz${kiemelt ? ' on' : ''}" style="cursor:pointer">`;
    if (geo.terulet?.length > 2) o += `<polygon points="${geo.terulet.map(p => p.join(',')).join(' ')}" fill="rgba(220,38,38,.18)" stroke="#dc2626" stroke-width="${px(2)}" stroke-dasharray="${px(6)} ${px(4)}"/>`;
    for (const l of geo.vonalak || []) {
      const st = LZ_STYLE[l.t] || LZ_STYLE.lezart, w = px(st.w * (kiemelt ? 1.35 : 1));
      o += `<path d="${path(l.p)}" fill="none" stroke="${st.halo}" stroke-width="${w + px(4)}" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>`;
      o += `<path d="${path(l.p)}" fill="none" stroke="${st.stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${st.dash ? `stroke-dasharray="${st.dash.split(' ').map(n => px(+n)).join(' ')}"` : ''}/>`;
      if (l.t === 'lezart') {
        const [a, b] = [l.p[0], l.p[l.p.length - 1]];
        for (const q of [a, b]) o += `<circle cx="${q[0]}" cy="${q[1]}" r="${px(7)}" fill="#fff" stroke="#dc2626" stroke-width="${px(3)}"/><path d="M${q[0] - px(4)} ${q[1]} H${q[0] + px(4)}" stroke="#dc2626" stroke-width="${px(2.4)}"/>`;
      }
    }
    for (const p of geo.pontok || []) {
      const col = /lampa|jelzo/.test(p.t) ? '#1c4f93' : /stop|elsobb/.test(p.t) ? '#eab308' : /bolya|korlat|villog|terelo/.test(p.t) ? '#ee7203' : '#dc2626';
      o += `<circle cx="${p.p[0]}" cy="${p.p[1]}" r="${px(4.5)}" fill="${col}" stroke="#fff" stroke-width="${px(1.6)}"/>`;
    }
    if (!(geo.vonalak?.length) && geo.kozep && !(geo.pontok?.length) && !(geo.terulet?.length > 2)) o += pin(geo.kozep, px, '#dc2626');
    return o + '</g>';
  }
  function pin(p, px, col = '#ee7203', label = '') {
    const s = px(1);
    return `<g transform="translate(${p[0]} ${p[1]}) scale(${s})" pointer-events="none"><path d="M0 0 C-3 -9 -11 -13 -11 -21 A11 11 0 1 1 11 -21 C11 -13 3 -9 0 0Z" fill="${col}" stroke="#fff" stroke-width="2"/><circle cy="-21" r="4.2" fill="#fff"/>${label ? `<text y="-33" text-anchor="middle" font-size="13" font-weight="700" fill="#111" stroke="#fff" stroke-width="3" paint-order="stroke" font-family="Arial">${label}</text>` : ''}</g>`;
  }
  function bounds(points) {
    if (!points.length) return null;
    const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
    return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
  }
  const geoPoints = g => [...(g.vonalak || []).flatMap(l => l.p), ...(g.pontok || []).map(p => p.p), ...(g.terulet || []), ...(g.kozep ? [g.kozep] : [])];

  window.MKTerkep = { create, load, osmSvg, dynCss, lezarasSvg, pin, bounds, geoPoints, LZ_STYLE, TOWN };
})();

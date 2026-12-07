// =====================================================================
//  Mezőkovácsháza térkép – közös, nagyítható SVG térkép (útinfó, bejelentés, munkalap)
//  Koordináták: a játék világkoordinátái (stud), +X jobbra, +Z lefelé (észak felül)
// =====================================================================
(function () {
  let dataP = null;
  const load = () => dataP ||= fetch((window.MK?.BASE || '') + 'assets/data/mezokova-utak.json?v=1').then(r => r.json());
  const TOWN = [-4400, -12800, 5200, 400];
  const COLS = ['#c9cdd2', '#59616b', '#ffffff'];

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
    let s = '';
    for (const p of d.p) {
      let pts = '';
      for (let i = 1; i < p.length; i += 2) pts += p[i] + ',' + p[i + 1] + ' ';
      s += `<polygon points="${pts}" fill="${COLS[p[0]]}"/>`;
    }
    svg.innerHTML = `<rect x="-60000" y="-60000" width="120000" height="120000" fill="#eceee9"/><g class="base">${s}</g><g class="layer"></g>`;
    const layer = svg.querySelector('.layer');
    let v = { x: 0, y: 0, w: 1, h: 1 }, ready = false;
    const set = nv => {
      v = nv;
      svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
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

  window.MKTerkep = { create, lezarasSvg, pin, bounds, geoPoints, LZ_STYLE, TOWN };
})();

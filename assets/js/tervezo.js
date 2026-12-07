/* Forgalomtechnikai tervező – Mezőkovácsházi Mérnökség
 * Koordináták: a térkép világkoordinátái stud (X jobbra, Z lefelé = dél).
 * A terv a kivágás középpontjához viszonyított, elforgatott „tervkoordinátákban” él. */
(async function () {
  const { api, esc, toast } = MK;
  const K = KRESZ;
  const $ = s => document.querySelector(s);
  const cv = $('#cv'), stage = $('#stage'), pal = $('#pal'), props = $('#props'), hint = $('#hint');
  const dlg = $('#dlg');
  const STUD_M = 0.28;          // 1 stud ≈ 0,28 m (Roblox)
  const MAP_COL = ['#e6e8ea', '#cdd0d4', '#ffffff'];
  const uid = () => Math.random().toString(36).slice(2, 10);
  const r1 = v => Math.round(v * 10) / 10;

  function openDialog(title, html, wide = false) {
    $('#dlgTitle').textContent = title;
    $('#dlgBody').innerHTML = html;
    dlg.classList.toggle('wide', wide);
    dlg.showModal();
  }

  // ── Jogosultság ───────────────────────────────────────────────────
  await MK.ready;
  if (!MK.user?.isStaff) {
    document.querySelector('.app').innerHTML = `<div class="gate" style="grid-column:1/-1"><div><h2>Forgalomtechnikai tervező</h2>
      <p>${MK.user ? 'A tervező a supervisoroknak és a vezetőségnek érhető el.' : 'A tervező használatához lépj be a Discord-fiókoddal.'}</p>
      ${MK.user ? '<a class="btn" href="dolgozo.html">Vissza a panelre</a>' : `<a class="btn discord" href="${MK.loginUrl()}">Belépés Discorddal</a>`}</div></div>`;
    document.querySelectorAll('.tbar button, .tbar input, .seg').forEach(b => b.hidden = true);
    return;
  }

  // ── Adatok betöltése ──────────────────────────────────────────────
  let KAT = { tiltott: [], sebessegek: [30, 40, 60], en: { nev: MK.user.username, beosztas: '' } };
  const [osmData] = await Promise.all([
    MKTerkep.load(),
    api('/terv/katalogus').then(k => { KAT = k; }).catch(() => {}),
  ]);
  if (MK.user.isAdmin) $('#bKat').hidden = false;
  // Alaptérképek: 'osm' = a valós Mezőkovácsháza (OpenStreetMap), 'jatek' = a régi, játékból exportált térkép (régi tervekhez)
  const ALAP = { osm: { terv: MKTerkep.osmSvg(osmData, 'terv', { cls: 'tvt_' }).svg, ov: MKTerkep.osmSvg(osmData, 'attekinto', { cls: 'tvo_' }).svg, town: MKTerkep.TOWN } };
  const dynSt = document.head.appendChild(document.createElement('style'));
  const mapSvg = (d, cols) => d.p.map(p => {
    let s = '';
    for (let i = 1; i < p.length; i += 2) s += p[i] + ',' + p[i + 1] + ' ';
    return `<polygon points="${s}" fill="${cols[p[0]]}"/>`;
  }).join('');
  let MAP_SVG, MAP_SVG_OV, TOWN;
  async function useMap(alap) {
    if (alap === 'jatek' && !ALAP.jatek) {
      const d = await fetch('assets/data/mezokova-utak.json?v=1').then(r => r.json());
      ALAP.jatek = { terv: mapSvg(d, MAP_COL), ov: mapSvg(d, ['#9aa1aa', '#4a515b', '#ffffff']), town: [-4400, -12800, 5200, 400] };
    }
    const a = ALAP[alap] || ALAP.osm;
    MAP_SVG = a.terv; MAP_SVG_OV = a.ov; TOWN = a.town;
  }
  await useMap('osm');
  $('#loading').remove();

  // ── Állapot ───────────────────────────────────────────────────────
  const blank = () => ({ v: 1, alap: 'osm', crop: null, jel: 1, items: [], lap: { leiras: '', jegyzetek: '', jovahagyta: 'Hersonic Dániel', jovahagyta_beosztas: 'mérnökségvezető' } });
  let plan = blank();
  let meta = { id: null, number: null };
  let mode = 'map';
  let views = { map: null, plan: null };
  let tool = { kind: 'select' };
  const sels = new Set();          // kijelölt elemek azonosítói
  const selItems = () => plan.items.filter(i => sels.has(i.id));
  const selectOnly = id => { sels.clear(); if (id) sels.add(id); };
  let drag = null;
  let dirty = false;
  const undo = [], redo = [];

  const snapshot = () => JSON.stringify({ crop: plan.crop, jel: plan.jel, items: plan.items });
  function push() { undo.push(snapshot()); if (undo.length > 120) undo.shift(); redo.length = 0; dirty = true; saveDraft(); }
  function restore(s) { const o = JSON.parse(s); plan.crop = o.crop; plan.jel = o.jel; plan.items = o.items; for (const id of [...sels]) if (!plan.items.find(i => i.id === id)) sels.delete(id); render(); renderProps(); }
  function doUndo() { if (!undo.length) return; redo.push(snapshot()); restore(undo.pop()); }
  function doRedo() { if (!redo.length) return; undo.push(snapshot()); restore(redo.pop()); }

  let draftT;
  function saveDraft() {
    clearTimeout(draftT);
    draftT = setTimeout(() => { try { localStorage.setItem('mk_terv_draft', JSON.stringify({ meta, title: $('#pTitle').value, plan })); } catch {} }, 400);
  }

  // ── Koordináták ───────────────────────────────────────────────────
  const rad = d => d * Math.PI / 180;
  const rot = (p, deg) => { const c = Math.cos(rad(deg)), s = Math.sin(rad(deg)); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; };
  function evtPoint(e) {
    const pt = cv.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const q = pt.matrixTransform(cv.getScreenCTM().inverse());
    return [q.x, q.y];
  }
  function setView(v) {
    views[mode] = v;
    cv.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
    const k = v.w / Math.max(1, stage.clientWidth);
    dynSt.textContent = MKTerkep.dynCss('tvo_', k) + MKTerkep.dynCss('tvt_', k);
  }
  function fitView() {
    const r = stage.getBoundingClientRect();
    const ar = r.width / Math.max(r.height, 1);
    let x, y, w, h;
    if (mode === 'map') {
      [x, y] = [TOWN[0], TOWN[1]]; w = TOWN[2] - TOWN[0]; h = TOWN[3] - TOWN[1];
      if (plan.crop) { const c = plan.crop, m = Math.max(c.w, c.h) * 2.4; x = c.cx - m / 2; y = c.cz - m / 2; w = h = m; }
    } else {
      const c = plan.crop; w = c.w * 1.08; h = c.h * 1.08; x = -w / 2; y = -h / 2;
    }
    if (w / h > ar) { const nh = w / ar; y -= (nh - h) / 2; h = nh; } else { const nw = h * ar; x -= (nw - w) / 2; w = nw; }
    setView({ x, y, w, h });
  }
  function zoom(f, at) {
    const v = views[mode];
    const [ax, ay] = at || [v.x + v.w / 2, v.y + v.h / 2];
    const nw = Math.min(Math.max(v.w * f, 20), 60000), k = nw / v.w;
    setView({ x: ax - (ax - v.x) * k, y: ay - (ay - v.y) * k, w: nw, h: v.h * k });
    renderOverlay();
  }

  // ── Méretek ───────────────────────────────────────────────────────
  const J = () => plan.jel || 1;
  const symW = it => (K.byId[it.t]?.meret || 5) * (it.s || 1) * J();
  const kOf = it => symW(it) / 100;

  // ── Kirajzolás ────────────────────────────────────────────────────
  const NOISE = (() => {
    let s = '', seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 260; i++) {
      const g = Math.floor(70 + rnd() * 150);
      s += `<rect x="${(rnd() * 8).toFixed(2)}" y="${(rnd() * 8).toFixed(2)}" width="${(0.18 + rnd() * 0.32).toFixed(2)}" height="${(0.18 + rnd() * 0.32).toFixed(2)}" fill="rgb(${g},${g},${g})"/>`;
    }
    return `<pattern id="mkzaj" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#b8babc"/>${s}</pattern>`;
  })();
  const DEFS = `<defs>${NOISE}<pattern id="krl" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="14" height="14" fill="#fff"/><rect width="7" height="14" fill="${K.colors.RED}"/></pattern></defs>`;

  function polyLen(pts) { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; }
  function alongPolyline(pts, step) {
    const out = [];
    if (pts.length < 2) return out;
    let acc = 0, next = 0;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const L = Math.hypot(x1 - x0, y1 - y0); const a = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
      while (next <= acc + L + 1e-6) {
        const t = L ? (next - acc) / L : 0;
        out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, a]);
        next += step;
      }
      acc += L;
    }
    return out;
  }
  const arrowHead = (x, y, a, s, fill) => `<path d="M${s} 0 L${-s * 0.7} ${s * 0.65} L${-s * 0.7} ${-s * 0.65} Z" fill="${fill}" transform="translate(${r1(x)} ${r1(y)}) rotate(${r1(a)})"/>`;
  const fmtLen = st => (Math.round(st * STUD_M * 10) / 10).toString().replace('.', ',') + ' m';

  function textBox(x, y, lines, size, o = {}) {
    const w = Math.max(...lines.map(l => l.length)) * size * 0.58 + size * 1.2;
    const h = lines.length * size * 1.25 + size * 0.6;
    let s = `<rect x="${r1(x - w / 2)}" y="${r1(y - h / 2)}" width="${r1(w)}" height="${r1(h)}" rx="${o.rx ?? 0}" fill="#fff" stroke="${o.stroke || K.colors.INK}" stroke-width="${o.sw || size * 0.12}"/>`;
    lines.forEach((l, i) => { s += K.txt(r1(x), r1(y - h / 2 + size * 0.3 + size * 1.25 * (i + 0.8)), l, size); });
    return { s, w, h };
  }

  function lineItemSVG(it, c) {
    const pts = it.pts || [];
    if (pts.length < 2 && c.tipus !== 'tavolsag') return '';
    const j = J(), d = 'M' + pts.map(p => r1(p[0]) + ' ' + r1(p[1])).join(' L');
    const st = c.stilus;
    let s = '';
    if (c.tipus === 'sor') {
      const el = K.byId[c.elem];
      const step = (it.p?.lepes || c.lepes);
      const pos = alongPolyline(pts, step);
      const k = el.meret * (it.s || 1) * j / 100;
      pos.forEach(([x, y, a], i) => {
        if (c.elem === 'korlat') {
          s += `<g transform="translate(${r1(x)} ${r1(y)}) rotate(${r1(a + 90)}) scale(${k})">${K.symbol('korlat')}</g>`;
          if (i % 2 === 0 || i === pos.length - 1) {
            const kk = K.byId.villogo.meret * j / 100;
            s += `<g transform="translate(${r1(x)} ${r1(y)}) scale(${kk})">${K.symbol('villogo')}</g>`;
          }
        } else s += `<g transform="translate(${r1(x)} ${r1(y)}) scale(${k})">${K.symbol(c.elem)}</g>`;
      });
      return s;
    }
    if (st === 'piros_pont') return `<path d="${d}" fill="none" stroke="#e3262e" stroke-width="${1.1 * j}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="0 ${2.4 * j}"/>`;
    if (st === 'felezo') return `<path d="${d}" fill="none" stroke="#fff" stroke-width="0.6" stroke-dasharray="4 4"/>`;
    if (st === 'zaro') return `<path d="${d}" fill="none" stroke="#fff" stroke-width="${it.p?.vastag || 0.8}"/>`;
    if (st === 'terelo' || st === 'egyirany') {
      const col = st === 'terelo' ? '#f28c18' : '#111';
      s = `<path d="${d}" fill="none" stroke="${col}" stroke-width="${(st === 'terelo' ? 1.5 : 1.2) * j}" stroke-linejoin="round" ${st === 'terelo' ? `stroke-dasharray="${4 * j} ${1.8 * j}"` : ''}/>`;
      if (st === 'terelo') for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        if (Math.hypot(x1 - x0, y1 - y0) < 6 * j) continue;
        s += arrowHead((x0 + x1) / 2, (y0 + y1) / 2, Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI, 2.4 * j, col);
      }
      const [xa, ya] = pts[pts.length - 2], [xb, yb] = pts[pts.length - 1];
      s += arrowHead(xb, yb, Math.atan2(yb - ya, xb - xa) * 180 / Math.PI, 2.6 * j, col);
      return s;
    }
    if (st === 'meret') {
      const [a, b] = pts, ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      const tk = 1.4 * j;
      const tick = p => `<path d="M${-tk} ${tk} L${tk} ${-tk}" stroke="${K.colors.INK}" stroke-width="${0.3 * j}" transform="translate(${r1(p[0])} ${r1(p[1])}) rotate(${r1(ang)})"/>`;
      const lab = it.p?.text || fmtLen(Math.hypot(b[0] - a[0], b[1] - a[1]));
      let ta = ang; if (ta > 90 || ta < -90) ta += 180;
      return `<path d="${d}" stroke="${K.colors.INK}" stroke-width="${0.22 * j}" fill="none"/>${tick(a)}${tick(b)}` +
        `<g transform="translate(${r1((a[0] + b[0]) / 2)} ${r1((a[1] + b[1]) / 2)}) rotate(${r1(ta)})">${K.txt(0, -0.9 * j, lab, 2.6 * j)}</g>`;
    }
    return '';
  }

  function itemSVG(it, opt = {}) {
    const c = K.byId[it.t];
    if (!c) return '';
    const j = J();
    let s = '';
    if (c.tipus === 'teglalap') {
      s = `<g transform="translate(${r1(it.x)} ${r1(it.y)}) rotate(${r1(it.r || 0)})"><rect x="${r1(-it.w / 2)}" y="${r1(-it.h / 2)}" width="${r1(it.w)}" height="${r1(it.h)}" fill="url(#mkzaj)" stroke="#55595e" stroke-width="${0.25 * j}"/>` +
        (it.p?.text ? `<g transform="rotate(${it.h > it.w * 1.4 ? -90 : 0})">` + K.txt(0, 1.1 * j, it.p.text, Math.min(3 * j, Math.min(it.w, it.h) * 0.6), { extra: ` paint-order="stroke" stroke="#fff" stroke-width="${0.9 * j}"` }) + '</g>' : '') + '</g>';
    } else if (c.tipus === 'vonal' || c.tipus === 'sor') {
      s = lineItemSVG(it, c);
      if (!opt.export && it.pts?.length > 1) s += `<path d="M${it.pts.map(p => p.join(' ')).join(' L')}" fill="none" stroke="transparent" stroke-width="${3 * j}"/>`;
    } else if (c.tipus === 'tavolsag') {
      const [a, b] = it.pts;
      const tb = textBox(a[0], a[1], [it.p?.text || '50 m'], 2.8 * j, { sw: 0.35 * j });
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      const ex = a[0] + dx / L * Math.min(tb.w / 2, L), ey = a[1] + dy / L * Math.min(tb.h / 2, L);
      const nx = -dy / L, ny = dx / L;
      s = `<line x1="${r1(ex)}" y1="${r1(ey)}" x2="${r1(b[0])}" y2="${r1(b[1])}" stroke="${K.colors.INK}" stroke-width="${0.2 * j}"/>` +
        `<line x1="${r1(b[0] - nx * 1.2 * j)}" y1="${r1(b[1] - ny * 1.2 * j)}" x2="${r1(b[0] + nx * 1.2 * j)}" y2="${r1(b[1] + ny * 1.2 * j)}" stroke="${K.colors.INK}" stroke-width="${0.45 * j}"/>` + tb.s;
    } else if (c.tipus === 'szoveg') {
      const [a, b] = it.pts;
      const lines = String(it.p?.text || (c.stilus === 'buborek' ? 'Biztonsági\nzóna' : 'Felirat')).split('\n');
      const size = (it.p?.meret || 2.6) * j;
      if (c.stilus === 'buborek') {
        const tb = textBox(a[0], a[1], lines, size, { rx: size * 0.5, stroke: '#d7141a', sw: 0.3 * j });
        s = (b ? `<line x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}" stroke="#d7141a" stroke-width="${0.25 * j}"/>` : '') + tb.s;
      } else {
        s = `<g transform="translate(${r1(a[0])} ${r1(a[1])}) rotate(${r1(it.r || 0)})">` + lines.map((l, i) => K.txt(0, size * (i + 0.35), l, size, { extra: ` paint-order="stroke" stroke="#fff" stroke-width="${size * 0.25}"` })).join('') + '</g>';
      }
    } else {
      const k = kOf(it);
      if (it.foot && K.isTabla(c)) s += leaderSVG(it);
      s += `<g transform="translate(${r1(it.x)} ${r1(it.y)}) rotate(${r1(it.r || 0)}) scale(${k.toFixed(4)})">${K.symbol(it.t, it.p || {})}</g>`;
    }
    return `<g data-id="${it.id}">${s}</g>`;
  }

  function signBottom(it) {
    const c = K.byId[it.t], k = kOf(it);
    const hh = (it.p?.plate ? 90 : (c.h || 100) / 2) * k;
    const [dx, dy] = rot([0, hh], it.r || 0);
    return [it.x + dx, it.y + dy];
  }
  function leaderSVG(it) {
    const j = J();
    const A = signBottom(it), B = it.foot;
    const my = (A[1] + B[1]) / 2, z = Math.min(Math.abs(B[1] - A[1]) / 4, 1.2 * j);
    const sg = B[1] >= A[1] ? 1 : -1;
    const d = `M${r1(A[0])} ${r1(A[1])} L${r1(A[0])} ${r1(my - z * sg)} L${r1(B[0])} ${r1(my + z * sg)} L${r1(B[0])} ${r1(B[1])}`;
    return `<path d="${d}" fill="none" stroke="${K.colors.INK}" stroke-width="${0.22 * j}"/><line x1="${r1(B[0] - 1.3 * j)}" y1="${r1(B[1])}" x2="${r1(B[0] + 1.3 * j)}" y2="${r1(B[1])}" stroke="${K.colors.INK}" stroke-width="${0.45 * j}"/>`;
  }

  function mapGroup() {
    return `<g id="mapg">${MAP_SVG}</g>`;
  }

  // a kirajzolt réteg elemei
  let gMap, gItems, gOver, gFrame;
  function render() {
    if (mode === 'map') {
      cv.innerHTML = DEFS + `<rect x="-60000" y="-60000" width="120000" height="120000" fill="#f3f4f1"/>` + `<g id="mapg">${MAP_SVG_OV}</g>` + '<g id="over"></g>';
    } else {
      const c = plan.crop;
      cv.innerHTML = DEFS + `<rect x="-60000" y="-60000" width="120000" height="120000" fill="#fff"/>` +
        `<g transform="rotate(${-c.rot}) translate(${-c.cx} ${-c.cz})">${mapGroup()}</g>` +
        `<g id="items"></g>` +
        `<path id="frameMask" fill="rgba(250,251,251,.78)" fill-rule="evenodd" d="M-60000 -60000 H60000 V60000 H-60000 Z M${-c.w / 2} ${-c.h / 2} V${c.h / 2} H${c.w / 2} V${-c.h / 2} Z" pointer-events="none"/>` +
        `<rect x="${-c.w / 2}" y="${-c.h / 2}" width="${c.w}" height="${c.h}" fill="none" stroke="#1c4f93" stroke-width="${0.35 * J()}" stroke-dasharray="${2 * J()} ${1.2 * J()}" pointer-events="none"/>` +
        '<g id="over"></g>';
    }
    gItems = cv.querySelector('#items'); gOver = cv.querySelector('#over');
    renderItems();
    if (!views[mode]) fitView(); else setView(views[mode]);
    renderOverlay();
  }
  function renderItems() {
    if (!gItems) return;
    gItems.innerHTML = plan.items.map(it => itemSVG(it)).join('');
  }

  // ── Kijelölés, fogantyúk ──────────────────────────────────────────
  const curItem = () => sels.size === 1 ? plan.items.find(i => sels.has(i.id)) : null;
  function handle(x, y, kind, extra = '') {
    const v = views[mode], s = v.w / stage.clientWidth;      // képernyő-pixelben állandó méret
    const r = 6 * s;
    return kind === 'rot'
      ? `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="#ee7203" stroke-width="${2 * s}" data-h="rot" ${extra}/>`
      : `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" fill="${kind === 'foot' ? '#1c4f93' : '#fff'}" stroke="#ee7203" stroke-width="${2 * s}" data-h="${kind}" ${extra}/>`;
  }
  function renderOverlay() {
    if (!gOver || !views[mode]) return;
    const v = views[mode], s = v.w / stage.clientWidth;
    let o = '';
    if (mode === 'map') {
      if (plan.crop) {
        const c = plan.crop;
        const cs = [[-c.w / 2, -c.h / 2], [c.w / 2, -c.h / 2], [c.w / 2, c.h / 2], [-c.w / 2, c.h / 2]].map(p => { const q = rot(p, c.rot); return [c.cx + q[0], c.cz + q[1]]; });
        o += `<polygon points="${cs.map(p => p.join(',')).join(' ')}" fill="rgba(238,114,3,.12)" stroke="#ee7203" stroke-width="${2.5 * s}" data-crop="1" style="cursor:move"/>`;
        const top = rot([0, -c.h / 2 - 14 * s], c.rot);
        o += `<path d="M${c.cx + top[0]} ${c.cz + top[1]} l0 0" />` + `<g transform="translate(${c.cx + top[0]} ${c.cz + top[1]}) rotate(${c.rot})"><path d="M0 ${-8 * s} L${6 * s} ${4 * s} L${-6 * s} ${4 * s}Z" fill="#ee7203"/></g>`;
      }
      if (drag?.kind === 'newcrop') {
        const [a, b] = [drag.a, drag.b];
        o += `<rect x="${Math.min(a[0], b[0])}" y="${Math.min(a[1], b[1])}" width="${Math.abs(b[0] - a[0])}" height="${Math.abs(b[1] - a[1])}" fill="rgba(28,79,147,.12)" stroke="#1c4f93" stroke-width="${2 * s}" stroke-dasharray="${8 * s} ${5 * s}"/>`;
      }
      gOver.innerHTML = o;
      return;
    }
    // folyamatban lévő vonalas rajzolás előnézete
    if (tool.kind === 'line' && tool.pts.length) {
      const c = K.byId[tool.id];
      const pts = tool.cursor ? [...tool.pts, tool.cursor] : tool.pts;
      o += `<g opacity=".75" pointer-events="none">${itemSVG({ id: 'preview', t: tool.id, pts, p: { ...(tool.p || {}) } }, { export: true })}</g>`;
      o += tool.pts.map(p => handle(p[0], p[1], 'pt', 'pointer-events="none"')).join('');
      if (c.tipus === 'sor') o += K.txt(pts[pts.length - 1][0], pts[pts.length - 1][1] - 14 * s, `${alongPolyline(pts, c.lepes).length} db`, 13 * s);
    }
    if (tool.kind === 'place' && tool.cursor) {
      const t = { id: 'ghost', t: tool.id, x: tool.cursor[0], y: tool.cursor[1], r: tool.r || 0, s: tool.s || lastSize[tool.id] || 1, p: tool.p || {} };
      o += `<g opacity=".55" pointer-events="none">${itemSVG(t, { export: true })}</g>`;
    }
    if (tool.kind === 'rect' && drag?.kind === 'newrect') {
      const [a, b] = [drag.a, drag.b];
      o += `<rect x="${Math.min(a[0], b[0])}" y="${Math.min(a[1], b[1])}" width="${Math.abs(b[0] - a[0])}" height="${Math.abs(b[1] - a[1])}" fill="url(#mkzaj)" opacity=".7" stroke="#55595e"/>`;
    }
    if (drag?.kind === 'box') {
      const [a, b] = [drag.a, drag.b];
      o += `<rect x="${Math.min(a[0], b[0])}" y="${Math.min(a[1], b[1])}" width="${Math.abs(b[0] - a[0])}" height="${Math.abs(b[1] - a[1])}" fill="rgba(238,114,3,.08)" stroke="#ee7203" stroke-width="${1.5 * s}" stroke-dasharray="${6 * s} ${4 * s}" pointer-events="none"/>`;
    }
    if (sels.size > 1) {
      for (const m of selItems()) {
        if (m.x !== undefined) {
          const bb = bbox(m);
          const cs = [[-bb.w / 2, -bb.h / 2], [bb.w / 2, -bb.h / 2], [bb.w / 2, bb.h / 2], [-bb.w / 2, bb.h / 2]].map(p => { const q = rot(p, m.r || 0); return [m.x + q[0], m.y + q[1]]; });
          o += `<polygon points="${cs.map(p => p.join(',')).join(' ')}" fill="rgba(238,114,3,.08)" stroke="#ee7203" stroke-width="${1.5 * s}" stroke-dasharray="${5 * s} ${4 * s}" pointer-events="none"/>`;
        } else if (m.pts?.length) {
          o += `<path d="M${m.pts.map(p => p.join(' ')).join(' L')}" fill="none" stroke="#ee7203" stroke-opacity=".55" stroke-width="${7 * s}" stroke-linejoin="round" stroke-linecap="round" pointer-events="none"/>`;
        }
      }
    }
    const it = curItem();
    if (it) {
      const c = K.byId[it.t];
      if (it.pts && c.tipus !== 'teglalap') {
        o += it.pts.map((p, i) => handle(p[0], p[1], 'pt', `data-i="${i}"`)).join('');
      } else {
        const bb = bbox(it);
        const cs = [[-bb.w / 2, -bb.h / 2], [bb.w / 2, -bb.h / 2], [bb.w / 2, bb.h / 2], [-bb.w / 2, bb.h / 2]].map(p => { const q = rot(p, it.r || 0); return [it.x + q[0], it.y + q[1]]; });
        o += `<polygon points="${cs.map(p => p.join(',')).join(' ')}" fill="none" stroke="#ee7203" stroke-width="${1.5 * s}" stroke-dasharray="${5 * s} ${4 * s}" pointer-events="none"/>`;
        const rh = rot([0, -bb.h / 2 - 22 * s], it.r || 0);
        o += `<line x1="${it.x}" y1="${it.y}" x2="${it.x + rh[0]}" y2="${it.y + rh[1]}" stroke="#ee7203" stroke-width="${1.2 * s}" pointer-events="none"/>` + handle(it.x + rh[0], it.y + rh[1], 'rot');
        if (c.tipus === 'teglalap') o += handle(cs[2][0], cs[2][1], 'size');
        else o += handle(cs[2][0], cs[2][1], 'scale', 'style="cursor:nwse-resize"');
        if (it.foot) o += handle(it.foot[0], it.foot[1], 'foot');
      }
    }
    gOver.innerHTML = o;
  }
  function bbox(it) {
    const c = K.byId[it.t];
    if (c.tipus === 'teglalap') return { w: it.w, h: it.h };
    const k = kOf(it);
    const extra = it.p?.plate && K.isTabla(c) ? 70 : 0;
    return { w: (c.w || 100) * k, h: ((c.h || 100) + extra) * k };
  }

  // ── Bemenet: egér / érintés ───────────────────────────────────────
  let spaceDown = false;
  cv.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.18 : 1 / 1.18, evtPoint(e)); }, { passive: false });

  cv.addEventListener('pointerdown', e => {
    const P = evtPoint(e);
    cv.setPointerCapture(e.pointerId);
    if (e.button === 1 || e.button === 2 || spaceDown) { drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, v: { ...views[mode] } }; return; }
    if (mode === 'map') {
      if (tool.kind === 'crop') { drag = { kind: 'newcrop', a: P, b: P }; return; }
      if (e.target.closest('[data-crop]')) { push(); drag = { kind: 'movecrop', a: P, c0: { ...plan.crop } }; return; }
      drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, v: { ...views[mode] } };
      return;
    }
    if (tool.kind === 'place') {
      push();
      const c = K.byId[tool.id];
      const it = { id: uid(), t: tool.id, x: r1(P[0]), y: r1(P[1]), r: tool.r || 0, s: tool.s || lastSize[tool.id] || 1, p: { ...(tool.p || {}) } };
      if (tool.id === 'sebesseg' && !it.p.num) it.p.num = KAT.sebessegek[0];
      if (c.param === 'var' && !it.p.var) it.p.var = Object.keys(c.valtozatok)[0];
      plan.items.push(it);
      selectOnly(it.id);
      if (!e.shiftKey && K.isTabla(c) === false && c.kat !== 'eszkoz') setTool({ kind: 'select' });
      renderItems(); renderOverlay(); renderProps();
      return;
    }
    if (tool.kind === 'line') {
      const c = K.byId[tool.id];
      tool.pts.push([r1(P[0]), r1(P[1])]);
      const need = c.ketpont || c.tipus === 'tavolsag' || (c.tipus === 'szoveg' && c.stilus === 'buborek') ? 2 : (c.tipus === 'szoveg' ? 1 : 0);
      if (need && tool.pts.length >= need) finishLine();
      renderOverlay();
      return;
    }
    if (tool.kind === 'rect') { drag = { kind: 'newrect', a: P, b: P }; return; }
    // kijelölő eszköz
    const h = e.target.closest('[data-h]');
    const it = curItem();
    if (h && it) {
      push();
      drag = { kind: h.dataset.h, i: +h.dataset.i, a: P, it0: JSON.parse(JSON.stringify(it)) };
      return;
    }
    const g = e.target.closest('[data-id]');
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (g) {
      const id = g.dataset.id;
      if (add) {                                     // Shift/Ctrl + kattintás: hozzáad / elvesz
        if (sels.has(id)) sels.delete(id); else sels.add(id);
        renderOverlay(); renderProps();
        if (!sels.has(id)) return;
      } else if (!sels.has(id)) selectOnly(id);
      push();
      drag = { kind: 'move', a: P, it0s: selItems().map(i => JSON.parse(JSON.stringify(i))), moved: false };
      renderOverlay(); renderProps();
      return;
    }
    if (add) { drag = { kind: 'box', a: P, b: P, keep: true }; return; }   // Shift + húzás: keretes kijelölés
    if (sels.size) { sels.clear(); renderOverlay(); renderProps(); }
    drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, v: { ...views[mode] } };
  });

  cv.addEventListener('pointermove', e => {
    const P = evtPoint(e);
    if (!drag) {
      if (tool.kind === 'place' || tool.kind === 'line') { tool.cursor = P; renderOverlay(); }
      return;
    }
    const v = views[mode];
    if (drag.kind === 'pan') {
      const s = drag.v.w / stage.clientWidth;
      setView({ ...drag.v, x: drag.v.x - (e.clientX - drag.sx) * s, y: drag.v.y - (e.clientY - drag.sy) * s });
      renderOverlay();
      return;
    }
    if (drag.kind === 'newcrop' || drag.kind === 'newrect' || drag.kind === 'box') { drag.b = P; renderOverlay(); return; }
    if (drag.kind === 'move') {
      drag.moved = true;
      const dx = P[0] - drag.a[0], dy = P[1] - drag.a[1];
      for (const d0 of drag.it0s) {
        const it = plan.items.find(i => i.id === d0.id); if (!it) continue;
        if (it.pts) it.pts = d0.pts.map(p => [r1(p[0] + dx), r1(p[1] + dy)]);
        if (it.x !== undefined) { it.x = r1(d0.x + dx); it.y = r1(d0.y + dy); }
        if (it.foot) it.foot = [r1(d0.foot[0] + dx), r1(d0.foot[1] + dy)];
        const g = gItems.querySelector(`[data-id="${it.id}"]`);
        if (g) g.outerHTML = itemSVG(it);
      }
      renderOverlay();
      return;
    }
    if (drag.kind === 'movecrop') { plan.crop.cx = r1(drag.c0.cx + P[0] - drag.a[0]); plan.crop.cz = r1(drag.c0.cz + P[1] - drag.a[1]); renderOverlay(); renderProps(); return; }
    const it = curItem(); if (!it) return;
    const d0 = drag.it0, dx = P[0] - drag.a[0], dy = P[1] - drag.a[1];
    if (drag.kind === 'rot') {
      let a = Math.atan2(P[1] - it.y, P[0] - it.x) * 180 / Math.PI + 90;
      if (e.shiftKey) a = Math.round(a / 90) * 90; else if (!e.altKey) a = Math.round(a / 15) * 15;
      it.r = ((Math.round(a) % 360) + 360) % 360;
    } else if (drag.kind === 'foot') {
      it.foot = [r1(P[0]), r1(P[1])];
    } else if (drag.kind === 'pt') {
      it.pts[drag.i] = [r1(P[0]), r1(P[1])];
    } else if (drag.kind === 'scale') {
      const d1 = Math.hypot(drag.a[0] - d0.x, drag.a[1] - d0.y) || 1, d2 = Math.hypot(P[0] - d0.x, P[1] - d0.y);
      it.s = clampS((d0.s || 1) * d2 / d1); lastSize[it.t] = it.s;
    } else if (drag.kind === 'size') {
      const q = rot([P[0] - it.x, P[1] - it.y], -(it.r || 0));
      it.w = r1(Math.max(2, Math.abs(q[0]) * 2)); it.h = r1(Math.max(2, Math.abs(q[1]) * 2));
    }
    const g = gItems.querySelector(`[data-id="${it.id}"]`);
    if (g) g.outerHTML = itemSVG(it);
    renderOverlay();
  });

  cv.addEventListener('pointerup', e => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.kind === 'newcrop') {
      const [a, b] = [d.a, d.b];
      const w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]);
      if (w > 20 && h > 20) {
        push();
        plan.crop = { cx: r1((a[0] + b[0]) / 2), cz: r1((a[1] + b[1]) / 2), w: r1(w), h: r1(h), rot: plan.crop?.rot || 0 };
        if (!plan.items.length) plan.jel = Math.max(0.5, Math.round(Math.max(w, h) / 220 * 10) / 10);
        views.plan = null;
        setTool({ kind: 'select' });
        toast('Kivágás kész. Állítsd be az elforgatást, majd kattints a Tervezés gombra.');
      }
      renderOverlay(); renderProps();
      return;
    }
    if (d.kind === 'box') {
      const [x0, x1] = [Math.min(d.a[0], d.b[0]), Math.max(d.a[0], d.b[0])], [y0, y1] = [Math.min(d.a[1], d.b[1]), Math.max(d.a[1], d.b[1])];
      for (const it of plan.items) {
        const [cx, cy] = anchor(it);
        if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) sels.add(it.id);
      }
      renderOverlay(); renderProps();
      return;
    }
    if (d.kind === 'newrect') {
      const [a, b] = [d.a, d.b];
      const w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]);
      if (w > 1 && h > 1) {
        push();
        const it = { id: uid(), t: tool.id, x: r1((a[0] + b[0]) / 2), y: r1((a[1] + b[1]) / 2), w: r1(w), h: r1(h), r: 0, p: { text: 'MUNKATERÜLET' } };
        plan.items.push(it); selectOnly(it.id);
        setTool({ kind: 'select' });
        renderItems();
      }
      renderOverlay(); renderProps();
      return;
    }
    if (d.kind === 'move' && !d.moved) undo.pop();
    if (['move', 'rot', 'foot', 'pt', 'size', 'scale'].includes(d.kind)) { renderProps(); saveDraft(); }
  });
  cv.addEventListener('dblclick', e => { if (tool.kind === 'line') { finishLine(); } });
  cv.addEventListener('contextmenu', e => { e.preventDefault(); if (tool.kind === 'line' && tool.pts.length > 1) finishLine(); else if (tool.kind !== 'select') setTool({ kind: 'select' }); });

  function finishLine() {
    const c = K.byId[tool.id];
    const pts = dedupe(tool.pts);
    const min = c.tipus === 'szoveg' && c.stilus === 'sima' ? 1 : 2;
    if (pts.length >= min) {
      push();
      const it = { id: uid(), t: tool.id, pts, p: {}, s: lastSize[tool.id] || 1 };
      if (c.tipus === 'tavolsag') it.p.text = '50 m';
      if (c.tipus === 'szoveg') it.p.text = c.stilus === 'buborek' ? 'Biztonsági\nzóna' : 'Felirat';
      plan.items.push(it);
      selectOnly(it.id);
      renderItems();
    }
    setTool({ kind: 'select' });
    renderProps();
  }
  const dedupe = pts => pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.3);

  // ── Billentyűzet ──────────────────────────────────────────────────
  document.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, select') || dlg.open) return;
    const it = curItem(), many = selItems();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && mode === 'plan') { e.preventDefault(); plan.items.forEach(i => sels.add(i.id)); renderOverlay(); renderProps(); return; }
    if (e.key === ' ') { spaceDown = true; stage.classList.add('pan'); e.preventDefault(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && many.length) { e.preventDefault(); duplicate(); return; }
    if (e.key === 'Escape') { if (tool.kind === 'line' && tool.pts.length > 1) finishLine(); else setTool({ kind: 'select' }); sels.clear(); renderOverlay(); renderProps(); return; }
    if (e.key === 'Enter' && tool.kind === 'line') { finishLine(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && many.length) { e.preventDefault(); removeSel(); return; }
    if ((e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') && !e.ctrlKey && !e.metaKey) {
      const f = e.key === '+' || e.key === '=' ? 1.1 : 1 / 1.1;
      if (tool.kind === 'place') { tool.s = clampS((tool.s || lastSize[tool.id] || 1) * f); renderOverlay(); return; }
      if (many.length) { scaleAll(many, f); renderProps(); }
      return;
    }
    if (e.key.toLowerCase() === 'r') {
      if (tool.kind === 'place') { tool.r = ((tool.r || 0) + (e.shiftKey ? 90 : 15)) % 360; renderOverlay(); return; }
      if (many.length) { rotateEach(many, e.shiftKey ? 90 : 15); renderProps(); }
      return;
    }
    if (many.length && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const st = (e.shiftKey ? 5 : 0.5);
      const d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
      push();
      for (const it2 of many) {
        if (it2.pts) it2.pts = it2.pts.map(p => [r1(p[0] + d[0]), r1(p[1] + d[1])]);
        if (it2.x !== undefined) { it2.x = r1(it2.x + d[0]); it2.y = r1(it2.y + d[1]); }
        if (it2.foot) it2.foot = [r1(it2.foot[0] + d[0]), r1(it2.foot[1] + d[1])];
      }
      renderItems(); renderOverlay();
    }
  });
  document.addEventListener('keyup', e => { if (e.key === ' ') { spaceDown = false; stage.classList.remove('pan'); } });

  function removeSel() { if (!sels.size) return; push(); plan.items = plan.items.filter(i => !sels.has(i.id)); sels.clear(); renderItems(); renderOverlay(); renderProps(); }
  function duplicate() {
    const list = selItems(); if (!list.length) return;
    push();
    const off = 3 * J();
    sels.clear();
    for (const it of list) {
      const n = JSON.parse(JSON.stringify(it)); n.id = uid();
      if (n.pts) n.pts = n.pts.map(p => [p[0] + off, p[1] + off]);
      if (n.x !== undefined) { n.x += off; n.y += off; }
      if (n.foot) n.foot = [n.foot[0] + off, n.foot[1] + off];
      plan.items.push(n); sels.add(n.id);
    }
    renderItems(); renderOverlay(); renderProps();
  }
  /** Egy elem „helye” (keretes kijelöléshez). */
  function anchor(it) {
    if (it.x !== undefined) return [it.x, it.y];
    const pts = it.pts || [[0, 0]];
    return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
  }
  const scalable = it => K.byId[it.t] && K.byId[it.t].tipus !== 'teglalap' && (it.x !== undefined || K.byId[it.t].tipus === 'sor');
  function scaleAll(list, f, abs = false, history = true) {
    if (history) push();
    for (const it of list) if (scalable(it)) { it.s = clampS(abs ? f : (it.s || 1) * f); lastSize[it.t] = it.s; }
    renderItems(); renderOverlay(); saveDraft();
  }
  function rotateEach(list, d) {
    push();
    for (const it of list) if (it.x !== undefined) it.r = (((it.r || 0) + d) % 360 + 360) % 360;
    renderItems(); renderOverlay(); saveDraft();
  }
  /** Az összes olyan típusú elem kijelölése, mint ami most ki van jelölve. */
  function selectSameType() {
    const types = new Set(selItems().map(i => i.t));
    plan.items.forEach(i => { if (types.has(i.t)) sels.add(i.id); });
    renderOverlay(); renderProps();
  }

  // ── Eszközválasztás ───────────────────────────────────────────────
  const HINTS = {
    select: 'Kattints egy elemre · Shift/Ctrl + kattintás vagy Shift + húzás: több elem · a sarokban lévő négyzettel méretezel · üres helyen húzva a nézetet mozgatod',
    place: 'Kattints a lerakáshoz (több is lerakható egymás után) · R: forgatás · + / −: méret · Esc vagy jobb klikk: kész',
    line: 'Kattints a pontokhoz · dupla kattintás, Enter vagy jobb klikk: kész · Esc: megszakítás',
    rect: 'Húzd ki a munkaterület téglalapját',
    crop: 'Húzd ki a tervezni kívánt utcarészt (kivágás)',
    map: 'Húzással mozgatod a térképet, görgővel nagyítasz · a narancs keretet húzva a kivágás helyét állítod',
  };
  function setTool(t) {
    tool = t;
    if (t.kind === 'line') t.pts = [];
    stage.classList.toggle('placing', ['place', 'line', 'rect', 'crop'].includes(t.kind));
    pal.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', String(t.id === b.dataset.tool && t.kind !== 'select')));
    hint.hidden = false;
    hint.textContent = mode === 'map' && t.kind !== 'crop' ? HINTS.map : HINTS[t.kind];
    renderOverlay();
  }

  // ── Elemtár (bal oldal) ───────────────────────────────────────────
  function miniSVG(c) {
    if (c.draw) return `<svg viewBox="-62 -62 124 124">${K.symbol(c.id, c.id === 'sebesseg' ? { num: KAT.sebessegek[0] } : (c.param === 'var' ? { var: Object.keys(c.valtozatok)[0] } : {}))}</svg>`;
    const j = 1;
    const sample = { vonal: { piros_pont: `<path d="M4 10 H58" stroke="#e3262e" stroke-width="4" stroke-linecap="round" stroke-dasharray="0 8"/>`, felezo: `<rect width="62" height="20" fill="#cdd0d4"/><path d="M2 10 H60" stroke="#fff" stroke-width="2.5" stroke-dasharray="8 6"/>`, zaro: `<rect width="62" height="20" fill="#cdd0d4"/><path d="M2 10 H60" stroke="#fff" stroke-width="3"/>`, terelo: `<path d="M4 10 H50" stroke="#f28c18" stroke-width="4" stroke-dasharray="9 4"/><path d="M60 10 L48 4 V16Z" fill="#f28c18"/>`, egyirany: `<path d="M4 10 H50" stroke="#111" stroke-width="3.5"/><path d="M60 10 L48 4 V16Z" fill="#111"/>`, meret: `<path d="M6 12 H56" stroke="#111" stroke-width="1.2"/><path d="M3 15 L9 9 M53 15 L59 9" stroke="#111" stroke-width="1.5"/><text x="31" y="9" font-size="7" font-family="Arial" font-weight="700" text-anchor="middle">10 m</text>` } };
    let s = '';
    if (c.tipus === 'teglalap') s = `<rect x="6" y="3" width="50" height="14" fill="url(#pmz)" stroke="#55595e"/>`;
    else if (c.tipus === 'sor') s = [10, 31, 52].map(x => `<g transform="translate(${x} 10) scale(${c.elem === 'korlat' ? 0.12 : 0.13}) ${c.elem === 'korlat' ? 'rotate(90)' : ''}">${K.symbol(c.elem)}</g>`).join('');
    else if (c.tipus === 'vonal') s = sample.vonal[c.stilus];
    else if (c.tipus === 'tavolsag') s = `<rect x="4" y="4" width="26" height="12" fill="#fff" stroke="#111" stroke-width="1.2"/><text x="17" y="13" font-size="7.5" font-family="Arial" font-weight="700" text-anchor="middle">50 m</text><path d="M30 10 H58 M58 5 V15" stroke="#111" stroke-width="1.2"/>`;
    else if (c.tipus === 'szoveg') s = c.stilus === 'buborek' ? `<rect x="10" y="3" width="44" height="14" rx="4" fill="#fff" stroke="#d7141a" stroke-width="1.4"/><text x="32" y="13" font-size="7" font-family="Arial" font-weight="700" text-anchor="middle">Megjegyzés</text>` : `<text x="31" y="14" font-size="11" font-family="Arial" font-weight="700" text-anchor="middle">Aa</text>`;
    return `<svg viewBox="0 0 62 20"><defs><pattern id="pmz" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#b8babc"/><rect width="1" height="1" fill="#666"/><rect x="2" y="2" width="1" height="1" fill="#eee"/></pattern></defs>${s}</svg>`;
  }
  function renderPalette(q = '') {
    const avail = K.C.filter(c => !KAT.tiltott.includes(c.id) && (!q || c.nev.toLowerCase().includes(q.toLowerCase())));
    let h = `<div class="pal-search"><input type="search" id="palQ" placeholder="Keresés a táblák között…" value="${esc(q)}" aria-label="Keresés"></div>`;
    for (const [kat, nev] of Object.entries(K.KAT)) {
      const list = avail.filter(c => c.kat === kat);
      if (!list.length) continue;
      h += `<h4>${nev}</h4>`;
      if (kat === 'jeloles') {
        h += `<div class="tools">${list.map(c => `<button type="button" class="tool" data-tool="${c.id}" aria-pressed="false">${miniSVG(c)}<span>${esc(c.nev)}</span></button>`).join('')}</div>`;
      } else {
        h += `<div class="grid">${list.map(c => `<button type="button" class="it" data-tool="${c.id}" title="${esc(c.nev)}" aria-label="${esc(c.nev)}" aria-pressed="false">${miniSVG(c)}</button>`).join('')}</div>`;
      }
    }
    if (!avail.length) h += '<p class="muted" style="padding:12px">Nincs találat.</p>';
    pal.innerHTML = h;
    const qi = $('#palQ');
    qi.addEventListener('input', () => { const pos = qi.selectionStart; renderPalette(qi.value); const n = $('#palQ'); n.focus(); n.setSelectionRange(pos, pos); });
  }
  pal.addEventListener('click', e => {
    const b = e.target.closest('[data-tool]');
    if (!b) return;
    if (mode !== 'plan') { if (!plan.crop) { toast('Előbb jelöld ki a térképen a tervezendő utcarészt.', 'warn'); return; } switchMode('plan'); }
    const c = K.byId[b.dataset.tool];
    if (tool.id === c.id && tool.kind !== 'select') { setTool({ kind: 'select' }); return; }
    sels.clear();
    if (c.tipus === 'teglalap') setTool({ kind: 'rect', id: c.id });
    else if (['vonal', 'sor', 'tavolsag', 'szoveg'].includes(c.tipus)) setTool({ kind: 'line', id: c.id });
    else setTool({ kind: 'place', id: c.id, r: 0, p: c.id === 'sebesseg' ? { num: KAT.sebessegek[0] } : {} });
    renderProps();
  });

  // ── Méretezés ─────────────────────────────────────────────────────
  const lastSize = {};                                  // típusonként az utoljára beállított méret
  const clampS = v => Math.round(Math.min(6, Math.max(0.2, v)) * 100) / 100;
  const sizeCtl = (it, label = 'Méret') => `<label>${label}: <b id="sV">${Math.round((it.s || 1) * 100)}%</b>
      <input type="range" id="sSl" min="0.2" max="4" step="0.05" value="${it.s || 1}"></label>
      <div class="btns"><button class="btn ghost" data-sz="0.8">−20%</button><button class="btn ghost" data-sz="0.9">−10%</button><button class="btn ghost" data-sz="1">100%</button><button class="btn ghost" data-sz="1.1">+10%</button><button class="btn ghost" data-sz="1.25">+25%</button></div>`;
  function setSize(it, v, history = true) {
    if (history) push();
    it.s = clampS(v);
    lastSize[it.t] = it.s;
    const g = gItems.querySelector(`[data-id="${it.id}"]`);
    if (g) g.outerHTML = itemSVG(it);
    renderOverlay();
    const lab = $('#sV'); if (lab) lab.textContent = Math.round(it.s * 100) + '%';
    const sl = $('#sSl'); if (sl && +sl.value !== it.s) sl.value = it.s;
    saveDraft();
  }
  function bindSize(it) {
    const sl = $('#sSl');
    if (!sl) return;
    sl.addEventListener('pointerdown', () => push());
    sl.addEventListener('keydown', () => push());
    sl.addEventListener('input', () => setSize(it, +sl.value, false));
    props.querySelectorAll('[data-sz]').forEach(b => b.onclick = () => setSize(it, b.dataset.sz === '1' ? 1 : (it.s || 1) * +b.dataset.sz));
  }

  // ── Tulajdonságok (jobb oldal) ────────────────────────────────────
  function renderProps() {
    if (mode === 'map') {
      const c = plan.crop;
      props.innerHTML = `<div class="props crop-panel">
        <h3>1. Kivágás a térképről</h3>
        <p class="muted">Keresd meg az utcát a térképen, majd kattints az <b>Új kivágás</b> gombra, és húzd ki a tervezendő részt. A keretet később is arrébb húzhatod.</p>
        <button class="btn" id="cNew">✂️ Új kivágás</button>
        ${c ? `<hr>${rotPanel()}
          <p class="muted">Forgasd úgy, hogy a tervezett utca függőlegesen álljon, mint a mintalapokon. A kis narancs nyíl mutatja a lap tetejét. Tervezés közben is forgathatod.</p>
          <p class="muted">Méret: ${Math.round(c.w)} × ${Math.round(c.h)} stud (kb. ${fmtLen(c.w)} × ${fmtLen(c.h)})</p>
          <button class="btn blue" id="cGo">Tovább a tervezéshez →</button>` : ''}
      </div>`;
      $('#cNew').onclick = () => setTool({ kind: 'crop' });
      if (c) { bindRot(props); $('#cGo').onclick = () => switchMode('plan'); }
      return;
    }
    if (sels.size > 1) { renderMultiProps(); return; }
    const it = curItem();
    if (!it) {
      const L = plan.lap;
      props.innerHTML = `<div class="props">
        <h3>A tervlap adatai</h3>
        <label>Rövid leírás (a cím alatt)<textarea id="lLeiras" rows="3" placeholder="pl. Félszélességű útlezárás jelzőlámpával">${esc(L.leiras || '')}</textarea></label>
        <label>Forgalomtechnikai leírás (soronként egy pont)<textarea id="lJegyz" rows="6" placeholder="A keleti sáv lezárva…">${esc(L.jegyzetek || '')}</textarea></label>
        <div class="row2"><label>Jóváhagyta<input id="lJov" value="${esc(L.jovahagyta || '')}"></label><label>Beosztása<input id="lJovB" value="${esc(L.jovahagyta_beosztas || '')}"></label></div>
        <hr>
        <h3>Térkép forgatása</h3>
        ${rotPanel()}
        <p class="muted">Keresztben álló utcánál a ↺ 90° / 90° ↻ gombbal az utca hosszában áll, a lap is vele fordul. A lerakott elemek a helyükön maradnak.</p>
        <hr>
        <label>Jelméret (az összes tábla és eszköz): <b id="jelV">${plan.jel}×</b><input type="range" id="lJel" min="0.3" max="4" step="0.1" value="${plan.jel}"></label>
        <div class="btns"><button class="btn ghost" id="lCrop">🗺️ Kivágás módosítása</button></div>
        <hr>
        <p class="muted"><b>Tippek:</b> a táblát kijelölve adhatsz hozzá oszlopot (bekötést) és kiegészítő táblát (pl. „50 m”). Szóköz + húzás: nézet mozgatása. Ctrl+D: másolás, Del: törlés, R: forgatás, + / −: méret. Az összes elemet egyszerre a Jelméret csúszkával nagyítod.</p>
      </div>`;
      const bind = (id, k) => $(id).addEventListener('input', e => { L[k] = e.target.value; dirty = true; saveDraft(); });
      bind('#lLeiras', 'leiras'); bind('#lJegyz', 'jegyzetek'); bind('#lJov', 'jovahagyta'); bind('#lJovB', 'jovahagyta_beosztas');
      $('#lJel').oninput = e => { plan.jel = +e.target.value; $('#jelV').textContent = plan.jel + '×'; render(); };
      $('#lJel').onchange = () => { push(); };
      $('#lCrop').onclick = () => switchMode('map');
      bindRot(props);
      return;
    }
    const c = K.byId[it.t];
    const p = it.p || (it.p = {});
    let h = `<div class="props"><h3>${esc(c.nev)}</h3>`;
    if (c.id === 'sebesseg') h += `<label>Sebesség<select id="pSpeed">${KAT.sebessegek.map(n => `<option ${+p.num === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
    if (c.param === 'var') h += `<label>Változat<select id="pVar">${Object.entries(c.valtozatok).map(([k, v]) => `<option value="${k}" ${p.var === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
    if (it.x !== undefined && c.tipus !== 'teglalap') {
      h += sizeCtl(it) + `<label>Forgatás (°)<input id="pR" type="number" step="15" value="${it.r || 0}"></label>
        <div class="btns"><button class="btn ghost" data-rr="-90">↺ 90°</button><button class="btn ghost" data-rr="180">180° (szemközti irány)</button><button class="btn ghost" data-rr="90">↻ 90°</button></div>`;
    }
    if (K.isTabla(c)) {
      const pl = p.plate === 'tarcsa' ? 'tarcsa' : (p.plate ? 'szoveg' : '');
      h += `<hr><label>Kiegészítő tábla<select id="pPl"><option value="">nincs</option><option value="szoveg" ${pl === 'szoveg' ? 'selected' : ''}>távolság / szöveg (pl. 50 m)</option><option value="tarcsa" ${pl === 'tarcsa' ? 'selected' : ''}>jelzőőr tárcsával</option></select></label>
        ${pl === 'szoveg' ? `<label>Felirata<input id="pPlT" value="${esc(p.plate)}" maxlength="14"></label>` : ''}
        <label class="switch-row" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="pFoot" ${it.foot ? 'checked' : ''} style="width:auto"> Oszlop / bekötés az út széléhez</label>
        ${it.foot ? '<p class="muted">A kék négyzetet húzd oda, ahol az oszlop áll (az út szélére).</p>' : ''}`;
    }
    if (c.tipus === 'teglalap') h += `<div class="row2"><label>Szélesség (stud)<input id="pW" type="number" value="${it.w}"></label><label>Hossz (stud)<input id="pH" type="number" value="${it.h}"></label></div><label>Forgatás (°)<input id="pR" type="number" step="15" value="${it.r || 0}"></label><label>Felirat<input id="pTxt" value="${esc(p.text || '')}"></label><p class="muted">≈ ${fmtLen(it.w)} × ${fmtLen(it.h)}</p>`;
    if (c.tipus === 'sor') h += `<label>Távolság az elemek között (stud)<input id="pStep" type="number" step="0.5" min="1" value="${p.lepes || c.lepes}"></label><p class="muted">${alongPolyline(it.pts, p.lepes || c.lepes).length} db · hossz ${fmtLen(polyLen(it.pts))}</p>` + sizeCtl(it, 'Elemméret');
    if (c.stilus === 'meret') h += `<label>Felirat (üresen: mért hossz)<input id="pTxt" value="${esc(p.text || '')}" placeholder="${fmtLen(polyLen(it.pts))}"></label>`;
    if (c.tipus === 'tavolsag') h += `<label>Felirat<input id="pTxt" value="${esc(p.text || '')}" maxlength="14"></label>`;
    if (c.tipus === 'szoveg') h += `<label>Szöveg<textarea id="pTxtA" rows="3">${esc(p.text || '')}</textarea></label><label>Betűméret<input id="pFs" type="number" step="0.2" min="1" max="12" value="${p.meret || 2.6}"></label>${c.stilus === 'sima' ? `<label>Forgatás (°)<input id="pR" type="number" step="15" value="${it.r || 0}"></label>` : ''}`;
    if (c.stilus === 'zaro') h += `<label>Vonalvastagság (stud)<input id="pVast" type="number" step="0.1" min="0.2" max="4" value="${p.vastag || 0.8}"></label>`;
    if (it.pts && it.pts.length > 2) h += `<p class="muted">Töréspontok: ${it.pts.length} – a négyzeteket húzva igazíthatod.</p>`;
    const same = plan.items.filter(i => i.t === it.t).length;
    if (same > 1) h += `<button class="btn ghost" id="pSame">☑ Mind a(z) ${same} ilyen elem kijelölése</button>`;
    h += `<p class="muted">Több elem: Shift vagy Ctrl + kattintás, illetve Shift + húzás keretet rajzol. Ctrl+A: minden.</p>`;
    h += `<hr><div class="btns"><button class="btn ghost" id="pDup">⧉ Másolás</button><button class="btn ghost" id="pUp">⬆ Előre</button><button class="btn ghost" id="pDn">⬇ Hátra</button><button class="btn red" id="pDel">🗑 Törlés</button></div></div>`;
    props.innerHTML = h;

    const upd = (fn, full = false) => e => { push(); fn(e.target.value, e); if (full) { renderProps(); } renderItems(); renderOverlay(); };
    const on = (id, ev, fn, full) => { const el = $(id); if (el) el.addEventListener(ev, upd(fn, full)); };
    on('#pSpeed', 'change', v => p.num = +v);
    on('#pVar', 'change', v => p.var = v);
    on('#pR', 'change', v => it.r = ((+v % 360) + 360) % 360);
    bindSize(it);
    on('#pW', 'change', v => it.w = Math.max(1, +v || it.w));
    on('#pH', 'change', v => it.h = Math.max(1, +v || it.h));
    on('#pTxt', 'change', v => p.text = v);
    on('#pTxtA', 'change', v => p.text = v);
    on('#pFs', 'change', v => p.meret = +v || 2.6);
    on('#pStep', 'change', v => p.lepes = Math.max(1, +v || c.lepes), true);
    on('#pVast', 'change', v => p.vastag = +v || 0.8);
    on('#pPl', 'change', v => { p.plate = v === 'tarcsa' ? 'tarcsa' : (v ? '50 m' : ''); }, true);
    on('#pPlT', 'change', v => p.plate = v || '50 m');
    on('#pFoot', 'change', (v, e) => {
      if (e.target.checked) { const b = signBottom(it); it.foot = [r1(b[0] + 6 * J()), r1(b[1] + 4 * J())]; } else delete it.foot;
    }, true);
    props.querySelectorAll('[data-rr]').forEach(b => b.onclick = () => { push(); it.r = ((it.r || 0) + +b.dataset.rr + 360) % 360; renderItems(); renderOverlay(); renderProps(); });
    $('#pDup').onclick = duplicate;
    $('#pDel').onclick = removeSel;
    if ($('#pSame')) $('#pSame').onclick = selectSameType;
    $('#pUp').onclick = () => { push(); const i = plan.items.indexOf(it); plan.items.splice(i, 1); plan.items.push(it); renderItems(); };
    $('#pDn').onclick = () => { push(); const i = plan.items.indexOf(it); plan.items.splice(i, 1); plan.items.unshift(it); renderItems(); };
  }

  // ── A térkép (és vele a terv) forgatása ───────────────────────────
  // A rajzlap kerete áll, a térkép fordul alatta; a lerakott elemek a térképpel együtt fordulnak,
  // így a helyükön maradnak. 90°-os forgatásnál a lap is fektetett ↔ álló lesz.
  const norm180 = a => ((Math.round(a * 10) / 10 + 540) % 360) - 180;
  function rotatePlan(delta, { swap = false, history = true } = {}) {
    const c = plan.crop;
    if (!c || !delta) return;
    if (history) push();
    c.rot = norm180(c.rot + delta);
    const rp = q => { const v = rot(q, -delta); return [r1(v[0]), r1(v[1])]; };
    for (const it of plan.items) {
      if (it.pts) it.pts = it.pts.map(rp);
      if (it.x !== undefined) { [it.x, it.y] = rp([it.x, it.y]); it.r = (((it.r || 0) - delta) % 360 + 360) % 360; }
      if (it.foot) it.foot = rp(it.foot);
    }
    if (swap) [c.w, c.h] = [c.h, c.w];
    if (mode === 'plan') { if (swap) views.plan = null; render(); } else renderOverlay();
    saveDraft();
  }
  const ROT_BTNS = `<div class="btns"><button class="btn ghost" data-rot="90" data-swap="1" title="90° balra (a lap is elfordul)">↺ 90°</button><button class="btn ghost" data-rot="15">↺ 15°</button><button class="btn ghost" data-rot="1">↺ 1°</button><button class="btn ghost" data-rot="-1">1° ↻</button><button class="btn ghost" data-rot="-15">15° ↻</button><button class="btn ghost" data-rot="-90" data-swap="1" title="90° jobbra (a lap is elfordul)">90° ↻</button></div>`;
  function bindRot(root) {
    root.querySelectorAll('[data-rot]').forEach(b => b.onclick = () => { rotatePlan(+b.dataset.rot, { swap: !!b.dataset.swap }); renderProps(); });
    const sl = root.querySelector('#rotSl');
    if (!sl) return;
    let last = plan.crop.rot;
    sl.addEventListener('pointerdown', () => { push(); last = plan.crop.rot; });
    sl.addEventListener('keydown', () => { push(); last = plan.crop.rot; });
    sl.addEventListener('input', () => {
      // a csúszka a térkép elforgatását mutatja (−180…180); a változást adjuk tovább
      const target = -sl.value, d = norm180(target - plan.crop.rot);
      rotatePlan(d, { history: false }); last = plan.crop.rot;
      root.querySelector('#rotV').textContent = (-plan.crop.rot) + '°';
    });
  }
  const rotPanel = () => `<label>A térkép elforgatása: <b id="rotV">${-plan.crop.rot}°</b><input type="range" id="rotSl" min="-180" max="180" step="1" value="${-plan.crop.rot}"></label>${ROT_BTNS}`;

  /** Több kijelölt elem közös tulajdonságai. */
  function renderMultiProps() {
    const list = selItems();
    const byType = {};
    list.forEach(i => { (byType[i.t] = byType[i.t] || []).push(i); });
    const types = Object.keys(byType);
    const scal = list.filter(scalable);
    const avg = scal.length ? scal.reduce((a, i) => a + (i.s || 1), 0) / scal.length : 1;
    const allTabla = list.every(i => K.isTabla(K.byId[i.t]));
    const allSpeed = types.length === 1 && types[0] === 'sebesseg';
    let h = `<div class="props"><h3>${list.length} elem kijelölve</h3>
      <div class="kat-list" style="max-height:220px">${types.map(t => `<label style="justify-content:space-between"><span style="display:flex;gap:8px;align-items:center">${miniSVG(K.byId[t])}<span>${esc(K.byId[t].nev)} <b>× ${byType[t].length}</b></span></span><button type="button" class="btn sm ghost" data-only="${t}" title="Csak ezek maradjanak kijelölve">csak ezek</button></label>`).join('')}</div>
      <button class="btn ghost" id="mSame">☑ Az összes azonos típusú kijelölése a terven</button>`;
    if (scal.length) h += `<hr><label>Méret (mind): <b id="msV">${Math.round(avg * 100)}%</b><input type="range" id="msSl" min="0.2" max="4" step="0.05" value="${avg.toFixed(2)}"></label>
      <div class="btns"><button class="btn ghost" data-msz="0.9">−10%</button><button class="btn ghost" data-msz="1" data-abs="1">100%</button><button class="btn ghost" data-msz="1.1">+10%</button></div>`;
    if (list.some(i => i.x !== undefined)) h += `<label>Forgatás (mind, a saját helyén)</label><div class="btns"><button class="btn ghost" data-mr="-90">↺ 90°</button><button class="btn ghost" data-mr="180">180°</button><button class="btn ghost" data-mr="90">↻ 90°</button></div>`;
    if (allSpeed) h += `<label>Sebesség (mind)<select id="mNum"><option value="">– vegyes –</option>${KAT.sebessegek.map(n => `<option>${n}</option>`).join('')}</select></label>`;
    if (allTabla) h += `<label>Kiegészítő tábla (mind)<select id="mPl"><option value="-">– változatlan –</option><option value="">nincs</option><option value="50 m">50 m</option><option value="100 m">100 m</option><option value="tarcsa">jelzőőr tárcsával</option></select></label>`;
    h += `<hr><div class="btns"><button class="btn ghost" id="mDup">⧉ Másolás</button><button class="btn ghost" id="mNone">Kijelölés megszüntetése</button><button class="btn red" id="mDel">🗑 Mind törlése (${list.length})</button></div>
      <p class="muted">Húzással az összes kijelölt elem együtt mozog. Del: törlés · nyilak: igazítás · R: forgatás · + / −: méret.</p></div>`;
    props.innerHTML = h;
    props.querySelectorAll('[data-only]').forEach(b => b.onclick = () => { sels.clear(); byType[b.dataset.only].forEach(i => sels.add(i.id)); renderOverlay(); renderProps(); });
    $('#mSame').onclick = selectSameType;
    const sl = $('#msSl');
    if (sl) {
      sl.addEventListener('pointerdown', () => push());
      sl.addEventListener('input', () => { scaleAll(scal, +sl.value, true, false); $('#msV').textContent = Math.round(+sl.value * 100) + '%'; });
      props.querySelectorAll('[data-msz]').forEach(b => b.onclick = () => { scaleAll(scal, +b.dataset.msz, !!b.dataset.abs); renderProps(); });
    }
    props.querySelectorAll('[data-mr]').forEach(b => b.onclick = () => rotateEach(list, +b.dataset.mr));
    if ($('#mNum')) $('#mNum').onchange = e => { if (!e.target.value) return; push(); list.forEach(i => { i.p = i.p || {}; i.p.num = +e.target.value; }); renderItems(); renderOverlay(); };
    if ($('#mPl')) $('#mPl').onchange = e => { if (e.target.value === '-') return; push(); list.forEach(i => { i.p = i.p || {}; i.p.plate = e.target.value; }); renderItems(); renderOverlay(); };
    $('#mDup').onclick = duplicate;
    $('#mDel').onclick = removeSel;
    $('#mNone').onclick = () => { sels.clear(); renderOverlay(); renderProps(); };
  }

  // ── Nézetváltás ───────────────────────────────────────────────────
  function switchMode(m) {
    if (m === 'plan' && !plan.crop) { toast('Előbb jelöld ki a térképen a tervezendő utcarészt (Új kivágás).', 'warn'); return; }
    mode = m;
    $('#mMap').setAttribute('aria-pressed', String(m === 'map'));
    $('#mPlan').setAttribute('aria-pressed', String(m === 'plan'));
    sels.clear();
    setTool({ kind: 'select' });
    render(); renderProps();
  }
  $('#mMap').onclick = () => switchMode('map');
  $('#mPlan').onclick = () => switchMode('plan');
  $('#zIn').onclick = () => zoom(1 / 1.4);
  $('#zOut').onclick = () => zoom(1.4);
  $('#zFit').onclick = () => { fitView(); renderOverlay(); };
  $('#rL').onclick = () => { rotatePlan(90, { swap: true }); renderProps(); };
  $('#rR').onclick = () => { rotatePlan(-90, { swap: true }); renderProps(); };
  $('#bUndo').onclick = doUndo;
  $('#bRedo').onclick = doRedo;
  window.addEventListener('resize', () => { if (views[mode]) { fitView(); renderOverlay(); } });
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ── Mentés, betöltés ──────────────────────────────────────────────
  function setMeta(m) {
    meta = { id: m.id, number: m.number };
    $('#pNum').textContent = m.number || 'ÚJ TERV';
    const u = new URL(location.href);
    if (m.id) u.searchParams.set('id', m.id); else u.searchParams.delete('id');
    history.replaceState(null, '', u);
  }
  async function save() {
    if (!plan.crop) { toast('Előbb jelöld ki a kivágást a térképen.', 'warn'); return null; }
    try {
      const r = await api('/terv/save', { method: 'POST', body: { id: meta.id, title: $('#pTitle').value, data: plan } });
      setMeta(r); dirty = false; saveDraft();
      toast(`Mentve: ${r.number}`);
      return r;
    } catch (e) { toast(e.message, 'err'); return null; }
  }
  async function load(id) {
    try {
      const r = await api('/terv?id=' + encodeURIComponent(id));
      plan = Object.assign(blank(), r.data); plan.lap = Object.assign(blank().lap, r.data.lap || {});
      if (!r.data.alap) plan.alap = 'jatek';
      await useMap(plan.alap);
      if (plan.alap === 'jatek') toast('Ez a terv még a régi, játékbeli térképen készült, ezért azon jelenik meg.', 'warn');
      $('#pTitle').value = r.title;
      setMeta(r);
      undo.length = redo.length = 0; dirty = false; views = { map: null, plan: null };
      switchMode(plan.crop ? 'plan' : 'map');
    } catch (e) { toast(e.message, 'err'); }
  }
  $('#bSave').onclick = save;
  $('#pTitle').addEventListener('input', () => { dirty = true; saveDraft(); });
  $('#bNew').onclick = () => {
    if (dirty && !confirm('A nem mentett változások elvesznek. Új tervet kezdesz?')) return;
    plan = blank(); setMeta({}); $('#pTitle').value = 'Névtelen terv'; undo.length = redo.length = 0; dirty = false;
    useMap('osm');
    views = { map: null, plan: null }; switchMode('map');
  };
  $('#bPlans').onclick = async () => {
    openDialog('Mentett tervek', '<p class="muted">Betöltés…</p>', true);
    try {
      const list = await api('/tervek');
      $('#dlgBody').innerHTML = list.length ? `<div class="plans">${list.map(p => `<div class="pl"><div><b>${esc(p.number)} – ${esc(p.title)}</b><small>${esc(p.created_by_name || '')} · módosítva ${MK.fmt.dt(p.updated_at)}${p.discord ? ' · kiküldve' : ''}</small></div><span class="sp"></span>
        <button class="btn sm" data-open="${p.id}">Megnyitás</button><button class="btn sm red" data-del="${p.id}" aria-label="Törlés">🗑</button></div>`).join('')}</div>` : '<p class="muted">Még nincs mentett terv.</p>';
      $('#dlgBody').onclick = async e => {
        const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]');
        if (o) { if (dirty && !confirm('A nem mentett változások elvesznek. Megnyitod?')) return; dlg.close(); load(o.dataset.open); }
        if (d && confirm('Biztosan törlöd ezt a tervet?')) { await api('/terv/delete', { method: 'POST', body: { id: d.dataset.del } }); d.closest('.pl').remove(); if (meta.id === d.dataset.del) setMeta({}); }
      };
    } catch (e) { $('#dlgBody').innerHTML = `<p>${esc(e.message)}</p>`; }
  };

  // ── Játékbeli elemek (admin) ──────────────────────────────────────
  $('#bKat').onclick = () => {
    openDialog('Játékban elérhető elemek', `<p class="muted">Csak a bepipált elemek jelennek meg a tervezőben. Kapcsold ki azt, ami a játékban nem rakható le.</p>
      <div class="kat-list">${K.C.map(c => `<label><input type="checkbox" value="${c.id}" ${KAT.tiltott.includes(c.id) ? '' : 'checked'}>${miniSVG(c)}<span>${esc(c.nev)}</span></label>`).join('')}</div>
      <label style="display:grid;gap:4px;margin-top:12px">Sebességkorlátozó táblák (km/h, vesszővel elválasztva)<input id="katSeb" value="${KAT.sebessegek.join(', ')}"></label>
      <div class="form-actions"><button class="btn" id="katSave">Mentés</button></div>`, true);
    $('#katSave').onclick = async () => {
      const tiltott = [...$('#dlgBody').querySelectorAll('.kat-list input:not(:checked)')].map(i => i.value);
      const sebessegek = $('#katSeb').value.split(/[,; ]+/).map(Number).filter(Boolean);
      try {
        const r = await api('/terv/katalogus', { method: 'POST', body: { tiltott, sebessegek } });
        KAT.tiltott = r.tiltott; KAT.sebessegek = r.sebessegek;
        dlg.close(); renderPalette(); toast('Elemlista mentve.');
      } catch (e) { toast(e.message, 'err'); }
    };
  };

  // ── Tervlap export (PNG) ──────────────────────────────────────────
  let LOGO_URI = '';
  fetch('assets/img/logo.svg').then(r => r.text()).then(t => { LOGO_URI = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(t))); }).catch(() => {});

  function legendSample(c) {
    if (c.draw) return `<g transform="scale(0.3)">${K.symbol(c.id, c.id === 'sebesseg' ? { num: KAT.sebessegek[0] } : (c.param === 'var' ? { var: Object.keys(c.valtozatok)[0] } : {}))}</g>`;
    const R = K.colors;
    if (c.tipus === 'teglalap') return `<rect x="-22" y="-11" width="44" height="22" fill="url(#mkzajL)" stroke="#55595e"/>`;
    if (c.tipus === 'sor') return c.elem === 'korlat'
      ? [-18, 0, 18].map(x => `<g transform="translate(${x} 0) rotate(90) scale(.11)">${K.symbol('korlat')}</g>`).join('') + `<g transform="translate(-24 0) scale(.11)">${K.symbol('villogo')}</g>`
      : [-18, 0, 18].map(x => `<g transform="translate(${x} 0) scale(.12)">${K.symbol('bolya')}</g>`).join('');
    const st = c.stilus;
    if (st === 'piros_pont') return `<path d="M-22 0 H22" stroke="#e3262e" stroke-width="5" stroke-linecap="round" stroke-dasharray="0 9"/>`;
    if (st === 'felezo') return `<rect x="-24" y="-8" width="48" height="16" fill="#cdd0d4"/><path d="M-22 0 H22" stroke="#fff" stroke-width="2.5" stroke-dasharray="7 5"/>`;
    if (st === 'zaro') return `<rect x="-24" y="-8" width="48" height="16" fill="#cdd0d4"/><path d="M-22 0 H22" stroke="#fff" stroke-width="4"/>`;
    if (st === 'terelo') return `<path d="M-22 0 H12" stroke="#f28c18" stroke-width="5" stroke-dasharray="10 4"/><path d="M24 0 L10 -7 V7Z" fill="#f28c18"/>`;
    if (st === 'egyirany') return `<path d="M-22 0 H12" stroke="#111" stroke-width="4.5"/><path d="M24 0 L10 -7 V7Z" fill="#111"/>`;
    if (st === 'meret') return `<path d="M-20 3 H20" stroke="#111" stroke-width="1.2"/><path d="M-23 6 L-17 0 M17 6 L23 0" stroke="#111" stroke-width="1.6"/>`;
    if (c.tipus === 'tavolsag') return `<rect x="-24" y="-9" width="26" height="18" fill="#fff" stroke="#111" stroke-width="1.5"/>${K.txt(-11, 4, '50 m', 9)}<path d="M2 0 H22 M22 -6 V6" stroke="#111" stroke-width="1.4"/>`;
    if (c.tipus === 'szoveg' && c.stilus === 'buborek') return `<rect x="-22" y="-10" width="44" height="20" rx="6" fill="#fff" stroke="#d7141a" stroke-width="1.6"/>`;
    return '';
  }

  function wrap(text, n) {
    const out = [];
    for (const para of String(text || '').split('\n')) {
      let line = '';
      for (const w of para.split(/\s+/).filter(Boolean)) {
        if ((line + ' ' + w).trim().length > n) { out.push(line.trim()); line = ''; }
        line += ' ' + w;
      }
      if (line.trim()) out.push(line.trim());
    }
    return out;
  }

  function buildSheet() {
    const W = 1754, H = 1240, PX = 1196, PW = W - 22 - PX;
    const c = plan.crop;
    const AX = 30, AY = 30, AW = PX - 8 - 30 - 12, AH = H - 60;
    const sc = Math.min(AW / c.w, AH / c.h);
    const dw = c.w * sc, dh = c.h * sc, dx = AX + (AW - dw) / 2, dy = AY + (AH - dh) / 2;
    const T = (x, y, s, size, o = {}) => K.txt(x, y, s, size, { a: o.a || 'start', w: o.w || 400, fill: o.fill || '#1a1f29' });
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
    s += `<defs>${NOISE}${NOISE.replace('id="mkzaj"', 'id="mkzajL"').replace('width="8" height="8" patternUnits', 'width="8" height="8" patternTransform="scale(2.5)" patternUnits')}<pattern id="krl" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="14" height="14" fill="#fff"/><rect width="7" height="14" fill="${K.colors.RED}"/></pattern></defs>`;
    s += `<rect width="${W}" height="${H}" fill="#fff"/><rect x="14" y="14" width="${W - 28}" height="${H - 28}" fill="none" stroke="#1a1f29" stroke-width="3"/><rect x="20" y="20" width="${W - 40}" height="${H - 40}" fill="none" stroke="#1a1f29"/>`;
    s += `<line x1="${PX - 8}" y1="20" x2="${PX - 8}" y2="${H - 20}" stroke="#1a1f29" stroke-width="1.5"/>`;
    // rajzterület
    s += `<svg x="${dx}" y="${dy}" width="${dw}" height="${dh}" viewBox="${-c.w / 2} ${-c.h / 2} ${c.w} ${c.h}" overflow="hidden">`;
    s += `<rect x="${-c.w / 2}" y="${-c.h / 2}" width="${c.w}" height="${c.h}" fill="#fff"/>`;
    s += `<g transform="rotate(${-c.rot}) translate(${-c.cx} ${-c.cz})">${MAP_SVG}</g>`;
    s += plan.items.map(it => itemSVG(it, { export: true })).join('');
    s += `</svg><rect x="${dx}" y="${dy}" width="${dw}" height="${dh}" fill="none" stroke="#1a1f29" stroke-width="1"/>`;
    if (plan.alap !== 'jatek') s += K.txt(dx + dw - 8, dy + dh - 8, 'Térkép: © OpenStreetMap közreműködők', 10, { a: 'end', w: 400, fill: '#555' });
    // északjel + lépték
    s += `<g transform="translate(${dx + 38} ${dy + 46})"><circle r="21" fill="#fff" stroke="#1a1f29" stroke-width="1.5"/><g transform="rotate(${-c.rot})"><path d="M0 -17 L7 9 L0 4 L-7 9Z" fill="#1a1f29"/>${K.txt(0, -24, 'É', 13)}</g></g>`;
    const barM = [5, 10, 20, 50, 100, 200].find(m => m / STUD_M * sc > 90) || 200;
    const barPx = barM / STUD_M * sc;
    s += `<g transform="translate(${dx + 16} ${dy + dh - 22})"><rect x="-6" y="-24" width="${barPx + 70}" height="36" fill="#fff" opacity=".9"/><rect x="0" y="0" width="${barPx / 2}" height="6" fill="#1a1f29"/><rect x="${barPx / 2}" y="0" width="${barPx / 2}" height="6" fill="#fff" stroke="#1a1f29"/>${K.txt(0, -6, '0', 11, { a: 'middle' })}${K.txt(barPx, -6, barM + ' m', 11, { a: 'middle' })}${K.txt(barPx + 30, 8, '(≈)', 10, { a: 'middle', w: 400 })}</g>`;
    // jobb panel
    let y = 34;
    if (LOGO_URI) s += `<image href="${LOGO_URI}" x="${PX + 8}" y="${y}" width="56" height="56"/>`;
    s += T(PX + 76, y + 24, 'Mezőkovácsházi Mérnökség', 21, { w: 800 }) + T(PX + 76, y + 46, 'Ideiglenes forgalomkorlátozási terv', 14.5, { fill: '#4a5160' });
    y += 76;
    s += `<line x1="${PX}" y1="${y}" x2="${PX + PW}" y2="${y}" stroke="#1a1f29"/>`;
    y += 34;
    for (const ln of wrap($('#pTitle').value, 40).slice(0, 2)) { s += T(PX + 4, y, ln, 23, { w: 800 }); y += 27; }
    for (const ln of wrap(plan.lap.leiras, 64).slice(0, 4)) { s += T(PX + 4, y, ln, 14, { fill: '#3c4350' }); y += 19; }
    y += 14;
    // jelmagyarázat
    const used = [...new Set(plan.items.map(i => i.t))].map(id => K.byId[id]).filter(c2 => c2 && !(c2.tipus === 'szoveg' && c2.stilus === 'sima'));
    if (used.length) {
      s += T(PX + 4, y, 'Jelmagyarázat', 15, { w: 800 }); y += 12;
      const cols = used.length > 9 ? 2 : 1, rows = Math.ceil(used.length / cols), colw = PW / cols, rh = used.length > 16 ? 30 : 36;
      used.forEach((c2, i) => {
        const cx = PX + 28 + Math.floor(i / rows) * colw, cy = y + 20 + (i % rows) * rh;
        s += `<g transform="translate(${cx} ${cy})">${legendSample(c2)}</g>`;
        const nm = cols === 2 && c2.nev.length > 30 ? c2.nev.slice(0, 29) + '…' : c2.nev;
        s += T(cx + 34, cy + 4.5, nm, 12.5);
      });
      y += 20 + rows * rh;
    }
    // leírás
    const notes = String(plan.lap.jegyzetek || '').split('\n').map(x => x.trim()).filter(Boolean);
    if (notes.length) {
      s += T(PX + 4, y + 8, 'Forgalomtechnikai leírás', 15, { w: 800 }); y += 30;
      for (const n of notes) {
        const ls = wrap(n, 70);
        ls.forEach((ln, i) => { if (y < H - 170) { if (!i) s += `<circle cx="${PX + 8}" cy="${y - 4}" r="2.4" fill="#1a1f29"/>`; s += T(PX + 18, y, ln, 12.5); } y += 17; });
        y += 4;
      }
    }
    // címmező
    const ty = H - 20 - 128;
    const d = new Date().toLocaleDateString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit' });
    s += `<rect x="${PX - 8}" y="${ty}" width="${PW + 14}" height="128" fill="#f6f7f8" stroke="#1a1f29" stroke-width="1.5"/>`;
    const rows2 = [['Rajzszám', meta.number || 'tervezet', 'Dátum', d], ['Kivágás', `${Math.round(c.w)}×${Math.round(c.h)} stud`, 'Elforgatás', c.rot + '°'], ['Tervezte', KAT.en?.nev || MK.user.username, 'Jóváhagyta', plan.lap.jovahagyta || '—'], ['', KAT.en?.beosztas || '', '', plan.lap.jovahagyta_beosztas || '']];
    const cx = [PX, PX + 92, PX + 300, PX + 384];
    rows2.forEach((r, i) => {
      const ry = ty + 26 + i * 30 - (i === 3 ? 8 : 0);
      if (i < 2) s += `<line x1="${PX - 8}" y1="${ty + 34 + i * 30}" x2="${PX + PW + 6}" y2="${ty + 34 + i * 30}" stroke="#c4c8cd"/>`;
      r.forEach((v, k) => { if (v) s += T(cx[k], ry, String(v).slice(0, 26), k % 2 ? 13.5 : 12, { w: k % 2 ? 700 : 400, fill: k % 2 ? '#1a1f29' : '#5a6170' }); });
    });
    return s + '</svg>';
  }

  async function sheetBlob(scale = 2) {
    const svg = buildSheet();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.decoding = 'sync';
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('A tervlap képét nem sikerült előállítani.')); img.src = url; });
      const cnv = document.createElement('canvas');
      cnv.width = 1754 * scale; cnv.height = 1240 * scale;
      const ctx = cnv.getContext('2d');
      ctx.drawImage(img, 0, 0, cnv.width, cnv.height);
      return await new Promise(ok => cnv.toBlob(ok, 'image/png'));
    } finally { URL.revokeObjectURL(url); }
  }
  const fileName = () => `${meta.number || 'tervezet'} ${$('#pTitle').value}`.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().slice(0, 80) + '.png';

  $('#bExport').onclick = async () => {
    if (!plan.crop) { toast('Előbb jelöld ki a kivágást a térképen.', 'warn'); return; }
    try {
      const blob = await sheetBlob(2);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = fileName();
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('A tervlap letöltve.');
    } catch (e) { toast(e.message, 'err'); }
  };
  $('#bDiscord').onclick = async () => {
    if (!plan.crop) { toast('Előbb jelöld ki a kivágást a térképen.', 'warn'); return; }
    openDialog('Tervlap kiküldése a Discordra', `<form class="form" id="dcForm"><p class="muted">A tervlap képe a #projektek csatornába kerül. Küldés előtt elmentem a tervet.</p>
      <label>Kísérő szöveg (nem kötelező)<textarea name="note" rows="3" maxlength="1000" placeholder="pl. Holnap 18:00-tól, a Fő utca felújítása miatt."></textarea></label>
      <div class="form-actions"><button class="btn discord">Küldés</button></div></form>`);
    $('#dcForm').onsubmit = async ev => {
      ev.preventDefault();
      const btn = ev.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Küldés…';
      try {
        const saved = await save();
        if (!saved) throw new Error('A mentés nem sikerült.');
        const fd = new FormData();
        fd.append('id', meta.id); fd.append('note', ev.target.note.value);
        fd.append('png', await sheetBlob(1.5), 'tervlap.png');
        await api('/terv/discord', { method: 'POST', form: fd });
        dlg.close(); toast('Kiküldve a Discordra.');
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = 'Küldés'; }
    };
  };


  // ── Élesítés: a terv lezárásként megjelenik az élő útinfó térképen ──
  const LZ_VONAL = { bolyasor: 'lezart', korlatsor: 'lezart', bolya_pont: 'lezart', zarovonal: 'lezart', terelout: 'tereles' };
  function planGeo() {
    const c = plan.crop;
    const W = p => { const q = rot(p, c.rot); return [Math.round((c.cx + q[0]) * 10) / 10, Math.round((c.cz + q[1]) * 10) / 10]; };
    const g = { alap: plan.alap || 'osm', vonalak: [], pontok: [], terulet: [] };
    for (const it of plan.items) {
      const k = K.byId[it.t]; if (!k) continue;
      if (LZ_VONAL[it.t] && it.pts?.length > 1) g.vonalak.push({ t: LZ_VONAL[it.t], p: it.pts.map(W) });
      else if (it.t === 'munkaterulet' && !g.terulet.length) {
        const hw = it.w / 2, hh = it.h / 2;
        g.terulet = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(p => { const q = rot(p, it.r || 0); return W([it.x + q[0], it.y + q[1]]); });
      } else if (!it.pts && it.x != null && (K.isTabla(k) || k.kat === 'eszkoz')) g.pontok.push({ p: W([it.x, it.y]), t: it.t });
    }
    if (!g.vonalak.length && !g.pontok.length && !g.terulet.length) g.terulet = [[-c.w / 2, -c.h / 2], [c.w / 2, -c.h / 2], [c.w / 2, c.h / 2], [-c.w / 2, c.h / 2]].map(W);
    g.pontok = g.pontok.slice(0, 200);
    return g;
  }
  $('#bUtinfo').onclick = () => {
    if (!plan.crop) { toast('Előbb jelöld ki a kivágást a térképen.', 'warn'); return; }
    const ld = (d = new Date()) => { d = new Date(d); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
    const g = planGeo();
    openDialog('Élesítés az élő útinfóban', `<form class="form" id="uiForm"><p class="muted" style="margin:0">A terv lezárásként megjelenik a nyilvános <a href="utinfo.html" target="_blank">élő útinfó</a> térképen, és a tervlappal együtt kikerül a Discord #útinfó csatornába. A vége után magától feloldódik.</p>
      <p class="small" style="margin:0">A térképre kerül: ${g.vonalak.length} vonal (bólyasor, korlát, záróvonal, terelőút), ${g.pontok.length} tábla vagy eszköz${g.terulet.length ? ', munkaterület' : ''}.</p>
      <label>Cím<input name="cim" required maxlength="150" value="${esc($('#pTitle').value)}"></label>
      <label>Típus<select name="tipus"><option value="felszakasz">🚧 Félpályás lezárás</option><option value="teljes">⛔ Teljes útlezárás</option><option value="tereles">↪️ Terelés</option><option value="munka">🦺 Útmunka</option><option value="sebesseg">🐢 Sebességkorlátozás</option><option value="egyeb">ℹ️ Egyéb</option></select></label>
      <label>Helyszín<input name="helyszin" maxlength="200" placeholder="pl. Fő utca 10–24."></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><label>Kezdete<input type="datetime-local" name="kezdete" value="${ld()}"></label><label>Vége (üres: visszavonásig)<input type="datetime-local" name="vege"></label></div>
      <label>Leírás<textarea name="leiras" rows="3" maxlength="2000">${esc(plan.lap?.leiras || '')}</textarea></label>
      <label>Terelőút szövegesen<input name="tereles" maxlength="500"></label>
      <div class="form-actions"><button class="btn">Élesítés</button></div></form>`);
    $('#uiForm').onsubmit = async ev => {
      ev.preventDefault();
      const f = ev.target, btn = f.querySelector('button'); btn.disabled = true; btn.textContent = 'Küldés…';
      try {
        const saved = await save();
        if (!saved) throw new Error('A mentés nem sikerült.');
        const fd = new FormData();
        for (const k of ['cim', 'tipus', 'helyszin', 'leiras', 'tereles']) fd.append(k, f[k].value);
        fd.append('kezdete', String(f.kezdete.value ? Date.parse(f.kezdete.value) : Date.now()));
        if (f.vege.value) fd.append('vege', String(Date.parse(f.vege.value)));
        fd.append('geo', JSON.stringify(planGeo()));
        fd.append('terv_id', meta.id);
        fd.append('png', await sheetBlob(1.5), 'terv.png');
        const r = await api('/utinfo', { method: 'POST', form: fd });
        dlg.close(); toast('Élesítve. Megjelent az élő útinfóban.');
        window.open('utinfo.html#' + r.id, '_blank');
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = 'Élesítés'; }
    };
  };

  // ── Indítás ───────────────────────────────────────────────────────
  renderPalette();
  const qid = new URLSearchParams(location.search).get('id');
  if (qid) await load(qid);
  else {
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem('mk_terv_draft') || 'null'); } catch {}
    if (draft?.plan && !draft.meta?.id && (draft.plan.items?.length || draft.plan.crop)) {
      plan = Object.assign(blank(), draft.plan);
      if (!draft.plan.alap && draft.plan.crop) plan.alap = 'jatek';
      await useMap(plan.alap);
      $('#pTitle').value = draft.title || 'Névtelen terv';
      toast('Visszatöltöttem a legutóbbi, nem mentett tervedet.', 'warn');
    } else if (draft?.meta?.id) { await load(draft.meta.id); }
    switchMode(plan.crop ? 'plan' : 'map');
  }
  window.MKTERV = { get plan() { return plan; }, buildSheet, sheetBlob, switchMode };
})();

// =====================================================================
//  Dolgozói panel – szolgálat, munkalapok, járművek, képzések, adatlap,
//  lakossági bejelentések. A dolgozo.html globálisait használja
//  (api, esc, fmt, toast, USER, openDialog, dlg).
// =====================================================================
const OSM_ATTER = Date.parse('2026-12-07T15:00:00Z');   // ettől kezdve valós (OSM) koordináták
const RZ = {
  ML_ALLAPOT: { nyitott: 'Nyitott', kiosztva: 'Kiosztva', folyamatban: 'Folyamatban', kesz: 'Jóváhagyásra vár', elfogadva: 'Elfogadva' },
  ML_PRIO: { surgos: '🔴 Sürgős', normal: '🟡 Normál', alacsony: '🟢 Alacsony' },
  J_ALLAPOT: { aktiv: '🟢 Használható', szerviz: '🛠️ Szervizben', serult: '🟠 Sérült', selejt: '⛔ Kivonva' },
  N_TIPUS: { ut: ['🛣️', 'Út'], serules: ['⚠️', 'Sérülés / hiba'], szerviz: ['🛠️', 'Szerviz'], kiadas: ['🔑', 'Kiadás / állapot'], megjegyzes: ['📝', 'Megjegyzés'] },
  ft: n => Number(n || 0).toLocaleString('hu-HU') + ' Ft',
  km: n => n == null ? '—' : Math.round(n).toLocaleString('hu-HU') + ' km',
  dur(ms) { const m = Math.max(0, Math.floor(ms / 6e4)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; },
  clock(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; },
  localDT(ms = Date.now()) { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); },
  sub: () => location.hash.slice(1).split('/')[1] || null,
  timers: [],
  clear() { RZ.timers.forEach(clearInterval); RZ.timers = []; },
  plate: r => `<span class="plate">${esc(r)}</span>`,
  fileBox: (txt = 'Fénykép csatolása (nem kötelező, max. 8 MB)') => `<label class="file-drop"><input type="file" name="file" accept="image/*" hidden><span class="ic">📷</span><span class="fname muted">${txt}</span></label>`,
  bindFile(form) {
    const fi = form.querySelector('input[type=file]'); if (!fi) return;
    fi.onchange = () => { const f = fi.files[0]; if (f && f.size > 8 * 1024 * 1024) { toast('A kép legfeljebb 8 MB lehet.', 'err'); fi.value = ''; } form.querySelector('.fname').textContent = fi.files[0]?.name || 'Fénykép csatolása (nem kötelező, max. 8 MB)'; };
  },
  async busy(btn, fn) {
    const t = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
    try { return await fn(); } catch (err) { toast(err.message, 'err'); } finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = t; } }
  },
  dolgozoOpts: (list, sel = '', ures = '— nincs —') => `<option value="">${ures}</option>` + list.map(d => `<option value="${d.id}" ${d.id === sel ? 'selected' : ''}>${esc(d.nev)}${d.callsign ? ` (${esc(d.callsign)})` : ''}</option>`).join(''),
};
addEventListener('hashchange', () => RZ.clear());

// ── Szolgálat-sáv (áttekintés és szolgálat oldal) ────────────────────
async function dutyWidget(el, onChange) {
  let d;
  try { d = await api('/szolgalat'); } catch (err) { el.innerHTML = `<div class="callout red">${esc(err.message)}</div>`; return null; }
  const a = d.aktiv;
  el.innerHTML = `<div class="duty ${a ? 'on' : ''}">
    <span class="lamp" aria-hidden="true"></span>
    <div>${a
      ? `<div class="clock" id="dClock">${RZ.clock(Date.now() - a.kezdete)}</div><div class="sub">Szolgálatban ${fmt.time(a.kezdete)} óta${a.rendszam ? ` · ${RZ.plate(a.rendszam)} ${esc(a.jarmu_tipus || '')}` : ''}</div>`
      : `<b style="font-size:1.15rem">Nem vagy szolgálatban</b><div class="sub">Ezen a héten ${String(d.heti_ora).replace('.', ',')} órát dolgoztál. ${d.lista.length ? `Most ${d.lista.length} kolléga van bent.` : 'Most senki sincs bent.'}</div>`}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${a
      ? `<button class="btn red" id="dKi">Szolgálat vége</button>`
      : `<select id="dJarmu" style="width:auto;max-width:230px" aria-label="Jármű"><option value="">🚶 Jármű nélkül</option>${d.jarmuvek.map(j => `<option value="${j.id}">${j.felelos === USER.id ? '★ ' : ''}${esc(j.rendszam)} · ${esc(j.tipus || '')}</option>`).join('')}</select><button class="btn green" id="dBe">Szolgálatba lépek</button>`}</div>
  </div>`;
  if (a) {
    const c = el.querySelector('#dClock');
    RZ.timers.push(setInterval(() => { if (c.isConnected) c.textContent = RZ.clock(Date.now() - a.kezdete); }, 1000));
    el.querySelector('#dKi').onclick = () => dutyEnd(a, d, onChange);
  } else el.querySelector('#dBe').onclick = e => RZ.busy(e.target, async () => {
    await api('/szolgalat/be', { method: 'POST', body: { jarmu_id: el.querySelector('#dJarmu').value || null } });
    toast('Jó munkát! Megjelentél a Discordon a szolgálatban lévők között.');
    onChange?.();
  });
  return d;
}

function dutyEnd(a, d, onChange) {
  const j = a.jarmu_id ? d.jarmuvek.find(x => x.id === a.jarmu_id) : null;
  openDialog('Szolgálat vége', `<form class="form" id="kiForm">
    <p class="muted" style="margin:0">${fmt.time(a.kezdete)} – ${fmt.time(Date.now())} (${RZ.dur(Date.now() - a.kezdete)} óra). A szolgálati naplóba magától bekerül, és a bérszámfejtés is ebből számol.</p>
    <div class="field"><label>Mit csináltál? <span class="req">*</span></label><textarea name="body" required maxlength="1000" placeholder="pl. Kátyúzás a Fő utcán, táblacsere a Petőfi utcában"></textarea></div>
    ${j ? `<div class="row"><div class="field"><label>Km-óra állás a végén</label><input name="km_veg" type="number" min="${Math.round(j.km || 0)}" step="1" value="" placeholder="${Math.round(j.km || 0)}"></div>
      <div class="field"><label>Merre jártál?</label><input name="utvonal" maxlength="200" placeholder="pl. telep → Fő u. → Battonyai út"></div></div>` : ''}
    <div class="field"><label>Megjegyzés</label><input name="megjegyzes" maxlength="300"></div>
    <div class="form-actions"><button class="btn red">Szolgálat lezárása</button></div></form>`);
  document.getElementById('kiForm').onsubmit = ev => {
    ev.preventDefault();
    const f = ev.target.elements;
    RZ.busy(ev.target.querySelector('.btn'), async () => {
      const r = await api('/szolgalat/ki', { method: 'POST', body: { body: f.body.value, megjegyzes: f.megjegyzes.value, km_veg: f.km_veg?.value ?? '', utvonal: f.utvonal?.value } });
      dlg.close();
      toast(r.rovid ? 'Lezárva. Egy percnél rövidebb volt, ezért nem került naplóba.' : 'Lezárva, a szolgálati napló elkészült.');
      onChange?.();
    });
  };
}

async function pageSzolgalat(main) {
  main.innerHTML = `<div class="page-head"><h2>🦺 Szolgálat</h2></div>
    <p class="intro">Lépj szolgálatba, amikor elkezdesz dolgozni, és zárd le, amikor végeztél. A szolgálati napló magától elkészül, és a Discordon is látszik, ki van bent.</p>
    <div id="duty"></div>
    <div class="two"><section class="panel"><h3>Most szolgálatban</h3><div class="onduty" id="on"></div></section>
    <section class="panel"><h3>Legutóbbi szolgálataim</h3><div id="mine"></div></section></div>
    ${USER.isStaff ? '<section class="panel"><h3>Szolgálatok az elmúlt 14 napban</h3><div id="log"><div class="skeleton"></div></div></section>' : ''}`;
  const reload = () => { RZ.clear(); pageSzolgalat(main); };
  const d = await dutyWidget(document.getElementById('duty'), reload);
  if (!d) return;
  document.getElementById('on').innerHTML = d.lista.length ? d.lista.map(p => `<div class="p"><span class="cs">${esc(p.callsign || '—')}</span><span style="flex:1"><b>${esc(p.nev)}</b><br><span class="small muted">${p.position ? esc(p.position) + ' · ' : ''}${fmt.time(p.kezdete)} óta (${RZ.dur(Date.now() - p.kezdete)})${p.forras === 'jatek' ? ' · 🎮' : ''}</span></span>${p.rendszam ? RZ.plate(p.rendszam) : ''}${USER.isStaff && p.user_id !== USER.id ? `<button class="linkbtn danger" data-close="${p.id}" title="Lezárás">Lezár</button>` : ''}</div>`).join('') : '<p class="muted" style="margin:0">Most senki sincs szolgálatban.</p>';
  document.getElementById('on').onclick = e => {
    const id = e.target.closest('[data-close]')?.dataset.close; if (!id) return;
    if (!confirm('Lezárod a kolléga szolgálatát? A naplóba „vezető által lezárva” megjegyzéssel kerül.')) return;
    RZ.busy(e.target, async () => { await api('/szolgalat/ki', { method: 'POST', body: { id } }); toast('Lezárva.'); reload(); });
  };
  const row = s => `<tr><td>${fmt.dt(s.kezdete)}</td><td>${s.vege ? RZ.dur(s.vege - s.kezdete) : '<span class="badge approved">folyamatban</span>'}</td><td>${s.rendszam ? esc(s.rendszam) : '—'}</td><td class="hide-sm">${esc(s.megjegyzes || '')}${s.lezarta ? ` <span class="small muted">(lezárta: ${esc(s.lezarta)})</span>` : ''}</td></tr>`;
  document.getElementById('mine').innerHTML = d.sajat.length ? `<table class="users"><thead><tr><th>Kezdete</th><th>Óra</th><th>Jármű</th><th class="hide-sm">Megjegyzés</th></tr></thead><tbody>${d.sajat.map(row).join('')}</tbody></table>` : '<p class="muted" style="margin:0">Még nem léptél szolgálatba az oldalon.</p>';
  if (USER.isStaff) {
    const l = await api('/szolgalat/naplo').catch(() => ({ rows: [] }));
    const sum = {};
    for (const s of l.rows) if (s.vege) sum[s.nev] = (sum[s.nev] || 0) + Math.min(s.vege - s.kezdete, 12 * 3600e3);
    document.getElementById('log').innerHTML = l.rows.length
      ? `<div class="specs" style="margin-bottom:12px">${Object.entries(sum).sort((a, b) => b[1] - a[1]).map(([n, ms]) => `<span><b>${esc(n)}</b> ${RZ.dur(ms)} ó</span>`).join('')}</div>
         <table class="users"><thead><tr><th>Dolgozó</th><th>Kezdete</th><th>Óra</th><th>Jármű</th><th class="hide-sm">Forrás</th></tr></thead><tbody>${l.rows.map(s => `<tr><td>${esc(s.nev)}</td><td>${fmt.dt(s.kezdete)}</td><td>${s.vege ? RZ.dur(s.vege - s.kezdete) : '<span class="badge approved">bent</span>'}</td><td>${esc(s.rendszam || '—')}</td><td class="hide-sm">${s.forras === 'jatek' ? '🎮 játék' : '🌐 web'}${s.lezarta ? ' · vezető zárta' : ''}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted" style="margin:0">Az elmúlt 14 napban nem volt szolgálat.</p>';
  }
}

// ── Munkalapok ───────────────────────────────────────────────────────
async function pageMunkalapok(main) {
  const id = RZ.sub();
  if (id) return munkalapReszlet(main, id);
  main.innerHTML = `<div class="page-head"><h2>🛠️ Munkalapok</h2>${USER.isStaff ? '<button class="btn" id="mNew">＋ Új munkalap</button>' : ''}</div>
    <p class="intro">A kiadott feladatok. Vedd át, amit elvégzel, a végén írd le, mit csináltál, és csatolj fotót. A vezetőség jóváhagyása után bónusz jár érte.</p>
    <div class="toolbar"><div class="seg" role="group" aria-label="Szűrés" id="mSeg">${[['aktiv', 'Aktív'], ['enyem', 'Enyém'], ['nyitott', 'Átvehető'], ['kesz', 'Jóváhagyásra vár'], ['elfogadva', 'Elfogadva']].map(([k, l], i) => `<button type="button" data-f="${k}" aria-pressed="${i === 0}">${l}</button>`).join('')}</div></div>
    <div class="wcards" id="mList"><div class="skeleton"></div></div>`;
  let D, f = 'aktiv';
  const list = document.getElementById('mList');
  const show = () => {
    const rows = D.rows.filter(m => f === 'aktiv' ? m.allapot !== 'elfogadva' : f === 'enyem' ? m.felelos === USER.id && m.allapot !== 'elfogadva' : m.allapot === f);
    list.innerHTML = rows.length ? rows.map(m => `<a class="wcard p-${m.prioritas}" href="#munkalapok/${m.id}">
      <span class="num">${esc(m.szam)} · ${RZ.ML_PRIO[m.prioritas]}</span><h4>${esc(m.cim)}</h4>
      ${m.helyszin ? `<span class="small muted">📍 ${esc(m.helyszin)}</span>` : ''}
      <div class="row2"><span class="badge st st-${m.allapot}">${RZ.ML_ALLAPOT[m.allapot]}</span>${m.felelos_nev ? `<span>👷 ${esc(m.felelos_nev)}</span>` : ''}${m.hatarido ? `<span>⏰ ${esc(m.hatarido.replace('T', ' '))}</span>` : ''}${m.kep_url ? '<span>📷</span>' : ''}</div></a>`).join('')
      : `<div class="empty" style="grid-column:1/-1"><strong>Nincs itt munkalap.</strong>${f === 'nyitott' ? 'Ha a vezetőség kiad egy feladatot, itt veheted át.' : ''}</div>`;
  };
  document.getElementById('mSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; f = b.dataset.f; document.querySelectorAll('#mSeg button').forEach(x => x.setAttribute('aria-pressed', x === b)); show(); };
  try { D = await api('/munkalapok'); } catch (err) { list.innerHTML = `<div class="empty">${esc(err.message)}</div>`; return; }
  show();
  if (USER.isStaff) document.getElementById('mNew').onclick = () => munkalapUjDialog(D.dolgozok, () => pageMunkalapok(main));
}

async function mapPicker(el, start, onPick) {
  el.style.height = '260px';
  let pick = start;
  const m = await MKTerkep.create(el, { onView: () => paint(), onClick: w => { pick = w; paint(); onPick(w); } });
  el.classList.add('pick');
  function paint() { m.layer.innerHTML = pick ? MKTerkep.pin(pick, m.px, '#ee7203') : ''; }
  if (start) m.fit([start[0] - 150, start[1] - 150, start[0] + 150, start[1] + 150], 0);
  paint();
  return m;
}

function munkalapUjDialog(dolgozok, done, pre = {}) {
  openDialog('Új munkalap', `<form class="form" id="mlForm">
    <div class="field"><label>Feladat <span class="req">*</span></label><input name="cim" required maxlength="150" value="${esc(pre.cim || '')}" placeholder="pl. Kátyúzás a Fő utcán"></div>
    <div class="field"><label>Részletek</label><textarea name="leiras" rows="3" maxlength="3000">${esc(pre.leiras || '')}</textarea></div>
    <div class="row"><div class="field"><label>Helyszín</label><input name="helyszin" maxlength="200" value="${esc(pre.helyszin || '')}"></div>
      <div class="field"><label>Prioritás</label><select name="prioritas">${Object.entries(RZ.ML_PRIO).map(([k, v]) => `<option value="${k}" ${k === 'normal' ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div class="row"><div class="field"><label>Felelős</label><select name="felelos">${RZ.dolgozoOpts(dolgozok, '', '— bárki átveheti —')}</select></div>
      <div class="field"><label>Határidő</label><input type="datetime-local" name="hatarido"></div></div>
    <div class="field"><span class="lbl">Hely a térképen (nem kötelező)</span><div id="mlMap"></div></div>
    <div class="form-actions"><button class="btn">Kiadás</button><span class="small muted">A Discord #feladatok csatornába is kikerül, a felelős DM-et kap.</span></div></form>`, true);
  let xz = null;
  mapPicker(document.getElementById('mlMap'), null, w => { xz = w; });
  document.getElementById('mlForm').onsubmit = ev => {
    ev.preventDefault();
    const b = Object.fromEntries(new FormData(ev.target));
    if (xz) { b.x = xz[0]; b.z = xz[1]; }
    RZ.busy(ev.target.querySelector('.btn'), async () => { const r = await api('/munkalap', { method: 'POST', body: b }); dlg.close(); toast(`${r.szam} kiadva.`); done?.(r); });
  };
}

async function munkalapReszlet(main, id) {
  let D;
  try { D = await api('/munkalapok?id=' + encodeURIComponent(id)); } catch (err) { main.innerHTML = `<p><a href="#munkalapok">← Munkalapok</a></p><div class="empty">${esc(err.message)}</div>`; return; }
  const m = D.munkalap, sajat = m.felelos === USER.id;
  const dolgozok = USER.isStaff ? (await api('/munkalapok')).dolgozok : [];
  const act = [];
  if (m.allapot === 'nyitott' || (m.allapot === 'kiosztva' && sajat)) act.push('<button class="btn" data-a="atvesz">Átveszem</button>');
  if (sajat && m.allapot === 'folyamatban') act.push('<button class="btn green" data-a="kesz">Elkészült</button>');
  if ((sajat || USER.isStaff) && ['kiosztva', 'folyamatban'].includes(m.allapot)) act.push('<button class="btn ghost" data-a="lemond">Visszaadom</button>');
  if (USER.isStaff && m.allapot === 'kesz') act.push('<button class="btn green" data-a="elfogad">Elfogadom</button><button class="btn red" data-a="vissza">Visszaküldöm</button>');
  if (USER.isStaff && !['kesz', 'elfogadva'].includes(m.allapot)) act.push(`<select id="mKiad" style="width:auto">${RZ.dolgozoOpts(dolgozok, m.felelos || '', '— nincs felelős —')}</select><button class="btn ghost" data-a="kiad">Kiosztás</button>`);
  if (USER.isStaff) act.push('<button class="linkbtn danger" data-a="torol">Visszavonás</button>');
  main.innerHTML = `<p><a href="#munkalapok">← Munkalapok</a></p>
    <div class="page-head"><div><span class="muted">${esc(m.szam)} · ${RZ.ML_PRIO[m.prioritas]}</span><h2 style="margin:2px 0 0">${esc(m.cim)}</h2></div><span class="badge st st-${m.allapot}" style="font-size:.95rem">${RZ.ML_ALLAPOT[m.allapot]}</span></div>
    <div class="two" style="margin-top:16px">
      <section class="panel"><dl class="kv">
        <dt>Kiadta</dt><dd>${esc(m.kiadta_nev || '—')}, ${fmt.dt(m.letrehozva)}</dd>
        <dt>Felelős</dt><dd>${esc(m.felelos_nev || 'bárki átveheti')}</dd>
        ${m.helyszin ? `<dt>Helyszín</dt><dd>${esc(m.helyszin)}</dd>` : ''}
        ${m.hatarido ? `<dt>Határidő</dt><dd>${esc(m.hatarido.replace('T', ' '))}</dd>` : ''}
        ${m.atvett_at ? `<dt>Átvéve</dt><dd>${fmt.dt(m.atvett_at)}</dd>` : ''}
        ${m.kesz_at ? `<dt>Elkészült</dt><dd>${fmt.dt(m.kesz_at)}</dd>` : ''}
      </dl>${m.leiras ? `<div class="text" style="white-space:pre-wrap;margin-top:12px">${esc(m.leiras)}</div>` : ''}
      ${m.jelentes ? `<div class="callout green" style="margin-top:14px"><div><b>Elvégzett munka</b><div style="white-space:pre-wrap">${esc(m.jelentes)}</div></div></div>` : ''}
      ${m.kep_url ? `<a href="${esc(m.kep_url)}" target="_blank" rel="noopener"><img class="thumb" src="${esc(m.kep_url)}" alt="Fotó az elvégzett munkáról" style="margin-top:12px"></a>` : ''}
      ${m.dontes_megj ? `<div class="note ${m.allapot === 'elfogadva' ? 'approved' : 'rejected'}" style="margin-top:12px"><b>${m.allapot === 'elfogadva' ? 'Elfogadva' : 'Visszaküldve'}</b> – ${esc(m.dontes_by || '')}: ${esc(m.dontes_megj)}</div>` : ''}
      <div class="quick" style="margin:16px 0 0">${act.join('')}</div></section>
      <section class="panel" style="padding:0;overflow:hidden">${m.x != null && m.letrehozva >= OSM_ATTER ? '<div id="mMap" style="height:100%;min-height:320px;border:0;border-radius:0"></div>' : '<div class="empty" style="margin:22px">Nincs megjelölve a térképen.</div>'}</section>
    </div>`;
  if (m.x != null && m.letrehozva >= OSM_ATTER) {
    const mp = await MKTerkep.create(document.getElementById('mMap'), { onView: () => { mp && (mp.layer.innerHTML = MKTerkep.pin([m.x, m.z], mp.px, '#dc2626')); } });
    mp.fit([m.x - 120, m.z - 120, m.x + 120, m.z + 120], 0); mp.layer.innerHTML = MKTerkep.pin([m.x, m.z], mp.px, '#dc2626');
  }
  const reload = () => munkalapReszlet(main, id);
  const muv = (body, msg) => api('/munkalap/muvelet', { method: 'POST', ...(body instanceof FormData ? { form: body } : { body: { id, ...body } }) }).then(() => { toast(msg); reload(); });
  main.querySelector('.quick').onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'atvesz') RZ.busy(e.target, () => muv({ muvelet: 'atvesz' }, 'Átvetted. Ha kész, nyomd meg az „Elkészült” gombot.'));
    if (a === 'lemond' && confirm('Visszaadod? Újra átvehető lesz.')) RZ.busy(e.target, () => muv({ muvelet: 'lemond' }, 'Visszaadva.'));
    if (a === 'kiad') RZ.busy(e.target, () => muv({ muvelet: 'kiad', felelos: document.getElementById('mKiad').value }, 'Kiosztva.'));
    if (a === 'torol' && confirm('Visszavonod a munkalapot?')) RZ.busy(e.target, () => api('/munkalap/muvelet', { method: 'POST', body: { id, muvelet: 'torol' } }).then(() => { toast('Visszavonva.'); location.hash = '#munkalapok'; }));
    if (a === 'elfogad' || a === 'vissza') {
      const ok = a === 'elfogad';
      openDialog(ok ? 'Elfogadás' : 'Visszaküldés', `<form class="form" id="dF"><div class="field"><label>${ok ? 'Megjegyzés (nem kötelező)' : 'Mit kell még megcsinálni? *'}</label><textarea name="megj" ${ok ? '' : 'required'} maxlength="1000"></textarea></div><div class="form-actions"><button class="btn ${ok ? 'green' : 'red'}">${ok ? 'Elfogadom' : 'Visszaküldöm'}</button></div></form>`);
      document.getElementById('dF').onsubmit = ev => { ev.preventDefault(); RZ.busy(ev.target.querySelector('.btn'), () => muv({ muvelet: 'dontes', elfogad: ok, megj: ev.target.megj.value }, ok ? 'Elfogadva.' : 'Visszaküldve.').then(() => dlg.close())); };
    }
    if (a === 'kesz') {
      openDialog('Munkalap lezárása', `<form class="form" id="kF"><div class="field"><label>Mit végeztél el? <span class="req">*</span></label><textarea name="jelentes" required maxlength="2000" placeholder="pl. 2 kátyú kijavítva hidegaszfalttal, a terület letakarítva."></textarea></div>${RZ.fileBox('Fotó a kész munkáról (ajánlott)')}<div class="form-actions"><button class="btn green">Beküldés jóváhagyásra</button></div></form>`);
      const f = document.getElementById('kF'); RZ.bindFile(f);
      f.onsubmit = ev => {
        ev.preventDefault();
        const fd = new FormData(f); fd.append('id', id); fd.append('muvelet', 'kesz');
        if (!f.file.files[0]) fd.delete('file');
        RZ.busy(f.querySelector('.btn'), () => muv(fd, 'Beküldve, a vezetőség jóváhagyására vár.').then(() => dlg.close()));
      };
    }
  };
}

// ── Járműpark ────────────────────────────────────────────────────────
const specsHtml = a => !a ? '' : `<div class="specs">${[a.ules != null && `${a.ules} ülés`, a.loero && `${a.loero} LE`, a.hajtas, a.vmax && `~${a.vmax} km/h`, a.tank && `${a.tank} L tank`, a.hossz && `${String(a.hossz).replace('.', ',')} m`, ...(a.extra || []).map(x => ({ Villogok: 'villogók', funyiro: 'kasza', Trailer: 'vontatás', Trailer2: 'pótkocsi', Asfalt: 'aszfaltozó', roller: 'henger' }[x] || x))].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('')}</div>`;

async function pageJarmuvek(main) {
  const id = RZ.sub();
  if (id) return jarmuReszlet(main, id);
  main.innerHTML = `<div class="page-head"><h2>🚐 Járművek</h2>${USER.isStaff ? '<div style="display:flex;gap:8px"><button class="btn ghost" id="jTip">Típusok</button><button class="btn" id="jNew">＋ Jármű</button></div>' : ''}</div>
    <p class="intro">A mérnökség járművei. Aki egy autó felelőse, az naplózza az útjait. Szolgálatba lépéskor is kiválaszthatod, melyikkel mész.</p>
    <div class="toolbar"><input id="jQ" type="search" placeholder="Keresés rendszámra, típusra, felelősre…" style="max-width:320px"><select id="jK" style="width:auto"><option value="">Minden kategória</option></select><span class="small muted" id="jN"></span></div>
    <div class="wcards" id="jList"><div class="skeleton"></div></div>`;
  let D;
  try { D = await api('/jarmuvek'); } catch (err) { document.getElementById('jList').innerHTML = `<div class="empty">${esc(err.message)}</div>`; return; }
  const all = [...D.jarmuvek].sort((a, b) => (b.felelos === USER.id) - (a.felelos === USER.id) || String(a.tipus_nev).localeCompare(b.tipus_nev, 'hu') || a.rendszam.localeCompare(b.rendszam));
  const kSel = document.getElementById('jK');
  kSel.innerHTML += [...new Set(all.map(j => j.kategoria).filter(Boolean))].sort().map(k => `<option>${esc(k)}</option>`).join('');
  const card = j => `<a class="wcard" href="#jarmuvek/${j.id}" style="border-left-color:${j.allapot === 'aktiv' ? 'var(--zold)' : j.allapot === 'selejt' ? 'var(--beton-3)' : 'var(--kozut)'}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">${RZ.plate(j.rendszam)}<span class="small">${RZ.J_ALLAPOT[j.allapot] || ''}</span></div>
      <h4>${esc(j.tipus_nev || '?')}${j.evjarat ? ` <span class="muted" style="font-weight:500">(${j.evjarat})</span>` : ''}</h4>
      <div class="row2"><span>👤 ${j.felelos === USER.id ? '<b>Te</b>' : esc(j.felelos_nev || 'nincs felelőse')}</span><span>🧭 ${RZ.km(j.km)}</span></div>
      ${j.vezeti ? `<div class="row2"><span class="badge approved">Úton: ${esc(j.vezeti)}</span></div>` : ''}</a>`;
  const show = () => {
    const q = document.getElementById('jQ').value.trim().toLowerCase().replace(/[\s-]/g, ''), k = kSel.value;
    const list = all.filter(j => (!k || j.kategoria === k) && (!q || [j.rendszam, j.tipus_nev, j.felelos_nev].some(v => String(v || '').toLowerCase().replace(/[\s-]/g, '').includes(q))));
    document.getElementById('jN').textContent = `${list.length} / ${all.length} jármű`;
    document.getElementById('jList').innerHTML = list.length ? list.map(card).join('')
      : `<div class="empty" style="grid-column:1/-1"><strong>${all.length ? 'Nincs találat.' : 'Még nincs jármű felvéve.'}</strong>${!all.length && USER.isStaff ? 'A „＋ Jármű” gombbal add hozzá: válaszd ki a típust, írd be a rendszámot és a felelőst.' : ''}</div>`;
  };
  document.getElementById('jQ').oninput = show; kSel.onchange = show; show();
  if (USER.isStaff) {
    document.getElementById('jNew').onclick = () => jarmuDialog(D, null, () => pageJarmuvek(main));
    document.getElementById('jTip').onclick = () => tipusDialog(D, () => pageJarmuvek(main));
  }
}

function tipusOpts(D, sel) {
  const by = {};
  for (const t of D.tipusok) (by[t.kategoria || 'Egyéb'] ||= []).push(t);
  return Object.entries(by).map(([k, ts]) => `<optgroup label="${esc(k)}">${ts.map(t => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.nev)}${t.evjarat ? ` (${t.evjarat})` : ''}</option>`).join('')}</optgroup>`).join('');
}

function jarmuDialog(D, j, done) {
  openDialog(j ? `${j.rendszam} szerkesztése` : 'Új jármű', `<form class="form" id="jF">
    <div class="field"><label>Típus <span class="req">*</span></label><select name="tipus_id" required>${tipusOpts(D, j?.tipus_id)}</select></div>
    <div id="jSpec"></div>
    <div class="row"><div class="field"><label>Rendszám <span class="req">*</span></label><input name="rendszam" required maxlength="12" value="${esc(j?.rendszam || '')}" placeholder="MKZ-001" style="text-transform:uppercase"></div>
      <div class="field"><label>Felelős (kié a kocsi)</label><select name="felelos">${RZ.dolgozoOpts(D.dolgozok, j?.felelos || '')}</select></div></div>
    <div class="row"><div class="field"><label>Km-óra</label><input name="km" type="number" min="0" step="1" value="${j ? Math.round(j.km || 0) : ''}" placeholder="0"></div>
      <div class="field"><label>Állapot</label><select name="allapot">${Object.entries(D.allapotok).map(([k, v]) => `<option value="${k}" ${k === (j?.allapot || 'aktiv') ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div class="field"><label>Megjegyzés</label><input name="megjegyzes" maxlength="500" value="${esc(j?.megjegyzes || '')}"></div>
    <div class="form-actions"><button class="btn">Mentés</button>${j ? '<button type="button" class="linkbtn danger" id="jDel">Kivezetés a nyilvántartásból</button>' : ''}</div></form>`);
  const f = document.getElementById('jF');
  const spec = () => { const t = D.tipusok.find(x => x.id === f.tipus_id.value); document.getElementById('jSpec').innerHTML = t ? specsHtml(t.adatok) + (t.modell_nev ? `<div class="small muted" style="margin-top:4px">Játékbeli modell: <code class="cp">${esc(t.modell_nev)}</code></div>` : '') : ''; };
  f.tipus_id.onchange = spec; spec();
  f.onsubmit = ev => {
    ev.preventDefault();
    const b = Object.fromEntries(new FormData(f)); if (j) b.id = j.id;
    RZ.busy(f.querySelector('.btn'), async () => { await api('/jarmu', { method: 'POST', body: b }); dlg.close(); toast('Mentve.' + (b.felelos && b.felelos !== j?.felelos ? ' A felelős DM-et kapott.' : '')); done?.(); });
  };
  document.getElementById('jDel')?.addEventListener('click', e => { if (confirm('Biztosan kivezeted? A napló megmarad, de a jármű eltűnik a listából.')) RZ.busy(e.target, async () => { await api('/jarmu/torles', { method: 'POST', body: { id: j.id } }); dlg.close(); toast('Kivezetve.'); location.hash = '#jarmuvek'; }); });
}

function tipusDialog(D, done) {
  const row = t => `<tr><td><b>${esc(t.nev)}</b>${t.evjarat ? ` (${t.evjarat})` : ''}<br><span class="small muted">${esc(t.kategoria || '')}${t.modell_nev ? ` · ${esc(t.modell_nev)}` : ''}</span></td><td class="hide-sm">${specsHtml(t.adatok)}</td><td><button class="linkbtn" data-e="${t.id}">Szerkesztés</button></td></tr>`;
  openDialog('Járműtípusok', `<p class="muted" style="margin-top:0">A típusok a játék MKOZUTFrakcio mappájából jönnek, pontos modellnévvel. Itt átnevezheted őket, vagy újat vehetsz fel.</p>
    <table class="users"><tbody>${D.tipusok.map(row).join('')}</tbody></table>
    <form class="form" id="tF" style="margin-top:16px"><h4 style="margin:0" id="tT">Új típus</h4><input type="hidden" name="id">
      <div class="row"><div class="field"><label>Név *</label><input name="nev" required maxlength="80"></div><div class="field"><label>Évjárat</label><input name="evjarat" type="number" min="1950" max="2100"></div></div>
      <div class="row"><div class="field"><label>Kategória</label><select name="kategoria">${D.kategoriak.map(k => `<option>${esc(k)}</option>`).join('')}</select></div><div class="field"><label>Játékbeli modellnév</label><input name="modell_nev" maxlength="120"></div></div>
      <div class="form-actions"><button class="btn">Mentés</button><button type="button" class="linkbtn danger" id="tDel" hidden>Törlés</button></div></form>`, true);
  const f = document.getElementById('tF');
  document.getElementById('dlgBody').querySelector('table').onclick = e => {
    const t = D.tipusok.find(x => x.id === e.target.closest('[data-e]')?.dataset.e); if (!t) return;
    for (const k of ['id', 'nev', 'evjarat', 'kategoria', 'modell_nev']) f[k].value = t[k] ?? '';
    document.getElementById('tT').textContent = t.nev + ' szerkesztése'; document.getElementById('tDel').hidden = false; f.nev.focus();
  };
  f.onsubmit = ev => { ev.preventDefault(); RZ.busy(f.querySelector('.btn'), async () => { await api('/jarmu/tipus', { method: 'POST', body: Object.fromEntries(new FormData(f)) }); dlg.close(); toast('Mentve.'); done?.(); }); };
  document.getElementById('tDel').onclick = e => RZ.busy(e.target, async () => { await api('/jarmu/tipus', { method: 'POST', body: { id: f.id.value, torol: true } }); dlg.close(); toast('Törölve.'); done?.(); });
}

async function jarmuReszlet(main, id) {
  let D, L;
  try { [D, L] = await Promise.all([api('/jarmu?id=' + encodeURIComponent(id)), api('/jarmuvek')]); }
  catch (err) { main.innerHTML = `<p><a href="#jarmuvek">← Járművek</a></p><div class="empty">${esc(err.message)}</div>`; return; }
  const j = D.jarmu, tip = L.tipusok.find(t => t.id === j.tipus_id), lj = L.jarmuvek.find(x => x.id === j.id);
  const s = D.stat;
  main.innerHTML = `<p><a href="#jarmuvek">← Járművek</a></p>
    <div class="page-head"><div><div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">${RZ.plate(j.rendszam)}<h2 style="margin:0">${esc(j.tipus_nev || '')}${j.evjarat ? ` <span class="muted" style="font-weight:500">(${j.evjarat})</span>` : ''}</h2></div>
      <p class="muted" style="margin:6px 0 0">${RZ.J_ALLAPOT[j.allapot] || ''} · Felelős: <b>${esc(j.felelos_nev || 'nincs')}</b>${lj?.vezeti ? ` · most úton: <b>${esc(lj.vezeti)}</b>` : ''}</p>${specsHtml(tip?.adatok)}</div>
      <div class="quick" style="margin:0"><button class="btn" data-a="ut">🛣️ Út rögzítése</button><button class="btn ghost" data-a="serules">⚠️ Hiba / sérülés</button>${D.staff ? '<button class="btn ghost" data-a="szerviz">🛠️ Szerviz</button><button class="btn ghost" data-a="edit">Szerkesztés</button>' : ''}</div></div>
    <div class="stats" style="margin-top:18px">
      <div class="stat"><b>${RZ.km(j.km)}</b><span>km-óra</span></div>
      <div class="stat"><b>${s.utak}</b><span>naplózott út (${RZ.km(s.ut_km)})</span></div>
      <div class="stat"><b>${String(s.liter).replace('.', ',')} L</b><span>tankolva (${RZ.ft(s.uzemanyag_ft)})</span></div>
      <div class="stat"><b>${s.fogyasztas != null ? String(s.fogyasztas).replace('.', ',') : '—'}</b><span>L / 100 km</span></div>
      <div class="stat"><b>${RZ.ft(s.szerviz_ft)}</b><span>szervizköltség</span></div>
    </div>
    <div class="two"><section class="panel"><h3>Napló</h3><div class="timeline" id="tl"></div></section>
    <section class="panel"><h3>Tankolások</h3>${D.tankolasok.length ? `<table class="users"><thead><tr><th>Dátum</th><th>Ki</th><th>Liter</th><th>Összeg</th></tr></thead><tbody>${D.tankolasok.map(t => `<tr><td>${esc(t.datum || fmt.date(t.ido))}</td><td>${esc(t.nev)}</td><td>${String(t.liter).replace('.', ',')}</td><td>${RZ.ft(t.osszeg)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted" style="margin:0">A Tankolás naplóban erre a rendszámra rögzített tankolások jelennek meg itt.</p>'}</section></div>`;
  document.getElementById('tl').innerHTML = D.naplo.length ? D.naplo.map(n => {
    const [ic, lbl] = RZ.N_TIPUS[n.tipus] || ['•', n.tipus];
    const det = n.tipus === 'ut' ? `${esc(n.honnan || '')}${n.honnan ? ' → ' : ''}${esc(n.hova || '')}${n.km != null ? ` · <b>${RZ.km(n.km)}</b>` : ''}${n.km_veg != null ? ` <span class="muted">(óra: ${RZ.km(n.km_veg)})</span>` : ''}` : esc(n.leiras || '');
    const del = D.staff || (n.user_id === USER.id && Date.now() - n.ido < 864e5);
    return `<div class="ev"><span class="ic">${ic}</span><div><b>${lbl}</b> <span class="small muted">${esc(n.nev || '')}, ${fmt.dt(n.ido)}</span><div class="small">${det}${n.osszeg ? ` · ${RZ.ft(n.osszeg)}` : ''}${n.tipus === 'ut' && n.leiras && n.leiras !== 'Szolgálat közbeni út' ? `<br>${esc(n.leiras)}` : ''}</div>${n.kep_url ? `<a href="${esc(n.kep_url)}" target="_blank" rel="noopener" class="small">📷 fotó</a>` : ''}</div>${del ? `<button class="linkbtn danger" data-del="${n.id}" title="Törlés">×</button>` : '<span></span>'}</div>`;
  }).join('') : '<p class="muted" style="margin:0">Még nincs bejegyzés.</p>';
  const reload = () => jarmuReszlet(main, id);
  document.getElementById('tl').onclick = e => { const d = e.target.closest('[data-del]')?.dataset.del; if (d && confirm('Törlöd a bejegyzést?')) RZ.busy(e.target, async () => { await api('/jarmu/naplo/torles', { method: 'POST', body: { id: d } }); reload(); }); };
  main.querySelector('.quick').onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'edit') return jarmuDialog(L, j, reload);
    const forms = {
      ut: `<div class="row"><div class="field"><label>Honnan</label><input name="honnan" maxlength="120" placeholder="telep"></div><div class="field"><label>Hová <span class="req">*</span></label><input name="hova" required maxlength="200"></div></div>
        <div class="row"><div class="field"><label>Km-óra induláskor</label><input name="km_kezd" type="number" min="0" step="1" value="${Math.round(j.km || 0)}"></div><div class="field"><label>Km-óra érkezéskor</label><input name="km_veg" type="number" min="0" step="1"></div></div>
        <div class="field"><label>Cél / megjegyzés</label><input name="leiras" maxlength="300" placeholder="pl. táblacsere"></div>`,
      serules: `<div class="field"><label>Mi történt? <span class="req">*</span></label><textarea name="leiras" required maxlength="1500"></textarea></div><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="hasznalhatatlan" value="1" style="width:auto"> A jármű most nem használható</label>${RZ.fileBox()}`,
      szerviz: `<div class="field"><label>Elvégzett munka <span class="req">*</span></label><textarea name="leiras" required maxlength="1500"></textarea></div><div class="field"><label>Költség (Ft)</label><input name="osszeg" type="number" min="0" step="1"></div><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="kesz" value="1" style="width:auto" checked> A jármű újra használható</label>${RZ.fileBox()}`,
    };
    openDialog(`${RZ.N_TIPUS[a][1]} · ${j.rendszam}`, `<form class="form" id="nF">${forms[a]}<div class="form-actions"><button class="btn">Rögzítés</button></div></form>`);
    const f = document.getElementById('nF'); RZ.bindFile(f);
    f.onsubmit = ev => {
      ev.preventDefault();
      const fd = new FormData(f); fd.append('jarmu_id', j.id); fd.append('tipus', a);
      if (f.file && !f.file.files[0]) fd.delete('file');
      RZ.busy(f.querySelector('.btn'), async () => { await api('/jarmu/naplo', { method: 'POST', form: fd }); dlg.close(); toast('Rögzítve.'); reload(); });
    };
  };
}

// ── Képzések ─────────────────────────────────────────────────────────
async function pageKepzesek(main) {
  const id = RZ.sub();
  if (id) return kepzesKitoltes(main, id);
  main.innerHTML = `<div class="page-head"><h2>🎓 Képzések</h2>${USER.isStaff ? '<div style="display:flex;gap:8px"><button class="btn ghost" id="kRes">Eredmények</button><button class="btn" id="kNew">＋ Új képzés</button></div>' : ''}</div>
    <p class="intro">Olvasd el a tananyagot, majd töltsd ki a vizsgát. Ha sikerül, a bot azonnal megadja a képesítés rangját a Discordon.</p>
    <div class="wcards" id="kList"><div class="skeleton"></div></div>`;
  let D;
  try { D = await api('/kepzesek'); } catch (err) { document.getElementById('kList').innerHTML = `<div class="empty">${esc(err.message)}</div>`; return; }
  document.getElementById('kList').innerHTML = D.rows.length ? D.rows.map(k => {
    const s = k.sajat;
    const st = k.van_rangja || s?.sikeres ? '<span class="badge approved">✅ Megvan</span>' : k.ujra ? `<span class="badge rejected">Újra: ${fmt.dt(k.ujra)}</span>` : s ? `<span class="badge pending">Legjobb: ${s.legjobb}%</span>` : '';
    return `<div class="wcard" style="border-left-color:${k.van_rangja || s?.sikeres ? 'var(--zold)' : 'var(--tabla)'}">
      <span class="num">${k.kerdes_db} kérdés · ${k.kuszob}% kell${k.aktiv ? '' : ' · <b>REJTETT</b>'}</span><h4>${esc(k.cim)}</h4>
      ${k.leiras ? `<span class="small muted">${esc(k.leiras)}</span>` : ''}
      <div class="row2">${k.role_nev ? `<span class="badge">🏅 ${esc(k.role_nev)}</span>` : ''}${st}</div>
      <div class="row2" style="margin-top:4px"><a class="btn sm" href="#kepzesek/${k.id}">${s?.sikeres ? 'Újra kitöltöm' : 'Vizsga'}</a>${USER.isStaff ? `<button class="btn sm ghost" data-edit="${k.id}">Szerkesztés</button>` : ''}</div></div>`;
  }).join('') : `<div class="empty" style="grid-column:1/-1"><strong>Még nincs képzés.</strong>${USER.isStaff ? 'Hozz létre egyet, és kösd hozzá egy képesítés-ranghoz (pl. Síkosságmentesítő).' : ''}</div>`;
  if (!USER.isStaff) return;
  const reload = () => pageKepzesek(main);
  document.getElementById('kNew').onclick = () => kepzesEditor(D, null, reload);
  document.getElementById('kList').onclick = e => { const k = D.rows.find(x => x.id === e.target.closest('[data-edit]')?.dataset.edit); if (k) kepzesEditor(D, k, reload); };
  document.getElementById('kRes').onclick = async () => {
    const r = await api('/kepzes/eredmenyek');
    openDialog('Vizsgaeredmények', r.rows.length ? `<table class="users"><thead><tr><th>Dolgozó</th><th>Képzés</th><th>Eredmény</th><th>Mikor</th></tr></thead><tbody>${r.rows.map(x => `<tr><td>${esc(x.nev)}</td><td>${esc(x.cim || '')}</td><td>${x.sikeres ? '✅' : '❌'} ${x.pont}/${x.max} (${x.szazalek}%)${x.rang && x.rang !== 'kiosztva' ? `<br><span class="small" style="color:var(--piros)">${esc(x.rang)}</span>` : ''}</td><td>${fmt.dt(x.ido)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Még senki nem vizsgázott.</p>', true);
  };
}

function kepzesEditor(D, k, done) {
  let Q = k ? JSON.parse(JSON.stringify(k.kerdesek)) : [{ k: '', v: ['', ''], h: 0 }];
  openDialog(k ? 'Képzés szerkesztése' : 'Új képzés', `<form class="form" id="keF">
    <div class="row"><div class="field"><label>Cím *</label><input name="cim" required maxlength="120" value="${esc(k?.cim || '')}"></div>
      <div class="field"><label>Képesítés-rang sikeres vizsgáért</label><select name="role_id"><option value="">— nincs —</option>${D.qualRoles.map(r => `<option value="${r.id}" ${r.id === k?.role_id ? 'selected' : ''} ${r.assignable === false ? 'disabled' : ''}>${esc(r.name)}${r.assignable === false ? ' (a bot nem tudja kiosztani)' : ''}</option>`).join('')}</select></div></div>
    <div class="field"><label>Rövid leírás</label><input name="leiras" maxlength="1000" value="${esc(k?.leiras || '')}"></div>
    <div class="field"><label>Tananyag (a vizsga előtt jelenik meg)</label><textarea name="anyag" rows="5" maxlength="8000">${esc(k?.anyag || '')}</textarea></div>
    <div class="row"><div class="field"><label>Sikeres, ha legalább (%)</label><input name="kuszob" type="number" min="1" max="100" value="${k?.kuszob ?? 80}"></div>
      <div class="field"><label>Újrapróbálás bukás után (óra)</label><input name="varakozas_ora" type="number" min="0" max="720" value="${k?.varakozas_ora ?? 24}"></div></div>
    <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="aktiv" style="width:auto" ${!k || k.aktiv ? 'checked' : ''}> Látható a dolgozóknak</label>
    <h4 style="margin:8px 0 0">Kérdések <span class="small muted">(jelöld be a helyes választ)</span></h4><div id="qs" style="display:grid;gap:10px"></div>
    <button type="button" class="btn ghost sm" id="qAdd" style="justify-self:start">＋ Kérdés</button>
    <div class="form-actions"><button class="btn">Mentés</button>${k ? '<button type="button" class="linkbtn danger" id="keDel">Törlés</button>' : ''}</div></form>`, true);
  const qs = document.getElementById('qs');
  const sync = () => { qs.querySelectorAll('.qedit').forEach((el, i) => { Q[i].k = el.querySelector('[data-k]').value; Q[i].v = [...el.querySelectorAll('[data-v]')].map(x => x.value); Q[i].h = +([...el.querySelectorAll('input[type=radio]')].findIndex(r => r.checked)); }); };
  const draw = () => {
    qs.innerHTML = Q.map((q, i) => `<div class="qedit" data-i="${i}"><div style="display:flex;gap:8px"><b style="padding-top:8px">${i + 1}.</b><input data-k value="${esc(q.k)}" placeholder="Kérdés" maxlength="400" required><button type="button" class="linkbtn danger" data-rm="${i}" title="Kérdés törlése">×</button></div>
      ${q.v.map((v, j) => `<div class="opt"><input type="radio" name="h${i}" ${q.h === j ? 'checked' : ''} aria-label="Helyes válasz"><input data-v value="${esc(v)}" placeholder="Válasz ${j + 1}" maxlength="200">${q.v.length > 2 ? `<button type="button" class="linkbtn" data-rmv="${i}:${j}">×</button>` : ''}</div>`).join('')}
      ${q.v.length < 6 ? `<button type="button" class="linkbtn" data-addv="${i}" style="justify-self:start">＋ válasz</button>` : ''}</div>`).join('');
  };
  draw();
  qs.onclick = e => {
    const t = e.target; sync();
    if (t.dataset.rm) { Q.splice(+t.dataset.rm, 1); if (!Q.length) Q.push({ k: '', v: ['', ''], h: 0 }); draw(); }
    if (t.dataset.addv) { Q[+t.dataset.addv].v.push(''); draw(); }
    if (t.dataset.rmv) { const [i, j] = t.dataset.rmv.split(':').map(Number); Q[i].v.splice(j, 1); if (Q[i].h >= Q[i].v.length) Q[i].h = 0; draw(); }
  };
  document.getElementById('qAdd').onclick = () => { sync(); Q.push({ k: '', v: ['', ''], h: 0 }); draw(); qs.lastElementChild.querySelector('[data-k]').focus(); };
  const f = document.getElementById('keF');
  f.onsubmit = ev => {
    ev.preventDefault(); sync();
    const b = Object.fromEntries(new FormData(f)); b.aktiv = f.aktiv.checked; b.kerdesek = Q; if (k) b.id = k.id;
    RZ.busy(f.querySelector('.btn'), async () => { await api('/kepzes', { method: 'POST', body: b }); dlg.close(); toast('Mentve.'); done?.(); });
  };
  document.getElementById('keDel')?.addEventListener('click', e => { if (confirm('Törlöd a képzést? Az eredmények megmaradnak.')) RZ.busy(e.target, async () => { await api('/kepzes', { method: 'POST', body: { id: k.id, torol: true } }); dlg.close(); done?.(); }); });
}

async function kepzesKitoltes(main, id) {
  let k;
  try { k = await api('/kepzes?id=' + encodeURIComponent(id)); } catch (err) { main.innerHTML = `<p><a href="#kepzesek">← Képzések</a></p><div class="empty">${esc(err.message)}</div>`; return; }
  main.innerHTML = `<p><a href="#kepzesek">← Képzések</a></p><h2>🎓 ${esc(k.cim)}</h2>
    ${k.anyag ? `<section class="panel"><h3>Tananyag</h3><div style="white-space:pre-wrap;max-width:75ch">${esc(k.anyag)}</div></section>` : ''}
    <section class="panel"><h3>Vizsga <span class="small muted">· ${k.kerdesek.length} kérdés, ${k.kuszob}% kell a sikerhez</span></h3>
    <form class="quiz" id="qF">${k.kerdesek.map((q, i) => `<fieldset data-i="${i}"><legend>${i + 1}. ${esc(q.k)}</legend>${q.v.map((v, j) => `<label><input type="radio" name="q${i}" value="${j}" required> ${esc(v)}</label>`).join('')}</fieldset>`).join('')}
    <div class="form-actions"><button class="btn">Beadom</button></div></form><div id="qRes"></div></section>`;
  const f = document.getElementById('qF');
  f.onsubmit = ev => {
    ev.preventDefault();
    const valaszok = k.kerdesek.map((_, i) => f[`q${i}`].value);
    RZ.busy(f.querySelector('.btn'), async () => {
      const r = await api('/kepzes/kitolt', { method: 'POST', body: { id, valaszok } });
      f.querySelectorAll('fieldset').forEach(fs => fs.classList.toggle('wrong', r.hibas.includes(+fs.dataset.i + 1)));
      f.querySelectorAll('input').forEach(x => x.disabled = true); f.querySelector('.btn').remove();
      document.getElementById('qRes').innerHTML = `<div class="callout ${r.sikeres ? 'green' : 'red'}" style="margin-top:16px"><div style="font-size:1.6rem">${r.sikeres ? '🎉' : '📚'}</div><div><b>${r.sikeres ? 'Sikeres vizsga!' : 'Most nem sikerült.'}</b> ${r.pont}/${r.max} helyes válasz (${r.szazalek}%, ${r.kuszob}% kellett).<br>
        ${r.sikeres ? (r.rang === 'kiosztva' ? 'A képesítés rangot megkaptad a Discordon.' : r.rang ? `A rangot nem tudtam kiosztani: ${esc(r.rang)} Szólj a vezetőségnek.` : '') : `A pirossal jelölt kérdéseket rontottad el. Újra ${fmt.dt(r.ujra)} után próbálhatod.`}</div></div>`;
    });
  };
}

// ── Dolgozói adatlap ─────────────────────────────────────────────────
async function pageAdatlap(main) {
  const id = RZ.sub() || USER.id;
  let D;
  try { D = await api('/adatlap?id=' + encodeURIComponent(id)); } catch (err) { main.innerHTML = `<div class="empty">${esc(err.message)}</div>`; return; }
  const p = D.szemely, s = D.stat;
  const roster = USER.isStaff ? await api('/roster').catch(() => ({ rows: [] })) : { rows: [] };
  const ML = { nyitott: 'Nyitott', kiosztva: 'Kiosztva', folyamatban: 'Folyamatban', kesz: 'Jóváhagyásra vár', elfogadva: 'Elfogadva' };
  main.innerHTML = `${USER.isStaff ? `<div class="toolbar"><label>Dolgozó: <select id="aPick" style="width:auto">${roster.rows.map(r => `<option value="${r.discord_id}" ${r.discord_id === id ? 'selected' : ''}>${esc(r.rp_name || r.discord_username)}${r.callsign ? ` (${esc(r.callsign)})` : ''}</option>`).join('')}${roster.rows.some(r => r.discord_id === id) ? '' : `<option selected value="${id}">${esc(p.rp_name || p.discord_username)}</option>`}</select></label></div>` : ''}
    <div class="profile-head">${avatar({ id: p.id, avatar: p.avatar, username: p.discord_username }, 72)}
      <div><h2>${esc(p.rp_name || p.discord_username)}</h2><div class="muted">${[p.callsign && `📻 ${esc(p.callsign)}`, p.position && esc(p.position), esc(p.szerep), `@${esc(p.discord_username)}`].filter(Boolean).join(' · ')}</div>
      <div class="specs" style="margin-top:6px">${p.kepesitesek.map(q => `<span>🏅 ${esc(q)}</span>`).join('') || '<span>nincs képesítés</span>'}</div></div>
      <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">${D.staff ? '<button class="btn" id="aNew">＋ Személyzeti bejegyzés</button>' : ''}</div></div>
    <div class="stats">
      <div class="stat ${s.szolgalatban ? 'alert' : ''}"><b class="txt">${s.szolgalatban ? 'Szolgálatban' : s.utolso_szolgalat ? fmt.ago(s.utolso_szolgalat) : '—'}</b><span>${s.szolgalatban ? fmt.time(s.szolgalatban) + ' óta' : 'utolsó szolgálat'}</span></div>
      <div class="stat"><b>${String(s.ora_7).replace('.', ',')}</b><span>óra az elmúlt 7 napban</span></div>
      <div class="stat"><b>${String(s.ora_30).replace('.', ',')}</b><span>óra az elmúlt 30 napban</span></div>
      <div class="stat"><b>${String(s.ora_ossz).replace('.', ',')}</b><span>óra összesen</span></div>
      <div class="stat"><b>${s.munkalap_kesz}</b><span>elfogadott munkalap${s.munkalap_nyitott ? ` (+${s.munkalap_nyitott} folyamatban)` : ''}</span></div>
    </div>
    <div class="two">
      <section class="panel"><h3>Személyzeti ügyek</h3><div id="aSz">${D.szemelyzeti.length ? D.szemelyzeti.map(x => `<div class="entry"><span style="font-size:1.3rem">${x.ikon}</span><div><b>${esc(x.cim)}</b> <span class="small muted">${esc(x.tipus_nev)} · ${fmt.date(x.ido)} · ${esc(x.letrehozta_nev || '')}${!x.lathato ? ' · 🔒 csak a vezetőség látja' : ''}</span>${x.leiras ? `<div class="small" style="white-space:pre-wrap">${esc(x.leiras)}</div>` : ''}${D.staff ? `<button class="linkbtn danger small" data-del="${x.id}">Törlés</button>` : ''}</div></div>`).join('') : '<p class="muted" style="margin:0">Nincs bejegyzés.</p>'}</div></section>
      <section class="panel"><h3>Adatok</h3><dl class="kv">
        <dt>Belépett az oldalra</dt><dd>${p.belepett ? fmt.date(p.belepett) : '—'}</dd>
        ${D.oszlopok.filter(c => p.extra[c.key]).map(c => `<dt>${esc(c.label)}</dt><dd>${esc(p.extra[c.key])}</dd>`).join('')}
        ${p.note ? `<dt>Vezetői jegyzet</dt><dd>${esc(p.note)}</dd>` : ''}
      </dl></section>
      <section class="panel"><h3>Munkalapok</h3><div class="mini">${D.munkalapok.length ? D.munkalapok.map(m => `<a href="#munkalapok/${m.id}"><span>🛠️</span><span><span class="t">${esc(m.cim)}</span><br><span class="small muted">${esc(m.szam)}</span></span><span class="badge st st-${m.allapot}" style="margin-left:auto">${ML[m.allapot] || m.allapot}</span></a>`).join('') : '<p class="muted" style="margin:0">Nincs munkalap.</p>'}</div></section>
      <section class="panel"><h3>Járművek és képzések</h3><div class="mini">
        ${D.jarmuvek.map(j => `<a href="#jarmuvek/${j.id}"><span>🚐</span><span><span class="t">${esc(j.tipus || '')}</span><br>${RZ.plate(j.rendszam)}</span><span class="small muted" style="margin-left:auto">${RZ.km(j.km)}</span></a>`).join('')}
        ${D.kepzes.map(k => `<a href="#kepzesek"><span>🎓</span><span><span class="t">${esc(k.cim || '')}</span><br><span class="small muted">${fmt.date(k.ido)}</span></span><span class="badge ${k.sikeres ? 'approved' : 'rejected'}" style="margin-left:auto">${k.sikeres ? 'Sikeres' : 'Legjobb: ' + k.legjobb + '%'}</span></a>`).join('')}
        ${!D.jarmuvek.length && !D.kepzes.length ? '<p class="muted" style="margin:0">Nincs hozzárendelt jármű vagy képzés.</p>' : ''}</div></section>
      <section class="panel"><h3>Bérek</h3>${D.berek.length ? `<table class="users"><thead><tr><th>Időszak</th><th>Nettó</th><th>Állapot</th></tr></thead><tbody>${D.berek.map(b => `<tr><td>${esc(b.datum_tol)} – ${esc(b.datum_ig)}</td><td>${RZ.ft(b.netto ?? b.osszeg)}</td><td>${b.kifizetve ? '<span class="badge approved">Kifizetve</span>' : '<span class="badge pending">Függőben</span>'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted" style="margin:0">Még nem volt bérszámfejtés.</p>'}</section>
      <section class="panel"><h3>Bejegyzések</h3><div class="specs">${Object.values(s.postok).map(x => `<span><b>${x.db}</b> ${esc(x.nev)}${x.elfogadva ? ` (${x.elfogadva} elfogadva)` : ''}</span>`).join('') || '<span>még nincs</span>'}</div></section>
    </div>`;
  const reload = () => pageAdatlap(main);
  document.getElementById('aPick')?.addEventListener('change', e => { location.hash = '#adatlap/' + e.target.value; });
  document.getElementById('aSz').onclick = e => { const d = e.target.closest('[data-del]')?.dataset.del; if (d && confirm('Törlöd a bejegyzést?')) RZ.busy(e.target, async () => { await api('/szemelyzeti', { method: 'POST', body: { id: d, torol: true } }); reload(); }); };
  document.getElementById('aNew')?.addEventListener('click', () => {
    openDialog('Személyzeti bejegyzés', `<form class="form" id="szF"><div class="row"><div class="field"><label>Típus</label><select name="tipus">${Object.entries(D.tipusok).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div><div class="field"><label>Tárgy *</label><input name="cim" required maxlength="150"></div></div>
      <div class="field"><label>Részletek</label><textarea name="leiras" maxlength="2000"></textarea></div>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="lathato" style="width:auto" checked> A dolgozó is látja az adatlapján</label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="dm" style="width:auto" checked> Értesítés Discord DM-ben</label>
      <div class="form-actions"><button class="btn">Rögzítés</button><span class="small muted">A „Belső megjegyzés” mindig csak a vezetőségé.</span></div></form>`);
    const f = document.getElementById('szF');
    f.onsubmit = ev => { ev.preventDefault(); RZ.busy(f.querySelector('.btn'), async () => { const r = await api('/szemelyzeti', { method: 'POST', body: { user_id: id, tipus: f.tipus.value, cim: f.cim.value, leiras: f.leiras.value, lathato: f.lathato.checked, dm: f.dm.checked } }); dlg.close(); toast(r.ertesitve ? 'Rögzítve, a dolgozó DM-et kapott.' : 'Rögzítve.'); reload(); }); };
  });
}

// ── Lakossági bejelentések (vezetőség) ───────────────────────────────
async function pageLakossagi(main) {
  main.innerHTML = `<div class="page-head"><h2>📮 Lakossági bejelentések</h2><a class="btn ghost" href="bejelentes.html" target="_blank" rel="noopener">Nyilvános űrlap</a></div>
    <p class="intro">A lakosok által beküldött hibák. Egy kattintással munkalapot készíthetsz belőlük; ha a munkalapot elfogadod, a bejelentés magától „Megoldva” lesz.</p>
    <div class="two"><div id="lMap" style="height:520px"></div><div id="lList" style="display:grid;gap:10px;max-height:520px;overflow:auto"><div class="skeleton"></div></div></div>`;
  let D, dolg = [], sel = null;
  try { [D, dolg] = await Promise.all([api('/lakossagi'), api('/munkalapok').then(r => r.dolgozok)]); } catch (err) { document.getElementById('lList').innerHTML = `<div class="empty">${esc(err.message)}</div>`; return; }
  const col = a => ({ uj: '#dc2626', folyamatban: '#eab308', munkalap: '#3b82f6', megoldva: '#22c55e', elutasitva: '#64748b' }[a]);
  const mp = await MKTerkep.create(document.getElementById('lMap'), { onView: () => paint() });
  function paint() { mp.layer.innerHTML = D.rows.filter(l => l.x != null && l.letrehozva >= OSM_ATTER).map(l => MKTerkep.pin([l.x, l.z], mp.px, col(l.allapot), l.id === sel ? esc(l.szam) : '')).join(''); }
  paint();
  const list = document.getElementById('lList');
  list.innerHTML = D.rows.length ? D.rows.map(l => `<div class="wcard" data-id="${l.id}" style="border-left-color:${col(l.allapot)};cursor:pointer">
    <span class="num">${esc(l.szam)} · ${fmt.dt(l.letrehozva)}</span><h4>${esc(l.kategoria)}</h4><div class="small" style="white-space:pre-wrap">${esc(l.leiras)}</div>
    ${l.helyszin ? `<span class="small muted">📍 ${esc(l.helyszin)}</span>` : ''}${l.nev || l.elerhetoseg ? `<span class="small muted">👤 ${esc([l.nev, l.elerhetoseg].filter(Boolean).join(', '))}</span>` : ''}
    ${l.kep_url ? `<a href="${esc(l.kep_url)}" target="_blank" rel="noopener" class="small">📷 fotó</a>` : ''}
    <div class="row2"><span class="badge">${D.allapotok[l.allapot]}</span>${l.munkalap_id ? `<a href="#munkalapok/${l.munkalap_id}">munkalap →</a>` : ''}${l.valasz ? `<span>„${esc(l.valasz)}”</span>` : ''}</div>
    <div class="row2">${!l.munkalap_id && !['megoldva', 'elutasitva'].includes(l.allapot) ? `<button class="btn sm" data-a="ml">Munkalap belőle</button>` : ''}<button class="btn sm ghost" data-a="all">Állapot / válasz</button></div></div>`).join('')
    : '<div class="empty"><strong>Nincs bejelentés.</strong>A nyilvános űrlapot a lakosok a menüből érik el.</div>';
  list.onclick = e => {
    const c = e.target.closest('.wcard'); if (!c) return;
    const l = D.rows.find(x => x.id === c.dataset.id);
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) { sel = l.id; if (l.x != null && l.letrehozva >= OSM_ATTER) mp.fit([l.x - 150, l.z - 150, l.x + 150, l.z + 150], 0); paint(); return; }
    if (a === 'ml') {
      openDialog('Munkalap a bejelentésből', `<form class="form" id="lmF"><p class="muted" style="margin:0">${esc(l.szam)} · ${esc(l.kategoria)}</p>
        <div class="row"><div class="field"><label>Prioritás</label><select name="prioritas">${Object.entries(RZ.ML_PRIO).map(([k, v]) => `<option value="${k}" ${k === 'normal' ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label>Felelős</label><select name="felelos">${RZ.dolgozoOpts(dolg, '', '— bárki átveheti —')}</select></div></div>
        <div class="form-actions"><button class="btn">Munkalap kiadása</button></div></form>`);
      document.getElementById('lmF').onsubmit = ev => { ev.preventDefault(); RZ.busy(ev.target.querySelector('.btn'), async () => { const r = await api('/lakossagi/kezel', { method: 'POST', body: { id: l.id, munkalap: true, prioritas: ev.target.prioritas.value, felelos: ev.target.felelos.value } }); dlg.close(); toast('Munkalap kiadva.'); location.hash = '#munkalapok/' + r.munkalap_id; }); };
    }
    if (a === 'all') {
      openDialog('Bejelentés kezelése', `<form class="form" id="laF"><div class="field"><label>Állapot</label><select name="allapot">${Object.entries(D.allapotok).map(([k, v]) => `<option value="${k}" ${k === l.allapot ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label>Válasz a bejelentőnek (a státusz-lekérdezésnél látja)</label><input name="valasz" maxlength="500" value="${esc(l.valasz || '')}"></div><div class="form-actions"><button class="btn">Mentés</button></div></form>`);
      document.getElementById('laF').onsubmit = ev => { ev.preventDefault(); RZ.busy(ev.target.querySelector('.btn'), async () => { await api('/lakossagi/kezel', { method: 'POST', body: { id: l.id, allapot: ev.target.allapot.value, valasz: ev.target.valasz.value } }); dlg.close(); toast('Mentve.'); pageLakossagi(main); }); };
    }
  };
}

// ── Csak Discordra kerülő üzenet (vezetőség) ─────────────────────────
async function pageDcUzenet(main) {
  main.innerHTML = `<div class="page-head"><h2>📣 Discord-üzenet</h2><button class="btn" id="dNew">＋ Új üzenet</button></div>
    <p class="intro">Tájékoztatás bármelyik csatornába (pl. #útinfó), ami csak a Discordon jelenik meg, a weboldalon nem. Az elküldött üzenetet később szerkesztheted vagy törölheted.</p>
    <div class="items" id="dList"><div class="skeleton"></div></div>`;
  let D;
  try { D = await api('/dcuzenet'); } catch (err) { document.getElementById('dList').innerHTML = `<div class="empty">${esc(err.message)}</div>`; return; }
  const nev = k => D.csatornak.find(c => c.key === k)?.nev || k;
  const list = document.getElementById('dList');
  list.innerHTML = D.rows.length ? D.rows.map(m => `<details class="item" data-id="${m.id}"><summary><span aria-hidden="true">📣</span><span class="grow"><span class="title">${esc(m.title || (m.body || '').slice(0, 80))}</span><span class="meta"> — #${esc(nev(m.csatorna))}, ${esc(m.created_by_name || '')}, ${fmt.ago(m.created_at)}</span></span></summary>
      <div class="body">${m.body ? `<div class="text">${esc(m.body)}</div>` : ''}<div class="actions"><button class="linkbtn" data-a="edit">Szerkesztés</button><button class="linkbtn danger" data-a="del">Törlés a Discordról</button><span class="small muted">${fmt.dt(m.created_at)}${m.updated_at - m.created_at > 5000 ? ', szerkesztve' : ''}</span></div></div></details>`).join('')
    : '<div class="empty"><strong>Még nem küldtél ilyen üzenetet.</strong>Az „＋ Új üzenet” gombbal írhatsz bármelyik csatornába.</div>';
  const reload = () => pageDcUzenet(main);
  const dialog = m => {
    const ch = m?.csatorna || D.csatornak.find(c => c.key === 'utinfo')?.key || D.csatornak[0]?.key;
    const ctx = { mode: 'post', banners: META.banners, defaultHead: D.csatornak.find(c => c.key === ch)?.head || '', opts: m?.opts || {}, editing: !!m };
    openDialog(m ? 'Discord-üzenet szerkesztése' : 'Új Discord-üzenet', `<div class="compose"><div><form class="form" id="dcF">
      <div class="field"><label>Csatorna</label><select name="csatorna" ${m ? 'disabled' : ''}>${D.csatornak.map(c => `<option value="${c.key}" ${c.key === ch ? 'selected' : ''}>#${esc(c.nev)}</option>`).join('')}</select>${m ? '<span class="small muted">Elküldött üzenet csatornája nem változtatható.</span>' : ''}</div>
      <div class="field"><label>Cím</label><input name="title" maxlength="250" value="${esc(m?.title || '')}" placeholder="pl. Új: hibabejelentés a weboldalon"></div>
      <div class="field"><label>Szöveg</label><textarea name="body" rows="7" maxlength="4000" placeholder="Discord-formázás használható: **félkövér**, *dőlt*, [link](https://…)">${esc(m?.body || '')}</textarea></div>
      ${m ? '' : RZ.fileBox('Kép csatolása (nem kötelező, max. 8 MB)')}
      ${MKEmbed.html(ctx)}
      <div class="form-actions"><button class="btn discord">${m ? 'Mentés' : 'Küldés a Discordra'}</button><span class="small muted">A weboldalon nem jelenik meg.</span></div></form></div>
      <div class="pv"><h4>Így fog kinézni a Discordon</h4><div id="pv"></div></div></div>`, true);
    const f = document.getElementById('dcF');
    let fileUrl = null;
    const fi = f.querySelector('input[type=file]');
    if (fi) fi.onchange = () => { const x = fi.files[0]; if (x && x.size > 8 * 1024 * 1024) { toast('A kép legfeljebb 8 MB lehet.', 'err'); fi.value = ''; } fileUrl = fi.files[0] ? URL.createObjectURL(fi.files[0]) : null; f.querySelector('.fname').textContent = fi.files[0]?.name || 'Kép csatolása (nem kötelező, max. 8 MB)'; editor.refresh(); };
    const editor = MKEmbed.bind(f, document.getElementById('pv'), ctx, () => ({
      title: f.title.value, body: f.body.value, head: D.csatornak.find(c => c.key === f.csatorna.value)?.head || '', color: '#ef7a14',
      username: `Mezőkovácsházi Mérnökség • ${m?.created_by_name || USER.username}`, avatar: null, fileUrl,
    }));
    f.onsubmit = ev => {
      ev.preventDefault();
      if (!f.title.value.trim() && !f.body.value.trim()) return toast('Adj meg címet vagy szöveget.', 'warn');
      RZ.busy(f.querySelector('.btn'), async () => {
        const opts = editor.getOpts();
        if (m) await api('/dcuzenet/modosit', { method: 'POST', body: { id: m.id, title: f.title.value, body: f.body.value, opts } });
        else {
          const fd = new FormData();
          fd.append('csatorna', f.csatorna.value); fd.append('title', f.title.value); fd.append('body', f.body.value); fd.append('opts', JSON.stringify(opts));
          if (fi?.files[0]) fd.append('file', fi.files[0]);
          await api('/dcuzenet', { method: 'POST', form: fd });
        }
        dlg.close(); toast(m ? 'Mentve, a Discord-üzenet is frissült.' : 'Elküldve a Discordra.'); reload();
      });
    };
  };
  document.getElementById('dNew').onclick = () => D.csatornak.length ? dialog(null) : toast('Nincs beállított webhook.', 'err');
  list.onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    const m = D.rows.find(x => x.id === e.target.closest('.item').dataset.id);
    if (a === 'edit') dialog(m);
    if (a === 'del' && confirm('Törlöd az üzenetet a Discordról?')) RZ.busy(e.target, async () => { await api('/dcuzenet/modosit', { method: 'POST', body: { id: m.id, torol: true } }); toast('Törölve.'); reload(); });
  };
}

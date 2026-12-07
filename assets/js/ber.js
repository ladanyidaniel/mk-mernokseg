/* Bérszámfejtés (vezetés) és Fizetésem (dolgozók) – a dolgozói panel része.
 * A panel globálisait használja: api, esc, fmt, toast, USER, openDialog, dlg. */

const BER = {
  ft: n => (Math.round(Number(n) || 0)).toLocaleString('hu-HU') + ' Ft',
  num: n => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('hu-HU'),
  ymd: d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); },
  hu: ymd => ymd ? ymd.replace(/-/g, '.') + '.' : '',
  ALLAPOT: { nyitott: ['pending', 'Kifizetésre vár'], reszben: ['blue', 'Részben kifizetve'], kifizetve: ['approved', 'Kifizetve'] },
};

BER.presets = () => {
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const dow = (today.getDay() + 6) % 7;
  const mon = new Date(today); mon.setDate(today.getDate() - dow);
  const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const m0 = new Date(today.getFullYear(), today.getMonth(), 1, 12), m1 = new Date(today.getFullYear(), today.getMonth() + 1, 0, 12);
  const pm0 = new Date(today.getFullYear(), today.getMonth() - 1, 1, 12), pm1 = new Date(today.getFullYear(), today.getMonth(), 0, 12);
  return {
    het: ['Ez a hét', BER.ymd(mon), BER.ymd(add(mon, 6))],
    mult_het: ['Múlt hét', BER.ymd(add(mon, -7)), BER.ymd(add(mon, -1))],
    ket_het: ['Utolsó 2 hét', BER.ymd(add(mon, -7)), BER.ymd(add(mon, 6))],
    honap: ['Ez a hónap', BER.ymd(m0), BER.ymd(m1)],
    mult_honap: ['Múlt hónap', BER.ymd(pm0), BER.ymd(pm1)],
  };
};

/** Egy dolgozó bérének részletezése (előnézetben és jegyzékben is). */
BER.breakdown = (row, { korrekcio, korrekcio_ok } = {}) => {
  const t = row.tetelek || [];
  const line = x => `<tr class="${x.osszeg ? '' : 'muted'}"><td>${x.tipus === 'alap' ? '🧾' : '⭐'} ${esc(x.nev)}${x.megj ? ` <span class="small muted">(${esc(x.megj)})</span>` : ''}</td>
    <td class="num">${x.szabaly === '_alap' ? '' : `${BER.num(x.mennyiseg)} ${esc(x.egyseg)} × ${BER.ft(x.egysegar)}`}</td><td class="num"><b>${BER.ft(x.osszeg)}</b></td></tr>`;
  const det = t.filter(x => x.reszletek?.length).map(x => `<details><summary>${esc(x.nev)}: ${x.reszletek.length} tétel</summary><ul class="ber-det">${x.reszletek.map(r => `<li>${esc(r.cim || '—')}${r.mennyiseg !== 1 ? ` – <b>${BER.num(r.mennyiseg)} ${esc(x.egyseg)}</b>` : ''}${r.jel ? ` <span class="warn">⚠ ${esc(r.jel)}</span>` : ''}</li>`).join('')}</ul></details>`).join('');
  const alap = t.filter(x => x.tipus === 'alap'), bon = t.filter(x => x.tipus !== 'alap');
  const k = korrekcio ?? row.korrekcio ?? 0;
  return `<div class="ber-break">
    <table class="ber-lines">
      ${alap.map(line).join('')}
      ${row.potlek ? `<tr><td>➕ Beosztási pótlék (${row.potlek_szazalek ?? row.reszletek?.potlek_szazalek ?? ''}%)</td><td></td><td class="num"><b>${BER.ft(row.potlek)}</b></td></tr>` : ''}
      ${bon.length ? `<tr class="sep"><td colspan="3">Bónuszok</td></tr>${bon.map(line).join('')}` : '<tr class="sep"><td colspan="3">Bónusz ebben az időszakban nincs.</td></tr>'}
      ${k ? `<tr><td>✏️ Korrekció${(korrekcio_ok ?? row.korrekcio_ok) ? ` – ${esc(korrekcio_ok ?? row.korrekcio_ok)}` : ''}</td><td></td><td class="num"><b>${k > 0 ? '+' : ''}${BER.ft(k)}</b></td></tr>` : ''}
      <tr class="total"><td>${row.ado ? 'Bruttó' : 'Végösszeg'}</td><td></td><td class="num">${BER.ft((row.alap || 0) + (row.potlek || 0) + (row.bonusz || 0) + k)}</td></tr>
      ${row.ado ? `<tr><td>➖ Levont adó</td><td></td><td class="num">−${BER.ft(row.ado)}</td></tr><tr class="total"><td>Nettó (kézhez)</td><td></td><td class="num">${BER.ft(row.netto)}</td></tr>` : ''}
    </table>
    ${(row.figyelmeztetes || row.reszletek?.figyelmeztetes || []).map(w => `<p class="warn small">⚠ ${esc(w)}</p>`).join('')}
    ${det}
  </div>`;
};

// ══════════════════════════════════════════════════════════════════
//  Vezetés ▸ Bérszámfejtés
// ══════════════════════════════════════════════════════════════════
async function pageBer(main) {
  let view = (location.hash.split('/')[1]) || 'szamfejtes';
  let conf = null;
  main.innerHTML = `
    <div class="page-head"><div><h2>💰 Bérszámfejtés</h2>
      <p class="intro">Válassz időszakot, és a rendszer mindenkinek kiszámolja a fizetését a szolgálati napló és a beküldött anyagok alapján. A rögzített bérjegyzékben pipálod ki, kinek fizettél már.</p></div>
      <div class="form-actions"><div class="seg" role="group" aria-label="Nézet">
        <button data-v="szamfejtes">Számfejtés</button><button data-v="jegyzekek">Bérjegyzékek</button><button data-v="bevallas">Bevallás</button><button data-v="ceg">Cég és kassza</button><button data-v="szabalyok">Szabályok</button></div></div></div>
    <div class="ber-ceg" id="berCeg"></div>
    <div id="berBody"><div class="skeleton"></div></div>`;
  const body = () => document.getElementById('berBody');
  const setView = v => {
    view = v;
    main.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    history.replaceState(null, '', '#ber' + (v === 'szamfejtes' ? '' : '/' + v));
    ({ szamfejtes: viewSzamfejtes, jegyzekek: viewJegyzekek, szabalyok: viewSzabalyok, ceg: viewCeg, bevallas: viewBevallas })[v]();
  };
  main.querySelectorAll('[data-v]').forEach(b => b.onclick = () => setView(b.dataset.v));
  try { conf = await api('/ber/beallitas'); } catch (e) { body().innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const cegSav = () => {
    const c = conf.ceg, k = conf.kassza;
    document.getElementById('berCeg').innerHTML = `<span>🏢 <b>${esc(c.nev)}</b></span>${c.adoszam ? `<span>Adószám: <b>${esc(c.adoszam)}</b></span>` : ''}
      <span>Adózás: <b>${c.adozasi_forma === 'MENTES' ? 'mentes' : `adózó, ${String(c.ado_szazalek).replace('.', ',')}%`}</b></span>${c.cim ? `<span>📍 ${esc(c.cim)}</span>` : ''}
      <span>Kassza: <b class="${k.egyenleg < 0 ? 'neg' : ''}">${BER.ft(k.egyenleg)}</b></span>
      <span class="muted">${k.utolso_berfizetes ? `utolsó bérfizetés: ${fmt.dt(k.utolso_berfizetes)}` : 'még nem volt bérfizetés'}</span>`;
  };
  const refreshConf = async () => { try { conf = await api('/ber/beallitas'); cegSav(); } catch {} };
  cegSav();
  const jegyzekId = location.hash.split('/')[2];
  setView(view);
  if (view === 'jegyzekek' && jegyzekId) openJegyzek(jegyzekId);

  // ── Számfejtés ──────────────────────────────────────────────────
  async function viewSzamfejtes() {
    const P = BER.presets();
    const def = conf.alap_idoszak;
    body().innerHTML = `
      <div class="panel ber-period">
        <div class="chips">${Object.entries(P).map(([k, [l]]) => `<button type="button" class="btn ghost sm" data-pre="${k}">${l}</button>`).join('')}</div>
        <div class="toolbar" style="margin:10px 0 0"><label>Kezdete <input type="date" id="bFrom" value="${def.from}"></label><label>Vége <input type="date" id="bTo" value="${def.to}"></label>
          <button class="btn sm" id="bCalc">Számolás</button><span class="grow"></span>
          <label><input type="checkbox" id="bZero"> akiknek nincs fizetése is</label></div>
      </div>
      <div id="bRes"></div>`;
    const calc = async () => {
      const from = document.getElementById('bFrom').value, to = document.getElementById('bTo').value;
      const res = document.getElementById('bRes');
      res.innerHTML = '<div class="skeleton"></div>';
      let d;
      try { d = await api(`/ber/elonezet?from=${from}&to=${to}`); } catch (e) { res.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
      renderCalc(d);
    };
    body().querySelectorAll('[data-pre]').forEach(b => b.onclick = () => { const [, f, t] = P[b.dataset.pre]; document.getElementById('bFrom').value = f; document.getElementById('bTo').value = t; calc(); });
    document.getElementById('bCalc').onclick = calc;
    document.getElementById('bZero').onchange = calc;
    calc();
  }

  function renderCalc(d) {
    const res = document.getElementById('bRes');
    const showZero = document.getElementById('bZero').checked;
    const kor = {};
    const fizetendo = d.sorok.filter(r => r.osszeg > 0);
    const rows = showZero ? d.sorok : fizetendo;
    const orak = d.sorok.reduce((a, r) => a + r.orak, 0);
    const top = fizetendo.slice(0, 3);
    res.innerHTML = `
      ${(() => {
        const k = conf.kassza; if (!d.osszesen || (!k.bevetel && !k.toke && !k.berre_kifizetve)) return '';
        return k.egyenleg >= d.osszesen ? `<div class="callout blue" style="display:block;margin-bottom:14px">💼 A kasszában <b>${BER.ft(k.egyenleg)}</b> van, ebből a <b>${BER.ft(d.osszesen)}</b> kifizethető, utána <b>${BER.ft(k.egyenleg - d.osszesen)}</b> marad.</div>`
          : `<div class="callout red" style="display:block;margin-bottom:14px">💼 A kasszában csak <b>${BER.ft(k.egyenleg)}</b> van, a fizetendő <b>${BER.ft(d.osszesen)}</b> – hiányzik <b>${BER.ft(d.osszesen - k.egyenleg)}</b>. Könyvelj be bevételt a Cég és kassza fülön, vagy csökkentsd a kifizetést.</div>`;
      })()}
      ${d.atfedes.length ? `<div class="callout warn">⚠ Erre az időszakra már van rögzített bérjegyzék: ${d.atfedes.map(x => `<a href="#ber/jegyzekek/${x.id}">${esc(x.szam)}</a> (${BER.hu(x.datum_tol)} – ${BER.hu(x.datum_ig)})`).join(', ')}. Figyelj, hogy senki ne kapjon kétszer.</div>` : ''}
      <div class="stats">
        <div class="stat"><b id="bSum">${BER.ft(d.osszesen)}</b><span>fizetendő összesen</span></div>
        <div class="stat"><b>${fizetendo.length}</b><span>dolgozó kap fizetést</span><small>${d.sorok.length} főből</small></div>
        <div class="stat"><b>${BER.num(orak)}</b><span>szolgálati óra összesen</span></div>
        <div class="stat"><b>${fizetendo.length ? BER.ft(d.osszesen / fizetendo.length) : '–'}</b><span>átlagos fizetés</span></div>
      </div>
      ${top.length ? `<div class="ber-top">${top.map((r, i) => `<div><span class="medal">${['🥇', '🥈', '🥉'][i]}</span><b>${esc(r.nev)}</b><small>${BER.ft(r.osszeg)} · ${BER.num(r.orak)} óra</small></div>`).join('')}</div>` : ''}
      <div class="sheet-wrap"><table class="sheet ber-table"><thead><tr><th>Dolgozó</th><th class="num">Óra</th><th class="num">Alap</th><th>Bónuszok</th><th class="num">Korrekció (Ft)</th><th class="num">Végösszeg</th></tr></thead>
        <tbody>${rows.map(r => `
          <tr data-u="${r.discord_id}" class="ber-row">
            <td><button type="button" class="ber-name" data-open="${r.discord_id}" aria-expanded="false"><span class="caret">▸</span> <b>${esc(r.nev)}</b>${r.beosztas ? `<small>${esc(r.beosztas)}</small>` : ''}${r.figyelmeztetes.length ? ' <span class="warn" title="Figyelmeztetés">⚠</span>' : ''}</button></td>
            <td class="num"><div class="cell num">${BER.num(r.orak)}</div></td>
            <td class="num"><div class="cell num">${BER.ft(r.alap + r.potlek)}</div></td>
            <td><div class="cell ber-chips">${r.tetelek.filter(t => t.tipus !== 'alap' && t.osszeg).map(t => `<span class="badge blue">${esc(t.nev)} ${BER.num(t.mennyiseg)}× · ${BER.ft(t.osszeg)}</span>`).join(' ') || '<span class="muted small">nincs</span>'}</div></td>
            <td class="num"><input class="cell-in num" type="number" step="500" data-kor="${r.discord_id}" placeholder="± Ft" aria-label="${esc(r.nev)} korrekciója"></td>
            <td class="num"><div class="cell num"><b data-tot="${r.discord_id}">${BER.ft(r.osszeg)}</b></div></td>
          </tr>
          <tr class="ber-detail" data-d="${r.discord_id}" hidden><td colspan="6">${BER.breakdown(r)}</td></tr>`).join('') || `<tr><td colspan="6"><div class="cell muted">Ebben az időszakban senkinek nincs elszámolható munkája.</div></td></tr>`}
        </tbody></table></div>
      ${fizetendo.length ? `<div class="panel ber-save">
        <label>Megjegyzés a bérjegyzékhez <input id="bNote" maxlength="500" placeholder="pl. Decemberi 1. hét"></label>
        ${d.atfedes.length ? '<label class="small"><input type="checkbox" id="bForce"> Mégis rögzítem, tudom, hogy átfedés van</label>' : ''}
        <div class="form-actions"><span class="small muted">Rögzítéskor a számok rögzülnek: ha később valaki módosít egy naplót, a jegyzék nem változik.</span><button class="btn" id="bSave">🧾 Bérjegyzék rögzítése (${BER.hu(d.from)} – ${BER.hu(d.to)})</button></div></div>` : ''}`;

    res.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
      const tr = res.querySelector(`[data-d="${b.dataset.open}"]`);
      tr.hidden = !tr.hidden; b.setAttribute('aria-expanded', String(!tr.hidden));
      b.querySelector('.caret').textContent = tr.hidden ? '▸' : '▾';
    });
    res.querySelectorAll('[data-kor]').forEach(inp => inp.addEventListener('change', async () => {
      const id = inp.dataset.kor, r = d.sorok.find(x => x.discord_id === id);
      const v = Math.round(Number(inp.value) || 0);
      if (!v) { delete kor[id]; }
      else {
        const prev = kor[id]?.ok || '';
        openDialog(`Korrekció – ${r.nev}`, `<form class="form" id="korForm"><p class="muted">${v > 0 ? 'Plusz' : 'Levonás'}: <b>${BER.ft(v)}</b>. Írd le röviden, miért – a dolgozó is látni fogja.</p>
          <label>Indoklás<input name="ok" required maxlength="200" value="${esc(prev)}" placeholder="pl. Túlóra, rendkívüli helytállás"></label>
          <div class="form-actions"><button class="btn">Rendben</button></div></form>`);
        await new Promise(done => {
          document.getElementById('korForm').onsubmit = e => { e.preventDefault(); kor[id] = { osszeg: v, ok: e.target.ok.value.trim() }; dlg.close(); done(); };
          dlg.addEventListener('close', () => { if (!kor[id] || kor[id].osszeg !== v) { inp.value = kor[id]?.osszeg || ''; } done(); }, { once: true });
        });
      }
      const tot = Math.max(0, r.osszeg + (kor[id]?.osszeg || 0));
      res.querySelector(`[data-tot="${id}"]`).textContent = BER.ft(tot);
      res.querySelector(`[data-d="${id}"] td`).innerHTML = BER.breakdown(r, { korrekcio: kor[id]?.osszeg || 0, korrekcio_ok: kor[id]?.ok });
      document.getElementById('bSum').textContent = BER.ft(d.sorok.reduce((a, x) => a + Math.max(0, x.osszeg + (kor[x.discord_id]?.osszeg || 0)), 0));
    }));
    const save = document.getElementById('bSave');
    if (save) save.onclick = async () => {
      save.disabled = true;
      try {
        const r = await api('/ber/futas', { method: 'POST', body: { from: d.from, to: d.to, korrekciok: kor, megjegyzes: document.getElementById('bNote').value, force: !!document.getElementById('bForce')?.checked } });
        toast(`Bérjegyzék rögzítve: ${r.szam}`);
        history.replaceState(null, '', '#ber/jegyzekek/' + r.id);
        setView('jegyzekek'); openJegyzek(r.id);
      } catch (e) { toast(e.message, 'err'); save.disabled = false; }
    };
  }

  // ── Bérjegyzékek ────────────────────────────────────────────────
  async function viewJegyzekek() {
    body().innerHTML = '<div class="skeleton"></div>';
    let list;
    try { list = await api('/ber/futasok'); } catch (e) { body().innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const total = list.reduce((a, f) => a + f.osszesen, 0), paid = list.reduce((a, f) => a + f.kifizetett, 0);
    body().innerHTML = list.length ? `
      <div class="stats"><div class="stat"><b>${list.length}</b><span>bérjegyzék</span></div><div class="stat"><b>${BER.ft(paid)}</b><span>kifizetve összesen</span></div>
        <div class="stat"><b>${BER.ft(total - paid)}</b><span>még kifizetésre vár</span></div></div>
      <div class="sheet-wrap"><table class="sheet"><thead><tr><th>Szám</th><th>Időszak</th><th class="num">Létszám</th><th class="num">Összeg</th><th>Kifizetés</th><th>Állapot</th><th>Rögzítette</th></tr></thead><tbody>
      ${list.map(f => { const [c, l] = BER.ALLAPOT[f.allapot] || BER.ALLAPOT.nyitott; return `<tr class="clickable" data-j="${f.id}" tabindex="0">
        <td><div class="cell"><b>${esc(f.szam)}</b></div></td><td><div class="cell">${BER.hu(f.datum_tol)} – ${BER.hu(f.datum_ig)}</div></td>
        <td class="num"><div class="cell num">${f.letszam}</div></td><td class="num"><div class="cell num"><b>${BER.ft(f.osszesen)}</b></div></td>
        <td><div class="cell"><div class="prog" title="${f.kifizetve}/${f.letszam} fő"><span style="width:${f.letszam ? Math.round(f.kifizetve / f.letszam * 100) : 0}%"></span></div><small class="muted">&nbsp;${f.kifizetve}/${f.letszam}</small></div></td>
        <td><div class="cell"><span class="badge ${c}">${l}</span></div></td><td><div class="cell small">${esc(f.letrehozta_nev || '')}<br><span class="muted">${fmt.dt(f.letrehozva)}</span></div></td></tr>`; }).join('')}
      </tbody></table></div>` : '<div class="empty"><strong>Még nincs rögzített bérjegyzék.</strong>A Számfejtés fülön számold ki az időszakot, és rögzítsd.</div>';
    body().querySelectorAll('[data-j]').forEach(tr => { tr.onclick = () => openJegyzek(tr.dataset.j); tr.onkeydown = e => { if (e.key === 'Enter') openJegyzek(tr.dataset.j); }; });
  }

  async function openJegyzek(id) {
    history.replaceState(null, '', '#ber/jegyzekek/' + id);
    body().innerHTML = '<div class="skeleton"></div>';
    let f;
    try { f = await api('/ber/futas?id=' + encodeURIComponent(id)); } catch (e) { body().innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const paidN = f.tetelek.filter(t => t.kifizetve).length, paidSum = f.tetelek.filter(t => t.kifizetve).reduce((a, t) => a + t.osszeg, 0);
    const [c, l] = BER.ALLAPOT[f.allapot] || BER.ALLAPOT.nyitott;
    const unnotified = f.tetelek.filter(t => t.kifizetve && !t.ertesitve).length;
    const hasAdo = f.tetelek.some(t => t.ado);
    body().innerHTML = `
      <p><a href="#ber/jegyzekek" id="jBack">← Bérjegyzékek</a></p>
      <div class="panel"><div class="ber-jhead"><div><h3>🧾 ${esc(f.szam)} <span class="badge ${c}">${l}</span></h3>
        <p class="muted">${BER.hu(f.datum_tol)} – ${BER.hu(f.datum_ig)} · rögzítette ${esc(f.letrehozta_nev || '')}, ${fmt.dt(f.letrehozva)}${f.megjegyzes ? ` · ${esc(f.megjegyzes)}` : ''}</p>
        <p class="small muted">Kifizető: ${esc(f.ceg.nev)}${f.ceg.adoszam ? ` · adószám ${esc(f.ceg.adoszam)}` : ''} · adózás: ${f.ceg.adozasi_forma === 'MENTES' ? 'mentes' : f.ceg.ado_szazalek + '%'}</p></div>
        <div class="form-actions"><button class="btn ghost sm" id="jPng">🖼️ Bérjegyzék képként</button>${unnotified ? `<button class="btn discord sm" id="jDm">📨 Értesítés Discordon (${unnotified})</button>` : ''}
        ${f.tetelek.some(t => !t.kifizetve) ? '<button class="btn green sm" id="jAll">✓ Mind kifizetve</button>' : ''}${USER.isAdmin && !paidN ? '<button class="btn red sm" id="jDel">🗑 Törlés</button>' : ''}</div></div>
        <div class="stats" style="margin:14px 0 0"><div class="stat"><b>${BER.ft(f.osszesen)}</b><span>összesen</span></div><div class="stat"><b>${BER.ft(paidSum)}</b><span>kifizetve</span><small>${paidN}/${f.tetelek.length} fő</small></div><div class="stat"><b>${BER.ft(f.osszesen - paidSum)}</b><span>hátra van</span></div></div></div>
      ${f.allapot !== 'kifizetve' && f.osszesen - paidSum > f.kassza.egyenleg && (f.kassza.bevetel || f.kassza.toke) ? `<div class="callout red" style="display:block;margin:0 0 14px">💼 A kasszában ${BER.ft(f.kassza.egyenleg)} van, a hátralévő kifizetés ${BER.ft(f.osszesen - paidSum)}.</div>` : ''}
      <div class="sheet-wrap"><table class="sheet ber-table"><thead><tr><th style="width:44px">Kifizetve</th><th>Dolgozó</th><th class="num">Alap</th><th class="num">Bónusz</th><th class="num">Korrekció</th><th class="num">${hasAdo ? 'Bruttó' : 'Végösszeg'}</th>${hasAdo ? '<th class="num">Adó</th><th class="num">Nettó</th>' : ''}<th>Ki, mikor fizette</th></tr></thead><tbody>
      ${f.tetelek.map(t => `<tr class="ber-row ${t.kifizetve ? 'paid' : ''}">
        <td><label class="paycheck"><input type="checkbox" data-pay="${t.id}" ${t.kifizetve ? 'checked' : ''} aria-label="${esc(t.nev)} kifizetve"></label></td>
        <td><div style="display:flex;align-items:center"><button type="button" class="ber-name" data-open="${t.id}" aria-expanded="false"><span class="caret">▸</span> <b>${esc(t.nev)}</b>${t.beosztas ? `<small>${esc(t.beosztas)}</small>` : ''}</button><button type="button" class="btn ghost sm" data-slip="${t.id}" title="Bérpapír képként" aria-label="${esc(t.nev)} bérpapírja képként" style="margin-right:8px">🧾</button></div></td>
        <td class="num"><div class="cell num">${BER.ft(t.alap + t.potlek)}</div></td><td class="num"><div class="cell num">${BER.ft(t.bonusz)}</div></td>
        <td class="num"><div class="cell num">${t.korrekcio ? `<span title="${esc(t.korrekcio_ok || '')}">${t.korrekcio > 0 ? '+' : ''}${BER.ft(t.korrekcio)}</span>` : '–'}${!t.kifizetve ? ` <button type="button" class="linkbtn" data-kor="${t.id}" aria-label="Korrekció">✏️</button>` : ''}</div></td>
        <td class="num"><div class="cell num"><b>${BER.ft(t.osszeg)}</b></div></td>
        ${hasAdo ? `<td class="num"><div class="cell num">−${BER.ft(t.ado)}</div></td><td class="num"><div class="cell num"><b>${BER.ft(t.netto)}</b></div></td>` : ''}
        <td><div class="cell small">${t.kifizetve ? `${esc(t.kifizetve_by || '')}<br><span class="muted">${fmt.dt(t.kifizetve_at)}${t.ertesitve ? ' · 📨 értesítve' : ''}</span>` : '<span class="muted">–</span>'}</div></td></tr>
        <tr class="ber-detail" data-d="${t.id}" hidden><td colspan="${hasAdo ? 9 : 7}">${BER.breakdown({ ...t, tetelek: t.reszletek.tetelek, figyelmeztetes: t.reszletek.figyelmeztetes, potlek_szazalek: t.reszletek.potlek_szazalek })}</td></tr>`).join('')}
      </tbody></table></div>`;
    const B = body();
    B.querySelector('#jBack').onclick = e => { e.preventDefault(); history.replaceState(null, '', '#ber/jegyzekek'); viewJegyzekek(); };
    B.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
      const tr = B.querySelector(`[data-d="${b.dataset.open}"]`); tr.hidden = !tr.hidden;
      b.querySelector('.caret').textContent = tr.hidden ? '▸' : '▾'; b.setAttribute('aria-expanded', String(!tr.hidden));
    });
    const pay = async (ids, on) => {
      try { const r = await api('/ber/kifizet', { method: 'POST', body: { futas_id: id, tetel_ids: ids, kifizetve: on } }); toast(on ? `Kifizetve. Kassza: ${BER.ft(r.egyenleg)}` : 'Visszavonva.', on && r.egyenleg < 0 ? 'warn' : 'ok'); refreshConf(); openJegyzek(id); }
      catch (e) { toast(e.message, 'err'); openJegyzek(id); }
    };
    B.querySelectorAll('[data-pay]').forEach(cb => cb.onchange = () => pay([cb.dataset.pay], cb.checked));
    B.querySelector('#jAll')?.addEventListener('click', () => {
      const left = f.tetelek.filter(t => !t.kifizetve);
      if (confirm(`${left.length} dolgozó, összesen ${BER.ft(left.reduce((a, t) => a + t.osszeg, 0))} kifizetettnek jelölése?`)) pay(left.map(t => t.id), true);
    });
    B.querySelectorAll('[data-kor]').forEach(b => b.onclick = () => {
      const t = f.tetelek.find(x => x.id === b.dataset.kor);
      openDialog(`Korrekció – ${t.nev}`, `<form class="form" id="korForm"><p class="muted">Számított összeg: <b>${BER.ft(t.alap + t.potlek + t.bonusz)}</b>. Pozitív szám: plusz, negatív: levonás.</p>
        <div class="row"><label>Korrekció (Ft)<input name="k" type="number" step="500" value="${t.korrekcio || ''}"></label><label>Indoklás<input name="ok" maxlength="200" value="${esc(t.korrekcio_ok || '')}"></label></div>
        <div class="form-actions"><button class="btn">Mentés</button></div></form>`);
      document.getElementById('korForm').onsubmit = async e => {
        e.preventDefault();
        try { await api('/ber/korrekcio', { method: 'POST', body: { id: t.id, korrekcio: e.target.k.value, ok: e.target.ok.value } }); dlg.close(); toast('Korrekció mentve.'); openJegyzek(id); }
        catch (err) { toast(err.message, 'err'); }
      };
    });
    B.querySelector('#jDm')?.addEventListener('click', async ev => {
      ev.target.disabled = true;
      try {
        const r = await api('/ber/ertesit', { method: 'POST', body: { futas_id: id } });
        toast(`Elküldve ${r.sent} dolgozónak privát üzenetben.` + (r.failed.length ? ` Nem sikerült: ${r.failed.join(', ')} (zárt privát üzenetek).` : ''), r.failed.length ? 'warn' : 'ok');
        openJegyzek(id);
      } catch (e) { toast(e.message, 'err'); ev.target.disabled = false; }
    });
    B.querySelector('#jDel')?.addEventListener('click', async () => {
      if (!confirm(`Biztosan törlöd a(z) ${f.szam} bérjegyzéket?`)) return;
      try { await api('/ber/futas/torles', { method: 'POST', body: { id } }); toast('Törölve.'); history.replaceState(null, '', '#ber/jegyzekek'); viewJegyzekek(); }
      catch (e) { toast(e.message, 'err'); }
    });
    B.querySelector('#jPng').onclick = () => BER.kepDialog(f, null);
    B.querySelectorAll('[data-slip]').forEach(b => b.onclick = () => BER.kepDialog(f, f.tetelek.find(t => t.id === b.dataset.slip)));
  }

  // ── Bevallás ────────────────────────────────────────────────────
  function viewBevallas() {
    const now = new Date(), y = now.getFullYear(), m = now.getMonth();
    const d2 = (yy, mm, dd) => BER.ymd(new Date(yy, mm, dd, 12));
    const P = {
      honap: ['Ez a hónap', d2(y, m, 1), d2(y, m + 1, 0)], mult: ['Múlt hónap', d2(y, m - 1, 1), d2(y, m, 0)],
      negyedev: ['Ez a negyedév', d2(y, Math.floor(m / 3) * 3, 1), d2(y, Math.floor(m / 3) * 3 + 3, 0)], ev: ['Idei év', d2(y, 0, 1), d2(y, 11, 31)],
    };
    body().innerHTML = `
      <div class="panel ber-period"><p class="small muted" style="margin:0 0 10px">A bevallás a ténylegesen <b>kifizetett</b> béreket tartalmazza, a kifizetés napja szerint – kinek, mikor, mennyit fizettetek, és hogyan változott a kassza.</p>
        <div class="chips">${Object.entries(P).map(([k, [l]]) => `<button type="button" class="btn ghost sm" data-pre="${k}">${l}</button>`).join('')}</div>
        <div class="toolbar" style="margin:10px 0 0"><label>Kezdete <input type="date" id="vFrom" value="${P.honap[1]}"></label><label>Vége <input type="date" id="vTo" value="${P.honap[2]}"></label>
          <button class="btn sm" id="vCalc">Összesítés</button><span class="grow"></span><button class="btn blue sm" id="vPng" disabled>🖼️ Bevallás képként</button></div></div>
      <div id="vRes"><div class="skeleton"></div></div>`;
    let data = null;
    const load = async () => {
      const res = document.getElementById('vRes');
      res.innerHTML = '<div class="skeleton"></div>';
      try { data = await api(`/ber/bevallas?from=${document.getElementById('vFrom').value}&to=${document.getElementById('vTo').value}`); }
      catch (e) { res.innerHTML = `<div class="empty">${esc(e.message)}</div>`; document.getElementById('vPng').disabled = true; return; }
      document.getElementById('vPng').disabled = false;
      const o = data.osszesen, k = data.kassza, hasAdo = o.ado > 0;
      res.innerHTML = `
        <div class="stats">
          <div class="stat"><b>${BER.ft(o.brutto)}</b><span>kifizetett bér (bruttó)</span></div>
          ${hasAdo ? `<div class="stat"><b>${BER.ft(o.ado)}</b><span>levont adó</span></div><div class="stat"><b>${BER.ft(o.netto)}</b><span>nettó kifizetés</span></div>` : ''}
          <div class="stat"><b>${o.letszam}</b><span>munkavállaló</span><small>${o.kifizetesek} kifizetés</small></div>
          <div class="stat"><b class="${k.zaro < 0 ? 'neg' : ''}">${BER.ft(k.zaro)}</b><span>kassza a végén</span><small>nyitó: ${BER.ft(k.nyito)}</small></div>
        </div>
        <h3>Kinek mennyit fizettünk ki</h3>
        ${data.szemelyek.length ? `<div class="sheet-wrap"><table class="sheet"><thead><tr><th>Munkavállaló</th><th class="num">Kifizetés</th><th class="num">Alap</th><th class="num">Bónusz + korr.</th><th class="num">Bruttó</th>${hasAdo ? '<th class="num">Adó</th><th class="num">Nettó</th>' : ''}<th>Bérjegyzékek</th></tr></thead><tbody>
          ${data.szemelyek.map(p => `<tr><td><div class="cell" style="display:block"><b>${esc(p.nev)}</b>${p.beosztas ? `<div class="small muted">${esc(p.beosztas)}</div>` : ''}</div></td>
            <td class="num"><div class="cell num">${p.db}×</div></td><td class="num"><div class="cell num">${BER.ft(p.alap)}</div></td><td class="num"><div class="cell num">${BER.ft(p.bonusz + p.korrekcio)}</div></td>
            <td class="num"><div class="cell num"><b>${BER.ft(p.brutto)}</b></div></td>${hasAdo ? `<td class="num"><div class="cell num">${BER.ft(p.ado)}</div></td><td class="num"><div class="cell num"><b>${BER.ft(p.netto)}</b></div></td>` : ''}
            <td><div class="cell small muted">${[...new Set(p.jegyzekek)].map(esc).join(', ')}</div></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">Ebben az időszakban nem volt bérkifizetés.</div>'}
        <div class="cards" style="margin-top:18px;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))">
          <section class="panel"><h3>Érintett bérjegyzékek</h3>${data.jegyzekek.length ? `<table class="ber-lines">${data.jegyzekek.map(j => `<tr><td><a href="#ber/jegyzekek/${j.id}">${esc(j.szam)}</a> <span class="small muted">${BER.hu(j.datum_tol)} – ${BER.hu(j.datum_ig)}, ${j.db} fő</span></td><td class="num"><b>${BER.ft(j.brutto)}</b></td></tr>`).join('')}</table>` : '<p class="muted">Nincs.</p>'}</section>
          <section class="panel"><h3>Kassza az időszakban</h3><table class="ber-lines">
            <tr><td>Nyitó egyenleg</td><td class="num">${BER.ft(k.nyito)}</td></tr>
            ${k.toke ? `<tr><td>➕ Tőkebefizetés</td><td class="num">${BER.ft(k.toke)}</td></tr>` : ''}<tr><td>➕ Bevétel</td><td class="num">${BER.ft(k.bevetel)}</td></tr>
            ${k.korrekcio_plusz ? `<tr><td>➕ Korrekció</td><td class="num">${BER.ft(k.korrekcio_plusz)}</td></tr>` : ''}
            <tr><td>➖ Bérköltség</td><td class="num">−${BER.ft(k.berkoltseg)}</td></tr><tr><td>➖ Egyéb kiadás</td><td class="num">−${BER.ft(k.egyeb_kiadas)}</td></tr>
            <tr class="total"><td>Záró egyenleg</td><td class="num">${BER.ft(k.zaro)}</td></tr></table></section>
        </div>`;
    };
    body().querySelectorAll('[data-pre]').forEach(b => b.onclick = () => { const [, f, t] = P[b.dataset.pre]; document.getElementById('vFrom').value = f; document.getElementById('vTo').value = t; load(); });
    document.getElementById('vCalc').onclick = load;
    document.getElementById('vPng').onclick = () => data && BER.kepDialog(null, null, data);
    load();
  }

  // ── Cég és kassza ───────────────────────────────────────────────
  async function viewCeg() {
    body().innerHTML = '<div class="skeleton"></div>';
    let d;
    try { d = await api('/ceg'); } catch (e) { body().innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const admin = USER.isAdmin, dis = admin ? '' : 'disabled', c = d.ceg;
    const TIP = { bevetel: ['approved', 'Bevétel'], kiadas: ['rejected', 'Kiadás'], toke: ['blue', 'Tőkebefizetés'], korrekcio: ['', 'Korrekció'], ber: ['pending', 'Bérfizetés'] };
    const naplo = [...d.tetelek.map(t => ({ ...t, kezi: true })), ...d.berek.map(b => ({ id: b.id, tipus: 'ber', osszeg: -b.osszeg, leiras: `${b.szam} (${BER.hu(b.datum_tol)} – ${BER.hu(b.datum_ig)}), ${b.db} fő`, ido: b.ido, ref: b.id }))].sort((a, b) => b.ido - a.ido);
    body().innerHTML = `
      <div class="stats">
        <div class="stat"><b class="${d.egyenleg < 0 ? 'neg' : ''}">${BER.ft(d.egyenleg)}</b><span>kassza egyenlege</span></div>
        <div class="stat"><b>${BER.ft(d.bevetel)}</b><span>bevétel összesen</span><small>tőke: ${BER.ft(d.toke)}</small></div>
        <div class="stat"><b>${BER.ft(d.berre_kifizetve)}</b><span>bérekre kifizetve</span><small>${d.berfizetesek ? `${d.berfizetesek} kifizetés` : 'még nem volt bérfizetés'}</small></div>
        <div class="stat"><b>${BER.ft(d.egyeb_kiadas)}</b><span>egyéb kiadás</span></div>
      </div>
      <div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr))">
        <section class="panel"><h3>Alapadatok</h3>
          <form class="form" id="cegForm">
            <label>Cégnév<input name="nev" value="${esc(c.nev)}" maxlength="80" ${dis}></label>
            <div class="row"><label>Adószám<input name="adoszam" value="${esc(c.adoszam)}" maxlength="30" placeholder="HU12345678" ${dis}></label>
              <label>Alapítva<input name="alapitva" type="date" value="${esc(c.alapitva)}" ${dis}></label></div>
            <label>Cím<input name="cim" value="${esc(c.cim)}" maxlength="120" placeholder="pl. Alkotmány utca" ${dis}></label>
            <div class="row"><label>Adózási forma<select name="adozasi_forma" ${dis}><option value="MENTES" ${c.adozasi_forma === 'MENTES' ? 'selected' : ''}>Mentes</option><option value="ADOZO" ${c.adozasi_forma === 'ADOZO' ? 'selected' : ''}>Adózó</option></select></label>
              <label>Levont adó a bérből (%)<input name="ado_szazalek" type="number" step="0.5" min="0" max="100" value="${c.ado_szazalek}" ${c.adozasi_forma === 'MENTES' || !admin ? 'disabled' : ''}></label></div>
            <p class="small muted">Mentes cégnél a bruttó = nettó. Adózónál a bérjegyzékben külön látszik a levont adó és a kézhez kapott nettó.</p>
            ${admin ? '<div class="form-actions"><button class="btn">Mentés</button></div>' : ''}
          </form></section>
        <section class="panel"><h3>Könyvelés a kasszába</h3>
          ${admin ? `<form class="form" id="kForm">
            <div class="row"><label>Típus<select name="tipus"><option value="bevetel">Bevétel</option><option value="kiadas">Kiadás</option><option value="toke">Tőkebefizetés</option><option value="korrekcio">Korrekció (±)</option></select></label>
              <label>Összeg (Ft)<input name="osszeg" type="number" step="100" required placeholder="50000"></label></div>
            <label>Leírás<input name="leiras" required maxlength="200" placeholder="pl. Önkormányzati megbízás – hóeltakarítás"></label>
            <div class="form-actions"><button class="btn">Könyvelés</button></div></form>` : '<p class="muted">A kasszába csak admin könyvelhet.</p>'}
          <p class="small muted">A bérfizetéseket nem kell beírni: amikor egy bérjegyzékben kipipálod a kifizetést, a rendszer automatikusan levonja a kasszából.</p>
        </section>
      </div>
      <h3 style="margin-top:22px">Kassza napló</h3>
      ${naplo.length ? `<div class="sheet-wrap"><table class="sheet"><thead><tr><th>Időpont</th><th>Típus</th><th>Leírás</th><th class="num">Összeg</th><th>Ki</th><th></th></tr></thead><tbody>
        ${naplo.map(t => { const [cl, lb] = TIP[t.tipus] || ['', t.tipus]; return `<tr>
          <td><div class="cell small">${fmt.dt(t.ido)}</div></td><td><div class="cell"><span class="badge ${cl}">${lb}</span></div></td>
          <td><div class="cell">${t.ref ? `<a href="#ber/jegyzekek/${t.ref}">${esc(t.leiras)}</a>` : esc(t.leiras)}</div></td>
          <td class="num"><div class="cell num"><b class="${t.osszeg < 0 ? 'neg' : 'pos'}">${t.osszeg > 0 ? '+' : ''}${BER.ft(t.osszeg)}</b></div></td>
          <td><div class="cell small">${esc(t.letrehozta_nev || '')}</div></td>
          <td>${t.kezi && admin ? `<button class="btn ghost sm" data-kdel="${t.id}" aria-label="Tétel törlése">🗑</button>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>` : '<div class="empty">Még nincs tétel a kasszában. Könyveld be a cég tőkéjét vagy az első bevételt.</div>'}`;
    const B = body();
    const cf = B.querySelector('#cegForm');
    cf.adozasi_forma.onchange = () => { cf.ado_szazalek.disabled = cf.adozasi_forma.value === 'MENTES' || !admin; if (cf.adozasi_forma.value === 'MENTES') cf.ado_szazalek.value = 0; };
    if (admin) cf.onsubmit = async e => {
      e.preventDefault();
      const body2 = Object.fromEntries(new FormData(cf));
      try { await api('/ceg', { method: 'POST', body: body2 }); toast('Cégadatok mentve.'); await refreshConf(); viewCeg(); } catch (err) { toast(err.message, 'err'); }
    };
    B.querySelector('#kForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      try { const r = await api('/kassza', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(`Könyvelve. Egyenleg: ${BER.ft(r.egyenleg)}`); await refreshConf(); viewCeg(); }
      catch (err) { toast(err.message, 'err'); }
    });
    B.querySelectorAll('[data-kdel]').forEach(b => b.onclick = async () => {
      if (!confirm('Törlöd ezt a kassza tételt?')) return;
      try { await api('/kassza/torles', { method: 'POST', body: { id: b.dataset.kdel } }); await refreshConf(); viewCeg(); } catch (err) { toast(err.message, 'err'); }
    });
  }

  // ── Szabályok ───────────────────────────────────────────────────
  function viewSzabalyok() {
    const admin = USER.isAdmin;
    const cfg = JSON.parse(JSON.stringify(conf.cfg));
    const dis = admin ? '' : 'disabled';
    const kindOpts = sel => Object.entries(conf.kinds).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(v.label)}</option>`).join('');
    const ruleRow = (r, i) => `<tr data-i="${i}">
      <td><label class="switch"><input type="checkbox" data-f="aktiv" ${r.aktiv !== false ? 'checked' : ''} ${dis}><span></span></label></td>
      <td><input class="cell-in" data-f="nev" value="${esc(r.nev)}" maxlength="60" ${dis} aria-label="Megnevezés"></td>
      <td><select class="cell-in" data-f="forras" ${dis} aria-label="Mi alapján">${Object.entries(conf.forrasok).map(([k, v]) => `<option value="${k}" ${k === r.forras ? 'selected' : ''}>${esc(v.nev)}</option>`).join('')}</select>
        ${r.forras === 'post' ? `<select class="cell-in" data-f="kind" ${dis} aria-label="Bejegyzés típusa">${kindOpts(r.kind)}</select>${conf.kinds[r.kind]?.status ? `<label class="small" style="display:flex;gap:6px;padding:4px 10px"><input type="checkbox" data-f="csak_elfogadott" ${r.csak_elfogadott ? 'checked' : ''} ${dis} style="width:auto"> csak az elfogadottak</label>` : ''}` : ''}</td>
      <td><select class="cell-in" data-f="tipus" ${dis} aria-label="Alap vagy bónusz"><option value="alap" ${r.tipus === 'alap' ? 'selected' : ''}>Alap</option><option value="bonusz" ${r.tipus !== 'alap' ? 'selected' : ''}>Bónusz</option></select></td>
      <td class="num"><input class="cell-in num" type="number" min="0" step="100" data-f="ertek" value="${r.ertek}" ${dis} aria-label="Forint egységenként"><small class="muted unit">Ft / ${esc(conf.forrasok[r.forras]?.egyseg || '')}</small></td>
      <td class="num"><input class="cell-in num" type="number" min="0" data-f="kuszob" value="${r.kuszob || ''}" placeholder="–" ${dis} aria-label="Küszöb"></td>
      <td class="num"><input class="cell-in num" type="number" min="0" data-f="max" value="${r.max || ''}" placeholder="–" ${dis} aria-label="Legfeljebb"></td>
      <td>${admin ? `<button type="button" class="btn ghost sm" data-del="${i}" aria-label="Szabály törlése">🗑</button>` : ''}</td></tr>`;
    const draw = () => {
      body().innerHTML = `
        ${admin ? '' : '<div class="callout">A szabályokat csak admin módosíthatja; itt megnézheted, mi alapján számol a rendszer.</div>'}
        <div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))">
          <section class="panel"><h3>Alapbeállítások</h3>
            <div class="form">
              <label>Fizetési időszak (ez az alapértelmezett a számfejtésnél és a dolgozók becslésénél)<select id="sId" ${dis}><option value="het" ${cfg.idoszak === 'het' ? 'selected' : ''}>Heti</option><option value="ket_het" ${cfg.idoszak === 'ket_het' ? 'selected' : ''}>Kéthetente</option><option value="honap" ${cfg.idoszak === 'honap' ? 'selected' : ''}>Havi</option></select></label>
              <div class="row"><label>Fix alapfizetés időszakonként (Ft)<input id="sAlap" type="number" min="0" step="500" value="${cfg.alapfizetes}" ${dis}></label>
                <label>…ha legalább ennyi órát dolgozott<input id="sMin" type="number" min="0" value="${cfg.alap_min_ora}" ${dis}></label></div>
              <div class="row"><label>Egy naplóbejegyzés legfeljebb (óra)<input id="sMax" type="number" min="1" max="48" value="${cfg.max_ora_bejegyzes}" ${dis}></label>
                <label>Órák kerekítése<select id="sKer" ${dis}>${[1, 5, 10, 15, 30, 60].map(m => `<option value="${m}" ${cfg.kerekites === m ? 'selected' : ''}>${m} perc</option>`).join('')}</select></label></div>
              <p class="small muted">Az átfedő szolgálati naplókat a rendszer csak egyszer számolja, és jelzi őket.</p>
            </div></section>
          <section class="panel"><h3>Beosztási pótlék</h3>
            <p class="small muted">Az alapfizetésre (alap típusú tételekre) jön rá, százalékban. A beosztás a Discord-rang.</p>
            ${conf.positionRoles.length ? `<div class="form">${conf.positionRoles.map(p => `<label style="display:flex;align-items:center;gap:10px"><span style="flex:1">${esc(p.name)}</span><input type="number" style="width:90px" data-pot="${p.id}" value="${cfg.potlek[p.id] || ''}" placeholder="0" ${dis}> %</label>`).join('')}</div>` : '<p class="muted">Még nincsenek beosztás-rangok beállítva (Discord és bot oldal).</p>'}
          </section>
          <section class="panel wide"><h3>Szabályok – mi után mennyi jár</h3>
            <div class="sheet-wrap"><table class="sheet ber-rules"><thead><tr><th>Aktív</th><th>Megnevezés</th><th>Mi alapján</th><th>Típus</th><th class="num">Összeg</th><th class="num" title="Ennyi egység alatt nem jár">Küszöb</th><th class="num" title="Ennél több nem számít">Legfeljebb</th><th></th></tr></thead>
              <tbody>${cfg.szabalyok.map(ruleRow).join('')}</tbody></table></div>
            ${admin ? '<button type="button" class="btn ghost sm" id="sAdd" style="margin-top:10px">+ Új szabály</button>' : ''}
            <div class="callout" style="margin-top:14px;display:block" id="sPelda"></div>
          </section>
        </div>
        ${admin ? '<div class="form-actions" style="margin-top:14px"><button class="btn" id="sSave">Mentés</button></div>' : ''}`;
      example();
      const B = body();
      B.querySelectorAll('[data-i] [data-f]').forEach(el => el.addEventListener('change', () => {
        const r = cfg.szabalyok[+el.closest('[data-i]').dataset.i];
        const f = el.dataset.f;
        r[f] = el.type === 'checkbox' ? el.checked : (['ertek', 'kuszob', 'max'].includes(f) ? Number(el.value) || 0 : el.value);
        if (f === 'forras' && r.forras === 'post' && !r.kind) r.kind = 'jelentes';
        if (f === 'forras' || f === 'kind') draw(); else example();
      }));
      B.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { cfg.szabalyok.splice(+b.dataset.del, 1); draw(); });
      B.querySelector('#sAdd')?.addEventListener('click', () => { cfg.szabalyok.push({ nev: 'Új bónusz', forras: 'post', kind: 'jelentes', ertek: 1000, tipus: 'bonusz', aktiv: true }); draw(); });
      const bindNum = (id, k) => B.querySelector(id)?.addEventListener('change', e => { cfg[k] = e.target.tagName === 'SELECT' && k === 'idoszak' ? e.target.value : Number(e.target.value) || 0; example(); });
      bindNum('#sId', 'idoszak'); bindNum('#sAlap', 'alapfizetes'); bindNum('#sMin', 'alap_min_ora'); bindNum('#sMax', 'max_ora_bejegyzes'); bindNum('#sKer', 'kerekites');
      B.querySelectorAll('[data-pot]').forEach(i => i.addEventListener('change', () => { const v = Number(i.value) || 0; if (v) cfg.potlek[i.dataset.pot] = v; else delete cfg.potlek[i.dataset.pot]; }));
      B.querySelector('#sSave')?.addEventListener('click', async () => {
        try { const r = await api('/ber/beallitas', { method: 'POST', body: cfg }); conf.cfg = r.cfg; toast('Bérszabályok mentve.'); draw(); }
        catch (e) { toast(e.message, 'err'); }
      });
    };
    // élő példa: mit kap, aki 1 órát dolgozik és mindenből egyet csinál
    function example() {
      const el = document.getElementById('sPelda'); if (!el) return;
      const act = cfg.szabalyok.filter(r => r.aktiv !== false && r.ertek);
      const ora = act.filter(r => r.forras === 'szolgalati_ora');
      const parts = [];
      let sum = 0;
      if (cfg.alapfizetes) { parts.push(`alapfizetés ${BER.ft(cfg.alapfizetes)}${cfg.alap_min_ora ? ` (ha legalább ${cfg.alap_min_ora} óra)` : ''}`); if (!cfg.alap_min_ora || cfg.alap_min_ora <= 4) sum += cfg.alapfizetes; }
      for (const r of act) {
        const n = r.forras === 'szolgalati_ora' ? 4 : 1;
        if (r.kuszob && n < r.kuszob) continue;
        const v = n * r.ertek; sum += v;
        parts.push(`${r.nev}: ${n} ${conf.forrasok[r.forras].egyseg} × ${BER.ft(r.ertek)} = ${BER.ft(v)}`);
      }
      el.innerHTML = `<b>Példa:</b> aki 4 órát szolgál, és mindenből egyet beküld, az ${parts.length ? `ennyit kap: ${parts.map(esc).join(' + ')} → <b>${BER.ft(sum)}</b>` : 'jelenleg semmit sem kap (nincs aktív szabály).'}${ora.length ? '' : '<br>⚠ Nincs szolgálati órára vonatkozó szabály, így az órák nem számítanak.'}`;
    }
    draw();
  }
}

// ══════════════════════════════════════════════════════════════════
//  Fizetésem (minden dolgozó)
// ══════════════════════════════════════════════════════════════════
async function pageFizetes(main) {
  main.innerHTML = `<div class="page-head"><div><h2>💰 Fizetésem</h2><p class="intro">A fizetésed a szolgálati naplód és a beküldött anyagaid alapján számolódik. Itt látod, mennyi jön össze ebben az időszakban, és a korábbi kifizetéseidet.</p></div></div><div id="fzBody"><div class="skeleton"></div></div>`;
  let d;
  try { d = await api('/ber/sajat'); } catch (e) { document.getElementById('fzBody').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const b = d.becsles;
  const paid = d.jegyzekek.filter(j => j.kifizetve).reduce((a, j) => a + j.netto, 0);
  const waiting = d.jegyzekek.filter(j => !j.kifizetve);
  document.getElementById('fzBody').innerHTML = `
    <div class="cards">
      <section class="panel ber-now"><h3>Ebben az időszakban eddig</h3><p class="muted small">${BER.hu(d.idoszak.from)} – ${BER.hu(d.idoszak.to)} · becslés, a végleges összeget a vezetőség rögzíti</p>
        <div class="big">${BER.ft(b?.netto ?? b?.osszeg ?? 0)}</div>${b?.ado ? `<p class="small muted">bruttó ${BER.ft(b.osszeg)}, ebből ${d.ceg.ado_szazalek}% adó</p>` : ''}
        ${d.jegyzekek.some(j => j.datum_tol <= d.idoszak.to && j.datum_ig >= d.idoszak.from) ? '<p class="small muted">ℹ Erre az időszakra már készült bérjegyzék – a végleges összeg lent, a Korábbi bérjegyzékeim között látszik.</p>' : ''}
        ${b && b.tetelek.length ? BER.breakdown(b) : '<p class="muted">Még nincs elszámolható munkád ebben az időszakban. Írd meg a szolgálati naplódat a munka végén!</p>'}
      </section>
      <section class="panel"><h3>Mi után mennyi jár?</h3><p class="small muted">Munkáltató: ${esc(d.ceg.nev)}${d.ceg.adoszam ? ` · adószám ${esc(d.ceg.adoszam)}` : ''} · ${d.ceg.adozasi_forma === 'MENTES' ? 'adómentes kifizetés' : `${d.ceg.ado_szazalek}% adólevonás`}</p>
        <ul class="ber-rulelist">${d.alapfizetes ? `<li>🧾 Alapfizetés: <b>${BER.ft(d.alapfizetes)}</b> / időszak</li>` : ''}${d.szabalyok.map(r => `<li>${r.tipus === 'alap' ? '🧾' : '⭐'} ${esc(r.nev)}: <b>${BER.ft(r.ertek)}</b> / ${esc(r.egyseg)}${r.max ? ` <span class="muted">(legfeljebb ${r.max})</span>` : ''}${r.kuszob ? ` <span class="muted">(legalább ${r.kuszob} után)</span>` : ''}</li>`).join('')}</ul>
        <div class="stats" style="margin:14px 0 0"><div class="stat"><b>${BER.ft(paid)}</b><span>eddig kifizetve</span></div><div class="stat"><b>${BER.ft(waiting.reduce((a, j) => a + j.netto, 0))}</b><span>kifizetésre vár</span></div></div>
      </section>
    </div>
    <h3 style="margin-top:22px">Korábbi bérjegyzékeim</h3>
    ${d.jegyzekek.length ? `<div class="sheet-wrap"><table class="sheet ber-table"><thead><tr><th>Időszak</th><th class="num">Alap</th><th class="num">Bónusz</th><th class="num">Korrekció</th><th class="num">Összeg</th><th>Állapot</th></tr></thead><tbody>
      ${d.jegyzekek.map((j, i) => `<tr class="ber-row"><td><div style="display:flex;align-items:center"><button type="button" class="ber-name" data-open="${i}"><span class="caret">▸</span> <b>${BER.hu(j.datum_tol)} – ${BER.hu(j.datum_ig)}</b><small>${esc(j.szam)}</small></button><button type="button" class="btn ghost sm" data-slip="${i}" title="Bérpapír képként" aria-label="Bérpapír képként" style="margin-right:8px">🧾</button></div></td>
        <td class="num"><div class="cell num">${BER.ft(j.alap + j.potlek)}</div></td><td class="num"><div class="cell num">${BER.ft(j.bonusz)}</div></td><td class="num"><div class="cell num">${j.korrekcio ? BER.ft(j.korrekcio) : '–'}</div></td>
        <td class="num"><div class="cell num"><b>${BER.ft(j.netto)}</b>${j.ado ? `<small class="muted" style="display:block">bruttó ${BER.ft(j.osszeg)}</small>` : ''}</div></td>
        <td><div class="cell">${j.kifizetve ? `<span class="badge approved">Kifizetve</span>&nbsp;<small class="muted">${fmt.dt(j.kifizetve_at)}</small>` : '<span class="badge pending">Kifizetésre vár</span>'}</div></td></tr>
        <tr class="ber-detail" data-d="${i}" hidden><td colspan="6">${BER.breakdown(j)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Még nincs rögzített bérjegyzéked.</div>'}`;
  main.querySelectorAll('[data-open]').forEach(btn => btn.onclick = () => {
    const tr = main.querySelector(`[data-d="${btn.dataset.open}"]`); tr.hidden = !tr.hidden;
    btn.querySelector('.caret').textContent = tr.hidden ? '▸' : '▾';
  });
  main.querySelectorAll('[data-slip]').forEach(btn => btn.onclick = () => {
    const j = d.jegyzekek[+btn.dataset.slip];
    const t = { ...j, reszletek: { tetelek: j.tetelek, potlek_szazalek: j.potlek_szazalek } };
    BER.kepDialog({ szam: j.szam, datum_tol: j.datum_tol, datum_ig: j.datum_ig, letrehozta_nev: j.letrehozta_nev, letrehozva: j.letrehozva, ceg: d.ceg, tetelek: [t] }, t);
  });
}


// ══════════════════════════════════════════════════════════════════
//  Bérjegyzék és bérpapír PNG-ben (Discordra küldhető)
// ══════════════════════════════════════════════════════════════════
BER.logo = null;
BER.loadLogo = async () => {
  if (BER.logo !== null) return BER.logo;
  try { const t = await (await fetch('assets/img/logo.svg')).text(); BER.logo = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(t))); }
  catch { BER.logo = ''; }
  return BER.logo;
};

BER.svgDoc = async (f, t) => {
  const W = 1240, PAD = 64, F = "Arial, 'Helvetica Neue', Helvetica, sans-serif";
  const NAVY = '#0f2342', ORANGE = '#ee7203', INK = '#1a1f29', MUTED = '#5d6573', LINE = '#d9dde3';
  const X = (s, n) => { s = String(s ?? ''); return esc(s.length > n ? s.slice(0, n - 1) + '…' : s); };
  const T = (x, y, s, size, o = {}) => `<text x="${x}" y="${y}" font-family="${F}" font-size="${size}" font-weight="${o.w || 400}" fill="${o.c || INK}" text-anchor="${o.a || 'start'}"${o.ls ? ` letter-spacing="${o.ls}"` : ''}>${s}</text>`;
  const ft = BER.ft, logo = await BER.loadLogo();
  const c = f.ceg || {}, now = new Date();
  const hasAdo = f.tetelek.some(x => x.ado);
  const cim = t ? 'BÉRPAPÍR' : 'BÉRJEGYZÉK';
  let y = 0, body = '';
  // fejléc sáv
  body += `<rect width="${W}" height="150" fill="${NAVY}"/><rect y="150" width="${W}" height="8" fill="${ORANGE}"/>`;
  if (logo) body += `<image href="${logo}" x="${PAD}" y="34" width="82" height="82"/>`;
  body += T(PAD + 104, 74, X(c.nev || 'Mezőkovácsházi Mérnökség', 40), 30, { w: 700, c: '#fff' });
  body += T(PAD + 104, 106, 'Magyar Közút · ' + (t ? 'Munkabér-elszámolás' : 'Bérkifizetési összesítő'), 18, { c: '#c9d3e3' });
  body += T(W - PAD, 72, cim, 34, { w: 700, c: '#fff', a: 'end', ls: 3 });
  body += T(W - PAD, 106, X(f.szam, 30), 20, { w: 700, c: ORANGE, a: 'end' });
  y = 200;
  // adatblokk
  const meta = [
    ['Kifizető', c.nev || '—'], ['Adószám', c.adoszam || '—'],
    ['Székhely', c.cim || '—'], ['Adózási forma', c.adozasi_forma === 'ADOZO' ? `adózó (${String(c.ado_szazalek).replace('.', ',')}%)` : 'mentes'],
    ['Elszámolási időszak', `${BER.hu(f.datum_tol)} – ${BER.hu(f.datum_ig)}`], ['Kiállította', `${f.letrehozta_nev || '—'}, ${fmt.date ? fmt.date(f.letrehozva) : new Date(f.letrehozva).toLocaleDateString('hu-HU')}`],
  ];
  if (t) meta.push(['Munkavállaló', t.nev], ['Beosztás', t.beosztas || '—']);
  meta.forEach(([k, v], i) => {
    const cx = PAD + (i % 2) * ((W - 2 * PAD) / 2), cy = y + Math.floor(i / 2) * 58;
    body += T(cx, cy, k.toUpperCase(), 13, { c: MUTED, w: 700, ls: 1 }) + T(cx, cy + 26, X(v, 44), 21, { w: 700 });
  });
  y += Math.ceil(meta.length / 2) * 58 + 18;
  body += `<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="${LINE}" stroke-width="2"/>`;
  y += 40;

  if (!t) {
    // ── összesítő táblázat
    const cols = hasAdo
      ? [['Munkavállaló', PAD, 'start', 26], ['Alap', 560, 'end'], ['Bónusz', 690, 'end'], ['Bruttó', 820, 'end'], ['Adó', 930, 'end'], ['Nettó', 1060, 'end'], ['Kifizetve', W - PAD, 'end']]
      : [['Munkavállaló', PAD, 'start', 30], ['Alap', 620, 'end'], ['Bónusz', 760, 'end'], ['Korrekció', 900, 'end'], ['Összeg', 1040, 'end'], ['Kifizetve', W - PAD, 'end']];
    body += `<rect x="${PAD - 14}" y="${y - 28}" width="${W - 2 * PAD + 28}" height="42" rx="6" fill="${NAVY}"/>`;
    cols.forEach(([h, x, a]) => { body += T(x, y, h.toUpperCase(), 13, { c: '#fff', w: 700, a, ls: 1 }); });
    y += 44;
    f.tetelek.forEach((r, i) => {
      if (i % 2) body += `<rect x="${PAD - 14}" y="${y - 30}" width="${W - 2 * PAD + 28}" height="52" fill="#f3f5f8"/>`;
      const paid = r.kifizetve ? (r.kifizetve_at ? new Date(r.kifizetve_at).toLocaleDateString('hu-HU', { month: '2-digit', day: '2-digit' }) : 'igen') : '—';
      body += T(PAD, y - 4, X(r.nev, cols[0][3]), 19, { w: 700 }) + T(PAD, y + 16, X(r.beosztas || '', 40), 13, { c: MUTED });
      const vals = hasAdo
        ? [ft(r.alap + r.potlek), ft(r.bonusz + r.korrekcio), ft(r.osszeg), '−' + ft(r.ado), ft(r.netto)]
        : [ft(r.alap + r.potlek), ft(r.bonusz), r.korrekcio ? (r.korrekcio > 0 ? '+' : '') + ft(r.korrekcio) : '–', ft(r.osszeg)];
      vals.forEach((v, k) => { body += T(cols[k + 1][1], y + 4, v, 18, { w: k === vals.length - 1 ? 700 : 400, a: 'end' }); });
      body += T(W - PAD, y + 4, r.kifizetve ? `✓ ${paid}` : 'függőben', 16, { w: 700, a: 'end', c: r.kifizetve ? '#15803d' : '#a16207' });
      y += 52;
    });
    const sum = k => f.tetelek.reduce((a, r) => a + (k(r) || 0), 0);
    const paidSum = f.tetelek.filter(r => r.kifizetve).reduce((a, r) => a + (r.netto ?? r.osszeg), 0);
    y += 6;
    body += `<line x1="${PAD - 14}" y1="${y - 26}" x2="${W - PAD + 14}" y2="${y - 26}" stroke="${INK}" stroke-width="2.5"/>`;
    body += T(PAD, y + 4, `Összesen (${f.tetelek.length} fő)`, 19, { w: 700 });
    const tot = hasAdo ? [sum(r => r.alap + r.potlek), sum(r => r.bonusz + r.korrekcio), sum(r => r.osszeg), -sum(r => r.ado), sum(r => r.netto)] : [sum(r => r.alap + r.potlek), sum(r => r.bonusz), sum(r => r.korrekcio), sum(r => r.osszeg)];
    tot.forEach((v, k) => { body += T(cols[k + 1][1], y + 4, (v < 0 ? '−' + ft(-v) : ft(v)), 18, { w: 700, a: 'end' }); });
    y += 56;
    // kiemelt összesítő doboz
    const nKif = f.tetelek.filter(r => r.kifizetve).length;
    body += `<rect x="${PAD}" y="${y}" width="${W - 2 * PAD}" height="96" rx="10" fill="#fff7ed" stroke="${ORANGE}" stroke-width="2"/>`;
    body += T(PAD + 26, y + 40, 'KIFIZETENDŐ ÖSSZESEN', 14, { c: MUTED, w: 700, ls: 1 }) + T(PAD + 26, y + 76, ft(sum(r => r.netto ?? r.osszeg)), 32, { w: 700 });
    body += T(W / 2 + 20, y + 40, 'EBBŐL KIFIZETVE', 14, { c: MUTED, w: 700, ls: 1 }) + T(W / 2 + 20, y + 76, `${ft(paidSum)}  (${nKif}/${f.tetelek.length} fő)`, 26, { w: 700, c: nKif === f.tetelek.length ? '#15803d' : INK });
    y += 136;
  } else {
    // ── bérpapír: tételes elszámolás
    const lines = (t.reszletek?.tetelek || []).filter(x => x.osszeg || x.szabaly === '_alap');
    body += `<rect x="${PAD - 14}" y="${y - 28}" width="${W - 2 * PAD + 28}" height="42" rx="6" fill="${NAVY}"/>`;
    [['Megnevezés', PAD, 'start'], ['Mennyiség', 700, 'end'], ['Egységár', 900, 'end'], ['Összeg', W - PAD, 'end']].forEach(([h, x, a]) => { body += T(x, y, h.toUpperCase(), 13, { c: '#fff', w: 700, a, ls: 1 }); });
    y += 46;
    const row = (a, b, cc, d, o = {}) => { body += T(PAD, y, a, 19, { w: o.w || 400, c: o.c }) + T(700, y, b, 18, { a: 'end', c: MUTED }) + T(900, y, cc, 18, { a: 'end', c: MUTED }) + T(W - PAD, y, d, 19, { a: 'end', w: 700, c: o.c }); body += `<line x1="${PAD - 14}" y1="${y + 16}" x2="${W - PAD + 14}" y2="${y + 16}" stroke="${LINE}"/>`; y += 46; };
    const alap = lines.filter(x => x.tipus === 'alap'), bon = lines.filter(x => x.tipus !== 'alap');
    alap.forEach(x => row(X(x.nev, 40), x.szabaly === '_alap' ? '' : `${BER.num(x.mennyiseg)} ${x.egyseg}`, x.szabaly === '_alap' ? '' : ft(x.egysegar), ft(x.osszeg)));
    if (t.potlek) row(`Beosztási pótlék (${t.reszletek?.potlek_szazalek || ''}%)`, '', '', ft(t.potlek));
    if (bon.length) { body += T(PAD, y - 10, 'BÓNUSZOK', 13, { c: MUTED, w: 700, ls: 1 }); y += 18; bon.forEach(x => row(X(x.nev, 40), `${BER.num(x.mennyiseg)} ${x.egyseg}`, ft(x.egysegar), ft(x.osszeg))); }
    if (t.korrekcio) row(X(`Korrekció – ${t.korrekcio_ok || ''}`, 52), '', '', (t.korrekcio > 0 ? '+' : '−') + ft(Math.abs(t.korrekcio)), { c: t.korrekcio > 0 ? '#15803d' : '#b4232a' });
    y += 10;
    body += `<rect x="${PAD}" y="${y}" width="${W - 2 * PAD}" height="${t.ado ? 150 : 96}" rx="10" fill="#fff7ed" stroke="${ORANGE}" stroke-width="2"/>`;
    if (t.ado) {
      body += T(PAD + 26, y + 38, 'Bruttó', 18, { c: MUTED }) + T(W - PAD - 26, y + 38, ft(t.osszeg), 20, { a: 'end', w: 700 });
      body += T(PAD + 26, y + 72, `Levont adó (${c.ado_szazalek}%)`, 18, { c: MUTED }) + T(W - PAD - 26, y + 72, '−' + ft(t.ado), 20, { a: 'end', w: 700 });
      body += T(PAD + 26, y + 122, 'NETTÓ KIFIZETÉS', 15, { c: MUTED, w: 700, ls: 1 }) + T(W - PAD - 26, y + 124, ft(t.netto), 34, { a: 'end', w: 700 });
      y += 150;
    } else {
      body += T(PAD + 26, y + 58, 'KIFIZETÉS ÖSSZESEN', 15, { c: MUTED, w: 700, ls: 1 }) + T(W - PAD - 26, y + 62, ft(t.netto ?? t.osszeg), 34, { a: 'end', w: 700 });
      y += 96;
    }
    y += 34;
    body += T(PAD, y, t.kifizetve ? `✓ Kifizetve: ${new Date(t.kifizetve_at).toLocaleString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })} – kifizette: ${X(t.kifizetve_by, 30)}` : 'Állapot: kifizetésre vár', 19, { w: 700, c: t.kifizetve ? '#15803d' : '#a16207' });
    y += 50;
  }
  // aláírások
  y += 30;
  const sig = (x, label, name) => `<line x1="${x}" y1="${y}" x2="${x + 400}" y2="${y}" stroke="${INK}" stroke-width="1.5"/>` + T(x + 200, y + 26, label, 15, { a: 'middle', c: MUTED }) + (name ? T(x + 200, y - 12, X(name, 36), 20, { a: 'middle', w: 700 }) : '');
  body += sig(PAD, 'Kiállította', f.letrehozta_nev) + sig(W - PAD - 400, t ? 'Átvette (munkavállaló)' : 'Jóváhagyta (mérnökségvezető)', t ? '' : '');
  y += 80;
  body += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="${LINE}"/>`;
  body += T(PAD, y + 34, X(`${c.nev || ''}${c.adoszam ? ' · adószám: ' + c.adoszam : ''}${c.cim ? ' · ' + c.cim : ''}`, 90), 14, { c: MUTED });
  body += T(W - PAD, y + 34, `Készült: ${now.toLocaleString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`, 14, { c: MUTED, a: 'end' });
  const H = y + 60;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/>${body}</svg>`, W, H };
};

BER.png = async (f, t, scale = 1.5, bev) => {
  const { svg, W, H } = bev ? await BER.svgBevallas(bev) : await BER.svgDoc(f, t);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('A kép előállítása nem sikerült.')); img.src = url; });
    const cv = document.createElement('canvas');
    cv.width = W * scale; cv.height = H * scale;
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise(ok => cv.toBlob(ok, 'image/png'));
  } finally { URL.revokeObjectURL(url); }
};

BER.kepDialog = async (f, t, bev) => {
  const name = (bev ? `Bevallas ${bev.from} ${bev.to}` : t ? `Berpapir ${f.szam} ${t.nev}` : `Berjegyzek ${f.szam}`).replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() + '.png';
  openDialog(bev ? `Bevallás – ${BER.hu(bev.from)} – ${BER.hu(bev.to)}` : t ? `Bérpapír – ${t.nev}` : `Bérjegyzék – ${f.szam}`, '<div class="ber-kep"><span class="spinner"></span> Kép készítése…</div>', true);
  let blob;
  try { blob = await BER.png(f, t, 1.5, bev); } catch (e) { document.getElementById('dlgBody').innerHTML = `<p>${esc(e.message)}</p>`; return; }
  const url = URL.createObjectURL(blob);
  const canCopy = !!(navigator.clipboard && window.ClipboardItem);
  document.getElementById('dlgBody').innerHTML = `<div class="ber-kep"><img src="${url}" alt="${esc(t ? 'Bérpapír' : 'Bérjegyzék')} előnézete"></div>
    <div class="form-actions" style="justify-content:space-between;flex-wrap:wrap;gap:8px"><span class="small muted">Discordon: másold a képet, és illeszd be (Ctrl+V) a beszélgetésbe, vagy töltsd le és csatold.</span>
    <span style="display:flex;gap:8px">${canCopy ? '<button class="btn ghost" id="kCopy">📋 Kép másolása</button>' : ''}<a class="btn" id="kDl" href="${url}" download="${esc(name)}">⬇ Letöltés (PNG)</a></span></div>`;
  document.getElementById('kCopy')?.addEventListener('click', async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('A kép a vágólapon van – illeszd be Discordon Ctrl+V-vel.'); }
    catch { toast('A böngésző nem engedte a másolást – töltsd le a képet.', 'warn'); }
  });
  dlg.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url), 1000), { once: true });
};

/** Bevallás (időszaki bérkifizetési összesítő) képként. */
BER.svgBevallas = async d => {
  const W = 1240, PAD = 64, F = "Arial, 'Helvetica Neue', Helvetica, sans-serif";
  const NAVY = '#0f2342', ORANGE = '#ee7203', INK = '#1a1f29', MUTED = '#5d6573', LINE = '#d9dde3';
  const X = (s, n) => { s = String(s ?? ''); return esc(s.length > n ? s.slice(0, n - 1) + '…' : s); };
  const T = (x, y, s, size, o = {}) => `<text x="${x}" y="${y}" font-family="${F}" font-size="${size}" font-weight="${o.w || 400}" fill="${o.c || INK}" text-anchor="${o.a || 'start'}"${o.ls ? ` letter-spacing="${o.ls}"` : ''}>${s}</text>`;
  const ft = BER.ft, logo = await BER.loadLogo(), c = d.ceg || {}, o = d.osszesen, k = d.kassza, hasAdo = o.ado > 0;
  let b = `<rect width="${W}" height="150" fill="${NAVY}"/><rect y="150" width="${W}" height="8" fill="${ORANGE}"/>`;
  if (logo) b += `<image href="${logo}" x="${PAD}" y="34" width="82" height="82"/>`;
  b += T(PAD + 104, 74, X(c.nev, 40), 30, { w: 700, c: '#fff' }) + T(PAD + 104, 106, 'Magyar Közút · Bérkifizetési bevallás', 18, { c: '#c9d3e3' });
  b += T(W - PAD, 72, 'BEVALLÁS', 34, { w: 700, c: '#fff', a: 'end', ls: 3 }) + T(W - PAD, 106, `${BER.hu(d.from)} – ${BER.hu(d.to)}`, 20, { w: 700, c: ORANGE, a: 'end' });
  let y = 200;
  const meta = [['Bevalló', c.nev || '—'], ['Adószám', c.adoszam || '—'], ['Székhely', c.cim || '—'], ['Adózási forma', c.adozasi_forma === 'ADOZO' ? `adózó (${String(c.ado_szazalek).replace('.', ',')}%)` : 'mentes'],
    ['Bevallási időszak', `${BER.hu(d.from)} – ${BER.hu(d.to)}`], ['Kiállította', `${d.kiallito || USER.username}, ${new Date().toLocaleDateString('hu-HU')}`]];
  meta.forEach(([kk, v], i) => { const cx = PAD + (i % 2) * ((W - 2 * PAD) / 2), cy = y + Math.floor(i / 2) * 58; b += T(cx, cy, kk.toUpperCase(), 13, { c: MUTED, w: 700, ls: 1 }) + T(cx, cy + 26, X(v, 44), 21, { w: 700 }); });
  y += 3 * 58 + 10;
  // összesítő dobozok
  const boxes = [['Kifizetett bér (bruttó)', ft(o.brutto)], ...(hasAdo ? [['Levont adó', ft(o.ado)], ['Nettó kifizetés', ft(o.netto)]] : []), ['Munkavállaló / kifizetés', `${o.letszam} fő / ${o.kifizetesek}`]];
  const bw = (W - 2 * PAD - (boxes.length - 1) * 16) / boxes.length;
  boxes.forEach(([l, v], i) => { const x = PAD + i * (bw + 16); b += `<rect x="${x}" y="${y}" width="${bw}" height="92" rx="10" fill="${i ? '#f3f5f8' : '#fff7ed'}" stroke="${i ? LINE : ORANGE}" stroke-width="2"/>` + T(x + 20, y + 34, l.toUpperCase(), 12, { c: MUTED, w: 700, ls: 1 }) + T(x + 20, y + 72, v, 26, { w: 700 }); });
  y += 140;
  // személyenként
  b += T(PAD, y, 'MUNKAVÁLLALÓNKÉNTI RÉSZLETEZÉS', 15, { w: 700, ls: 1 }); y += 34;
  const cols = hasAdo ? [['Munkavállaló', PAD, 'start'], ['Kifiz.', 520, 'end'], ['Alap', 650, 'end'], ['Bónusz+korr.', 800, 'end'], ['Bruttó', 940, 'end'], ['Adó', 1050, 'end'], ['Nettó', W - PAD, 'end']]
    : [['Munkavállaló', PAD, 'start'], ['Kifizetés', 600, 'end'], ['Alap', 760, 'end'], ['Bónusz + korr.', 950, 'end'], ['Bruttó', W - PAD, 'end']];
  b += `<rect x="${PAD - 14}" y="${y - 28}" width="${W - 2 * PAD + 28}" height="42" rx="6" fill="${NAVY}"/>`;
  cols.forEach(([h, x, a]) => { b += T(x, y, h.toUpperCase(), 13, { c: '#fff', w: 700, a, ls: 1 }); });
  y += 44;
  if (!d.szemelyek.length) { b += T(PAD, y, 'Ebben az időszakban nem volt bérkifizetés.', 18, { c: MUTED }); y += 44; }
  d.szemelyek.forEach((p, i) => {
    if (i % 2) b += `<rect x="${PAD - 14}" y="${y - 30}" width="${W - 2 * PAD + 28}" height="52" fill="#f3f5f8"/>`;
    b += T(PAD, y - 4, X(p.nev, 28), 19, { w: 700 }) + T(PAD, y + 16, X(p.beosztas || '', 36), 13, { c: MUTED });
    const v = hasAdo ? [`${p.db}×`, ft(p.alap), ft(p.bonusz + p.korrekcio), ft(p.brutto), ft(p.ado), ft(p.netto)] : [`${p.db}×`, ft(p.alap), ft(p.bonusz + p.korrekcio), ft(p.brutto)];
    v.forEach((val, j) => { b += T(cols[j + 1][1], y + 4, val, 18, { a: 'end', w: j === v.length - 1 ? 700 : 400 }); });
    y += 52;
  });
  if (d.szemelyek.length) {
    b += `<line x1="${PAD - 14}" y1="${y - 26}" x2="${W - PAD + 14}" y2="${y - 26}" stroke="${INK}" stroke-width="2.5"/>`;
    const sum = f => d.szemelyek.reduce((a, p) => a + f(p), 0);
    const v = hasAdo ? [`${o.kifizetesek}×`, ft(sum(p => p.alap)), ft(sum(p => p.bonusz + p.korrekcio)), ft(o.brutto), ft(o.ado), ft(o.netto)] : [`${o.kifizetesek}×`, ft(sum(p => p.alap)), ft(sum(p => p.bonusz + p.korrekcio)), ft(o.brutto)];
    b += T(PAD, y + 4, `Összesen (${o.letszam} fő)`, 19, { w: 700 });
    v.forEach((val, j) => { b += T(cols[j + 1][1], y + 4, val, 18, { a: 'end', w: 700 }); });
    y += 60;
  }
  // bérjegyzékek + kassza két oszlopban
  const colW = (W - 2 * PAD - 40) / 2, x2 = PAD + colW + 40;
  let yl = y, yr = y;
  b += T(PAD, yl, 'ÉRINTETT BÉRJEGYZÉKEK', 15, { w: 700, ls: 1 }); yl += 34;
  (d.jegyzekek.length ? d.jegyzekek : [null]).forEach(j => {
    if (!j) { b += T(PAD, yl, 'Nincs.', 17, { c: MUTED }); yl += 36; return; }
    b += T(PAD, yl, `${X(j.szam, 16)}`, 18, { w: 700 }) + T(PAD + 150, yl, `${BER.hu(j.datum_tol)} – ${BER.hu(j.datum_ig)}`, 15, { c: MUTED }) + T(PAD + colW, yl, ft(j.brutto), 18, { w: 700, a: 'end' });
    b += `<line x1="${PAD}" y1="${yl + 14}" x2="${PAD + colW}" y2="${yl + 14}" stroke="${LINE}"/>`; yl += 40;
  });
  b += T(x2, yr, 'KASSZA AZ IDŐSZAKBAN', 15, { w: 700, ls: 1 }); yr += 34;
  const kr = [['Nyitó egyenleg', k.nyito], ...(k.toke ? [['+ Tőkebefizetés', k.toke]] : []), ['+ Bevétel', k.bevetel], ...(k.korrekcio_plusz ? [['+ Korrekció', k.korrekcio_plusz]] : []), ['− Bérköltség', -k.berkoltseg], ['− Egyéb kiadás', -k.egyeb_kiadas]];
  kr.forEach(([l, v]) => { b += T(x2, yr, l, 17, { c: MUTED }) + T(x2 + colW, yr, (v < 0 ? '−' : '') + ft(Math.abs(v)), 18, { a: 'end' }); b += `<line x1="${x2}" y1="${yr + 14}" x2="${x2 + colW}" y2="${yr + 14}" stroke="${LINE}"/>`; yr += 40; });
  b += T(x2, yr + 4, 'Záró egyenleg', 19, { w: 700 }) + T(x2 + colW, yr + 4, (k.zaro < 0 ? '−' : '') + ft(Math.abs(k.zaro)), 22, { a: 'end', w: 700, c: k.zaro < 0 ? '#b4232a' : INK }); yr += 40;
  y = Math.max(yl, yr) + 30;
  b += T(PAD, y, 'Alulírott nyilatkozom, hogy a bevallásban szereplő adatok', 16, { c: MUTED }) + T(PAD, y + 24, X(`a(z) ${c.nev} nyilvántartásával megegyeznek.`, 100), 16, { c: MUTED });
  y += 90;
  const sig = (x, label) => `<line x1="${x}" y1="${y}" x2="${x + 400}" y2="${y}" stroke="${INK}" stroke-width="1.5"/>` + T(x + 200, y + 26, label, 15, { a: 'middle', c: MUTED });
  b += sig(PAD, 'Kiállította') + sig(W - PAD - 400, 'Jóváhagyta (mérnökségvezető)');
  y += 70;
  b += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="${LINE}"/>` + T(PAD, y + 34, X(`${c.nev}${c.adoszam ? ' · adószám: ' + c.adoszam : ''}${c.cim ? ' · ' + c.cim : ''}`, 90), 14, { c: MUTED })
    + T(W - PAD, y + 34, `Készült: ${new Date().toLocaleString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`, 14, { c: MUTED, a: 'end' });
  const H = y + 60;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/>${b}</svg>`, W, H };
};

// =====================================================================
//  Discord-megjelenés szerkesztő + élő előnézet (bejelentés, hír, utasítás, esemény)
//  A beállításokat a worker `opts` mezőként kapja meg (lásd cleanOpts a workerben).
// =====================================================================
(function () {
  const { esc } = MK;
  const BANNER_LABEL = {
    utlezaras: 'Útlezárás', 'ejszakai-muszak': 'Éjszakai műszak', eligazitas: 'Eligazítás',
    forgalomtereles: 'Forgalomterelés', utellenorzes: 'Útellenőrzés',
  };
  const SWATCHES = [
    ['', 'Alapértelmezett'], ['#ee7203', 'Közút narancs'], ['#1c4f93', 'Tábla kék'], ['#22c55e', 'Zöld'],
    ['#dc2626', 'Piros'], ['#eab308', 'Sárga'], ['#a855f7', 'Lila'], ['#64748b', 'Szürke'],
  ];
  const hex = n => '#' + Number(n).toString(16).padStart(6, '0');
  const BRAND = 'Mezőkovácsházi Mérnökség';
  const EVENT_HEAD = { lezaras: '🚧  Útinfo – lezárás', toborzas: '📣  Toborzás', foglalas: '🎓  Oktatás', szolgalat: '🦺  Szolgálat' };

  // ── Űrlap ─────────────────────────────────────────────────────────
  function html(ctx) {
    const o = ctx.opts || {};
    const isEvent = ctx.mode === 'event';
    const colorVal = o.color !== undefined ? hex(o.color) : '';
    const img = o.image || 'default';
    const hide = (k, label, nonlez) => `<label class="chk" ${nonlez ? 'data-nonlez' : ''}><input type="checkbox" data-hide="${k}" ${o[k] ? 'checked' : ''}> ${label}</label>`;
    return `
    <details class="dc-editor" open>
      <summary>Discord-megjelenés <span class="muted small">(nem kötelező, minden kikapcsolható)</span></summary>
      <div class="dc-grid">
        <div class="field"><span class="lbl">Szín</span>
          <div class="swatches" role="radiogroup" aria-label="Szín">
            ${SWATCHES.map(([v, l]) => `<button type="button" class="sw" data-color="${v}" title="${l}" aria-label="${l}" aria-pressed="${v === colorVal || (!v && !colorVal)}" style="${v ? `--c:${v}` : ''}">${v ? '' : 'A'}</button>`).join('')}
            <label class="sw custom" title="Saját szín"><input type="color" data-color-custom value="${colorVal || '#ee7203'}"><span>+</span></label>
          </div>
        </div>
        <div class="row">
          <div class="field"><label for="dcImg">Kép</label>
            <select id="dcImg" data-o="image">
              <option value="default" ${img === 'default' ? 'selected' : ''}>${isEvent ? 'Alapértelmezett banner' : 'Feltöltött kép (ha van)'}</option>
              <option value="none" ${img === 'none' ? 'selected' : ''}>Nincs kép</option>
              ${(ctx.banners || []).map(b => `<option value="${b}" ${img === b ? 'selected' : ''}>Banner: ${BANNER_LABEL[b] || b}</option>`).join('')}
              <option value="url" ${img === 'url' ? 'selected' : ''}>Kép linkről…</option>
            </select></div>
          <div class="field" data-show="url"><label for="dcImgUrl">Kép linkje</label><input id="dcImgUrl" data-o="imageUrl" placeholder="https://…" value="${esc(o.imageUrl || '')}"></div>
          <div class="field"><label for="dcPing">Értesítés</label>
            <select id="dcPing" data-o="ping">
              <option value="">Nincs említés</option>
              <option value="here" ${o.ping === 'here' ? 'selected' : ''}>@here – aki most online</option>
              <option value="everyone" ${o.ping === 'everyone' ? 'selected' : ''}>@everyone – mindenki</option>
            </select>${ctx.editing ? '<span class="small muted">Szerkesztéskor nem küld újra értesítést.</span>' : ''}</div>
        </div>
        <div class="row">
          <div class="field"><label for="dcAuthor">Fejléc szöveg</label><input id="dcAuthor" data-o="authorText" maxlength="120" placeholder="${esc(ctx.defaultHead || '')}" value="${esc(o.authorText || '')}"></div>
          <div class="field"><label for="dcLoc">Helyszín</label><input id="dcLoc" data-o="location" maxlength="200" placeholder="pl. Mezőkovácsháza, telep" value="${esc(o.location || '')}"></div>
        </div>
        <div class="field"><span class="lbl">Saját mezők <span class="muted small">(max. 10)</span></span>
          <div class="dc-fields" data-fields></div>
          <button type="button" class="linkbtn" data-add-field>+ Mező hozzáadása</button>
        </div>
        <div class="row">
          <div class="field"><label for="dcBtnL">Saját gomb felirata</label><input id="dcBtnL" data-o="btnLabel" maxlength="80" placeholder="pl. Térkép" value="${esc(o.button?.label || '')}"></div>
          <div class="field"><label for="dcBtnU">Gomb linkje</label><input id="dcBtnU" data-o="btnUrl" placeholder="https://…" value="${esc(o.button?.url || '')}"></div>
        </div>
        <div class="field"><span class="lbl">Elrejtés</span>
          <div class="chks">
            ${hide('hideBody', isEvent ? 'Leírás' : 'Szöveg')}
            ${hide('hideAuthor', isEvent ? 'Meghirdető neve' : 'Szerző neve és képe')}
            ${hide('hideTime', 'Időbélyeg a láblécben')}
            ${isEvent ? hide('hideTimes', 'Kezdés és vége') + hide('hideRelative', '„X múlva” felirat') : ''}
            ${isEvent ? hide('hideHost', 'Oktató / szervező', true) + hide('hideSlots', 'Létszám', true) + hide('hideButton', 'Jelentkezem / Útinfo gomb') : ''}
          </div>
        </div>
      </div>
    </details>`;
  }

  function fieldRow(f = {}) {
    return `<div class="dc-frow">
      <input data-f="name" maxlength="256" placeholder="Mező neve" value="${esc(f.name || '')}">
      <input data-f="value" maxlength="1024" placeholder="Érték" value="${esc(f.value || '')}">
      <label class="chk" title="Egymás mellé"><input type="checkbox" data-f="inline" ${f.inline ? 'checked' : ''}> egymás mellett</label>
      <button type="button" class="linkbtn danger" data-del-field aria-label="Mező törlése">Törlés</button>
    </div>`;
  }

  // ── Beállítások kiolvasása ────────────────────────────────────────
  function read(root) {
    const o = {};
    const val = k => root.querySelector(`[data-o="${k}"]`)?.value.trim() || '';
    const color = root.dataset.color || '';
    if (color) o.color = color;
    const img = val('image');
    if (img && img !== 'default') o.image = img;
    if (img === 'url') o.imageUrl = val('imageUrl');
    if (val('ping')) o.ping = val('ping');
    if (val('authorText')) o.authorText = val('authorText');
    if (val('location')) o.location = val('location');
    const fields = [...root.querySelectorAll('.dc-frow')].map(r => ({
      name: r.querySelector('[data-f=name]').value.trim(),
      value: r.querySelector('[data-f=value]').value.trim(),
      inline: r.querySelector('[data-f=inline]').checked,
    })).filter(f => f.name && f.value);
    if (fields.length) o.fields = fields;
    if (val('btnLabel') || val('btnUrl')) o.button = { label: val('btnLabel'), url: val('btnUrl') };
    root.querySelectorAll('[data-hide]').forEach(c => { if (c.checked) o[c.dataset.hide] = true; });
    return o;
  }

  // ── Mini markdown (Discord-szerűen) az előnézethez ───────────────
  function md(text) {
    let h = esc(text);
    h = h.replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/__(.+?)__/g, '<u>$1</u>')
      .replace(/\*(.+?)\*/g, '<i>$1</i>')
      .replace(/~~(.+?)~~/g, '<s>$1</s>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return h.split('\n').map(l => {
      if (/^### /.test(l)) return `<div class="h3">${l.slice(4)}</div>`;
      if (/^## /.test(l)) return `<div class="h2">${l.slice(3)}</div>`;
      if (/^# /.test(l)) return `<div class="h1">${l.slice(2)}</div>`;
      if (/^-# /.test(l)) return `<div class="sub">${l.slice(3)}</div>`;
      if (/^&gt; /.test(l)) return `<div class="quote">${l.slice(5)}</div>`;
      if (/^[-*] /.test(l)) return `<div class="li">• ${l.slice(2)}</div>`;
      return l ? `<div>${l}</div>` : '<div class="br"></div>';
    }).join('');
  }

  const discordDate = ms => new Date(ms).toLocaleString('hu-HU', { timeZone: 'Europe/Budapest', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', hour: '2-digit', minute: '2-digit' });
  function relative(ms) {
    const d = (ms - Date.now()) / 1000, a = Math.abs(d);
    if (a < 60) return 'most';
    const [n, fut, past] = a < 3600 ? [Math.round(a / 60), 'perc', 'perce'] : a < 86400 ? [Math.round(a / 3600), 'óra', 'órája'] : [Math.round(a / 86400), 'nap', 'napja'];
    return d >= 0 ? `${n} ${fut} múlva` : `${n} ${past}`;
  }
  const bar = (n, max, len = 10) => { const f = Math.max(0, Math.min(len, Math.round(n / max * len))); return '▰'.repeat(f) + '▱'.repeat(len - f); };

  // ── Előnézet ─────────────────────────────────────────────────────
  function preview(base, o) {
    const isEvent = base.mode === 'event';
    const fields = [];
    if (o.location) fields.push({ name: '📍 Helyszín', value: o.location, inline: !isEvent });
    if (isEvent) {
      if (!o.hideTimes && base.start && base.end) {
        const tv = ms => o.hideRelative ? discordDate(ms) : `${discordDate(ms)}\n${relative(ms)}`;
        fields.push({ name: base.type === 'lezaras' ? '⏰ Lezárás kezdete' : '⏰ Kezdés', value: tv(base.start), inline: true });
        fields.push({ name: base.type === 'lezaras' ? '🏁 Feloldás' : '🏁 Vége', value: tv(base.end), inline: true });
      }
      if (base.type !== 'lezaras' && !o.hideHost) fields.push({ name: base.type === 'foglalas' ? '👤 Oktató' : base.type === 'szolgalat' ? '👤 Szolgálatvezető' : '👤 Szervező', value: base.host || '—', inline: true });
      if (base.type !== 'lezaras' && !o.hideSlots) {
        const b = base.booked || 0;
        fields.push({ name: '👥 Létszám', value: base.max > 0 ? `${bar(b, base.max)}  **${b} / ${base.max}** fő` : `**${b}** jelentkező  ·  korlátlan` });
      }
    }
    if (o.fields) fields.push(...o.fields);
    const color = o.color || base.color;
    let img = null;
    if (o.image === 'url' && o.imageUrl) img = o.imageUrl;
    else if (o.image && o.image !== 'none' && o.image !== 'url' && o.image !== 'default') img = `${MK.BASE}assets/img/${o.image}.jpg`;
    else if (!o.image || o.image === 'default') img = isEvent ? `${MK.BASE}assets/img/${base.defaultImg}` : base.fileUrl || null;
    const buttons = [];
    if (isEvent && !o.hideButton) buttons.push(base.type === 'lezaras' ? '🗺️ Útinfo a weboldalon' : '✅ Jelentkezem');
    if (o.button?.label) buttons.push(o.button.label);
    const footer = isEvent
      ? (o.hideAuthor ? `${BRAND} • Biztonságos utakat mindenkinek` : `${BRAND} • meghirdette: ${base.host || '—'}`)
      : (o.hideAuthor ? `${BRAND} • Biztonságos utakat mindenkinek` : base.username);
    const footerIcon = !isEvent && !o.hideAuthor && base.avatar ? base.avatar : `${MK.BASE}assets/img/logo-discord.png`;
    const time = new Date().toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' });

    // mezők sorokba rendezése (egymás mellé max. 3)
    let rows = [], cur = [];
    fields.forEach(f => {
      if (f.inline && cur.length < 3) cur.push(f);
      else { if (cur.length) rows.push(cur); cur = []; if (f.inline) cur.push(f); else rows.push([f]); }
    });
    if (cur.length) rows.push(cur);

    return `<div class="dc-msg">
      <img class="dc-av" src="${MK.BASE}assets/img/logo-discord.png" alt="">
      <div class="dc-body">
        <div class="dc-name">${BRAND} <span class="dc-app">APP</span> <span class="dc-time">Ma ${time}</span></div>
        ${o.ping ? `<div class="dc-content"><span class="dc-mention">@${o.ping}</span></div>` : ''}
        <div class="dc-embed" style="border-left-color:${color}">
          <div class="dc-author"><img src="${MK.BASE}assets/img/logo-discord.png" alt=""> ${esc(o.authorText || base.head)}</div>
          <div class="dc-title">${esc(base.title || 'Cím')}</div>
          ${base.body && !o.hideBody ? `<div class="dc-desc">${md(base.body)}</div>` : ''}
          ${rows.map(r => `<div class="dc-frow-p" style="grid-template-columns:repeat(${r.length},minmax(0,1fr))">${r.map(f => `<div><div class="dc-fn">${esc(f.name)}</div><div class="dc-fv">${md(f.value)}</div></div>`).join('')}</div>`).join('')}
          ${img ? `<img class="dc-img" src="${esc(img)}" alt="" onerror="this.style.display='none'">` : ''}
          <div class="dc-foot"><img src="${esc(footerIcon)}" alt=""> ${esc(footer)}${o.hideTime ? '' : ` • Ma ${time}`}</div>
        </div>
        ${buttons.length ? `<div class="dc-btns">${buttons.map(b => `<span class="dc-btn">${esc(b)} <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10 5V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5h-2v5H5V5h5Zm4-2v2h3.6l-8.3 8.3 1.4 1.4L19 6.4V10h2V3h-7Z"/></svg></span>`).join('')}</div>` : ''}
      </div>
    </div>`;
  }

  /**
   * Szerkesztő bekötése. root: a .dc-editor-t tartalmazó elem, previewEl: ide rajzol,
   * getBase(): az űrlap aktuális adatai (cím, szöveg, időpontok…).
   */
  function bind(root, previewEl, ctx, getBase) {
    const ed = root.querySelector('.dc-editor');
    ed.dataset.color = ctx.opts?.color !== undefined ? hex(ctx.opts.color) : '';
    const fbox = ed.querySelector('[data-fields]');
    fbox.innerHTML = (ctx.opts?.fields || []).map(fieldRow).join('');
    const sync = () => {
      const base = { type: ctx.type, ...getBase(), mode: ctx.mode };
      ed.querySelectorAll('[data-show]').forEach(el => { el.hidden = ed.querySelector('[data-o=image]').value !== el.dataset.show; });
      ed.querySelectorAll('[data-nonlez]').forEach(el => { el.hidden = base.type === 'lezaras'; });
      ed.querySelector('[data-add-field]').hidden = fbox.children.length >= 10;
      const opts = read(ed);
      if (base.type === 'lezaras') { delete opts.hideHost; delete opts.hideSlots; }
      previewEl.innerHTML = preview(base, opts);
    };
    ed.addEventListener('click', e => {
      const sw = e.target.closest('[data-color]');
      if (sw) {
        ed.dataset.color = sw.dataset.color;
        ed.querySelectorAll('.sw').forEach(b => b.setAttribute('aria-pressed', b === sw));
        sync();
      }
      if (e.target.closest('[data-add-field]')) { fbox.insertAdjacentHTML('beforeend', fieldRow()); fbox.lastElementChild.querySelector('input').focus(); sync(); }
      if (e.target.closest('[data-del-field]')) { e.target.closest('.dc-frow').remove(); sync(); }
    });
    ed.querySelector('[data-color-custom]').addEventListener('input', e => {
      ed.dataset.color = e.target.value;
      ed.querySelectorAll('.sw').forEach(b => b.setAttribute('aria-pressed', b.classList.contains('custom')));
      sync();
    });
    root.addEventListener('input', sync);
    root.addEventListener('change', sync);
    sync();
    return {
      getOpts() {
        const o = read(ed);
        if ((getBase().type || ctx.type) === 'lezaras') { delete o.hideHost; delete o.hideSlots; }
        return o;
      },
      refresh: sync,
    };
  }

  window.MKEmbed = { html, bind, EVENT_HEAD };
})();

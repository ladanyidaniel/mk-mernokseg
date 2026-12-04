/* Forgalomtechnikai jelkészlet a tervezőhöz.
 * A rajzjelek az e-ÚT ideiglenes forgalomkorlátozási ábrák (mintalapok) jeleit követik.
 * Minden jel a saját, 100 egységes dobozában van rajzolva, a (0,0) a közepe; a tervben
 * a "meret" (stud) adja a valódi szélességét. */
(function () {
  const RED = '#d7141a', INK = '#1d1d1b', BLUE = '#1f5fae', YEL = '#ffd200', ORANGE = '#f18a00';
  const FONT = "Arial, 'Helvetica Neue', Helvetica, sans-serif";
  const txt = (x, y, s, size, o = {}) => `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${o.w || 700}" text-anchor="${o.a || 'middle'}" fill="${o.fill || INK}"${o.extra || ''}>${String(s).replace(/[<&>]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' })[c])}</text>`;

  // ── Táblaalapok ────────────────────────────────────────────────────
  const TRI = 'M0 -47 L53 43 L-53 43 Z';
  const triangle = inner => `<path d="${TRI}" fill="#fff" stroke="${RED}" stroke-width="10" stroke-linejoin="round"/><g transform="translate(0 12)">${inner}</g>`;
  const invTriangle = inner => `<path d="M0 45 L53 -45 L-53 -45 Z" fill="#fff" stroke="${RED}" stroke-width="10" stroke-linejoin="round"/>${inner || ''}`;
  const ring = (inner, fill = '#fff') => `<circle r="44" fill="${fill}" stroke="${RED}" stroke-width="11"/>${inner || ''}`;
  const blueDisc = inner => `<circle r="47" fill="#fff"/><circle r="44" fill="${BLUE}"/>${inner}`;
  const blueSquare = (inner, w = 88, h = 88) => `<rect x="${-w / 2 - 3}" y="${-h / 2 - 3}" width="${w + 6}" height="${h + 6}" rx="8" fill="#fff"/><rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="6" fill="${BLUE}"/>${inner}`;

  // vastag nyíl (fehér), felfelé mutat, hossz l
  const fatArrow = (l = 60, w = 14, head = 30, fill = '#fff') =>
    `<path d="M${-w / 2} ${l / 2} V${-l / 2 + head * 0.8} H${-head / 2 - 4} L0 ${-l / 2} L${head / 2 + 4} ${-l / 2 + head * 0.8} H${w / 2} V${l / 2} Z" fill="${fill}"/>`;

  // ── Piktogramok ────────────────────────────────────────────────────
  const G = {
    utepites: `<g fill="${INK}"><circle cx="-6" cy="-23" r="6"/>
      <path d="M-11 -16 Q-2 -18 4 -9 L14 6 L9 9 L1 -3 L-3 9 L4 27 L-3 29 L-11 11 L-16 29 L-23 27 L-15 3 Z"/>
      <path d="M-9 -12 L-20 -2 L-17 2 L-6 -6 Z"/>
      <path d="M2 -6 L22 14 L19 17 L-1 -3 Z"/><path d="M16 12 L28 16 L24 26 L13 20 Z"/>
      <path d="M8 31 Q22 14 38 31 Z"/></g>`,
    szukulet_ket: `<path d="M-15 30 V8 L-6 -4 V-26 M15 30 V8 L6 -4 V-26" fill="none" stroke="${INK}" stroke-width="6.5"/>`,
    szukulet_bal: `<path d="M-15 30 V8 L-4 -4 V-26 M11 30 V-26" fill="none" stroke="${INK}" stroke-width="6.5"/>`,
    szukulet_jobb: `<path d="M-11 30 V-26 M15 30 V8 L4 -4 V-26" fill="none" stroke="${INK}" stroke-width="6.5"/>`,
    lampa: `<rect x="-9" y="-28" width="18" height="52" rx="7" fill="${INK}"/><circle cy="-17" r="6" fill="#e52421"/><circle cy="-2" r="6" fill="#ffd200"/><circle cy="13" r="6" fill="#2a9d3f"/>`,
    felkialtas: `<path d="M-5.5 -27 H5.5 L3.5 9 H-3.5 Z" fill="${INK}"/><circle cy="20" r="6" fill="${INK}"/>`,
    egyenetlen: `<path d="M-34 22 H-22 Q-14 4 -6 22 H6 Q14 4 22 22 H34" fill="none" stroke="${INK}" stroke-width="6"/>`,
    kofelverodes: `<path d="M-30 24 V8 Q-30 0 -22 -2 L-14 -14 H6 L14 -2 Q22 0 22 8 V24 Z" fill="${INK}"/><rect x="-24" y="20" width="9" height="9" rx="2" fill="${INK}"/><rect x="7" y="20" width="9" height="9" rx="2" fill="${INK}"/>
      <path d="M-11 -11 H3 L8 -2 H-16 Z" fill="#fff"/><circle cx="28" cy="-14" r="4" fill="${INK}"/><circle cx="34" cy="0" r="3.5" fill="${INK}"/><circle cx="24" cy="-26" r="3" fill="${INK}"/><circle cx="36" cy="14" r="3" fill="${INK}"/>`,
    csuszos: `<path d="M-14 -2 Q-14 -8 -8 -9 L-3 -18 H13 L18 -9 Q24 -8 24 -2 V9 H-14 Z" fill="${INK}"/><path d="M-1 -15 H11 L14 -9 H-4 Z" fill="#fff"/><rect x="-12" y="7" width="7" height="7" rx="2" fill="${INK}"/><rect x="15" y="7" width="7" height="7" rx="2" fill="${INK}"/>
      <path d="M-8 18 q6 -6 0 -10 q-6 -4 0 -10 M4 26 q6 -6 0 -10 q-6 -4 0 -10" fill="none" stroke="${INK}" stroke-width="3.5"/>`,
    gyalogos: `<g fill="${INK}"><circle cx="2" cy="-24" r="6"/><path d="M-3 -16 L8 -16 L12 4 L20 14 L15 18 L6 7 L4 16 L12 30 L6 33 L-3 18 L-9 31 L-15 28 L-7 10 L-6 -6 L-14 2 L-18 -2 Z"/></g>`,
    // jármű hátulnézetből (előzni tilos)
    auto: c => `<path d="M-13 12 V-1 Q-13 -5 -9 -6 L-6 -14 H6 L9 -6 Q13 -5 13 -1 V12 Z" fill="${c}"/><rect x="-12" y="10" width="6" height="7" rx="1.5" fill="${c}"/><rect x="6" y="10" width="6" height="7" rx="1.5" fill="${c}"/><path d="M-4 -11 H4 L6 -6 H-6 Z" fill="#fff"/><rect x="-10" y="1" width="4" height="3" fill="#fff"/><rect x="6" y="1" width="4" height="3" fill="#fff"/>`,
  };

  const speedText = n => txt(0, String(n).length > 2 ? 14 : 16, n, String(n).length > 2 ? 38 : 46, { w: 900 });

  // ── Eszközök piktogramjai ──────────────────────────────────────────
  const star = (r = 12) => {
    let d = '';
    for (let i = 0; i < 16; i++) {
      const a = Math.PI * i / 8, rr = i % 2 ? r * 0.45 : r;
      d += (i ? 'L' : 'M') + (Math.cos(a) * rr).toFixed(1) + ' ' + (Math.sin(a) * rr).toFixed(1);
    }
    return `<path d="${d}Z" fill="${YEL}" stroke="#e0a100" stroke-width="1.2"/><circle r="${r * 0.32}" fill="#fff6b0"/>`;
  };
  const stripes = (w, h, id) => `<defs><pattern id="${id}" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="14" height="14" fill="#fff"/><rect width="7" height="14" fill="${RED}"/></pattern></defs>`;

  const flagman = `<g>
    <circle cx="0" cy="-34" r="7" fill="#f2b48c"/><path d="M-7 -40 Q0 -48 7 -40 Z" fill="${ORANGE}"/>
    <path d="M-12 -24 Q0 -30 12 -24 L14 4 H-14 Z" fill="${ORANGE}"/><rect x="-13" y="-12" width="26" height="4" fill="#dfe3e6"/><rect x="-13" y="-3" width="26" height="4" fill="#dfe3e6"/>
    <path d="M-13 4 H13 L12 40 H3 L0 12 L-3 40 H-12 Z" fill="${ORANGE}"/><rect x="-12" y="26" width="9" height="3" fill="#dfe3e6"/><rect x="3" y="26" width="9" height="3" fill="#dfe3e6"/>
    <path d="M12 -22 L26 -42" stroke="${ORANGE}" stroke-width="7" stroke-linecap="round"/><path d="M-12 -20 L-20 -2" stroke="${ORANGE}" stroke-width="7" stroke-linecap="round"/>
    <line x1="26" y1="-42" x2="30" y2="-56" stroke="${INK}" stroke-width="2.5"/><circle cx="31" cy="-62" r="9" fill="#e52421" stroke="#fff" stroke-width="2"/>
  </g>`;
  const worker = `<g fill="${INK}"><circle cx="-4" cy="-30" r="7"/><path d="M-10 -21 Q2 -24 8 -14 L16 2 L10 5 L3 -6 L0 6 L8 30 L0 33 L-8 12 L-14 32 L-22 29 L-13 4 Z"/>
    <path d="M4 -10 L26 12 L22 16 L0 -6 Z"/><path d="M20 10 L34 14 L30 26 L16 18 Z"/></g>`;
  const workcar = `<g><rect x="-22" y="-46" width="44" height="92" rx="10" fill="${YEL}" stroke="${INK}" stroke-width="2.5"/>
    <rect x="-17" y="-28" width="34" height="18" rx="4" fill="#5b6770"/><rect x="-17" y="18" width="34" height="14" rx="3" fill="#5b6770"/>
    <rect x="-12" y="-6" width="24" height="7" rx="2" fill="#f39200"/><g transform="translate(0 -2)">${star(13)}</g></g>`;

  function cone() {
    return `<circle r="40" fill="${ORANGE}" stroke="#a65400" stroke-width="4"/><circle r="25" fill="#fff"/><circle r="15" fill="${ORANGE}"/><circle r="5" fill="#7a3d00"/>`;
  }

  const LOGO_PLATE = (inner, w = 70, h = 40) => `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="3" fill="#fff" stroke="${INK}" stroke-width="3"/>${inner}`;

  // ── Katalógus ──────────────────────────────────────────────────────
  // kat: veszely | tilalmi | utasito | tajekoztato | eszkoz | jeloles
  // meret: alapértelmezett szélesség studban; h: a jel magassága a 100-as dobozban (ütközéshez)
  const C = [];
  const add = (id, nev, kat, meret, draw, o = {}) => C.push({ id, nev, kat, meret, draw, w: o.w || 110, h: o.h || 110, ...o });

  add('utepites', 'Útépítés', 'veszely', 10, () => triangle(G.utepites));
  add('szukulet_ket', 'Útszűkület (mindkét oldalon)', 'veszely', 10, () => triangle(G.szukulet_ket));
  add('szukulet_bal', 'Útszűkület (bal oldalon)', 'veszely', 10, () => triangle(G.szukulet_bal));
  add('szukulet_jobb', 'Útszűkület (jobb oldalon)', 'veszely', 10, () => triangle(G.szukulet_jobb));
  add('lampa_tabla', 'Jelzőlámpa (veszélyt jelző)', 'veszely', 10, () => triangle(G.lampa));
  add('veszely', 'Egyéb veszély (!)', 'veszely', 10, () => triangle(G.felkialtas));
  add('egyenetlen', 'Egyenetlen útburkolat', 'veszely', 10, () => triangle(G.egyenetlen));
  add('kofelverodes', 'Kőfelverődés', 'veszely', 10, () => triangle(G.kofelverodes));
  add('csuszos', 'Csúszós úttest', 'veszely', 10, () => triangle(G.csuszos));
  add('gyalogosok', 'Gyalogosok', 'veszely', 10, () => triangle(G.gyalogos));

  add('sebesseg', 'Sebességkorlátozás', 'tilalmi', 8, p => ring(speedText(p.num || 30)), { param: 'num' });
  add('elozni_tilos', 'Előzni tilos', 'tilalmi', 8, () => ring(`<g transform="translate(-14 0)">${G.auto(RED)}</g><g transform="translate(14 0)">${G.auto(INK)}</g>`));
  add('vege', 'Korlátozás vége', 'tilalmi', 8, () => {
    let l = '';
    for (let i = -2; i <= 2; i++) l += `<line x1="${-50 + i * 9}" y1="50" x2="${50 + i * 9}" y2="-50" stroke="${INK}" stroke-width="3.2"/>`;
    return `<defs><clipPath id="vegeclip"><circle r="40"/></clipPath></defs><circle r="44" fill="#fff" stroke="${INK}" stroke-width="2.5"/><g clip-path="url(#vegeclip)">${l}</g>`;
  });
  add('behajtani_tilos', 'Behajtani tilos', 'tilalmi', 8, () => `<circle r="46" fill="#fff"/><circle r="44" fill="${RED}"/><rect x="-32" y="-8" width="64" height="16" fill="#fff"/>`);
  add('mindket_tilos', 'Mindkét irányból behajtani tilos', 'tilalmi', 8, () => ring());
  add('szembe_elsobbseg', 'Szembejövő forgalom elsőbbsége', 'tilalmi', 8, () => ring(`<g transform="translate(-12 0) rotate(180)">${fatArrow(56, 9, 22, INK)}</g><g transform="translate(12 0)">${fatArrow(56, 9, 22, RED)}</g>`));
  add('stop', 'Állj! Elsőbbségadás kötelező (STOP)', 'tilalmi', 8, () => {
    let d = '';
    for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; d += (i ? 'L' : 'M') + (Math.cos(a) * 48).toFixed(1) + ' ' + (Math.sin(a) * 48).toFixed(1); }
    return `<path d="${d}Z" fill="${RED}" stroke="#fff" stroke-width="4"/>` + txt(0, 11, 'STOP', 30, { fill: '#fff', w: 900 });
  });
  add('elsobbsegadas', 'Elsőbbségadás kötelező', 'utasito', 9, () => invTriangle());
  add('kikerules_bal', 'Kötelező kikerülési irány (balra)', 'utasito', 8, () => blueDisc(`<g transform="rotate(-135)">${fatArrow(62, 15, 34)}</g>`));
  add('kikerules_jobb', 'Kötelező kikerülési irány (jobbra)', 'utasito', 8, () => blueDisc(`<g transform="rotate(135)">${fatArrow(62, 15, 34)}</g>`));
  add('irany_egyenes', 'Kötelező haladási irány (egyenesen)', 'utasito', 8, () => blueDisc(fatArrow(66, 15, 34)));
  add('irany_balra', 'Kötelező haladási irány (balra)', 'utasito', 8, () => blueDisc(`<g transform="rotate(-90)">${fatArrow(66, 15, 34)}</g>`));
  add('irany_jobbra', 'Kötelező haladási irány (jobbra)', 'utasito', 8, () => blueDisc(`<g transform="rotate(90)">${fatArrow(66, 15, 34)}</g>`));
  add('korforgalom', 'Körforgalom', 'utasito', 8, () => {
    // három, az óramutatóval ellentétes irányú körív nyílheggyel
    let s = '';
    const R = 23;
    for (let i = 0; i < 3; i++) {
      const a0 = (i * 120 + 100) * Math.PI / 180, a1 = a0 - 75 * Math.PI / 180;
      const p0 = [Math.cos(a0) * R, Math.sin(a0) * R], p1 = [Math.cos(a1) * R, Math.sin(a1) * R];
      const t = [Math.sin(a1), -Math.cos(a1)];           // érintő a mozgás irányában
      const n = [Math.cos(a1), Math.sin(a1)];
      const tip = [p1[0] + t[0] * 13, p1[1] + t[1] * 13];
      s += `<path d="M${p0[0].toFixed(1)} ${p0[1].toFixed(1)} A${R} ${R} 0 0 0 ${p1[0].toFixed(1)} ${p1[1].toFixed(1)}" fill="none" stroke="#fff" stroke-width="9"/>`;
      s += `<path d="M${(p1[0] + n[0] * 11).toFixed(1)} ${(p1[1] + n[1] * 11).toFixed(1)} L${tip[0].toFixed(1)} ${tip[1].toFixed(1)} L${(p1[0] - n[0] * 11).toFixed(1)} ${(p1[1] - n[1] * 11).toFixed(1)} Z" fill="#fff"/>`;
    }
    return blueDisc(s);
  });
  add('szemben_elsobbseg', 'Elsőbbség a szembejövő forgalommal szemben', 'tajekoztato', 8, () => blueSquare(`<g transform="translate(-13 0)">${fatArrow(60, 10, 24)}</g><g transform="translate(13 0) rotate(180)">${fatArrow(60, 10, 24, RED)}</g>`));
  add('egyiranyu', 'Egyirányú forgalmú út', 'tajekoztato', 8, () => blueSquare(fatArrow(64, 14, 30), 56, 88), { w: 64 });
  add('zsakutca', 'Zsákutca', 'tajekoztato', 8, () => blueSquare(`<rect x="-9" y="-14" width="18" height="48" fill="#fff"/><rect x="-28" y="-30" width="56" height="16" fill="${RED}"/>`));
  add('terelo_nyil', 'Terelőút iránya (sárga)', 'tajekoztato', 6, () => `<rect x="-45" y="-45" width="90" height="90" rx="6" fill="${YEL}" stroke="${INK}" stroke-width="4"/>${fatArrow(62, 13, 30, INK)}`);
  add('terelo_tabla', 'Terelőút előjelző tábla', 'tajekoztato', 12, p => {
    const v = p.var || 'jobb';
    const paths = {
      jobb: 'M-8 40 V-4 H20 V-40', bal: 'M8 40 V-4 H-20 V-40',
      jobb_vissza: 'M-14 40 V18 H14 V-18 H-14 V-40', bal_vissza: 'M14 40 V18 H-14 V-18 H14 V-40',
    };
    return `<rect x="-38" y="-48" width="76" height="96" rx="6" fill="${YEL}" stroke="${INK}" stroke-width="4"/><path d="${paths[v] || paths.jobb}" fill="none" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
      <path d="${{ jobb: 'M10 -30 L20 -46 L30 -30', bal: 'M-30 -30 L-20 -46 L-10 -30', jobb_vissza: 'M-24 -28 L-14 -46 L-4 -28', bal_vissza: 'M4 -28 L14 -46 L24 -28' }[v] || ''}Z" fill="${INK}"/>
      <circle cx="0" cy="${v.includes('vissza') ? 0 : 14}" r="8" fill="#fff" stroke="${RED}" stroke-width="4"/>`;
  }, { w: 82, param: 'var', valtozatok: { jobb: 'kitérés jobbra', bal: 'kitérés balra', jobb_vissza: 'kerülés jobbról', bal_vissza: 'kerülés balról' } });
  add('gyalog_tuloldal', 'Gyalogosok a túloldalon', 'tajekoztato', 9, p => LOGO_PLATE(
    `<g transform="translate(-14 1) scale(.6)">${G.gyalogos}</g>` + `<path d="M8 -4 H24 V-12 L34 0 L24 12 V4 H8 Z" fill="${INK}"/>`, 80, 50), { w: 84, h: 54 });

  // eszközök
  add('bolya', 'Bólya (terelőkúp)', 'eszkoz', 2.6, cone, { w: 84, h: 84 });
  add('jelzotest', 'Burkolati jelzőtest', 'eszkoz', 1.8, () => `<circle r="40" fill="${ORANGE}" stroke="#8a4a00" stroke-width="5"/>`, { w: 84, h: 84 });
  add('korlat', 'Terelőkorlát elem', 'eszkoz', 6, () => `${stripes(0, 0, 'krl')}<rect x="-14" y="-50" width="28" height="100" fill="url(#krl)" stroke="${INK}" stroke-width="3"/><path d="M-18 -54 H18 M-18 54 H18" stroke="${INK}" stroke-width="5"/>`, { w: 40, h: 112 });
  add('villogo', 'Sárga villogó lámpa', 'eszkoz', 3.4, () => star(40), { w: 84, h: 84 });
  add('terelotabla', 'Terelőtábla (nyilas)', 'eszkoz', 11, p => {
    const dir = p.var === 'jobb' ? -1 : 1;
    let s = `<rect x="-50" y="-16" width="100" height="32" fill="#fff" stroke="${RED}" stroke-width="5"/>`;
    for (let i = 0; i < 5; i++) {
      const cx = -36 + i * 18;
      s += `<path d="M${cx + 7 * dir} -11 L${cx - 5 * dir} 0 L${cx + 7 * dir} 11 L${cx + 13 * dir} 11 L${cx + 1 * dir} 0 L${cx + 13 * dir} -11 Z" fill="${RED}"/>`;
    }
    return s + `<path d="M-38 16 V30 M-46 30 H-30 M38 16 V30 M30 30 H46" stroke="${INK}" stroke-width="4"/>`;
  }, { w: 104, h: 70, param: 'var', valtozatok: { bal: 'nyilak balra', jobb: 'nyilak jobbra' } });
  add('lampa', 'Ideiglenes jelzőlámpa', 'eszkoz', 3.4, () => `<rect x="-20" y="-50" width="40" height="100" rx="9" fill="#d9d9d9" stroke="${INK}" stroke-width="4"/><circle cy="-27" r="13" fill="#e52421" stroke="${INK}" stroke-width="2.5"/><circle cy="0" r="13" fill="#ffd200" stroke="${INK}" stroke-width="2.5"/><circle cy="27" r="13" fill="#2a9d3f" stroke="${INK}" stroke-width="2.5"/>`, { w: 46, h: 106 });
  add('jelzoor', 'Jelzőőr tárcsával', 'eszkoz', 6, () => flagman, { w: 80, h: 130 });
  add('munkas', 'Munkavégzés (dolgozó)', 'eszkoz', 6, () => worker, { w: 80, h: 80 });
  add('munkagep', 'Munkagépjármű villogóval', 'eszkoz', 7, () => workcar, { w: 50, h: 100 });

  // vonalas / felületi elemek (a tervező külön kezeli őket)
  add('munkaterulet', 'Munkaterület', 'jeloles', 0, null, { tipus: 'teglalap' });
  add('bolyasor', 'Bólyasor (lerakó eszköz)', 'jeloles', 0, null, { tipus: 'sor', elem: 'bolya', lepes: 7 });
  add('korlatsor', 'Terelőkorlát-sor villogókkal', 'jeloles', 0, null, { tipus: 'sor', elem: 'korlat', lepes: 9 });
  add('bolya_pont', 'Bólyasor (piros pontozott vonal)', 'jeloles', 0, null, { tipus: 'vonal', stilus: 'piros_pont' });
  add('felezo', 'Felezővonal (szaggatott)', 'jeloles', 0, null, { tipus: 'vonal', stilus: 'felezo' });
  add('zarovonal', 'Záróvonal / megállás helye', 'jeloles', 0, null, { tipus: 'vonal', stilus: 'zaro' });
  add('terelout', 'Terelőútvonal', 'jeloles', 0, null, { tipus: 'vonal', stilus: 'terelo' });
  add('egyirany_nyil', 'Egyirányú haladás iránya', 'jeloles', 0, null, { tipus: 'vonal', stilus: 'egyirany' });
  add('meret', 'Méretvonal', 'jeloles', 0, null, { tipus: 'vonal', stilus: 'meret', ketpont: true });
  add('tavolsag', 'Távolságjel (pl. 50 m)', 'jeloles', 6, null, { tipus: 'tavolsag' });
  add('haladas', 'Haladási irány', 'jeloles', 4, () => `<path d="M0 -42 L36 30 L-36 30 Z" fill="#fff" stroke="#6f7377" stroke-width="5" stroke-linejoin="round"/>`, { w: 80, h: 80 });
  add('megjegyzes', 'Megjegyzés (piros keret)', 'jeloles', 0, null, { tipus: 'szoveg', stilus: 'buborek' });
  add('szoveg', 'Felirat', 'jeloles', 0, null, { tipus: 'szoveg', stilus: 'sima' });

  const KAT = { veszely: 'Veszélyt jelző táblák', tilalmi: 'Tilalmi táblák', utasito: 'Utasítást adó táblák', tajekoztato: 'Tájékoztató táblák', eszkoz: 'Eszközök', jeloles: 'Jelölések és rajzeszközök' };
  const byId = Object.fromEntries(C.map(c => [c.id, c]));
  const isTabla = c => ['veszely', 'tilalmi', 'utasito', 'tajekoztato'].includes(c.kat);

  /** Kiegészítő tábla a jel alatt (pl. „50 m” vagy jelzőőr-tárcsa). */
  function plate(p) {
    if (!p.plate) return '';
    if (p.plate === 'tarcsa') return `<g transform="translate(0 76)">${LOGO_PLATE('<line x1="-10" y1="12" x2="6" y2="-6" stroke="#1d1d1b" stroke-width="3"/><circle cx="9" cy="-9" r="8" fill="#e52421" stroke="#1d1d1b" stroke-width="1.5"/>', 46, 40)}</g>`;
    return `<g transform="translate(0 72)">${LOGO_PLATE(txt(0, 9, p.plate, 24), Math.max(56, String(p.plate).length * 15 + 16), 32)}</g>`;
  }

  /** Egy jel SVG-je a saját 100-as dobozában. */
  function symbol(id, p = {}) {
    const c = byId[id];
    if (!c || !c.draw) return '';
    return c.draw(p) + (isTabla(c) ? plate(p) : '');
  }

  /** Bólya oldalnézetben (a „VAGY” buborékhoz és a jelmagyarázathoz). */
  const coneSide = `<path d="M-6 -40 H6 L22 34 H-22 Z" fill="${ORANGE}"/><path d="M-9.5 -18 H9.5 L12 -6 H-12 Z M-15 6 H15 L17.5 18 H-17.5 Z" fill="#fff"/><rect x="-30" y="34" width="60" height="8" rx="2" fill="${INK}"/>`;

  window.KRESZ = { C, byId, KAT, symbol, isTabla, star, coneSide, txt, colors: { RED, INK, BLUE, YEL, ORANGE }, FONT };
})();

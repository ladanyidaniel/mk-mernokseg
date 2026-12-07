// Füstteszt: bérszámfejtés
import { webcrypto as crypto } from 'node:crypto';
const API = process.env.API || 'http://127.0.0.1:8787';
const b64u = b => Buffer.from(b).toString('base64url');
async function tok(id, username) {
  const data = b64u(JSON.stringify({ id, username, exp: Date.now() + 3600e3 }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-secret-123'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${data}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))))}`;
}
const T = { admin: await tok('1', 'daniell5818'), sv: await tok('2', 'sv_peti'), w: await tok('3', 'dolgozo_jani'), k: await tok('5', 'dolgozo_kata') };
let pass = 0, failn = 0;
const ok = (c, label, x) => { if (c) pass++; else { failn++; console.log('✗', label, x !== undefined ? JSON.stringify(x).slice(0, 700) : ''); } };
async function call(who, method, path, body, expect = 200) {
  const headers = { Authorization: `Bearer ${T[who]}` };
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  ok(r.status === expect, `${who} ${method} ${path} → ${r.status} (vártam ${expect})`, j);
  return j;
}
const day = new Date(Date.now() + 3600e3).toISOString().slice(0, 10);   // ~ budapesti dátum
const from = day, to = day;
const addD = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

await call('w', 'GET', '/ber/beallitas', null, 403);
const be = await call('sv', 'GET', '/ber/beallitas');
ok(be.cfg.szabalyok.length === 3 && be.alap_idoszak.from, 'alapbeállítás', be);
await call('sv', 'POST', '/ber/beallitas', be.cfg, 403);
const cfg = { ...be.cfg, alapfizetes: 5000, alap_min_ora: 1, max_ora_bejegyzes: 10, kerekites: 15,
  szabalyok: [...be.cfg.szabalyok, { nev: 'Tankolás', forras: 'post', kind: 'tankolas', ertek: 500, tipus: 'bonusz', max: 2 }, { forras: 'nincs' }] };
await call('admin', 'POST', '/ber/beallitas', cfg, 400);
cfg.szabalyok.pop();
const saved = await call('admin', 'POST', '/ber/beallitas', cfg);
ok(saved.cfg.szabalyok.length === 4 && saved.cfg.alapfizetes === 5000, 'beállítás mentve', saved);

// Jani: 2,5 óra + egy 14 órás bejegyzés (10-re vágva) + átfedő; 1 jelentés; 3 tankolás (max 2)
const p = (kind, fields, who = 'w') => call(who, 'POST', '/posts', { kind, fields });
await p('szolgalati', { kezdete: `${day}T08:00`, vege: `${day}T10:30`, body: 'út' });
await p('szolgalati', { kezdete: `${day}T10:00`, vege: `${day}T11:00`, body: 'átfedő' });
await p('jelentes', { title: 'Kátyú', body: 'x' });
for (let i = 0; i < 3; i++) await p('tankolas', { datum: day, rendszam: 'ABC-123', liter: 10, osszeg: 6000 });
const otlet = await p('palyazat', { title: 'Ötlet', kategoria: 'Ötlet', body: 'x' });
// Kata: csak 0,5 óra → nincs alapfizetés (min 1 óra)
await p('szolgalati', { kezdete: `${day}T12:00`, vege: `${day}T12:30`, body: 'rövid' }, 'k');

let e = await call('sv', 'GET', `/ber/elonezet?from=${from}&to=${to}`);
const jani = e.sorok.find(r => r.discord_id === '3'), kata = e.sorok.find(r => r.discord_id === '5');
ok(jani.orak === 3, 'átfedés kiszűrve: 3 óra', jani);
ok(jani.tetelek.find(t => t.szabaly === '_alap')?.osszeg === 5000, 'alapfizetés jár', jani.tetelek);
const tank = jani.tetelek.find(t => t.nev === 'Tankolás');
ok(tank && tank.mennyiseg === 2 && tank.osszeg === 1000, 'tankolás maximálva', tank);
ok(!jani.tetelek.find(t => t.szabaly === 'otlet'), 'el nem fogadott ötlet nem számít');
ok(jani.osszeg === 5000 + 9000 + 1000 + 1000 && jani.alap === 14000 && jani.bonusz === 2000, 'végösszeg', jani);
ok(jani.figyelmeztetes.length === 1, 'figyelmeztetés átfedésről', jani.figyelmeztetes);
ok(kata.osszeg === 1500 && !kata.tetelek.find(t => t.szabaly === '_alap'), 'kevés óránál nincs alapfizetés', kata);

// ötlet elfogadása → bónusz
await call('sv', 'POST', '/posts/status', { id: otlet.id, status: 'approved' });
e = await call('sv', 'GET', `/ber/elonezet?from=${from}&to=${to}`);
ok(e.sorok.find(r => r.discord_id === '3').tetelek.find(t => t.szabaly === 'otlet')?.osszeg === 2000, 'elfogadott ötlet bónusz');

// bérjegyzék
await call('sv', 'POST', '/ber/futas', { from, to, korrekciok: { 3: { osszeg: 500 } } }, 400);
const f = await call('sv', 'POST', '/ber/futas', { from, to, korrekciok: { 3: { osszeg: 500, ok: 'Túlóra-pótlék' } }, megjegyzes: 'teszt' });
ok(/^BJ-\d{4}-\d{3}$/.test(f.szam), 'jegyzék száma', f);
await call('sv', 'POST', '/ber/futas', { from, to }, 409);
const fd = await call('sv', 'GET', '/ber/futas?id=' + f.id);
const tj = fd.tetelek.find(t => t.discord_id === '3');
ok(tj.osszeg === 18000 + 500 && tj.korrekcio === 500, 'korrekció a tételben', tj);
const list = await call('sv', 'GET', '/ber/futasok');
ok(list[0].id === f.id && list[0].allapot === 'nyitott', 'lista', list[0]);
let k = await call('sv', 'POST', '/ber/kifizet', { futas_id: f.id, tetel_ids: [tj.id], kifizetve: true });
ok(k.allapot === 'reszben' && k.kifizetve === 1, 'részben kifizetve', k);
await call('sv', 'POST', '/ber/korrekcio', { id: tj.id, korrekcio: 0 }, 409);
const tk = fd.tetelek.find(t => t.discord_id === '5');
const kk = await call('sv', 'POST', '/ber/korrekcio', { id: tk.id, korrekcio: -500, ok: 'Hiányzó napló' });
ok(kk.osszeg === 1000, 'korrekció utólag', kk);
k = await call('sv', 'POST', '/ber/kifizet', { futas_id: f.id, tetel_ids: fd.tetelek.map(t => t.id), kifizetve: true });
ok(k.allapot === 'kifizetve', 'mind kifizetve', k);
const ert = await call('sv', 'POST', '/ber/ertesit', { futas_id: f.id });
ok(ert.sent === fd.tetelek.length, 'értesítések', ert);
const ert2 = await call('sv', 'POST', '/ber/ertesit', { futas_id: f.id });
ok(ert2.sent === 0, 'kétszer nem küld', ert2);
await call('admin', 'POST', '/ber/futas/torles', { id: f.id }, 409);
const sajat = await call('w', 'GET', '/ber/sajat');
ok(sajat.jegyzekek[0]?.osszeg === 18500 && sajat.jegyzekek[0].kifizetve && sajat.becsles, 'saját fizetés', sajat);
await call('w', 'GET', '/ber/futasok', null, 403);
// cég, adó, kassza
await call('sv', 'POST', '/ceg', { nev: 'X' }, 403);
const c1 = await call('admin', 'POST', '/ceg', { nev: 'Mezőkovácsházi Mérnökség', adoszam: 'HU89145670', adozasi_forma: 'ADOZO', ado_szazalek: 10, cim: 'Alkotmány utca', alapitva: '2026-12-07' });
ok(c1.ceg.ado_szazalek === 10 && c1.ceg.adoszam === 'HU89145670', 'cégadatok', c1);
await call('admin', 'POST', '/kassza', { tipus: 'toke', osszeg: 100000, leiras: 'Alaptőke' });
await call('admin', 'POST', '/kassza', { tipus: 'kiadas', osszeg: 5000, leiras: 'Üzemanyag' });
await call('admin', 'POST', '/kassza', { tipus: 'bevetel', osszeg: 0, leiras: 'x' }, 400);
let cg = await call('sv', 'GET', '/ceg');
ok(cg.egyenleg === 95000 - 18500 - 1000 && cg.berfizetesek === 2 && cg.berek.length === 1, 'kassza egyenleg a bérfizetésekkel', cg);
const day2 = (() => { const d = new Date(Date.parse(day) - 7 * 864e5); return d.toISOString().slice(0, 10); })();
await p('szolgalati', { kezdete: `${day2}T08:00`, vege: `${day2}T10:00`, body: 'múlt hét' });
const e2 = await call('sv', 'GET', `/ber/elonezet?from=${day2}&to=${day2}`);
ok(e2.sorok.find(r => r.discord_id === '3').ado === 1100, 'adó az előnézetben', e2.sorok[0]);
const f2 = await call('sv', 'POST', '/ber/futas', { from: day2, to: day2 });
const fd2 = await call('sv', 'GET', '/ber/futas?id=' + f2.id);
const t2 = fd2.tetelek.find(t => t.discord_id === '3');
ok(t2.osszeg === 11000 && t2.ado === 1100 && t2.netto === 9900 && fd2.ceg.adoszam === 'HU89145670', 'adó a jegyzékben', t2);
const kk2 = await call('sv', 'POST', '/ber/korrekcio', { id: t2.id, korrekcio: 1000, ok: 'jutalom' });
const fd3 = await call('sv', 'GET', '/ber/futas?id=' + f2.id);
ok(fd3.tetelek.find(t => t.id === t2.id).netto === 10800, 'korrekció után újraszámolt adó');
const pay2 = await call('sv', 'POST', '/ber/kifizet', { futas_id: f2.id, tetel_ids: [t2.id], kifizetve: true });
ok(pay2.egyenleg === 75500 - 12000, 'kassza csökken a kifizetéssel', pay2);
const sj = await call('w', 'GET', '/ber/sajat');
ok(sj.ceg.adoszam === 'HU89145670' && sj.jegyzekek.some(j => j.netto === 10800), 'saját nettó', sj.jegyzekek);
const bv = await call('sv', 'GET', `/ber/bevallas?from=${day2}&to=${addD(day, 1)}`);
ok(bv.osszesen.kifizetesek === 3 && bv.osszesen.brutto === 18500 + 1000 + 12000 && bv.osszesen.ado === 1200 && bv.szemelyek.find(x => x.discord_id === '3').db === 2, 'bevallás összesítés', bv.osszesen);
ok(bv.kassza.nyito === 0 && bv.kassza.zaro === 63500 && bv.kassza.toke === 100000 && bv.jegyzekek.length === 2, 'bevallás kassza', bv.kassza);
await call('w', 'GET', `/ber/bevallas?from=${day}&to=${day}`, null, 403);
await call('sv', 'GET', `/ber/bevallas?from=2025-01-01&to=2026-12-31`, null, 400);
await call('admin', 'POST', '/ceg', { nev: 'Mezőkovácsházi Mérnökség', adozasi_forma: 'MENTES', ado_szazalek: 50 });
// visszaállítás
await call('admin', 'POST', '/ber/beallitas', be.cfg);
console.log(`\n${pass} ok, ${failn} hiba`);
process.exit(failn ? 1 : 0);

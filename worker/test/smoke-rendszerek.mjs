// Füstteszt: szolgálat, munkalapok, útinfó, járműpark, képzések, személyzeti, lakossági
import { webcrypto as crypto } from 'node:crypto';
import fs from 'node:fs';
const API = process.env.API || 'http://127.0.0.1:8787';
const b64u = b => Buffer.from(b).toString('base64url');
async function tok(id, username) {
  const data = b64u(JSON.stringify({ id, username, exp: Date.now() + 3600e3 }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-secret-123'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${data}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))))}`;
}
const T = { admin: await tok('1', 'daniell5818'), sv: await tok('2', 'sv_peti'), w: await tok('3', 'dolgozo_jani'), k: await tok('5', 'dolgozo_kata'), v: await tok('4', 'vendeg') };
let pass = 0, failn = 0;
const ok = (c, label, x) => { if (c) pass++; else { failn++; console.log('✗', label, x !== undefined ? JSON.stringify(x).slice(0, 700) : ''); } };
async function call(who, method, path, body, expect = 200, extra = {}) {
  const headers = { ...(who ? { Authorization: `Bearer ${T[who]}` } : {}), ...extra };
  let b;
  if (body instanceof FormData) b = body; else if (body) { headers['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
  const r = await fetch(API + path, { method, headers, body: b, redirect: 'manual' });
  const j = await r.json().catch(() => ({}));
  ok(r.status === expect, `${who} ${method} ${path} → ${r.status} (vártam ${expect})`, j);
  return j;
}
const LOG = '/tmp/mock-discord.jsonl';
const logSince = n => fs.readFileSync(LOG, 'utf8').trim().split('\n').slice(n).map(l => JSON.parse(l));
const logLen = () => fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').length : 0;
const png = new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0))], { type: 'image/png' });

// ── Járműpark ──
await call('v', 'GET', '/jarmuvek', null, 403);
let jp = await call('w', 'GET', '/jarmuvek');
ok(jp.tipusok.length === 18 && jp.jarmuvek.length === 62 && jp.jarmuvek.some(j => j.rendszam === 'NBA-528' && j.tipus_nev === 'Volkswagen Caddy') && jp.tipusok.find(t => t.modell_nev === '2020_Fiat_Ducato_MK')?.evjarat === 2020, '17 típus az rbxl-ből', jp.tipusok.slice(0, 2));
const ducato = jp.tipusok.find(t => t.modell_nev === '2020_Fiat_Ducato_MK');
await call('w', 'POST', '/jarmu', { tipus_id: ducato.id, rendszam: 'MKZ-001' }, 403);
let n0 = logLen();
const j1 = await call('sv', 'POST', '/jarmu', { tipus_id: ducato.id, rendszam: 'mkz 001', felelos: '3', km: 1200 });
ok(j1.rendszam === 'MKZ-001', 'rendszám normalizálva', j1);
const lg = logSince(n0);
ok(lg.some(l => l.url.includes('/webhooks/3/') && JSON.stringify(l.json).includes('MKZ-001')), 'jármű kiadás a log (jarmuvek) webhookra', lg.map(l => l.url));
ok(lg.some(l => l.url.includes('/channels/dm')), 'DM a felelősnek');
await call('sv', 'POST', '/jarmu', { tipus_id: ducato.id, rendszam: 'MKZ 001' }, 409);
const sprinter = jp.tipusok.find(t => t.modell_nev === '2020_Mercedes-Benz_Sprinter');
const j2 = await call('sv', 'POST', '/jarmu', { tipus_id: sprinter.id, rendszam: 'MKZ-002' });
// útnapló
await call('w', 'POST', '/jarmu/naplo', { jarmu_id: j1.id, tipus: 'ut', honnan: 'telep', km_veg: 1150 }, 400);
await call('w', 'POST', '/jarmu/naplo', { jarmu_id: j1.id, tipus: 'ut', honnan: 'telep', hova: 'Fő utca', km_veg: 1235 });
await call('w', 'POST', '/jarmu/naplo', { jarmu_id: j1.id, tipus: 'szerviz', leiras: 'olajcsere' }, 403);
const fd = new FormData(); fd.append('jarmu_id', j1.id); fd.append('tipus', 'serules'); fd.append('leiras', 'Tükör letört'); fd.append('file', png, 'a.png');
await call('w', 'POST', '/jarmu/naplo', fd);
await call('w', 'POST', '/posts', { kind: 'tankolas', fields: { datum: '2026-12-07', rendszam: 'MKZ-001', liter: 7, osszeg: 4000 } });
let jd = await call('w', 'GET', `/jarmu?id=${j1.id}`);
ok(jd.jarmu.km === 1235 && jd.stat.ut_km === 35 && jd.stat.liter === 7 && jd.tankolasok.length === 1, 'jármű adatlap stat', jd.stat);
ok(jd.naplo.find(n => n.tipus === 'serules')?.kep_url, 'sérülés kép link');

// ── Szolgálat ──
n0 = logLen();
let sz = await call('w', 'GET', '/szolgalat');
ok(!sz.aktiv && sz.jarmuvek.length === 64 && sz.jarmuvek[0].rendszam === 'MKZ-001', 'saját jármű elöl', sz.jarmuvek);
await call('w', 'POST', '/szolgalat/be', { jarmu_id: j1.id });
await call('w', 'POST', '/szolgalat/be', {}, 409);
await call('k', 'POST', '/szolgalat/be', { jarmu_id: j1.id }, 409);
await call('k', 'POST', '/szolgalat/be', {});
sz = await call('k', 'GET', '/szolgalat');
ok(sz.lista.length === 2 && sz.aktiv, 'két fő szolgálatban', sz.lista);
await new Promise(r => setTimeout(r, 800));
let l2 = logSince(n0);
ok(l2.filter(l => l.url.includes('/webhooks/7/') && l.method === 'POST').length === 1 && l2.some(l => l.method === 'PATCH' && l.url.includes('/webhooks/7/')), 'élő lista: egy üzenet, utána szerkesztés', l2.map(l => l.method + ' ' + l.url));
// rövid szolgálat → nincs bejegyzés
await call('w', 'POST', '/szolgalat/ki', {}, 400);
let ki = await call('w', 'POST', '/szolgalat/ki', { body: 'kátyúzás', km_veg: 1250, utvonal: 'telep → Fő u.' });
ok(ki.rovid, 'egy percnél rövidebb: nincs napló', ki);
// régi szolgálat: betesszük kézzel 2 órával korábbra
await call('w', 'POST', '/szolgalat/be', { jarmu_id: j1.id });
console.log('(kézi időeltolás)');
const { execSync } = await import('node:child_process');
execSync(`npx wrangler d1 execute mk-db --local --command "UPDATE szolgalat SET kezdete=kezdete-7200000 WHERE user_id='3' AND vege IS NULL; UPDATE szolgalat SET kezdete=kezdete-14*3600000 WHERE user_id='5' AND vege IS NULL"`, { stdio: 'ignore' });
ki = await call('w', 'POST', '/szolgalat/ki', { body: 'kátyúzás', km_veg: 1260, utvonal: 'telep → Fő u.' });
ok(ki.post_id, 'szolgálati napló létrejött', ki);
let posts = await call('w', 'GET', '/posts?kind=szolgalati&mine=1');
const sp = (Array.isArray(posts) ? posts : posts.posts || posts.items).find(p => p.id === ki.post_id);
ok(sp && sp.body === 'kátyúzás' && /MKZ-001/.test(sp.data.megjegyzes), 'napló tartalma', posts);
jd = await call('w', 'GET', `/jarmu?id=${j1.id}`);
ok(jd.jarmu.km === 1260 && jd.naplo.some(n => n.szolgalat_id), 'út a szolgálatból a járműnaplóba', jd.naplo.slice(0, 2));
// Kata 14 órája bent → automatikus lezárás
sz = await call('sv', 'GET', '/szolgalat');
ok(sz.lista.length === 0, 'elfelejtett szolgálat automatikusan lezárva', sz.lista);
// vezető zár le más szolgálatot
await call('k', 'POST', '/szolgalat/be', {});
await call('w', 'POST', '/szolgalat/ki', { id: (await call('k', 'GET', '/szolgalat')).aktiv.id }, 403);
await call('sv', 'POST', '/szolgalat/ki', { id: (await call('k', 'GET', '/szolgalat')).aktiv.id });
const nap = await call('sv', 'GET', '/szolgalat/naplo');
ok(nap.rows.length >= 4, 'szolgálati napló lista', nap.rows.length);

// ── Játék-integráció ──
await call(null, 'POST', '/jatek/szolgalat', { discord_id: '3', action: 'be' }, 401, { 'X-Game-Key': 'rossz-kulcs-123456789' });
const G = { 'X-Game-Key': 'test-game-key-1234567890' };
await call(null, 'POST', '/jatek/szolgalat', { roblox_id: '777', action: 'be' }, 404, G);
await call('w', 'POST', '/adatlap/roblox', { roblox_id: 'abc' }, 400);
await call('w', 'POST', '/adatlap/roblox', { roblox_id: '777' });
await call('k', 'POST', '/adatlap/roblox', { roblox_id: '777' }, 409);
await call(null, 'POST', '/jatek/szolgalat', { roblox_id: '777', action: 'be', rendszam: 'MKZ-002' }, 200, G);
const st = await call(null, 'POST', '/jatek/szolgalat', { roblox_id: '777', action: 'allapot' }, 200, G);
ok(st.szolgalatban, 'játékból szolgálatban');
sz = await call('w', 'GET', '/szolgalat');
ok(sz.aktiv?.forras === 'jatek' && sz.aktiv.rendszam === 'MKZ-002', 'játékos szolgálat járművel', sz.aktiv);
await call(null, 'POST', '/jatek/szolgalat', { roblox_id: '777', action: 'ki' }, 200, G);
const jj = await call(null, 'POST', '/jatek/jarmu', { rendszam: 'XYZ-999', tipus: '2011_Volkswagen_Caddy', felelos_roblox_id: '777', km: 50 }, 200, G);
jp = await call('w', 'GET', '/jarmuvek');
const xyz = jp.jarmuvek.find(j => j.rendszam === 'XYZ-999');
ok(xyz && xyz.felelos === '3' && xyz.tipus_nev === 'Volkswagen Caddy' && xyz.forras === 'jatek', 'jármű a játékból', xyz);
await call(null, 'POST', '/jatek/jarmu', { rendszam: 'XYZ-999', km: 80 }, 200, G);
jp = await call('w', 'GET', '/jarmuvek');
ok(jp.jarmuvek.find(j => j.rendszam === 'XYZ-999').km === 80 && jp.jarmuvek.find(j => j.rendszam === 'XYZ-999').felelos === '3', 'km frissítés megtartja a felelőst');
const gl = await call(null, 'POST', '/jatek/jarmu', { action: 'lista' }, 200, G);
ok(gl.jarmuvek.length === 65, 'játék lekéri a listát', gl);

// ── Munkalapok ──
await call('w', 'POST', '/munkalap', { cim: 'x' }, 403);
n0 = logLen();
const ml = await call('sv', 'POST', '/munkalap', { cim: 'Kátyú a Fő utcán', leiras: 'Két kátyú', helyszin: 'Fő u. 12.', prioritas: 'surgos', x: 100, z: -200 });
ok(/^MK-ML-\d{4}-001$/.test(ml.szam), 'munkalap szám', ml);
ok(logSince(n0).some(l => l.url.includes('/webhooks/15/')), 'feladatok → projektek webhook');
const ml2 = await call('sv', 'POST', '/munkalap', { cim: 'Tábla', felelos: '5' });
await call('w', 'POST', '/munkalap/muvelet', { id: ml2.id, muvelet: 'atvesz' }, 409);
await call('w', 'POST', '/munkalap/muvelet', { id: ml.id, muvelet: 'kesz', jelentes: 'x' }, 403);
await call('w', 'POST', '/munkalap/muvelet', { id: ml.id, muvelet: 'atvesz' });
await call('k', 'POST', '/munkalap/muvelet', { id: ml.id, muvelet: 'atvesz' }, 409);
const kf = new FormData(); kf.append('id', ml.id); kf.append('muvelet', 'kesz'); kf.append('jelentes', 'Kijavítva hidegaszfalttal'); kf.append('file', png, 'kesz.png');
await call('w', 'POST', '/munkalap/muvelet', kf);
let mls = await call('w', 'GET', '/munkalapok');
const m1 = mls.rows.find(m => m.id === ml.id);
ok(m1.allapot === 'kesz' && m1.kep_url && m1.felelos === '3', 'kész, fotóval', m1);
await call('w', 'POST', '/munkalap/muvelet', { id: ml.id, muvelet: 'dontes', elfogad: true }, 403);
await call('sv', 'POST', '/munkalap/muvelet', { id: ml.id, muvelet: 'dontes', elfogad: false }, 400);
await call('sv', 'POST', '/munkalap/muvelet', { id: ml.id, muvelet: 'dontes', elfogad: false, megj: 'Fotó kell közelebbről' });
await call('w', 'POST', '/munkalap/muvelet', kf);
await call('sv', 'POST', '/munkalap/muvelet', { id: ml.id, muvelet: 'dontes', elfogad: true, megj: 'Szép munka' });
const r = await fetch(API + m1.kep_url.replace(/^https?:\/\/[^/]+/, ''), { redirect: 'manual' });
ok(r.status === 302 || r.status === 404, 'kép link aláírva', r.status);
const rr = await fetch(API + m1.kep_url.replace(/^https?:\/\/[^/]+/, '').replace(/sig=\w+/, 'sig=rossz'), { redirect: 'manual' });
ok(rr.status === 403, 'rossz aláírás 403');
// bér forrás
const be = await call('admin', 'GET', '/ber/beallitas');
ok(be.forrasok.munkalap, 'munkalap bérforrás');
await call('admin', 'POST', '/ber/beallitas', { ...be.cfg, szabalyok: [...be.cfg.szabalyok, { nev: 'Munkalap', forras: 'munkalap', ertek: 2500, tipus: 'bonusz' }] });
const day = new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
const el = await call('sv', 'GET', `/ber/elonezet?from=${day}&to=${day}`);
const jani = el.sorok.find(s => s.discord_id === '3');
ok(jani.tetelek.find(t => t.nev === 'Munkalap')?.osszeg === 2500, 'munkalap bónusz a bérben', jani.tetelek);
ok(jani.orak >= 1.9, 'a szolgálatból számolt órák', jani.orak);
await call('sv', 'POST', '/munkalap/muvelet', { id: ml2.id, muvelet: 'kiad', felelos: '3' });
await call('w', 'POST', '/munkalap/muvelet', { id: ml2.id, muvelet: 'atvesz' });
await call('w', 'POST', '/munkalap/muvelet', { id: ml2.id, muvelet: 'lemond' });
await call('sv', 'POST', '/munkalap/muvelet', { id: ml2.id, muvelet: 'torol' });
mls = await call('w', 'GET', '/munkalapok');
ok(!mls.rows.find(m => m.id === ml2.id), 'törölt munkalap eltűnik');

// ── Útinfó ──
await call('w', 'POST', '/utinfo', { cim: 'x' }, 403);
await call('sv', 'POST', '/utinfo', { cim: 'Fő utca', geo: {} }, 400);
n0 = logLen();
const now = Date.now();
const uf = new FormData();
uf.append('cim', 'Fő utca – félpályás lezárás'); uf.append('tipus', 'felszakasz'); uf.append('kezdete', String(now - 1000)); uf.append('vege', String(now + 3000));
uf.append('geo', JSON.stringify({ vonalak: [{ t: 'lezart', p: [[0, 0], [50, 10]] }], pontok: [{ p: [10, 10], t: 'bolya' }] })); uf.append('png', png, 'terv.png');
const lz = await call('sv', 'POST', '/utinfo', uf);
ok(logSince(n0).some(l => l.url.includes('/webhooks/0/') && l.multipart), 'útinfó webhook képpel');
const lz2 = await call('sv', 'POST', '/utinfo', { cim: 'Holnapi munka', tipus: 'munka', kezdete: now + 864e5, geo: { pontok: [[5, 5]] } });
let ui = await call(null, 'GET', '/utinfo');
ok(ui.aktiv.length === 1 && ui.kozelgo.length === 1 && ui.aktiv[0].geo.vonalak[0].p.length === 2, 'nyilvános útinfó', ui);
await new Promise(r => setTimeout(r, 3500));
n0 = logLen();
ui = await call(null, 'GET', '/utinfo');
await new Promise(r => setTimeout(r, 500));
ui = await call(null, 'GET', '/utinfo');
ok(ui.aktiv.length === 0 && ui.feloldott.length === 1, 'lejárt lezárás automatikusan feloldva', ui);
ok(logSince(n0).some(l => l.method === 'PATCH' && l.url.includes('/webhooks/0/')), 'Discord üzenet: feloldva');
await call('sv', 'POST', '/utinfo/felold', { id: lz2.id });
await call('sv', 'POST', '/utinfo/felold', { id: lz2.id }, 409);
await call('sv', 'POST', '/utinfo/felold', { id: lz2.id, vege: now + 2 * 864e5 });
const uo = await call('sv', 'GET', '/utinfo/osszes');
ok(uo.rows.length === 2 && uo.rows.find(x => x.id === lz2.id).allapot === 'aktiv', 'hosszabbítás újraaktivál');

// ── Képzések ──
const kp = await call('sv', 'GET', '/kepzesek');
const hid = kp.qualRoles.find(r => r.name.includes('Síkosság'));
ok(hid, 'képesítés rangok', kp.qualRoles);
await call('w', 'POST', '/kepzes', { cim: 'x' }, 403);
await call('sv', 'POST', '/kepzes', { cim: 'Síkosságmentesítés', kerdesek: [{ k: 'Mi?', v: ['a'], h: 0 }] }, 400);
await call('sv', 'POST', '/kepzes', { cim: 'Síkosságmentesítés', role_id: hid.id, kuszob: 60, varakozas_ora: 24, anyag: 'Olvasd el', kerdesek: [{ k: 'Mikor szórunk?', v: ['0 °C alatt', 'nyáron'], h: 0 }, { k: 'Mit szórunk?', v: ['sót', 'cukrot', 'homokot'], h: 0 }, { k: 'Ki vezet?', v: ['jogosult', 'bárki'], h: 0 }] });
let kw = await call('w', 'GET', '/kepzesek');
const kid = kw.rows[0].id;
ok(kw.rows[0].kerdes_db === 3 && !kw.rows[0].kerdesek, 'dolgozó nem látja a válaszokat', kw.rows[0]);
const kq = await call('w', 'GET', `/kepzes?id=${kid}`);
ok(kq.kerdesek.length === 3 && kq.kerdesek[0].h === undefined, 'kitöltő nézet helyes válasz nélkül');
await call('w', 'POST', '/kepzes/kitolt', { id: kid, valaszok: [0, 1] }, 400);
let res = await call('w', 'POST', '/kepzes/kitolt', { id: kid, valaszok: [0, 1, 1] });
ok(!res.sikeres && res.szazalek === 33 && res.hibas.join() === '2,3', 'bukás', res);
await call('w', 'POST', '/kepzes/kitolt', { id: kid, valaszok: [0, 0, 0] }, 429);
execSync(`npx wrangler d1 execute mk-db --local --command "UPDATE kepzes_eredmenyek SET ido=ido-90000000"`, { stdio: 'ignore' });
execSync(`npx wrangler d1 execute mk-db --local --command "INSERT OR REPLACE INTO roster (discord_id, discord_username, in_guild, quals) VALUES ('3','dolgozo_jani',1,'[\\"706\\"]')"`, { stdio: 'ignore' });
n0 = logLen();
res = await call('w', 'POST', '/kepzes/kitolt', { id: kid, valaszok: [0, 0, 1] });
ok(res.sikeres && res.rang === 'kiosztva', 'sikeres vizsga, rang kiosztva', res);
ok(logSince(n0).some(l => l.method === 'PUT' && l.url.endsWith(`/members/3/roles/${hid.id}`)), 'bot PUT role');
kw = await call('w', 'GET', '/kepzesek');
ok(kw.rows[0].van_rangja && kw.rows[0].sajat.sikeres, 'képesítés a rosterben');
const ke = await call('sv', 'GET', `/kepzes/eredmenyek?id=${kid}`);
ok(ke.rows.length === 2, 'eredmények');

// ── Személyzeti + adatlap ──
await call('w', 'POST', '/szemelyzeti', { user_id: '5', tipus: 'dicseret', cim: 'x' }, 403);
await call('sv', 'POST', '/szemelyzeti', { user_id: '3', tipus: 'dicseret', cim: 'Gyors kátyúzás', leiras: 'Köszönjük', dm: true });
await call('sv', 'POST', '/szemelyzeti', { user_id: '3', tipus: 'megjegyzes', cim: 'Belső: figyelni rá' });
let ad = await call('w', 'GET', '/adatlap');
ok(ad.szemelyzeti.length === 1 && ad.szemelyzeti[0].tipus === 'dicseret', 'dolgozó csak a láthatót látja', ad.szemelyzeti);
ok(ad.stat.ora_7 >= 1.9 && ad.munkalapok.length === 1 && ad.jarmuvek.length === 2 && ad.kepzes.length === 1 && ad.szemely.roblox_id === '777', 'adatlap összesítés', { stat: ad.stat, j: ad.jarmuvek.length });
await call('w', 'GET', '/adatlap?id=5', null, 403);
ad = await call('sv', 'GET', '/adatlap?id=3');
ok(ad.szemelyzeti.length === 2, 'vezető mindent lát');

// ── Lakossági ──
const meta = await call(null, 'GET', '/lakossagi/meta');
await call(null, 'POST', '/lakossagi/uj', { kategoria: meta.kategoriak[0], leiras: 'rövid', x: 1, z: 1 }, 400);
await call(null, 'POST', '/lakossagi/uj', { kategoria: meta.kategoriak[0], leiras: 'Nagy kátyú a buszmegállónál' }, 400);
const lf = new FormData(); lf.append('kategoria', meta.kategoriak[0]); lf.append('leiras', 'Nagy kátyú a buszmegállónál'); lf.append('x', '120'); lf.append('z', '-300'); lf.append('file', png, 'k.png');
const lb = await call(null, 'POST', '/lakossagi/uj', lf);
ok(/^MK-LB-\d{4}-001$/.test(lb.szam), 'lakossági szám', lb);
await call(null, 'POST', '/lakossagi/uj', { kategoria: meta.kategoriak[1], leiras: 'Hiányzik a stop tábla', helyszin: 'Petőfi u.' });
await call(null, 'POST', '/lakossagi/uj', { kategoria: meta.kategoriak[1], leiras: 'Hiányzik a stop tábla 2', helyszin: 'Petőfi u.' });
await call(null, 'POST', '/lakossagi/uj', { kategoria: meta.kategoriak[1], leiras: 'Hiányzik a stop tábla 3', helyszin: 'Petőfi u.' }, 429);
const stt = await call(null, 'GET', `/lakossagi/statusz?szam=${lb.szam.toLowerCase()}`);
ok(stt.allapot === 'uj', 'státusz lekérdezés');
await call('w', 'GET', '/lakossagi', null, 403);
const ll = await call('sv', 'GET', '/lakossagi');
ok(ll.rows.length === 3 && ll.rows.some(x => x.kep_url) && !ll.rows[0].ip_hash, 'lakossági lista', ll.rows[0]);
const lbid = ll.rows.find(x => x.szam === lb.szam).id;
const conv = await call('sv', 'POST', '/lakossagi/kezel', { id: lbid, munkalap: true, felelos: '5' });
await call('sv', 'POST', '/lakossagi/kezel', { id: lbid, munkalap: true }, 409);
mls = await call('k', 'GET', '/munkalapok');
const lm = mls.rows.find(m => m.id === conv.munkalap_id);
ok(lm && lm.allapot === 'kiosztva' && lm.x === 120 && /MK-LB/.test(lm.leiras), 'munkalap a bejelentésből', lm);
await call('k', 'POST', '/munkalap/muvelet', { id: lm.id, muvelet: 'atvesz' });
await call('k', 'POST', '/munkalap/muvelet', { id: lm.id, muvelet: 'kesz', jelentes: 'kész' });
await call('sv', 'POST', '/munkalap/muvelet', { id: lm.id, muvelet: 'dontes', elfogad: true });
ok((await call(null, 'GET', `/lakossagi/statusz?szam=${lb.szam}`)).allapot === 'megoldva', 'munkalap elfogadása → bejelentés megoldva');


// ── Szolgálat esemény + csak Discord üzenet ──
const st0 = Date.now() + 3600e3;
const sev = await call('sv', 'POST', '/event/create', { type: 'szolgalat', title: 'Esti szolgálat', start_time: st0, end_time: st0 + 3 * 3600e3, max_slots: 4 });
await call('w', 'POST', '/event/book', { event_id: sev.id });
await call('v', 'POST', '/event/book', { event_id: sev.id }, 403);
const pub = await call(null, 'GET', '/events?from=0');
ok(!pub.some(e => e.type === 'szolgalat'), 'szolgálat nem látszik nyilvánosan', pub);
const wev = await call('w', 'GET', '/events?from=0');
ok(wev.some(e => e.id === sev.id && e.my_booking), 'dolgozó látja és jelentkezett');
await call('w', 'GET', '/dcuzenet', null, 403);
const dc = await call('sv', 'GET', '/dcuzenet');
ok(dc.csatornak.some(c => c.key === 'utinfo') && !dc.csatornak.some(c => c.key === 'feladatok'), 'csak beállított csatornák', dc.csatornak.map(c => c.key));
await call('sv', 'POST', '/dcuzenet', { csatorna: 'nincs', title: 'x' }, 400);
await call('sv', 'POST', '/dcuzenet', { csatorna: 'utinfo' }, 400);
n0 = logLen();
const dfd = new FormData(); dfd.append('csatorna', 'utinfo'); dfd.append('title', 'Új: hibabejelentés'); dfd.append('body', '**Jelezd** a hibát'); dfd.append('opts', JSON.stringify({ color: '#1c4f93', button: { label: 'Bejelentés', url: 'ladanyidaniel.github.io/mk-mernokseg/bejelentes.html' }, ping: 'here' })); dfd.append('file', png, 'x.png');
const du = await call('sv', 'POST', '/dcuzenet', dfd);
const dl = logSince(n0).find(l => l.url.includes('/webhooks/0/') && l.method === 'POST');
ok(dl && dl.multipart && dl.json.content === '@here' && dl.json.embeds[0].color === 0x1c4f93 && dl.json.components?.[0]?.components?.[0]?.url?.startsWith('https://'), 'üzenet a Discordra képpel, gombbal, pinggel', dl?.json);
const hp = await call(null, 'GET', '/posts?limit=50', null, 401);
await call('sv', 'POST', '/dcuzenet/modosit', { id: du.id, title: 'Javított cím', body: 'x', opts: {} });
n0 = logLen();
await call('sv', 'POST', '/dcuzenet/modosit', { id: du.id, torol: true });
ok(logSince(n0).some(l => l.method === 'DELETE' && l.url.includes('/webhooks/0/')), 'törlés a Discordról');
ok((await call('sv', 'GET', '/dcuzenet')).rows.length === 0, 'lista üres törlés után');

console.log(`\n${pass} rendben, ${failn} hiba`);
process.exit(failn ? 1 : 0);

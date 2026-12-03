// Füstteszt a helyi workerre (npx wrangler dev + test/mock-discord.mjs kell hozzá)
import { webcrypto as crypto } from 'node:crypto';
const API = process.env.API || 'http://127.0.0.1:8787';
const SECRET = process.env.JWT_SECRET || 'test-secret-123';
const b64u = b => Buffer.from(b).toString('base64url');
async function tok(id, username) {
  const data = b64u(JSON.stringify({ id, username, exp: Date.now() + 3600e3 }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${data}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))))}`;
}
const T = { admin: await tok('1', 'daniell5818'), sv: await tok('2', 'sv_peti'), w: await tok('3', 'dolgozo_jani'), guest: await tok('4', 'vendeg_anna'), w2: await tok('5', 'dolgozo_kata') };
let pass = 0, failn = 0;
async function call(who, method, path, body, expect = 200) {
  const headers = { Authorization: who ? `Bearer ${T[who]}` : '' };
  let b;
  if (body instanceof FormData) b = body; else if (body) { headers['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
  const r = await fetch(API + path, { method, headers, body: b, redirect: 'manual' });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch { j = txt; }
  const ok = r.status === expect;
  ok ? pass++ : failn++;
  console.log(`${ok ? '✓' : '✗'} ${who || 'anon'} ${method} ${path} → ${r.status}${ok ? '' : ` (vártam ${expect}) ${txt.slice(0, 200)}`}`);
  return j;
}
const now = Date.now();
await call(null, 'GET', '/me', null, 401);
const me = await call('w', 'GET', '/me');
if (!me.isWorker || me.isStaff) { failn++; console.log('✗ szerepkör hibás', me); }
await call('guest', 'GET', '/posts', null, 403);
await call('w', 'GET', '/meta');

// Bejegyzések
await call('w', 'POST', '/posts', { kind: 'bejelentes', fields: { title: 'x', body: 'y' } }, 403);
await call('sv', 'POST', '/posts', { kind: 'bejelentes', fields: { title: 'Holnap aszfaltozás', body: 'Reggel 8-kor gyülekező a telepen.' } });
await call('w', 'POST', '/posts', { kind: 'szolgalati', fields: { kezdete: '2026-12-03T08:00', vege: '2026-12-03T07:00', body: 'x' } }, 400);
await call('w', 'POST', '/posts', { kind: 'szolgalati', fields: { kezdete: '2026-12-03T08:00', vege: '2026-12-03T16:00', body: 'Kátyúzás az Árpád utcán' } });
await call('w', 'POST', '/posts', { kind: 'tankolas', fields: { datum: '2026-12-03', rendszam: 'MK-001', liter: 'abc', osszeg: '1' } }, 400);
const fd = new FormData();
fd.append('kind', 'tankolas');
fd.append('fields', JSON.stringify({ datum: '2026-12-03', rendszam: 'MK-001', liter: '42.5', osszeg: '25000', allomas: 'MOL' }));
fd.append('file', new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), 'nyugta.png');
const tank = await call('w', 'POST', '/posts', fd);
const szab = await call('w', 'POST', '/posts', { kind: 'szabadsag', fields: { kezdes: '2026-12-20', vege: '2026-12-27', tipus: 'Éves szabadság', body: 'Karácsony' } });
await call('w', 'POST', '/posts', { kind: 'szabadsag', fields: { kezdes: '2026-12-20', vege: '2026-12-27', tipus: 'Hack' } }, 400);
const paly = await call('w2', 'POST', '/posts', { kind: 'palyazat', fields: { title: 'Új táblák', kategoria: 'Ötlet', body: 'Fényvisszaverő táblák' } });

const wList = await call('w', 'GET', '/posts');
const w2List = await call('w2', 'GET', '/posts');
const kinds = l => l.map(p => p.kind).sort().join(',');
console.log('  dolgozo_jani látja:', kinds(wList));
console.log('  dolgozo_kata látja:', kinds(w2List));
if (w2List.some(p => p.kind === 'szabadsag' || p.kind === 'tankolas')) { failn++; console.log('✗ más privát bejegyzése látszik'); } else pass++;
const tp = wList.find(p => p.kind === 'tankolas');
if (!tp?.image_url) { failn++; console.log('✗ nincs image_url'); } else {
  pass++;
  await call(null, 'GET', tp.image_url.replace(API, ''), null, 302);
  await call(null, 'GET', `/posts/image?id=${tp.id}&sig=rossz`, null, 403);
}
await call('w', 'POST', '/posts/status', { id: szab.id, status: 'approved' }, 403);
await call('sv', 'POST', '/posts/status', { id: szab.id, status: 'approved', note: 'Jó pihenést!' });
await call('w', 'POST', '/posts/delete', { id: szab.id }, 403);
await call('w2', 'POST', '/posts/update', { id: paly.id, fields: { title: 'Új táblák v2' } });
await call('w', 'POST', '/posts/update', { id: paly.id, fields: { title: 'hack' } }, 403);
await call('sv', 'POST', '/posts/status', { id: paly.id, status: 'rejected', note: 'Nincs rá keret' });
await call('w', 'POST', '/posts/delete', { id: tank.id });
await call('sv', 'GET', '/posts?status=pending');

// Események
await call('sv', 'POST', '/event/create', { type: 'lezaras', title: 'x', start_time: now, end_time: now + 1 }, 403);
const ev = await call('admin', 'POST', '/event/create', { type: 'lezaras', title: 'Árpád u. lezárás', description: 'Kerülő: Dózsa Gy. út', start_time: now - 3600e3, end_time: now + 3600e3 });
const okt = await call('sv', 'POST', '/event/create', { type: 'foglalas', title: 'Táblakihelyezés alapok', start_time: now + 86400e3, end_time: now + 90000e3, max_slots: 1 });
await call(null, 'GET', '/events');
await call('guest', 'POST', '/event/book', { event_id: ev.id }, 400);
await call('guest', 'POST', '/event/book', { event_id: okt.id });
await call('guest', 'POST', '/event/book', { event_id: okt.id }, 409);
await call('w', 'POST', '/event/book', { event_id: okt.id }, 409);
const evs = await call('guest', 'GET', '/events');
const o = evs.find(e => e.id === okt.id);
if (o?.booked === 1 && o.my_booking === true) pass++; else { failn++; console.log('✗ booked/my_booking', o); }
await call('guest', 'POST', '/event/unbook', { event_id: okt.id });
await call('w', 'POST', '/event/book', { event_id: okt.id });
await call('sv', 'GET', `/event?id=${okt.id}`);
await call('sv', 'POST', '/event/update', { event_id: okt.id, title: 'Táblakihelyezés haladó' });
await call('sv', 'POST', '/event/delete', { event_id: ev.id }, 403);
await call('admin', 'POST', '/event/delete', { event_id: ev.id });

// Szerepkörök
await call('sv', 'POST', '/admin/role', { user_id: '4', role: 'worker' });
await call('sv', 'POST', '/admin/role', { user_id: '4', role: 'supervisor' }, 403);
await call('sv', 'POST', '/admin/role', { user_id: '1', role: 'none' }, 403);
await call('admin', 'POST', '/admin/role', { user_id: '4', role: 'none' });
await call('w', 'GET', '/admin/users', null, 403);
await call('admin', 'GET', '/admin/users');

// Ticket
const t = await call('guest', 'POST', '/ticket/create', { subject: 'Nem tudok jelentkezni', first_message: 'Segítség!' });
await call('w', 'GET', `/ticket/messages?id=${t.id}`, null, 403);
await call('sv', 'POST', '/ticket/claim', { ticket_id: t.id });
await call('sv', 'POST', '/ticket/send', { ticket_id: t.id, message: 'Mi a gond?' });
await call('guest', 'GET', `/ticket/messages?id=${t.id}`);
await call('guest', 'POST', '/ticket/close', { ticket_id: t.id });
await call('guest', 'POST', '/ticket/send', { ticket_id: t.id, message: 'még' }, 400);

// Projektek
const pr = await call('sv', 'POST', '/projektek', { name: 'Téli síkosságmentesítés', description: 'Sózás', deadline: '2027-02-28' });
await call('w', 'POST', '/projektek/join', { project_id: pr.id });
await call('w', 'POST', '/projektek/join', { project_id: pr.id }, 409);
const reqs = await call('sv', 'GET', `/projektek/join/pending?id=${pr.id}`);
await call('w2', 'GET', `/projektek/join/pending?id=${pr.id}`, null, 403);
await call('sv', 'POST', '/projektek/join/accept', { request_id: reqs[0]?.id });
await call('sv', 'POST', '/projektek/tag/add', { project_id: pr.id, username: 'DOLGOZO_KATA' });
const members = await call('w', 'GET', `/projektek/tagok?id=${pr.id}`);
if (members.length === 2) pass++; else { failn++; console.log('✗ tagok', members); }
const plist = await call('w', 'GET', '/projektek');
if (plist[0]?.joined) pass++; else { failn++; console.log('✗ joined'); }
await call('sv', 'POST', '/projektek/delete', { project_id: pr.id }, 403);
await call('admin', 'POST', '/projektek/delete', { project_id: pr.id });
await call('sv', 'GET', '/stats');
await call(null, 'GET', '/login?next=/foglalas.html?event=1', null, 302);
await call(null, 'GET', '/callback?code=x&state=y', null, 302);
await call(null, 'GET', '/nincs', null, 404);

console.log(`\n${pass} sikeres, ${failn} hibás`);
process.exit(failn ? 1 : 0);

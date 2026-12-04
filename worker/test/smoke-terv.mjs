// Füstteszt: forgalomtechnikai tervező végpontjai
import { webcrypto as crypto } from 'node:crypto';
const API = process.env.API || 'http://127.0.0.1:8787';
const b64u = b => Buffer.from(b).toString('base64url');
async function tok(id, username) {
  const data = b64u(JSON.stringify({ id, username, exp: Date.now() + 3600e3 }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-secret-123'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${data}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))))}`;
}
const T = { admin: await tok('1', 'daniell5818'), sv: await tok('2', 'sv_peti'), w: await tok('3', 'dolgozo_jani') };
let pass = 0, failn = 0;
const ok = (c, label, x) => { if (c) pass++; else { failn++; console.log('✗', label, x !== undefined ? JSON.stringify(x).slice(0, 400) : ''); } };
async function call(who, method, path, body, expect = 200, form) {
  const headers = { Authorization: `Bearer ${T[who]}` };
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(API + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const j = await r.json().catch(() => ({}));
  ok(r.status === expect, `${who} ${method} ${path} → ${r.status} (vártam ${expect})`, j);
  return j;
}
await call('w', 'GET', '/tervek', null, 403);
const k = await call('sv', 'GET', '/terv/katalogus');
ok(Array.isArray(k.tiltott) && k.sebessegek.length && k.en?.nev, 'katalógus alap', k);
await call('sv', 'POST', '/terv/katalogus', { tiltott: ['bolya'], sebessegek: [30] }, 403);
const k2 = await call('admin', 'POST', '/terv/katalogus', { tiltott: ['bolya', 'rossz id!'], sebessegek: [30, 40, 40, 300] });
ok(k2.tiltott.join() === 'bolya' && k2.sebessegek.join() === '30,40', 'katalógus mentés szűr', k2);
await call('admin', 'POST', '/terv/katalogus', { sebessegek: [] }, 400);
const s1 = await call('sv', 'POST', '/terv/save', { title: 'Teszt terv', data: { crop: { cx: 1, cz: 2, w: 100, h: 200, rot: 0 }, items: [{ id: 'a', t: 'utepites', x: 1, y: 2 }] } });
ok(/^MK-FT-\d{3}$/.test(s1.number) && s1.id, 'új terv számmal', s1);
const s2 = await call('sv', 'POST', '/terv/save', { id: s1.id, title: 'Teszt terv 2', data: { crop: { cx: 1, cz: 2, w: 100, h: 200, rot: 0 }, items: [] } });
ok(s2.number === s1.number && s2.title === 'Teszt terv 2', 'frissítés megtartja a számot', s2);
const g = await call('admin', 'GET', '/terv?id=' + s1.id);
ok(g.data.crop.w === 100 && g.data.items.length === 0, 'betöltés', g);
const l = await call('sv', 'GET', '/tervek');
ok(l.some(p => p.id === s1.id), 'listában');
const fd = new FormData();
fd.append('id', s1.id); fd.append('note', 'Holnap 18:00'); fd.append('png', new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), 'tervlap.png');
await call('sv', 'POST', '/terv/discord', null, 200, fd);
await call('sv', 'POST', '/terv/save', { id: 'nincs', title: 'x', data: {} }, 404);
await call('sv', 'POST', '/terv/delete', { id: s1.id });
await call('sv', 'GET', '/terv?id=' + s1.id, null, 404);
await call('admin', 'POST', '/terv/katalogus', { tiltott: [], sebessegek: [30, 40, 60] });
console.log(`\n${pass} ok, ${failn} hiba`);
process.exit(failn ? 1 : 0);

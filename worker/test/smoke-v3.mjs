// Füstteszt: bot, rádió/állomány, raktár, slash parancsok (helyi worker + mock-discord kell hozzá)
import { webcrypto as crypto, createPrivateKey, sign } from 'node:crypto';
import fs from 'node:fs';
const API = process.env.API || 'http://127.0.0.1:8787';
const LOG = '/tmp/mock-discord.jsonl';
const b64u = b => Buffer.from(b).toString('base64url');
async function tok(id, username) {
  const data = b64u(JSON.stringify({ id, username, exp: Date.now() + 3600e3 }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-secret-123'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${data}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))))}`;
}
const T = { admin: await tok('1', 'daniell5818'), sv: await tok('2', 'sv_peti'), w: await tok('3', 'dolgozo_jani'), guest: await tok('4', 'vendeg_anna') };
let pass = 0, failn = 0;
const ok = (c, label, x) => { if (c) pass++; else { failn++; console.log('✗', label, x !== undefined ? JSON.stringify(x).slice(0, 500) : ''); } };
async function call(who, method, path, body, expect = 200) {
  const headers = { Authorization: who ? `Bearer ${T[who]}` : '' };
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const txt = await r.text(); let j; try { j = JSON.parse(txt); } catch { j = txt; }
  ok(r.status === expect, `${who || 'anon'} ${method} ${path} → ${r.status} (vártam ${expect})`, j);
  return j;
}
const logs = () => fs.readFileSync(LOG, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const last = f => logs().filter(f).pop();

// ── Discord állapot és beállítások ──
const st = await call('sv', 'GET', '/discord/status');
ok(st.guild?.name && st.roles?.length === 11 && st.roles.find(r => r.id === '111').assignable && !st.roles.find(r => r.id === '555').assignable, 'státusz + rangok + kioszthatóság', st);
await call('sv', 'POST', '/discord/settings', { nick_sync: true }, 403);
await call('admin', 'POST', '/discord/settings', { role_worker: '111', role_supervisor: '222', nick_sync: true, nick_format: '{rp_name} | {callsign}' });
await call('admin', 'POST', '/discord/settings', { nick_format: 'semmi' }, 400);
const imp = await call('sv', 'POST', '/discord/import');
ok(imp.total === 3, 'tagimport (bot nélkül)', imp);
await call('w', 'POST', '/discord/import', null, 403);

// ── Rádiólista ──
let roster = await call('w', 'GET', '/roster');
ok(roster.rows.some(r => r.discord_id === '7' && r.in_guild && !r.has_account) && roster.canEdit === false, 'névsor: importált tag belépés nélkül', roster.rows);
ok(roster.rows.every(r => r.note === undefined), 'dolgozó nem látja a megjegyzést');
await call('w', 'POST', '/roster/update', { discord_id: '7', callsign: 'X' }, 403);
await call('sv', 'POST', '/roster/columns', { columns: [{ label: 'Jármű' }, { label: 'Telefonszám (RP)' }] });
roster = await call('sv', 'GET', '/roster');
ok(roster.columns.map(c => c.key).join() === 'jarmu,telefonszam_rp', 'egyedi oszlopok', roster.columns);
let up = await call('sv', 'POST', '/roster/update', { discord_id: '3', rp_name: 'Kovács János', callsign: 'Mérnök 002', position: 'Útellenőr', extra: { jarmu: 'MK-002', ismeretlen: 'x' } });
ok(up.nick?.ok && up.nick.nick === 'Kovács János | Mérnök 002', 'becenév beállítva', up);
let p = last(r => r.method === 'PATCH' && r.url.includes('/members/3'));
ok(p?.json?.nick === 'Kovács János | Mérnök 002', 'Discord PATCH nick', p);
up = await call('sv', 'POST', '/roster/update', { discord_id: '1', rp_name: 'Hersonic Dániel', callsign: 'Mérnök 001', position: 'Mérnökségvezető' });
ok(up.nick && up.nick.ok === false && /tulajdonos/.test(up.nick.error), 'tulajdonos becenév: érthető hiba', up);
await call('sv', 'POST', '/roster/update', { discord_id: '7', callsign: 'mérnök 001' }, 409);
up = await call('sv', 'POST', '/roster/update', { discord_id: '7', rp_name: 'Új Tag', callsign: 'Mérnök 010' });
up = await call('sv', 'POST', '/roster/update', { discord_id: '7', callsign: '' });
p = last(r => r.method === 'PATCH' && r.url.includes('/members/7'));
ok(p?.json?.nick === 'Új Tag', 'üres rádiónál nincs felesleges elválasztó', p?.json);
roster = await call('sv', 'GET', '/roster');
const jani = roster.rows.find(r => r.discord_id === '3');
ok(jani.extra.jarmu === 'MK-002' && !('ismeretlen' in jani.extra), 'egyedi mező mentve, ismeretlen eldobva', jani.extra);
ok(roster.rows[0].callsign === 'Mérnök 001' && roster.rows[1].callsign === 'Mérnök 002', 'természetes sorrend rádió szerint', roster.rows.map(r => r.callsign));
await new Promise(r => setTimeout(r, 400));
const radio = last(r => r.url.includes('tok_radio'));
ok(radio?.json?.embeds?.[0]?.description?.includes('Mérnök 001') && radio.json.embeds[0].description.includes('```'), 'rádiólista üzenet táblázattal', radio?.json);
ok(radio.method === 'PATCH', 'rádiólista: meglévő üzenet szerkesztése (nem új üzenet)', radio.method);

// ── Rangszinkron szerepkör-váltáskor ──
const rr = await call('sv', 'POST', '/admin/role', { user_id: '3', role: 'worker' });
ok(rr.discord?.ok, 'rang szinkron OK', rr);
ok(logs().some(r => r.method === 'PUT' && r.url.endsWith('/members/3/roles/111')) && logs().some(r => r.method === 'DELETE' && r.url.endsWith('/members/3/roles/222')), 'Discord: dolgozó rang fel, supervisor le');

// ── Slash parancsok ──
const reg = await call('admin', 'POST', '/discord/register-commands');
ok(reg.count === 5, 'parancsok regisztrálva', reg);
const priv = createPrivateKey(fs.readFileSync(new URL('./test-ed25519.pem', import.meta.url)));
async function interact(payload, good = true) {
  const body = JSON.stringify(payload), ts = String(Math.floor(Date.now() / 1000));
  const sig = good ? sign(null, Buffer.from(ts + body), priv).toString('hex') : '00'.repeat(64);
  const r = await fetch(API + '/interactions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature-Ed25519': sig, 'X-Signature-Timestamp': ts }, body });
  return { status: r.status, json: await r.json().catch(() => null) };
}
let x = await interact({ type: 1 }, false);
ok(x.status === 401, 'rossz aláírás → 401', x);
x = await interact({ type: 1 });
ok(x.status === 200 && x.json.type === 1, 'PING → PONG', x);
x = await interact({ type: 2, data: { name: 'radio', options: [{ name: 'kereses', value: 'kovács' }] } });
ok(x.json?.data?.flags === 64 && x.json.data.embeds[0].description.includes('Mérnök 002') && !x.json.data.embeds[0].description.includes('Mérnök 001'), '/radio keresés', x.json);

// ── Raktár ──
await call('w', 'POST', '/raktar/item', { name: 'Hólánc' }, 403);
const it = await call('sv', 'POST', '/raktar/item', { name: 'Hólánc', category: 'Téli', unit: 'pár', min_qty: 2, qty: 5 });
await call('sv', 'POST', '/raktar/item', { name: 'hólánc' }, 409);
const it2 = await call('sv', 'POST', '/raktar/item', { name: 'Sózó adapter', category: 'Téli', qty: 0 });
await call('w', 'POST', '/raktar/move', { item_id: it.id, type: 'in', amount: 3 }, 403);
let mv = await call('w', 'POST', '/raktar/move', { item_id: it.id, type: 'out', amount: 2, note: 'Árpád utca' });
ok(mv.qty === 3, 'kivét: 5 → 3', mv);
await call('w', 'POST', '/raktar/move', { item_id: it.id, type: 'out', amount: 4 }, 409);
await call('w', 'POST', '/raktar/move', { item_id: it.id, type: 'out', amount: -1 }, 400);
// párhuzamos kivétek: soha nem mehet mínuszba
const par = await Promise.all([1, 2, 3, 4].map(() => fetch(API + '/raktar/move', { method: 'POST', headers: { Authorization: `Bearer ${T.w}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ item_id: it.id, type: 'out', amount: 1 }) }).then(r => r.status)));
const rk = await call('w', 'GET', '/raktar');
const hl = rk.items.find(i => i.id === it.id);
ok(hl.qty === 0 && par.filter(s => s === 200).length === 3, 'párhuzamos kivét: 3 sikeres, készlet 0, nem negatív', { par, qty: hl.qty });
mv = await call('sv', 'POST', '/raktar/move', { item_id: it.id, type: 'in', amount: 10, note: 'Szállítmány' });
ok(mv.qty === 10, 'bevét', mv);
mv = await call('sv', 'POST', '/raktar/move', { item_id: it.id, type: 'set', amount: 8, note: 'Leltár' });
ok(mv.qty === 8, 'leltár', mv);
const lg = await call('w', 'GET', `/raktar/log?item=${it.id}`);
ok(lg.length === 7 && lg[0].type === 'set' && lg.some(l => l.note === 'Árpád utca' && l.username === 'dolgozo_jani'), 'napló', lg.map(l => l.type));
await new Promise(r => setTimeout(r, 300));
const tw = logs().filter(r => r.url.includes('tok_tarolo'));
ok(tw.some(r => r.json?.embeds?.[0]?.fields?.some(f => f.name.includes('Alacsony'))), 'Discord: alacsony készlet figyelmeztetés', tw.length);
x = await interact({ type: 2, data: { name: 'raktar' } });
ok(x.json?.data?.embeds?.[0]?.description?.includes('Hólánc') && x.json.data.embeds[0].description.includes('🔴 **Sózó adapter**'), '/raktar', x.json);
const stats = await call('w', 'GET', '/stats');
ok(stats.low_stock === 1 && stats.my_callsign === 'Mérnök 002', 'statisztika: alacsony készlet + saját rádió', stats);
await call('sv', 'POST', '/raktar/item/delete', { id: it2.id });
x = await interact({ type: 2, data: { name: 'profil' }, member: { user: { id: '3' } } });
ok(x.json?.data?.embeds?.[0]?.fields?.some(f => f.value === 'MK-002'), '/profil egyedi mezővel', x.json);

console.log(`\n${pass} sikeres, ${failn} hibás`);
process.exit(failn ? 1 : 0);

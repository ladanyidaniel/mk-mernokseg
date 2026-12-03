// Füstteszt: beosztás = Discord rang, képesítések (helyi worker + mock-discord)
import { webcrypto as crypto } from 'node:crypto';
import fs from 'node:fs';
const API = process.env.API || 'http://127.0.0.1:8787';
const LOG = '/tmp/mock-discord.jsonl';
const b64u = b => Buffer.from(b).toString('base64url');
async function tok(id, username) {
  const data = b64u(JSON.stringify({ id, username, exp: Date.now() + 3600e3 }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-secret-123'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${data}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))))}`;
}
const T = { admin: await tok('1', 'daniell5818'), sv: await tok('2', 'sv_peti'), w: await tok('3', 'dolgozo_jani') };
let pass = 0, failn = 0;
const ok = (c, label, x) => { if (c) pass++; else { failn++; console.log('✗', label, x !== undefined ? JSON.stringify(x).slice(0, 600) : ''); } };
async function call(who, method, path, body, expect = 200) {
  const headers = { Authorization: `Bearer ${T[who]}` };
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const txt = await r.text(); let j; try { j = JSON.parse(txt); } catch { j = txt; }
  ok(r.status === expect, `${who} ${method} ${path} → ${r.status} (vártam ${expect})`, j);
  return j;
}
const logs = () => fs.readFileSync(LOG, 'utf8').trim().split('\n').map(l => JSON.parse(l));

await call('admin', 'POST', '/discord/settings', { position_roles: null, qual_roles: null });
const st = await call('admin', 'GET', '/discord/status');
ok(st.groups.auto && st.groups.positions.join() === '701,702,704' && st.groups.quals.join() === '706,707', 'automatikus csoportosítás az elválasztók alapján', st.groups);
ok(st.roles.find(r => r.id === '700').separator && !st.roles.find(r => r.id === '701').assignable && st.roles.find(r => r.id === '702').assignable, 'elválasztó + kioszthatóság', st.roles);

await call('sv', 'POST', '/discord/import');
let ro = await call('w', 'GET', '/roster');
const jani = ro.rows.find(r => r.discord_id === '3');
ok(jani.position === 'Útellenőr' && jani.position_role === '702' && jani.quals.join() === '706', 'import: beosztás és képesítés a rangokból', jani);
ok(ro.rows.find(r => r.discord_id === '1').position === 'Mérnökségvezető', 'import: vezető beosztása');
ok(ro.positionRoles.length === 3 && ro.qualRoles.length === 2 && ro.positions.join() === 'Mérnökségvezető,Útellenőr,Útkarbantartó', 'névsor: rang-listák', ro);

// beosztás csere: 702 le, 704 fel
const before = logs().length;
let r = await call('sv', 'POST', '/roster/update', { discord_id: '3', position_role: '704' });
ok(r.discord?.ok, 'beosztás Discordon', r);
const reqs = logs().slice(before);
ok(reqs.some(x => x.method === 'PUT' && x.url.endsWith('/members/3/roles/704')) && reqs.some(x => x.method === 'DELETE' && x.url.endsWith('/members/3/roles/702')), 'PUT új, DELETE régi rang', reqs.map(x => x.method + ' ' + x.url));
ok(!reqs.some(x => x.url.endsWith('/roles/111') || x.url.endsWith('/roles/706')), 'más rangokhoz nem nyúl');
ro = await call('w', 'GET', '/roster');
ok(ro.rows.find(x => x.discord_id === '3').position === 'Útkarbantartó', 'beosztás neve mentve');

// a bot fölötti rang nem osztható
await call('sv', 'POST', '/roster/update', { discord_id: '3', position_role: '701' }, 409);
// képesítés nem beosztás
await call('sv', 'POST', '/roster/update', { discord_id: '3', position_role: '706' }, 400);
await call('w', 'POST', '/roster/update', { discord_id: '3', position_role: '702' }, 403);

// képesítések
r = await call('sv', 'POST', '/roster/update', { discord_id: '3', quals: ['707'] });
ok(r.discord?.ok && r.discord.roles.includes('707') && !r.discord.roles.includes('706') && r.discord.roles.includes('704'), 'képesítések cseréje', r);
await call('sv', 'POST', '/roster/update', { discord_id: '3', quals: ['702'] }, 400);

// beosztás törlése
r = await call('sv', 'POST', '/roster/update', { discord_id: '3', position_role: '' });
ok(r.discord.ok && !r.discord.roles.includes('704'), 'beosztás törlése', r);

// kézi csoportbeállítás
await call('sv', 'POST', '/discord/settings', { position_roles: ['702'] }, 403);
await call('admin', 'POST', '/discord/settings', { position_roles: ['702', '704'], qual_roles: ['706'] });
const st2 = await call('admin', 'GET', '/discord/status');
ok(!st2.groups.auto && st2.groups.positions.join() === '702,704' && st2.groups.quals.join() === '706', 'kézi csoportok', st2.groups);
await call('admin', 'POST', '/discord/settings', { position_roles: ['abc'] }, 400);
await call('admin', 'POST', '/discord/settings', { position_roles: null, qual_roles: null });

console.log(`\n${pass} ok, ${failn} hiba`);
process.exit(failn ? 1 : 0);

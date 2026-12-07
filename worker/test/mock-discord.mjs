// Hamis Discord szerver teszteléshez: webhookok + bot REST API. Minden kérést naplóz.
import http from 'node:http';
import fs from 'node:fs';
const LOG = process.argv[2] || '/tmp/mock-discord.jsonl';
const G = '1490847851075469334';
let n = 1000;
const MEMBERS = { '1': ['555', '701'], '3': ['111', '702', '706'], '7': [] };
const json = (res, code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
http.createServer((req, res) => {
  const body = [];
  req.on('data', c => body.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(body).toString('utf8');
    let parsed = null;
    const m = raw.match(/name="payload_json"\r\n\r\n([\s\S]*?)\r\n--/);
    try { parsed = JSON.parse(m ? m[1] : raw); } catch {}
    fs.appendFileSync(LOG, JSON.stringify({ method: req.method, url: req.url, multipart: !!m, json: parsed, auth: req.headers.authorization || null }) + '\n');
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    // ── bot REST ──
    if (p.startsWith('/api/v10/')) {
      const path = p.slice(8);
      if (req.headers.authorization !== 'Bot test-bot-token') return json(res, 401, { message: '401: Unauthorized', code: 0 });
      if (path === '/users/@me') return json(res, 200, { id: '999', username: 'MK bot', avatar: null });
      if (path === '/users/@me/channels' && req.method === 'POST') return json(res, 200, { id: 'dm' + Math.random().toString(36).slice(2, 7) });
      if (/^\/channels\/dm\w+\/messages$/.test(path)) return json(res, 200, { id: 'm' + (n++) });
      if (path === `/guilds/${G}`) return json(res, 200, { id: G, name: 'Magyar Közút Mezőkovácsházi Mérnökség', owner_id: '1', approximate_member_count: 4, approximate_presence_count: 2 });
      if (path === `/guilds/${G}/roles`) return json(res, 200, [
        { id: G, name: '@everyone', position: 0, color: 0, managed: false },
        { id: '111', name: 'Dolgozó', position: 2, color: 0xee7203, managed: false },
        { id: '222', name: 'Supervisor', position: 3, color: 0x1c4f93, managed: false },
        { id: '444', name: 'MK bot', position: 13, color: 0, managed: true },
        { id: '555', name: 'Tulaj', position: 20, color: 0xff0000, managed: false },
        { id: '700', name: '╾╾╾╾╾╾|  FELSŐ VEZETÉS  |╾╾╾╾╾╾', position: 15, color: 0, managed: false },
        { id: '701', name: '• Mérnökségvezető', position: 14, color: 0xee7203, managed: false },
        { id: '703', name: '╾╾╾╾╾╾|  OPERATÍV DOLGOZÓK  |╾╾╾╾╾╾', position: 12, color: 0, managed: false },
        { id: '702', name: '• Útellenőr', position: 11, color: 0xee7203, managed: false },
        { id: '704', name: '• Útkarbantartó', position: 10, color: 0xee7203, managed: false },
        { id: '705', name: '╾╾╾╾╾╾|  KÉPESÍTÉSEK  |╾╾╾╾╾╾', position: 9, color: 0, managed: false },
        { id: '706', name: '• Hídkarbantartó', position: 8, color: 0xee7203, managed: false },
        { id: '707', name: '• Síkosságmentesítő', position: 7, color: 0xee7203, managed: false },
      ]);
      if (path === `/guilds/${G}/members/999`) return json(res, 200, { user: { id: '999' }, roles: ['444'] });
      let rm;
      if ((rm = path.match(/^\/guilds\/\d+\/members\/(\w+)$/)) && req.method === 'GET') return json(res, 200, { user: { id: rm[1] }, roles: [...(MEMBERS[rm[1]] || [])] });
      if ((rm = path.match(/^\/guilds\/\d+\/members\/(\w+)\/roles\/(\w+)$/))) {
        const set = new Set(MEMBERS[rm[1]] || []);
        req.method === 'PUT' ? set.add(rm[2]) : set.delete(rm[2]);
        MEMBERS[rm[1]] = [...set];
        return json(res, 204);
      }
      if (path === `/guilds/${G}/members` && req.method === 'GET') {
        if (u.searchParams.get('after') !== '0') return json(res, 200, []);
        return json(res, 200, [
          { user: { id: '1', username: 'daniell5818', avatar: null }, nick: null, roles: MEMBERS['1'] },
          { user: { id: '3', username: 'dolgozo_jani', avatar: 'abc' }, nick: 'Jani', roles: MEMBERS['3'] },
          { user: { id: '7', username: 'uj_tag', global_name: 'Új Tag', avatar: null }, roles: MEMBERS['7'] },
          { user: { id: '999', username: 'MK bot', bot: true }, roles: ['444'] },
        ]);
      }
      let mm;
      if ((mm = path.match(/^\/guilds\/\d+\/members\/(\w+)$/)) && req.method === 'PATCH') {
        if (mm[1] === '1') return json(res, 403, { message: 'Missing Permissions', code: 50013 });
        return json(res, 200, { user: { id: mm[1] }, nick: parsed?.nick });
      }
      if (/^\/guilds\/\d+\/members\/\w+\/roles\/\w+$/.test(path)) return json(res, 204);
      if (/^\/applications\/\d+\/guilds\/\d+\/commands$/.test(path)) return json(res, 200, parsed);
      return json(res, 404, { message: 'Unknown', code: 10004 });
    }
    // ── webhookok ──
    if (req.method === 'DELETE') return json(res, 204);
    const id = String(++n);
    json(res, 200, { id, attachments: (m || req.method === 'GET') ? [{ url: 'https://cdn.example/test.png' }] : [], embeds: parsed?.embeds || [] });
  });
}).listen(9999, () => console.log('mock discord on 9999'));

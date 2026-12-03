// Hamis Discord webhook szerver teszteléshez: minden kérést naplóz, üzenet-ID-t ad vissza.
import http from 'node:http';
import fs from 'node:fs';
const LOG = process.argv[2] || '/tmp/mock-discord.jsonl';
let n = 1000;
http.createServer((req, res) => {
  let body = [];
  req.on('data', c => body.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(body).toString('utf8');
    let json = null;
    const m = raw.match(/name="payload_json"\r\n\r\n([\s\S]*?)\r\n--/);
    try { json = JSON.parse(m ? m[1] : raw); } catch {}
    fs.appendFileSync(LOG, JSON.stringify({ method: req.method, url: req.url, multipart: !!m, json }) + '\n');
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'DELETE') { res.statusCode = 204; return res.end(); }
    const id = String(++n);
    res.end(JSON.stringify({ id, attachments: (m || req.method === 'GET') ? [{ url: 'https://cdn.example/test.png' }] : [], embeds: json?.embeds || [] }));
  });
}).listen(9999, () => console.log('mock discord on 9999'));

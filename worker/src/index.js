// =====================================================================
//  Mezőkovácsházi Mérnökség – API (Cloudflare Worker + D1)
//  A D1 az igazi adatbázis, minden írás egyúttal Discordra is kikerül
//  (webhookokon át), így a Discord a nyilvános, csak olvasható napló.
// =====================================================================
//
//  Szükséges secretek (Cloudflare → Worker → Settings → Variables):
//    JWT_SECRET             – tetszőleges hosszú véletlen szöveg
//    DISCORD_CLIENT_ID      – Discord OAuth alkalmazás ID
//    DISCORD_CLIENT_SECRET  – Discord OAuth secret
//    DISCORD_WEBHOOKS       – JSON: { "utinfo": "https://discord.com/api/webhooks/…", … }
//  Változók (wrangler.toml [vars]):
//    SITE_URL               – a weboldal címe, pl. https://ladanyidaniel.github.io/mk-mernokseg
//    ADMINS                 – vesszővel elválasztott Discord felhasználónevek

const BRAND = 'Mezőkovácsházi Mérnökség';
const TZ = 'Europe/Budapest';

// ── Bejegyzés-típusok (a weboldal a /meta végpontról olvassa) ─────────────
// post: ki küldhet ('staff' = admin/supervisor, 'worker' = minden dolgozó)
// view: 'all' = minden dolgozó látja, 'own' = saját + vezetőség
// status: van-e jóváhagyás (függőben → elfogadva / elutasítva)
const KINDS = {
  bejelentes: {
    label: 'Bejelentés', icon: '📢', group: 'feed', wh: 'bejelentesek', color: 0xef7a14, post: 'staff', view: 'all', image: true,
    fields: [
      { k: 'title', label: 'Cím', type: 'text', req: true },
      { k: 'body', label: 'Tartalom', type: 'textarea', req: true },
    ],
  },
  hir: {
    label: 'Hír', icon: '📰', group: 'feed', wh: 'hirek', color: 0x3b82f6, post: 'staff', view: 'all', image: true,
    fields: [
      { k: 'title', label: 'Cím', type: 'text', req: true },
      { k: 'body', label: 'Tartalom', type: 'textarea', req: true },
    ],
  },
  utasitas: {
    label: 'Utasítás', icon: '📋', group: 'feed', wh: 'utasitasok', color: 0x8b5cf6, post: 'staff', view: 'all', image: true,
    fields: [
      { k: 'title', label: 'Cím', type: 'text', req: true },
      { k: 'body', label: 'Tartalom', type: 'textarea', req: true },
    ],
  },
  szolgalati: {
    label: 'Szolgálati napló', icon: '📓', group: 'naplo', wh: 'szolgalati', color: 0x22c55e, post: 'worker', view: 'own',
    titleTpl: '{kezdete} → {vege}', range: ['kezdete', 'vege'],
    fields: [
      { k: 'kezdete', label: 'Kezdete', type: 'datetime', req: true, default: 'now' },
      { k: 'vege', label: 'Vége', type: 'datetime', req: true, default: 'now' },
      { k: 'body', label: 'Elvégzett tevékenység', type: 'textarea', req: true },
      { k: 'megjegyzes', label: 'Megjegyzés', type: 'textarea' },
    ],
  },
  tankolas: {
    label: 'Tankolás', icon: '⛽', group: 'naplo', wh: 'tankolas', color: 0xf59e0b, post: 'worker', view: 'own', image: true,
    titleTpl: '{rendszam} · {liter} L · {osszeg} Ft',
    fields: [
      { k: 'datum', label: 'Dátum', type: 'date', req: true, default: 'today' },
      { k: 'rendszam', label: 'Rendszám', type: 'text', req: true, ph: 'ABC-123' },
      { k: 'liter', label: 'Liter', type: 'number', req: true, ph: '42.5' },
      { k: 'osszeg', label: 'Összeg (Ft)', type: 'number', req: true, ph: '18000' },
      { k: 'allomas', label: 'Töltőállomás', type: 'text', ph: 'MOL Mezőkovácsháza' },
      { k: 'body', label: 'Megjegyzés', type: 'textarea' },
    ],
  },
  tarolo: {
    label: 'Tároló napló', icon: '🏪', group: 'naplo', wh: 'tarolo', color: 0x06b6d4, post: 'worker', view: 'own', image: true,
    titleTpl: '{muvelet} · {azonosito}',
    fields: [
      { k: 'datum', label: 'Dátum', type: 'date', req: true, default: 'today' },
      { k: 'azonosito', label: 'Tároló azonosító', type: 'text', ph: 'T-01' },
      { k: 'muvelet', label: 'Művelet', type: 'select', req: true, options: ['Bevét', 'Kivét', 'Ellenőrzés', 'Egyéb'] },
      { k: 'body', label: 'Leírás', type: 'textarea', req: true },
    ],
  },
  jelentes: {
    label: 'Jelentés', icon: '📊', group: 'naplo', wh: 'jelentes', color: 0x6366f1, post: 'worker', view: 'own', image: true,
    fields: [
      { k: 'title', label: 'Téma', type: 'text', req: true },
      { k: 'body', label: 'Részletek', type: 'textarea', req: true },
    ],
  },
  szabadsag: {
    label: 'Szabadság', icon: '🏖️', group: 'kerelem', wh: 'szabadsag', color: 0x10b981, post: 'worker', view: 'own', status: true,
    titleTpl: '{tipus}: {kezdes} – {vege}', range: ['kezdes', 'vege'],
    fields: [
      { k: 'kezdes', label: 'Kezdő nap', type: 'date', req: true },
      { k: 'vege', label: 'Utolsó nap', type: 'date', req: true },
      { k: 'tipus', label: 'Típus', type: 'select', req: true, options: ['Éves szabadság', 'Betegszabadság', 'Rendkívüli', 'Fizetés nélküli'] },
      { k: 'body', label: 'Indoklás', type: 'textarea' },
    ],
  },
  felmondas: {
    label: 'Felmondás', icon: '📤', group: 'kerelem', wh: 'felmondas', color: 0xdc2626, post: 'worker', view: 'own', status: true,
    confirm: 'Biztosan beküldöd a felmondásodat? A vezetőség azonnal értesítést kap.',
    titleTpl: 'Utolsó munkanap: {datum}',
    fields: [
      { k: 'datum', label: 'Utolsó munkanap', type: 'date', req: true },
      { k: 'body', label: 'Indoklás', type: 'textarea', req: true },
    ],
  },
  engedely: {
    label: 'Engedélykérés', icon: '🔑', group: 'kerelem', wh: 'engedelyek', color: 0xeab308, post: 'worker', view: 'own', status: true,
    fields: [
      { k: 'title', label: 'Mire kérsz engedélyt?', type: 'text', req: true, ph: 'pl. Darus teherautó vezetése' },
      { k: 'tipus', label: 'Típus', type: 'select', req: true, options: ['Járműhasználat', 'Útlezárás', 'Munkavégzés', 'Eszközhasználat', 'Egyéb'] },
      { k: 'mikor', label: 'Mikorra', type: 'datetime' },
      { k: 'body', label: 'Indoklás', type: 'textarea', req: true },
    ],
  },
  palyazat: {
    label: 'Ötlet / pályázat', icon: '💡', group: 'otlet', wh: 'palyazatok', decisionWh: 'eredmenyek', color: 0xa855f7, post: 'worker', view: 'all', status: true,
    fields: [
      { k: 'title', label: 'Cím', type: 'text', req: true },
      { k: 'kategoria', label: 'Kategória', type: 'select', req: true, options: ['Ötlet', 'Fejlesztési javaslat', 'Pályázat', 'Egyéb'] },
      { k: 'body', label: 'Leírás', type: 'textarea', req: true },
    ],
  },
};

const EVENT_TYPES = {
  lezaras:  { label: 'Útinfo / lezárás', wh: 'utinfo',   color: 0x3b82f6, img: 'utlezaras.jpg' },
  toborzas: { label: 'Toborzás',         wh: 'toborzas', color: 0xef7a14, img: 'ejszakai-muszak.jpg' },
  foglalas: { label: 'Oktatás',          wh: 'oktatas',  color: 0x22c55e, img: 'eligazitas.jpg' },
};

// Ha egy webhook-kulcs nincs megadva, ezekre esik vissza.
const WH_FALLBACK = { toborzas: 'utinfo', tickets: 'log', projektek: 'log', muszaki: 'projektek', eredmenyek: 'palyazatok' };

// ======================================================================
//  Segédfüggvények
// ======================================================================
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, msg) => { throw new HttpError(status, msg); };

function cors(env, request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = allowedOrigins(env);
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function allowedOrigins(env) {
  const site = new URL(siteUrl(env));
  const list = [site.origin];
  for (const o of (env.EXTRA_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)) list.push(o);
  return list;
}

const siteUrl = env => (env.SITE_URL || 'https://ladanyidaniel.github.io/mk-mernokseg').replace(/\/$/, '');

const clip = (s, n) => {
  s = String(s ?? '').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

const logoUrl = env => `${siteUrl(env)}/assets/img/logo-discord.png`;
const brandFooter = (env, extra) => ({ text: extra ? `${BRAND} • ${extra}` : `${BRAND} • Biztonságos utakat mindenkinek`, icon_url: logoUrl(env) });
const avatarUrl = (id, hash) => hash ? `https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=128` : undefined;
// Discord időbélyeg: mindenkinek a saját időzónájában jelenik meg
const dts = (ms, style = 'f') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const bar = (n, max, len = 10) => {
  const f = Math.max(0, Math.min(len, Math.round(n / max * len)));
  return '▰'.repeat(f) + '▱'.repeat(len - f);
};
const fmtTime = ms => new Date(ms).toLocaleString('hu-HU', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });

const uuid = () => crypto.randomUUID();

// base64url UTF-8 biztosan (ékezetes nevekkel is működik)
function b64urlEncode(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(str + '==='.slice((str.length + 3) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function hmac(secret, text) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), new TextEncoder().encode(text));
  return b64urlEncode(new Uint8Array(sig));
}

async function signToken(payload, secret) {
  const data = b64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  return `${data}.${await hmac(secret, data)}`;
}

async function verifyToken(token, secret) {
  try {
    const [data, sig] = token.split('.');
    if (!data || !sig) return null;
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), b64urlDecode(sig), new TextEncoder().encode(data));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(data)));
    return payload.exp && Date.now() < payload.exp ? payload : null;
  } catch {
    return null;
  }
}

// ======================================================================
//  Discord webhookok
// ======================================================================
let webhookCache = null;
function webhooks(env) {
  if (webhookCache) return webhookCache;
  try { webhookCache = JSON.parse(env.DISCORD_WEBHOOKS || '{}'); }
  catch { webhookCache = {}; }
  return webhookCache;
}

function webhookUrl(env, key) {
  const map = webhooks(env);
  let k = key, guard = 0;
  while (k && !map[k] && guard++ < 4) k = WH_FALLBACK[k];
  return k && map[k] ? { key: k, url: map[k].replace(/\/$/, '') } : null;
}

async function discordFetch(url, init) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, init);
    if (res.status !== 429) return res;
    const body = await res.json().catch(() => ({}));
    await new Promise(r => setTimeout(r, Math.min(5000, (body.retry_after || 1) * 1000)));
  }
  return fetch(url, init);
}

/** Embed küldése. Visszaadja: { key, messageId } vagy null. */
const toComponents = buttons => buttons?.length
  ? [{ type: 1, components: buttons.slice(0, 5).map(b => ({ type: 2, style: 5, label: b.label, url: b.url, ...(b.emoji ? { emoji: { name: b.emoji } } : {}) })) }]
  : [];
const pingContent = ping => ping === 'everyone' ? '@everyone' : ping === 'here' ? '@here' : undefined;

async function whSend(env, key, embed, file, buttons, ping) {
  const wh = webhookUrl(env, key);
  if (!wh) return null;
  const build = withButtons => {
    const payload = { username: BRAND, avatar_url: logoUrl(env), embeds: [embed], allowed_mentions: { parse: ping ? ['everyone'] : [] } };
    if (ping) payload.content = pingContent(ping);
    if (withButtons && buttons?.length) payload.components = toComponents(buttons);
    if (file) {
      const form = new FormData();
      payload.attachments = [{ id: 0, filename: file.name }];
      form.append('payload_json', JSON.stringify(payload));
      form.append('files[0]', file.blob, file.name);
      return { method: 'POST', body: form };
    }
    return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
  };
  try {
    let res = await discordFetch(`${wh.url}?wait=true${buttons?.length ? '&with_components=true' : ''}`, build(true));
    if (!res.ok && buttons?.length && res.status === 400) res = await discordFetch(`${wh.url}?wait=true`, build(false));
    if (!res.ok) { console.warn('Discord küldés hiba', key, res.status, await res.text().catch(() => '')); return null; }
    const msg = await res.json();
    return { key: wh.key, messageId: msg.id };
  } catch (e) {
    console.warn('Discord hiba', key, String(e));
    return null;
  }
}

/**
 * Meglévő üzenet frissítése. opts.buttons: tömb → gombok cseréje ([] = gombok törlése);
 * opts.dropFiles: a korábban feltöltött kép eltávolítása; opts.ping: az üzenet szövegében lévő említés.
 */
async function whEdit(env, key, messageId, embed, opts = {}) {
  const wh = key && messageId && webhookUrl(env, key);
  if (!wh) return;
  const body = { embeds: [embed], allowed_mentions: { parse: [] } };
  if ('ping' in opts) body.content = pingContent(opts.ping) || '';
  if (opts.dropFiles) body.attachments = [];
  if (opts.buttons) body.components = toComponents(opts.buttons);
  const send = b => discordFetch(`${wh.url}/messages/${messageId}${opts.buttons ? '?with_components=true' : ''}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b),
  });
  try {
    const res = await send(body);
    if (!res.ok && opts.buttons && res.status === 400) { delete body.components; await send(body); }
  } catch {}
}

async function whDelete(env, key, messageId) {
  const wh = key && messageId && webhookUrl(env, key);
  if (!wh) return;
  try { await discordFetch(`${wh.url}/messages/${messageId}`, { method: 'DELETE' }); } catch {}
}

async function whGetMessage(env, key, messageId) {
  const wh = key && messageId && webhookUrl(env, key);
  if (!wh) return null;
  const res = await fetch(`${wh.url}/messages/${messageId}`);
  return res.ok ? res.json() : null;
}

/** Rövid napló-üzenet a vezetőségi csatornába (háttérben fut). */
function logToDiscord(ctx, env, title, description, color = 0x8fa4bc, fields) {
  const embed = { title: clip(title, 256), description: clip(description, 4000), color, timestamp: new Date().toISOString(), footer: brandFooter(env, 'napló') };
  if (fields) embed.fields = fields;
  ctx.waitUntil(whSend(env, 'log', embed));
}

// ======================================================================
//  Adatbázis
// ======================================================================
let dbReady = false;
async function initDB(env) {
  if (dbReady) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, discord_id TEXT UNIQUE, roblox_id TEXT, discord_username TEXT, roblox_username TEXT, email TEXT, is_admin INTEGER DEFAULT 0, is_supervisor INTEGER DEFAULT 0, is_worker INTEGER DEFAULT 0, avatar TEXT, created_at INTEGER, last_login INTEGER)`,
    `CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, action TEXT, ip TEXT, user_agent TEXT, created_at INTEGER)`,
    `CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, title TEXT, description TEXT, type TEXT, start_time INTEGER, end_time INTEGER, max_slots INTEGER DEFAULT 0, created_by TEXT, creator_name TEXT, discord_message_id TEXT, discord_webhook_type TEXT, created_at INTEGER)`,
    `CREATE TABLE IF NOT EXISTS bookings (id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT, user_id TEXT, email TEXT, username TEXT, created_at INTEGER)`,
    `CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, user_id TEXT, username TEXT, subject TEXT, status TEXT DEFAULT 'idle', claimed_by TEXT, claimed_by_name TEXT, opened_at INTEGER, claimed_at INTEGER, closed_at INTEGER, created_at INTEGER)`,
    `CREATE TABLE IF NOT EXISTS ticket_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT, user_id TEXT, username TEXT, message TEXT, is_staff INTEGER DEFAULT 0, created_at INTEGER)`,
    `CREATE TABLE IF NOT EXISTS projektek (id TEXT PRIMARY KEY, name TEXT, description TEXT, deadline TEXT, created_by TEXT, creator_name TEXT, created_at INTEGER)`,
    `CREATE TABLE IF NOT EXISTS projekt_tagok (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, user_id TEXT, username TEXT, joined_at INTEGER)`,
    `CREATE TABLE IF NOT EXISTS projekt_join_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, user_id TEXT, username TEXT, status TEXT DEFAULT 'pending', created_at INTEGER)`,
    `CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id TEXT, username TEXT, title TEXT, body TEXT, data TEXT, status TEXT, status_note TEXT, decided_by TEXT, decided_at INTEGER, has_image INTEGER DEFAULT 0, discord_key TEXT, discord_message_id TEXT, created_at INTEGER, updated_at INTEGER)`,
    `CREATE INDEX IF NOT EXISTS idx_posts_kind ON posts(kind, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_bookings_event ON bookings(event_id)`,
  ];
  await env.DB.batch(stmts.map(s => env.DB.prepare(s)));
  // Régi adatbázisok kiegészítése (ha már létezik az oszlop, hibát dob – azt elnyeljük)
  for (const sql of [
    'ALTER TABLE users ADD COLUMN is_supervisor INTEGER DEFAULT 0',
    'ALTER TABLE users ADD COLUMN is_worker INTEGER DEFAULT 0',
    'ALTER TABLE users ADD COLUMN avatar TEXT',
    'ALTER TABLE users ADD COLUMN last_login INTEGER',
    'ALTER TABLE events ADD COLUMN creator_name TEXT',
    'ALTER TABLE events ADD COLUMN discord_message_id TEXT',
    'ALTER TABLE events ADD COLUMN discord_webhook_type TEXT',
    'ALTER TABLE events ADD COLUMN opts TEXT',
  ]) { try { await env.DB.prepare(sql).run(); } catch {} }
  dbReady = true;
}

const one = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();
const all = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
const run = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run();

// ======================================================================
//  Hitelesítés
// ======================================================================
async function getUser(req, env) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const p = await verifyToken(token, env.JWT_SECRET);
  if (!p) return null;
  // A jogosultságokat mindig az adatbázisból olvassuk, így azonnal érvényesek.
  const row = await one(env, 'SELECT * FROM users WHERE id=?1', p.id);
  if (!row) return null;
  const isAdmin = row.is_admin === 1;
  const isSupervisor = row.is_supervisor === 1;
  return {
    id: row.id,
    username: row.discord_username,
    avatar: row.avatar || p.avatar || null,
    email: row.email,
    isAdmin,
    isSupervisor,
    isWorker: row.is_worker === 1 || isAdmin || isSupervisor,
    isStaff: isAdmin || isSupervisor,
  };
}

async function requireUser(req, env) {
  const u = await getUser(req, env);
  if (!u) fail(401, 'Jelentkezz be újra!');
  return u;
}
async function requireWorker(req, env) {
  const u = await requireUser(req, env);
  if (!u.isWorker) fail(403, 'Ez csak dolgozóknak érhető el.');
  return u;
}
async function requireStaff(req, env) {
  const u = await requireUser(req, env);
  if (!u.isStaff) fail(403, 'Ehhez vezetői jogosultság kell.');
  return u;
}

function safeNext(next) {
  // csak relatív, az oldalon belüli útvonal engedélyezett
  if (!next || typeof next !== 'string') return '/';
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  return next.slice(0, 300);
}

function cookie(req, name) {
  const m = (req.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

// GET /login?next=/foglalas.html?event=…
async function handleLogin(req, env) {
  const url = new URL(req.url);
  const state = uuid();
  const next = safeNext(url.searchParams.get('next'));
  const redirect = `${url.origin}/callback`;
  const auth = new URL('https://discord.com/oauth2/authorize');
  auth.searchParams.set('client_id', env.DISCORD_CLIENT_ID);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('redirect_uri', redirect);
  auth.searchParams.set('scope', 'identify email');
  auth.searchParams.set('state', state);
  auth.searchParams.set('prompt', 'none');
  const cookieVal = encodeURIComponent(JSON.stringify({ state, next }));
  return new Response(null, {
    status: 302,
    headers: {
      Location: auth.toString(),
      'Set-Cookie': `mk_oauth=${cookieVal}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
    },
  });
}

// GET /callback?code=…&state=…
async function handleCallback(req, env, ctx) {
  const url = new URL(req.url);
  const site = siteUrl(env);
  const back = (next, param) => {
    // ha a visszatérési címben már van #, a paramétert & jellel fűzzük hozzá
    const loc = `${site}${next}${next.includes('#') ? '&' : '#'}${param}`;
    const r = new Response(null, { status: 302, headers: { Location: loc } });
    r.headers.append('Set-Cookie', 'mk_oauth=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax');
    return r;
  };

  let saved = {};
  try { saved = JSON.parse(cookie(req, 'mk_oauth') || '{}'); } catch {}
  const next = safeNext(saved.next);
  if (url.searchParams.get('error')) return back(next, 'login_error=megszakitva');
  const code = url.searchParams.get('code');
  if (!code || !saved.state || saved.state !== url.searchParams.get('state')) return back('/', 'login_error=lejart');

  const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: 'authorization_code',
      code,
      redirect_uri: `${url.origin}/callback`,
    }),
  });
  if (!tokenRes.ok) return back(next, 'login_error=discord');
  const { access_token } = await tokenRes.json();
  const userRes = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${access_token}` } });
  if (!userRes.ok) return back(next, 'login_error=discord');
  const d = await userRes.json();

  const admins = (env.ADMINS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  const isAdmin = admins.includes(String(d.username).toLowerCase()) ? 1 : 0;
  const now = Date.now();
  await run(env,
    `INSERT INTO users (id, discord_id, discord_username, email, avatar, is_admin, created_at, last_login)
     VALUES (?1,?1,?2,?3,?4,?5,?6,?6)
     ON CONFLICT(discord_id) DO UPDATE SET discord_username=excluded.discord_username, email=excluded.email,
       avatar=excluded.avatar, last_login=excluded.last_login,
       is_admin=CASE WHEN excluded.is_admin=1 THEN 1 ELSE users.is_admin END`,
    d.id, d.username, d.email || null, d.avatar || null, isAdmin, now);

  const ip = req.headers.get('CF-Connecting-IP') || 'ismeretlen';
  await run(env, 'INSERT INTO logs (user_id, action, ip, user_agent, created_at) VALUES (?1,?2,?3,?4,?5)',
    d.id, 'discord_login', ip, req.headers.get('User-Agent') || '', now);
  logToDiscord(ctx, env, '🔑 Belépés', `**${d.username}** bejelentkezett.`, 0x5865f2);

  const token = await signToken({ id: d.id, username: d.username, avatar: d.avatar || null, exp: now + 7 * 864e5 }, env.JWT_SECRET);
  return back(next, `token=${token}`);
}

async function handleMe(req, env) {
  return await requireUser(req, env);
}

// ======================================================================
//  Meta – a weboldal ebből rajzolja ki az űrlapokat
// ======================================================================
function handleMeta() {
  const kinds = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, {
    label: v.label, icon: v.icon, group: v.group, post: v.post, view: v.view,
    status: !!v.status, image: !!v.image, confirm: v.confirm || null, fields: v.fields,
  }]));
  const eventTypes = Object.fromEntries(Object.entries(EVENT_TYPES).map(([k, v]) => [k, { label: v.label, color: v.color, img: v.img, head: EVENT_HEAD[k] }]));
  for (const [k, v] of Object.entries(KINDS)) kinds[k].color = v.color;
  return { kinds, eventTypes, banners: BANNERS, brand: BRAND };
}

// ======================================================================
//  Bejegyzések (naplók, kérelmek, hírek, ötletek)
// ======================================================================
const STATUS_LABEL = { pending: '⏳ Függőben', approved: '✅ Elfogadva', rejected: '❌ Elutasítva' };

function postTitle(kindDef, data, title) {
  if (title) return title;
  if (!kindDef.titleTpl) return kindDef.label;
  return kindDef.titleTpl.replace(/\{(\w+)\}/g, (_, k) => {
    const v = data[k];
    if (!v) return '—';
    return /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.replace('T', ' ') : v;
  });
}

// ── Discord-megjelenés beállításai (bejelentés, hír, utasítás, esemény) ──
const BANNERS = ['utlezaras', 'ejszakai-muszak', 'eligazitas', 'forgalomtereles', 'utellenorzes'];
const HIDE_FLAGS = ['hideAuthor', 'hideTime', 'hideTimes', 'hideRelative', 'hideSlots', 'hideHost', 'hideButton', 'hideBody'];

function cleanOpts(o) {
  if (!o || typeof o !== 'object') return {};
  const out = {};
  const hex = String(o.color || '').replace('#', '');
  if (/^[0-9a-f]{6}$/i.test(hex)) out.color = parseInt(hex, 16);
  if (o.image === 'none' || o.image === 'default' || o.image === 'upload' || BANNERS.includes(o.image)) out.image = o.image;
  if (o.image === 'url') {
    if (!/^https:\/\/[^\s"<>]+$/i.test(o.imageUrl || '')) fail(400, 'A kép linkje https://-sel kezdődő cím legyen.');
    out.image = 'url'; out.imageUrl = clip(o.imageUrl, 500);
  }
  if (o.ping === 'everyone' || o.ping === 'here') out.ping = o.ping;
  if (Array.isArray(o.fields)) {
    out.fields = o.fields.slice(0, 10)
      .map(f => ({ name: clip(f?.name, 256), value: clip(f?.value, 1024), inline: !!f?.inline }))
      .filter(f => f.name && f.value);
    if (!out.fields.length) delete out.fields;
  }
  if (o.button?.label || o.button?.url) {
    if (!/^https?:\/\/[^\s"<>]+$/i.test(o.button.url || '')) fail(400, 'A gomb linkje http(s)://-sel kezdődő cím legyen.');
    if (!String(o.button.label || '').trim()) fail(400, 'Adj feliratot a gombnak.');
    out.button = { label: clip(o.button.label, 80), url: clip(o.button.url, 500) };
  }
  if (o.location) out.location = clip(o.location, 200);
  if (o.authorText) out.authorText = clip(o.authorText, 120);
  for (const k of HIDE_FLAGS) if (o[k]) out[k] = true;
  return out;
}

const parseOpts = raw => { try { return typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {}); } catch { return {}; } };

function imageFor(env, opts, fallbackBanner, fileName) {
  const site = siteUrl(env);
  if (opts.image === 'none') return undefined;
  if (opts.image === 'url') return { url: opts.imageUrl };
  if (BANNERS.includes(opts.image)) return { url: `${site}/assets/img/${opts.image}.jpg` };
  if (fileName) return { url: `attachment://${fileName}` };
  if (fallbackBanner) return { url: `${site}/assets/img/${fallbackBanner}` };
  return undefined;
}

const STATUS_DOT = { pending: '🟡 Függőben', approved: '🟢 Elfogadva', rejected: '🔴 Elutasítva' };

function postEmbed(env, kindDef, post, extra = {}) {
  const data = typeof post.data === 'string' ? JSON.parse(post.data || '{}') : (post.data || {});
  const fields = [];
  for (const f of kindDef.fields) {
    if (f.k === 'title' || f.k === 'body') continue;
    const v = data[f.k];
    if (v === undefined || v === '') continue;
    let val = String(v);
    if (f.type === 'datetime') val = val.replace('T', ' ');
    if (f.type === 'date') val = val.replace(/-/g, '. ') + '.';
    if (f.k === 'liter') val += ' L';
    if (f.k === 'osszeg') val = Number(v).toLocaleString('hu-HU') + ' Ft';
    if (f.k === 'rendszam') val = '`' + val.toUpperCase() + '`';
    fields.push({ name: f.label, value: clip(val, 1024), inline: f.type !== 'textarea' });
  }
  if (kindDef.status) {
    fields.push({ name: 'Állapot', value: STATUS_DOT[post.status] || post.status, inline: true });
    if (post.decided_by) fields.push({ name: 'Elbírálta', value: post.decided_by, inline: true });
    if (post.status_note) fields.push({ name: 'Indoklás', value: '> ' + clip(post.status_note, 1000).replace(/\n/g, '\n> '), inline: false });
  }
  const bodyLabel = kindDef.fields.find(f => f.k === 'body')?.label;
  const o = parseOpts(data._opts);
  if (o.location) fields.unshift({ name: '📍 Helyszín', value: o.location, inline: true });
  if (o.fields) fields.push(...o.fields);
  const color = post.status === 'approved' ? 0x22c55e : post.status === 'rejected' ? 0xdc2626 : (o.color ?? kindDef.color);
  const panelUrl = `${siteUrl(env)}/dolgozo.html#${post.kind}`;
  const embed = {
    author: { name: o.authorText || `${kindDef.icon}  ${kindDef.label}`, url: panelUrl, icon_url: logoUrl(env) },
    title: clip(post.title, 256),
    url: panelUrl,
    color,
    fields: fields.slice(0, 25),
    footer: o.hideAuthor ? brandFooter(env) : { text: post.username || 'Ismeretlen', icon_url: avatarUrl(data._uid, data._av) || logoUrl(env) },
    ...extra,
  };
  if (!o.hideTime) embed.timestamp = new Date(post.created_at).toISOString();
  if (post.body && !o.hideBody) {
    embed.description = clip(kindDef.group === 'feed' ? post.body : `**${bodyLabel}**\n${post.body}`, 4000);
  }
  const img = imageFor(env, o, null, data._file);
  if (img) embed.image = img;
  return embed;
}

function canView(user, kindDef, post) {
  if (user.isStaff) return true;
  if (kindDef.view === 'all') return true;
  return post.user_id === user.id;
}

const postButtons = post => {
  const o = parseOpts(JSON.parse(post.data || '{}')._opts);
  return o.button ? [{ label: o.button.label, url: o.button.url }] : [];
};

async function imageSig(env, id) {
  return (await hmac(env.JWT_SECRET, `img:${id}`)).slice(0, 24);
}

async function serializePost(env, origin, p) {
  const out = { ...p, data: JSON.parse(p.data || '{}') };
  out.opts = parseOpts(out.data._opts);
  delete out.data._file; delete out.data._uid; delete out.data._av; delete out.data._opts;
  delete out.discord_message_id;
  delete out.discord_key;
  if (p.has_image) out.image_url = `${origin}/posts/image?id=${p.id}&sig=${await imageSig(env, p.id)}`;
  return out;
}

// GET /posts?kind=…&mine=1&status=pending&limit=50&before=<ms>
async function handleListPosts(req, env) {
  const user = await requireWorker(req, env);
  const url = new URL(req.url);
  const kind = url.searchParams.get('kind');
  const mine = url.searchParams.get('mine') === '1';
  const status = url.searchParams.get('status');
  const limit = Math.min(100, Number(url.searchParams.get('limit')) || 50);
  const before = Number(url.searchParams.get('before')) || Date.now() + 1;

  const where = ['created_at < ?1'];
  const args = [before];
  if (kind) {
    if (!KINDS[kind]) fail(400, 'Ismeretlen típus');
    where.push(`kind = ?${args.push(kind)}`);
  }
  if (status) where.push(`status = ?${args.push(status)}`);
  if (mine) where.push(`user_id = ?${args.push(user.id)}`);
  else if (!user.isStaff) {
    // nem vezető: a "saját" típusokból csak a sajátját látja
    const openKinds = Object.entries(KINDS).filter(([, d]) => d.view === 'all').map(([k]) => `'${k}'`).join(',');
    where.push(`(kind IN (${openKinds}) OR user_id = ?${args.push(user.id)})`);
  }
  const rows = await all(env, `SELECT * FROM posts WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ${limit}`, ...args);
  const origin = url.origin;
  return Promise.all(rows.map(r => serializePost(env, origin, r)));
}

// POST /posts  (JSON vagy multipart: kind, fields(JSON), file)
async function handleCreatePost(req, env, ctx) {
  const user = await requireWorker(req, env);
  let kind, fields, rawOpts, file = null;
  const ct = req.headers.get('Content-Type') || '';
  if (ct.includes('multipart/form-data')) {
    const form = await req.formData();
    kind = form.get('kind');
    try { fields = JSON.parse(form.get('fields') || '{}'); rawOpts = JSON.parse(form.get('opts') || 'null'); } catch { fail(400, 'Hibás adatok'); }
    const f = form.get('file');
    if (f && typeof f === 'object' && f.size > 0) file = f;
  } else {
    ({ kind, fields = {}, opts: rawOpts } = await req.json());
  }
  const def = KINDS[kind];
  if (!def) fail(400, 'Ismeretlen típus');
  if (def.post === 'staff' && !user.isStaff) fail(403, 'Ezt csak a vezetőség teheti közzé.');

  // Validálás a mezőleírás alapján
  const data = {};
  let title = '', body = '';
  for (const f of def.fields) {
    let v = fields[f.k];
    v = v === undefined || v === null ? '' : String(v).trim();
    if (f.req && !v) fail(400, `Hiányzó mező: ${f.label}`);
    if (!v) continue;
    if (f.type === 'number' && !Number.isFinite(Number(v))) fail(400, `${f.label}: számot adj meg`);
    if (f.type === 'select' && !f.options.includes(v)) fail(400, `${f.label}: érvénytelen választás`);
    if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail(400, `${f.label}: érvénytelen dátum`);
    if (f.type === 'datetime' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) fail(400, `${f.label}: érvénytelen időpont`);
    if (f.k === 'title') title = clip(v, 200);
    else if (f.k === 'body') body = clip(v, 3500);
    else data[f.k] = clip(v, f.type === 'textarea' ? 1000 : 120);
  }
  if (def.range) {
    const [a, b] = def.range;
    if (data[a] && data[b] && data[b] < data[a]) fail(400, 'A vége nem lehet korábban, mint a kezdete.');
  }

  data._uid = user.id;
  if (user.avatar) data._av = user.avatar;
  // Megjelenési beállítások csak a vezetőség hírfolyam-bejegyzéseinél
  const opts = def.group === 'feed' && user.isStaff ? cleanOpts(rawOpts) : {};
  if (Object.keys(opts).length) data._opts = opts;
  let upload = null;
  if (file) {
    if (!def.image) fail(400, 'Ehhez nem csatolható kép.');
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) fail(400, 'Csak kép tölthető fel (jpg, png, gif, webp).');
    if (file.size > 8 * 1024 * 1024) fail(400, 'A kép legfeljebb 8 MB lehet.');
    const ext = file.type.split('/')[1].replace('jpeg', 'jpg');
    upload = { name: `mk_${Date.now()}.${ext}`, blob: new Blob([await file.arrayBuffer()], { type: file.type }) };
    data._file = upload.name;
  }

  const now = Date.now();
  const post = {
    id: uuid(), kind, user_id: user.id, username: user.username,
    title: postTitle(def, data, title), body, data: JSON.stringify(data),
    status: def.status ? 'pending' : null, has_image: upload ? 1 : 0, created_at: now,
  };
  const embed = postEmbed(env, def, post);
  const wantFile = upload && (!opts.image || opts.image === 'upload' || opts.image === 'default');
  const sent = await whSend(env, def.wh, embed, wantFile ? upload : null, postButtons(post), opts.ping);
  if (upload && !wantFile) { delete data._file; post.has_image = 0; post.data = JSON.stringify(data); }

  await run(env,
    `INSERT INTO posts (id, kind, user_id, username, title, body, data, status, has_image, discord_key, discord_message_id, created_at, updated_at)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?12)`,
    post.id, kind, user.id, user.username, post.title, body, post.data, post.status, post.has_image,
    sent?.key || null, sent?.messageId || null, now);

  return { ok: true, id: post.id, discord: !!sent };
}

async function loadPost(env, id) {
  const p = await one(env, 'SELECT * FROM posts WHERE id=?1', id);
  if (!p) fail(404, 'A bejegyzés nem található.');
  return p;
}

// POST /posts/update {id, fields}
async function handleUpdatePost(req, env) {
  const user = await requireWorker(req, env);
  const { id, fields = {}, opts: rawOpts } = await req.json();
  const p = await loadPost(env, id);
  const def = KINDS[p.kind];
  const own = p.user_id === user.id;
  if (!user.isStaff && !own) fail(403, 'Csak a saját bejegyzésedet szerkesztheted.');
  if (def.status && p.status !== 'pending' && !user.isAdmin) fail(400, 'Elbírált kérelem már nem szerkeszthető.');
  const title = fields.title !== undefined ? clip(fields.title, 200) : p.title;
  const body = fields.body !== undefined ? clip(fields.body, 3500) : p.body;
  if (!title) fail(400, 'A cím nem lehet üres.');
  const data = JSON.parse(p.data || '{}');
  const editOpts = rawOpts !== undefined && def.group === 'feed' && user.isStaff;
  let dropFiles = false, hasImage = p.has_image;
  if (editOpts) {
    const o = cleanOpts(rawOpts);
    // ha a feltöltött kép helyett mást (vagy semmit) választanak, a fájlt levesszük az üzenetről
    if (data._file && o.image && o.image !== 'upload' && o.image !== 'default') { dropFiles = true; delete data._file; hasImage = 0; }
    if (Object.keys(o).length) data._opts = o; else delete data._opts;
  }
  const now = Date.now();
  await run(env, 'UPDATE posts SET title=?1, body=?2, data=?3, has_image=?4, updated_at=?5 WHERE id=?6',
    title, body, JSON.stringify(data), hasImage, now, id);
  const upd = { ...p, title, body, data: JSON.stringify(data) };
  await whEdit(env, p.discord_key, p.discord_message_id, postEmbed(env, def, upd),
    editOpts ? { buttons: postButtons(upd), dropFiles } : {});
  return { ok: true, discord: !!p.discord_message_id };
}

// POST /posts/status {id, status: approved|rejected, note}
async function handlePostStatus(req, env, ctx) {
  const user = await requireStaff(req, env);
  const { id, status, note = '' } = await req.json();
  if (!['approved', 'rejected', 'pending'].includes(status)) fail(400, 'Érvénytelen állapot');
  const p = await loadPost(env, id);
  const def = KINDS[p.kind];
  if (!def.status) fail(400, 'Ennek a bejegyzésnek nincs jóváhagyása.');
  const now = Date.now();
  await run(env, 'UPDATE posts SET status=?1, status_note=?2, decided_by=?3, decided_at=?4, updated_at=?4 WHERE id=?5',
    status, clip(note, 1000), user.username, now, id);
  const upd = { ...p, status, status_note: clip(note, 1000), decided_by: user.username };
  await whEdit(env, p.discord_key, p.discord_message_id, postEmbed(env, def, upd));
  if (status !== 'pending') {
    const decisionEmbed = {
      title: clip(`${status === 'approved' ? '✅' : '❌'} ${def.label} – ${STATUS_LABEL[status]}`, 256),
      description: clip(`**${p.title}**\nBeküldő: **${p.username}**`, 4000),
      color: status === 'approved' ? 0x22c55e : 0xdc2626,
      fields: [{ name: 'Döntött', value: user.username, inline: true }, ...(note ? [{ name: 'Indoklás', value: clip(note, 1024) }] : [])],
      timestamp: new Date().toISOString(),
      footer: brandFooter(env),
    };
    ctx.waitUntil(whSend(env, def.decisionWh || 'log', decisionEmbed));
  }
  return { ok: true };
}

// POST /posts/delete {id}
async function handleDeletePost(req, env, ctx) {
  const user = await requireWorker(req, env);
  const { id } = await req.json();
  const p = await loadPost(env, id);
  const def = KINDS[p.kind];
  const own = p.user_id === user.id;
  const canDel = user.isAdmin || (user.isSupervisor && def.group !== 'kerelem') || (own && (!def.status || p.status === 'pending'));
  if (!canDel) fail(403, 'Ezt a bejegyzést nem törölheted.');
  await run(env, 'DELETE FROM posts WHERE id=?1', id);
  await whDelete(env, p.discord_key, p.discord_message_id);
  logToDiscord(ctx, env, '🗑️ Bejegyzés törölve', `**${user.username}** törölte: ${def.icon} **${p.title}** (szerző: ${p.username})`, 0x64748b);
  return { ok: true };
}

// GET /posts/image?id=…&sig=…  → átirányít a friss Discord CDN címre
async function handlePostImage(req, env) {
  const url = new URL(req.url);
  const id = url.searchParams.get('id') || '';
  if (url.searchParams.get('sig') !== await imageSig(env, id)) fail(403, 'Érvénytelen link');
  const p = await loadPost(env, id);
  const msg = await whGetMessage(env, p.discord_key, p.discord_message_id);
  const att = msg?.attachments?.[0]?.url || msg?.embeds?.[0]?.image?.url;
  if (!att) fail(404, 'A kép nem érhető el.');
  return new Response(null, { status: 302, headers: { Location: att, 'Cache-Control': 'private, max-age=3600' } });
}

// ======================================================================
//  Események (útinfo, toborzás, oktatás) és jelentkezések
// ======================================================================
const EVENT_HEAD = { lezaras: '🚧  Útinfo – lezárás', toborzas: '📣  Toborzás', foglalas: '🎓  Oktatás' };

function eventMainLink(env, ev) {
  const site = siteUrl(env);
  return ev.type === 'lezaras' ? `${site}/#utinfo` : `${site}/foglalas.html?event=${ev.id}`;
}

function eventLinks(env, ev) {
  const o = parseOpts(ev.opts);
  const out = [];
  if (!o.hideButton) out.push(ev.type === 'lezaras'
    ? { label: 'Útinfo a weboldalon', url: eventMainLink(env, ev), emoji: '🗺️' }
    : { label: 'Jelentkezem', url: eventMainLink(env, ev), emoji: '✅' });
  if (o.button) out.push({ label: o.button.label, url: o.button.url });
  return out;
}

function eventEmbed(env, ev, booked) {
  const t = EVENT_TYPES[ev.type] || EVENT_TYPES.lezaras;
  const o = parseOpts(ev.opts);
  const link = eventMainLink(env, ev);
  const fields = [];
  if (o.location) fields.push({ name: '📍 Helyszín', value: o.location, inline: false });
  if (!o.hideTimes) {
    const tv = ms => o.hideRelative ? dts(ms, 'F') : `${dts(ms, 'F')}\n${dts(ms, 'R')}`;
    fields.push(
      { name: ev.type === 'lezaras' ? '⏰ Lezárás kezdete' : '⏰ Kezdés', value: tv(ev.start_time), inline: true },
      { name: ev.type === 'lezaras' ? '🏁 Feloldás' : '🏁 Vége', value: tv(ev.end_time), inline: true },
    );
  }
  if (ev.type !== 'lezaras' && !o.hideHost) {
    fields.push({ name: ev.type === 'foglalas' ? '👤 Oktató' : '👤 Szervező', value: ev.creator_name || '—', inline: true });
  }
  if (ev.type !== 'lezaras' && !o.hideSlots) {
    const full = ev.max_slots > 0 && booked >= ev.max_slots;
    fields.push({
      name: '👥 Létszám',
      value: ev.max_slots > 0
        ? `${bar(booked, ev.max_slots)}  **${booked} / ${ev.max_slots}** fő${full ? '  ·  🔴 betelt' : ''}`
        : `**${booked}** jelentkező  ·  korlátlan`,
      inline: false,
    });
  }
  if (o.fields) fields.push(...o.fields);
  const embed = {
    author: { name: o.authorText || EVENT_HEAD[ev.type] || '📌  Esemény', url: link, icon_url: logoUrl(env) },
    title: clip(ev.title, 256),
    url: link,
    description: ev.description && !o.hideBody ? clip(ev.description, 4000) : undefined,
    color: o.color ?? t.color,
    fields: fields.slice(0, 25),
    footer: o.hideAuthor ? brandFooter(env) : brandFooter(env, `meghirdette: ${ev.creator_name || '—'}`),
  };
  if (!o.hideTime) embed.timestamp = new Date().toISOString();
  const img = imageFor(env, o, t.img);
  if (img) embed.image = img;
  return embed;
}

async function bookedCount(env, eventId) {
  return (await one(env, 'SELECT COUNT(*) AS c FROM bookings WHERE event_id=?1', eventId))?.c || 0;
}

async function refreshEventEmbed(env, ev, withButtons) {
  await whEdit(env, ev.discord_webhook_type, ev.discord_message_id, eventEmbed(env, ev, await bookedCount(env, ev.id)),
    withButtons ? { buttons: eventLinks(env, ev) } : {});
}

// GET /events?from=<ms>  (nyilvános)
async function handleGetEvents(req, env) {
  const url = new URL(req.url);
  const from = Number(url.searchParams.get('from')) || 0;
  const user = await getUser(req, env);
  const rows = await all(env,
    `SELECT e.id, e.title, e.description, e.type, e.start_time, e.end_time, e.max_slots, e.creator_name, e.created_by, e.opts,
            (SELECT COUNT(*) FROM bookings b WHERE b.event_id = e.id) AS booked
     FROM events e WHERE e.end_time >= ?1 ORDER BY e.start_time ASC LIMIT 200`, from);
  if (user) {
    const mine = new Set((await all(env, 'SELECT event_id FROM bookings WHERE user_id=?1', user.id)).map(r => r.event_id));
    rows.forEach(r => { r.my_booking = mine.has(r.id); });
  }
  rows.forEach(r => { r.opts = parseOpts(r.opts); if (r.opts.location) r.location = r.opts.location; });
  return rows;
}

// GET /event?id=…
async function handleGetEvent(req, env) {
  const id = new URL(req.url).searchParams.get('id');
  const ev = await one(env, 'SELECT id, title, description, type, start_time, end_time, max_slots, creator_name, created_by, opts FROM events WHERE id=?1', id);
  if (!ev) fail(404, 'Az esemény nem található.');
  ev.opts = parseOpts(ev.opts);
  if (ev.opts.location) ev.location = ev.opts.location;
  ev.booked = await bookedCount(env, id);
  const user = await getUser(req, env);
  if (user) ev.my_booking = !!(await one(env, 'SELECT id FROM bookings WHERE event_id=?1 AND user_id=?2', id, user.id));
  if (user?.isStaff) ev.attendees = await all(env, 'SELECT username, created_at FROM bookings WHERE event_id=?1 ORDER BY created_at', id);
  return ev;
}

function parseEventInput(b, partial = false) {
  const out = {};
  if (!partial || b.title !== undefined) { out.title = clip(b.title, 150); if (!out.title) fail(400, 'Adj címet az eseménynek.'); }
  if (b.description !== undefined || !partial) out.description = clip(b.description || '', 3000);
  for (const k of ['start_time', 'end_time']) {
    if (b[k] === undefined && partial) continue;
    const v = Number(b[k]);
    if (!Number.isFinite(v) || v <= 0) fail(400, 'Érvénytelen időpont.');
    out[k] = v;
  }
  if (b.max_slots !== undefined || !partial) out.max_slots = Math.max(0, Math.min(1000, Number(b.max_slots) || 0));
  return out;
}

async function handleCreateEvent(req, env, ctx) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  if (!EVENT_TYPES[b.type]) fail(400, 'Ismeretlen eseménytípus.');
  if (user.isSupervisor && !user.isAdmin && b.type !== 'foglalas') fail(403, 'Supervisorként csak oktatást hirdethetsz.');
  const e = parseEventInput(b);
  if (e.end_time <= e.start_time) fail(400, 'A vége legyen később, mint a kezdés.');
  const opts = cleanOpts(b.opts);
  if (opts.image === 'upload') delete opts.image;
  const ev = { id: uuid(), type: b.type, ...e, created_by: user.id, creator_name: user.username, opts: JSON.stringify(opts) };
  const sent = await whSend(env, EVENT_TYPES[b.type].wh, eventEmbed(env, ev, 0), null, eventLinks(env, ev), opts.ping);
  await run(env,
    `INSERT INTO events (id, title, description, type, start_time, end_time, max_slots, created_by, creator_name, discord_message_id, discord_webhook_type, created_at, opts)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)`,
    ev.id, ev.title, ev.description, ev.type, ev.start_time, ev.end_time, ev.max_slots, user.id, user.username,
    sent?.messageId || null, sent?.key || null, Date.now(), ev.opts);
  logToDiscord(ctx, env, '📝 Új esemény', `**${user.username}** meghirdette: **${ev.title}** (${EVENT_TYPES[ev.type].label})`);
  return { ok: true, id: ev.id, discord: !!sent };
}

async function loadOwnEvent(env, user, id) {
  const ev = await one(env, 'SELECT * FROM events WHERE id=?1', id);
  if (!ev) fail(404, 'Az esemény nem található.');
  if (!user.isAdmin && ev.created_by !== user.id) fail(403, 'Csak a saját eseményedet módosíthatod.');
  return ev;
}

async function handleUpdateEvent(req, env, ctx) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  const ev = await loadOwnEvent(env, user, b.event_id || b.id);
  const upd = { ...ev, ...parseEventInput(b, true) };
  if (upd.end_time <= upd.start_time) fail(400, 'A vége legyen később, mint a kezdés.');
  if (b.opts !== undefined) { const o = cleanOpts(b.opts); if (o.image === 'upload') delete o.image; upd.opts = JSON.stringify(o); }
  await run(env, 'UPDATE events SET title=?1, description=?2, start_time=?3, end_time=?4, max_slots=?5, opts=?6 WHERE id=?7',
    upd.title, upd.description, upd.start_time, upd.end_time, upd.max_slots, upd.opts || null, ev.id);
  await refreshEventEmbed(env, upd, b.opts !== undefined);
  logToDiscord(ctx, env, '✏️ Esemény szerkesztve', `**${user.username}** módosította: **${upd.title}**`);
  return { ok: true };
}

async function handleDeleteEvent(req, env, ctx) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  const ev = await loadOwnEvent(env, user, b.event_id || b.id);
  await whDelete(env, ev.discord_webhook_type, ev.discord_message_id);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM bookings WHERE event_id=?1').bind(ev.id),
    env.DB.prepare('DELETE FROM events WHERE id=?1').bind(ev.id),
  ]);
  logToDiscord(ctx, env, '🗑️ Esemény törölve', `**${user.username}** törölte: **${ev.title}**`, 0xe74c3c);
  return { ok: true };
}

async function handleBook(req, env, ctx) {
  const user = await requireUser(req, env);
  const { event_id } = await req.json();
  const ev = await one(env, 'SELECT * FROM events WHERE id=?1', event_id);
  if (!ev) fail(404, 'Az esemény nem található.');
  if (ev.type === 'lezaras') fail(400, 'Útinfóra nem lehet jelentkezni.');
  if (ev.end_time < Date.now()) fail(400, 'Ez az esemény már lezajlott.');
  if (await one(env, 'SELECT id FROM bookings WHERE event_id=?1 AND user_id=?2', event_id, user.id)) fail(409, 'Már jelentkeztél erre az eseményre.');
  const count = await bookedCount(env, event_id);
  if (ev.max_slots > 0 && count >= ev.max_slots) fail(409, 'Sajnos betelt, nincs több szabad hely.');
  await run(env, 'INSERT INTO bookings (event_id, user_id, email, username, created_at) VALUES (?1,?2,?3,?4,?5)',
    event_id, user.id, user.email || '', user.username, Date.now());
  ctx.waitUntil(refreshEventEmbed(env, ev));
  logToDiscord(ctx, env, '✅ Új jelentkezés', `**${user.username}** jelentkezett: **${ev.title}** (${dts(ev.start_time)})`, 0x22c55e);
  return { ok: true, booked: count + 1 };
}

async function handleUnbook(req, env, ctx) {
  const user = await requireUser(req, env);
  const { event_id } = await req.json();
  const ev = await one(env, 'SELECT * FROM events WHERE id=?1', event_id);
  if (!ev) fail(404, 'Az esemény nem található.');
  const r = await run(env, 'DELETE FROM bookings WHERE event_id=?1 AND user_id=?2', event_id, user.id);
  if (!r.meta?.changes) fail(404, 'Nem voltál jelentkezve.');
  ctx.waitUntil(refreshEventEmbed(env, ev));
  logToDiscord(ctx, env, '↩️ Jelentkezés visszavonva', `**${user.username}** lemondta: **${ev.title}**`, 0x64748b);
  return { ok: true };
}

// ======================================================================
//  Felhasználók és szerepkörök
// ======================================================================
async function handleUsers(req, env) {
  await requireStaff(req, env);
  return all(env, `SELECT id, discord_username, avatar, is_admin, is_supervisor, is_worker, created_at, last_login
                   FROM users ORDER BY is_admin DESC, is_supervisor DESC, is_worker DESC, discord_username COLLATE NOCASE`);
}

// POST /admin/role {user_id, role: 'none'|'worker'|'supervisor'}
async function handleSetRole(req, env, ctx) {
  const user = await requireStaff(req, env);
  const { user_id, role } = await req.json();
  if (!['none', 'worker', 'supervisor'].includes(role)) fail(400, 'Érvénytelen szerepkör');
  const target = await one(env, 'SELECT * FROM users WHERE id=?1', user_id);
  if (!target) fail(404, 'A felhasználó nem található.');
  if (target.is_admin) fail(403, 'Admin jogai nem módosíthatók.');
  if (!user.isAdmin && (role === 'supervisor' || target.is_supervisor)) fail(403, 'Supervisort csak admin nevezhet ki vagy fokozhat le.');
  await run(env, 'UPDATE users SET is_supervisor=?1, is_worker=?2 WHERE id=?3',
    role === 'supervisor' ? 1 : 0, role === 'none' ? 0 : 1, user_id);
  const label = { none: 'Vendég', worker: '👷 Dolgozó', supervisor: '⭐ Supervisor' }[role];
  logToDiscord(ctx, env, '🛡️ Szerepkör módosítva', `**${user.username}** → **${target.discord_username}**: ${label}`, 0x93c5fd);
  return { ok: true };
}

// Régi végpontok kompatibilitás miatt
async function handleSetSupervisorLegacy(req, env, ctx) {
  const b = await req.clone().json();
  return handleSetRole(new Request(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify({ user_id: b.user_id, role: b.value ? 'supervisor' : 'worker' }) }), env, ctx);
}
async function handleSetWorkerLegacy(req, env, ctx) {
  const b = await req.clone().json();
  return handleSetRole(new Request(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify({ user_id: b.user_id, role: b.value ? 'worker' : 'none' }) }), env, ctx);
}

// ======================================================================
//  Ticketek (segítségkérés)
// ======================================================================
async function handleTicketCreate(req, env, ctx) {
  const user = await requireUser(req, env);
  const { subject, first_message } = await req.json();
  const subj = clip(subject || 'Segítségkérés', 120);
  const first = clip(first_message || '', 1000);
  if (!first) fail(400, 'Írd le röviden, miben segíthetünk.');
  const id = uuid();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO tickets (id, user_id, username, subject, status, opened_at, created_at) VALUES (?1,?2,?3,?4,'idle',?5,?5)`)
      .bind(id, user.id, user.username, subj, now),
    env.DB.prepare('INSERT INTO ticket_messages (ticket_id, user_id, username, message, is_staff, created_at) VALUES (?1,?2,?3,?4,0,?5)')
      .bind(id, user.id, user.username, first, now),
  ]);
  ctx.waitUntil(whSend(env, 'tickets', {
    title: clip(`🎫 Új ticket: ${subj}`, 256), description: clip(first, 4000), color: 0xf59e0b,
    author: { name: user.username }, url: `${siteUrl(env)}/chat.html#ticket=${id}`,
    footer: brandFooter(env, `ticket #${id.slice(0, 8)}`), timestamp: new Date().toISOString(),
  }));
  return { ok: true, id };
}

async function handleTicketList(req, env) {
  const user = await requireUser(req, env);
  const base = `SELECT t.*, (SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id=t.id) AS msg_count,
                (SELECT MAX(created_at) FROM ticket_messages m WHERE m.ticket_id=t.id) AS last_at FROM tickets t`;
  return user.isStaff
    ? all(env, `${base} ORDER BY CASE t.status WHEN 'closed' THEN 1 ELSE 0 END, t.created_at DESC LIMIT 100`)
    : all(env, `${base} WHERE t.user_id=?1 ORDER BY t.created_at DESC`, user.id);
}

async function loadTicket(env, user, id) {
  const t = await one(env, 'SELECT * FROM tickets WHERE id=?1', id);
  if (!t) fail(404, 'A ticket nem található.');
  if (!user.isStaff && t.user_id !== user.id) fail(403, 'Nincs hozzáférésed.');
  return t;
}

async function handleTicketMessages(req, env) {
  const user = await requireUser(req, env);
  const t = await loadTicket(env, user, new URL(req.url).searchParams.get('id'));
  const messages = await all(env, 'SELECT * FROM ticket_messages WHERE ticket_id=?1 ORDER BY created_at ASC', t.id);
  return { ticket: t, messages };
}

async function handleTicketSend(req, env) {
  const user = await requireUser(req, env);
  const { ticket_id, message } = await req.json();
  const msg = clip(message, 1000);
  if (!msg) fail(400, 'Üres üzenet');
  const t = await loadTicket(env, user, ticket_id);
  if (t.status === 'closed') fail(400, 'A ticket már le van zárva.');
  await run(env, 'INSERT INTO ticket_messages (ticket_id, user_id, username, message, is_staff, created_at) VALUES (?1,?2,?3,?4,?5,?6)',
    t.id, user.id, user.username, msg, user.isStaff && t.user_id !== user.id ? 1 : 0, Date.now());
  return { ok: true };
}

async function handleTicketClaim(req, env) {
  const user = await requireStaff(req, env);
  const { ticket_id } = await req.json();
  const t = await loadTicket(env, user, ticket_id);
  if (t.claimed_by && t.claimed_by !== user.id && !user.isAdmin) fail(409, `Már ${t.claimed_by_name} kezeli.`);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(`UPDATE tickets SET status='open', claimed_by=?1, claimed_by_name=?2, claimed_at=?3 WHERE id=?4`).bind(user.id, user.username, now, t.id),
    env.DB.prepare('INSERT INTO ticket_messages (ticket_id, user_id, username, message, is_staff, created_at) VALUES (?1,?2,?3,?4,1,?5)')
      .bind(t.id, user.id, user.username, `👋 ${user.username} átvette a ticketet.`, now),
  ]);
  return { ok: true };
}

async function handleTicketUnclaim(req, env) {
  const user = await requireStaff(req, env);
  const { ticket_id } = await req.json();
  const t = await loadTicket(env, user, ticket_id);
  if (t.claimed_by !== user.id && !user.isAdmin) fail(403, 'Csak a saját ticketedet adhatod vissza.');
  await run(env, `UPDATE tickets SET status='idle', claimed_by=NULL, claimed_by_name=NULL, claimed_at=NULL WHERE id=?1`, t.id);
  return { ok: true };
}

async function handleTicketClose(req, env, ctx) {
  const user = await requireUser(req, env);
  const { ticket_id } = await req.json();
  const t = await loadTicket(env, user, ticket_id);
  if (!user.isStaff && t.user_id !== user.id) fail(403, 'Nincs jogosultságod.');
  if (t.status === 'closed') return { ok: true };
  const now = Date.now();
  await run(env, `UPDATE tickets SET status='closed', closed_at=?1 WHERE id=?2`, now, t.id);
  const msgs = await all(env, 'SELECT * FROM ticket_messages WHERE ticket_id=?1 ORDER BY created_at ASC', t.id);
  const transcript = msgs.map(m => `${dts(m.created_at, 't')} ${m.is_staff ? '🛡️' : '👤'} **${m.username}:** ${m.message}`).join('\n');
  ctx.waitUntil(whSend(env, 'tickets', {
    title: clip(`🔒 Ticket lezárva: ${t.subject}`, 256),
    description: clip(transcript || 'Nincs üzenet', 4000),
    color: 0x64748b,
    fields: [
      { name: 'Felhasználó', value: t.username, inline: true },
      { name: 'Kezelő', value: t.claimed_by_name || '—', inline: true },
      { name: 'Lezárta', value: user.username, inline: true },
      { name: 'Időtartam', value: `${Math.max(1, Math.round((now - t.opened_at) / 60000))} perc`, inline: true },
    ],
    footer: brandFooter(env, `ticket #${t.id.slice(0, 8)}`),
    timestamp: new Date().toISOString(),
  }));
  return { ok: true };
}

// ======================================================================
//  Projektek
// ======================================================================
async function handleGetProjects(req, env) {
  const user = await requireWorker(req, env);
  const rows = await all(env, `SELECT p.*, (SELECT COUNT(*) FROM projekt_tagok t WHERE t.project_id=p.id) AS member_count,
      (SELECT COUNT(*) FROM projekt_join_requests r WHERE r.project_id=p.id AND r.status='pending') AS pending_count
      FROM projektek p ORDER BY p.created_at DESC`);
  const joined = new Set((await all(env, 'SELECT project_id FROM projekt_tagok WHERE user_id=?1', user.id)).map(r => r.project_id));
  const pending = new Set((await all(env, `SELECT project_id FROM projekt_join_requests WHERE user_id=?1 AND status='pending'`, user.id)).map(r => r.project_id));
  return rows.map(p => ({
    ...p,
    joined: joined.has(p.id),
    pending: pending.has(p.id),
    can_manage: user.isAdmin || p.created_by === user.id,
    pending_count: user.isAdmin || p.created_by === user.id ? p.pending_count : undefined,
  }));
}

async function handleCreateProject(req, env, ctx) {
  const user = await requireStaff(req, env);
  const { name, description, deadline } = await req.json();
  const n = clip(name, 120);
  if (!n) fail(400, 'Adj nevet a projektnek.');
  const id = uuid();
  await run(env, 'INSERT INTO projektek (id, name, description, deadline, created_by, creator_name, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)',
    id, n, clip(description || '', 2000), deadline || null, user.id, user.username, Date.now());
  ctx.waitUntil(whSend(env, 'projektek', {
    title: clip(`📁 Új projekt: ${n}`, 256), description: clip(description || '', 4000), color: 0xef7a14,
    author: { name: user.username },
    fields: [{ name: 'Határidő', value: deadline || '—', inline: true }],
    url: `${siteUrl(env)}/dolgozo.html#projektek`, footer: brandFooter(env), timestamp: new Date().toISOString(),
  }));
  return { ok: true, id };
}

async function loadProject(env, id) {
  const p = await one(env, 'SELECT * FROM projektek WHERE id=?1', id);
  if (!p) fail(404, 'A projekt nem található.');
  return p;
}
const assertManager = (user, p) => { if (!user.isAdmin && p.created_by !== user.id) fail(403, 'Ezt csak a projekt vezetője teheti meg.'); };

async function handleJoinProject(req, env, ctx) {
  const user = await requireWorker(req, env);
  const { project_id } = await req.json();
  const p = await loadProject(env, project_id);
  if (await one(env, 'SELECT id FROM projekt_tagok WHERE project_id=?1 AND user_id=?2', p.id, user.id)) fail(409, 'Már tagja vagy.');
  if (await one(env, `SELECT id FROM projekt_join_requests WHERE project_id=?1 AND user_id=?2 AND status='pending'`, p.id, user.id)) fail(409, 'Már elküldted a kérelmet.');
  await run(env, `INSERT INTO projekt_join_requests (project_id, user_id, username, status, created_at) VALUES (?1,?2,?3,'pending',?4)`,
    p.id, user.id, user.username, Date.now());
  ctx.waitUntil(whSend(env, 'muszaki', {
    title: '📋 Csatlakozási kérelem', color: 0xf59e0b, description: `**${user.username}** csatlakozna ehhez: **${p.name}**`,
    footer: brandFooter(env), timestamp: new Date().toISOString(),
  }));
  return { ok: true, pending: true };
}

async function handleJoinRequests(req, env) {
  const user = await requireWorker(req, env);
  const p = await loadProject(env, new URL(req.url).searchParams.get('id'));
  assertManager(user, p);
  return all(env, `SELECT * FROM projekt_join_requests WHERE project_id=?1 AND status='pending' ORDER BY created_at`, p.id);
}

async function handleJoinDecision(req, env, ctx, accept) {
  const user = await requireWorker(req, env);
  const { request_id } = await req.json();
  const r = await one(env, 'SELECT * FROM projekt_join_requests WHERE id=?1', request_id);
  if (!r || r.status !== 'pending') fail(404, 'A kérelem nem található.');
  const p = await loadProject(env, r.project_id);
  assertManager(user, p);
  const stmts = [env.DB.prepare('UPDATE projekt_join_requests SET status=?1 WHERE id=?2').bind(accept ? 'accepted' : 'rejected', r.id)];
  if (accept) stmts.push(env.DB.prepare('INSERT INTO projekt_tagok (project_id, user_id, username, joined_at) VALUES (?1,?2,?3,?4)').bind(p.id, r.user_id, r.username, Date.now()));
  await env.DB.batch(stmts);
  ctx.waitUntil(whSend(env, 'muszaki', {
    title: accept ? '✅ Csatlakozás elfogadva' : '❌ Csatlakozás elutasítva', color: accept ? 0x22c55e : 0xdc2626,
    description: `**${r.username}** → **${p.name}**\nDöntött: ${user.username}`, footer: brandFooter(env), timestamp: new Date().toISOString(),
  }));
  return { ok: true };
}

async function handleMembers(req, env) {
  await requireWorker(req, env);
  const p = await loadProject(env, new URL(req.url).searchParams.get('id'));
  return all(env, 'SELECT user_id, username, joined_at FROM projekt_tagok WHERE project_id=?1 ORDER BY joined_at', p.id);
}

async function handleAddMember(req, env) {
  const user = await requireWorker(req, env);
  const { project_id, username } = await req.json();
  const p = await loadProject(env, project_id);
  assertManager(user, p);
  const target = await one(env, 'SELECT id, discord_username FROM users WHERE lower(discord_username)=lower(?1)', String(username || '').trim());
  if (!target) fail(404, 'Nincs ilyen felhasználó (előbb be kell lépnie az oldalra).');
  if (await one(env, 'SELECT id FROM projekt_tagok WHERE project_id=?1 AND user_id=?2', p.id, target.id)) fail(409, 'Már tag.');
  await run(env, 'INSERT INTO projekt_tagok (project_id, user_id, username, joined_at) VALUES (?1,?2,?3,?4)', p.id, target.id, target.discord_username, Date.now());
  return { ok: true };
}

async function handleKickMember(req, env) {
  const user = await requireWorker(req, env);
  const { project_id, user_id } = await req.json();
  const p = await loadProject(env, project_id);
  assertManager(user, p);
  await run(env, 'DELETE FROM projekt_tagok WHERE project_id=?1 AND user_id=?2', p.id, user_id);
  return { ok: true };
}

async function handleLeaveProject(req, env) {
  const user = await requireWorker(req, env);
  const { project_id } = await req.json();
  await run(env, 'DELETE FROM projekt_tagok WHERE project_id=?1 AND user_id=?2', project_id, user.id);
  return { ok: true };
}

async function handleDeleteProject(req, env, ctx) {
  const user = await requireWorker(req, env);
  const { project_id } = await req.json();
  const p = await loadProject(env, project_id);
  if (!user.isAdmin) fail(403, 'Projektet csak admin törölhet.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM projekt_tagok WHERE project_id=?1').bind(p.id),
    env.DB.prepare('DELETE FROM projekt_join_requests WHERE project_id=?1').bind(p.id),
    env.DB.prepare('DELETE FROM projektek WHERE id=?1').bind(p.id),
  ]);
  logToDiscord(ctx, env, '🗑️ Projekt törölve', `**${user.username}** törölte: **${p.name}**`, 0xe74c3c);
  return { ok: true };
}

// ======================================================================
//  Áttekintés (dashboard számlálók)
// ======================================================================
async function handleStats(req, env) {
  const user = await requireWorker(req, env);
  const now = Date.now();
  const out = {
    my_posts: (await one(env, 'SELECT COUNT(*) AS c FROM posts WHERE user_id=?1', user.id)).c,
    my_pending: (await one(env, `SELECT COUNT(*) AS c FROM posts WHERE user_id=?1 AND status='pending'`, user.id)).c,
    upcoming_events: (await one(env, 'SELECT COUNT(*) AS c FROM events WHERE end_time>=?1', now)).c,
    my_projects: (await one(env, 'SELECT COUNT(*) AS c FROM projekt_tagok WHERE user_id=?1', user.id)).c,
  };
  if (user.isStaff) {
    out.pending_requests = (await one(env, `SELECT COUNT(*) AS c FROM posts WHERE status='pending'`)).c;
    out.open_tickets = (await one(env, `SELECT COUNT(*) AS c FROM tickets WHERE status!='closed'`)).c;
    out.workers = (await one(env, 'SELECT COUNT(*) AS c FROM users WHERE is_worker=1 OR is_supervisor=1 OR is_admin=1')).c;
  }
  return out;
}

// ======================================================================
//  Útvonalak
// ======================================================================
const ROUTES = {
  'GET /': () => ({ ok: true, name: 'MK API', version: 2 }),
  'GET /health': (req, env) => ({ ok: true, discord: Object.keys(webhooks(env)) }),
  'GET /login': handleLogin,
  'GET /callback': handleCallback,
  'GET /me': handleMe,
  'GET /meta': handleMeta,
  'GET /stats': handleStats,

  'GET /posts': handleListPosts,
  'POST /posts': handleCreatePost,
  'POST /posts/update': handleUpdatePost,
  'POST /posts/status': handlePostStatus,
  'POST /posts/delete': handleDeletePost,
  'GET /posts/image': handlePostImage,

  'GET /events': handleGetEvents,
  'GET /event': handleGetEvent,
  'POST /event/create': handleCreateEvent,
  'POST /event/update': handleUpdateEvent,
  'POST /event/delete': handleDeleteEvent,
  'POST /event/book': handleBook,
  'POST /event/unbook': handleUnbook,

  'GET /admin/users': handleUsers,
  'POST /admin/role': handleSetRole,
  'POST /admin/set-supervisor': handleSetSupervisorLegacy,
  'POST /admin/set-worker': handleSetWorkerLegacy,

  'POST /ticket/create': handleTicketCreate,
  'GET /ticket/list': handleTicketList,
  'GET /ticket/messages': handleTicketMessages,
  'POST /ticket/send': handleTicketSend,
  'POST /ticket/claim': handleTicketClaim,
  'POST /ticket/unclaim': handleTicketUnclaim,
  'POST /ticket/close': handleTicketClose,

  'GET /projektek': handleGetProjects,
  'POST /projektek': handleCreateProject,
  'POST /projektek/join': handleJoinProject,
  'GET /projektek/join/pending': handleJoinRequests,
  'POST /projektek/join/accept': (r, e, c) => handleJoinDecision(r, e, c, true),
  'POST /projektek/join/reject': (r, e, c) => handleJoinDecision(r, e, c, false),
  'GET /projektek/tagok': handleMembers,
  'POST /projektek/tag/add': handleAddMember,
  'POST /projektek/tag/kick': handleKickMember,
  'POST /projektek/leave': handleLeaveProject,
  'POST /projektek/delete': handleDeleteProject,
};

export default {
  async fetch(request, env, ctx) {
    const headers = cors(env, request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const { pathname } = new URL(request.url);
    const handler = ROUTES[`${request.method} ${pathname.replace(/\/$/, '') || '/'}`];
    try {
      if (!handler) fail(404, 'Nincs ilyen végpont');
      await initDB(env);
      const result = await handler(request, env, ctx);
      if (result instanceof Response) {
        const r = new Response(result.body, result);
        for (const [k, v] of Object.entries(headers)) r.headers.set(k, v);
        return r;
      }
      return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(err);
      const body = { error: status === 500 ? 'Szerverhiba, próbáld újra.' : err.message };
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
    }
  },
};

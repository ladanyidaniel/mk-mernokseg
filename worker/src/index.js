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
    label: 'Tároló napló (régi)', icon: '🏪', group: 'archiv', wh: 'tarolo', color: 0x06b6d4, post: 'worker', view: 'own', image: true,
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
  szolgalat: { label: 'Szolgálat',       wh: 'szolgalat', color: 0x16a34a, img: 'utellenorzes.jpg' },
};

// Ha egy webhook-kulcs nincs megadva, ezekre esik vissza.
const WH_FALLBACK = { szolgalat: 'szolgalati', feladatok: 'projektek', szolgalatban: 'szolgalati', jarmuvek: 'log', lakossagi: 'log', oktatas: 'log', toborzas: 'utinfo', tickets: 'log', projektek: 'log', muszaki: 'projektek', eredmenyek: 'palyazatok' };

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
    `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`,
    `CREATE TABLE IF NOT EXISTS roster (discord_id TEXT PRIMARY KEY, discord_username TEXT, display_name TEXT, avatar TEXT, rp_name TEXT, callsign TEXT, position TEXT, note TEXT, extra TEXT, in_guild INTEGER DEFAULT 0, discord_roles TEXT, sort INTEGER, updated_at INTEGER, updated_by TEXT, position_role TEXT, quals TEXT)`,
    `CREATE TABLE IF NOT EXISTS inventory_items (id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT, unit TEXT, qty REAL DEFAULT 0, min_qty REAL DEFAULT 0, note TEXT, created_at INTEGER, updated_at INTEGER)`,
    `CREATE TABLE IF NOT EXISTS inventory_log (id INTEGER PRIMARY KEY AUTOINCREMENT, item_id TEXT, item_name TEXT, type TEXT, amount REAL, qty_after REAL, user_id TEXT, username TEXT, note TEXT, created_at INTEGER)`,
    `CREATE INDEX IF NOT EXISTS idx_invlog_item ON inventory_log(item_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS ber_futasok (id TEXT PRIMARY KEY, szam TEXT, datum_tol TEXT, datum_ig TEXT, allapot TEXT DEFAULT 'nyitott', osszesen INTEGER DEFAULT 0, letszam INTEGER DEFAULT 0, megjegyzes TEXT, beallitas TEXT, letrehozta TEXT, letrehozta_nev TEXT, letrehozva INTEGER, lezarva INTEGER)`,
    `CREATE TABLE IF NOT EXISTS ber_tetelek (id TEXT PRIMARY KEY, futas_id TEXT, discord_id TEXT, nev TEXT, beosztas TEXT, alap INTEGER, potlek INTEGER, bonusz INTEGER, korrekcio INTEGER DEFAULT 0, korrekcio_ok TEXT, osszeg INTEGER, reszletek TEXT, kifizetve INTEGER DEFAULT 0, kifizetve_at INTEGER, kifizetve_by TEXT, ertesitve INTEGER DEFAULT 0)`,
    `CREATE INDEX IF NOT EXISTS idx_bert_futas ON ber_tetelek(futas_id)`,
    `CREATE INDEX IF NOT EXISTS idx_bert_user ON ber_tetelek(discord_id)`,
    `CREATE TABLE IF NOT EXISTS kassza (id TEXT PRIMARY KEY, tipus TEXT, osszeg INTEGER, leiras TEXT, letrehozta TEXT, letrehozta_nev TEXT, ido INTEGER)`,
    `CREATE TABLE IF NOT EXISTS szolgalat (id TEXT PRIMARY KEY, user_id TEXT, nev TEXT, kezdete INTEGER, vege INTEGER, jarmu_id TEXT, forras TEXT, post_id TEXT, megjegyzes TEXT, lezarta TEXT, km_kezd REAL, km_veg REAL)`,
    `CREATE INDEX IF NOT EXISTS idx_szolg_user ON szolgalat(user_id, kezdete)`,
    `CREATE INDEX IF NOT EXISTS idx_szolg_nyitott ON szolgalat(vege)`,
    `CREATE TABLE IF NOT EXISTS munkalapok (id TEXT PRIMARY KEY, szam TEXT, cim TEXT, leiras TEXT, helyszin TEXT, x REAL, z REAL, prioritas TEXT, allapot TEXT, kiadta TEXT, kiadta_nev TEXT, felelos TEXT, felelos_nev TEXT, hatarido TEXT, letrehozva INTEGER, frissitve INTEGER, atvett_at INTEGER, kesz_at INTEGER, dontes_at INTEGER, dontes_by TEXT, dontes_megj TEXT, jelentes TEXT, forras TEXT, kep_key TEXT, kep_msg_id TEXT, discord_key TEXT, discord_message_id TEXT)`,
    `CREATE INDEX IF NOT EXISTS idx_ml_felelos ON munkalapok(felelos, allapot)`,
    `CREATE TABLE IF NOT EXISTS lezarasok (id TEXT PRIMARY KEY, cim TEXT, leiras TEXT, tipus TEXT, helyszin TEXT, tereles TEXT, geo TEXT, kezdete INTEGER, vege INTEGER, terv_id TEXT, allapot TEXT, letrehozta TEXT, letrehozta_nev TEXT, letrehozva INTEGER, feloldva_at INTEGER, feloldva_by TEXT, has_kep INTEGER DEFAULT 0, discord_key TEXT, discord_message_id TEXT)`,
    `CREATE TABLE IF NOT EXISTS jarmu_tipusok (id TEXT PRIMARY KEY, nev TEXT, gyarto TEXT, evjarat INTEGER, kategoria TEXT, modell_nev TEXT, adatok TEXT, megjegyzes TEXT, sort INTEGER DEFAULT 100)`,
    `CREATE TABLE IF NOT EXISTS jarmuvek (id TEXT PRIMARY KEY, tipus_id TEXT, rendszam TEXT, felelos TEXT, felelos_nev TEXT, allapot TEXT, km REAL DEFAULT 0, megjegyzes TEXT, letrehozva INTEGER, frissitve INTEGER, forras TEXT)`,
    `CREATE TABLE IF NOT EXISTS jarmu_naplo (id TEXT PRIMARY KEY, jarmu_id TEXT, user_id TEXT, nev TEXT, tipus TEXT, honnan TEXT, hova TEXT, km_kezd REAL, km_veg REAL, km REAL, leiras TEXT, osszeg INTEGER, ido INTEGER, szolgalat_id TEXT, kep_key TEXT, kep_msg_id TEXT)`,
    `CREATE INDEX IF NOT EXISTS idx_jn_jarmu ON jarmu_naplo(jarmu_id, ido)`,
    `CREATE TABLE IF NOT EXISTS kepzesek (id TEXT PRIMARY KEY, cim TEXT, leiras TEXT, anyag TEXT, role_id TEXT, kuszob INTEGER DEFAULT 80, varakozas_ora INTEGER DEFAULT 24, aktiv INTEGER DEFAULT 1, kerdesek TEXT, letrehozta TEXT, letrehozva INTEGER, frissitve INTEGER, sort INTEGER DEFAULT 100, torolve INTEGER DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS kepzes_eredmenyek (id TEXT PRIMARY KEY, kepzes_id TEXT, user_id TEXT, nev TEXT, pont INTEGER, max INTEGER, szazalek INTEGER, sikeres INTEGER, ido INTEGER, rang TEXT)`,
    `CREATE INDEX IF NOT EXISTS idx_ke_user ON kepzes_eredmenyek(user_id, kepzes_id)`,
    `CREATE TABLE IF NOT EXISTS szemelyzeti (id TEXT PRIMARY KEY, user_id TEXT, tipus TEXT, cim TEXT, leiras TEXT, lathato INTEGER DEFAULT 1, letrehozta TEXT, letrehozta_nev TEXT, ido INTEGER, lejar TEXT)`,
    `CREATE TABLE IF NOT EXISTS lakossagi (id TEXT PRIMARY KEY, szam TEXT, kategoria TEXT, leiras TEXT, helyszin TEXT, x REAL, z REAL, nev TEXT, elerhetoseg TEXT, ip_hash TEXT, allapot TEXT, valasz TEXT, kezelte TEXT, munkalap_id TEXT, has_kep INTEGER DEFAULT 0, kep_ext TEXT, letrehozva INTEGER, frissitve INTEGER, discord_key TEXT, discord_message_id TEXT)`,
    `CREATE TABLE IF NOT EXISTS dc_uzenetek (id TEXT PRIMARY KEY, csatorna TEXT, discord_key TEXT, message_id TEXT, title TEXT, body TEXT, opts TEXT, file_name TEXT, created_by TEXT, created_by_name TEXT, created_at INTEGER, updated_at INTEGER)`,
    `CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, number TEXT, title TEXT, data TEXT, created_by TEXT, created_by_name TEXT, created_at INTEGER, updated_at INTEGER, updated_by TEXT, deleted INTEGER DEFAULT 0, discord_message_id TEXT)`,
  ];
  await env.DB.batch(stmts.map(s => env.DB.prepare(s)));
  // Régi adatbázisok kiegészítése (ha már létezik az oszlop, hibát dob – azt elnyeljük)
  for (const sql of [
    'ALTER TABLE users ADD COLUMN is_supervisor INTEGER DEFAULT 0',
    'ALTER TABLE users ADD COLUMN roblox_id TEXT',
    'ALTER TABLE users ADD COLUMN roblox_username TEXT',
    'ALTER TABLE users ADD COLUMN email TEXT',
    'ALTER TABLE users ADD COLUMN is_worker INTEGER DEFAULT 0',
    'ALTER TABLE users ADD COLUMN avatar TEXT',
    'ALTER TABLE users ADD COLUMN last_login INTEGER',
    'ALTER TABLE events ADD COLUMN creator_name TEXT',
    'ALTER TABLE events ADD COLUMN discord_message_id TEXT',
    'ALTER TABLE events ADD COLUMN discord_webhook_type TEXT',
    'ALTER TABLE events ADD COLUMN opts TEXT',
    'ALTER TABLE roster ADD COLUMN position_role TEXT',
    'ALTER TABLE roster ADD COLUMN quals TEXT',
    'ALTER TABLE ber_tetelek ADD COLUMN ado INTEGER DEFAULT 0',
    'ALTER TABLE ber_tetelek ADD COLUMN netto INTEGER',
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

  await run(env, `INSERT INTO roster (discord_id, discord_username, avatar, updated_at) VALUES (?1,?2,?3,?4)
    ON CONFLICT(discord_id) DO UPDATE SET discord_username=excluded.discord_username, avatar=excluded.avatar`, d.id, d.username, d.avatar || null, now);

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

/** Link javítása: szóközök le, hiányzó https:// pótlása, http → https (a Discord csak https képet tölt be). */
function fixUrl(v) {
  let u = String(v || '').trim();
  if (!u) return '';
  if (!/^[a-z]+:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
  return u.replace(/^http:\/\//i, 'https://');
}

function cleanOpts(o) {
  if (!o || typeof o !== 'object') return {};
  const out = {};
  const hex = String(o.color || '').replace('#', '');
  if (/^[0-9a-f]{6}$/i.test(hex)) out.color = parseInt(hex, 16);
  if (o.image === 'none' || o.image === 'default' || o.image === 'upload' || BANNERS.includes(o.image)) out.image = o.image;
  if (o.image === 'url') {
    const u = fixUrl(o.imageUrl);
    if (u) {
      if (!/^https:\/\/[^\s"<>]+\.[^\s"<>]+$/i.test(u)) fail(400, 'A kép linkje nem érvényes. Egy képre mutató https:// címet adj meg, vagy válassz bannert.');
      out.image = 'url'; out.imageUrl = clip(u, 500);
    } // üres link: marad az alapértelmezett kép
  }
  if (o.ping === 'everyone' || o.ping === 'here') out.ping = o.ping;
  if (Array.isArray(o.fields)) {
    out.fields = o.fields.slice(0, 10)
      .map(f => ({ name: clip(f?.name, 256), value: clip(f?.value, 1024), inline: !!f?.inline }))
      .filter(f => f.name && f.value);
    if (!out.fields.length) delete out.fields;
  }
  if (o.button?.url && String(o.button.url).trim()) {
    const u = fixUrl(o.button.url);
    if (!/^https?:\/\/[^\s"<>]+\.[^\s"<>]+$/i.test(u)) fail(400, 'A gomb linkje nem érvényes cím (pl. https://discord.gg/…).');
    out.button = { label: clip(String(o.button.label || '').trim() || 'Megnyitás', 80), url: clip(u, 500) };
  } // felirat link nélkül: a gomb kimarad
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
const EVENT_HEAD = { lezaras: '🚧  Útinfo – lezárás', toborzas: '📣  Toborzás', foglalas: '🎓  Oktatás', szolgalat: '🦺  Szolgálat' };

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
    fields.push({ name: ev.type === 'foglalas' ? '👤 Oktató' : ev.type === 'szolgalat' ? '👤 Szolgálatvezető' : '👤 Szervező', value: ev.creator_name || '—', inline: true });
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
  return user?.isWorker ? rows : rows.filter(r => r.type !== 'szolgalat');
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
  if (user.isSupervisor && !user.isAdmin && !['foglalas', 'szolgalat'].includes(b.type)) fail(403, 'Supervisorként oktatást és szolgálatot hirdethetsz.');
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
  if (ev.type === 'szolgalat' && !user.isWorker) fail(403, 'Szolgálatra csak a mérnökség dolgozói jelentkezhetnek.');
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
  const s = await getSettings(env);
  const inGuild = await one(env, 'SELECT in_guild FROM roster WHERE discord_id=?1', target.discord_id);
  const discord = (s.role_worker || s.role_supervisor) && inGuild?.in_guild ? await applyRoles(env, s, target.discord_id, role) : { skipped: true };
  return { ok: true, discord };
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
    low_stock: (await one(env, 'SELECT COUNT(*) AS c FROM inventory_items WHERE qty <= min_qty')).c,
    my_callsign: (await one(env, 'SELECT callsign FROM roster WHERE discord_id=?1', user.id))?.callsign || null,
  };
  if (user.isStaff) {
    out.pending_requests = (await one(env, `SELECT COUNT(*) AS c FROM posts WHERE status='pending'`)).c;
    out.open_tickets = (await one(env, `SELECT COUNT(*) AS c FROM tickets WHERE status!='closed'`)).c;
    out.workers = (await one(env, 'SELECT COUNT(*) AS c FROM users WHERE is_worker=1 OR is_supervisor=1 OR is_admin=1')).c;
  }
  return out;
}

// ======================================================================
//  Beállítások (kulcs–érték), a weboldalról szerkeszthetők
// ======================================================================
const DEFAULT_SETTINGS = {
  guild_id: '',
  role_worker: '',
  role_supervisor: '',
  nick_sync: '0',
  nick_format: '{rp_name} | {callsign}',
  radio_list: '1',
  radio_msg_id: '',
  roster_columns: '[]',
  terv_katalogus: '',
  ber: '',             // bérszámfejtés beállításai (JSON), üres = alapértelmezés
  ceg: '',             // cégadatok (JSON): név, adószám, adózási forma, cím, alapítás   // forgalomtechnikai tervező: {"tiltott":[...], "sebessegek":[...]} – üres = alapértelmezés
  position_roles: '', // üres = automatikus felismerés a rang-elválasztók alapján
  qual_roles: '',
  roles_cache: '[]',
  bot_top: '0',
  szolg_msg_id: '',
  szolg_msg_key: '',
  jarmu_seed: '',
};

async function getSettings(env) {
  const rows = await all(env, 'SELECT key, value FROM settings');
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value ?? '';
  if (!s.guild_id) s.guild_id = env.GUILD_ID || '';
  return s;
}

async function setSettings(env, obj) {
  const stmts = Object.entries(obj).map(([k, v]) =>
    env.DB.prepare('INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(k, String(v ?? '')));
  if (stmts.length) await env.DB.batch(stmts);
}

const rosterColumns = s => { try { return JSON.parse(s.roster_columns || '[]'); } catch { return []; } };

// ======================================================================
//  Discord bot (HTTP / REST – a Worker nem tart nyitva gateway kapcsolatot)
// ======================================================================
const DAPI = env => (env.DISCORD_API || 'https://discord.com/api/v10').replace(/\/$/, '');
const botReady = env => !!env.DISCORD_BOT_TOKEN;

function discordError(status, data) {
  const code = data?.code;
  if (code === 50013 || status === 403) return 'A botnak nincs ehhez joga. Ellenőrizd, hogy van-e „Rangok kezelése” és „Becenevek kezelése” joga, és hogy a bot rangja a kiosztandó rangok FELETT legyen a szerver rangsorában.';
  if (code === 10007) return 'Ez a felhasználó nincs fent a Discord szerveren.';
  if (code === 10004) return 'A bot nincs a Discord szerveren. Hívd meg a Discord-beállítások oldalon.';
  if (code === 10011) return 'A beállított rang már nem létezik a szerveren.';
  if (status === 401) return 'A bot tokenje érvénytelen. Állíts be újat (DISCORD_BOT_TOKEN).';
  return `Discord hiba (${status}${code ? ', ' + code : ''}): ${data?.message || 'ismeretlen'}`;
}

async function bot(env, method, path, body, reason) {
  if (!botReady(env)) fail(503, 'A bot még nincs beállítva (hiányzik a DISCORD_BOT_TOKEN).');
  const headers = { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (reason) headers['X-Audit-Log-Reason'] = encodeURIComponent(reason);
  const res = await discordFetch(DAPI(env) + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new HttpError(502, discordError(res.status, data));
  return data;
}

/** Hibát nem dob, hanem { ok, error } formában adja vissza (háttérfeladatokhoz). */
async function botTry(env, ...args) {
  try { return { ok: true, data: await bot(env, ...args) }; }
  catch (e) { return { ok: false, error: e.message }; }
}

// ── Becenév ───────────────────────────────────────────────────────────
function nickFor(row, format) {
  const val = k => String(row[k] || '').trim();
  let nick = String(format || DEFAULT_SETTINGS.nick_format).replace(/\{(\w+)\}/g, (_, k) => val(k === 'username' ? 'discord_username' : k));
  // üres részek miatti felesleges elválasztók eltávolítása
  nick = nick.replace(/\s*([|•·\-–])\s*(?=\s*([|•·\-–]|$))/g, '').replace(/^\s*[|•·\-–]\s*/, '').replace(/\s{2,}/g, ' ').trim();
  return nick ? nick.slice(0, 32) : null;
}

async function applyNick(env, s, row) {
  if (!botReady(env) || s.nick_sync !== '1' || !s.guild_id || !row.in_guild) return { skipped: true };
  const nick = nickFor(row, s.nick_format);
  const r = await botTry(env, 'PATCH', `/guilds/${s.guild_id}/members/${row.discord_id}`, { nick }, 'Weboldal: rádiólista');
  if (!r.ok && /nincs ehhez joga/.test(r.error)) {
    // a szerver tulajdonosának becenevét a Discord senkinek nem engedi módosítani
    const g = await botTry(env, 'GET', `/guilds/${s.guild_id}`);
    if (g.ok && g.data.owner_id === row.discord_id) return { ok: false, error: 'A szerver tulajdonosának becenevét a Discord nem engedi módosítani.' };
  }
  return r.ok ? { ok: true, nick } : r;
}

// ── Rangok ────────────────────────────────────────────────────────────
async function applyRoles(env, s, discordId, role) {
  if (!botReady(env) || !s.guild_id) return { skipped: true };
  const want = { [s.role_worker]: role === 'worker' || role === 'supervisor' || role === 'admin', [s.role_supervisor]: role === 'supervisor' || role === 'admin' };
  const errors = [];
  for (const [rid, on] of Object.entries(want)) {
    if (!rid) continue;
    const r = await botTry(env, on ? 'PUT' : 'DELETE', `/guilds/${s.guild_id}/members/${discordId}/roles/${rid}`, undefined, 'Weboldal: szerepkör');
    if (!r.ok) errors.push(r.error);
  }
  return errors.length ? { ok: false, error: errors[0] } : { ok: true };
}

// ── Beosztás- és képesítés-rangok ────────────────────────────────────
const cleanRoleName = n => String(n || '').replace(/^[\s•·●▪►\-–]+/, '').trim();
const isSeparator = n => /[╾╼─━═—_]{3,}|-{4,}/.test(n);

/** A rang-elválasztók („╾╾╾| KÉPESÍTÉSEK |╾╾╾”) alapján csoportosít. roles: pozíció szerint csökkenő. */
function autoRoleGroups(roles) {
  const positions = [], quals = [];
  let section = '';
  for (const r of roles) {
    if (isSeparator(r.name)) { section = r.name.replace(/[^A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű ]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase(); continue; }
    if (!/^\s*[•·●▪►]/.test(r.name) || !section) continue;
    (/KÉPESÍT|KEPESIT|MINŐSÍT|JOGOSÍTV/.test(section) ? quals : positions).push(r.id);
  }
  return { positions, quals };
}

const cachedRoles = s => { try { return JSON.parse(s.roles_cache || '[]'); } catch { return []; } };

function roleGroups(s) {
  const roles = cachedRoles(s);
  const ids = new Set(roles.map(r => r.id));
  const auto = autoRoleGroups(roles);
  const parse = (v, fb) => { if (!v) return fb; try { return JSON.parse(v).filter(id => ids.has(id)); } catch { return fb; } };
  const positions = parse(s.position_roles, auto.positions);
  const quals = parse(s.qual_roles, auto.quals).filter(id => !positions.includes(id));
  const top = Number(s.bot_top || 0);
  const info = id => { const r = roles.find(x => x.id === id); return r && { id, name: cleanRoleName(r.name), color: r.color, assignable: r.position < top }; };
  const byPos = (a, b) => (roles.find(r => r.id === b)?.position || 0) - (roles.find(r => r.id === a)?.position || 0);
  return {
    positions: positions.sort(byPos), quals: quals.sort(byPos),
    auto: !s.position_roles && !s.qual_roles,
    positionRoles: positions.map(info).filter(Boolean), qualRoles: quals.map(info).filter(Boolean),
  };
}

/** A szerver rangjainak és a bot legmagasabb rangjának frissítése a beállításokban. */
async function refreshRoles(env, s) {
  if (!botReady(env) || !s.guild_id) return null;
  const [roles, me] = await Promise.all([botTry(env, 'GET', `/guilds/${s.guild_id}/roles`), botTry(env, 'GET', '/users/@me')]);
  if (!roles.ok) return null;
  let top = 0;
  if (me.ok) {
    const bm = await botTry(env, 'GET', `/guilds/${s.guild_id}/members/${me.data.id}`);
    if (bm.ok) top = Math.max(0, ...roles.data.filter(r => bm.data.roles.includes(r.id)).map(r => r.position));
  }
  const cache = roles.data.filter(r => r.name !== '@everyone' && !r.managed)
    .sort((a, b) => b.position - a.position)
    .map(r => ({ id: r.id, name: r.name, color: r.color, position: r.position }));
  s.roles_cache = JSON.stringify(cache);
  s.bot_top = String(top);
  await setSettings(env, { roles_cache: s.roles_cache, bot_top: s.bot_top });
  return { roles: roles.data, top, me: me.ok ? me.data : null };
}

/** Beosztás (egy rang a csoportból) és képesítések beállítása a tagon – csak a különbséget küldi. */
async function applyMemberRoles(env, s, discordId, groups, { position_role, quals }) {
  if (!botReady(env) || !s.guild_id) return { skipped: true };
  const m = await botTry(env, 'GET', `/guilds/${s.guild_id}/members/${discordId}`);
  if (!m.ok) return m;
  const have = new Set(m.data.roles);
  const want = new Set(have);
  if (position_role !== undefined) { groups.positions.forEach(r => want.delete(r)); if (position_role) want.add(position_role); }
  if (quals !== undefined) { groups.quals.forEach(r => want.delete(r)); quals.forEach(r => want.add(r)); }
  const errors = [];
  for (const r of want) if (!have.has(r)) { const x = await botTry(env, 'PUT', `/guilds/${s.guild_id}/members/${discordId}/roles/${r}`, undefined, 'Weboldal: beosztás'); if (!x.ok) errors.push(x.error); }
  for (const r of have) if (!want.has(r)) { const x = await botTry(env, 'DELETE', `/guilds/${s.guild_id}/members/${discordId}/roles/${r}`, undefined, 'Weboldal: beosztás'); if (!x.ok) errors.push(x.error); }
  return errors.length ? { ok: false, error: errors[0] } : { ok: true, roles: [...want] };
}

/** A tag Discord-rangjaiból kiolvasott beosztás és képesítések. */
function rolesToFields(groups, memberRoles) {
  const has = new Set(memberRoles || []);
  const pos = groups.positions.find(id => has.has(id)) || '';
  return { position_role: pos, position: pos ? groups.positionRoles.find(r => r.id === pos)?.name || '' : '', quals: groups.quals.filter(id => has.has(id)) };
}

// ======================================================================
//  Állomány / rádiólista
// ======================================================================
const roleOfUser = u => !u ? 'none' : u.is_admin ? 'admin' : u.is_supervisor ? 'supervisor' : u.is_worker ? 'worker' : 'none';

async function rosterRows(env) {
  const rows = await all(env, `
    SELECT r.discord_id, r.discord_username, r.display_name, r.avatar, r.rp_name, r.callsign, r.position, r.note, r.extra,
           r.in_guild, r.discord_roles, r.updated_at, r.position_role, r.quals,
           u.id AS user_id, u.is_admin, u.is_supervisor, u.is_worker, u.last_login
    FROM roster r LEFT JOIN users u ON u.discord_id = r.discord_id
    UNION ALL
    SELECT u.discord_id, u.discord_username, NULL, u.avatar, NULL, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL,
           u.id, u.is_admin, u.is_supervisor, u.is_worker, u.last_login
    FROM users u WHERE u.discord_id NOT IN (SELECT discord_id FROM roster)`);
  return rows.map(r => ({
    discord_id: r.discord_id,
    discord_username: r.discord_username,
    display_name: r.display_name,
    avatar: r.avatar,
    rp_name: r.rp_name || '',
    callsign: r.callsign || '',
    position: r.position || '',
    position_role: r.position_role || '',
    quals: (() => { try { return JSON.parse(r.quals || '[]'); } catch { return []; } })(),
    note: r.note || '',
    extra: (() => { try { return JSON.parse(r.extra || '{}'); } catch { return {}; } })(),
    discord_roles: (() => { try { return JSON.parse(r.discord_roles || '[]'); } catch { return []; } })(),
    in_guild: !!r.in_guild,
    has_account: !!r.user_id,
    role: roleOfUser(r.user_id ? r : null),
    last_login: r.last_login || null,
    updated_at: r.updated_at || null,
  }));
}

// természetes sorrend: "Mérnök 2" < "Mérnök 10"
const natural = (a, b) => String(a).localeCompare(String(b), 'hu', { numeric: true, sensitivity: 'base' });

async function handleRoster(req, env) {
  const user = await requireWorker(req, env);
  const s = await getSettings(env);
  if (botReady(env) && s.roles_cache === '[]') await refreshRoles(env, s);
  const g = roleGroups(s);
  let rows = await rosterRows(env);
  if (!user.isStaff) rows = rows.map(r => ({ ...r, note: undefined }));
  rows.sort((a, b) => (!!b.callsign - !!a.callsign) || natural(a.callsign, b.callsign) || natural(a.rp_name || a.discord_username, b.rp_name || b.discord_username));
  return {
    columns: rosterColumns(s),
    rows,
    canEdit: user.isStaff,
    botReady: botReady(env),
    nickSync: s.nick_sync === '1',
    positions: g.positionRoles.length ? g.positionRoles.map(r => r.name) : [...new Set(rows.map(r => r.position).filter(Boolean))].sort(natural),
    positionRoles: g.positionRoles,
    qualRoles: g.qualRoles,
  };
}

async function upsertRoster(env, discordId, patch, by) {
  const cur = await one(env, 'SELECT * FROM roster WHERE discord_id=?1', discordId);
  const u = await one(env, 'SELECT discord_username, avatar FROM users WHERE discord_id=?1', discordId);
  if (!cur && !u) fail(404, 'Nincs ilyen személy. Előbb importáld a Discord tagokat, vagy lépjen be az oldalra.');
  const next = {
    discord_username: cur?.discord_username || u?.discord_username || '',
    display_name: cur?.display_name || null,
    avatar: cur?.avatar || u?.avatar || null,
    rp_name: cur?.rp_name || '', callsign: cur?.callsign || '', position: cur?.position || '', note: cur?.note || '',
    extra: cur?.extra || '{}', in_guild: cur?.in_guild || 0, discord_roles: cur?.discord_roles || '[]',
    position_role: cur?.position_role || '', quals: cur?.quals || '[]',
    ...patch,
  };
  await run(env, `INSERT INTO roster (discord_id, discord_username, display_name, avatar, rp_name, callsign, position, note, extra, in_guild, discord_roles, updated_at, updated_by, position_role, quals)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)
    ON CONFLICT(discord_id) DO UPDATE SET discord_username=excluded.discord_username, display_name=excluded.display_name, avatar=excluded.avatar,
      rp_name=excluded.rp_name, callsign=excluded.callsign, position=excluded.position, note=excluded.note, extra=excluded.extra,
      in_guild=excluded.in_guild, discord_roles=excluded.discord_roles, updated_at=excluded.updated_at, updated_by=excluded.updated_by,
      position_role=excluded.position_role, quals=excluded.quals`,
    discordId, next.discord_username, next.display_name, next.avatar, next.rp_name, next.callsign, next.position, next.note,
    next.extra, next.in_guild, next.discord_roles, Date.now(), by || null, next.position_role, next.quals);
  return { discord_id: discordId, ...next };
}

// POST /roster/update {discord_id, rp_name, callsign, position, note, extra}
async function handleRosterUpdate(req, env, ctx) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  if (!b.discord_id) fail(400, 'Hiányzik a személy.');
  const s = await getSettings(env);
  const cols = rosterColumns(s);
  const patch = {};
  for (const k of ['rp_name', 'callsign', 'position', 'note']) if (b[k] !== undefined) patch[k] = clip(b[k], k === 'note' ? 500 : 80);
  if (b.callsign !== undefined && patch.callsign) {
    const dup = await one(env, 'SELECT discord_id, rp_name, discord_username FROM roster WHERE lower(callsign)=lower(?1) AND discord_id<>?2', patch.callsign, b.discord_id);
    if (dup) fail(409, `A(z) „${patch.callsign}” rádió már ${dup.rp_name || dup.discord_username} nevén van.`);
  }
  if (b.extra && typeof b.extra === 'object') {
    const cur = await one(env, 'SELECT extra FROM roster WHERE discord_id=?1', b.discord_id);
    const ex = (() => { try { return JSON.parse(cur?.extra || '{}'); } catch { return {}; } })();
    for (const c of cols) if (b.extra[c.key] !== undefined) ex[c.key] = clip(b.extra[c.key], 120);
    patch.extra = JSON.stringify(ex);
  }
  // Beosztás = Discord rang, képesítések = Discord rangok
  const g = roleGroups(s);
  const roleChange = {};
  if (b.position_role !== undefined) {
    const id = String(b.position_role || '');
    const info = id ? g.positionRoles.find(r => r.id === id) : null;
    if (id && !info) fail(400, 'Ez a rang nem beosztás-rang. Állítsd be a Discord és bot oldalon.');
    if (info && !info.assignable && botReady(env)) fail(409, `A bot nem tudja kiosztani a(z) „${info.name}” rangot, mert a bot rangja alatta van. Húzd a bot rangját (mkkozut) a szerver rangsorában e fölé.`);
    roleChange.position_role = id;
    patch.position_role = id;
    patch.position = info ? info.name : '';
  }
  if (Array.isArray(b.quals)) {
    const ids = [...new Set(b.quals.map(String))];
    for (const id of ids) {
      const info = g.qualRoles.find(r => r.id === id);
      if (!info) fail(400, 'Ismeretlen képesítés-rang.');
      if (!info.assignable && botReady(env)) fail(409, `A bot nem tudja kiosztani a(z) „${info.name}” rangot, mert a bot rangja alatta van.`);
    }
    roleChange.quals = ids;
    patch.quals = JSON.stringify(ids);
  }
  const cur = await one(env, 'SELECT in_guild FROM roster WHERE discord_id=?1', b.discord_id);
  let discord = { skipped: true };
  if (Object.keys(roleChange).length && cur?.in_guild) {
    discord = await applyMemberRoles(env, s, b.discord_id, g, roleChange);
    if (discord.ok) patch.discord_roles = JSON.stringify(discord.roles);
  }
  const row = await upsertRoster(env, b.discord_id, patch, user.username);
  const nick = await applyNick(env, s, row);
  if (s.radio_list === '1') ctx.waitUntil(refreshRadioList(env));
  return { ok: true, nick, discord };
}

// POST /roster/columns {columns:[{key?, label}]}
async function handleRosterColumns(req, env) {
  await requireStaff(req, env);
  const { columns } = await req.json();
  if (!Array.isArray(columns)) fail(400, 'Hibás oszlopok');
  const used = new Set();
  const out = columns.slice(0, 12).map(c => {
    const label = clip(c.label, 40);
    if (!label) return null;
    let key = c.key || label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'oszlop';
    while (used.has(key)) key += '_';
    used.add(key);
    return { key, label };
  }).filter(Boolean);
  await setSettings(env, { roster_columns: JSON.stringify(out) });
  return { ok: true, columns: out };
}

// POST /roster/remove {discord_id} – csak a rádiós adatokat törli
async function handleRosterRemove(req, env, ctx) {
  await requireStaff(req, env);
  const { discord_id } = await req.json();
  await run(env, `UPDATE roster SET rp_name='', callsign='', position='', note='', extra='{}', updated_at=?2 WHERE discord_id=?1`, discord_id, Date.now());
  const s = await getSettings(env);
  if (s.radio_list === '1') ctx.waitUntil(refreshRadioList(env));
  return { ok: true };
}

// ── Rádiólista üzenet a Discord „rádió” csatornában (egyetlen, mindig frissített üzenet) ──
function radioEmbeds(env, rows) {
  const list = rows.filter(r => r.callsign).sort((a, b) => natural(a.callsign, b.callsign));
  const w1 = Math.min(14, Math.max(6, ...list.map(r => r.callsign.length)));
  const w2 = Math.min(22, Math.max(4, ...list.map(r => (r.rp_name || r.discord_username).length)));
  const head = `${'Rádió'.padEnd(w1)}  ${'Név'.padEnd(w2)}  Beosztás`;
  const lines = list.map(r => `${clip(r.callsign, w1).padEnd(w1)}  ${clip(r.rp_name || r.discord_username, w2).padEnd(w2)}  ${clip(r.position || '—', 24)}`);
  const chunks = [];
  let cur = [];
  for (const l of lines) {
    if ([...cur, l].join('\n').length > 3800) { chunks.push(cur); cur = []; }
    cur.push(l);
  }
  if (cur.length || !chunks.length) chunks.push(cur);
  return chunks.slice(0, 9).map((c, i) => ({
    ...(i === 0 ? { author: { name: '📻  Rádiólista', icon_url: logoUrl(env), url: `${siteUrl(env)}/dolgozo.html#radio` }, title: 'Ki melyik rádión van?' } : {}),
    description: c.length ? '```\n' + head + '\n' + '─'.repeat(Math.min(56, head.length + 4)) + '\n' + c.join('\n') + '\n```' : '*Még senkihez nincs rádió rendelve.*',
    color: 0x1c4f93,
    ...(i === chunks.length - 1 ? { footer: brandFooter(env, `${list.length} rádió • frissítve`), timestamp: new Date().toISOString() } : {}),
  }));
}

async function refreshRadioList(env) {
  const wh = webhookUrl(env, 'radio');
  if (!wh) return;
  const s = await getSettings(env);
  const embeds = radioEmbeds(env, await rosterRows(env));
  const body = JSON.stringify({ username: BRAND, avatar_url: logoUrl(env), embeds, allowed_mentions: { parse: [] } });
  if (s.radio_msg_id) {
    const r = await discordFetch(`${wh.url}/messages/${s.radio_msg_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
    if (r.ok) return;
  }
  const r = await discordFetch(`${wh.url}?wait=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  if (r.ok) await setSettings(env, { radio_msg_id: (await r.json()).id });
}

// ======================================================================
//  Discord-beállítások oldal (vezetőség)
// ======================================================================
async function handleDiscordStatus(req, env) {
  const user = await requireStaff(req, env);
  const s = await getSettings(env);
  const out = {
    botReady: botReady(env),
    appId: env.DISCORD_CLIENT_ID || '',
    interactionsUrl: `${new URL(req.url).origin}/interactions`,
    publicKeySet: !!env.DISCORD_PUBLIC_KEY,
    settings: { guild_id: s.guild_id, role_worker: s.role_worker, role_supervisor: s.role_supervisor, nick_sync: s.nick_sync === '1', nick_format: s.nick_format, radio_list: s.radio_list === '1' },
    groups: { positions: [], quals: [], auto: true },
    canEdit: user.isAdmin,
    inviteUrl: env.DISCORD_CLIENT_ID ? `https://discord.com/oauth2/authorize?client_id=${env.DISCORD_CLIENT_ID}&scope=bot+applications.commands&permissions=${(1 << 28) + (1 << 27) + (1 << 10) + (1 << 11) + (1 << 14)}${s.guild_id ? `&guild_id=${s.guild_id}&disable_guild_select=true` : ''}` : null,
  };
  if (!out.botReady || !s.guild_id) return out;
  const [g, rr] = await Promise.all([
    botTry(env, 'GET', `/guilds/${s.guild_id}?with_counts=true`),
    refreshRoles(env, s),
  ]);
  if (!g.ok) { out.error = g.error; return out; }
  out.guild = { id: g.data.id, name: g.data.name, icon: g.data.icon, members: g.data.approximate_member_count, online: g.data.approximate_presence_count };
  out.bot = rr?.me ? { id: rr.me.id, username: rr.me.username, avatar: rr.me.avatar } : null;
  if (rr) {
    const botTop = rr.top;
    out.botTopPosition = botTop;
    out.roles = cachedRoles(s).map(r => ({ ...r, separator: isSeparator(r.name), assignable: r.position < botTop }));
    const grp = roleGroups(s);
    out.groups = { positions: grp.positions, quals: grp.quals, auto: grp.auto };
  }
  return out;
}

// POST /discord/settings (admin)
async function handleDiscordSettings(req, env, ctx) {
  const user = await requireStaff(req, env);
  if (!user.isAdmin) fail(403, 'A Discord-beállításokat csak admin módosíthatja.');
  const b = await req.json();
  const patch = {};
  for (const k of ['role_worker', 'role_supervisor', 'guild_id']) if (b[k] !== undefined) patch[k] = /^\d{0,25}$/.test(String(b[k])) ? String(b[k]) : fail(400, 'Érvénytelen azonosító');
  for (const k of ['position_roles', 'qual_roles']) {
    if (b[k] === undefined) continue;
    if (b[k] === null) { patch[k] = ''; continue; }
    if (!Array.isArray(b[k]) || b[k].some(id => !/^\d{1,25}$/.test(String(id)))) fail(400, 'Érvénytelen ranglista.');
    patch[k] = JSON.stringify(b[k].map(String).slice(0, 50));
  }
  if (b.nick_sync !== undefined) patch.nick_sync = b.nick_sync ? '1' : '0';
  if (b.radio_list !== undefined) patch.radio_list = b.radio_list ? '1' : '0';
  if (b.nick_format !== undefined) {
    const f = clip(b.nick_format, 60);
    if (!/\{(rp_name|callsign|username|position)\}/.test(f)) fail(400, 'A becenév mintában legyen legalább egy mező, pl. {rp_name}.');
    patch.nick_format = f;
  }
  await setSettings(env, patch);
  logToDiscord(ctx, env, '⚙️ Discord-beállítások módosítva', `**${user.username}** módosította a bot beállításait.`);
  return { ok: true };
}

// POST /discord/import – a szerver összes tagjának betöltése
async function handleDiscordImport(req, env, ctx) {
  const user = await requireStaff(req, env);
  const s = await getSettings(env);
  if (!s.guild_id) fail(400, 'Nincs beállítva a Discord szerver.');
  await refreshRoles(env, s);
  const grp = roleGroups(s);
  const withRoles = grp.positions.length + grp.quals.length > 0;
  let after = '0', total = 0, added = 0;
  const seen = [];
  for (let page = 0; page < 10; page++) {
    const members = await bot(env, 'GET', `/guilds/${s.guild_id}/members?limit=1000&after=${after}`);
    if (!members?.length) break;
    const stmts = [];
    for (const m of members) {
      if (m.user.bot) continue;
      seen.push(m.user.id);
      total++;
      const f = rolesToFields(grp, m.roles);
      // a beosztás a Discord-rangból jön; ha nincs ilyen rangja, a korábbi szabad szöveges beosztás megmarad
      stmts.push(env.DB.prepare(`INSERT INTO roster (discord_id, discord_username, display_name, avatar, in_guild, discord_roles, updated_at, position, position_role, quals)
        VALUES (?1,?2,?3,?4,1,?5,?6,?7,?8,?9)
        ON CONFLICT(discord_id) DO UPDATE SET discord_username=excluded.discord_username, display_name=excluded.display_name,
          avatar=excluded.avatar, in_guild=1, discord_roles=excluded.discord_roles` + (withRoles ? `,
          position=CASE WHEN excluded.position_role<>'' THEN excluded.position WHEN coalesce(roster.position_role,'')<>'' THEN '' ELSE roster.position END,
          position_role=excluded.position_role, quals=excluded.quals` : ''))
        .bind(m.user.id, m.user.username, m.nick || m.user.global_name || null, m.user.avatar || null, JSON.stringify(m.roles || []), Date.now(),
          f.position, f.position_role, JSON.stringify(f.quals)));
    }
    const before = (await one(env, 'SELECT COUNT(*) AS c FROM roster')).c;
    for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
    added += (await one(env, 'SELECT COUNT(*) AS c FROM roster')).c - before;
    after = members[members.length - 1].user.id;
    if (members.length < 1000) break;
  }
  // aki már nincs a szerveren
  if (seen.length) {
    const marks = seen.map(() => '?').join(',');
    await env.DB.prepare(`UPDATE roster SET in_guild=0 WHERE discord_id NOT IN (${marks})`).bind(...seen).run();
  }
  logToDiscord(ctx, env, '👥 Tagok importálva', `**${user.username}** betöltötte a szerver tagjait: ${total} fő (${added} új).`);
  return { ok: true, total, added };
}

// POST /discord/sync-all – minden becenév és rang újraírása (admin)
async function handleDiscordSyncAll(req, env, ctx) {
  const user = await requireStaff(req, env);
  if (!user.isAdmin) fail(403, 'Ezt csak admin indíthatja.');
  const s = await getSettings(env);
  const rows = (await rosterRows(env)).filter(r => r.in_guild);
  let nicks = 0, roles = 0;
  const errors = [];
  for (const r of rows.slice(0, 250)) {
    if (s.nick_sync === '1') {
      const n = await applyNick(env, s, r);
      if (n.ok) nicks++; else if (n.error) errors.push(`${r.discord_username}: ${n.error}`);
    }
    if (r.has_account && (s.role_worker || s.role_supervisor)) {
      const x = await applyRoles(env, s, r.discord_id, r.role);
      if (x.ok) roles++; else if (x.error) errors.push(`${r.discord_username}: ${x.error}`);
    }
  }
  ctx.waitUntil(refreshRadioList(env));
  return { ok: true, nicks, roles, errors: errors.slice(0, 10) };
}

// ── Slash parancsok ──────────────────────────────────────────────────
const SLASH_COMMANDS = [
  { name: 'radio', description: 'Rádiólista: ki melyik rádión van', options: [{ type: 3, name: 'kereses', description: 'Név, rádió vagy beosztás', required: false }] },
  { name: 'raktar', description: 'Raktárkészlet megtekintése', options: [{ type: 3, name: 'targy', description: 'Tárgy neve (részlet is jó)', required: false }] },
  { name: 'esemenyek', description: 'Közelgő oktatások, toborzások és útlezárások' },
  { name: 'profil', description: 'A saját (vagy más) rádiós adataid', options: [{ type: 6, name: 'tag', description: 'Kinek a profilja', required: false }] },
  { name: 'weboldal', description: 'A Mezőkovácsházi Mérnökség weboldala és dolgozói panelje' },
];

async function handleRegisterCommands(req, env) {
  const user = await requireStaff(req, env);
  if (!user.isAdmin) fail(403, 'Ezt csak admin indíthatja.');
  const s = await getSettings(env);
  if (!env.DISCORD_CLIENT_ID || !s.guild_id) fail(400, 'Hiányzik az alkalmazás vagy a szerver azonosítója.');
  const res = await bot(env, 'PUT', `/applications/${env.DISCORD_CLIENT_ID}/guilds/${s.guild_id}/commands`, SLASH_COMMANDS);
  return { ok: true, count: res?.length ?? SLASH_COMMANDS.length };
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

async function verifyDiscordRequest(req, env, body) {
  const sig = req.headers.get('X-Signature-Ed25519');
  const ts = req.headers.get('X-Signature-Timestamp');
  if (!sig || !ts || !env.DISCORD_PUBLIC_KEY) return false;
  const data = new TextEncoder().encode(ts + body);
  for (const algo of [{ name: 'Ed25519' }, { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' }]) {
    try {
      const key = await crypto.subtle.importKey('raw', hexToBytes(env.DISCORD_PUBLIC_KEY), algo, false, ['verify']);
      return await crypto.subtle.verify(algo.name === 'Ed25519' ? 'Ed25519' : algo, key, hexToBytes(sig), data);
    } catch { /* következő algoritmus */ }
  }
  return false;
}

const ephemeral = (embeds, content) => ({ type: 4, data: { embeds, content, flags: 64, allowed_mentions: { parse: [] } } });

async function handleInteraction(req, env) {
  const body = await req.text();
  if (!(await verifyDiscordRequest(req, env, body))) return new Response('Érvénytelen aláírás', { status: 401 });
  const it = JSON.parse(body);
  if (it.type === 1) return { type: 1 };
  if (it.type !== 2) return ephemeral([], 'Ismeretlen művelet.');
  const name = it.data?.name;
  const opt = k => it.data?.options?.find(o => o.name === k)?.value;
  const site = siteUrl(env);
  const foot = brandFooter(env);

  if (name === 'radio') {
    const q = String(opt('kereses') || '').toLowerCase();
    let rows = (await rosterRows(env)).filter(r => r.callsign);
    if (q) rows = rows.filter(r => [r.callsign, r.rp_name, r.discord_username, r.position].some(v => String(v || '').toLowerCase().includes(q)));
    if (!rows.length) return ephemeral([{ title: '📻 Rádiólista', description: q ? `Nincs találat erre: **${clip(q, 50)}**` : 'Még senkihez nincs rádió rendelve.', color: 0x1c4f93, footer: foot }]);
    const embeds = radioEmbeds(env, rows);
    if (q) embeds[0].title = `Találatok: „${clip(q, 40)}”`;
    return ephemeral(embeds);
  }
  if (name === 'raktar') {
    const q = String(opt('targy') || '').toLowerCase();
    let items = await all(env, 'SELECT * FROM inventory_items ORDER BY category COLLATE NOCASE, name COLLATE NOCASE');
    if (q) items = items.filter(i => i.name.toLowerCase().includes(q));
    const lines = items.slice(0, 40).map(i => `${i.qty <= i.min_qty ? '🔴' : '🟢'} **${i.name}** — ${fmtQty(i.qty)} ${i.unit || 'db'}`);
    return ephemeral([{ author: { name: '📦  Raktárkészlet', icon_url: logoUrl(env) }, description: lines.join('\n') || 'Nincs ilyen tárgy a raktárban.', color: 0x06b6d4, footer: foot, url: `${site}/dolgozo.html#raktar` }]);
  }
  if (name === 'esemenyek') {
    const evs = await all(env, 'SELECT * FROM events WHERE end_time>=?1 ORDER BY start_time LIMIT 10', Date.now());
    const lines = evs.map(e => `${{ lezaras: '🚧', toborzas: '📣', foglalas: '🎓', szolgalat: '🦺' }[e.type] || '📌'} **${e.title}** — ${dts(e.start_time, 'f')} (${dts(e.start_time, 'R')})${e.type !== 'lezaras' ? ` · [jelentkezés](${site}/foglalas.html?event=${e.id})` : ''}`);
    return ephemeral([{ author: { name: '📅  Közelgő események', icon_url: logoUrl(env) }, description: lines.join('\n') || 'Most nincs meghirdetett esemény.', color: 0xef7a14, footer: foot }]);
  }
  if (name === 'profil') {
    const target = opt('tag') || it.member?.user?.id || it.user?.id;
    const r = (await rosterRows(env)).find(x => x.discord_id === target);
    if (!r) return ephemeral([{ description: 'Ehhez a taghoz még nincs adat a weboldalon.', color: 0x64748b, footer: foot }]);
    const s = await getSettings(env);
    const fields = [
      { name: '📻 Rádió', value: r.callsign || '—', inline: true },
      { name: '🧑 Név', value: r.rp_name || '—', inline: true },
      { name: '🏷️ Beosztás', value: r.position || '—', inline: true },
      ...rosterColumns(s).filter(c => r.extra[c.key]).map(c => ({ name: c.label, value: clip(r.extra[c.key], 1024), inline: true })),
    ];
    return ephemeral([{ author: { name: r.discord_username, icon_url: avatarUrl(r.discord_id, r.avatar) }, color: 0x1c4f93, fields, footer: foot }]);
  }
  if (name === 'weboldal') {
    return ephemeral([{ title: 'Mezőkovácsházi Mérnökség', url: site, description: `[Weboldal](${site}) · [Dolgozói panel](${site}/dolgozo.html) · [Segítség](${site}/chat.html)`, color: 0xef7a14, footer: foot }]);
  }
  return ephemeral([], 'Ismeretlen parancs.');
}

// ======================================================================
//  Raktár (készlet + napló)
// ======================================================================
const fmtQty = n => Number(n).toLocaleString('hu-HU', { maximumFractionDigits: 2 });

async function handleRaktar(req, env) {
  const user = await requireWorker(req, env);
  const items = await all(env, 'SELECT * FROM inventory_items ORDER BY category COLLATE NOCASE, name COLLATE NOCASE');
  return { items, canManage: user.isStaff, categories: [...new Set(items.map(i => i.category).filter(Boolean))].sort(natural) };
}

async function handleRaktarLog(req, env) {
  await requireWorker(req, env);
  const url = new URL(req.url);
  const item = url.searchParams.get('item');
  const limit = Math.min(300, Number(url.searchParams.get('limit')) || 100);
  return item
    ? all(env, `SELECT * FROM inventory_log WHERE item_id=?1 ORDER BY created_at DESC LIMIT ${limit}`, item)
    : all(env, `SELECT * FROM inventory_log ORDER BY created_at DESC LIMIT ${limit}`);
}

function stockEmbed(env, { type, item, amount, before, after, user, note }) {
  const meta = {
    in: ['📥', 'Bevét', 0x22c55e], out: ['📤', 'Kivét', 0xef4444], set: ['📋', 'Leltár (készlet beállítva)', 0x3b82f6],
    create: ['🆕', 'Új tárgy a raktárban', 0x06b6d4], delete: ['🗑️', 'Tárgy törölve', 0x64748b],
  }[type];
  const unit = item.unit || 'db';
  const fields = [];
  if (type === 'in' || type === 'out') fields.push({ name: 'Mennyiség', value: `**${type === 'in' ? '+' : '−'}${fmtQty(amount)} ${unit}**`, inline: true });
  if (type !== 'delete') fields.push({ name: 'Készlet', value: `${fmtQty(before)} → **${fmtQty(after)} ${unit}**`, inline: true });
  if (item.category) fields.push({ name: 'Kategória', value: item.category, inline: true });
  if (note) fields.push({ name: 'Megjegyzés', value: clip(note, 1024) });
  if (type !== 'delete' && after <= item.min_qty) fields.push({ name: '⚠️ Alacsony készlet', value: `Minimum: ${fmtQty(item.min_qty)} ${unit}. Ideje utántölteni!` });
  return {
    author: { name: `${meta[0]}  ${meta[1]}`, icon_url: logoUrl(env), url: `${siteUrl(env)}/dolgozo.html#raktar` },
    title: clip(item.name, 256),
    color: type !== 'delete' && after <= item.min_qty && type === 'out' ? 0xf59e0b : meta[2],
    fields,
    footer: { text: user.username, icon_url: avatarUrl(user.id, user.avatar) || logoUrl(env) },
    timestamp: new Date().toISOString(),
  };
}

async function logStock(env, ctx, user, item, type, amount, before, after, note) {
  await run(env, 'INSERT INTO inventory_log (item_id, item_name, type, amount, qty_after, user_id, username, note, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)',
    item.id, item.name, type, amount, after, user.id, user.username, note || null, Date.now());
  ctx.waitUntil(whSend(env, 'tarolo', stockEmbed(env, { type, item, amount, before, after, user, note })));
}

// POST /raktar/item {id?, name, category, unit, min_qty, note, qty (csak új tárgynál)}
async function handleRaktarItem(req, env, ctx) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  const name = clip(b.name, 80);
  if (!name) fail(400, 'Adj nevet a tárgynak.');
  const fields = { name, category: clip(b.category || '', 40), unit: clip(b.unit || 'db', 12) || 'db', min_qty: Math.max(0, Number(b.min_qty) || 0), note: clip(b.note || '', 300) };
  const now = Date.now();
  if (b.id) {
    const it = await one(env, 'SELECT * FROM inventory_items WHERE id=?1', b.id);
    if (!it) fail(404, 'A tárgy nem található.');
    await run(env, 'UPDATE inventory_items SET name=?1, category=?2, unit=?3, min_qty=?4, note=?5, updated_at=?6 WHERE id=?7',
      fields.name, fields.category, fields.unit, fields.min_qty, fields.note, now, b.id);
    return { ok: true, id: b.id };
  }
  if (await one(env, 'SELECT id FROM inventory_items WHERE lower(name)=lower(?1)', name)) fail(409, 'Már van ilyen nevű tárgy a raktárban.');
  const qty = Math.max(0, Number(b.qty) || 0);
  const item = { id: uuid(), ...fields, qty };
  await run(env, 'INSERT INTO inventory_items (id, name, category, unit, qty, min_qty, note, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8)',
    item.id, item.name, item.category, item.unit, qty, item.min_qty, item.note, now);
  await logStock(env, ctx, user, item, 'create', qty, 0, qty, fields.note);
  return { ok: true, id: item.id };
}

async function handleRaktarDelete(req, env, ctx) {
  const user = await requireStaff(req, env);
  const { id } = await req.json();
  const it = await one(env, 'SELECT * FROM inventory_items WHERE id=?1', id);
  if (!it) fail(404, 'A tárgy nem található.');
  await run(env, 'DELETE FROM inventory_items WHERE id=?1', id);
  await logStock(env, ctx, user, it, 'delete', it.qty, it.qty, 0);
  return { ok: true };
}

// POST /raktar/move {item_id, type: in|out|set, amount, note}
async function handleRaktarMove(req, env, ctx) {
  const user = await requireWorker(req, env);
  const b = await req.json();
  const type = b.type;
  const amount = Number(b.amount);
  const note = clip(b.note || '', 300);
  if (!['in', 'out', 'set'].includes(type)) fail(400, 'Érvénytelen művelet.');
  if (!Number.isFinite(amount) || amount < 0 || (type !== 'set' && amount === 0)) fail(400, 'Adj meg egy pozitív mennyiséget.');
  if (amount > 1e6) fail(400, 'Túl nagy mennyiség.');
  if ((type === 'in' || type === 'set') && !user.isStaff) fail(403, 'Bevételezni és leltárt rögzíteni csak a vezetőség tud.');
  const it = await one(env, 'SELECT * FROM inventory_items WHERE id=?1', b.item_id);
  if (!it) fail(404, 'A tárgy nem található.');
  const now = Date.now();
  let r;
  if (type === 'out') {
    // atomikus: csak akkor csökken, ha van elég készlet
    r = await run(env, 'UPDATE inventory_items SET qty = qty - ?1, updated_at=?2 WHERE id=?3 AND qty >= ?1', amount, now, it.id);
    if (!r.meta?.changes) fail(409, `Nincs ennyi a raktárban. Jelenleg ${fmtQty(it.qty)} ${it.unit || 'db'} van.`);
  } else if (type === 'in') {
    r = await run(env, 'UPDATE inventory_items SET qty = qty + ?1, updated_at=?2 WHERE id=?3', amount, now, it.id);
  } else {
    r = await run(env, 'UPDATE inventory_items SET qty = ?1, updated_at=?2 WHERE id=?3', amount, now, it.id);
  }
  const after = (await one(env, 'SELECT qty FROM inventory_items WHERE id=?1', it.id)).qty;
  await logStock(env, ctx, user, it, type, type === 'set' ? Math.abs(after - it.qty) : amount, it.qty, after, note);
  return { ok: true, qty: after };
}

// ======================================================================
//  Útvonalak
// ======================================================================
// ======================================================================
//  Forgalomtechnikai tervező (supervisor+)
// ======================================================================
const TERV_SEBESSEG_ALAP = [30, 40, 60];

function katalogus(s) {
  let k = {};
  try { k = JSON.parse(s.terv_katalogus || '{}') || {}; } catch {}
  return {
    tiltott: Array.isArray(k.tiltott) ? k.tiltott.map(String).slice(0, 300) : [],
    sebessegek: Array.isArray(k.sebessegek) && k.sebessegek.length ? k.sebessegek.map(Number).filter(n => n > 0 && n <= 130) : TERV_SEBESSEG_ALAP,
  };
}

async function handleTervKatalogus(req, env) {
  const user = await requireStaff(req, env);
  const r = await one(env, 'SELECT rp_name, position FROM roster WHERE discord_id = ?1', user.id);
  return { ...katalogus(await getSettings(env)), en: { nev: r?.rp_name || user.username, beosztas: r?.position || '' } };
}

async function handleTervKatalogusSet(req, env) {
  const user = await requireUser(req, env);
  if (!user.isAdmin) fail(403, 'A játékbeli elemlistát csak admin módosíthatja.');
  const b = await req.json();
  const tiltott = Array.isArray(b.tiltott) ? [...new Set(b.tiltott.map(String).filter(x => /^[a-z0-9_]{1,40}$/.test(x)))] : [];
  const sebessegek = Array.isArray(b.sebessegek) ? [...new Set(b.sebessegek.map(Number).filter(n => Number.isInteger(n) && n > 0 && n <= 130))].sort((a, c) => a - c) : TERV_SEBESSEG_ALAP;
  if (!sebessegek.length) fail(400, 'Legalább egy sebességtábla legyen engedélyezve.');
  await setSettings(env, { terv_katalogus: JSON.stringify({ tiltott, sebessegek }) });
  return { ok: true, tiltott, sebessegek };
}

const planRow = r => r && ({
  id: r.id, number: r.number, title: r.title, created_by_name: r.created_by_name,
  created_at: r.created_at, updated_at: r.updated_at, discord: !!r.discord_message_id,
});

async function handleTervList(req, env) {
  await requireStaff(req, env);
  const { results } = await env.DB.prepare('SELECT id, number, title, created_by_name, created_at, updated_at, discord_message_id FROM plans WHERE deleted = 0 ORDER BY updated_at DESC LIMIT 200').all();
  return results.map(planRow);
}

async function handleTervGet(req, env) {
  await requireStaff(req, env);
  const id = new URL(req.url).searchParams.get('id');
  const r = await one(env, 'SELECT * FROM plans WHERE id = ?1 AND deleted = 0', id);
  if (!r) fail(404, 'Nincs ilyen terv.');
  let data = {};
  try { data = JSON.parse(r.data || '{}'); } catch {}
  return { ...planRow(r), data };
}

async function handleTervSave(req, env) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  const data = JSON.stringify(b.data || {});
  if (data.length > 900000) fail(413, 'A terv túl nagy (túl sok elem).');
  const title = clip(String(b.title || '').trim() || 'Névtelen terv', 120);
  const now = Date.now();
  if (b.id) {
    const cur = await one(env, 'SELECT id FROM plans WHERE id = ?1 AND deleted = 0', b.id);
    if (!cur) fail(404, 'Nincs ilyen terv.');
    await run(env, 'UPDATE plans SET title = ?2, data = ?3, updated_at = ?4, updated_by = ?5 WHERE id = ?1', b.id, title, data, now, user.username);
    return planRow(await one(env, 'SELECT * FROM plans WHERE id = ?1', b.id));
  }
  const cnt = await one(env, 'SELECT COUNT(*) AS n FROM plans');
  const number = 'MK-FT-' + String((cnt?.n || 0) + 1).padStart(3, '0');
  const id = crypto.randomUUID();
  const name = (await one(env, 'SELECT rp_name FROM roster WHERE discord_id = ?1', user.id))?.rp_name || user.username;
  await run(env, `INSERT INTO plans (id, number, title, data, created_by, created_by_name, created_at, updated_at, updated_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?7,?8)`,
    id, number, title, data, user.id, name, now, user.username);
  return planRow(await one(env, 'SELECT * FROM plans WHERE id = ?1', id));
}

async function handleTervDelete(req, env) {
  await requireStaff(req, env);
  const { id } = await req.json();
  await run(env, 'UPDATE plans SET deleted = 1, updated_at = ?2 WHERE id = ?1', id, Date.now());
  return { ok: true };
}

/** A kész tervlap (PNG) kiküldése a Discordra. */
async function handleTervDiscord(req, env) {
  const user = await requireStaff(req, env);
  const form = await req.formData();
  const id = String(form.get('id') || '');
  const png = form.get('png');
  const note = clip(String(form.get('note') || '').trim(), 1000);
  const r = await one(env, 'SELECT * FROM plans WHERE id = ?1 AND deleted = 0', id);
  if (!r) fail(404, 'Előbb mentsd el a tervet.');
  if (!png || typeof png === 'string' || png.size > 8 * 1024 * 1024) fail(400, 'Hiányzik a tervlap képe, vagy túl nagy (max. 8 MB).');
  const name = (await one(env, 'SELECT rp_name FROM roster WHERE discord_id = ?1', user.id))?.rp_name || user.username;
  const embed = {
    title: `🚧 ${r.number} – ${r.title}`,
    description: note || 'Ideiglenes forgalomkorlátozási terv.',
    color: 0xEE7203,
    image: { url: 'attachment://tervlap.png' },
    footer: { text: `Tervezte: ${name} · Mezőkovácsházi Mérnökség` },
    timestamp: new Date().toISOString(),
  };
  const sent = await whSend(env, 'projektek', embed, { name: 'tervlap.png', blob: png });
  if (!sent) fail(502, 'A Discordra küldés nem sikerült.');
  await run(env, 'UPDATE plans SET discord_message_id = ?2 WHERE id = ?1', id, sent.messageId);
  return { ok: true };
}

// ======================================================================
//  Bérszámfejtés
// ======================================================================
const BER_FORRASOK = {
  szolgalati_ora: { nev: 'Szolgálati idő (szolgálati napló)', egyseg: 'óra' },
  post: { nev: 'Beküldött bejegyzés', egyseg: 'db' },
  esemeny: { nev: 'Részvétel eseményen', egyseg: 'db' },
  ticket: { nev: 'Kezelt (lezárt) ticket', egyseg: 'db' },
  projekt: { nev: 'Projektben való részvétel', egyseg: 'projekt' },
  munkalap: { nev: 'Elfogadott munkalap', egyseg: 'db' },
};
const BER_ALAP = {
  idoszak: 'het',
  alapfizetes: 0,
  alap_min_ora: 0,
  max_ora_bejegyzes: 12,
  kerekites: 15,
  potlek: {},
  szabalyok: [
    { id: 'ora', nev: 'Szolgálati óra', forras: 'szolgalati_ora', ertek: 3000, tipus: 'alap', aktiv: true },
    { id: 'jelentes', nev: 'Jelentés', forras: 'post', kind: 'jelentes', ertek: 1000, tipus: 'bonusz', aktiv: true },
    { id: 'otlet', nev: 'Elfogadott ötlet', forras: 'post', kind: 'palyazat', csak_elfogadott: true, ertek: 2000, tipus: 'bonusz', aktiv: true },
  ],
};

function berCfg(s) {
  let c = {};
  try { c = JSON.parse(s.ber || '{}') || {}; } catch {}
  return { ...BER_ALAP, ...c, potlek: c.potlek || {}, szabalyok: Array.isArray(c.szabalyok) ? c.szabalyok : BER_ALAP.szabalyok };
}

function cleanBerCfg(b) {
  const num = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
  const out = {
    idoszak: ['het', 'ket_het', 'honap'].includes(b.idoszak) ? b.idoszak : 'het',
    alapfizetes: num(b.alapfizetes, 0, 100000000, 0),
    alap_min_ora: num(b.alap_min_ora, 0, 1000, 0),
    max_ora_bejegyzes: num(b.max_ora_bejegyzes, 1, 48, 12),
    kerekites: [1, 5, 10, 15, 30, 60].includes(Number(b.kerekites)) ? Number(b.kerekites) : 15,
    potlek: {},
    szabalyok: [],
  };
  for (const [k, v] of Object.entries(b.potlek || {})) if (/^\d{1,25}$/.test(k)) { const n = num(v, -100, 1000, 0); if (n) out.potlek[k] = n; }
  const ids = new Set();
  for (const r of (Array.isArray(b.szabalyok) ? b.szabalyok : []).slice(0, 40)) {
    if (!BER_FORRASOK[r.forras]) fail(400, 'Ismeretlen bónuszforrás.');
    if (r.forras === 'post' && !KINDS[r.kind]) fail(400, 'Ismeretlen bejegyzéstípus a szabályban.');
    let id = String(r.id || '').replace(/[^a-z0-9_]/gi, '').slice(0, 30) || 'sz' + Math.random().toString(36).slice(2, 8);
    while (ids.has(id)) id += '_';
    ids.add(id);
    out.szabalyok.push({
      id, nev: clip(String(r.nev || BER_FORRASOK[r.forras].nev).trim(), 60) || BER_FORRASOK[r.forras].nev,
      forras: r.forras, kind: r.forras === 'post' ? r.kind : undefined,
      csak_elfogadott: !!r.csak_elfogadott, ertek: num(r.ertek, 0, 10000000, 0),
      tipus: r.tipus === 'alap' ? 'alap' : 'bonusz', aktiv: r.aktiv !== false,
      max: num(r.max, 0, 100000, 0), kuszob: num(r.kuszob, 0, 100000, 0),
    });
  }
  return out;
}

// Európa/Budapest időzóna: 'ÉÉÉÉ-HH-NN' nap kezdete milliszekundumban
function bpOffset(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Budapest', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
function bpDayStart(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const g = Date.UTC(y, m - 1, d);
  return g - bpOffset(g - bpOffset(g));
}
const ymdOk = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

async function berSzemelyek(env) {
  const { results } = await env.DB.prepare(`SELECT u.id, u.discord_username, u.is_admin, u.is_supervisor, u.is_worker, r.rp_name, r.display_name, r.position, r.position_role, r.callsign
    FROM users u LEFT JOIN roster r ON r.discord_id = u.id WHERE u.is_worker = 1 OR u.is_supervisor = 1 OR u.is_admin = 1`).all();
  return results;
}

/** A bér kiszámítása egy időszakra. from/to: 'ÉÉÉÉ-HH-NN', mindkettő benne van. */
async function berSzamitas(env, cfg, from, to, onlyUser) {
  const t0 = bpDayStart(from), t1 = bpDayStart(addDays(to, 1));
  const now = Date.now();
  let people = await berSzemelyek(env);
  if (onlyUser) people = people.filter(p => p.id === onlyUser);
  const rows = new Map(people.map(p => [p.id, {
    discord_id: p.id, username: p.discord_username, nev: p.rp_name || p.display_name || p.discord_username,
    beosztas: p.position || '', position_role: p.position_role || '', callsign: p.callsign || '',
    tetelek: [], alap: 0, potlek: 0, bonusz: 0, osszeg: 0, orak: 0, figyelmeztetes: [],
  }]));
  const rules = cfg.szabalyok.filter(r => r.aktiv);
  const kinds = [...new Set(rules.filter(r => r.forras === 'post').map(r => r.kind).concat(rules.some(r => r.forras === 'szolgalati_ora') ? ['szolgalati'] : []))];

  // bejegyzések (a szolgálati naplóhoz kicsit tágabb ablak, mert a kezdete dönt)
  const posts = kinds.length ? (await env.DB.prepare(`SELECT id, kind, user_id, title, data, status, created_at FROM posts WHERE kind IN (${kinds.map((_, i) => '?' + (i + 3)).join(',')}) AND created_at >= ?1 AND created_at < ?2`)
    .bind(t0 - 3 * 864e5, t1 + 7 * 864e5, ...kinds).all()).results : [];
  const byKindUser = {};
  for (const p of posts) {
    if (!rows.has(p.user_id)) continue;
    let d = {}; try { d = JSON.parse(p.data || '{}'); } catch {}
    p.d = d;
    if (p.kind === 'szolgalati') {
      const day = String(d.kezdete || '').slice(0, 10);
      if (!(day >= from && day <= to)) continue;
    } else if (!(p.created_at >= t0 && p.created_at < t1)) continue;
    ((byKindUser[p.kind] ||= {})[p.user_id] ||= []).push(p);
  }

  // szolgálati órák: átfedések kiszűrése, felső korlát, kerekítés
  const oraUser = {};
  for (const [uid, list] of Object.entries(byKindUser.szolgalati || {})) {
    const iv = list.map(p => ({ p, a: Date.parse(p.d.kezdete + ':00Z'), b: Date.parse(p.d.vege + ':00Z') })).filter(x => x.a && x.b).sort((x, y) => x.a - y.a);
    let lastEnd = -Infinity, total = 0;
    const det = [];
    for (const x of iv) {
      let a = Math.max(x.a, lastEnd), b = x.b, jel = '';
      if (x.a < lastEnd) jel = 'átfedés egy másik bejegyzéssel – csak a nem átfedő részt számoltam';
      let min = Math.max(0, (b - a) / 6e4);
      if (min > cfg.max_ora_bejegyzes * 60) { min = cfg.max_ora_bejegyzes * 60; jel = `több mint ${cfg.max_ora_bejegyzes} óra – ${cfg.max_ora_bejegyzes} órával számoltam`; }
      min = Math.round(min / cfg.kerekites) * cfg.kerekites;
      lastEnd = Math.max(lastEnd, x.b);
      total += min;
      det.push({ id: x.p.id, cim: `${x.p.d.kezdete.replace('T', ' ')} → ${String(x.p.d.vege).replace('T', ' ')}`, mennyiseg: Math.round(min / 60 * 100) / 100, jel });
      if (jel) rows.get(uid).figyelmeztetes.push(`Szolgálati napló (${x.p.d.kezdete.slice(0, 10)}): ${jel}`);
    }
    oraUser[uid] = { ora: Math.round(total / 60 * 100) / 100, det };
  }

  const kozos = {};
  if (rules.some(r => r.forras === 'esemeny')) {
    const { results } = await env.DB.prepare(`SELECT b.user_id, e.id, e.title, e.start_time FROM bookings b JOIN events e ON e.id = b.event_id WHERE e.start_time >= ?1 AND e.start_time < ?2 AND e.start_time <= ?3`).bind(t0, t1, now).all();
    kozos.esemeny = results;
  }
  if (rules.some(r => r.forras === 'ticket')) {
    const { results } = await env.DB.prepare(`SELECT id, subject, claimed_by, closed_at FROM tickets WHERE status = 'closed' AND closed_at >= ?1 AND closed_at < ?2`).bind(t0, t1).all();
    kozos.ticket = results;
  }
  if (rules.some(r => r.forras === 'munkalap')) {
    const { results } = await env.DB.prepare(`SELECT id, szam, cim, felelos, dontes_at FROM munkalapok WHERE allapot = 'elfogadva' AND dontes_at >= ?1 AND dontes_at < ?2`).bind(t0, t1).all();
    kozos.munkalap = results;
  }
  if (rules.some(r => r.forras === 'projekt')) {
    const { results } = await env.DB.prepare(`SELECT t.user_id, p.id, p.name FROM projekt_tagok t JOIN projektek p ON p.id = t.project_id`).all();
    kozos.projekt = results;
  }

  for (const row of rows.values()) {
    const uid = row.discord_id;
    row.orak = oraUser[uid]?.ora || 0;
    for (const r of rules) {
      let det = [];
      if (r.forras === 'szolgalati_ora') det = oraUser[uid]?.det || [];
      else if (r.forras === 'post') det = (byKindUser[r.kind]?.[uid] || []).filter(p => !r.csak_elfogadott || p.status === 'approved')
        .map(p => ({ id: p.id, cim: p.title || KINDS[p.kind].label, mennyiseg: 1, ido: p.created_at }));
      else if (r.forras === 'esemeny') det = (kozos.esemeny || []).filter(x => x.user_id === uid).map(x => ({ id: x.id, cim: x.title, mennyiseg: 1, ido: x.start_time }));
      else if (r.forras === 'ticket') det = (kozos.ticket || []).filter(x => x.claimed_by === uid).map(x => ({ id: x.id, cim: x.subject, mennyiseg: 1, ido: x.closed_at }));
      else if (r.forras === 'munkalap') det = (kozos.munkalap || []).filter(x => x.felelos === uid).map(x => ({ id: x.id, cim: `${x.szam} – ${x.cim}`, mennyiseg: 1, ido: x.dontes_at }));
      else if (r.forras === 'projekt') det = (kozos.projekt || []).filter(x => x.user_id === uid).map(x => ({ id: x.id, cim: x.name, mennyiseg: 1 }));
      let menny = r.forras === 'szolgalati_ora' ? (oraUser[uid]?.ora || 0) : det.length;
      if (!menny) continue;
      let megj = '';
      if (r.kuszob && menny < r.kuszob) { row.tetelek.push({ szabaly: r.id, nev: r.nev, tipus: r.tipus, mennyiseg: menny, egyseg: BER_FORRASOK[r.forras].egyseg, egysegar: r.ertek, osszeg: 0, megj: `a küszöb ${r.kuszob} ${BER_FORRASOK[r.forras].egyseg}`, reszletek: det.slice(0, 60) }); continue; }
      if (r.max && menny > r.max) { megj = `legfeljebb ${r.max} ${BER_FORRASOK[r.forras].egyseg} számít`; menny = r.max; }
      const osszeg = Math.round(menny * r.ertek);
      row.tetelek.push({ szabaly: r.id, nev: r.nev, tipus: r.tipus, mennyiseg: menny, egyseg: BER_FORRASOK[r.forras].egyseg, egysegar: r.ertek, osszeg, megj, reszletek: det.slice(0, 60) });
      row[r.tipus === 'alap' ? 'alap' : 'bonusz'] += osszeg;
    }
    const aktiv = row.tetelek.length > 0;
    if (cfg.alapfizetes && aktiv && row.orak >= cfg.alap_min_ora) {
      row.tetelek.unshift({ szabaly: '_alap', nev: 'Alapfizetés', tipus: 'alap', mennyiseg: 1, egyseg: 'időszak', egysegar: cfg.alapfizetes, osszeg: cfg.alapfizetes, reszletek: [] });
      row.alap += cfg.alapfizetes;
    }
    const pct = cfg.potlek[row.position_role] || 0;
    if (pct && row.alap) row.potlek = Math.round(row.alap * pct / 100);
    row.potlek_szazalek = pct;
    row.osszeg = row.alap + row.potlek + row.bonusz;
  }
  const list = [...rows.values()].sort((a, b) => b.osszeg - a.osszeg || a.nev.localeCompare(b.nev, 'hu'));
  return { from, to, sorok: list, osszesen: list.reduce((a, r) => a + r.osszeg, 0) };
}

function periodDefault(cfg, ref = Date.now()) {
  const today = new Date(ref + bpOffset(ref)).toISOString().slice(0, 10);
  const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7;
  if (cfg.idoszak === 'honap') return { from: today.slice(0, 8) + '01', to: addDays(new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 1)).toISOString().slice(0, 10), -1) };
  const from = addDays(today, -dow);
  return { from, to: addDays(from, cfg.idoszak === 'ket_het' ? 13 : 6) };
}

// ── Cégadatok és cégkassza ──────────────────────────────────────────
const CEG_ALAP = { nev: 'Mezőkovácsházi Mérnökség', adoszam: '', adozasi_forma: 'MENTES', ado_szazalek: 0, cim: '', alapitva: '' };
function cegAdat(s) {
  let c = {};
  try { c = JSON.parse(s.ceg || '{}') || {}; } catch {}
  const o = { ...CEG_ALAP, ...c };
  if (o.adozasi_forma === 'MENTES') o.ado_szazalek = 0;
  return o;
}
const adoOf = (ceg, osszeg) => Math.round(Math.max(0, osszeg) * (ceg.ado_szazalek || 0) / 100);

async function kasszaAllapot(env) {
  const k = await one(env, `SELECT COALESCE(SUM(osszeg), 0) AS egyenleg, COALESCE(SUM(CASE WHEN osszeg > 0 AND tipus = 'bevetel' THEN osszeg END), 0) AS bevetel,
    COALESCE(SUM(CASE WHEN osszeg < 0 THEN -osszeg END), 0) AS kiadas, COALESCE(SUM(CASE WHEN tipus = 'toke' THEN osszeg END), 0) AS toke FROM kassza`);
  const b = await one(env, `SELECT COALESCE(SUM(osszeg), 0) AS ber, MAX(kifizetve_at) AS utolso, COUNT(*) AS db FROM ber_tetelek WHERE kifizetve = 1`);
  return { egyenleg: k.egyenleg - b.ber, bevetel: k.bevetel, egyeb_kiadas: k.kiadas, toke: k.toke, berre_kifizetve: b.ber, utolso_berfizetes: b.utolso || null, berfizetesek: b.db };
}

async function handleCeg(req, env) {
  await requireStaff(req, env);
  const ceg = cegAdat(await getSettings(env));
  const allapot = await kasszaAllapot(env);
  const { results: tetelek } = await env.DB.prepare('SELECT * FROM kassza ORDER BY ido DESC LIMIT 200').all();
  const { results: berek } = await env.DB.prepare(`SELECT f.id, f.szam, f.datum_tol, f.datum_ig, MAX(t.kifizetve_at) AS ido, SUM(t.osszeg) AS osszeg, COUNT(*) AS db
    FROM ber_tetelek t JOIN ber_futasok f ON f.id = t.futas_id WHERE t.kifizetve = 1 GROUP BY f.id ORDER BY ido DESC LIMIT 100`).all();
  return { ceg, ...allapot, tetelek, berek };
}

async function handleCegSet(req, env) {
  const user = await requireUser(req, env);
  if (!user.isAdmin) fail(403, 'A cégadatokat csak admin módosíthatja.');
  const b = await req.json();
  const ceg = {
    nev: clip(String(b.nev || '').trim(), 80) || CEG_ALAP.nev,
    adoszam: clip(String(b.adoszam || '').trim(), 30),
    adozasi_forma: b.adozasi_forma === 'ADOZO' ? 'ADOZO' : 'MENTES',
    ado_szazalek: Math.min(100, Math.max(0, Math.round(Number(b.ado_szazalek) * 10) / 10 || 0)),
    cim: clip(String(b.cim || '').trim(), 120),
    alapitva: ymdOk(b.alapitva) ? b.alapitva : '',
  };
  if (ceg.adozasi_forma === 'MENTES') ceg.ado_szazalek = 0;
  await setSettings(env, { ceg: JSON.stringify(ceg) });
  return { ok: true, ceg };
}

async function handleKasszaAdd(req, env) {
  const user = await requireUser(req, env);
  if (!user.isAdmin) fail(403, 'A kasszába csak admin könyvelhet.');
  const b = await req.json();
  const tipus = ['bevetel', 'kiadas', 'toke', 'korrekcio'].includes(b.tipus) ? b.tipus : fail(400, 'Ismeretlen tétel típus.');
  let osszeg = Math.round(Number(b.osszeg));
  if (!Number.isFinite(osszeg) || !osszeg || Math.abs(osszeg) > 1e11) fail(400, 'Adj meg egy összeget.');
  if (tipus === 'kiadas') osszeg = -Math.abs(osszeg);
  if (tipus === 'bevetel' || tipus === 'toke') osszeg = Math.abs(osszeg);
  const leiras = clip(String(b.leiras || '').trim(), 200);
  if (!leiras) fail(400, 'Írd le, miből van a tétel.');
  const nev = (await one(env, 'SELECT rp_name FROM roster WHERE discord_id = ?1', user.id))?.rp_name || user.username;
  await run(env, 'INSERT INTO kassza (id, tipus, osszeg, leiras, letrehozta, letrehozta_nev, ido) VALUES (?1,?2,?3,?4,?5,?6,?7)', crypto.randomUUID(), tipus, osszeg, leiras, user.id, nev, Date.now());
  return { ok: true, ...(await kasszaAllapot(env)) };
}

async function handleKasszaDelete(req, env) {
  const user = await requireUser(req, env);
  if (!user.isAdmin) fail(403, 'Csak admin törölhet.');
  const { id } = await req.json();
  await run(env, 'DELETE FROM kassza WHERE id = ?1', id);
  return { ok: true, ...(await kasszaAllapot(env)) };
}

async function handleBerBeallitas(req, env) {
  await requireStaff(req, env);
  const s = await getSettings(env);
  const g = roleGroups(s);
  return { ceg: cegAdat(s), kassza: await kasszaAllapot(env), cfg: berCfg(s), forrasok: BER_FORRASOK, kinds: Object.fromEntries(Object.entries(KINDS).filter(([, d]) => d.group !== 'feed' && d.group !== 'archiv').map(([k, d]) => [k, { label: d.label, status: !!d.status }])), positionRoles: g.positionRoles, alap_idoszak: periodDefault(berCfg(s)) };
}

async function handleBerBeallitasSet(req, env) {
  const user = await requireUser(req, env);
  if (!user.isAdmin) fail(403, 'A bérszabályokat csak admin módosíthatja.');
  const cfg = cleanBerCfg(await req.json());
  await setSettings(env, { ber: JSON.stringify(cfg) });
  return { ok: true, cfg };
}

function readPeriod(url) {
  const from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!ymdOk(from) || !ymdOk(to) || to < from) fail(400, 'Érvénytelen időszak.');
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 92) fail(400, 'Legfeljebb 3 hónapos időszakot lehet számolni.');
  return { from, to };
}

async function berAtfedes(env, from, to, kiveve) {
  const { results } = await env.DB.prepare(`SELECT id, szam, datum_tol, datum_ig FROM ber_futasok WHERE datum_tol <= ?2 AND datum_ig >= ?1 AND id != ?3`).bind(from, to, kiveve || '').all();
  return results;
}

async function handleBerElonezet(req, env) {
  await requireStaff(req, env);
  const { from, to } = readPeriod(new URL(req.url));
  const cfg = berCfg(await getSettings(env));
  const r = await berSzamitas(env, cfg, from, to);
  const ceg = cegAdat(await getSettings(env));
  for (const x of r.sorok) { x.ado = adoOf(ceg, x.osszeg); x.netto = x.osszeg - x.ado; }
  r.atfedes = await berAtfedes(env, from, to);
  return r;
}

async function handleBerFutasCreate(req, env) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  if (!ymdOk(b.from) || !ymdOk(b.to) || b.to < b.from) fail(400, 'Érvénytelen időszak.');
  const atf = await berAtfedes(env, b.from, b.to);
  if (atf.length && !b.force) fail(409, `Erre az időszakra már van bérjegyzék: ${atf.map(x => x.szam).join(', ')}. Ha mégis rögzíted, jelöld be a „Mégis rögzítem” lehetőséget.`);
  const sett = await getSettings(env);
  const cfg = berCfg(sett), ceg = cegAdat(sett);
  const calc = await berSzamitas(env, cfg, b.from, b.to);
  const kor = b.korrekciok || {};
  const sorok = calc.sorok.filter(r => r.osszeg > 0 || Number(kor[r.discord_id]?.osszeg));
  if (!sorok.length) fail(400, 'Ebben az időszakban senkinek nincs kifizetendő bére.');
  const year = b.from.slice(0, 4);
  const n = (await one(env, `SELECT COUNT(*) AS n FROM ber_futasok WHERE szam LIKE ?1`, `BJ-${year}-%`))?.n || 0;
  const szam = `BJ-${year}-${String(n + 1).padStart(3, '0')}`;
  const id = crypto.randomUUID(), now = Date.now();
  const nev = (await one(env, 'SELECT rp_name FROM roster WHERE discord_id = ?1', user.id))?.rp_name || user.username;
  let total = 0;
  const stmts = [];
  for (const r of sorok) {
    const k = Math.round(Number(kor[r.discord_id]?.osszeg) || 0);
    const ok = clip(String(kor[r.discord_id]?.ok || '').trim(), 200);
    if (k && !ok) fail(400, `${r.nev}: a korrekcióhoz indoklás kell.`);
    const osszeg = Math.max(0, r.osszeg + k), ado = adoOf(ceg, osszeg);
    total += osszeg;
    stmts.push(env.DB.prepare(`INSERT INTO ber_tetelek (id, futas_id, discord_id, nev, beosztas, alap, potlek, bonusz, korrekcio, korrekcio_ok, osszeg, ado, netto, reszletek) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)`)
      .bind(crypto.randomUUID(), id, r.discord_id, r.nev, r.beosztas, r.alap, r.potlek, r.bonusz, k, ok || null, osszeg, ado, osszeg - ado,
        JSON.stringify({ tetelek: r.tetelek.map(t => ({ ...t, reszletek: t.reszletek.slice(0, 30) })), orak: r.orak, potlek_szazalek: r.potlek_szazalek, figyelmeztetes: r.figyelmeztetes })));
  }
  stmts.unshift(env.DB.prepare(`INSERT INTO ber_futasok (id, szam, datum_tol, datum_ig, allapot, osszesen, letszam, megjegyzes, beallitas, letrehozta, letrehozta_nev, letrehozva) VALUES (?1,?2,?3,?4,'nyitott',?5,?6,?7,?8,?9,?10,?11)`)
    .bind(id, szam, b.from, b.to, total, sorok.length, clip(String(b.megjegyzes || ''), 500) || null, JSON.stringify({ ...cfg, ceg }), user.id, nev, now));
  await env.DB.batch(stmts);
  return { ok: true, id, szam };
}

async function futasOsszegzes(env, id) {
  const s = await one(env, `SELECT COUNT(*) AS n, SUM(kifizetve) AS fiz, SUM(osszeg) AS ossz, SUM(CASE WHEN kifizetve = 1 THEN osszeg ELSE 0 END) AS fizossz FROM ber_tetelek WHERE futas_id = ?1`, id);
  const allapot = s.n && s.fiz === s.n ? 'kifizetve' : (s.fiz ? 'reszben' : 'nyitott');
  await run(env, `UPDATE ber_futasok SET osszesen = ?2, letszam = ?3, allapot = ?4, lezarva = CASE WHEN ?4 = 'kifizetve' THEN COALESCE(lezarva, ?5) ELSE NULL END WHERE id = ?1`, id, s.ossz || 0, s.n || 0, allapot, Date.now());
  return { n: s.n || 0, kifizetve: s.fiz || 0, osszesen: s.ossz || 0, kifizetett: s.fizossz || 0, allapot };
}

async function handleBerFutasok(req, env) {
  await requireStaff(req, env);
  const { results } = await env.DB.prepare(`SELECT f.id, f.szam, f.datum_tol, f.datum_ig, f.allapot, f.osszesen, f.letszam, f.letrehozta_nev, f.letrehozva, f.lezarva,
    (SELECT COUNT(*) FROM ber_tetelek t WHERE t.futas_id = f.id AND t.kifizetve = 1) AS kifizetve,
    (SELECT COALESCE(SUM(osszeg), 0) FROM ber_tetelek t WHERE t.futas_id = f.id AND t.kifizetve = 1) AS kifizetett
    FROM ber_futasok f ORDER BY f.datum_tol DESC, f.letrehozva DESC LIMIT 200`).all();
  return results;
}

const tetelRow = t => { let r = {}; try { r = JSON.parse(t.reszletek || '{}'); } catch {} return { ...t, reszletek: r }; };

async function handleBerFutas(req, env) {
  await requireStaff(req, env);
  const id = new URL(req.url).searchParams.get('id');
  const f = await one(env, 'SELECT * FROM ber_futasok WHERE id = ?1', id);
  if (!f) fail(404, 'Nincs ilyen bérjegyzék.');
  const { results } = await env.DB.prepare('SELECT * FROM ber_tetelek WHERE futas_id = ?1 ORDER BY osszeg DESC, nev').bind(id).all();
  const { beallitas, ...meta } = f;
  let ceg = null;
  try { ceg = JSON.parse(beallitas || '{}').ceg || null; } catch {}
  return { ...meta, ceg: ceg || cegAdat(await getSettings(env)), kassza: await kasszaAllapot(env), tetelek: results.map(tetelRow) };
}

async function handleBerKifizet(req, env) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  const ids = Array.isArray(b.tetel_ids) ? b.tetel_ids.map(String).slice(0, 500) : [];
  if (!ids.length) fail(400, 'Nincs kijelölt tétel.');
  const f = await one(env, 'SELECT id FROM ber_futasok WHERE id = ?1', b.futas_id);
  if (!f) fail(404, 'Nincs ilyen bérjegyzék.');
  const nev = (await one(env, 'SELECT rp_name FROM roster WHERE discord_id = ?1', user.id))?.rp_name || user.username;
  const on = !!b.kifizetve, now = Date.now();
  await env.DB.batch(ids.map(tid => env.DB.prepare(`UPDATE ber_tetelek SET kifizetve = ?3, kifizetve_at = ?4, kifizetve_by = ?5 WHERE id = ?1 AND futas_id = ?2`)
    .bind(tid, f.id, on ? 1 : 0, on ? now : null, on ? nev : null)));
  const kassza = await kasszaAllapot(env);
  return { ok: true, ...(await futasOsszegzes(env, f.id)), egyenleg: kassza.egyenleg };
}

async function handleBerKorrekcio(req, env) {
  await requireStaff(req, env);
  const b = await req.json();
  const t = await one(env, 'SELECT * FROM ber_tetelek WHERE id = ?1', b.id);
  if (!t) fail(404, 'Nincs ilyen tétel.');
  if (t.kifizetve) fail(409, 'Kifizetett tételt nem lehet módosítani. Előbb vedd vissza a kifizetést.');
  const k = Math.round(Number(b.korrekcio) || 0), ok = clip(String(b.ok || '').trim(), 200);
  if (k && !ok) fail(400, 'A korrekcióhoz indoklás kell.');
  const osszeg = Math.max(0, t.alap + t.potlek + t.bonusz + k);
  let cegF = CEG_ALAP;
  try { cegF = JSON.parse((await one(env, 'SELECT beallitas FROM ber_futasok WHERE id = ?1', t.futas_id))?.beallitas || '{}').ceg || CEG_ALAP; } catch {}
  const ado = adoOf(cegF, osszeg);
  await run(env, 'UPDATE ber_tetelek SET korrekcio = ?2, korrekcio_ok = ?3, osszeg = ?4, ado = ?5, netto = ?6 WHERE id = ?1', t.id, k, k ? ok : null, osszeg, ado, osszeg - ado);
  return { ok: true, osszeg, ...(await futasOsszegzes(env, t.futas_id)) };
}

async function handleBerFutasTorles(req, env) {
  const user = await requireUser(req, env);
  if (!user.isAdmin) fail(403, 'Bérjegyzéket csak admin törölhet.');
  const { id } = await req.json();
  const paid = await one(env, 'SELECT COUNT(*) AS n FROM ber_tetelek WHERE futas_id = ?1 AND kifizetve = 1', id);
  if (paid?.n) fail(409, 'Ebből a bérjegyzékből már fizettél ki tételt, ezért nem törölhető.');
  await env.DB.batch([env.DB.prepare('DELETE FROM ber_tetelek WHERE futas_id = ?1').bind(id), env.DB.prepare('DELETE FROM ber_futasok WHERE id = ?1').bind(id)]);
  return { ok: true };
}

const ft = n => Math.round(n).toLocaleString('hu-HU').replace(/\u00a0/g, ' ') + ' Ft';

/** Kifizetési értesítő a dolgozóknak (privát üzenet a bottól) és összesítő a log csatornába. */
async function handleBerErtesit(req, env) {
  await requireStaff(req, env);
  const { futas_id } = await req.json();
  const f = await one(env, 'SELECT * FROM ber_futasok WHERE id = ?1', futas_id);
  if (!f) fail(404, 'Nincs ilyen bérjegyzék.');
  if (!botReady(env)) fail(400, 'A Discord bot nincs beállítva, ezért nem tudok privát üzenetet küldeni.');
  const { results } = await env.DB.prepare('SELECT * FROM ber_tetelek WHERE futas_id = ?1 AND kifizetve = 1 AND ertesitve = 0').bind(futas_id).all();
  let cegF = CEG_ALAP;
  try { cegF = JSON.parse(f.beallitas || '{}').ceg || cegAdat(await getSettings(env)); } catch {}
  let sent = 0, failed = [];
  for (const t0 of results) {
    const t = tetelRow(t0);
    const dm = await botTry(env, 'POST', '/users/@me/channels', { recipient_id: t.discord_id });
    if (!dm.ok) { failed.push(t.nev); continue; }
    const lines = (t.reszletek.tetelek || []).filter(x => x.osszeg).map(x => `• ${x.nev}: ${x.mennyiseg} ${x.egyseg} × ${ft(x.egysegar)} = **${ft(x.osszeg)}**`);
    if (t.potlek) lines.push(`• Beosztási pótlék (${t.reszletek.potlek_szazalek}%): **${ft(t.potlek)}**`);
    if (t.korrekcio) lines.push(`• Korrekció (${t.korrekcio_ok}): **${t.korrekcio > 0 ? '+' : ''}${ft(t.korrekcio)}**`);
    if (t.ado) lines.push(`• Levont adó: **−${ft(t.ado)}**`);
    const msg = await botTry(env, 'POST', `/channels/${dm.data.id}/messages`, { embeds: [{
      title: `💰 Fizetés kifizetve – ${f.szam}`,
      description: `Időszak: **${f.datum_tol.replace(/-/g, '.')}. – ${f.datum_ig.replace(/-/g, '.')}.**\n\n${lines.join('\n')}\n\n**Kifizetve: ${ft(t.netto ?? t.osszeg)}**`,
      color: 0x22c55e, footer: { text: `${cegF.nev}${cegF.adoszam ? ' · adószám: ' + cegF.adoszam : ''} · a részleteket a weboldalon, a Fizetésem oldalon látod` }, timestamp: new Date().toISOString(),
    }] });
    if (!msg.ok) { failed.push(t.nev); continue; }
    sent++;
    await run(env, 'UPDATE ber_tetelek SET ertesitve = 1 WHERE id = ?1', t.id);
  }
  return { ok: true, sent, failed };
}

/** Bevallás: az időszakban ténylegesen kifizetett bérek (kifizetés napja szerint) és a kassza mozgásai. */
async function handleBerBevallas(req, env) {
  const user = await requireStaff(req, env);
  const sp = new URL(req.url).searchParams, from = sp.get('from'), to = sp.get('to');
  if (!ymdOk(from) || !ymdOk(to) || to < from) fail(400, 'Érvénytelen időszak.');
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 400) fail(400, 'Legfeljebb egy évre lehet bevallást készíteni.');
  const t0 = bpDayStart(from), t1 = bpDayStart(addDays(to, 1));
  const { results: tet } = await env.DB.prepare(`SELECT t.discord_id, t.nev, t.beosztas, t.osszeg, COALESCE(t.ado, 0) AS ado, COALESCE(t.netto, t.osszeg) AS netto, t.alap, t.potlek, t.bonusz, t.korrekcio,
      t.kifizetve_at, t.kifizetve_by, f.id AS futas_id, f.szam, f.datum_tol, f.datum_ig
    FROM ber_tetelek t JOIN ber_futasok f ON f.id = t.futas_id WHERE t.kifizetve = 1 AND t.kifizetve_at >= ?1 AND t.kifizetve_at < ?2 ORDER BY t.kifizetve_at`).bind(t0, t1).all();
  const szemely = new Map();
  for (const t of tet) {
    const p = szemely.get(t.discord_id) || { discord_id: t.discord_id, nev: t.nev, beosztas: t.beosztas, db: 0, alap: 0, bonusz: 0, korrekcio: 0, brutto: 0, ado: 0, netto: 0, jegyzekek: [] };
    p.nev = t.nev; p.beosztas = t.beosztas || p.beosztas;
    p.db++; p.alap += t.alap + t.potlek; p.bonusz += t.bonusz; p.korrekcio += t.korrekcio; p.brutto += t.osszeg; p.ado += t.ado; p.netto += t.netto;
    p.jegyzekek.push(t.szam);
    szemely.set(t.discord_id, p);
  }
  const jegyz = new Map();
  for (const t of tet) {
    const j = jegyz.get(t.futas_id) || { id: t.futas_id, szam: t.szam, datum_tol: t.datum_tol, datum_ig: t.datum_ig, db: 0, brutto: 0, ado: 0, netto: 0, elso: t.kifizetve_at, utolso: t.kifizetve_at };
    j.db++; j.brutto += t.osszeg; j.ado += t.ado; j.netto += t.netto; j.utolso = Math.max(j.utolso, t.kifizetve_at);
    jegyz.set(t.futas_id, j);
  }
  const k = await one(env, `SELECT COALESCE(SUM(CASE WHEN tipus = 'bevetel' THEN osszeg END), 0) AS bevetel, COALESCE(SUM(CASE WHEN tipus = 'toke' THEN osszeg END), 0) AS toke,
    COALESCE(SUM(CASE WHEN osszeg < 0 THEN -osszeg END), 0) AS kiadas, COALESCE(SUM(CASE WHEN tipus = 'korrekcio' AND osszeg > 0 THEN osszeg END), 0) AS korr_plusz FROM kassza WHERE ido >= ?1 AND ido < ?2`, t0, t1);
  const elotte = await one(env, `SELECT (SELECT COALESCE(SUM(osszeg), 0) FROM kassza WHERE ido < ?1) - (SELECT COALESCE(SUM(osszeg), 0) FROM ber_tetelek WHERE kifizetve = 1 AND kifizetve_at < ?1) AS e`, t0);
  const brutto = tet.reduce((a, t) => a + t.osszeg, 0);
  const nyito = elotte?.e || 0;
  const zaro = nyito + k.bevetel + k.toke + k.korr_plusz - k.kiadas - brutto;
  return {
    from, to, ceg: cegAdat(await getSettings(env)),
    kiallito: (await one(env, 'SELECT rp_name FROM roster WHERE discord_id = ?1', user.id))?.rp_name || user.username,
    szemelyek: [...szemely.values()].sort((a, b) => b.brutto - a.brutto),
    jegyzekek: [...jegyz.values()],
    osszesen: { kifizetesek: tet.length, letszam: szemely.size, brutto, ado: tet.reduce((a, t) => a + t.ado, 0), netto: tet.reduce((a, t) => a + t.netto, 0) },
    kassza: { nyito, bevetel: k.bevetel, toke: k.toke, egyeb_kiadas: k.kiadas, korrekcio_plusz: k.korr_plusz, berkoltseg: brutto, zaro },
  };
}

async function handleBerSajat(req, env) {
  const user = await requireWorker(req, env);
  const cfg = berCfg(await getSettings(env));
  const { results } = await env.DB.prepare(`SELECT t.*, f.szam, f.datum_tol, f.datum_ig, f.letrehozta_nev, f.letrehozva FROM ber_tetelek t JOIN ber_futasok f ON f.id = t.futas_id WHERE t.discord_id = ?1 ORDER BY f.datum_tol DESC LIMIT 60`).bind(user.id).all();
  const per = periodDefault(cfg);
  const becsles = (await berSzamitas(env, cfg, per.from, per.to, user.id)).sorok[0] || null;
  const ceg = cegAdat(await getSettings(env));
  if (becsles) { becsles.ado = adoOf(ceg, becsles.osszeg); becsles.netto = becsles.osszeg - becsles.ado; }
  return {
    ceg: { nev: ceg.nev, adoszam: ceg.adoszam, adozasi_forma: ceg.adozasi_forma, ado_szazalek: ceg.ado_szazalek, cim: ceg.cim },
    idoszak: per, becsles,
    szabalyok: cfg.szabalyok.filter(r => r.aktiv).map(r => ({ nev: r.nev, tipus: r.tipus, ertek: r.ertek, egyseg: BER_FORRASOK[r.forras].egyseg, max: r.max, kuszob: r.kuszob })),
    alapfizetes: cfg.alapfizetes,
    jegyzekek: results.map(t => { const r = tetelRow(t); return { szam: t.szam, datum_tol: t.datum_tol, datum_ig: t.datum_ig, osszeg: t.osszeg, ado: t.ado || 0, netto: t.netto ?? t.osszeg, alap: t.alap, potlek: t.potlek, bonusz: t.bonusz, korrekcio: t.korrekcio, korrekcio_ok: t.korrekcio_ok, kifizetve: !!t.kifizetve, kifizetve_at: t.kifizetve_at, kifizetve_by: t.kifizetve_by, nev: t.nev, beosztas: t.beosztas, letrehozta_nev: t.letrehozta_nev, letrehozva: t.letrehozva, potlek_szazalek: r.reszletek.potlek_szazalek, tetelek: (r.reszletek.tetelek || []).map(x => ({ ...x, reszletek: undefined })) }; }),
  };
}

// ======================================================================
//  Közös segédek az új rendszerekhez
// ======================================================================
const bpLocal = ms => new Date(ms + bpOffset(ms)).toISOString().slice(0, 16);   // 'ÉÉÉÉ-HH-NNTÓÓ:PP' budapesti idő
const num0 = (v, min, max, def = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const jsonOr = (s, d) => { try { return JSON.parse(s || '') ?? d; } catch { return d; } };

async function szemely(env, uid) {
  if (!uid) return null;
  return one(env, `SELECT u.id, u.discord_username, u.avatar, u.roblox_id, u.is_worker, u.is_supervisor, u.is_admin,
    r.rp_name, r.display_name, r.callsign, r.position, r.position_role, r.quals, r.in_guild
    FROM users u LEFT JOIN roster r ON r.discord_id = u.id WHERE u.id = ?1`, uid);
}
const nevOf = p => p ? (p.rp_name || p.display_name || p.discord_username || '—') : '—';

/** Sorszám: PREFIX-ÉÉÉÉ-NNN (évente újrakezdve). */
async function kovSzam(env, table, prefix) {
  const ev = new Date(Date.now() + bpOffset(Date.now())).getUTCFullYear();
  const r = await one(env, `SELECT szam FROM ${table} WHERE szam LIKE ?1 ORDER BY szam DESC LIMIT 1`, `${prefix}-${ev}-%`);
  const n = r ? parseInt(r.szam.split('-').pop(), 10) + 1 : 1;
  return `${prefix}-${ev}-${String(n).padStart(3, '0')}`;
}

async function readKep(file) {
  if (!file || typeof file !== 'object' || !file.size) return null;
  if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) fail(400, 'Csak kép tölthető fel (jpg, png, gif, webp).');
  if (file.size > 8 * 1024 * 1024) fail(400, 'A kép legfeljebb 8 MB lehet.');
  const ext = file.type.split('/')[1].replace('jpeg', 'jpg');
  return { name: `mk_${Date.now()}.${ext}`, blob: new Blob([await file.arrayBuffer()], { type: file.type }) };
}

async function readBody(req) {
  const ct = req.headers.get('Content-Type') || '';
  if (ct.includes('multipart/form-data')) {
    const form = await req.formData();
    const b = {};
    for (const [k, v] of form.entries()) b[k] = v;
    return b;
  }
  return req.json().catch(() => fail(400, 'Hibás kérés.'));
}

// Csatolt képek kiszolgálása (a Discord-üzenet mellékletéből, aláírt linkkel)
const KEP_FORRAS = {
  munkalap: { table: 'munkalapok', key: 'kep_key', msg: 'kep_msg_id' },
  lakossagi: { table: 'lakossagi', key: 'discord_key', msg: 'discord_message_id' },
  utinfo: { table: 'lezarasok', key: 'discord_key', msg: 'discord_message_id' },
  jarmu: { table: 'jarmu_naplo', key: 'kep_key', msg: 'kep_msg_id' },
};
async function kepUrl(env, origin, t, id) {
  return `${origin}/kep?t=${t}&id=${encodeURIComponent(id)}&sig=${(await hmac(env.JWT_SECRET, `kep:${t}:${id}`)).slice(0, 24)}`;
}
async function handleKep(req, env) {
  const url = new URL(req.url);
  const t = url.searchParams.get('t'), id = url.searchParams.get('id') || '';
  const f = KEP_FORRAS[t];
  if (!f) fail(404, 'Nincs ilyen kép.');
  if (url.searchParams.get('sig') !== (await hmac(env.JWT_SECRET, `kep:${t}:${id}`)).slice(0, 24)) fail(403, 'Érvénytelen link');
  const row = await one(env, `SELECT ${f.key} AS k, ${f.msg} AS m FROM ${f.table} WHERE id=?1`, id);
  const msg = row && await whGetMessage(env, row.k, row.m);
  const att = msg?.attachments?.[0]?.url || msg?.embeds?.[0]?.image?.url;
  if (!att) fail(404, 'A kép nem érhető el.');
  return new Response(null, { status: 302, headers: { Location: att, 'Cache-Control': 'private, max-age=3600' } });
}

/** Bejegyzés létrehozása a szerver oldalról (pl. a szolgálatból automatikusan). */
async function insertPost(env, who, kind, fields) {
  const def = KINDS[kind];
  const data = {};
  let title = '', body = '';
  for (const f of def.fields) {
    const v = fields[f.k];
    if (v === undefined || v === null || v === '') continue;
    if (f.k === 'title') title = clip(v, 200);
    else if (f.k === 'body') body = clip(v, 3500);
    else data[f.k] = clip(String(v), f.type === 'textarea' ? 1000 : 120);
  }
  data._uid = who.id;
  if (who.avatar) data._av = who.avatar;
  if (fields._auto) data._auto = fields._auto;
  const now = Date.now();
  const post = { id: uuid(), kind, user_id: who.id, username: who.discord_username || who.username, title: postTitle(def, data, title), body, data: JSON.stringify(data), status: def.status ? 'pending' : null, created_at: now };
  const sent = await whSend(env, def.wh, postEmbed(env, def, post), null, postButtons(post));
  await run(env, `INSERT INTO posts (id, kind, user_id, username, title, body, data, status, has_image, discord_key, discord_message_id, created_at, updated_at)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,0,?9,?10,?11,?11)`,
    post.id, kind, post.user_id, post.username, post.title, body, post.data, post.status, sent?.key || null, sent?.messageId || null, now);
  return post.id;
}

// ======================================================================
//  1) Szolgálat – szolgálatba lépés / kilépés, élő lista a Discordon
// ======================================================================
const SZOLG_MAX_ORA = 12;

async function aktivSzolgalatok(env) {
  return all(env, `SELECT s.*, r.callsign, r.rp_name, r.position, u.discord_username, u.avatar, j.rendszam, t.nev AS jarmu_tipus
    FROM szolgalat s LEFT JOIN roster r ON r.discord_id = s.user_id LEFT JOIN users u ON u.id = s.user_id
    LEFT JOIN jarmuvek j ON j.id = s.jarmu_id LEFT JOIN jarmu_tipusok t ON t.id = j.tipus_id
    WHERE s.vege IS NULL ORDER BY s.kezdete`);
}

function szolgalatEmbed(env, list) {
  const lines = list.map(s => `🟢 ${s.callsign ? `\`${s.callsign}\` ` : ''}**${s.rp_name || s.discord_username || s.nev}**${s.position ? ` · ${s.position}` : ''} — ${dts(s.kezdete, 'R')}${s.rendszam ? ` · 🚐 \`${s.rendszam}\`` : ''}${s.forras === 'jatek' ? ' · 🎮' : ''}`);
  return {
    author: { name: '🦺  Szolgálatban', icon_url: logoUrl(env), url: `${siteUrl(env)}/dolgozo.html#szolgalat` },
    title: list.length ? `${list.length} fő van most szolgálatban` : 'Most senki sincs szolgálatban',
    description: clip(lines.join('\n') || '*A szolgálatba lépés a weboldalon, a Dolgozói panelen történik.*', 4000),
    color: list.length ? 0x22c55e : 0x64748b,
    footer: brandFooter(env, 'élő lista • frissítve'), timestamp: new Date().toISOString(),
  };
}

async function refreshSzolgalatLista(env) {
  const wh = webhookUrl(env, 'szolgalatban');
  if (!wh) return;
  const s = await getSettings(env);
  const body = JSON.stringify({ username: BRAND, avatar_url: logoUrl(env), embeds: [szolgalatEmbed(env, await aktivSzolgalatok(env))], allowed_mentions: { parse: [] } });
  if (s.szolg_msg_id && s.szolg_msg_key === wh.key) {
    const r = await discordFetch(`${wh.url}/messages/${s.szolg_msg_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
    if (r.ok) return;
  }
  const r = await discordFetch(`${wh.url}?wait=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  if (r.ok) await setSettings(env, { szolg_msg_id: (await r.json()).id, szolg_msg_key: wh.key });
}

/** Egy szolgálat lezárása: szolgálati napló bejegyzés + járműnapló. */
async function szolgalatLezar(env, sz, { vege = Date.now(), body, megjegyzes, km_veg, utvonal, lezarta, auto } = {}) {
  vege = Math.max(sz.kezdete, Math.min(vege, sz.kezdete + SZOLG_MAX_ORA * 3600e3));
  let postId = null;
  const perc = (vege - sz.kezdete) / 6e4;
  if (perc >= 1) {
    const who = await szemely(env, sz.user_id) || { id: sz.user_id, discord_username: sz.nev };
    const jarmu = sz.jarmu_id ? await one(env, 'SELECT rendszam FROM jarmuvek WHERE id=?1', sz.jarmu_id) : null;
    const megj = [megjegyzes, jarmu ? `Jármű: ${jarmu.rendszam}${utvonal ? ` – ${utvonal}` : ''}` : '', auto ? `Automatikusan lezárva: ${auto}` : '', lezarta ? `Lezárta: ${lezarta}` : ''].filter(Boolean).join('\n');
    postId = await insertPost(env, who, 'szolgalati', {
      kezdete: bpLocal(sz.kezdete), vege: bpLocal(vege),
      body: body || 'Szolgálat (a weboldalon indított szolgálatból)', megjegyzes: megj, _auto: 'szolgalat',
    });
  }
  await run(env, 'UPDATE szolgalat SET vege=?2, post_id=?3, megjegyzes=?4, lezarta=?5, km_veg=?6 WHERE id=?1',
    sz.id, vege, postId, clip(body || megjegyzes || '', 1000), lezarta || null, km_veg ?? null);
  if (sz.jarmu_id && (km_veg || utvonal)) {
    const j = await one(env, 'SELECT * FROM jarmuvek WHERE id=?1', sz.jarmu_id);
    if (j) {
      const kmV = km_veg ? Number(km_veg) : null;
      const kmK = sz.km_kezd ?? j.km;
      await run(env, `INSERT INTO jarmu_naplo (id, jarmu_id, user_id, nev, tipus, honnan, hova, km_kezd, km_veg, km, leiras, ido, szolgalat_id) VALUES (?1,?2,?3,?4,'ut',?5,?6,?7,?8,?9,?10,?11,?12)`,
        uuid(), j.id, sz.user_id, sz.nev, '', clip(utvonal || '', 200), kmK, kmV, kmV != null && kmK != null ? Math.max(0, kmV - kmK) : null, 'Szolgálat közbeni út', vege, sz.id);
      if (kmV != null && kmV >= (j.km || 0)) await run(env, 'UPDATE jarmuvek SET km=?2, frissitve=?3 WHERE id=?1', j.id, kmV, Date.now());
    }
  }
  return postId;
}

/** A túl régóta nyitva felejtett szolgálatok lezárása (lustán, kéréskor). */
async function szolgalatTakaritas(env) {
  const regi = await all(env, 'SELECT * FROM szolgalat WHERE vege IS NULL AND kezdete < ?1', Date.now() - SZOLG_MAX_ORA * 3600e3);
  for (const sz of regi) await szolgalatLezar(env, sz, { vege: sz.kezdete + SZOLG_MAX_ORA * 3600e3, auto: `${SZOLG_MAX_ORA} óra után nem lépett ki` });
  return regi.length;
}

async function handleSzolgalat(req, env, ctx) {
  const user = await requireWorker(req, env);
  if (await szolgalatTakaritas(env)) ctx.waitUntil(refreshSzolgalatLista(env));
  const lista = await aktivSzolgalatok(env);
  const sajat = await all(env, 'SELECT s.*, j.rendszam FROM szolgalat s LEFT JOIN jarmuvek j ON j.id=s.jarmu_id WHERE s.user_id=?1 ORDER BY s.kezdete DESC LIMIT 15', user.id);
  const jarmuvek = await all(env, `SELECT j.id, j.rendszam, j.km, j.felelos, t.nev AS tipus FROM jarmuvek j LEFT JOIN jarmu_tipusok t ON t.id=j.tipus_id WHERE j.allapot='aktiv' ORDER BY (j.felelos=?1) DESC, j.rendszam`, user.id);
  const het = bpDayStart(addDays(bpLocal(Date.now()).slice(0, 10), -6));
  const heti = await one(env, 'SELECT SUM(MIN(COALESCE(vege, ?2), kezdete + ?3) - kezdete) AS ms FROM szolgalat WHERE user_id=?1 AND kezdete>=?4', user.id, Date.now(), SZOLG_MAX_ORA * 3600e3, het);
  return {
    aktiv: lista.find(s => s.user_id === user.id) || null,
    lista: lista.map(s => ({ id: s.id, user_id: s.user_id, nev: s.rp_name || s.discord_username || s.nev, callsign: s.callsign, position: s.position, kezdete: s.kezdete, rendszam: s.rendszam, jarmu_tipus: s.jarmu_tipus, forras: s.forras, avatar: s.avatar })),
    sajat, jarmuvek, heti_ora: Math.round((heti?.ms || 0) / 36e3) / 100, max_ora: SZOLG_MAX_ORA,
  };
}

async function szolgalatBe(env, ctx, uid, { jarmu_id, megjegyzes, forras = 'web' }) {
  const p = await szemely(env, uid);
  if (!p) fail(404, 'Nincs ilyen dolgozó.');
  if (await one(env, 'SELECT id FROM szolgalat WHERE user_id=?1 AND vege IS NULL', uid)) fail(409, 'Már szolgálatban vagy.');
  let j = null;
  if (jarmu_id) {
    j = await one(env, 'SELECT * FROM jarmuvek WHERE id=?1', jarmu_id);
    if (!j) fail(404, 'Nincs ilyen jármű.');
    if (j.allapot !== 'aktiv') fail(409, `A(z) ${j.rendszam} most nem használható (${j.allapot}).`);
    const foglalt = await one(env, `SELECT s.nev FROM szolgalat s WHERE s.jarmu_id=?1 AND s.vege IS NULL`, j.id);
    if (foglalt) fail(409, `A(z) ${j.rendszam} jelenleg ${foglalt.nev} szolgálatában van.`);
  }
  const id = uuid();
  await run(env, 'INSERT INTO szolgalat (id, user_id, nev, kezdete, jarmu_id, forras, megjegyzes, km_kezd) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)',
    id, uid, nevOf(p), Date.now(), j?.id || null, forras, clip(megjegyzes || '', 300), j ? j.km : null);
  ctx.waitUntil(refreshSzolgalatLista(env));
  return id;
}

async function handleSzolgalatBe(req, env, ctx) {
  const user = await requireWorker(req, env);
  const b = await req.json();
  const id = await szolgalatBe(env, ctx, user.id, { jarmu_id: b.jarmu_id, megjegyzes: b.megjegyzes });
  return { ok: true, id };
}

async function handleSzolgalatKi(req, env, ctx) {
  const user = await requireWorker(req, env);
  const b = await req.json();
  let sz;
  if (b.id && b.id !== 'sajat') {
    if (!user.isStaff) fail(403, 'Más szolgálatát csak a vezetőség zárhatja le.');
    sz = await one(env, 'SELECT * FROM szolgalat WHERE id=?1 AND vege IS NULL', b.id);
  } else sz = await one(env, 'SELECT * FROM szolgalat WHERE user_id=?1 AND vege IS NULL', user.id);
  if (!sz) fail(404, 'Nincs nyitott szolgálat.');
  const mas = sz.user_id !== user.id;
  if (!mas && !String(b.body || '').trim()) fail(400, 'Írd le röviden, mit csináltál a szolgálat alatt.');
  if (b.km_veg !== undefined && b.km_veg !== '' && !(Number(b.km_veg) >= 0)) fail(400, 'A kilométeróra állása szám legyen.');
  const postId = await szolgalatLezar(env, sz, {
    body: mas ? (b.body || 'A vezetőség zárta le a szolgálatot.') : b.body, megjegyzes: b.megjegyzes,
    km_veg: b.km_veg === '' || b.km_veg === undefined ? null : Number(b.km_veg), utvonal: b.utvonal,
    lezarta: mas ? user.username : null,
  });
  ctx.waitUntil(refreshSzolgalatLista(env));
  return { ok: true, post_id: postId, rovid: !postId };
}

async function handleSzolgalatNaplo(req, env) {
  await requireStaff(req, env);
  const url = new URL(req.url);
  const from = url.searchParams.get('from'), to = url.searchParams.get('to');
  const t0 = ymdOk(from) ? bpDayStart(from) : Date.now() - 14 * 864e5;
  const t1 = ymdOk(to) ? bpDayStart(addDays(to, 1)) : Date.now() + 864e5;
  const rows = await all(env, `SELECT s.*, j.rendszam FROM szolgalat s LEFT JOIN jarmuvek j ON j.id=s.jarmu_id WHERE s.kezdete>=?1 AND s.kezdete<?2 ORDER BY s.kezdete DESC LIMIT 500`, t0, t1);
  return { rows };
}

// ── Játék-integráció (Roblox HttpService → API, titkos kulccsal) ──────
async function requireGame(req, env) {
  const key = req.headers.get('X-Game-Key') || '';
  if (!env.GAME_KEY || key.length < 16 || key !== env.GAME_KEY) fail(401, 'Érvénytelen játékkulcs.');
}
async function gameUser(env, b) {
  const rid = b.roblox_id ? String(b.roblox_id) : '';
  const did = b.discord_id ? String(b.discord_id) : '';
  const u = rid ? await one(env, 'SELECT id FROM users WHERE roblox_id=?1', rid) : did ? await one(env, 'SELECT id FROM users WHERE id=?1', did) : null;
  if (!u) fail(404, 'Ez a játékos nincs összekötve a weboldallal (Roblox ID nincs a profiljához rendelve).');
  return u.id;
}
async function handleJatekSzolgalat(req, env, ctx) {
  await requireGame(req, env);
  const b = await req.json();
  const uid = await gameUser(env, b);
  if (b.action === 'be') {
    let jarmu_id = null;
    if (b.rendszam) jarmu_id = (await one(env, 'SELECT id FROM jarmuvek WHERE rendszam=?1', normRendszam(b.rendszam)))?.id || null;
    const id = await szolgalatBe(env, ctx, uid, { jarmu_id, forras: 'jatek' });
    return { ok: true, id };
  }
  if (b.action === 'ki') {
    const sz = await one(env, 'SELECT * FROM szolgalat WHERE user_id=?1 AND vege IS NULL', uid);
    if (!sz) return { ok: true, nem_volt: true };
    await szolgalatLezar(env, sz, { body: clip(b.body || 'Szolgálat a játékban', 1000), km_veg: b.km != null ? Number(b.km) : null });
    ctx.waitUntil(refreshSzolgalatLista(env));
    return { ok: true };
  }
  if (b.action === 'allapot') return { ok: true, szolgalatban: !!(await one(env, 'SELECT id FROM szolgalat WHERE user_id=?1 AND vege IS NULL', uid)) };
  fail(400, 'Ismeretlen művelet (be / ki / allapot).');
}

// ======================================================================
//  2) Munkalapok
// ======================================================================
const ML_ALLAPOT = { nyitott: '⚪ Nyitott – bárki átveheti', kiosztva: '🔵 Kiosztva', folyamatban: '🟡 Folyamatban', kesz: '🟣 Elkészült – jóváhagyásra vár', elfogadva: '🟢 Elfogadva', torolve: '⛔ Visszavonva' };
const ML_PRIO = { alacsony: '🟢 Alacsony', normal: '🟡 Normál', surgos: '🔴 Sürgős' };
const ML_SZIN = { nyitott: 0x94a3b8, kiosztva: 0x3b82f6, folyamatban: 0xf59e0b, kesz: 0xa855f7, elfogadva: 0x22c55e, torolve: 0x475569 };

function munkalapEmbed(env, m) {
  const f = [
    { name: 'Állapot', value: ML_ALLAPOT[m.allapot] || m.allapot, inline: true },
    { name: 'Prioritás', value: ML_PRIO[m.prioritas] || m.prioritas, inline: true },
    { name: 'Felelős', value: m.felelos ? `<@${m.felelos}>` : '—', inline: true },
  ];
  if (m.helyszin) f.push({ name: '📍 Helyszín', value: clip(m.helyszin, 200), inline: true });
  if (m.hatarido) f.push({ name: '⏰ Határidő', value: m.hatarido.replace('T', ' '), inline: true });
  if (m.jelentes) f.push({ name: 'Elvégzett munka', value: clip(m.jelentes, 1000), inline: false });
  if (m.dontes_megj) f.push({ name: m.allapot === 'elfogadva' ? 'Jóváhagyó megjegyzése' : 'Visszaküldés oka', value: clip(m.dontes_megj, 1000), inline: false });
  return {
    author: { name: `🛠️  Munkalap · ${m.szam}`, icon_url: logoUrl(env), url: `${siteUrl(env)}/dolgozo.html#munkalapok/${m.id}` },
    title: clip(m.cim, 256), url: `${siteUrl(env)}/dolgozo.html#munkalapok/${m.id}`,
    description: clip(m.leiras || '', 3000) || undefined, color: ML_SZIN[m.allapot] || 0x94a3b8, fields: f,
    footer: brandFooter(env, `kiadta: ${m.kiadta_nev || '—'}`), timestamp: new Date(m.letrehozva).toISOString(),
  };
}
async function munkalapFrissit(env, id) {
  const m = await one(env, 'SELECT * FROM munkalapok WHERE id=?1', id);
  if (m?.discord_message_id) await whEdit(env, m.discord_key, m.discord_message_id, munkalapEmbed(env, m));
  return m;
}
async function loadMunkalap(env, id) {
  const m = await one(env, 'SELECT * FROM munkalapok WHERE id=?1', id || '');
  if (!m || m.allapot === 'torolve') fail(404, 'Nincs ilyen munkalap.');
  return m;
}
async function serMunkalap(env, origin, m) {
  return { ...m, discord_key: undefined, discord_message_id: undefined, kep_key: undefined, kep_msg_id: undefined, kep_url: m.kep_msg_id ? await kepUrl(env, origin, 'munkalap', m.id) : null };
}

async function handleMunkalapok(req, env) {
  const user = await requireWorker(req, env);
  const url = new URL(req.url);
  const id = url.searchParams.get('id');
  if (id) {
    const m = await loadMunkalap(env, id);
    return { munkalap: await serMunkalap(env, url.origin, m) };
  }
  const rows = await all(env, `SELECT * FROM munkalapok WHERE allapot != 'torolve' AND (allapot != 'elfogadva' OR dontes_at > ?1) ORDER BY CASE allapot WHEN 'kesz' THEN 0 WHEN 'folyamatban' THEN 1 WHEN 'kiosztva' THEN 2 WHEN 'nyitott' THEN 3 ELSE 4 END, CASE prioritas WHEN 'surgos' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, letrehozva DESC LIMIT 300`, Date.now() - 30 * 864e5);
  const dolgozok = user.isStaff ? (await berSzemelyek(env)).map(p => ({ id: p.id, nev: p.rp_name || p.display_name || p.discord_username, callsign: p.callsign })) : [];
  return { rows: await Promise.all(rows.map(m => serMunkalap(env, url.origin, m))), dolgozok, en: user.id, staff: user.isStaff };
}

async function munkalapLetrehoz(env, user, b) {
  const cim = clip(String(b.cim || '').trim(), 150);
  if (!cim) fail(400, 'Add meg a munkalap címét.');
  const prioritas = ML_PRIO[b.prioritas] ? b.prioritas : 'normal';
  let felelos = null, felelos_nev = null;
  if (b.felelos) { const p = await szemely(env, String(b.felelos)); if (!p) fail(404, 'Nincs ilyen dolgozó.'); felelos = p.id; felelos_nev = nevOf(p); }
  if (b.hatarido && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(b.hatarido)) fail(400, 'Érvénytelen határidő.');
  const m = {
    id: uuid(), szam: await kovSzam(env, 'munkalapok', 'MK-ML'), cim, leiras: clip(b.leiras || '', 3000), helyszin: clip(b.helyszin || '', 200),
    x: b.x != null && b.x !== '' ? num0(b.x, -1e6, 1e6) : null, z: b.z != null && b.z !== '' ? num0(b.z, -1e6, 1e6) : null,
    prioritas, allapot: felelos ? 'kiosztva' : 'nyitott', kiadta: user.id, kiadta_nev: user.username, felelos, felelos_nev,
    hatarido: b.hatarido || null, letrehozva: Date.now(), forras: b.forras || null,
  };
  const sent = await whSend(env, 'feladatok', munkalapEmbed(env, m), null, [{ label: 'Megnyitás', url: `${siteUrl(env)}/dolgozo.html#munkalapok/${m.id}` }]);
  await run(env, `INSERT INTO munkalapok (id, szam, cim, leiras, helyszin, x, z, prioritas, allapot, kiadta, kiadta_nev, felelos, felelos_nev, hatarido, letrehozva, frissitve, forras, discord_key, discord_message_id)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?15,?16,?17,?18)`,
    m.id, m.szam, m.cim, m.leiras, m.helyszin, m.x, m.z, m.prioritas, m.allapot, m.kiadta, m.kiadta_nev, m.felelos, m.felelos_nev, m.hatarido, m.letrehozva, m.forras, sent?.key || null, sent?.messageId || null);
  if (felelos) await dm(env, felelos, { title: `🛠️ Új munkalap: ${m.szam}`, description: `**${m.cim}**\n${clip(m.leiras, 500)}\n\n[Megnyitás](${siteUrl(env)}/dolgozo.html#munkalapok/${m.id})`, color: 0x3b82f6, footer: brandFooter(env) });
  return m;
}

async function dm(env, uid, embed) {
  if (!botReady(env)) return false;
  const ch = await botTry(env, 'POST', '/users/@me/channels', { recipient_id: uid });
  if (!ch.ok) return false;
  const r = await botTry(env, 'POST', `/channels/${ch.data.id}/messages`, { embeds: [embed], allowed_mentions: { parse: [] } });
  return r.ok;
}

async function handleMunkalapUj(req, env) {
  const user = await requireStaff(req, env);
  const m = await munkalapLetrehoz(env, user, await req.json());
  return { ok: true, id: m.id, szam: m.szam };
}

async function handleMunkalapMuvelet(req, env) {
  const user = await requireWorker(req, env);
  const b = await readBody(req);
  const m = await loadMunkalap(env, b.id);
  const now = Date.now();
  const sajat = m.felelos === user.id;
  switch (b.muvelet) {
    case 'atvesz': {
      if (!(m.allapot === 'nyitott' || (m.allapot === 'kiosztva' && sajat))) fail(409, m.allapot === 'kiosztva' ? 'Ezt a munkalapot másnak osztották ki.' : 'Ez a munkalap már nem vehető át.');
      const p = await szemely(env, user.id);
      await run(env, `UPDATE munkalapok SET allapot='folyamatban', felelos=?2, felelos_nev=?3, atvett_at=?4, frissitve=?4 WHERE id=?1`, m.id, user.id, nevOf(p), now);
      break;
    }
    case 'lemond': {
      if (!sajat && !user.isStaff) fail(403, 'Csak a felelős vagy a vezetőség adhatja vissza.');
      if (!['kiosztva', 'folyamatban'].includes(m.allapot)) fail(409, 'Ez a munkalap most nem adható vissza.');
      await run(env, `UPDATE munkalapok SET allapot='nyitott', felelos=NULL, felelos_nev=NULL, atvett_at=NULL, frissitve=?2 WHERE id=?1`, m.id, now);
      break;
    }
    case 'kesz': {
      if (!sajat) fail(403, 'Csak a felelős jelentheti késznek.');
      if (m.allapot !== 'folyamatban') fail(409, 'Előbb vedd át a munkalapot.');
      const jel = clip(String(b.jelentes || '').trim(), 2000);
      if (!jel) fail(400, 'Írd le, mit végeztél el.');
      const kep = await readKep(b.file);
      let sent = null;
      if (kep) sent = await whSend(env, 'feladatok', { author: { name: `📷  ${m.szam} · elkészült`, icon_url: logoUrl(env) }, title: clip(m.cim, 256), description: clip(jel, 1500), color: 0xa855f7, image: { url: `attachment://${kep.name}` }, footer: brandFooter(env, nevOf(await szemely(env, user.id))), timestamp: new Date().toISOString() }, kep);
      await run(env, `UPDATE munkalapok SET allapot='kesz', jelentes=?2, kesz_at=?3, frissitve=?3, kep_key=COALESCE(?4, kep_key), kep_msg_id=COALESCE(?5, kep_msg_id), dontes_megj=NULL WHERE id=?1`, m.id, jel, now, sent?.key || null, sent?.messageId || null);
      break;
    }
    case 'dontes': {
      if (!user.isStaff) fail(403, 'Ehhez vezetői jogosultság kell.');
      if (m.allapot !== 'kesz') fail(409, 'Csak elkészült munkalapot lehet elbírálni.');
      const ok = b.elfogad === true || b.elfogad === 'true';
      if (!ok && !String(b.megj || '').trim()) fail(400, 'Írd meg, miért küldöd vissza.');
      await run(env, `UPDATE munkalapok SET allapot=?2, dontes_at=?3, dontes_by=?4, dontes_megj=?5, frissitve=?3 WHERE id=?1`, m.id, ok ? 'elfogadva' : 'folyamatban', now, user.username, clip(b.megj || '', 1000) || null);
      if (m.felelos) await dm(env, m.felelos, { title: ok ? `✅ Elfogadva: ${m.szam}` : `↩️ Visszaküldve: ${m.szam}`, description: `**${m.cim}**${b.megj ? `\n> ${clip(b.megj, 500)}` : ''}\n\n[Megnyitás](${siteUrl(env)}/dolgozo.html#munkalapok/${m.id})`, color: ok ? 0x22c55e : 0xf59e0b, footer: brandFooter(env) });
      if (m.forras && ok) await run(env, `UPDATE lakossagi SET allapot='megoldva', frissitve=?2 WHERE id=?1`, m.forras, now);
      break;
    }
    case 'kiad': {
      if (!user.isStaff) fail(403, 'Ehhez vezetői jogosultság kell.');
      if (['kesz', 'elfogadva'].includes(m.allapot)) fail(409, 'Elkészült munkalapot már nem lehet újra kiosztani.');
      if (!b.felelos) { await run(env, `UPDATE munkalapok SET allapot='nyitott', felelos=NULL, felelos_nev=NULL, frissitve=?2 WHERE id=?1`, m.id, now); break; }
      const p = await szemely(env, String(b.felelos));
      if (!p) fail(404, 'Nincs ilyen dolgozó.');
      await run(env, `UPDATE munkalapok SET allapot='kiosztva', felelos=?2, felelos_nev=?3, atvett_at=NULL, frissitve=?4 WHERE id=?1`, m.id, p.id, nevOf(p), now);
      await dm(env, p.id, { title: `🛠️ Munkalapot kaptál: ${m.szam}`, description: `**${m.cim}**\n${clip(m.leiras || '', 500)}\n\n[Megnyitás](${siteUrl(env)}/dolgozo.html#munkalapok/${m.id})`, color: 0x3b82f6, footer: brandFooter(env) });
      break;
    }
    case 'szerkeszt': {
      if (!user.isStaff) fail(403, 'Ehhez vezetői jogosultság kell.');
      const cim = clip(String(b.cim || m.cim).trim(), 150);
      await run(env, `UPDATE munkalapok SET cim=?2, leiras=?3, helyszin=?4, prioritas=?5, hatarido=?6, frissitve=?7 WHERE id=?1`, m.id, cim, clip(b.leiras ?? m.leiras ?? '', 3000), clip(b.helyszin ?? m.helyszin ?? '', 200), ML_PRIO[b.prioritas] ? b.prioritas : m.prioritas, b.hatarido ?? m.hatarido, now);
      break;
    }
    case 'torol': {
      if (!user.isStaff) fail(403, 'Ehhez vezetői jogosultság kell.');
      await run(env, `UPDATE munkalapok SET allapot='torolve', frissitve=?2 WHERE id=?1`, m.id, now);
      break;
    }
    default: fail(400, 'Ismeretlen művelet.');
  }
  await munkalapFrissit(env, m.id);
  return { ok: true };
}

// ======================================================================
//  3) Élő útinfó – lezárások térképen
// ======================================================================
const LZ_TIPUS = { teljes: '⛔ Teljes útlezárás', felszakasz: '🚧 Félpályás lezárás', sebesseg: '🐢 Sebességkorlátozás', tereles: '↪️ Terelés', munka: '🦺 Útmunka', egyeb: 'ℹ️ Egyéb' };

function lezarasEmbed(env, l, feloldva) {
  const url = `${siteUrl(env)}/utinfo.html#${l.id}`;
  const f = [
    { name: 'Típus', value: LZ_TIPUS[l.tipus] || l.tipus, inline: true },
    { name: 'Kezdete', value: dts(l.kezdete, 'f'), inline: true },
    { name: 'Vége', value: l.vege ? `${dts(l.vege, 'f')} (${dts(l.vege, 'R')})` : 'visszavonásig', inline: true },
  ];
  if (l.helyszin) f.unshift({ name: '📍 Helyszín', value: clip(l.helyszin, 200), inline: false });
  if (l.tereles) f.push({ name: 'Terelőút', value: clip(l.tereles, 500) });
  if (feloldva) f.push({ name: '✅ Feloldva', value: dts(l.feloldva_at || Date.now(), 'f'), inline: false });
  return {
    author: { name: feloldva ? '✅  Útinfó – feloldva' : '🚧  Útinfó – élő lezárás', icon_url: logoUrl(env), url },
    title: clip((feloldva ? '~~' + l.cim + '~~' : l.cim), 256), url,
    description: clip(l.leiras || '', 3000) || undefined, color: feloldva ? 0x22c55e : l.tipus === 'teljes' ? 0xdc2626 : 0xf59e0b, fields: f,
    ...(l.has_kep && !feloldva ? { image: { url: 'attachment://terv.png' } } : {}),
    footer: brandFooter(env, `rögzítette: ${l.letrehozta_nev || '—'}`), timestamp: new Date(l.letrehozva).toISOString(),
  };
}

function cleanGeo(g) {
  const pt = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) ? [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10] : null;
  const vonalak = (Array.isArray(g?.vonalak) ? g.vonalak : []).slice(0, 30).map(v => (Array.isArray(v?.p) ? v.p : v).slice(0, 200).map(pt).filter(Boolean)).filter(v => v.length >= 2);
  const tipusok = (Array.isArray(g?.vonalak) ? g.vonalak : []).slice(0, 30).map(v => ['lezart', 'tereles', 'munka'].includes(v?.t) ? v.t : 'lezart');
  const pontok = (Array.isArray(g?.pontok) ? g.pontok : []).slice(0, 200).map(p => { const q = pt(p?.p || p); return q ? { p: q, t: String(p?.t || '').slice(0, 30) } : null; }).filter(Boolean);
  const terulet = Array.isArray(g?.terulet) ? g.terulet.slice(0, 40).map(pt).filter(Boolean) : [];
  const all = [...vonalak.flat(), ...pontok.map(p => p.p), ...terulet];
  if (!all.length) fail(400, 'Jelöld be a térképen a lezárást (legalább egy vonal vagy pont).');
  const xs = all.map(p => p[0]), zs = all.map(p => p[1]);
  return { alap: g?.alap === 'jatek' ? 'jatek' : 'osm', vonalak: vonalak.map((p, i) => ({ t: tipusok[i], p })), pontok, terulet, kozep: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2] };
}

async function utinfoLejarat(env) {
  const now = Date.now();
  const lejart = await all(env, `SELECT * FROM lezarasok WHERE allapot='aktiv' AND vege IS NOT NULL AND vege <= ?1`, now);
  for (const l of lejart) {
    await run(env, `UPDATE lezarasok SET allapot='lejart', feloldva_at=?2 WHERE id=?1`, l.id, l.vege);
    await whEdit(env, l.discord_key, l.discord_message_id, lezarasEmbed(env, { ...l, feloldva_at: l.vege }, true));
  }
}

const serLezaras = l => ({ id: l.id, cim: l.cim, leiras: l.leiras, tipus: l.tipus, helyszin: l.helyszin, tereles: l.tereles, geo: jsonOr(l.geo, {}), kezdete: l.kezdete, vege: l.vege, allapot: l.allapot, feloldva_at: l.feloldva_at, terv_id: l.terv_id, letrehozta_nev: l.letrehozta_nev });

// Nyilvános: GET /utinfo
async function handleUtinfo(req, env, ctx) {
  ctx.waitUntil(utinfoLejarat(env));
  const now = Date.now();
  const rows = await all(env, `SELECT * FROM lezarasok WHERE allapot='aktiv' AND (vege IS NULL OR vege > ?1) AND kezdete <= ?2 ORDER BY kezdete`, now, now + 14 * 864e5);
  const friss = await all(env, `SELECT * FROM lezarasok WHERE allapot!='aktiv' AND feloldva_at > ?1 ORDER BY feloldva_at DESC LIMIT 10`, now - 2 * 864e5);
  return { most: now, aktiv: rows.filter(l => l.kezdete <= now).map(serLezaras), kozelgo: rows.filter(l => l.kezdete > now).map(serLezaras), feloldott: friss.map(serLezaras), tipusok: LZ_TIPUS };
}

async function handleUtinfoOsszes(req, env) {
  await requireStaff(req, env);
  const rows = await all(env, 'SELECT * FROM lezarasok ORDER BY letrehozva DESC LIMIT 200');
  return { rows: rows.map(serLezaras), tipusok: LZ_TIPUS };
}

async function handleUtinfoUj(req, env) {
  const user = await requireStaff(req, env);
  const b = await readBody(req);
  const cim = clip(String(b.cim || '').trim(), 150);
  if (!cim) fail(400, 'Add meg a lezárás címét (pl. „Fő utca – félpályás lezárás”).');
  const geo = cleanGeo(typeof b.geo === 'string' ? jsonOr(b.geo, null) : b.geo);
  const kezdete = b.kezdete ? Number(b.kezdete) : Date.now();
  const vege = b.vege ? Number(b.vege) : null;
  if (!Number.isFinite(kezdete) || (vege !== null && (!Number.isFinite(vege) || vege <= kezdete))) fail(400, 'A vége legyen később, mint a kezdete.');
  if (vege && vege < Date.now()) fail(400, 'A vége már elmúlt.');
  const kep = await readKep(b.png || b.file);
  const l = {
    id: uuid(), cim, leiras: clip(b.leiras || '', 2000), tipus: LZ_TIPUS[b.tipus] ? b.tipus : 'egyeb', helyszin: clip(b.helyszin || '', 200), tereles: clip(b.tereles || '', 500),
    geo: JSON.stringify(geo), kezdete, vege, terv_id: b.terv_id || null, allapot: 'aktiv', letrehozta: user.id, letrehozta_nev: user.username, letrehozva: Date.now(), has_kep: kep ? 1 : 0,
  };
  if (kep) kep.name = 'terv.png';
  const sent = await whSend(env, 'utinfo', lezarasEmbed(env, l), kep, [{ label: 'Élő térkép', url: `${siteUrl(env)}/utinfo.html#${l.id}` }]);
  await run(env, `INSERT INTO lezarasok (id, cim, leiras, tipus, helyszin, tereles, geo, kezdete, vege, terv_id, allapot, letrehozta, letrehozta_nev, letrehozva, has_kep, discord_key, discord_message_id)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'aktiv',?11,?12,?13,?14,?15,?16)`,
    l.id, l.cim, l.leiras, l.tipus, l.helyszin, l.tereles, l.geo, l.kezdete, l.vege, l.terv_id, l.letrehozta, l.letrehozta_nev, l.letrehozva, l.has_kep, sent?.key || null, sent?.messageId || null);
  return { ok: true, id: l.id, discord: !!sent };
}

async function handleUtinfoFelold(req, env) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  const l = await one(env, 'SELECT * FROM lezarasok WHERE id=?1', b.id || '');
  if (!l) fail(404, 'Nincs ilyen lezárás.');
  if (b.vege !== undefined) {           // a vége módosítása (hosszabbítás)
    const v = b.vege ? Number(b.vege) : null;
    if (v !== null && (!Number.isFinite(v) || v <= Date.now() || v <= l.kezdete)) fail(400, 'Az új vége a jövőben és a kezdete után legyen.');
    await run(env, `UPDATE lezarasok SET vege=?2, allapot='aktiv', feloldva_at=NULL WHERE id=?1`, l.id, v);
    await whEdit(env, l.discord_key, l.discord_message_id, lezarasEmbed(env, { ...l, vege: v }, false));
    return { ok: true };
  }
  if (l.allapot !== 'aktiv') fail(409, 'Ez a lezárás már fel van oldva.');
  const now = Date.now();
  await run(env, `UPDATE lezarasok SET allapot='feloldva', feloldva_at=?2, feloldva_by=?3 WHERE id=?1`, l.id, now, user.username);
  await whEdit(env, l.discord_key, l.discord_message_id, lezarasEmbed(env, { ...l, feloldva_at: now }, true), { buttons: [{ label: 'Élő térkép', url: `${siteUrl(env)}/utinfo.html` }] });
  return { ok: true };
}

// ======================================================================
//  4) Járműpark
// ======================================================================
const normRendszam = r => {
  const t = String(r || '').toUpperCase().replace(/[^A-Z0-9ÁÉÍÓÖŐÚÜŰ]/g, '').slice(0, 10);
  const m = t.match(/^([A-Z]{2,4})(\d{2,4})$/);
  return m ? `${m[1]}-${m[2]}` : t;
};
const JARMU_ALLAPOT = { aktiv: '🟢 Használható', szerviz: '🛠️ Szervizben', serult: '🟠 Sérült', selejt: '⛔ Kivonva' };
const JARMU_KAT = ['Kisbusz / furgon', 'Platós', 'Pickup', 'Tehergépjármű', 'Személyautó', 'Munkagép', 'Pótkocsi', 'Egyéb'];

async function handleJarmuvek(req, env) {
  const user = await requireWorker(req, env);
  await jarmuSeed(env);
  const tipusok = (await all(env, 'SELECT * FROM jarmu_tipusok ORDER BY sort, nev COLLATE NOCASE')).map(t => ({ ...t, adatok: jsonOr(t.adatok, {}) }));
  const jarmuvek = await all(env, `SELECT j.*, t.nev AS tipus_nev, t.evjarat, t.kategoria, s.nev AS vezeti, s.user_id AS vezeti_id, s.kezdete AS vezeti_ota,
      (SELECT MAX(ido) FROM jarmu_naplo n WHERE n.jarmu_id=j.id) AS utolso
    FROM jarmuvek j LEFT JOIN jarmu_tipusok t ON t.id=j.tipus_id LEFT JOIN szolgalat s ON s.jarmu_id=j.id AND s.vege IS NULL
    WHERE j.allapot != 'torolve' ORDER BY j.rendszam`);
  const dolgozok = user.isStaff ? (await berSzemelyek(env)).map(p => ({ id: p.id, nev: p.rp_name || p.display_name || p.discord_username, callsign: p.callsign })) : [];
  return { tipusok, jarmuvek, allapotok: JARMU_ALLAPOT, kategoriak: JARMU_KAT, dolgozok, en: user.id, staff: user.isStaff, admin: user.isAdmin };
}

async function handleJarmuTipus(req, env) {
  await requireStaff(req, env);
  const b = await req.json();
  if (b.torol) {
    if (await one(env, `SELECT id FROM jarmuvek WHERE tipus_id=?1 AND allapot!='torolve'`, b.id)) fail(409, 'Ehhez a típushoz még tartozik jármű.');
    await run(env, 'DELETE FROM jarmu_tipusok WHERE id=?1', b.id);
    return { ok: true };
  }
  const nev = clip(String(b.nev || '').trim(), 80);
  if (!nev) fail(400, 'Add meg a típus nevét.');
  const ev = b.evjarat ? Math.round(num0(b.evjarat, 1950, 2100, 0)) || null : null;
  const kat = JARMU_KAT.includes(b.kategoria) ? b.kategoria : 'Egyéb';
  if (b.id) await run(env, 'UPDATE jarmu_tipusok SET nev=?2, gyarto=?3, evjarat=?4, kategoria=?5, megjegyzes=?6, modell_nev=?7 WHERE id=?1', b.id, nev, clip(b.gyarto || '', 40), ev, kat, clip(b.megjegyzes || '', 300), clip(b.modell_nev || '', 120));
  else await run(env, 'INSERT INTO jarmu_tipusok (id, nev, gyarto, evjarat, kategoria, megjegyzes, modell_nev, sort) VALUES (?1,?2,?3,?4,?5,?6,?7,100)', uuid(), nev, clip(b.gyarto || '', 40), ev, kat, clip(b.megjegyzes || '', 300), clip(b.modell_nev || '', 120));
  return { ok: true };
}

function jarmuEmbed(env, cim, j, sorok, szin = 0x0ea5e9) {
  return { author: { name: '🚐  Járműpark', icon_url: logoUrl(env), url: `${siteUrl(env)}/dolgozo.html#jarmuvek/${j.id}` }, title: clip(cim, 256), description: clip(sorok.filter(Boolean).join('\n'), 3000), color: szin, footer: brandFooter(env), timestamp: new Date().toISOString() };
}

async function jarmuMentes(env, by, b, forras = 'web') {
  const rendszam = normRendszam(b.rendszam);
  if (!/^[A-Z0-9ÁÉÍÓÖŐÚÜŰ-]{3,11}$/.test(rendszam)) fail(400, 'Érvénytelen rendszám.');
  let tipus = b.tipus_id ? await one(env, 'SELECT * FROM jarmu_tipusok WHERE id=?1', b.tipus_id) : null;
  if (!tipus && b.tipus_nev) tipus = await one(env, 'SELECT * FROM jarmu_tipusok WHERE lower(nev)=lower(?1) OR lower(modell_nev)=lower(?1)', String(b.tipus_nev));
  if (!tipus && b.tipus_nev && forras === 'jatek') {
    const id = uuid();
    await run(env, 'INSERT INTO jarmu_tipusok (id, nev, kategoria, modell_nev, sort) VALUES (?1,?2,?3,?4,200)', id, clip(b.tipus_nev, 80), 'Egyéb', clip(b.tipus_nev, 120));
    tipus = { id, nev: b.tipus_nev };
  }
  if (!tipus) fail(400, 'Válaszd ki a jármű típusát.');
  let felelos = null, felelos_nev = null;
  if (b.felelos) { const p = await szemely(env, String(b.felelos)); if (!p) fail(404, 'Nincs ilyen dolgozó.'); felelos = p.id; felelos_nev = nevOf(p); }
  const allapot = JARMU_ALLAPOT[b.allapot] ? b.allapot : 'aktiv';
  const km = b.km !== undefined && b.km !== '' ? num0(b.km, 0, 10000000) : null;
  const now = Date.now();
  const cur = b.id ? await one(env, 'SELECT * FROM jarmuvek WHERE id=?1', b.id) : await one(env, 'SELECT * FROM jarmuvek WHERE rendszam=?1', rendszam);
  const dup = await one(env, `SELECT id FROM jarmuvek WHERE rendszam=?1 AND id!=?2 AND allapot!='torolve'`, rendszam, cur?.id || '');
  if (dup) fail(409, `A(z) ${rendszam} rendszám már szerepel a járműparkban.`);
  const id = cur?.id || uuid();
  if (cur) {
    await run(env, 'UPDATE jarmuvek SET tipus_id=?2, rendszam=?3, felelos=?4, felelos_nev=?5, allapot=?6, km=COALESCE(?7, km), megjegyzes=?8, frissitve=?9 WHERE id=?1',
      id, tipus.id, rendszam, felelos, felelos_nev, allapot, km, clip(b.megjegyzes ?? cur.megjegyzes ?? '', 500), now);
  } else {
    await run(env, 'INSERT INTO jarmuvek (id, tipus_id, rendszam, felelos, felelos_nev, allapot, km, megjegyzes, letrehozva, frissitve, forras) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?9,?10)',
      id, tipus.id, rendszam, felelos, felelos_nev, allapot, km ?? 0, clip(b.megjegyzes || '', 500), now, forras);
  }
  const valtozas = [];
  if (!cur) valtozas.push(`Új jármű: **${tipus.nev}** \`${rendszam}\``);
  if ((cur?.felelos || null) !== felelos) valtozas.push(felelos ? `Kiadva: <@${felelos}> (${felelos_nev})` : 'Visszavéve, nincs felelőse');
  if (cur && cur.allapot !== allapot) valtozas.push(`Állapot: ${JARMU_ALLAPOT[allapot]}`);
  if (valtozas.length) {
    await run(env, `INSERT INTO jarmu_naplo (id, jarmu_id, user_id, nev, tipus, leiras, ido) VALUES (?1,?2,?3,?4,'kiadas',?5,?6)`, uuid(), id, by.id, by.nev, clip(valtozas.join(' · ').replace(/<@\d+> /g, '').replace(/[*`]/g, ''), 500), now);
    await whSend(env, 'jarmuvek', jarmuEmbed(env, `${tipus.nev} · ${rendszam}`, { id }, [...valtozas, forras === 'jatek' ? '🎮 a játékból' : `Rögzítette: ${by.nev}`]));
    if (felelos && (cur?.felelos || null) !== felelos) await dm(env, felelos, { title: `🚐 Járművet kaptál: ${rendszam}`, description: `**${tipus.nev}**\nMostantól te vagy a felelőse. Az útjaidat a Dolgozói panel → Járművek oldalon naplózd.\n[Megnyitás](${siteUrl(env)}/dolgozo.html#jarmuvek/${id})`, color: 0x0ea5e9, footer: brandFooter(env) });
  }
  return { id, rendszam };
}

async function handleJarmuMentes(req, env) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  if (!b.id && await one(env, `SELECT id FROM jarmuvek WHERE rendszam=?1 AND allapot!='torolve'`, normRendszam(b.rendszam))) fail(409, `A(z) ${normRendszam(b.rendszam)} rendszám már szerepel a járműparkban.`);
  const r = await jarmuMentes(env, { id: user.id, nev: user.username }, b);
  return { ok: true, ...r };
}

async function handleJarmuTorles(req, env) {
  await requireStaff(req, env);
  const b = await req.json();
  if (await one(env, 'SELECT id FROM szolgalat WHERE jarmu_id=?1 AND vege IS NULL', b.id || '')) fail(409, 'Ezt a járművet most valaki használja.');
  await run(env, `UPDATE jarmuvek SET allapot='torolve', rendszam=rendszam || '#' || ?2, frissitve=?2 WHERE id=?1`, b.id || '', Date.now());
  return { ok: true };
}

async function handleJarmu(req, env) {
  const user = await requireWorker(req, env);
  const url = new URL(req.url);
  const j = await one(env, `SELECT j.*, t.nev AS tipus_nev, t.evjarat, t.kategoria, t.gyarto FROM jarmuvek j LEFT JOIN jarmu_tipusok t ON t.id=j.tipus_id WHERE j.id=?1`, url.searchParams.get('id') || '');
  if (!j) fail(404, 'Nincs ilyen jármű.');
  const naplo = await all(env, 'SELECT * FROM jarmu_naplo WHERE jarmu_id=?1 ORDER BY ido DESC LIMIT 200', j.id);
  for (const n of naplo) if (n.kep_msg_id) n.kep_url = await kepUrl(env, url.origin, 'jarmu', n.id);
  const tank = (await all(env, `SELECT id, user_id, username, data, created_at FROM posts WHERE kind='tankolas' ORDER BY created_at DESC LIMIT 2000`))
    .map(p => ({ ...p, d: jsonOr(p.data, {}) })).filter(p => normRendszam(p.d.rendszam) === j.rendszam)
    .map(p => ({ id: p.id, nev: p.username, datum: p.d.datum, liter: Number(p.d.liter) || 0, osszeg: Number(p.d.osszeg) || 0, allomas: p.d.allomas, ido: p.created_at }));
  const utKm = naplo.filter(n => n.tipus === 'ut').reduce((s, n) => s + (n.km || 0), 0);
  const liter = tank.reduce((s, t) => s + t.liter, 0), ktg = tank.reduce((s, t) => s + t.osszeg, 0);
  const szerviz = naplo.filter(n => n.tipus === 'szerviz').reduce((s, n) => s + (n.osszeg || 0), 0);
  return {
    jarmu: j, naplo, tankolasok: tank.slice(0, 100),
    stat: { ut_km: Math.round(utKm), utak: naplo.filter(n => n.tipus === 'ut').length, liter: Math.round(liter * 10) / 10, uzemanyag_ft: ktg, szerviz_ft: szerviz, fogyasztas: utKm > 50 && liter ? Math.round(liter / utKm * 1000) / 10 : null },
    sajat: j.felelos === user.id, staff: user.isStaff,
  };
}

async function handleJarmuNaplo(req, env) {
  const user = await requireWorker(req, env);
  const b = await readBody(req);
  const j = await one(env, 'SELECT * FROM jarmuvek WHERE id=?1', b.jarmu_id || '');
  if (!j || j.allapot === 'torolve') fail(404, 'Nincs ilyen jármű.');
  const tipus = ['ut', 'serules', 'szerviz', 'megjegyzes'].includes(b.tipus) ? b.tipus : 'ut';
  if (tipus === 'szerviz' && !user.isStaff) fail(403, 'Szervizbejegyzést a vezetőség rögzít.');
  const p = await szemely(env, user.id);
  const now = Date.now();
  let km_kezd = null, km_veg = null, km = null;
  if (tipus === 'ut') {
    km_kezd = b.km_kezd !== undefined && b.km_kezd !== '' ? num0(b.km_kezd, 0, 1e7) : j.km;
    km_veg = b.km_veg !== undefined && b.km_veg !== '' ? num0(b.km_veg, 0, 1e7) : null;
    if (km_veg !== null && km_kezd !== null && km_veg < km_kezd) fail(400, 'A záró km nem lehet kisebb, mint a kezdő.');
    km = km_veg !== null && km_kezd !== null ? km_veg - km_kezd : (b.km !== undefined && b.km !== '' ? num0(b.km, 0, 5000) : null);
    if (!String(b.hova || '').trim()) fail(400, 'Add meg, hová mentél.');
  } else if (!String(b.leiras || '').trim()) fail(400, 'Írd le röviden, mi történt.');
  const kep = await readKep(b.file);
  const id = uuid();
  let sent = null;
  if (tipus !== 'ut' || kep) {
    const cim = { ut: 'Út', serules: '⚠️ Sérülés / hiba', szerviz: '🛠️ Szerviz', megjegyzes: 'Megjegyzés' }[tipus];
    sent = await whSend(env, 'jarmuvek', { ...jarmuEmbed(env, `${cim} · ${j.rendszam}`, j, [b.leiras && clip(b.leiras, 1500), b.osszeg ? `Költség: ${Number(b.osszeg).toLocaleString('hu-HU')} Ft` : '', `Rögzítette: ${nevOf(p)}`], tipus === 'serules' ? 0xf97316 : 0x0ea5e9), ...(kep ? { image: { url: `attachment://${kep.name}` } } : {}) }, kep);
  }
  await run(env, `INSERT INTO jarmu_naplo (id, jarmu_id, user_id, nev, tipus, honnan, hova, km_kezd, km_veg, km, leiras, osszeg, ido, kep_key, kep_msg_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)`,
    id, j.id, user.id, nevOf(p), tipus, clip(b.honnan || '', 120), clip(b.hova || '', 200), km_kezd, km_veg, km, clip(b.leiras || '', 1500), b.osszeg ? Math.round(num0(b.osszeg, 0, 1e9)) : null, now, kep && sent ? sent.key : null, kep && sent ? sent.messageId : null);
  const upd = [];
  if (km_veg !== null && km_veg > (j.km || 0)) upd.push(run(env, 'UPDATE jarmuvek SET km=?2, frissitve=?3 WHERE id=?1', j.id, km_veg, now));
  else if (tipus === 'ut' && km && km_veg === null) upd.push(run(env, 'UPDATE jarmuvek SET km=km+?2, frissitve=?3 WHERE id=?1', j.id, km, now));
  if (tipus === 'serules' && b.hasznalhatatlan) upd.push(run(env, `UPDATE jarmuvek SET allapot='serult', frissitve=?2 WHERE id=?1`, j.id, now));
  if (tipus === 'szerviz' && b.kesz) upd.push(run(env, `UPDATE jarmuvek SET allapot='aktiv', frissitve=?2 WHERE id=?1`, j.id, now));
  await Promise.all(upd);
  return { ok: true, id };
}

async function handleJarmuNaploTorles(req, env) {
  const user = await requireWorker(req, env);
  const b = await req.json();
  const n = await one(env, 'SELECT * FROM jarmu_naplo WHERE id=?1', b.id || '');
  if (!n) fail(404, 'Nincs ilyen bejegyzés.');
  if (!user.isStaff && !(n.user_id === user.id && Date.now() - n.ido < 864e5)) fail(403, 'A saját bejegyzésedet 24 órán belül törölheted, utána csak a vezetőség.');
  await run(env, 'DELETE FROM jarmu_naplo WHERE id=?1', n.id);
  return { ok: true };
}

// A játék szerverről: jármű hozzáadása / kiosztása / km frissítése
async function handleJatekJarmu(req, env) {
  await requireGame(req, env);
  await jarmuSeed(env);
  const b = await req.json();
  if (b.action === 'lista') {
    const rows = await all(env, `SELECT j.rendszam, j.allapot, j.km, j.felelos, u.roblox_id AS felelos_roblox, t.nev AS tipus FROM jarmuvek j LEFT JOIN jarmu_tipusok t ON t.id=j.tipus_id LEFT JOIN users u ON u.id=j.felelos WHERE j.allapot!='torolve'`);
    return { ok: true, jarmuvek: rows };
  }
  let felelos = b.felelos_discord_id || null;
  if (!felelos && b.felelos_roblox_id) felelos = (await one(env, 'SELECT id FROM users WHERE roblox_id=?1', String(b.felelos_roblox_id)))?.id || null;
  const cur = await one(env, 'SELECT * FROM jarmuvek WHERE rendszam=?1', normRendszam(b.rendszam));
  const r = await jarmuMentes(env, { id: 'jatek', nev: 'Játék' }, {
    id: cur?.id, rendszam: b.rendszam, tipus_nev: b.tipus || b.modell, tipus_id: cur && !b.tipus && !b.modell ? cur.tipus_id : undefined,
    felelos: 'felelos_roblox_id' in b || 'felelos_discord_id' in b ? felelos : cur?.felelos, allapot: b.allapot || cur?.allapot, km: b.km, megjegyzes: cur?.megjegyzes,
  }, 'jatek');
  return { ok: true, ...r };
}

// ======================================================================
//  5) Képzések és vizsgák (sikeres vizsga → képesítés-rang)
// ======================================================================
function cleanKerdesek(list) {
  if (!Array.isArray(list) || !list.length) fail(400, 'Adj meg legalább egy kérdést.');
  if (list.length > 60) fail(400, 'Legfeljebb 60 kérdés lehet.');
  return list.map((q, i) => {
    const k = clip(String(q.k || '').trim(), 400);
    const v = (Array.isArray(q.v) ? q.v : []).map(x => clip(String(x || '').trim(), 200)).filter(Boolean).slice(0, 6);
    const h = Number(q.h);
    if (!k || v.length < 2) fail(400, `A(z) ${i + 1}. kérdéshez kérdés és legalább 2 válasz kell.`);
    if (!(h >= 0 && h < v.length)) fail(400, `A(z) ${i + 1}. kérdésnél jelöld meg a helyes választ.`);
    return { k, v, h, m: clip(String(q.m || ''), 300) };
  });
}

async function handleKepzesek(req, env) {
  const user = await requireWorker(req, env);
  const s = await getSettings(env);
  if (botReady(env) && s.roles_cache === '[]') await refreshRoles(env, s);
  const g = roleGroups(s);
  const rows = await all(env, `SELECT * FROM kepzesek WHERE torolve=0 ${user.isStaff ? '' : 'AND aktiv=1'} ORDER BY sort, cim COLLATE NOCASE`);
  const sajat = await all(env, 'SELECT kepzes_id, MAX(sikeres) AS sikeres, MAX(ido) AS utolso, MAX(szazalek) AS legjobb, COUNT(*) AS probak FROM kepzes_eredmenyek WHERE user_id=?1 GROUP BY kepzes_id', user.id);
  const me = await one(env, 'SELECT quals FROM roster WHERE discord_id=?1', user.id);
  const quals = jsonOr(me?.quals, []);
  const ss = Object.fromEntries(sajat.map(x => [x.kepzes_id, x]));
  return {
    rows: rows.map(k => {
      const q = jsonOr(k.kerdesek, []);
      const e = ss[k.id];
      const varj = e && !e.sikeres ? e.utolso + k.varakozas_ora * 3600e3 : 0;
      return {
        id: k.id, cim: k.cim, leiras: k.leiras, anyag: k.anyag, role_id: k.role_id, role_nev: g.qualRoles.find(r => r.id === k.role_id)?.name || null,
        kuszob: k.kuszob, varakozas_ora: k.varakozas_ora, aktiv: !!k.aktiv, kerdes_db: q.length,
        sajat: e ? { sikeres: !!e.sikeres, legjobb: e.legjobb, probak: e.probak, utolso: e.utolso } : null,
        van_rangja: !!(k.role_id && quals.includes(k.role_id)), ujra: varj > Date.now() ? varj : null,
        ...(user.isStaff ? { kerdesek: q } : {}),
      };
    }),
    qualRoles: g.qualRoles, staff: user.isStaff,
  };
}

async function handleKepzesMentes(req, env) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  if (b.torol) { await run(env, 'UPDATE kepzesek SET torolve=1 WHERE id=?1', b.id); return { ok: true }; }
  const cim = clip(String(b.cim || '').trim(), 120);
  if (!cim) fail(400, 'Add meg a képzés címét.');
  const kerdesek = cleanKerdesek(b.kerdesek);
  const s = await getSettings(env);
  const role_id = b.role_id ? String(b.role_id) : null;
  if (role_id && !roleGroups(s).qualRoles.some(r => r.id === role_id)) fail(400, 'Csak képesítés-rangot lehet egy képzéshez kötni.');
  const vals = [cim, clip(b.leiras || '', 1000), clip(b.anyag || '', 8000), role_id, Math.round(num0(b.kuszob, 1, 100, 80)), Math.round(num0(b.varakozas_ora, 0, 720, 24)), b.aktiv === false ? 0 : 1, JSON.stringify(kerdesek), Date.now()];
  if (b.id) await run(env, 'UPDATE kepzesek SET cim=?2, leiras=?3, anyag=?4, role_id=?5, kuszob=?6, varakozas_ora=?7, aktiv=?8, kerdesek=?9, frissitve=?10 WHERE id=?1', b.id, ...vals);
  else await run(env, 'INSERT INTO kepzesek (id, cim, leiras, anyag, role_id, kuszob, varakozas_ora, aktiv, kerdesek, frissitve, letrehozta, letrehozva, sort, torolve) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?10,100,0)', uuid(), ...vals, user.username);
  return { ok: true };
}

async function loadKepzes(env, id, user) {
  const k = await one(env, 'SELECT * FROM kepzesek WHERE id=?1 AND torolve=0', id || '');
  if (!k || (!k.aktiv && !user.isStaff)) fail(404, 'Nincs ilyen képzés.');
  return k;
}

async function handleKepzes(req, env) {
  const user = await requireWorker(req, env);
  const k = await loadKepzes(env, new URL(req.url).searchParams.get('id'), user);
  const q = jsonOr(k.kerdesek, []);
  return { id: k.id, cim: k.cim, leiras: k.leiras, anyag: k.anyag, kuszob: k.kuszob, kerdesek: q.map(x => ({ k: x.k, v: x.v })) };
}

async function handleKepzesKitolt(req, env, ctx) {
  const user = await requireWorker(req, env);
  const b = await req.json();
  const k = await loadKepzes(env, b.id, user);
  const q = jsonOr(k.kerdesek, []);
  const utolso = await one(env, 'SELECT ido, sikeres FROM kepzes_eredmenyek WHERE kepzes_id=?1 AND user_id=?2 ORDER BY ido DESC LIMIT 1', k.id, user.id);
  if (utolso && !utolso.sikeres && Date.now() - utolso.ido < k.varakozas_ora * 3600e3) fail(429, `Újra ${fmtTime(utolso.ido + k.varakozas_ora * 3600e3)} után próbálkozhatsz.`);
  const val = Array.isArray(b.valaszok) ? b.valaszok : [];
  if (val.length !== q.length || val.some(v => v === null || v === undefined || v === '')) fail(400, 'Minden kérdésre válaszolj.');
  const jo = q.map((x, i) => Number(val[i]) === x.h);
  const pont = jo.filter(Boolean).length;
  const szazalek = Math.round(pont / q.length * 100);
  const sikeres = szazalek >= k.kuszob;
  const p = await szemely(env, user.id);
  let rang = null;
  if (sikeres && k.role_id) {
    const s = await getSettings(env);
    const r = botReady(env) && s.guild_id && p?.in_guild ? await botTry(env, 'PUT', `/guilds/${s.guild_id}/members/${user.id}/roles/${k.role_id}`, undefined, `Sikeres vizsga: ${k.cim}`) : { ok: false, error: 'A bot nincs beállítva, vagy nem vagy fent a szerveren.' };
    const quals = new Set(jsonOr(p?.quals, []));
    quals.add(k.role_id);
    if (await one(env, 'SELECT discord_id FROM roster WHERE discord_id=?1', user.id)) await run(env, 'UPDATE roster SET quals=?2, updated_at=?3 WHERE discord_id=?1', user.id, JSON.stringify([...quals]), Date.now());
    else await upsertRoster(env, user.id, { quals: JSON.stringify([...quals]) }, 'vizsga');
    rang = r.ok ? 'kiosztva' : r.error;
  }
  await run(env, 'INSERT INTO kepzes_eredmenyek (id, kepzes_id, user_id, nev, pont, max, szazalek, sikeres, ido, rang) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)',
    uuid(), k.id, user.id, nevOf(p), pont, q.length, szazalek, sikeres ? 1 : 0, Date.now(), rang);
  ctx.waitUntil(whSend(env, 'oktatas', {
    author: { name: '🎓  Vizsgaeredmény', icon_url: logoUrl(env) }, title: clip(k.cim, 256),
    description: `${sikeres ? '✅' : '❌'} **${nevOf(p)}** — ${pont}/${q.length} (${szazalek}%)${sikeres && k.role_id ? `\nKépesítés: <@&${k.role_id}>` : ''}`,
    color: sikeres ? 0x22c55e : 0xdc2626, footer: brandFooter(env), timestamp: new Date().toISOString(),
  }));
  return { ok: true, pont, max: q.length, szazalek, sikeres, kuszob: k.kuszob, rang, hibas: jo.map((x, i) => x ? null : i + 1).filter(Boolean), ujra: sikeres ? null : Date.now() + k.varakozas_ora * 3600e3 };
}

async function handleKepzesEredmenyek(req, env) {
  await requireStaff(req, env);
  const id = new URL(req.url).searchParams.get('id');
  const rows = id ? await all(env, 'SELECT * FROM kepzes_eredmenyek WHERE kepzes_id=?1 ORDER BY ido DESC LIMIT 300', id)
    : await all(env, 'SELECT e.*, k.cim FROM kepzes_eredmenyek e LEFT JOIN kepzesek k ON k.id=e.kepzes_id ORDER BY e.ido DESC LIMIT 300');
  return { rows };
}

// ======================================================================
//  6) Személyzeti ügyek és dolgozói adatlap
// ======================================================================
const SZ_TIPUS = { dicseret: { nev: 'Dicséret', ikon: '🏅', szin: 0x22c55e }, figyelmeztetes: { nev: 'Figyelmeztetés', ikon: '⚠️', szin: 0xf59e0b }, fegyelmi: { nev: 'Fegyelmi', ikon: '⛔', szin: 0xdc2626 }, eloleptetes: { nev: 'Előléptetés', ikon: '⬆️', szin: 0x3b82f6 }, megjegyzes: { nev: 'Belső megjegyzés', ikon: '📝', szin: 0x64748b } };

async function handleSzemelyzetiUj(req, env) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  if (b.torol) { await run(env, 'DELETE FROM szemelyzeti WHERE id=?1', b.id || ''); return { ok: true }; }
  const t = SZ_TIPUS[b.tipus];
  if (!t) fail(400, 'Ismeretlen típus.');
  const p = await szemely(env, String(b.user_id || ''));
  if (!p) fail(404, 'Nincs ilyen dolgozó.');
  const cim = clip(String(b.cim || '').trim(), 150);
  if (!cim) fail(400, 'Add meg a bejegyzés tárgyát.');
  const lathato = b.tipus === 'megjegyzes' ? 0 : b.lathato === false ? 0 : 1;
  const id = uuid();
  await run(env, 'INSERT INTO szemelyzeti (id, user_id, tipus, cim, leiras, lathato, letrehozta, letrehozta_nev, ido, lejar) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)',
    id, p.id, b.tipus, cim, clip(b.leiras || '', 2000), lathato, user.id, user.username, Date.now(), ymdOk(b.lejar) ? b.lejar : null);
  let ertesitve = false;
  if (lathato && b.dm) ertesitve = await dm(env, p.id, { title: `${t.ikon} ${t.nev}: ${cim}`, description: clip(b.leiras || '', 1500) + `\n\n[Adatlapod](${siteUrl(env)}/dolgozo.html#adatlap)`, color: t.szin, footer: brandFooter(env, `rögzítette: ${user.username}`) });
  return { ok: true, id, ertesitve };
}

async function handleAdatlap(req, env) {
  const user = await requireWorker(req, env);
  const id = new URL(req.url).searchParams.get('id') || user.id;
  if (id !== user.id && !user.isStaff) fail(403, 'Csak a saját adatlapodat láthatod.');
  const p = await szemely(env, id);
  if (!p) fail(404, 'Nincs ilyen dolgozó.');
  const s = await getSettings(env);
  const g = roleGroups(s);
  const r = await one(env, 'SELECT * FROM roster WHERE discord_id=?1', id);
  const now = Date.now();
  const szolg = await all(env, `SELECT data, created_at FROM posts WHERE kind='szolgalati' AND user_id=?1`, id);
  const ora = since => szolg.reduce((sum, x) => { const d = jsonOr(x.data, {}); const a = Date.parse(d.kezdete + ':00Z'), b = Date.parse(d.vege + ':00Z'); return a && b && b > a && a >= since + bpOffset(since) ? sum + Math.min(b - a, 12 * 3600e3) : sum; }, 0) / 3600e3;
  const postok = await all(env, `SELECT kind, COUNT(*) AS db, SUM(CASE WHEN status='approved' THEN 1 ELSE 0 END) AS elfogadva FROM posts WHERE user_id=?1 GROUP BY kind`, id);
  const [munkalapok, jarmuvek, kepzes, szemelyzeti, berek, aktiv, utolso] = await Promise.all([
    all(env, `SELECT id, szam, cim, allapot, prioritas, kesz_at, dontes_at FROM munkalapok WHERE felelos=?1 AND allapot!='torolve' ORDER BY letrehozva DESC LIMIT 30`, id),
    all(env, `SELECT j.id, j.rendszam, j.allapot, j.km, t.nev AS tipus FROM jarmuvek j LEFT JOIN jarmu_tipusok t ON t.id=j.tipus_id WHERE j.felelos=?1 AND j.allapot!='torolve'`, id),
    all(env, `SELECT e.kepzes_id, k.cim, MAX(e.sikeres) AS sikeres, MAX(e.szazalek) AS legjobb, MAX(e.ido) AS ido FROM kepzes_eredmenyek e LEFT JOIN kepzesek k ON k.id=e.kepzes_id WHERE e.user_id=?1 GROUP BY e.kepzes_id`, id),
    all(env, `SELECT * FROM szemelyzeti WHERE user_id=?1 ${user.isStaff ? '' : 'AND lathato=1'} ORDER BY ido DESC LIMIT 100`, id),
    all(env, `SELECT t.osszeg, t.netto, t.kifizetve, t.kifizetve_at, f.szam, f.datum_tol, f.datum_ig FROM ber_tetelek t JOIN ber_futasok f ON f.id=t.futas_id WHERE t.discord_id=?1 ORDER BY f.datum_ig DESC LIMIT 12`, id),
    one(env, 'SELECT kezdete FROM szolgalat WHERE user_id=?1 AND vege IS NULL', id),
    one(env, 'SELECT MAX(kezdete) AS t FROM szolgalat WHERE user_id=?1', id),
  ]);
  const ml = st => munkalapok.filter(m => m.allapot === st).length;
  return {
    szemely: {
      id, discord_username: p.discord_username, avatar: p.avatar, roblox_id: p.roblox_id, rp_name: r?.rp_name, callsign: r?.callsign, position: r?.position,
      szerep: p.is_admin ? 'Admin' : p.is_supervisor ? 'Supervisor' : p.is_worker ? 'Dolgozó' : '—',
      kepesitesek: jsonOr(r?.quals, []).map(q => g.qualRoles.find(x => x.id === q)?.name).filter(Boolean),
      extra: jsonOr(r?.extra, {}), note: user.isStaff ? r?.note : undefined, belepett: (await one(env, 'SELECT created_at FROM users WHERE id=?1', id))?.created_at,
    },
    oszlopok: rosterColumns(s),
    stat: {
      ora_7: Math.round(ora(now - 7 * 864e5) * 10) / 10, ora_30: Math.round(ora(now - 30 * 864e5) * 10) / 10, ora_ossz: Math.round(ora(0) * 10) / 10,
      munkalap_kesz: ml('elfogadva'), munkalap_nyitott: ml('folyamatban') + ml('kiosztva') + ml('kesz'),
      szolgalatban: aktiv?.kezdete || null, utolso_szolgalat: utolso?.t || null,
      postok: Object.fromEntries(postok.map(x => [x.kind, { db: x.db, elfogadva: x.elfogadva, nev: KINDS[x.kind]?.label || x.kind }])),
    },
    munkalapok, jarmuvek, kepzes, szemelyzeti: szemelyzeti.map(x => ({ ...x, tipus_nev: SZ_TIPUS[x.tipus]?.nev, ikon: SZ_TIPUS[x.tipus]?.ikon })), berek,
    sajat: id === user.id, staff: user.isStaff, tipusok: Object.fromEntries(Object.entries(SZ_TIPUS).map(([k, v]) => [k, v.nev])),
  };
}

// ======================================================================
//  7) Lakossági bejelentés (nyilvános)
// ======================================================================
const LB_KAT = ['Kátyú / útburkolat-hiba', 'Hiányzó vagy sérült tábla', 'Közvilágítás', 'Csapadékvíz / elöntés', 'Síkosság', 'Akadály az úton', 'Növényzet / belátás', 'Egyéb'];
const LB_ALLAPOT = { uj: '🆕 Beérkezett', folyamatban: '🟡 Folyamatban', munkalap: '🛠️ Munkalap készült', megoldva: '✅ Megoldva', elutasitva: '⛔ Nem kezeljük' };

function lakossagiEmbed(env, l) {
  return {
    author: { name: `📮  Lakossági bejelentés · ${l.szam}`, icon_url: logoUrl(env), url: `${siteUrl(env)}/dolgozo.html#lakossagi` },
    title: clip(l.kategoria, 256), description: clip(l.leiras, 3000), color: l.allapot === 'megoldva' ? 0x22c55e : l.allapot === 'elutasitva' ? 0x64748b : 0xef7a14,
    fields: [
      { name: '📍 Helyszín', value: clip(l.helyszin || (l.x != null ? `térképen jelölve (${Math.round(l.x)}, ${Math.round(l.z)})` : '—'), 200), inline: true },
      { name: 'Állapot', value: LB_ALLAPOT[l.allapot], inline: true },
      ...(l.nev ? [{ name: 'Bejelentő', value: clip(l.nev, 100), inline: true }] : []),
    ],
    ...(l.has_kep ? { image: { url: 'attachment://foto.' + (l.kep_ext || 'jpg') } } : {}),
    footer: brandFooter(env), timestamp: new Date(l.letrehozva).toISOString(),
  };
}

async function handleLakossagiUj(req, env) {
  const b = await readBody(req);
  if (b.weboldal) return { ok: true, szam: 'MK-LB-0000-000' };        // csapda a robotoknak
  const ip = req.headers.get('CF-Connecting-IP') || 'helyi';
  const ipHash = (await hmac(env.JWT_SECRET, 'ip:' + ip)).slice(0, 20);
  const db = await one(env, 'SELECT COUNT(*) AS n FROM lakossagi WHERE ip_hash=?1 AND letrehozva > ?2', ipHash, Date.now() - 3600e3);
  if (db.n >= 3) fail(429, 'Egy órán belül legfeljebb 3 bejelentést küldhetsz. Próbáld később.');
  const kategoria = LB_KAT.includes(b.kategoria) ? b.kategoria : fail(400, 'Válassz kategóriát.');
  const leiras = clip(String(b.leiras || '').trim(), 2000);
  if (leiras.length < 10) fail(400, 'Írd le pár mondatban, mit tapasztaltál (legalább 10 karakter).');
  const x = b.x !== undefined && b.x !== '' ? num0(b.x, -1e6, 1e6, null) : null, z = b.z !== undefined && b.z !== '' ? num0(b.z, -1e6, 1e6, null) : null;
  if (x === null && !String(b.helyszin || '').trim()) fail(400, 'Jelöld meg a helyet a térképen, vagy írd be a címet.');
  const kep = await readKep(b.file);
  const l = { id: uuid(), szam: await kovSzam(env, 'lakossagi', 'MK-LB'), kategoria, leiras, helyszin: clip(b.helyszin || '', 200), x, z, nev: clip(b.nev || '', 80), elerhetoseg: clip(b.elerhetoseg || '', 120), allapot: 'uj', letrehozva: Date.now(), has_kep: kep ? 1 : 0, kep_ext: kep?.name.split('.').pop() };
  if (kep) kep.name = 'foto.' + l.kep_ext;
  const sent = await whSend(env, 'lakossagi', lakossagiEmbed(env, l), kep, [{ label: 'Kezelés a panelen', url: `${siteUrl(env)}/dolgozo.html#lakossagi` }]);
  await run(env, `INSERT INTO lakossagi (id, szam, kategoria, leiras, helyszin, x, z, nev, elerhetoseg, ip_hash, allapot, has_kep, kep_ext, letrehozva, frissitve, discord_key, discord_message_id)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'uj',?11,?12,?13,?13,?14,?15)`, l.id, l.szam, l.kategoria, l.leiras, l.helyszin, x, z, l.nev, l.elerhetoseg, ipHash, l.has_kep, l.kep_ext || null, l.letrehozva, sent?.key || null, sent?.messageId || null);
  return { ok: true, szam: l.szam };
}

async function handleLakossagiStatusz(req, env) {
  const szam = String(new URL(req.url).searchParams.get('szam') || '').toUpperCase().trim();
  const l = await one(env, 'SELECT szam, kategoria, allapot, valasz, letrehozva, frissitve FROM lakossagi WHERE szam=?1', szam);
  if (!l) fail(404, 'Nincs ilyen számú bejelentés.');
  return { ...l, allapot_nev: LB_ALLAPOT[l.allapot] };
}

async function handleLakossagiMeta() {
  return { kategoriak: LB_KAT, allapotok: LB_ALLAPOT };
}

async function handleLakossagi(req, env) {
  await requireStaff(req, env);
  const url = new URL(req.url);
  const rows = await all(env, `SELECT * FROM lakossagi ORDER BY CASE allapot WHEN 'uj' THEN 0 WHEN 'folyamatban' THEN 1 WHEN 'munkalap' THEN 2 ELSE 3 END, letrehozva DESC LIMIT 300`);
  return { rows: await Promise.all(rows.map(async l => ({ ...l, ip_hash: undefined, discord_key: undefined, discord_message_id: undefined, kep_url: l.has_kep ? await kepUrl(env, url.origin, 'lakossagi', l.id) : null }))), allapotok: LB_ALLAPOT, kategoriak: LB_KAT };
}

async function handleLakossagiKezel(req, env) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  const l = await one(env, 'SELECT * FROM lakossagi WHERE id=?1', b.id || '');
  if (!l) fail(404, 'Nincs ilyen bejelentés.');
  const now = Date.now();
  if (b.munkalap) {
    if (l.munkalap_id) fail(409, 'Ebből már készült munkalap.');
    const m = await munkalapLetrehoz(env, user, { cim: `${l.kategoria}${l.helyszin ? ' – ' + l.helyszin : ''}`, leiras: `Lakossági bejelentés (${l.szam}):\n${l.leiras}`, helyszin: l.helyszin, x: l.x, z: l.z, prioritas: b.prioritas || 'normal', felelos: b.felelos, forras: l.id });
    await run(env, `UPDATE lakossagi SET allapot='munkalap', munkalap_id=?2, kezelte=?3, frissitve=?4 WHERE id=?1`, l.id, m.id, user.username, now);
  } else {
    if (!LB_ALLAPOT[b.allapot]) fail(400, 'Ismeretlen állapot.');
    await run(env, 'UPDATE lakossagi SET allapot=?2, valasz=?3, kezelte=?4, frissitve=?5 WHERE id=?1', l.id, b.allapot, clip(b.valasz || '', 500) || l.valasz, user.username, now);
  }
  const n = await one(env, 'SELECT * FROM lakossagi WHERE id=?1', l.id);
  await whEdit(env, n.discord_key, n.discord_message_id, lakossagiEmbed(env, n));
  return { ok: true, munkalap_id: n.munkalap_id };
}
const JARMU_SEED = [{"m": "Opel_Astra_Meroauto", "n": "Opel Astra mérőautó", "g": "Opel", "k": "Személyautó", "e": null, "a": {}, "s": 17}, {"m": "2020_Volkswagen_Transporter_Plató", "n": "Volkswagen Transporter platós", "g": "Volkswagen", "k": "Platós", "e": 2020, "a": {"ules": 4, "loero": 180.0, "hajtas": "AWD", "vmax": 200.0, "tank": 40.0, "hossz": 6.16, "kerek": 4}, "s": 0}, {"m": "2020_Mercedes-Benz_Sprinter", "n": "Mercedes-Benz Sprinter", "g": "Mercedes-Benz", "k": "Kisbusz / furgon", "e": 2020, "a": {"ules": 2, "loero": 180.0, "hajtas": "AWD", "vmax": 288.0, "tank": 40.0, "hossz": 7.45, "kerek": 4, "extra": ["Villogok"]}, "s": 1}, {"m": "2018_Volkswagen_Amarok_MK", "n": "Volkswagen Amarok", "g": "Volkswagen", "k": "Pickup", "e": 2018, "a": {"ules": 4, "loero": 180.0, "hajtas": "AWD", "vmax": 209.0, "tank": 40.0, "hossz": 5.46, "kerek": 4}, "s": 2}, {"m": "MK_Traktor_Kasza", "n": "Traktor kaszával", "g": "", "k": "Munkagép", "e": null, "a": {"ules": 1, "loero": 100.0, "hajtas": "RWD", "vmax": 24.0, "tank": 80.0, "hossz": 5.52, "kerek": 4, "extra": ["funyiro"]}, "s": 3}, {"m": "2010_Mercedes_Ut", "n": "Mercedes útüzemeltetési (kaszás)", "g": "Mercedes-Benz", "k": "Tehergépjármű", "e": 2010, "a": {"ules": 2, "loero": 180.0, "hajtas": "AWD", "vmax": 273.0, "tank": 40.0, "hossz": 8.12, "kerek": 4, "extra": ["funyiro"]}, "s": 4}, {"m": "2020_Volkswagen_Transporter_Trailer", "n": "Volkswagen Transporter utánfutóval", "g": "Volkswagen", "k": "Platós", "e": 2020, "a": {"ules": 4, "loero": 180.0, "hajtas": "AWD", "vmax": 200.0, "tank": 40.0, "hossz": 6.16, "kerek": 4, "extra": ["Trailer"]}, "s": 5}, {"m": "2020_Mercedes-Benz_Sprinter-KEK", "n": "Mercedes-Benz Sprinter (kék)", "g": "Mercedes-Benz", "k": "Kisbusz / furgon", "e": 2020, "a": {"ules": 2, "loero": 180.0, "hajtas": "AWD", "vmax": 225.0, "tank": 40.0, "hossz": 7.45, "kerek": 4, "extra": ["Villogok"]}, "s": 6}, {"m": "2020_Fiat_Ducato_MK", "n": "Fiat Ducato", "g": "Fiat", "k": "Kisbusz / furgon", "e": 2020, "a": {"ules": 2, "loero": 180.0, "hajtas": "AWD", "vmax": 236.0, "tank": 40.0, "hossz": 6.86, "kerek": 4, "extra": ["Villogok"]}, "s": 7}, {"m": "PAVER", "n": "Aszfaltterítő (paver)", "g": "", "k": "Munkagép", "e": null, "a": {"ules": 1, "loero": 100.0, "hajtas": "AWD", "vmax": 52.0, "tank": 40.0, "hossz": 7.25, "kerek": 4, "extra": ["Asfalt"]}, "s": 8}, {"m": "uthenger", "n": "Úthenger", "g": "", "k": "Munkagép", "e": null, "a": {"ules": 1, "loero": 100.0, "hajtas": "AWD", "vmax": 11.0, "tank": 40.0, "hossz": 4.09, "kerek": 5, "extra": ["roller"]}, "s": 9}, {"m": "2011_Volkswagen_Caddy_Tulmeret", "n": "Volkswagen Caddy (túlméret-kísérő)", "g": "Volkswagen", "k": "Személyautó", "e": 2011, "a": {"ules": 2, "loero": 160.0, "hajtas": "AWD", "vmax": 215.0, "tank": 40.0, "hossz": 5.32, "kerek": 4, "extra": ["Villogok"]}, "s": 10}, {"m": "2011_Volkswagen_Caddy", "n": "Volkswagen Caddy", "g": "Volkswagen", "k": "Személyautó", "e": 2011, "a": {"ules": 2, "loero": 160.0, "hajtas": "AWD", "vmax": 215.0, "tank": 40.0, "hossz": 5.32, "kerek": 4}, "s": 11}, {"m": "MercedesKamion2", "n": "Mercedes kamion (2)", "g": "Mercedes-Benz", "k": "Tehergépjármű", "e": null, "a": {"ules": 2, "loero": 500.0, "hajtas": "AWD", "vmax": 302.0, "tank": 40.0, "hossz": 8.15, "kerek": 6, "extra": ["Trailer"]}, "s": 12}, {"m": "Oversized_trailer", "n": "Túlméretes pótkocsi", "g": "", "k": "Pótkocsi", "e": null, "a": {"ules": 0, "hossz": 16.24, "extra": ["Trailer2", "funyiro"]}, "s": 13}, {"m": "Digital_Trailer", "n": "Digitális vezérlésű pótkocsi", "g": "", "k": "Pótkocsi", "e": null, "a": {"ules": 0, "hossz": 16.24, "extra": ["Trailer2", "funyiro"]}, "s": 14}, {"m": "MercedesKamion", "n": "Mercedes kamion", "g": "Mercedes-Benz", "k": "Tehergépjármű", "e": null, "a": {"ules": 2, "loero": 500.0, "hajtas": "AWD", "vmax": 302.0, "tank": 40.0, "hossz": 8.15, "kerek": 6, "extra": ["Trailer"]}, "s": 15}, {"m": "Oversized_trailer_KONTENER", "n": "Túlméretes pótkocsi konténerrel", "g": "", "k": "Pótkocsi", "e": null, "a": {"ules": 0, "hossz": 16.24, "extra": ["Trailer2", "funyiro"]}, "s": 16}];

const JARMU_IMPORT = [["ADV-526", "2018_Volkswagen_Amarok_MK"], ["APT-079", "2010_Mercedes_Ut"], ["AZT-796", "2010_Mercedes_Ut"], ["BDC-491", "Oversized_trailer"], ["BNA-347", "2011_Volkswagen_Caddy_Tulmeret"], ["BRR-219", "2020_Mercedes-Benz_Sprinter"], ["CBG-428", "2011_Volkswagen_Caddy"], ["CEM-612", "MercedesKamion"], ["CLX-622", "2020_Mercedes-Benz_Sprinter"], ["CNL-185", "MK_Traktor_Kasza"], ["DTK-385", "2011_Volkswagen_Caddy_Tulmeret"], ["DZP-133", "2020_Volkswagen_Transporter_Plató"], ["ETS-163", "uthenger"], ["EVM-115", "2018_Volkswagen_Amarok_MK"], ["EYY-724", "Opel_Astra_Meroauto"], ["GBZ-095", "MK_Traktor_Kasza"], ["GBZ-455", "2020_Mercedes-Benz_Sprinter"], ["GDA-305", "MK_Traktor_Kasza"], ["GKG-353", "2020_Mercedes-Benz_Sprinter"], ["GMZ-187", "2020_Mercedes-Benz_Sprinter"], ["GSL-948", "2011_Volkswagen_Caddy_Tulmeret"], ["HJE-641", "Opel_Astra_Meroauto"], ["JEN-988", "2011_Volkswagen_Caddy_Tulmeret"], ["JFB-765", "2011_Volkswagen_Caddy"], ["JNP-878", "2020_Mercedes-Benz_Sprinter-KEK"], ["KHR-323", "2010_Mercedes_Ut"], ["KVZ-003", "2011_Volkswagen_Caddy_Tulmeret"], ["KZE-846", "PAVER"], ["LCZ-892", "MercedesKamion"], ["MDN-107", "MK_Traktor_Kasza"], ["MGZ-862", "MK_Traktor_Kasza"], ["NBA-528", "2011_Volkswagen_Caddy"], ["NMS-162", "Opel_Astra_Meroauto"], ["NNR-086", "MK_Traktor_Kasza"], ["NTS-408", "2020_Volkswagen_Transporter_Trailer"], ["NYF-093", "2020_Volkswagen_Transporter_Plató"], ["PFA-124", "2020_Fiat_Ducato_MK"], ["PGD-356", "2011_Volkswagen_Caddy_Tulmeret"], ["PGX-029", "2020_Volkswagen_Transporter_Plató"], ["PLF-651", "PAVER"], ["PLN-682", "2020_Fiat_Ducato_MK"], ["RJH-742", "2020_Fiat_Ducato_MK"], ["RSJ-839", "2011_Volkswagen_Caddy_Tulmeret"], ["SNR-503", "2011_Volkswagen_Caddy"], ["SSF-831", "2020_Fiat_Ducato_MK"], ["VAT-938", "2011_Volkswagen_Caddy_Tulmeret"], ["VAY-935", "Oversized_trailer"], ["VCM-291", "2020_Volkswagen_Transporter_Trailer"], ["VPX-909", "2011_Volkswagen_Caddy_Tulmeret"], ["VTD-617", "MK_Traktor_Kasza"], ["VZJ-659", "MK_Traktor_Kasza"], ["XCE-085", "2010_Mercedes_Ut"], ["XCX-640", "2011_Volkswagen_Caddy_Tulmeret"], ["XHG-450", "Oversized_trailer_KONTENER"], ["XNB-048", "Digital_Trailer"], ["XTB-550", "2010_Mercedes_Ut"], ["XVX-669", "2018_Volkswagen_Amarok_MK"], ["YBH-316", "Digital_Trailer"], ["YEB-789", "2020_Mercedes-Benz_Sprinter-KEK"], ["YKE-203", "2011_Volkswagen_Caddy_Tulmeret"], ["ZMA-200", "MK_Traktor_Kasza"], ["ZML-641", "2011_Volkswagen_Caddy_Tulmeret"]];

// A típusok (rbxl MKOZUTFrakcio) és a játékból exportált 62 jármű egyszeri betöltése
async function jarmuSeed(env) {
  const s = await getSettings(env);
  if (s.jarmu_seed === '2') return;
  const stmts = JARMU_SEED.map(t => env.DB.prepare('INSERT OR IGNORE INTO jarmu_tipusok (id, nev, gyarto, evjarat, kategoria, modell_nev, adatok, sort) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)')
    .bind('rbx:' + t.m, t.n, t.g, t.e, t.k, t.m, JSON.stringify(t.a), t.s));
  const now = Date.now();
  for (const [r, m] of JARMU_IMPORT) stmts.push(env.DB.prepare(`INSERT INTO jarmuvek (id, tipus_id, rendszam, allapot, km, megjegyzes, letrehozva, frissitve, forras)
    SELECT ?1, ?2, ?3, 'aktiv', 0, '', ?4, ?4, 'import' WHERE NOT EXISTS (SELECT 1 FROM jarmuvek WHERE rendszam = ?3 AND allapot != 'torolve')`).bind('imp:' + r, 'rbx:' + m, normRendszam(r), now));
  await env.DB.batch(stmts);
  await setSettings(env, { jarmu_seed: '2' });
}

// Roblox-azonosító az adatlapon (a játék-integrációhoz)
async function handleAdatlapRoblox(req, env) {
  const user = await requireWorker(req, env);
  const b = await req.json();
  const id = String(b.id || user.id);
  if (id !== user.id && !user.isStaff) fail(403, 'Csak a sajátodat állíthatod be.');
  const rid = String(b.roblox_id || '').trim();
  if (rid && !/^\d{1,15}$/.test(rid)) fail(400, 'A Roblox ID csak számjegyekből áll (a profilod linkjében látszik: roblox.com/users/<ID>/profile).');
  if (rid) { const dup = await one(env, 'SELECT id FROM users WHERE roblox_id=?1 AND id!=?2', rid, id); if (dup) fail(409, 'Ez a Roblox ID már egy másik fiókhoz tartozik.'); }
  await run(env, 'UPDATE users SET roblox_id=?2 WHERE id=?1', id, rid || null);
  return { ok: true };
}

// ======================================================================
//  Csak Discordra kerülő üzenetek (a weboldalon nem jelennek meg)
// ======================================================================
const DC_CSATORNAK = {
  utinfo: { nev: 'Útinfó', head: '🚧  Útinfó' }, bejelentesek: { nev: 'Bejelentések', head: '📢  Bejelentés' }, hirek: { nev: 'Hírek', head: '📰  Hírek' },
  utasitasok: { nev: 'Utasítások', head: '📋  Utasítás' }, toborzas: { nev: 'Toborzás', head: '📣  Toborzás' }, oktatas: { nev: 'Oktatás', head: '🎓  Oktatás' },
  szolgalat: { nev: 'Szolgálat', head: '🦺  Szolgálat' }, szolgalati: { nev: 'Szolgálati napló', head: '📓  Szolgálat' }, radio: { nev: 'Rádió', head: '📻  Rádió' },
  projektek: { nev: 'Projektek', head: '📁  Projektek' }, feladatok: { nev: 'Feladatok', head: '🛠️  Feladatok' }, palyazatok: { nev: 'Pályázatok', head: '💡  Pályázatok' },
  eredmenyek: { nev: 'Eredmények', head: '🏆  Eredmények' }, tankolas: { nev: 'Tankolás', head: '⛽  Tankolás' }, jelentes: { nev: 'Jelentések', head: '📊  Jelentés' },
  muszaki: { nev: 'Műszaki', head: '🔧  Műszaki' }, log: { nev: 'Vezetőségi napló', head: '🗒️  Napló' },
  engedelyek: { nev: 'Engedélyek', head: '🔑  Engedélyek' }, tarolo: { nev: 'Tároló', head: '🏪  Tároló' }, szabadsag: { nev: 'Szabadság', head: '🏖️  Szabadság' }, felmondas: { nev: 'Felmondás', head: '📤  Felmondás' },
  lakossagi: { nev: 'Lakossági bejelentések', head: '📮  Lakossági bejelentés' }, jarmuvek: { nev: 'Járművek', head: '🚐  Járműpark' }, szolgalatban: { nev: 'Szolgálatban', head: '🦺  Szolgálat' },
};

function dcCsatornak(env) {
  const map = webhooks(env);
  const keys = [...new Set([...Object.keys(DC_CSATORNAK), ...Object.keys(map)])].filter(k => map[k]);
  return keys.map(k => ({ key: k, nev: DC_CSATORNAK[k]?.nev || k, head: DC_CSATORNAK[k]?.head || '📌  ' + k }));
}

function dcEmbed(env, m, user) {
  const o = parseOpts(m.opts);
  const fields = [];
  if (o.location) fields.push({ name: '📍 Helyszín', value: o.location, inline: true });
  if (o.fields) fields.push(...o.fields);
  const e = {
    author: { name: o.authorText || DC_CSATORNAK[m.csatorna]?.head || '📌  Mezőkovácsházi Mérnökség', icon_url: logoUrl(env) },
    title: clip(m.title, 256) || undefined,
    description: m.body && !o.hideBody ? clip(m.body, 4000) : undefined,
    color: o.color ?? 0xef7a14,
    fields: fields.slice(0, 25),
    footer: o.hideAuthor ? brandFooter(env) : brandFooter(env, m.created_by_name || user?.username || ''),
  };
  if (!o.hideTime) e.timestamp = new Date(m.created_at || Date.now()).toISOString();
  const img = imageFor(env, o, null, m.file_name);
  if (img) e.image = img;
  return e;
}
const dcGombok = m => { const o = parseOpts(m.opts); return o.button ? [{ label: o.button.label, url: o.button.url }] : []; };

async function handleDcUzenetek(req, env) {
  await requireStaff(req, env);
  const rows = await all(env, 'SELECT * FROM dc_uzenetek ORDER BY created_at DESC LIMIT 100');
  return { csatornak: dcCsatornak(env), rows: rows.map(r => ({ ...r, opts: parseOpts(r.opts), discord_key: undefined, message_id: undefined, discord: !!r.message_id })) };
}

async function handleDcUzenetKuld(req, env, ctx) {
  const user = await requireStaff(req, env);
  const b = await readBody(req);
  const rawOpts = typeof b.opts === 'string' ? jsonOr(b.opts, {}) : (b.opts || {});
  const m = { id: uuid(), csatorna: String(b.csatorna || ''), title: clip(String(b.title || '').trim(), 250), body: clip(String(b.body || '').trim(), 4000), opts: JSON.stringify(cleanOpts(rawOpts)), created_by: user.id, created_by_name: user.username, created_at: Date.now() };
  if (!dcCsatornak(env).some(c => c.key === m.csatorna)) fail(400, 'Ehhez a csatornához nincs beállítva webhook.');
  if (!m.title && !m.body) fail(400, 'Adj meg címet vagy szöveget.');
  const o = parseOpts(m.opts);
  let kep = await readKep(b.file);
  if (kep && o.image && !['default', 'upload'].includes(o.image)) kep = null;
  if (kep) m.file_name = kep.name;
  const sent = await whSend(env, m.csatorna, dcEmbed(env, m, user), kep, dcGombok(m), o.ping);
  if (!sent) fail(502, 'A Discord nem fogadta az üzenetet. Ellenőrizd a csatorna webhookját.');
  await run(env, 'INSERT INTO dc_uzenetek (id, csatorna, discord_key, message_id, title, body, opts, file_name, created_by, created_by_name, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?11)',
    m.id, m.csatorna, sent.key, sent.messageId, m.title, m.body, m.opts, m.file_name || null, m.created_by, m.created_by_name, m.created_at);
  logToDiscord(ctx, env, '📣 Discord-üzenet', `**${user.username}** üzenetet küldött a(z) **${DC_CSATORNAK[m.csatorna]?.nev || m.csatorna}** csatornába: ${m.title || clip(m.body, 80)}`);
  return { ok: true, id: m.id };
}

async function handleDcUzenetModosit(req, env) {
  const user = await requireStaff(req, env);
  const b = await req.json();
  const cur = await one(env, 'SELECT * FROM dc_uzenetek WHERE id=?1', b.id || '');
  if (!cur) fail(404, 'Nincs ilyen üzenet.');
  if (b.torol) {
    await whDelete(env, cur.discord_key, cur.message_id);
    await run(env, 'DELETE FROM dc_uzenetek WHERE id=?1', cur.id);
    return { ok: true };
  }
  const m = { ...cur, title: clip(String(b.title ?? cur.title).trim(), 250), body: clip(String(b.body ?? cur.body).trim(), 4000), opts: b.opts !== undefined ? JSON.stringify(cleanOpts(b.opts)) : cur.opts, updated_at: Date.now() };
  if (!m.title && !m.body) fail(400, 'Adj meg címet vagy szöveget.');
  await run(env, 'UPDATE dc_uzenetek SET title=?2, body=?3, opts=?4, updated_at=?5 WHERE id=?1', m.id, m.title, m.body, m.opts, m.updated_at);
  await whEdit(env, cur.discord_key, cur.message_id, dcEmbed(env, m, user), { buttons: dcGombok(m) });
  return { ok: true };
}


const ROUTES = {
  'GET /': () => ({ ok: true, name: 'MK API', version: 3 }),
  'GET /health': (req, env) => ({ ok: true, discord: Object.keys(webhooks(env)), bot: botReady(env) }),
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

  'GET /roster': handleRoster,
  'POST /roster/update': handleRosterUpdate,
  'POST /roster/columns': handleRosterColumns,
  'POST /roster/remove': handleRosterRemove,

  'GET /raktar': handleRaktar,
  'GET /tervek': handleTervList,
  'GET /ber/beallitas': handleBerBeallitas,
  'GET /ceg': handleCeg,
  'POST /ceg': handleCegSet,
  'POST /kassza': handleKasszaAdd,
  'POST /kassza/torles': handleKasszaDelete,
  'POST /ber/beallitas': handleBerBeallitasSet,
  'GET /ber/elonezet': handleBerElonezet,
  'POST /ber/futas': handleBerFutasCreate,
  'GET /ber/futasok': handleBerFutasok,
  'GET /ber/futas': handleBerFutas,
  'POST /ber/kifizet': handleBerKifizet,
  'POST /ber/korrekcio': handleBerKorrekcio,
  'POST /ber/futas/torles': handleBerFutasTorles,
  'POST /ber/ertesit': handleBerErtesit,
  'GET /ber/sajat': handleBerSajat,
  'GET /ber/bevallas': handleBerBevallas,
  'GET /terv': handleTervGet,
  'POST /terv/save': handleTervSave,
  'POST /terv/delete': handleTervDelete,
  'POST /terv/discord': handleTervDiscord,
  'GET /terv/katalogus': handleTervKatalogus,
  'POST /terv/katalogus': handleTervKatalogusSet,
  'GET /raktar/log': handleRaktarLog,
  'POST /raktar/item': handleRaktarItem,
  'POST /raktar/item/delete': handleRaktarDelete,
  'POST /raktar/move': handleRaktarMove,

  'GET /discord/status': handleDiscordStatus,
  'POST /discord/settings': handleDiscordSettings,
  'POST /discord/import': handleDiscordImport,
  'POST /discord/sync-all': handleDiscordSyncAll,
  'POST /discord/register-commands': handleRegisterCommands,
  'POST /interactions': handleInteraction,
  'GET /dcuzenet': handleDcUzenetek,
  'POST /dcuzenet': handleDcUzenetKuld,
  'POST /dcuzenet/modosit': handleDcUzenetModosit,
  'GET /kep': handleKep,
  'GET /szolgalat': handleSzolgalat,
  'POST /szolgalat/be': handleSzolgalatBe,
  'POST /szolgalat/ki': handleSzolgalatKi,
  'GET /szolgalat/naplo': handleSzolgalatNaplo,
  'POST /jatek/szolgalat': handleJatekSzolgalat,
  'POST /jatek/jarmu': handleJatekJarmu,
  'GET /munkalapok': handleMunkalapok,
  'POST /munkalap': handleMunkalapUj,
  'POST /munkalap/muvelet': handleMunkalapMuvelet,
  'GET /utinfo': handleUtinfo,
  'GET /utinfo/osszes': handleUtinfoOsszes,
  'POST /utinfo': handleUtinfoUj,
  'POST /utinfo/felold': handleUtinfoFelold,
  'GET /jarmuvek': handleJarmuvek,
  'GET /jarmu': handleJarmu,
  'POST /jarmu': handleJarmuMentes,
  'POST /jarmu/torles': handleJarmuTorles,
  'POST /jarmu/tipus': handleJarmuTipus,
  'POST /jarmu/naplo': handleJarmuNaplo,
  'POST /jarmu/naplo/torles': handleJarmuNaploTorles,
  'GET /kepzesek': handleKepzesek,
  'GET /kepzes': handleKepzes,
  'POST /kepzes': handleKepzesMentes,
  'POST /kepzes/kitolt': handleKepzesKitolt,
  'GET /kepzes/eredmenyek': handleKepzesEredmenyek,
  'POST /szemelyzeti': handleSzemelyzetiUj,
  'GET /adatlap': handleAdatlap,
  'POST /adatlap/roblox': handleAdatlapRoblox,
  'GET /lakossagi/meta': handleLakossagiMeta,
  'POST /lakossagi/uj': handleLakossagiUj,
  'GET /lakossagi/statusz': handleLakossagiStatusz,
  'GET /lakossagi': handleLakossagi,
  'POST /lakossagi/kezel': handleLakossagiKezel,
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
      const body = { error: status === 500 ? `Szerverhiba, próbáld újra. (${clip(String(err?.message || err), 160)})` : err.message };
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
    }
  },
};

// Deploy előtt kitölti a wrangler.toml-ban a D1 adatbázis ID-jét.
// Sorrend: D1_DATABASE_ID változó → a már élő "mk" worker DB kötése → az egyetlen D1 adatbázis a fiókban.
import fs from 'node:fs';
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) { console.error('Hiányzik a CLOUDFLARE_API_TOKEN secret.'); process.exit(1); }
const cf = async path => {
  const r = await fetch('https://api.cloudflare.com/client/v4' + path, { headers: { Authorization: 'Bearer ' + token } });
  const j = await r.json();
  if (!j.success) throw new Error(`${path}: ${JSON.stringify(j.errors)}`);
  return j.result;
};
let account = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!account) {
  const accs = await cf('/accounts');
  if (accs.length !== 1) { console.error(`${accs.length} Cloudflare fiók érhető el, állítsd be a CLOUDFLARE_ACCOUNT_ID secretet.`); process.exit(1); }
  account = accs[0].id;
}
let id = process.env.D1_DATABASE_ID;
if (!id) {
  try {
    const s = await cf(`/accounts/${account}/workers/scripts/mk/settings`);
    const b = (s.bindings || []).find(x => x.type === 'd1');
    id = b?.id || b?.database_id;
    if (id) console.log('D1 ID a meglévő workerből:', id);
  } catch (e) { console.log('A meglévő worker beállításai nem olvashatók:', e.message); }
}
if (!id) {
  const dbs = await cf(`/accounts/${account}/d1/database`);
  if (dbs.length === 1) { id = dbs[0].uuid; console.log('Az egyetlen D1 adatbázis:', dbs[0].name, id); }
  else { console.error('Nem találom egyértelműen az adatbázist. Állítsd be a D1_DATABASE_ID repó változót. Elérhetők:', dbs.map(d => `${d.name}=${d.uuid}`).join(', ')); process.exit(1); }
}
const f = new URL('../wrangler.toml', import.meta.url);
fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/database_id = "[^"]*"/, `database_id = "${id}"`));
fs.appendFileSync(process.env.GITHUB_ENV || '/dev/null', `CLOUDFLARE_ACCOUNT_ID=${account}\n`);

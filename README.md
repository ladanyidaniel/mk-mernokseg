# Mezőkovácsházi Mérnökség – RP weboldal

A Magyar Közút mezőkovácsházi mérnökségének weboldala a Roblox szerverhez: élő útinfo, oktatások és toborzás, Discord-belépés, dolgozói panel.

- **Weboldal:** https://ladanyidaniel.github.io/mk-mernokseg/ (GitHub Pages, a `main` ág gyökeréből)
- **API:** https://mk.gekox1111.workers.dev (Cloudflare Worker + D1, a `worker/` mappa)
- **Discord bot:** HTTP-s interakciók a Workerben (`/interactions`), REST API a rangokhoz, becenevekhez, tagimporthoz

## Hogyan működik?

```
 weboldal ──► Worker API ──► D1 adatbázis   (ez az igazi adattár)
                   └──────► Discord webhookok (minden írás kikerül, a csatornák csak olvashatók)
```

Minden, amit a weboldalon beküldenek (jelentkezés, napló, kérelem, ötlet, ticket, projekt, esemény), a D1-be mentődik, és ugyanabban a pillanatban kikerül a megfelelő Discord csatornára is. Ha szerkesztik, elbírálják vagy törlik, a Discord üzenet is frissül vagy törlődik. A Discord-csatornákba a tagok nem írnak, ott csak olvasnak.

| Oldal | Mire jó |
| --- | --- |
| `index.html` | Élő Útinfo tábla, közelgő események, jelentkezés egy kattintással |
| `foglalas.html?event=…` | Egy esemény részletei, jelentkezés és lemondás. Vezetőknek a jelentkezők listája |
| `chat.html` | Gyakori kérdések és ticketek (segítségkérés) |
| `dolgozo.html` | Dolgozói panel: hírfolyam, naplók, kérelmek, ötletek, projektek. Vezetőknek jóváhagyások, események, felhasználók |

A régi `admin.html` és `projektek.html` a panel megfelelő részére irányít át.

## Szerepkörök

| | Vendég | Dolgozó | Supervisor | Admin |
| --- | :-: | :-: | :-: | :-: |
| Jelentkezés eseményre, ticket | ✓ | ✓ | ✓ | ✓ |
| Dolgozói panel, naplók, kérelmek | | ✓ | ✓ | ✓ |
| Bejelentés, hír, utasítás, projekt | | | ✓ | ✓ |
| Kérelmek elbírálása, dolgozó kinevezése | | | ✓ | ✓ |
| Oktatás meghirdetése | | | ✓ | ✓ |
| Útlezárás és toborzás meghirdetése, supervisor kinevezése | | | | ✓ |

Az admin(ok) Discord-felhasználóneve a `worker/wrangler.toml` `ADMINS` sorában van.

## Beállítás (egyszer kell megcsinálni)

### 1. Discord alkalmazás
A [Discord Developer Portalon](https://discord.com/developers/applications) az alkalmazásod **OAuth2 → Redirects** részéhez add hozzá:
```
https://mk.gekox1111.workers.dev/callback
```

### 2. GitHub secretek (repó → Settings → Secrets and variables → Actions)
| Név | Érték |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens → *Edit Cloudflare Workers* sablon, plusz **Account → D1 → Edit** jogosultság |
| `DISCORD_WEBHOOKS` | JSON a webhook URL-ekkel, lásd lent |
| `CLOUDFLARE_ACCOUNT_ID` | (nem kötelező, csak ha több Cloudflare fiókod van) |

A `DISCORD_WEBHOOKS` kulcsai és a csatornák:
```json
{
  "utinfo": "útlezárások",            "toborzas": "toborzás (ha üres: utinfo)",
  "oktatas": "oktatások",             "log": "vezetőségi napló, ticketek",
  "bejelentesek": "", "hirek": "", "utasitasok": "",
  "szolgalati": "", "tankolas": "", "tarolo": "", "jelentes": "",
  "szabadsag": "", "felmondas": "", "palyazatok": "", "eredmenyek": "",
  "projektek": "", "muszaki": "projekt-csatlakozási kérelmek (ha üres: projektek)",
  "engedelyek": "", "tickets": "(ha üres: log)"
}
```
Minden érték egy teljes webhook URL (`https://discord.com/api/webhooks/…`). Ha egy kulcs hiányzik, az a bejegyzés nem kerül ki a Discordra, de az oldalon megmarad.

### 3. Deploy
A `worker/` mappát érintő minden push a `main` ágra automatikusan élesíti a Workert (**Actions → Worker deploy**). Kézzel is indítható: *Run workflow*. Az adatbázis ID-t a workflow magától kikeresi a meglévő `mk` workerből.

## Fejlesztés helyben

```bash
cd worker && npm install
cp .dev.vars.example .dev.vars        # tölts ki teszt értékeket
node test/mock-discord.mjs &          # hamis Discord, semmi nem megy ki élesbe
npx wrangler dev --local
node test/smoke.mjs                   # 73 végpont-teszt
```
A weboldalt bármilyen statikus szerverrel kiszolgálhatod (`python3 -m http.server 8080`), és a böngésző konzolában irányítsd a helyi API-ra: `localStorage.setItem('mk_api','http://127.0.0.1:8787')`.

---
Ez egy Roblox szerepjáték-közösség oldala, nem a Magyar Közút Nonprofit Zrt. hivatalos weboldala.

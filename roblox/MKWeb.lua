--[[ MKWeb – kapcsolat a Mezőkovácsházi Mérnökség weboldalával
     ModuleScript, a ServerScriptService-be tedd (NE a ReplicatedStorage-be!).
     Előfeltétel: Game Settings → Security → Allow HTTP Requests = BE,
     és a Cloudflare Workerben ugyanez a GAME_KEY titkos változó.

     Használat egy szerver scriptből:
       local MKWeb = require(game.ServerScriptService.MKWeb)
       MKWeb.szolgalatBe(player)                      -- szolgálatba lépés (opcionálisan rendszámmal)
       MKWeb.szolgalatKi(player, km, "Mit csinált")  -- szolgálat vége (km és szöveg nem kötelező)
       MKWeb.jarmu("ABC-123", "2020_Fiat_Ducato_MK", player)  -- jármű felvétele / kiosztása
]]
local HttpService = game:GetService("HttpService")

local API = "https://mk.gekox1111.workers.dev"
local KULCS = "IDE_MASOLD_A_GAME_KEY_ERTEKET"   -- ugyanaz, mint a Cloudflare-ben a GAME_KEY

local MKWeb = {}

local function kuld(utvonal, adat)
	local ok, valasz = pcall(function()
		return HttpService:RequestAsync({
			Url = API .. utvonal,
			Method = "POST",
			Headers = { ["Content-Type"] = "application/json", ["X-Game-Key"] = KULCS },
			Body = HttpService:JSONEncode(adat),
		})
	end)
	if not ok then
		warn("[MKWeb] Nem érem el a weboldalt:", valasz)
		return nil
	end
	local eredmeny
	pcall(function() eredmeny = HttpService:JSONDecode(valasz.Body) end)
	if not valasz.Success then
		warn("[MKWeb]", utvonal, valasz.StatusCode, eredmeny and eredmeny.error or "")
		return nil, eredmeny
	end
	return eredmeny
end

-- ── Szolgálat ─────────────────────────────────────────────────────────
function MKWeb.szolgalatBe(player, rendszam)
	return kuld("/jatek/szolgalat", { roblox_id = tostring(player.UserId), action = "be", rendszam = rendszam })
end

function MKWeb.szolgalatKi(player, km, leiras)
	return kuld("/jatek/szolgalat", { roblox_id = tostring(player.UserId), action = "ki", km = km, body = leiras })
end

function MKWeb.szolgalatban(player)
	local e = kuld("/jatek/szolgalat", { roblox_id = tostring(player.UserId), action = "allapot" })
	return e ~= nil and e.szolgalatban == true
end

-- ── Járművek ──────────────────────────────────────────────────────────
-- modell: a jármű modelljének neve a MKOZUTFrakcio mappában (pl. "2020_Mercedes-Benz_Sprinter")
-- felelos: Player (kiosztás neki), false (visszavétel), nil (nem változik)
function MKWeb.jarmu(rendszam, modell, felelos, km)
	local adat = { rendszam = rendszam, tipus = modell, km = km }
	if felelos == false then
		adat.felelos_roblox_id = ""
	elseif felelos ~= nil then
		adat.felelos_roblox_id = tostring(felelos.UserId)
	end
	return kuld("/jatek/jarmu", adat)
end

-- km-óra frissítése (pl. kiszálláskor)
function MKWeb.jarmuKm(rendszam, km)
	return kuld("/jatek/jarmu", { rendszam = rendszam, km = km })
end

-- állapot: "aktiv", "szerviz", "serult", "selejt"
function MKWeb.jarmuAllapot(rendszam, allapot)
	return kuld("/jatek/jarmu", { rendszam = rendszam, allapot = allapot })
end

-- az oldalon nyilvántartott összes jármű (rendszam, tipus, felelos_roblox, allapot, km)
function MKWeb.jarmuLista()
	local e = kuld("/jatek/jarmu", { action = "lista" })
	return e and e.jarmuvek or {}
end

return MKWeb

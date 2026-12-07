--[[ Példa a bekötésre (Script a ServerScriptService-ben, a MKWeb modul mellett).
     Ezt igazítsd a saját rendszeredhez: ahol nálad a szolgálatba lépés / jármű lehívás történik,
     ott hívd meg a MKWeb függvényeit. ]]
local Players = game:GetService("Players")
local MKWeb = require(script.Parent.MKWeb)

-- Ha valaki szolgálatban lép ki a játékból, a szolgálata lezárul (a napló elkészül az oldalon).
Players.PlayerRemoving:Connect(function(player)
	MKWeb.szolgalatKi(player, nil, "Kilépett a játékból")
end)

--[[ Példák:

-- Szolgálat gomb (RemoteEvent):
game.ReplicatedStorage.SzolgalatEvent.OnServerEvent:Connect(function(player, be)
	if be then MKWeb.szolgalatBe(player) else MKWeb.szolgalatKi(player) end
end)

-- Jármű lehívásakor (a modell neve pl. "2020_Fiat_Ducato_MK"):
MKWeb.jarmu("MKZ-001", auto.Name, player)

-- Kiszálláskor km frissítés:
MKWeb.jarmuKm("MKZ-001", 1534)
]]

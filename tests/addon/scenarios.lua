-- Scenarios of the in-game loot module, run in the fake client of harness.lua.
-- Usage: lua5.1 tests/addon/scenarios.lua addon/BigoutsNaddon
-- Prints "ok <name>" or "not ok <name>: <error>" per scenario, then "EXPORT=<code>" lines that
-- tests/addon/loot-addon.test.ts hands to the website's decoder. Exits 1 when one fails.

local here = arg[0]:match("^(.*)/[^/]*$") or "."
local H = dofile(here .. "/harness.lua")
local addonDir = arg[1] or "addon/BigoutsNaddon"

local exports = {}

local function eq(actual, expected, what)
  if actual ~= expected then
    error(string.format("%s: expected %s, got %s", what or "value", tostring(expected), tostring(actual)), 2)
  end
end

local function truthy(value, what)
  if not value then error((what or "value") .. " should be set", 2) end
end

local function strip(text)
  return (tostring(text):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|cnIQ%d:", ""):gsub("|H.-|h", ""):gsub("|h", ""):gsub("|r", ""))
end

local function rollsBy(world, name)
  local out = {}
  for _, entry in ipairs(world.ns.Rolls.Sorted()) do
    if entry.key == name then out[#out + 1] = entry end
  end
  return out
end

--- A Gargul-style softres.it export: base64 of zlib JSON, built with the add-on's own pieces
--- when no compressor is around (stored deflate block).
local function storedZlib(text)
  local out = { string.char(0x78, 0x01) }
  local pos = 1
  repeat
    local chunk = text:sub(pos, pos + 65534)
    pos = pos + #chunk
    local last = pos > #text and 1 or 0
    out[#out + 1] = string.char(last, #chunk % 256, math.floor(#chunk / 256), (65535 - #chunk) % 256, math.floor((65535 - #chunk) / 256))
    out[#out + 1] = chunk
  until pos > #text
  out[#out + 1] = string.char(0, 0, 0, 0)
  return table.concat(out)
end

local function gargulExport(world, json)
  local raw = storedZlib(json)
  local b64 = world.ns.Util.Base64UrlEncode(raw):gsub("%-", "+"):gsub("_", "/")
  return b64 .. string.rep("=", (4 - #b64 % 4) % 4)
end

local SOFTRES_JSON = [[{"metadata":{"id":"abcd12","instance":"onyxia","createdAt":1765300000},
"softreserves":[
 {"name":"Sarouelman Lebabos","class":"Shaman","items":[18205,17078],"note":"","plus":1},
 {"name":"Orwen","class":"Warrior","items":[{"id":18205}],"note":"tank"},
 {"name":"Absent Personne","class":"Mage","items":[17078]}],
"hardreserves":[{"id":18423,"for":"Quête de la guilde","note":""}]}]]

local scenarios = {}
local function scenario(name, fn) scenarios[#scenarios + 1] = { name = name, fn = fn } end

scenario("loads, registers /butin and the soft-reserve tooltip", function()
  local w = H.World()
  truthy(SlashCmdList.BIGOUTSNADDONLOOT, "slash command")
  eq(SLASH_BIGOUTSNADDONLOOT1, "/butin")
  truthy(SlashCmdList.BIGOUTSNADDON, "the /fraid command still exists")
  truthy(w.tooltipCalls[0], "tooltip post-call")
  truthy(BigoutsNaddon_OnAddonCompartmentClick, "addon compartment")
  eq(type(BigoutsNaddonDB.loot.settings), "table", "saved settings")
  eq(BigoutsNaddonDB.loot.settings.msMax, 100)
end)

scenario("turns the old ForeverRaids add-on off when both are loaded", function()
  local w = H.World({ otherAddOns = { ForeverRaids = true } })
  w:fire("PLAYER_LOGIN")
  eq(#w.disabledAddOns, 1, "add-ons turned off")
  eq(w.disabledAddOns[1].name, "ForeverRaids")
  eq(w.disabledAddOns[1].character, nil, "for every character")
  truthy(w.addOnsSaved, "add-on list saved")
  truthy(w:printedContaining("l'ancien add-on ForeverRaids est encore installé"), "player told")

  local alone = H.World()
  alone:fire("PLAYER_LOGIN")
  eq(#alone.disabledAddOns, 0, "nothing to turn off")
  eq(alone:printedContaining("ForeverRaids"), nil, "nothing said")
end)

scenario("keeps saved settings and fixes broken ones", function()
  local w = H.World({ db = { loot = { settings = { rollSeconds = 30, msMax = "cent" }, sessions = {} } } })
  eq(w.ns.Store.settings.rollSeconds, 30, "kept")
  eq(w.ns.Store.settings.msMax, 100, "repaired")
end)

scenario("lists the items the master looter receives in a raid, with the boss", function()
  local w = H.World()
  w:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  w:loot(18205)
  w:loot(22222, 2)
  w:loot(12345) -- green: under the default threshold
  local session = w.ns.Store.Current()
  local pending = w.ns.Awards.Pending(session)
  eq(#pending, 3, "pending items")
  eq(pending[1].item.id, 18205)
  eq(pending[1].boss.name, "Onyxia")
  eq(session.zone.name, "Repaire d'Onyxia")
  eq(session.zone.instanceId, 249)
  eq(#session.bosses, 1)
  truthy(session.players["Sarouelman Lebabos"], "raid members recorded")
  truthy(w.named.BigoutsNaddonLootFrame and w.named.BigoutsNaddonLootFrame:IsShown(), "window opened")
end)

scenario("ignores loot outside a raid group and failed boss attempts", function()
  local w = H.World({ raid = false })
  w:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 0)
  w:loot(18205)
  eq(w.ns.Store.Current(), nil, "no session")
end)

scenario("lists a boss corpse's items once when the master looter opens it", function()
  local w = H.World({ lootMethod = 2 })
  w:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  w:openLoot({ 18205, 17078, 12345, 17078 })
  local session = w.ns.Store.Current()
  local pending = w.ns.Awards.Pending(session)
  eq(#pending, 3, "the green one stays out, both copies listed")
  eq(pending[1].where, "corpse")
  eq(pending[1].boss.name, "Onyxia")
  truthy(w:printedContaining("3 objets sur le corps"), "said in the chat frame")
  truthy(w.named.BigoutsNaddonLootFrame and w.named.BigoutsNaddonLootFrame:IsShown(), "window opened")
  w:closeLoot()
  w.named.BigoutsNaddonLootFrame:Hide()
  w:openLoot()
  eq(#w.ns.Awards.Pending(session), 3, "opened again: nothing new")
  truthy(w.named.BigoutsNaddonLootFrame:IsShown(), "the window shows up again: items still to hand out")
  for _, entry in ipairs(w.ns.Awards.Pending(session)) do w.ns.Awards.RemovePending(entry.id) end
  w:closeLoot()
  w.named.BigoutsNaddonLootFrame:Hide()
  w:openLoot()
  eq(w.named.BigoutsNaddonLootFrame:IsShown(), false, "nothing left to hand out: the window stays closed")

  local epics = H.World({ lootMethod = 2, lootThreshold = 4 }) -- blue items go to the group's rolls
  epics:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  epics:openLoot({ 22222, 18205 })
  local listed = epics.ns.Awards.Pending(epics.ns.Store.Current())
  eq(#listed, 1, "only the epic one")
  eq(listed[1].item.id, 18205)

  local other = H.World() -- group loot: the corpse is not ours to hand out
  other:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  other:openLoot({ 18205 })
  eq(#other.ns.Awards.Pending(other.ns.Store.Current()), 0, "group loot: not listed")
end)

scenario("gives a roll's winner the item straight from the corpse", function()
  local w = H.World({ lootMethod = 2 })
  w:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  w:openLoot({ 18205, 17078 })
  w.keys.alt = true
  HandleModifiedItemClick(H.Link(18205)) -- Alt+click in the loot window
  w.keys.alt = false
  local frame = w.named.BigoutsNaddonRollFrame
  eq(frame.prepared.pending.where, "corpse", "the corpse's entry")
  frame.start:Click()
  w:roll("Orwen Valcourt", 99, 1, 100)
  w:roll("Sarouelman Lebabos", 40, 1, 100)
  w:advance(21)
  local award = w.ns.Rolls.AwardTo(w.ns.Rolls.Leaders()[1])
  eq(w.given[1] and w.given[1].to, "Orwen Valcourt", "handed out by the game")
  w:advance(1)
  eq(award.traded, true, "delivered")
  eq(w.ns.Awards.EntryOf(award).where, "given")
  eq(#w.ns.Awards.Owed(), 0, "nothing to trade")
  eq(#w.ns.Awards.Pending(w.ns.Store.Current()), 1, "the other item still to hand out")
  local sent
  for _, message in ipairs(w.addonSent) do
    if message.text:sub(1, 2) == "A~" then sent = message.text end
  end
  truthy(sent and sent:find("~corpse$"), "the winner hears it comes from the corpse: " .. tostring(sent))
end)

scenario("records an item handed out with the game's own menu", function()
  local w = H.World({ lootMethod = 2 })
  w:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  w:openLoot({ 18205, 17078 })
  local session = w.ns.Store.Current()
  w.ns.UI.RollFor(w.ns.Awards.Pending(session)[1])
  w:roll("Bjorn Pierrefroide", 64, 1, 99)
  w:advance(21)
  w:handOut(w:slotOf(18205), 5) -- the game's menu, to Bjorn
  w:advance(1)
  local award = session.awards[1]
  eq(award.player, "Bjorn Pierrefroide")
  eq(award.kind, "os", "his roll is kept")
  eq(award.roll, 64)
  eq(award.traded, true)
  eq(w.ns.Rolls.current.state, "awarded")
  eq(#w.given, 1, "not handed out twice")
  w:handOut(w:slotOf(17078), 3) -- no roll for this one
  w:advance(1)
  eq(session.awards[2].player, "Éloïse Brisecorne")
  eq(session.awards[2].kind, "free")
  eq(#w.ns.Awards.Pending(session), 0)
  eq(#w.ns.Awards.Owed(), 0)
end)

scenario("an award made with the corpse closed leaves when it opens again", function()
  local w = H.World({ lootMethod = 2 })
  w:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  w:openLoot({ 18205 })
  w:closeLoot()
  local entry = w.ns.Awards.Pending(w.ns.Store.Current())[1]
  local award = w.ns.Awards.Give(entry.item, "Sarouelman Lebabos", "SHAMAN", "free", nil, { pending = entry })
  truthy(w:printedContaining("partira chez Sarouelman Lebabos à la prochaine ouverture du corps"), "told")
  eq(#w.given, 0)
  w.ns.UI.ShowMaster("owed")
  eq(strip(w.named.BigoutsNaddonLootFrame.lists.owed.rows[1].left:GetText()), "sur le corps")
  w:openLoot()
  w:advance(1)
  eq(w.given[1] and w.given[1].to, "Sarouelman Lebabos", "handed out on opening")
  eq(award.traded, true)
end)

scenario("an item the master looter loots to their bags is listed once, to trade", function()
  local w = H.World({ lootMethod = 2 })
  w:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  w:openLoot({ 22222 })
  w:handOut(1, 1) -- the master looter takes it
  w:advance(1)
  local pending = w.ns.Awards.Pending(w.ns.Store.Current())
  eq(#pending, 1, "still one entry")
  eq(pending[1].where, "bags")
end)

scenario("says when the game refuses the winner or the item stays on the corpse", function()
  local w = H.World({ lootMethod = 2 })
  w:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  w:openLoot({ 18205 })
  w.ineligible.Orwen = true
  local entry = w.ns.Awards.Pending(w.ns.Store.Current())[1]
  local award = w.ns.Awards.Give(entry.item, "Orwen Valcourt", "WARRIOR", "ms", 90, { pending = entry })
  truthy(w:printedContaining("le jeu refuse de donner"), "refusal told")
  eq(award.traded, false)
  eq(#w.ns.Awards.Owed(), 1, "still owed, to trade")
  w.ineligible.Orwen = nil
  w.fullBags = true
  w:closeLoot()
  w:openLoot()
  w:advance(3)
  truthy(w:printedContaining("n'est pas parti chez Orwen Valcourt"), "failure noticed")
  w.fullBags = false
  w:closeLoot()
  w:openLoot()
  w:advance(1)
  eq(award.traded, true, "delivered on the next try")
end)

scenario("runs a roll: announce, countdown, rolls sorted, award", function()
  local w = H.World()
  w:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  w:loot(18205)
  local entry = w.ns.Awards.Pending(w.ns.Store.Current())[1]
  w.ns.UI.RollFor(entry)
  local start = w.chat[1]
  truthy(start, "announcement")
  eq(start.channel, "RAID_WARNING", "leader announces in raid warning")
  truthy(start.text:find("/roll 100 = Besoin", 1, true), "Besoin explained")
  truthy(start.text:find("|Hitem:18205", 1, true), "item link in the announcement")
  w:advance(0.5)
  eq(w.addonSent[1].text:sub(1, 2), "R~", "roll message to the raid")
  -- The raider window shows for us too (we lead, so we are trusted).
  truthy(w.named.BigoutsNaddonRollPopup and w.named.BigoutsNaddonRollPopup:IsShown(), "raider window")
  w.ns.Raider.Roll("high")
  eq(w.rolled[1].high, 100, "Besoin rolls 1-100")

  w:roll("Sarouelman Lebabos", 87, 1, 100)
  w:roll("Éloïse-Brisecorne", 95, 1, 99)
  w:roll("Orwen Valcourt", 99, 1, 100)
  w:roll("Orwen Valcourt", 100, 1, 100) -- second roll: ignored
  w:roll("Bjorn Pierrefroide", 50, 1, 50) -- wrong die
  w:roll("Quelqu'un Dehors", 100, 1, 100) -- not in the group
  w:advance(15)
  truthy(w:chatContaining("Plus que 5 s"), "countdown")
  w:advance(6)
  truthy(w:chatContaining("Fin des jets"), "end announced")
  local sorted = w.ns.Rolls.Sorted()
  eq(sorted[1].key, "Orwen Valcourt")
  eq(sorted[1].kind, "ms")
  eq(sorted[2].key, "Sarouelman Lebabos")
  eq(sorted[3].key, "Éloïse Brisecorne")
  eq(sorted[3].kind, "os")
  eq(#rollsBy(w, "Orwen Valcourt"), 2)
  eq(rollsBy(w, "Orwen Valcourt")[2].reason, "relance ignorée")
  eq(rollsBy(w, "Bjorn Pierrefroide")[1].reason, "mauvais dé")
  eq(rollsBy(w, "Quelqu'un Dehors")[1].reason, "hors du groupe")
  local leaders = w.ns.Rolls.Leaders()
  eq(#leaders, 1)

  -- Late roll within the grace period still counts; later ones do not.
  w:roll("Sokushi Seigen", 12, 1, 100)
  eq(#rollsBy(w, "Sokushi Seigen"), 1, "late roll within 2 s")
  w:advance(5)
  w:roll("Bjorn Pierrefroide", 77, 1, 100)
  eq(#rollsBy(w, "Bjorn Pierrefroide"), 1, "roll after the grace period ignored")

  local award = w.ns.Rolls.AwardTo(leaders[1])
  eq(award.player, "Orwen Valcourt")
  eq(award.kind, "ms")
  eq(award.roll, 99)
  eq(award.boss, 1084)
  eq(award.bossName, "Onyxia")
  eq(award.traded, false)
  truthy(w:chatContaining("→ Orwen Valcourt (Besoin 99)"), "award announced")
  eq(entry.state, "awarded")
  eq(#w.ns.Awards.Owed("Orwen Valcourt"), 1)
end)

scenario("counts main-spec wins (+1) and can put the fewest first", function()
  local w = H.World()
  w.ns.Store.settings.plusOnePriority = true
  w.ns.Awards.Give(18205, "Orwen Valcourt", "WARRIOR", "ms", 90)
  w.ns.Rolls.Start(17078)
  w:roll("Orwen Valcourt", 99, 1, 100)
  w:roll("Sarouelman Lebabos", 40, 1, 100)
  local sorted = w.ns.Rolls.Sorted()
  eq(sorted[1].key, "Sarouelman Lebabos", "fewer wins first")
  eq(sorted[2].plus, 1)
end)

scenario("settles a tie with a second roll between the tied players only", function()
  local w = H.World()
  w.ns.Rolls.Start(17078)
  w:roll("Orwen Valcourt", 90, 1, 100)
  w:roll("Sarouelman Lebabos", 90, 1, 100)
  w:roll("Bjorn Pierrefroide", 30, 1, 100)
  w:advance(21)
  eq(#w.ns.Rolls.Leaders(), 2, "tie")
  local roll = w.ns.Rolls.RerollTie()
  truthy(roll, "re-roll")
  truthy(w:chatContaining("Égalité pour"), "tie announced")
  w:roll("Bjorn Pierrefroide", 100, 1, 100)
  w:roll("Orwen Valcourt", 40, 1, 100)
  w:roll("Sarouelman Lebabos", 70, 1, 100)
  w:advance(21)
  local leaders = w.ns.Rolls.Leaders()
  eq(#leaders, 1)
  eq(leaders[1].key, "Sarouelman Lebabos")
  eq(leaders[1].kind, "ms")
  eq(rollsBy(w, "Bjorn Pierrefroide")[1].reason, "pas dans l'égalité")
end)

scenario("cancels a roll", function()
  local w = H.World()
  w.ns.Rolls.Start(17078)
  w.ns.Rolls.Cancel()
  truthy(w:chatContaining("Jet annulé"), "cancel announced")
  eq(w.ns.Rolls.current, nil)
  w:advance(30)
  eq(w:chatContaining("Fin des jets"), nil, "no end after a cancel")
end)

scenario("imports the softres.it Gargul export and rolls a reserved item among its reservers", function()
  local w = H.World()
  local ok, message = w.ns.SoftRes.Import(gargulExport(w, SOFTRES_JSON))
  truthy(ok, message)
  eq(#w.ns.SoftRes.For(18205), 2, "two reserves on the collar")
  eq(w.ns.SoftRes.For(18205)[1].player, "Sarouelman Lebabos", "+1 first")
  eq(w.ns.SoftRes.For(18205)[1].class, "SHAMAN")
  eq(w.ns.SoftRes.Hard(18423).player, "Quête de la guilde")
  truthy(message:find("4 réservations de 3 joueurs", 1, true), message)

  -- Orwen reserved as a bare first name: found in the group.
  local split = w.ns.Rolls.Reservers(18205)
  eq(#split.present, 2)
  w.ns.Rolls.Start(18205)
  truthy(w:chatContaining("réservé par"), "SR roll announced")
  w:roll("Bjorn Pierrefroide", 100, 1, 100)
  w:roll("Orwen Valcourt", 20, 1, 100)
  w:roll("Sarouelman Lebabos", 60, 1, 100)
  w:advance(21)
  local leaders = w.ns.Rolls.Leaders()
  eq(leaders[1].key, "Sarouelman Lebabos")
  eq(leaders[1].kind, "sr")
  eq(rollsBy(w, "Bjorn Pierrefroide")[1].reason, "pas de réservation")
  w.ns.Rolls.AwardTo(leaders[1])
  local session = w.ns.Store.Current()
  eq(#session.reserves, 4, "reserves kept with the session")

  -- Tooltip line.
  w.tooltipCalls[0](GameTooltip, { id = 18205 })
  truthy(strip(w.tooltipLines[1]):find("Réservé (SR) par : Sarouelman Lebabos +1, Orwen", 1, true), w.tooltipLines[1])

  -- Hard reserve: tooltip and windows say so.
  local before = #w.tooltipLines
  w.tooltipCalls[0](GameTooltip, { id = 18423 })
  truthy(strip(w.tooltipLines[before + 1] or ""):find("Réservé (HR) pour : Quête de la guilde", 1, true), w.tooltipLines[before + 1])
  w:loot(18423)
  local hardEntry
  for _, entry in ipairs(w.ns.Awards.Pending(session)) do
    if entry.item.id == 18423 then hardEntry = entry end
  end
  truthy(hardEntry, "hard-reserved item pending")
  w.ns.UI.RollFor(hardEntry)
  truthy(strip(w.named.BigoutsNaddonRollFrame.sr:GetText() or ""):find("HR : Quête de la guilde", 1, true), "HR in the roll window")
end)

scenario("offers a single present reserver the item without a roll", function()
  local w = H.World()
  assert(w.ns.SoftRes.Import(gargulExport(w, SOFTRES_JSON)))
  w:loot(17078) -- reserved by Sarouelman (here) and Absent Personne (not here)
  local entry = w.ns.Awards.Pending(w.ns.Store.Current())[1]
  w.ns.UI.RollFor(entry)
  eq(#w.chat, 0, "nothing announced yet")
  local frame = w.named.BigoutsNaddonRollFrame
  truthy(frame and frame:IsShown(), "roll window prepared")
  eq(frame.prepared.only.key, "Sarouelman Lebabos")
  frame.giveSr:Click()
  local award = w.ns.Store.Current().awards[1]
  eq(award.player, "Sarouelman Lebabos")
  eq(award.kind, "sr")
  eq(entry.state, "awarded")
end)

scenario("reads the softres.it CSV export", function()
  local w = H.World()
  local csv = 'ItemId,Name,Class,Note,Plus,Date\n18205,"Sarouelman Lebabos",Shaman,"pour le ""tank""",2,2026-12-09\n17078,Orwen,Warrior,,0,2026-12-09\n'
  local ok, message = w.ns.SoftRes.Import(csv)
  truthy(ok, message)
  local entry = w.ns.SoftRes.For(18205)[1]
  eq(entry.player, "Sarouelman Lebabos")
  eq(entry.plus, 2)
  eq(entry.note, 'pour le "tank"')
  eq(w.ns.SoftRes.For(17078)[1].class, "WARRIOR")
end)

scenario("reads today's softres.it exports: Gargul JSON with item objects, and the CSV", function()
  local w = H.World()
  -- Shape of a live export (2026): item objects, plusOnes, snake_case dates, nulls, escaped slashes.
  local json = [[{"metadata":{"id":"Le3KEOe6","url":"https:\/\/softres.it\/raid\/Le3KEOe6","instances":["onyxia"],
"hidden":false,"created_at":1785674585,"updated_at":1785674682,"raidStartsAt":null,"lockedAt":null,"discordUrl":"",
"note":"","bonusrolls_consumed_on_use":false},
"softreserves":[{"rollBonus":0,"plusOnes":2,"name":"Sarouelman Lebabos","class":"shaman","note":"",
  "items":[{"id":18205,"note":"","order":0},{"id":18205,"note":"","order":1}]},
 {"rollBonus":0,"plusOnes":0,"name":"Bjorn","class":"Death Knight","note":"","items":[{"id":17078,"note":"","order":0}]}],
"hardreserves":[{"id":18423,"for":"","note":"HR pour la guilde"}],"bonusrolls":[{"name":"Bjorn","bonus":10}]}]]
  local ok, message = w.ns.SoftRes.Import(gargulExport(w, json))
  truthy(ok, message)
  local collar = w.ns.SoftRes.For(18205)
  eq(#collar, 1, "one line per player")
  eq(collar[1].count, 2, "reserved twice")
  eq(collar[1].plus, 2)
  eq(collar[1].class, "SHAMAN")
  eq(w.ns.SoftRes.For(17078)[1].class, "DEATHKNIGHT")
  eq(w.ns.SoftRes.Hard(18423).note, "HR pour la guilde")
  eq(w.ns.Store.db.softres.raidId, "Le3KEOe6")
  w.tooltipCalls[0](GameTooltip, { id = 18205 })
  local line = strip(w.tooltipLines[#w.tooltipLines])
  truthy(line:find("Sarouelman Lebabos x2 +2", 1, true), line)

  -- Today's CSV: CRLF, "Raider ..." columns, a quoted item name with a comma.
  local csv = "Item Name,Item ID,From,Raider Name,Raider Class,Raider Spec,Raider Note,Extra Reserves,Date\r\n"
    .. '"Collier d\'Eskhandar, le vrai",18205,Onyxia,Sarouelman Lebabos,Shaman,Elemental,,0,2026-12-09 20:44:11\r\n'
    .. 'Ailes-de-ténèbres,17078,Onyxia,Orwen,Warrior,Protection,"pour le ""tank""",0,2026-12-09 20:45:00\r\n'
  ok, message = w.ns.SoftRes.Import(csv)
  truthy(ok, message)
  eq(w.ns.SoftRes.For(18205)[1].player, "Sarouelman Lebabos")
  eq(w.ns.SoftRes.For(17078)[1].note, 'pour le "tank"')
  eq(w.ns.SoftRes.For(17078)[1].class, "WARRIOR")
end)

scenario("refuses what it cannot read, and keeps the previous list", function()
  local w = H.World()
  assert(w.ns.SoftRes.Import('{"softreserves":[{"name":"Orwen","items":[17078]}]}'))
  local ok, message = w.ns.SoftRes.Import("ceci n'est pas un export")
  eq(ok, false)
  truthy(message:find("illisible", 1, true), message)
  eq(#w.ns.SoftRes.For(17078), 1, "previous list kept")
  ok = w.ns.SoftRes.Import('{"softreserves":[]}')
  eq(ok, false, "empty export refused")
end)

scenario("hands owed items over in the trade window and marks them traded", function()
  local w = H.World({
    bags = {
      [0] = {
        [1] = { id = 18205, bound = true, tradeLeft = "1 h 52 min" },
        [2] = { id = 17078, bound = true }, -- trade timer over
      },
    },
  })
  w.ns.Awards.Give(18205, "Sarouelman Lebabos", "SHAMAN", "ms", 87)
  w.ns.Awards.Give(17078, "Sarouelman Lebabos", "SHAMAN", "os", 50)
  w.ns.Awards.Give(22222, "Orwen Valcourt", "WARRIOR", "free")
  w.trade.partner = w.group[2]
  w:fire("TRADE_SHOW")
  w:advance(1)
  eq(w.trade.slots[1], H.Link(18205), "owed item in the trade")
  eq(w.trade.slots[2], nil, "untradeable copy left out")
  truthy(w:printedContaining("introuvable"), "missing item reported")
  w:fire("TRADE_ACCEPT_UPDATE", 1, 1)
  w:fire("UI_INFO_MESSAGE", 0, ERR_TRADE_COMPLETE)
  w:fire("TRADE_CLOSED")
  local owed = w.ns.Awards.Owed("Sarouelman Lebabos")
  eq(#owed, 1, "one still owed")
  eq(owed[1].item, 17078)
  eq(#w.ns.Awards.Owed("Orwen Valcourt"), 1, "someone else's untouched")
  -- The trade time left shows in the window.
  local found = w.ns.Trade.Find({ item = 18205 })
  eq(found.left, "1 h 52 min")
end)

scenario("waits for the end of the chat lockdown to announce", function()
  local w = H.World()
  w.lockdown = true
  w.ns.Rolls.Start(17078)
  eq(#w.chat, 0, "nothing sent during the lockdown")
  w:advance(3)
  eq(#w.chat, 0)
  w.lockdown = false
  w:advance(3)
  truthy(#w.chat >= 1, "sent after it")
  truthy(w.chat[1].text:find("Jet pour", 1, true), "in order")
end)

scenario("only trusted players open the raider window", function()
  local w = H.World()
  local deliver = w.ns.Comm.Deliver
  deliver("R~abc~item:17078~20~open~100~99~", "Bjorn-Pierrefroide") -- a member, not a leader
  local popup = w.named.BigoutsNaddonRollPopup
  eq(popup and popup:IsShown() or false, false, "ignored")
  deliver("R~abc~item:17078~20~sr~100~0~Orwen Valcourt", "Éloïse-Brisecorne") -- an assistant
  popup = w.named.BigoutsNaddonRollPopup
  truthy(popup:IsShown(), "shown")
  eq(w.ns.Raider.active.allowed, false, "reserved by someone else")
  w.ns.Raider.Roll("high")
  eq(#w.rolled, 1, "the window has no die for you, but a stray call still rolls once")
  deliver("X~abc", "Éloïse-Brisecorne")
  eq(popup:IsShown(), false, "closed at the end")
end)

scenario("Alt+click prepares a roll; /butin donner awards without one", function()
  local w = H.World()
  w.keys.alt = true
  HandleModifiedItemClick(H.Link(18205))
  local frame = w.named.BigoutsNaddonRollFrame
  truthy(frame and frame:IsShown(), "roll window")
  eq(frame.prepared.item.id, 18205)
  frame.start:Click()
  truthy(w.ns.Rolls.IsRunning(), "started from the window")
  w.ns.Rolls.Cancel()
  w.keys.alt = false
  SlashCmdList.BIGOUTSNADDONLOOT("donner " .. H.Link(22222) .. " Bjorn")
  local award = w.ns.Store.Current().awards[1]
  eq(award.player, "Bjorn Pierrefroide")
  eq(award.kind, "free")
end)

scenario("gives without a roll from the menu, for disenchanting too", function()
  local w = H.World()
  w:loot(22222)
  w:loot(18205)
  local pending = w.ns.Awards.Pending(w.ns.Store.Current())
  w.ns.UI.ShowMaster("pending")
  local frame = w.named.BigoutsNaddonLootFrame
  local row = frame.lists.pending.rows[1]
  row.give:Click()
  w:clickMenu(w.menus[#w.menus], "Désenchantement / banque", "Bjorn Pierrefroide")
  eq(pending[1].state, "awarded")
  eq(w.ns.Store.Current().awards[1].kind, "de")
  local second = frame.lists.pending.rows[1]
  eq(second.entry.item.id, 18205, "list refreshed")
end)

scenario("reopens an ended roll instead of rolling again, and never awards twice", function()
  local w = H.World()
  w:loot(18205)
  local entry = w.ns.Awards.Pending(w.ns.Store.Current())[1]
  w.ns.UI.RollFor(entry)
  w:roll("Orwen Valcourt", 80, 1, 100)
  w.named.BigoutsNaddonRollFrame:Hide() -- closed while it runs
  w:advance(21)
  w.ns.UI.ShowMaster("pending")
  truthy(w.named.BigoutsNaddonLootFrame.showRoll:IsShown(), "a button brings the roll back")
  local announced = #w.chat
  w.ns.UI.RollFor(entry)
  eq(#w.chat, announced, "no new roll announced")
  eq(w.ns.Rolls.current.state, "ended")
  truthy(w.named.BigoutsNaddonRollFrame:IsShown(), "results shown again")
  -- Given from the menu while its roll waits: the roll is settled, no second award possible.
  local row = w.named.BigoutsNaddonLootFrame.lists.pending.rows[1]
  row.give:Click()
  w:clickMenu(w.menus[#w.menus], "Bjorn Pierrefroide")
  eq(w.ns.Rolls.current, nil, "roll settled")
  eq(entry.state, "awarded")
  eq(w.ns.Awards.Give(entry.item, "Orwen Valcourt", "WARRIOR", "ms", 80, { pending = entry }), nil, "second award refused")
  eq(#w.ns.Store.Current().awards, 1)
end)

scenario("takes an award back", function()
  local w = H.World()
  w:loot(18205)
  local entry = w.ns.Awards.Pending(w.ns.Store.Current())[1]
  local award = w.ns.Awards.Give(entry.item, "Orwen Valcourt", "WARRIOR", "ms", 50, { pending = entry })
  eq(entry.state, "awarded")
  truthy(w.ns.Awards.Undo(award.uid), "undone")
  eq(entry.state, "pending")
  eq(#w.ns.Store.Current().awards, 0)
  truthy(w:chatContaining("Attribution annulée"), "announced")
end)

scenario("opens a new session in another raid or after a long break", function()
  local w = H.World()
  w:loot(18205)
  local first = w.ns.Store.Current()
  w:advance(3600)
  w:loot(22222)
  eq(w.ns.Store.Current(), first, "same raid, same session")
  w.instance = { name = "Sommet d'Hyjal", kind = "raid", id = 3001, size = 20 }
  w:loot(17078)
  local second = w.ns.Store.Current()
  truthy(second ~= first, "new raid, new session")
  eq(second.zone.name, "Sommet d'Hyjal")
  w:advance(7 * 3600)
  w:loot(17078)
  truthy(w.ns.Store.Current() ~= second, "new session after 7 idle hours")
  eq(#w.ns.Store.Sessions(), 3)
end)

scenario("treats a dungeon done in a raid group (UBRS) as the session's instance", function()
  local w = H.World()
  w:loot(18205)
  local ony = w.ns.Store.Current()
  -- Upper Blackrock Spire: a "party" instance of the Blackrock Spire map, for ten players.
  w.instance = { name = "Pic Rochenoire", kind = "party", id = 229, size = 10 }
  w:advance(1800)
  w:loot(22222)
  local ubrs = w.ns.Store.Current()
  truthy(ubrs ~= ony, "Onyxia earlier tonight stays its own session")
  eq(ubrs.zone.name, "Pic Rochenoire")
  eq(ubrs.zone.instanceId, 229)
  eq(ubrs.zone.size, 10)
  truthy(w.ns.Store.Describe(ubrs):find("^Pic Rochenoire · "), "named after the dungeon, not \"hors raid\"")

  -- In a five-player group the dungeon is not a raid: no instance recorded.
  local party = H.World({ raid = false })
  party.instance = { name = "Pic Rochenoire", kind = "party", id = 229, size = 10 }
  local zone, inRaid = party.ns.Store.Zone()
  eq(inRaid, false)
  eq(zone.name, "")
end)

scenario("exports the session for the website", function()
  local w = H.World()
  assert(w.ns.SoftRes.Import(gargulExport(w, SOFTRES_JSON)))
  w:fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
  w:loot(18205)
  w:loot(18423)
  local pending = w.ns.Awards.Pending(w.ns.Store.Current())
  w.ns.Awards.Give(pending[1].item, "Sarouelman Lebabos", "SHAMAN", "sr", 60, { pending = pending[1] })
  w.ns.Awards.Give(pending[2].item, "Sokushi Seigen", "PRIEST", "free", nil, { pending = pending[2] })
  w.ns.Awards.Give(22222, "Bjorn Pierrefroide", "MAGE", "de")
  local session = w.ns.Store.Current()
  local code = w.ns.Export.Code(session)
  truthy(code:match("^!FRL1![A-Za-z0-9_-]+$"), "code shape")
  local data = assert(w.ns.Util.JsonDecode(w.ns.Util.Base64Decode(code:sub(7))))
  eq(data.v, 1)
  eq(data.kind, "loot")
  eq(data.id, session.id)
  eq(data.zone.name, "Repaire d'Onyxia")
  eq(data.zone.instanceId, 249)
  eq(data.exportedBy, "Sokushi Seigen")
  eq(#data.awards, 3)
  eq(data.awards[1].kind, "sr")
  eq(data.awards[1].bossName, "Onyxia")
  eq(data.awards[1].traded, false)
  eq(data.awards[2].traded, true, "the master looter's own item needs no trade")
  eq(data.awards[2].roll, nil, "no roll: null")
  eq(#data.reserves, 4)
  eq(#data.bosses, 1)
  truthy(#data.players >= 5, "players")
  -- The window shows the same code.
  w.ns.UI.ShowExport()
  eq(w.named.BigoutsNaddonLootExportFrame.code, code)
  exports[#exports + 1] = code
end)

scenario("exports an empty session too", function()
  local w = H.World()
  local session = w.ns.Store.New()
  local code = w.ns.Export.Code(session)
  local data = assert(w.ns.Util.JsonDecode(w.ns.Util.Base64Decode(code:sub(7))))
  eq(#data.awards, 0)
  exports[#exports + 1] = code
end)

scenario("plays alone: announcements printed, messages looped back", function()
  local w = H.World({ solo = true })
  w.ns.Rolls.Start(17078)
  eq(#w.chat, 0, "no chat out of a group")
  truthy(w:printedContaining("toi seul le vois"), "printed instead")
  truthy(w.named.BigoutsNaddonRollPopup and w.named.BigoutsNaddonRollPopup:IsShown(), "your own raider window")
  w:roll("Sokushi Seigen", 42, 1, 100)
  eq(#rollsBy(w, "Sokushi Seigen"), 1, "solo roll counted")
end)

local failed = H.Run(addonDir, scenarios)
for _, code in ipairs(exports) do io.write("EXPORT=", code, "\n") end
os.exit(failed == 0 and 0 or 1)

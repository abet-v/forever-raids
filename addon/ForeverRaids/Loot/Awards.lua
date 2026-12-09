-- Forever Raids, loot module: items to hand out and awards.
--
-- The items to hand out come from the corpses the master looter opens (LootWindow.lua) or reach
-- the master looter's bags (from S.settings.minQuality on, in a raid group). An award ties an item
-- to a winner: an item still on its corpse goes to the winner through the loot window, an item in
-- the bags stays "owed" until a trade hands it over (Trade.lua), while its trade timer runs. The
-- boss an item came from is the last boss killed in the 10 minutes before.

local _, ns = ...
local U, S, C = ns.Util, ns.Store, ns.Comm

local A = {}
ns.Awards = A

A.KINDS = { "sr", "ms", "os", "free", "de" }
A.KIND_LABEL = { sr = "Réservation", ms = "Besoin", os = "Second", free = "Attribué", de = "Désenchantement" }

local BOSS_WINDOW = 600

local function changed()
  S.Notify("awards")
end

--- The boss killed in the session in the last 10 minutes, or nil.
function A.RecentBoss(session)
  local boss = session and session.bosses[#session.bosses]
  if boss and U.Now() - (boss.at or 0) <= BOSS_WINDOW then return boss end
  return nil
end

--- ENCOUNTER_END: a successful kill in a raid opens or extends the session.
function A.OnEncounterEnd(encounterId, encounterName, _, _, success)
  if U.Readable(success) ~= 1 or not (IsInRaid and IsInRaid()) then return end
  local session = S.Active()
  local id = tonumber(U.Readable(encounterId))
  for _, boss in ipairs(session.bosses) do
    if id and boss.id == id and U.Now() - (boss.at or 0) < 3600 then return end
  end
  session.bosses[#session.bosses + 1] = { id = id, name = U.Readable(encounterName) or "", at = U.Now() }
  S.NotePlayers(session)
  changed()
end

local function qualityOf(info, link)
  if info.quality then return info.quality end
  local q = type(link) == "string" and tonumber(link:match("|cnIQ(%d)")) or nil
  if q then return q end
  local hex = type(link) == "string" and link:match("|c%x%x(%x%x%x%x%x%x)") or nil
  local colors = { ["9d9d9d"] = 0, ffffff = 1, ["1eff00"] = 2, ["0070dd"] = 3, a335ee = 4, ff8000 = 5, e6cc80 = 6, ["00ccff"] = 7 }
  return hex and colors[hex:lower()] or nil
end

--- Adds an item to the session's list to hand out. Returns the entry.
function A.AddPending(item, session)
  session = session or S.Active()
  local info = type(item) == "table" and item or U.ItemInfo(item)
  if not info.id then return nil end
  session.itemCounter = (session.itemCounter or 0) + 1
  local boss = A.RecentBoss(session)
  local entry = {
    id = session.id .. "-i" .. session.itemCounter,
    item = { id = info.id, string = info.string, link = info.link, name = info.name, quality = info.quality, ilvl = info.ilvl, icon = info.icon },
    at = U.Now(),
    boss = boss and { id = boss.id, name = boss.name } or nil,
    state = "pending",
  }
  session.items[#session.items + 1] = entry
  changed()
  return entry
end

--- CHAT_MSG_LOOT in a raid group: the items the master looter receives, and the items the game
--- hands to the others from a corpse of the list.
function A.OnLootMessage(message)
  message = U.Readable(message)
  if type(message) ~= "string" or not (IsInRaid and IsInRaid()) then return end
  local who
  local args = U.MatchFormat(message, LOOT_ITEM_SELF_MULTIPLE) or U.MatchFormat(message, LOOT_ITEM_SELF)
  if not args then
    args = U.MatchFormat(message, LOOT_ITEM_MULTIPLE) or U.MatchFormat(message, LOOT_ITEM)
    if not args then return end
    who = U.PlainName(table.remove(args, 1))
  end
  local link = U.FirstItemLink(args[1])
  if not link then return end
  local info = U.ItemInfo(link)
  info.quality = qualityOf(info, link)
  if not info.id then return end
  local count = math.min(tonumber(args[2]) or 1, 10)
  if who then
    local session = S.Current()
    if session and not U.IsMe(who) then ns.LootWindow.Received(session, who, info, count) end
    return
  end
  if (info.quality or 0) < (S.settings.minQuality or 3) then return end
  local session = S.Active()
  count = ns.LootWindow.Received(session, U.MyName(), info, count)
  if count == 0 then return end
  for _ = 1, count do
    A.AddPending(info, session).where = "bags"
  end
  U.Print("à distribuer : " .. U.ItemLabel(info) .. (count > 1 and (" x" .. count) or "") .. " (/butin)")
  if S.settings.autoOpen and ns.UI and ns.UI.ShowMaster then ns.UI.ShowMaster("pending") end
end

function A.Pending(session)
  local out = {}
  for _, entry in ipairs(session and session.items or {}) do
    if entry.state == "pending" then out[#out + 1] = entry end
  end
  return out
end

function A.RemovePending(entryId)
  local session = S.Current()
  for _, entry in ipairs(session and session.items or {}) do
    if entry.id == entryId and entry.state == "pending" then
      entry.state = "removed"
      changed()
      return true
    end
  end
  return false
end

--- Awards an item. kind: sr, ms, os, free (given without a roll) or de (disenchant / bank).
function A.Give(item, player, class, kind, roll, opts)
  opts = opts or {}
  local key = U.PlayerKey(player)
  local info = type(item) == "table" and item or U.ItemInfo(item)
  if not (key and info and info.id) then return nil end
  local pending = opts.pending
  if pending and pending.state == "awarded" then
    U.Print(U.ItemLabel(info) .. " est déjà attribué : annule d'abord l'attribution (clic droit dans Attribués).")
    return nil
  end
  local session = S.Active()
  session.counter = (session.counter or 0) + 1
  local boss = (pending and pending.boss) or A.RecentBoss(session)
  if not A.KIND_LABEL[kind] then kind = "free" end
  local award = {
    uid = session.id .. "-" .. session.counter,
    item = info.id,
    itemString = info.string or ("item:" .. info.id),
    name = info.name or "",
    link = info.link,
    quality = info.quality,
    ilvl = tonumber(info.ilvl) or 0,
    icon = info.icon,
    player = key,
    class = class or "",
    kind = kind,
    roll = tonumber(roll),
    boss = boss and boss.id or nil,
    bossName = boss and boss.name or "",
    at = U.Now(),
    by = U.MyName(),
    traded = U.IsMe(key),
    note = opts.note or "",
    pending = pending and pending.id or nil,
  }
  session.awards[#session.awards + 1] = award
  if pending then
    pending.state = "awarded"
    pending.award = award.uid
  end
  S.NotePlayer(session, key, class)
  if ns.SoftRes.Snapshot then session.reserves = ns.SoftRes.Snapshot() end

  local detail = A.KIND_LABEL[kind] .. (award.roll and (" " .. award.roll) or "")
  C.Announce(string.format("%s → %s (%s)", U.ItemLabel(award), key, detail), false)
  local where = pending and pending.where or "bags"
  C.Send("A", award.itemString, key, kind, where)
  changed()
  if where == "corpse" then ns.LootWindow.Deliver(pending, award) end
  return award
end

--- The list entry an award came from, or nil.
function A.EntryOf(award)
  if not (award and award.pending) then return nil end
  for _, session in ipairs(S.Sessions()) do
    for _, entry in ipairs(session.items) do
      if entry.id == award.pending then return entry end
    end
  end
  return nil
end

function A.Find(uid)
  for _, session in ipairs(S.Sessions()) do
    for i, award in ipairs(session.awards) do
      if award.uid == uid then return award, session, i end
    end
  end
end

--- Takes an award back: the item is to hand out again.
function A.Undo(uid)
  local award, session, index = A.Find(uid)
  if not award then return false end
  table.remove(session.awards, index)
  for _, entry in ipairs(session.items) do
    if entry.id == award.pending then
      entry.state = "pending"
      entry.award = nil
    end
  end
  C.Announce(string.format("Attribution annulée : %s (%s)", U.ItemLabel(award), award.player), false)
  changed()
  return true
end

--- Awards not handed over yet, oldest first; only a player's when a name is given.
function A.Owed(player, session)
  local out = {}
  local sessions = session and { session } or S.Sessions()
  for _, s in ipairs(sessions) do
    if U.Now() - (s.lastAt or 0) < 24 * 3600 then
      for _, award in ipairs(s.awards) do
        if not award.traded and (not player or U.SameName(award.player, player)) then out[#out + 1] = award end
      end
    end
  end
  return out
end

function A.MarkTraded(uid, value)
  local award = A.Find(uid)
  if not award then return false end
  award.traded = value ~= false
  award.tradedAt = award.traded and U.Now() or nil
  changed()
  return true
end

--- Award messages from the master looter: the winner hears it.
C.On("A", function(fields, sender)
  local itemString, winner, where = fields[2], fields[3], fields[5]
  if not (winner and U.IsMe(winner)) or not C.Trusted(sender) or U.IsMe(sender) then return end
  local how = ""
  if where == "corpse" then
    how = " Il arrive dans tes sacs depuis le corps."
  elseif where ~= "given" then
    how = string.format(" Ouvre un échange avec %s pour le recevoir.", U.PlayerKey(sender) or sender)
  end
  U.Print(string.format("tu as gagné %s !%s", U.ItemLabel(itemString), how))
  if PlaySound and SOUNDKIT and SOUNDKIT.UI_EPICLOOT_TOAST then pcall(PlaySound, SOUNDKIT.UI_EPICLOOT_TOAST) end
end)

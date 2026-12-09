-- BigoutsNaddon, loot module: the master loot window.
--
-- On Forever, as in the original game, a boss's loot stays on its corpse until the master looter
-- hands each item out from the loot window (the game's "Assign Loot" menu, GiveMasterLoot). When
-- the master looter opens a corpse in a raid, the items from S.settings.minQuality on join the
-- list to hand out, once per corpse. An award made in the add-on goes straight to its winner while
-- the window shows the item, or when the corpse is opened again. An item handed out with the
-- game's menu is recorded too, with the winner's roll when there was one. Items that reach the
-- master looter's bags instead (looted to self) are traded later (Trade.lua). Items under the
-- game's loot threshold are not listed: the group rolls for them with the game's own window.
--
-- An entry of the list knows where its item is: where = "corpse", "bags" or "given" (the game
-- handed it to its winner). Entries listed from chat (Awards.OnLootMessage) are in the bags.

local _, ns = ...
local U, S = ns.Util, ns.Store

local W = { open = false }
ns.LootWindow = W

local function numSlots()
  if not GetNumLootItems then return 0 end
  local ok, n = pcall(GetNumLootItems)
  return ok and tonumber(U.Readable(n)) or 0
end

--- The item in a loot slot: { link, id, quality }, or nil (money, currency, empty slot).
local function slotItem(slot)
  if not GetLootSlotLink then return nil end
  local ok, link = pcall(GetLootSlotLink, slot)
  link = ok and U.Readable(link) or nil
  if type(link) ~= "string" or not link:find("item:", 1, true) then return nil end
  local quality
  if GetLootSlotInfo then
    local okInfo, _, _, _, _, q = pcall(GetLootSlotInfo, slot)
    quality = okInfo and tonumber(U.Readable(q)) or nil
  end
  return { link = link, id = U.ItemId(link), quality = quality }
end

--- The corpse (or chest) a slot comes from.
local function sourceOf(slot)
  if not GetLootSourceInfo then return "?" end
  local ok, guid = pcall(GetLootSourceInfo, slot)
  guid = ok and U.Readable(guid) or nil
  return (type(guid) == "string" and guid ~= "") and guid or "?"
end

local function findSlot(entry)
  for slot = 1, numSlots() do
    local item = slotItem(slot)
    if item and item.id == entry.item.id and (not entry.source or entry.source == "?" or sourceOf(slot) == entry.source) then
      return slot
    end
  end
  return nil
end

--- Two names for the same player, when one of them may be a bare first name.
local function samePlayer(a, b)
  if U.SameName(a, b) then return true end
  local x, y = U.NameId(a), U.NameId(b)
  if not (x and y) then return false end
  return (x:match("^(%S+)")) == (y:match("^(%S+)")) and not (x:find(" ", 1, true) and y:find(" ", 1, true))
end

--- The master loot candidate index of a player for a slot, or nil when the game refuses them
--- (not there when the boss died, too far, gone), and "ambiguous" when the game lists bare first
--- names that two candidates share.
local function candidateFor(slot, player)
  if not GetMasterLootCandidate then return nil end
  local found, count = nil, 0
  for i = 1, (MAX_RAID_MEMBERS or 40) do
    local ok, name = pcall(GetMasterLootCandidate, slot, i)
    name = ok and U.PlainName(name) or nil
    if name and name ~= "" then
      if U.SameName(name, player) then return i end
      if samePlayer(name, player) then found, count = i, count + 1 end
    end
  end
  if count == 1 then return found end
  return nil, count > 1 and "ambiguous" or nil
end

--- Asks the game to hand an awarded item, still in the open loot window, to its winner. Returns
--- true when asked. quiet: say nothing when the item is not in this window.
function W.Deliver(entry, award, quiet)
  if not (entry and award and entry.where == "corpse") then return false end
  local label = U.ItemLabel(award)
  if not (W.open and GiveMasterLoot) then
    if not quiet then U.Print(string.format("%s partira chez %s à la prochaine ouverture du corps.", label, award.player)) end
    return false
  end
  local slot = findSlot(entry)
  if not slot then
    if not quiet then U.Print(string.format("%s n'est pas dans cette fenêtre de butin : il partira chez %s à l'ouverture de son corps.", label, award.player)) end
    return false
  end
  local index, why = candidateFor(slot, award.player)
  if why == "ambiguous" then
    U.Print(string.format("deux joueurs portent le prénom de %s : donne-lui %s avec le menu du jeu (clic sur l'objet).", award.player, label))
    return false
  elseif not index then
    U.Print(string.format("le jeu refuse de donner %s à %s depuis le corps (absent au boss, trop loin ?). Ramasse-le, puis échange-le.", label, award.player))
    return false
  end
  GiveMasterLoot(slot, index)
  C_Timer.After(2, function()
    if entry.where == "corpse" and W.open and findSlot(entry) == slot then
      U.Print(string.format("%s n'est pas parti chez %s (sacs pleins ?). Referme et rouvre le corps pour réessayer.", label, award.player))
    end
  end)
  return true
end

--- Awards decided while their corpse was closed: the items go to their winners now.
function W.DeliverDecided(session)
  for _, entry in ipairs(session and session.items or {}) do
    if entry.where == "corpse" and entry.state == "awarded" then
      local award = ns.Awards.Find(entry.award)
      if award then W.Deliver(entry, award, true) end
    end
  end
end

--- The quality from which the game leaves items to the master looter (below it, the group rolls).
local function lootThreshold()
  if not GetLootThreshold then return 0 end
  local ok, quality = pcall(GetLootThreshold)
  return ok and tonumber(U.Readable(quality)) or 0
end

--- LOOT_OPENED: the master looter opened a corpse in a raid.
function W.OnOpened(_, fromItem)
  W.open = true
  if U.Readable(fromItem) == true or not (IsInRaid and IsInRaid()) or not U.IsMasterLooter() then return end
  local session = S.Active()
  local floor = math.max(S.settings.minQuality or 3, lootThreshold())
  local known, seen, added = {}, {}, 0
  for _, entry in ipairs(session.items) do
    if entry.source then
      local key = entry.source .. ":" .. entry.item.id
      known[key] = (known[key] or 0) + 1
    end
  end
  for slot = 1, numSlots() do
    local item = slotItem(slot)
    if item and item.id then
      local info = U.ItemInfo(item.link)
      info.quality = item.quality or info.quality
      if (info.quality or 0) >= floor then
        local source = sourceOf(slot)
        local key = source .. ":" .. item.id
        seen[key] = (seen[key] or 0) + 1
        if seen[key] > (known[key] or 0) then
          local entry = ns.Awards.AddPending(info, session)
          entry.source, entry.where = source, "corpse"
          added = added + 1
        end
      end
    end
  end
  if added > 0 then
    U.Print(string.format("%s sur le corps, à distribuer (/butin). Alt+clic sur un objet pour préparer son jet.", U.Plural(added, "objet")))
  end
  -- The window shows up each time the corpse holds items still to hand out, not only the first.
  local waiting = false
  for _, entry in ipairs(session.items) do
    if not waiting and entry.where == "corpse" and entry.state == "pending" and findSlot(entry) then waiting = true end
  end
  if waiting and S.settings.autoOpen and ns.UI and ns.UI.ShowMaster then ns.UI.ShowMaster("pending") end
  W.DeliverDecided(session)
end

function W.OnClosed()
  W.open = false
end

--- An item handed out from a corpse without the add-on: the winner's roll when one was rolled
--- for it, else given without a roll.
local function recordFromWindow(entry, key, class)
  local R = ns.Rolls
  local roll = R.current
  if roll and roll.state ~= "awarded" and roll.item and roll.item.id == entry.item.id then
    for _, r in ipairs(R.Sorted(roll)) do
      if r.kind and U.SameName(r.key, key) then
        roll.pending = entry
        return R.AwardTo(r)
      end
    end
  end
  return ns.Awards.Give(entry.item, key, class, "free", nil, { pending = entry, note = "fenêtre de butin" })
end

local function corpseEntries(session, itemId)
  local out = {}
  for _, entry in ipairs(session.items) do
    if entry.where == "corpse" and entry.item.id == itemId then out[#out + 1] = entry end
  end
  return out
end

--- CHAT_MSG_LOOT: an item reached a player. Matches it to the items of the list still on a corpse
--- and returns how many of `count` were not such items.
function W.Received(session, who, info, count)
  local member = U.FindMember(who, (U.Roster()))
  local key = member and member.key or U.PlayerKey(who)
  if not (session and key and info and info.id) then return count end
  local me = U.IsMe(key)
  local left = count
  while left > 0 do
    local entries = corpseEntries(session, info.id)
    if #entries == 0 then break end
    local chosen, award
    for _, entry in ipairs(entries) do -- awarded to this player: delivered
      local a = entry.state == "awarded" and ns.Awards.Find(entry.award)
      if a and samePlayer(a.player, key) then
        chosen, award = entry, a
        break
      end
    end
    if chosen then
      chosen.where = me and "bags" or "given"
      if not award.traded then
        award.traded = true
        award.tradedAt = U.Now()
      end
    else
      for _, state in ipairs({ "pending", "removed", "awarded" }) do
        for _, entry in ipairs(entries) do
          if not chosen and entry.state == state then chosen = entry end
        end
      end
      if me then
        chosen.where = "bags" -- looted to self: handed out later, by trade
      elseif chosen.state == "pending" then
        chosen.where = "given" -- first, so the award does not hand it out again
        award = recordFromWindow(chosen, key, member and member.class)
        if award then
          award.traded = true
          award.tradedAt = U.Now()
        end
      elseif chosen.state == "awarded" then
        chosen.where = "given"
        local a = ns.Awards.Find(chosen.award)
        U.Print(string.format("%s a reçu %s, attribué à %s dans l'add-on : corrige l'attribution si besoin.",
          key, U.ItemLabel(chosen.item), a and a.player or "?"))
      else
        chosen.where = "given"
      end
    end
    left = left - 1
  end
  if left < count then S.Notify("awards") end
  return left
end

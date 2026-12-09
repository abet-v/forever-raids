-- Forever Raids, loot module: handing awarded items over by trade.
--
-- When the master looter opens a trade with a winner, the items owed to them are put in the
-- trade window (up to 6), each from a bag slot that can still be traded: not bound, or bound
-- with its trade timer running (BIND_TRADE_TIME_REMAINING in its tooltip). The master looter
-- still presses Trade. When the game says the trade is complete, the items that were in it are
-- marked handed over.

local _, ns = ...
local U, S = ns.Util, ns.Store

local T = {}
ns.Trade = T

local MAX_TRADE = 6
local state = { open = false, partner = nil, items = {} }

local function bagSlots()
  local out = {}
  if not (C_Container and C_Container.GetContainerNumSlots) then return out end
  for bag = 0, (NUM_BAG_SLOTS or 4) do
    for slot = 1, (C_Container.GetContainerNumSlots(bag) or 0) do
      local info = C_Container.GetContainerItemInfo(bag, slot)
      if info and info.itemID then
        out[#out + 1] = { bag = bag, slot = slot, id = info.itemID, link = info.hyperlink, locked = info.isLocked, bound = info.isBound }
      end
    end
  end
  return out
end

--- The trade time left shown in an item's tooltip ("1 h 52 min"), or nil.
function T.TimeLeft(bag, slot)
  if not (C_TooltipInfo and C_TooltipInfo.GetBagItem and BIND_TRADE_TIME_REMAINING) then return nil end
  local ok, data = pcall(C_TooltipInfo.GetBagItem, bag, slot)
  if not ok or type(data) ~= "table" or type(data.lines) ~= "table" then return nil end
  for _, line in ipairs(data.lines) do
    local args = U.MatchFormat(U.Readable(line.leftText), BIND_TRADE_TIME_REMAINING)
    if args then return args[1] end
  end
  return nil
end

--- A bag slot holding the awarded item that can still be traded, or nil.
function T.Find(award, used)
  used = used or {}
  for _, it in ipairs(bagSlots()) do
    if it.id == award.item and not it.locked and not used[it.bag .. ":" .. it.slot] then
      local left = T.TimeLeft(it.bag, it.slot)
      if not it.bound or left then
        it.left = left
        return it
      end
    end
  end
  return nil
end

local function freeTradeSlot()
  for i = 1, MAX_TRADE do
    if not GetTradePlayerItemLink(i) then return i end
  end
end

local function snapshot()
  if not state.open then return end
  state.items = {}
  for i = 1, MAX_TRADE do
    local id = U.ItemId(U.Readable(GetTradePlayerItemLink(i)))
    if id then state.items[#state.items + 1] = id end
  end
end

function T.OnShow()
  state.open, state.items = true, {}
  state.partner = U.UnitKey("npc") or U.UnitKey("NPC")
  if not state.partner then return end
  local owed = ns.Awards.Owed(state.partner)
  if #owed == 0 then return end
  if not S.settings.autoTrade then
    U.Print(string.format("%s à remettre à %s.", U.Plural(#owed, "objet"), state.partner))
    return
  end
  local used, queue, missing = {}, {}, 0
  for _, award in ipairs(owed) do
    if #queue >= MAX_TRADE then break end
    local it = T.Find(award, used)
    if it then
      used[it.bag .. ":" .. it.slot] = true
      queue[#queue + 1] = it
    else
      missing = missing + 1
    end
  end
  local partner = state.partner
  for i, it in ipairs(queue) do
    C_Timer.After(0.2 * i, function()
      if not state.open or state.partner ~= partner then return end
      local target = freeTradeSlot()
      if not target then return end
      ClearCursor()
      C_Container.PickupContainerItem(it.bag, it.slot)
      ClickTradeButton(target)
      ClearCursor()
    end)
  end
  if #queue > 0 then
    U.Print(string.format("%s dû%s à %s ajouté%s à l'échange : clique sur Échanger.",
      U.Plural(#queue, "objet"), #queue > 1 and "s" or "", partner, #queue > 1 and "s" or ""))
  end
  if missing > 0 then
    U.Print(string.format("%s dû%s à %s introuvable%s dans tes sacs (ou plus échangeable%s).",
      U.Plural(missing, "objet"), missing > 1 and "s" or "", partner, missing > 1 and "s" or "", missing > 1 and "s" or ""))
  end
end

function T.OnItemChanged()
  snapshot()
end

function T.OnClosed()
  state.open = false
  -- The completion message can come right after the window closes.
  C_Timer.After(2, function()
    if not state.open then
      state.partner, state.items = nil, {}
    end
  end)
end

--- UI_INFO_MESSAGE: ERR_TRADE_COMPLETE marks the traded items as handed over.
function T.OnInfoMessage(_, message)
  if U.Readable(message) ~= ERR_TRADE_COMPLETE or not state.partner then return end
  local partner, done = state.partner, 0
  for _, id in ipairs(state.items) do
    for _, award in ipairs(ns.Awards.Owed(partner)) do
      if award.item == id then
        award.traded = true
        award.tradedAt = U.Now()
        done = done + 1
        break
      end
    end
  end
  state.items = {}
  if done > 0 then
    U.Print(string.format("%s remis à %s.", U.Plural(done, "objet"), partner))
    S.Notify("awards")
  end
end

-- For tests and the loot window.
T.BagSlots = bagSlots

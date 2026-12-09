-- A fake WoW: Forever client to run addon/BigoutsNaddon outside the game, for the loot module's
-- scenarios (tests/addon/scenarios.lua). French client strings, a raid group whose members have
-- surnames, bags, a trade window, chat and add-on messages, and a virtual clock.
--
-- H.World(opts) resets every global, loads the add-on's files in .toc order and fires
-- ADDON_LOADED. The returned world drives it: w:fire(event, ...), w:advance(seconds), and
-- records what the add-on did: w.chat, w.addonSent, w.printed, w.rolled, w.menus, w.popups.

local H = {}

local addonDir

local function tocFiles()
  local files = {}
  for line in io.lines(addonDir .. "/BigoutsNaddon.toc") do
    line = line:gsub("\r", "")
    if line ~= "" and not line:match("^#") then files[#files + 1] = (line:gsub("\\", "/")) end
  end
  return files
end

local function noopObject(kind, name, world, parent)
  local obj = { kind = kind, name = name, parent = parent, scripts = {}, shown = false, events = {}, width = 300, height = 20 }
  function obj:SetScript(event, fn) self.scripts[event] = fn end
  function obj:GetScript(event) return self.scripts[event] end
  function obj:HookScript(event, fn)
    local old = self.scripts[event]
    self.scripts[event] = function(...)
      if old then old(...) end
      fn(...)
    end
  end
  function obj:Show()
    local was = self.shown
    self.shown = true
    if not was and self.scripts.OnShow then self.scripts.OnShow(self) end
  end
  function obj:Hide()
    local was = self.shown
    self.shown = false
    if was and self.scripts.OnHide then self.scripts.OnHide(self) end
  end
  function obj:SetShown(v) if v then self:Show() else self:Hide() end end
  function obj:IsShown() return self.shown end
  function obj:IsVisible() return self.shown end
  function obj:SetText(text) self.text = text end
  function obj:GetText() return self.text end
  function obj:SetWidth(w) self.width = w end
  function obj:SetHeight(h) self.height = h end
  function obj:SetSize(w, h) self.width, self.height = w, h end
  function obj:GetWidth() return self.width or 0 end
  function obj:GetHeight() return self.height or 0 end
  function obj:GetName() return self.name end
  function obj:GetPoint() return "CENTER", nil, "CENTER", 0, 0 end
  function obj:RegisterEvent(event) self.events[event] = true end
  function obj:UnregisterEvent(event) self.events[event] = nil end
  function obj:IsEventRegistered(event) return self.events[event] == true end
  function obj:GetParent() return self.parent end
  function obj:CreateFontString() return noopObject("FontString", nil, world, self) end
  function obj:CreateTexture() return noopObject("Texture", nil, world, self) end
  function obj:SetChecked(v) self.checked = v end
  function obj:GetChecked() return self.checked end
  function obj:SetEnabled(v) self.enabled = v end
  function obj:SetFocus() self.focused = true end
  function obj:ClearFocus() self.focused = false end
  function obj:Click(button)
    if self.scripts.OnClick then self.scripts.OnClick(self, button or "LeftButton") end
  end
  -- Any other widget method (they are all capitalized) is a no-op; other fields read nil, as on
  -- a real frame.
  return setmetatable(obj, {
    __index = function(t, key)
      if type(key) ~= "string" or not key:match("^%u") then return nil end
      local noop = function() end
      rawset(t, key, noop)
      return noop
    end,
  })
end

-- The French client's strings, as in the Forever client (GlobalStrings frFR, build 1.60.1).
local FR = {
  RANDOM_ROLL_RESULT = "%s obtient un %d (%d-%d).",
  LOOT_ITEM_SELF = "Vous recevez le butin : %s",
  LOOT_ITEM_SELF_MULTIPLE = "Vous recevez le butin : %s x%d",
  LOOT_ITEM = "%s reçoit le butin : %s.",
  LOOT_ITEM_MULTIPLE = "%s reçoit le butin : %sx%d.",
  BIND_TRADE_TIME_REMAINING = "Il vous reste %s (temps réel) pour échanger cet objet avec les personnes qui avaient également la possibilité de le ramasser.",
  ERR_TRADE_COMPLETE = "Echange terminé.",
  UNKNOWNOBJECT = "Inconnu",
  YES = "Oui",
  NO = "Non",
}

H.ITEMS = {
  [19019] = { name = "Lame-tonnerre", quality = 5, ilvl = 80, icon = 135349 },
  [18205] = { name = "Collier d'Eskhandar", quality = 4, ilvl = 74, icon = 133294 },
  [17078] = { name = "Ailes-de-ténèbres", quality = 4, ilvl = 70, icon = 135048 },
  [18423] = { name = "Tête d'Onyxia", quality = 4, ilvl = 60, icon = 134153 },
  [12345] = { name = "Gants verts", quality = 2, ilvl = 50, icon = 132939 },
  [22222] = { name = "Cape bleue", quality = 3, ilvl = 58, icon = 133762 },
}

function H.Link(id)
  local item = H.ITEMS[id]
  return string.format("|cnIQ%d:|Hitem:%d::::::::60:::::|h[%s]|h|r", item.quality, id, item.name)
end

H.GROUP = {
  { name = "Sokushi", surname = "Seigen", class = "PRIEST", rank = 2 },
  { name = "Sarouelman", surname = "Lebabos", class = "SHAMAN", rank = 0 },
  { name = "Éloïse", surname = "Brisecorne", class = "DRUID", rank = 1 },
  { name = "Orwen", surname = "Valcourt", class = "WARRIOR", rank = 0 },
  { name = "Bjorn", surname = "Pierrefroide", class = "MAGE", rank = 0 },
}

function H.World(opts)
  opts = opts or {}
  local w = {
    t = 0,
    base = opts.time or 1765310400,
    timers = {},
    frames = {},
    named = {},
    chat = {},
    addonSent = {},
    printed = {},
    rolled = {},
    menus = {},
    popups = {},
    tooltipLines = {},
    tooltipCalls = {},
    group = opts.group or H.GROUP,
    raid = opts.raid ~= false,
    solo = opts.solo == true,
    lockdown = false,
    instance = opts.instance or { name = "Repaire d'Onyxia", kind = "raid", id = 249, size = 40 },
    bags = opts.bags or {},
    trade = { slots = {}, partner = nil },
    keys = {},
    lootMethod = opts.lootMethod or 3,
    autoAccept = opts.autoAccept ~= false,
    -- Other add-ons loaded next to this one (name = true), and the ones it turned off.
    otherAddOns = opts.otherAddOns or {},
    disabledAddOns = {},
  }

  -- Globals from a previous world go away.
  for k in pairs(FR) do _G[k] = FR[k] end
  BigoutsNaddonDB = opts.db
  SlashCmdList = {}
  UISpecialFrames = {}
  StaticPopupDialogs = {}
  BackdropTemplateMixin = {}
  NUM_BAG_SLOTS = 4
  Enum = { TooltipDataType = { Item = 0 } }
  SOUNDKIT = {}
  ChatFontNormal = {}
  Item = nil
  issecretvalue = nil
  BigoutsNaddon_OnAddonCompartmentClick = nil

  UIParent = noopObject("Frame", "UIParent", w)
  GameTooltip = noopObject("GameTooltip", "GameTooltip", w)
  function GameTooltip:AddLine(text) w.tooltipLines[#w.tooltipLines + 1] = text end
  ItemRefTooltip = noopObject("GameTooltip", "ItemRefTooltip", w)

  function CreateFrame(kind, name, parent)
    local frame = noopObject(kind, name, w, parent)
    w.frames[#w.frames + 1] = frame
    if name then w.named[name] = frame end
    return frame
  end

  function print(...)
    local parts = {}
    for i = 1, select("#", ...) do parts[#parts + 1] = tostring(select(i, ...)) end
    w.printed[#w.printed + 1] = table.concat(parts, " ")
  end

  -- Time -------------------------------------------------------------------------------------
  function GetTime() return 1000 + w.t end
  function GetServerTime() return w.base + math.floor(w.t) end
  function time() return GetServerTime() end
  date = os.date

  C_Timer = {
    After = function(seconds, fn) w.timers[#w.timers + 1] = { at = w.t + seconds, fn = fn } end,
    NewTicker = function(seconds, fn, iterations)
      local ticker = { at = w.t + seconds, every = seconds, fn = fn, left = iterations }
      function ticker:Cancel() self.cancelled = true end
      w.timers[#w.timers + 1] = ticker
      return ticker
    end,
  }

  -- Group ------------------------------------------------------------------------------------
  local function member(unit)
    if unit == "player" then return w.group[1] end
    if unit == "npc" or unit == "NPC" then return w.trade.partner end
    local i = tonumber(unit:match("^raid(%d+)$"))
    if i then return w.group[i] end
    i = tonumber(unit:match("^party(%d+)$"))
    if i then return w.group[i + 1] end
    return nil
  end
  w.member = member
  function IsInRaid() return w.raid and not w.solo end
  function IsInGroup() return not w.solo end
  function GetNumGroupMembers() return w.solo and 0 or #w.group end
  function GetNumSubgroupMembers() return w.solo and 0 or (#w.group - 1) end
  function GetRaidRosterInfo(i)
    local m = w.group[i]
    if not m then return nil end
    return m.name .. "-" .. m.surname, m.rank, 1, 60, m.class, m.class
  end
  function UnitNameUnmodified(unit)
    local m = member(unit)
    if not m then return nil end
    return m.name, m.surname
  end
  UnitName = UnitNameUnmodified
  function UnitClass(unit)
    local m = member(unit)
    if not m then return nil end
    return m.class, m.class, 1
  end
  function UnitIsGroupLeader(unit)
    local m = member(unit)
    return m ~= nil and m.rank == 2
  end
  function UnitIsGroupAssistant(unit)
    local m = member(unit)
    return m ~= nil and m.rank == 1
  end
  function UnitIsConnected() return true end
  C_PartyInfo = { GetLootMethod = function() return w.lootMethod, nil, w.lootMethod == 2 and 1 or nil end }
  C_AddOns = {
    IsAddOnLoaded = function(name)
      local loaded = name == "BigoutsNaddon" or w.otherAddOns[name] == true
      return loaded, loaded
    end,
    DisableAddOn = function(name, character)
      w.disabledAddOns[#w.disabledAddOns + 1] = { name = name, character = character }
    end,
    SaveAddOns = function() w.addOnsSaved = true end,
  }
  function GetInstanceInfo()
    local i = w.instance
    return i.name, i.kind, 9, "40", i.size, 0, false, i.id
  end
  function GetRealZoneText() return "Orgrimmar" end

  -- Chat -------------------------------------------------------------------------------------
  C_ChatInfo = {
    SendChatMessage = function(text, channel) w.chat[#w.chat + 1] = { text = text, channel = channel } end,
    SendAddonMessage = function(prefix, text, channel)
      w.addonSent[#w.addonSent + 1] = { prefix = prefix, text = text, channel = channel }
      -- The group (and you) hear it; the sender comes in the link form.
      local me = w.group[1]
      C_Timer.After(0, function() w:fire("CHAT_MSG_ADDON", prefix, text, channel, me.name .. "-" .. me.surname) end)
      return 0
    end,
    RegisterAddonMessagePrefix = function() return true end,
    IsAddonMessagePrefixRegistered = function() return false end,
    InChatMessagingLockdown = function() return w.lockdown end,
  }
  function RandomRoll(low, high) w.rolled[#w.rolled + 1] = { low = low, high = high } end

  -- Items, bags, tooltips, trade -------------------------------------------------------------
  local function idOf(item)
    if type(item) == "number" then return item end
    return tonumber(tostring(item):match("item:(%d+)"))
  end
  C_Item = {
    GetItemInfo = function(item)
      local id = idOf(item)
      local it = id and H.ITEMS[id]
      if not it then return nil end
      return it.name, H.Link(id), it.quality, it.ilvl, 60, "Armor", "Cloth", 1, "INVTYPE_CHEST", it.icon
    end,
    GetItemInfoInstant = function(item)
      local id = idOf(item)
      local it = id and H.ITEMS[id]
      if not it then return nil end
      return id, "Armor", "Cloth", "INVTYPE_CHEST", it.icon
    end,
    GetDetailedItemLevelInfo = function(link)
      local it = H.ITEMS[idOf(link)]
      return it and it.ilvl
    end,
  }
  C_Container = {
    GetContainerNumSlots = function(bag) return w.bags[bag] and 16 or 0 end,
    GetContainerItemInfo = function(bag, slot)
      local it = w.bags[bag] and w.bags[bag][slot]
      if not it then return nil end
      return { itemID = it.id, hyperlink = H.Link(it.id), isLocked = it.locked or false, isBound = it.bound or false }
    end,
    PickupContainerItem = function(bag, slot) w.cursor = { bag = bag, slot = slot } end,
  }
  C_TooltipInfo = {
    GetBagItem = function(bag, slot)
      local it = w.bags[bag] and w.bags[bag][slot]
      if not it then return nil end
      local lines = { { leftText = H.ITEMS[it.id].name } }
      if it.tradeLeft then lines[#lines + 1] = { leftText = string.format(BIND_TRADE_TIME_REMAINING, it.tradeLeft) } end
      return { lines = lines }
    end,
  }
  function ClearCursor() w.cursor = nil end
  function ClickTradeButton(index)
    if w.cursor then
      local it = w.bags[w.cursor.bag][w.cursor.slot]
      w.trade.slots[index] = H.Link(it.id)
      w.cursor = nil
    end
  end
  function GetTradePlayerItemLink(index) return w.trade.slots[index] end

  -- Master loot window ---------------------------------------------------------------------
  -- w.lootSlots: slot -> { id, source }, false once handed out. Candidates come back as bare
  -- first names (as Forever may print them); w.ineligible[firstName] keeps one out.
  w.lootSlots, w.lootOpen, w.given, w.ineligible = {}, false, {}, {}
  MAX_RAID_MEMBERS = 40
  w.lootThreshold = opts.lootThreshold or 2
  function GetLootThreshold() return w.lootThreshold end
  function GetNumLootItems() return w.lootOpen and #w.lootSlots or 0 end
  function GetLootSlotLink(slot)
    local s = w.lootOpen and w.lootSlots[slot]
    return s and H.Link(s.id) or nil
  end
  function GetLootSlotInfo(slot)
    local s = w.lootOpen and w.lootSlots[slot]
    if not s then return nil end
    local it = H.ITEMS[s.id]
    return it.icon, it.name, 1, nil, it.quality, false, false, nil, true
  end
  function GetLootSourceInfo(slot)
    local s = w.lootSlots[slot]
    return s and s.source or nil, 1
  end
  function GetMasterLootCandidate(slot, index)
    local s = w.lootOpen and w.lootSlots[slot]
    local m = s and w.group[index]
    if not m or w.ineligible[m.name] then return nil end
    return m.name, m.class, m.class
  end
  --- What the game does when the master looter gives a slot to a candidate (from the add-on, or
  --- with its own "Assign Loot" menu): the slot empties, the chat says who got it.
  function w:handOut(slot, index)
    local s, m = self.lootSlots[slot], self.group[index]
    if not (self.lootOpen and s and m) or self.ineligible[m.name] or self.fullBags then return end
    self.lootSlots[slot] = false
    self.given[#self.given + 1] = { id = s.id, to = m.name .. " " .. m.surname }
    self:fire("LOOT_SLOT_CLEARED", slot)
    local text = m == self.group[1] and string.format(LOOT_ITEM_SELF, H.Link(s.id))
      or string.format(LOOT_ITEM, m.name, H.Link(s.id))
    C_Timer.After(0.3, function() self:fire("CHAT_MSG_LOOT", text) end)
  end
  function GiveMasterLoot(slot, index) w:handOut(slot, index) end

  -- Hooks, menus, popups ---------------------------------------------------------------------
  function HandleModifiedItemClick() return false end
  function hooksecurefunc(a, b, c)
    local tbl, name, fn = _G, a, b
    if type(a) == "table" then tbl, name, fn = a, b, c end
    local orig = tbl[name]
    tbl[name] = function(...)
      local r = { orig(...) }
      fn(...)
      return unpack(r)
    end
  end
  function IsAltKeyDown() return w.keys.alt == true end
  function IsShiftKeyDown() return w.keys.shift == true end
  function IsControlKeyDown() return w.keys.ctrl == true end
  function IsModifiedClick() return false end
  TooltipDataProcessor = {
    AddTooltipPostCall = function(kind, fn) w.tooltipCalls[kind] = fn end,
  }
  function StaticPopup_Show(name, text, _, data)
    w.popups[#w.popups + 1] = { name = name, text = text }
    if w.autoAccept and StaticPopupDialogs[name] then StaticPopupDialogs[name].OnAccept(nil, data) end
  end
  local function description(title)
    local d = { title = title, buttons = {} }
    function d:CreateTitle(text) self.heading = text end
    function d:CreateDivider() end
    function d:CreateButton(text, fn)
      local child = description(text)
      child.fn = fn
      self.buttons[#self.buttons + 1] = child
      return child
    end
    return d
  end
  MenuUtil = {
    CreateContextMenu = function(owner, generator)
      local root = description("root")
      generator(owner, root)
      w.menus[#w.menus + 1] = root
      return root
    end,
  }
  function PlaySound() end

  -- Driving ----------------------------------------------------------------------------------
  function w:fire(event, ...)
    for _, frame in ipairs(self.frames) do
      if frame.events[event] and frame.scripts.OnEvent then frame.scripts.OnEvent(frame, event, ...) end
    end
  end

  function w:advance(seconds)
    local target = self.t + seconds
    while true do
      local best, index
      for i, timer in ipairs(self.timers) do
        if not timer.cancelled and timer.at <= target and (not best or timer.at < best.at) then best, index = timer, i end
      end
      if not best then break end
      self.t = math.max(self.t, best.at)
      if best.every then
        best.at = best.at + best.every
        if best.left then
          best.left = best.left - 1
          if best.left <= 0 then table.remove(self.timers, index) end
        end
        best.fn(best)
      else
        table.remove(self.timers, index)
        best.fn()
      end
    end
    self.t = target
  end

  --- A /roll as the game prints it.
  function w:roll(name, value, low, high)
    self:fire("CHAT_MSG_SYSTEM", string.format(RANDOM_ROLL_RESULT, name, value, low or 1, high or 100))
  end

  --- The master looter opens a corpse (ids: the items on it), or opens the same one again.
  function w:openLoot(ids, source)
    if ids then
      self.lootSlots = {}
      for i, id in ipairs(ids) do self.lootSlots[i] = { id = id, source = source or "Creature-0-1-249-0-10184-1" } end
    end
    self.lootOpen = true
    self:fire("LOOT_OPENED", false, false)
  end

  function w:closeLoot()
    self.lootOpen = false
    self:fire("LOOT_CLOSED")
  end

  function w:slotOf(id)
    for slot, s in ipairs(self.lootSlots) do
      if s and s.id == id then return slot end
    end
  end

  function w:loot(id, count)
    local text = count and string.format(LOOT_ITEM_SELF_MULTIPLE, H.Link(id), count) or string.format(LOOT_ITEM_SELF, H.Link(id))
    self:fire("CHAT_MSG_LOOT", text)
  end

  function w:lastChat()
    local last = self.chat[#self.chat]
    return last and last.text or ""
  end

  function w:chatContaining(text)
    for _, line in ipairs(self.chat) do
      if line.text:find(text, 1, true) then return line end
    end
    return nil
  end

  function w:printedContaining(text)
    for _, line in ipairs(self.printed) do
      if line:find(text, 1, true) then return line end
    end
    return nil
  end

  --- Clicks a menu entry by visible text (class colors stripped).
  function w:clickMenu(root, ...)
    local node = root
    for _, label in ipairs({ ... }) do
      local found
      for _, child in ipairs(node.buttons) do
        local plain = tostring(child.title):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
        if plain == label then found = child end
      end
      assert(found, "no menu entry " .. label)
      node = found
    end
    node.fn()
  end

  -- Load the add-on --------------------------------------------------------------------------
  w.ns = {}
  for _, file in ipairs(tocFiles()) do
    local chunk = assert(loadfile(addonDir .. "/" .. file))
    chunk("BigoutsNaddon", w.ns)
  end
  w:fire("ADDON_LOADED", "BigoutsNaddon")
  return w
end

function H.Run(dir, scenarios)
  addonDir = dir
  local failed = 0
  for _, scenario in ipairs(scenarios) do
    local ok, err = xpcall(scenario.fn, debug.traceback)
    if ok then
      io.write("ok ", scenario.name, "\n")
    else
      failed = failed + 1
      io.write("not ok ", scenario.name, ": ", tostring(err):gsub("\n", "\n#   "), "\n")
    end
  end
  return failed
end

return H

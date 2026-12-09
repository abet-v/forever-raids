-- BigoutsNaddon: /fraid shows a code describing your character for the guild's raid website:
-- name and surname, class, race, level, talent points per tree and equipped items.
--
-- Code format: "!FR1!" followed by the base64url (no padding) of this JSON:
--   { "v": 1, "name", "surname", "class" (UnitClass token), "race" (UnitRace token),
--     "raceId", "level", "guild", "talents": [points per tree, in the game's order],
--     "ranks": [[TraitDefinition id, rank], ...] of the talents taken,
--     "items": [[inventory slot 1-19, "item:..." string, item level or 0], ...] }
-- The website reads the same format (src/server/gear/imports.ts).
--
-- The clipboard is off limits to add-ons, so the code sits selected in a read-only box for
-- Ctrl+C. Nothing is saved between sessions: the code is rebuilt from the game each time.

local PREFIX = "!FR1!"
local FRAME_NAME = "BigoutsNaddonExportFrame"
local HINT = "Ctrl+C, puis colle le code sur le site : fiche de ton perso, Importer"

-- Some clients hand out "secret" values in restricted contexts: treat them as missing.
local function readable(value)
  if value == nil then return nil end
  if type(issecretvalue) == "function" and issecretvalue(value) then return nil end
  return value
end

local function chat(message)
  print("|cffd8a83cBigoutsNaddon|r : " .. message)
end

---------------------------------------------------------------------------------------------
-- Encoding

local function jsonString(value)
  local escaped = tostring(value or ""):gsub('[%c"\\]', function(c)
    if c == '"' then return '\\"' end
    if c == "\\" then return "\\\\" end
    return string.format("\\u%04x", c:byte())
  end)
  return '"' .. escaped .. '"'
end

local function jsonNumber(value)
  local n = tonumber(value) or 0
  if n ~= n or n == math.huge or n == -math.huge then return "0" end
  if n == math.floor(n) then return string.format("%d", n) end
  return string.format("%.2f", n)
end

local function jsonArray(list, encode)
  local parts = {}
  for i = 1, #list do parts[i] = encode(list[i]) end
  return "[" .. table.concat(parts, ",") .. "]"
end

local function encodePair(pair)
  return "[" .. jsonNumber(pair[1]) .. "," .. jsonNumber(pair[2]) .. "]"
end

local function encodeItem(item)
  return "[" .. jsonNumber(item[1]) .. "," .. jsonString(item[2]) .. "," .. jsonNumber(item[3]) .. "]"
end

local function encodeExport(data)
  return "{" .. table.concat({
    '"v":1',
    '"name":' .. jsonString(data.name),
    '"surname":' .. jsonString(data.surname),
    '"class":' .. jsonString(data.class),
    '"race":' .. jsonString(data.race),
    '"raceId":' .. jsonNumber(data.raceId),
    '"level":' .. jsonNumber(data.level),
    '"guild":' .. jsonString(data.guild),
    '"talents":' .. jsonArray(data.talents, jsonNumber),
    '"ranks":' .. jsonArray(data.ranks, encodePair),
    '"items":' .. jsonArray(data.items, encodeItem),
  }, ",") .. "}"
end

local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

-- base64url without padding, with plain arithmetic (no dependency on the bit library).
local function base64url(s)
  local out = {}
  for i = 1, #s, 3 do
    local b1, b2, b3 = s:byte(i, i + 2)
    local n = b1 * 65536 + (b2 or 0) * 256 + (b3 or 0)
    local c1 = math.floor(n / 262144) % 64
    local c2 = math.floor(n / 4096) % 64
    local c3 = math.floor(n / 64) % 64
    local c4 = n % 64
    out[#out + 1] = B64:sub(c1 + 1, c1 + 1)
    out[#out + 1] = B64:sub(c2 + 1, c2 + 1)
    if b2 then out[#out + 1] = B64:sub(c3 + 1, c3 + 1) end
    if b3 then out[#out + 1] = B64:sub(c4 + 1, c4 + 1) end
  end
  return table.concat(out)
end

---------------------------------------------------------------------------------------------
-- Reading the character

local function readIdentity()
  local first, surname
  if UnitNameUnmodified then first, surname = UnitNameUnmodified("player") end
  if not readable(first) then first, surname = UnitName("player") end
  local _, classToken = UnitClass("player")
  local _, raceToken, raceId = UnitRace("player")
  local guild = GetGuildInfo and GetGuildInfo("player")
  return {
    name = readable(first) or "",
    surname = readable(surname) or "",
    class = readable(classToken) or "",
    race = readable(raceToken) or "",
    raceId = tonumber(readable(raceId)) or 0,
    level = tonumber(readable(UnitLevel("player"))) or 0,
    guild = readable(guild) or "",
  }
end

-- The active talent config: through the active spec group, or else C_ClassTalents (the call
-- the WoWSims exporter makes first).
local function activeConfigID()
  local configID
  pcall(function()
    local group = C_SpecializationInfo.GetActiveSpecGroup()
    configID = group and C_SpecializationInfo.GetCombatConfigIDForSpecGroup(group)
  end)
  if not configID then
    pcall(function() configID = C_ClassTalents.GetActiveConfigID() end)
  end
  return configID
end

-- Points per tree (in the talent window's order) and the talents taken, from C_Traits:
-- Forever has no GetTalentInfo. Each step is guarded so a missing API only drops that part.
local function readTalents()
  local points, ranks = { 0, 0, 0 }, {}
  if not C_Traits then return points, ranks end

  local configID, treeID = activeConfigID(), nil
  if configID then
    pcall(function()
      local info = C_Traits.GetConfigInfo(configID)
      treeID = info and info.treeIDs and info.treeIDs[1]
    end)
  end
  if not configID or not treeID then return points, ranks end

  pcall(function()
    local groups = C_Traits.GetGroupDisplayInfoByTreeID(treeID) or {}
    table.sort(groups, function(a, b) return (a.orderIndex or 0) < (b.orderIndex or 0) end)
    local ids = {}
    for i, group in ipairs(groups) do ids[i] = group.groupID end
    -- Answers are matched by group id: nothing says they come back in the order asked.
    local spent = {}
    for _, info in ipairs(C_Traits.GetGroupCurrencyInfo(configID, ids) or {}) do
      local currency = info.currencyInfos and info.currencyInfos[1]
      if currency and info.traitNodeGroupID then spent[info.traitNodeGroupID] = currency.spent end
    end
    for i = 1, math.min(#ids, 3) do points[i] = tonumber(spent[ids[i]]) or 0 end
  end)

  pcall(function()
    for _, nodeID in ipairs(C_Traits.GetTreeNodes(treeID) or {}) do
      local node = C_Traits.GetNodeInfo(configID, nodeID)
      local rank = node and tonumber(node.currentRank or node.ranksPurchased) or 0
      if rank > 0 and node.activeEntry and node.activeEntry.entryID then
        local entry = C_Traits.GetEntryInfo(configID, node.activeEntry.entryID)
        if entry and entry.definitionID then ranks[#ranks + 1] = { entry.definitionID, rank } end
      end
    end
  end)

  return points, ranks
end

-- Equipped slots 1-19: the "item:..." part of each link (id, enchant, bonus ids) and the
-- item level the game computes.
local function readItems()
  local items = {}
  for slot = 1, 19 do
    local link = readable(GetInventoryItemLink("player", slot))
    local itemString = type(link) == "string" and link:match("item:[%-%d:]*") or nil
    if not itemString and GetInventoryItemID then
      local id = readable(GetInventoryItemID("player", slot))
      if id then itemString = "item:" .. id end
    end
    if itemString then
      local level = 0
      if link and C_Item and C_Item.GetDetailedItemLevelInfo then
        local ok, value = pcall(C_Item.GetDetailedItemLevelInfo, link)
        if ok and tonumber(value) then level = tonumber(value) end
      end
      items[#items + 1] = { slot, itemString, level }
    end
  end
  return items
end

local function buildCode()
  local data = readIdentity()
  data.talents, data.ranks = readTalents()
  data.items = readItems()
  local who = data.name .. (data.surname ~= "" and (" " .. data.surname) or "")
  local count = #data.items
  local summary = string.format("%s - niveau %d - %d objet%s", who, data.level, count, count > 1 and "s" or "")
  return PREFIX .. base64url(encodeExport(data)), summary
end

---------------------------------------------------------------------------------------------
-- Window

local frame

local function createFrame()
  local f = CreateFrame("Frame", FRAME_NAME, UIParent, BackdropTemplateMixin and "BackdropTemplate" or nil)
  f:SetSize(440, 124)
  f:SetPoint("CENTER")
  f:SetFrameStrata("DIALOG")
  f:SetClampedToScreen(true)
  f:SetMovable(true)
  f:EnableMouse(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", f.StartMoving)
  f:SetScript("OnDragStop", f.StopMovingOrSizing)
  f:Hide()
  if f.SetBackdrop then
    f:SetBackdrop({
      bgFile = "Interface\\Buttons\\WHITE8X8",
      edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
      edgeSize = 14,
      insets = { left = 3, right = 3, top = 3, bottom = 3 },
    })
    f:SetBackdropColor(0.07, 0.06, 0.05, 0.95)
    f:SetBackdropBorderColor(0.8, 0.65, 0.35, 1)
  end

  local title = f:CreateFontString(nil, "OVERLAY", "GameFontNormalLarge")
  title:SetPoint("TOPLEFT", 16, -14)
  title:SetText("BigoutsNaddon")

  local close = CreateFrame("Button", nil, f, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", -3, -3)

  f.who = f:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  f.who:SetPoint("TOPLEFT", title, "BOTTOMLEFT", 0, -6)

  -- One line that scrolls sideways: a long code never covers the screen.
  local box = CreateFrame("EditBox", nil, f, "InputBoxTemplate")
  box:SetPoint("TOPLEFT", 22, -60)
  box:SetPoint("TOPRIGHT", -18, -60)
  box:SetHeight(22)
  box:SetAutoFocus(false)
  box:SetMaxLetters(0)
  box:SetScript("OnEditFocusGained", function(self) self:HighlightText() end)
  box:SetScript("OnMouseUp", function(self) self:HighlightText() end)
  box:SetScript("OnEnterPressed", function(self) self:HighlightText() end)
  box:SetScript("OnEscapePressed", function() f:Hide() end)
  -- Read-only: typing would only corrupt the code, so put it straight back.
  box:SetScript("OnTextChanged", function(self, userInput)
    if userInput then
      self:SetText(f.code or "")
      self:HighlightText()
    end
  end)
  f.box = box
  -- However the window closes, the box gives the keyboard back to the game.
  f:SetScript("OnHide", function() box:ClearFocus() end)

  local hint = f:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  hint:SetPoint("TOPLEFT", box, "BOTTOMLEFT", -6, -10)
  hint:SetPoint("RIGHT", f, "RIGHT", -16, 0)
  hint:SetJustifyH("LEFT")
  hint:SetText(HINT)

  -- Escape closes the window even when the box does not have the focus.
  table.insert(UISpecialFrames, FRAME_NAME)
  return f
end

local function showExport()
  local ok, code, summary = pcall(buildCode)
  if not ok or type(code) ~= "string" then
    chat("impossible de lire ton perso (" .. tostring(code) .. "). Réessaie dans quelques secondes.")
    return
  end
  frame = frame or createFrame()
  frame.code = code
  frame.who:SetText(summary)
  frame.box:SetText(code)
  frame.box:SetCursorPosition(0)
  frame:Show()
  frame.box:SetFocus()
  frame.box:HighlightText()
end

SLASH_BIGOUTSNADDON1 = "/fraid"
SlashCmdList.BIGOUTSNADDON = showExport

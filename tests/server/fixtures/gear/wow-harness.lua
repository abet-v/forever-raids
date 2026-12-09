-- Runs addon/BigoutsNaddon/BigoutsNaddon.lua outside the game, with just enough of the WoW API
-- stubbed for /fraid: a level 60 Night Elf druid in bear spec with a few items.
-- Usage: lua5.1 wow-harness.lua path/to/BigoutsNaddon.lua [scenario]
-- Scenarios: "default"; "class-talents" (no C_SpecializationInfo, the talent config comes
-- from C_ClassTalents instead).
-- Prints KEY=value lines for tests/server/gear-addon.test.ts.

local created = {}
local printed = {}

local function stub(kind, name)
  local obj = { kind = kind, name = name, scripts = {}, shown = true }
  function obj:SetText(text) self.text = text end
  function obj:GetText() return self.text end
  function obj:SetScript(event, fn) self.scripts[event] = fn end
  function obj:Show() self.shown = true end
  function obj:Hide()
    local wasShown = self.shown
    self.shown = false
    if wasShown and self.scripts.OnHide then self.scripts.OnHide(self) end
  end
  function obj:SetFocus() self.focused = true end
  function obj:ClearFocus() self.focused = false end
  function obj:CreateFontString() return stub("FontString") end
  -- Any other widget method is a no-op.
  return setmetatable(obj, {
    __index = function(t, key)
      local noop = function() end
      rawset(t, key, noop)
      return noop
    end,
  })
end

UIParent = stub("Frame", "UIParent")
UISpecialFrames = {}
SlashCmdList = {}
BackdropTemplateMixin = {}

function CreateFrame(kind, name)
  local frame = stub(kind, name)
  created[#created + 1] = frame
  return frame
end

function print(...)
  local parts = {}
  for i = 1, select("#", ...) do parts[#parts + 1] = tostring(select(i, ...)) end
  printed[#printed + 1] = table.concat(parts, " ")
end

-- The character -------------------------------------------------------------------------------

function UnitNameUnmodified(unit) return "Éloïse", "Brisecorne" end
function UnitName(unit) return "Éloïse", "Brisecorne" end
function UnitClass(unit) return "Druide", "DRUID", 11 end
function UnitRace(unit) return "Elfe de la nuit", "NightElf", 4 end
function UnitLevel(unit) return 60 end
function GetGuildInfo(unit) return "Les \"Vaillants\"", "Officier", 1 end

C_SpecializationInfo = {
  GetActiveSpecGroup = function() return 1 end,
  GetCombatConfigIDForSpecGroup = function(group) return 77 end,
}
if arg[2] == "class-talents" then
  C_SpecializationInfo = nil
  C_ClassTalents = { GetActiveConfigID = function() return 77 end }
end

-- Tree groups come back out of order on purpose: the add-on sorts them by orderIndex.
C_Traits = {
  GetConfigInfo = function(configID) return { treeIDs = { 500 } } end,
  GetGroupDisplayInfoByTreeID = function(treeID)
    return {
      { groupID = 12, orderIndex = 2, displayName = "Restauration" },
      { groupID = 10, orderIndex = 0, displayName = "Équilibre" },
      { groupID = 11, orderIndex = 1, displayName = "Combat farouche" },
    }
  end,
  GetGroupCurrencyInfo = function(configID, ids)
    return {
      { traitNodeGroupID = 11, currencyInfos = { { spent = 31 } } },
      { traitNodeGroupID = 12, currencyInfos = { { spent = 20 } } },
      { traitNodeGroupID = 10, currencyInfos = { { spent = 0 } } },
    }
  end,
  GetTreeNodes = function(treeID) return { 1, 2, 3 } end,
  GetNodeInfo = function(configID, nodeID)
    if nodeID == 1 then return { currentRank = 3, activeEntry = { entryID = 101 } } end -- Thick Hide
    if nodeID == 2 then return { currentRank = 5, activeEntry = { entryID = 102 } } end -- Ferocity
    return { currentRank = 0, activeEntry = { entryID = 103 } } -- Shredding Attacks, not taken
  end,
  GetEntryInfo = function(configID, entryID)
    local ids = { [101] = 134403, [102] = 134399, [103] = 134406 }
    return { definitionID = ids[entryID] }
  end,
}

-- item:id:enchant:gem1:gem2:gem3:gem4:suffix:unique:linkLevel:spec:modifiers:context:numBonus:bonus...
local links = {
  [1] = "|cnIQ4:|Hitem:16900:1505:::::::60:::::::::|h[Stormrage Cover]|h|r",
  [9] = "|cnIQ2:|Hitem:9898::::::::60::::1:12752::::::|h[Jazeraint Bracers]|h|r",
  [16] = "|cnIQ4:|Hitem:943:2564:::::::60:::::::::|h[Warden Staff]|h|r",
}

function GetInventoryItemLink(unit, slot) return links[slot] end
function GetInventoryItemID(unit, slot)
  if slot == 15 then return 21710 end -- cloak not cached yet: no link, only the id
  return nil
end

C_Item = {
  GetDetailedItemLevelInfo = function(link)
    if link:find("item:16900:", 1, true) then return 76 end
    if link:find("item:943:", 1, true) then return 63 end
    return nil
  end,
}

-- Run ------------------------------------------------------------------------------------------

local chunk = assert(loadfile(arg[1]))
chunk("BigoutsNaddon", {})
assert(SlashCmdList.BIGOUTSNADDON, "slash command not registered")
assert(SLASH_BIGOUTSNADDON1 == "/fraid", "wrong slash command")
SlashCmdList.BIGOUTSNADDON("")

local box, window, texts = nil, nil, {}
for _, frame in ipairs(created) do
  if frame.kind == "EditBox" then box = frame end
  if frame.name == "BigoutsNaddonExportFrame" then window = frame end
end
assert(box and box.text, "no export box")

local code = box.text
-- Typing in the box puts the code back.
box:SetText("abc")
box.scripts.OnTextChanged(box, true)
local restored = box.text == code

local special = false
for _, name in ipairs(UISpecialFrames) do
  if name == "BigoutsNaddonExportFrame" then special = true end
end

local focusedWhenShown = box.focused == true

-- Escape in the box closes the window, which hands the keyboard back.
box.scripts.OnEscapePressed(box)

io.write("CODE=", code, "\n")
io.write("RESTORED=", tostring(restored), "\n")
io.write("SPECIAL=", tostring(special), "\n")
io.write("HIDDEN=", tostring(window and not window.shown), "\n")
io.write("FOCUS_SHOWN=", tostring(focusedWhenShown), "\n")
io.write("FOCUS_HIDDEN=", tostring(box.focused == true), "\n")
io.write("PRINTED=", tostring(#printed), "\n")

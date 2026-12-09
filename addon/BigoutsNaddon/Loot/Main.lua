-- BigoutsNaddon, loot module: events, /butin, Alt+click on items, soft reserves in tooltips.

local ADDON, ns = ...
local U, S, C, R, A, T, UI = ns.Util, ns.Store, ns.Comm, ns.Rolls, ns.Awards, ns.Trade, ns.UI

local HELP = {
  "/butin : la fenêtre Butin du raid (à distribuer, à échanger, attribués)",
  "/butin sr : importer les réservations de softres.it",
  "/butin jet <objet> : préparer le jet d'un objet (ou Alt+clic dessus)",
  "/butin donner <objet> <Prénom Nom> : donner un objet sans jet",
  "/butin export : le code à coller sur le site (raid → onglet Butin)",
  "/butin nouvelle : ouvrir une nouvelle séance (un raid = une séance)",
  "/butin config : réglages (durée des jets, dés Besoin / Second, échange...)",
}

--- Whether the player hands out loot: solo (to try it out), leader, assistant or master looter.
local function canDistribute()
  return U.CanLead() or U.IsMasterLooter()
end
ns.CanDistribute = canDistribute

local function command(input)
  input = U.Trim(input)
  local verb, rest = input:match("^(%S+)%s*(.-)$")
  verb = verb and verb:lower() or ""
  if verb == "" then
    UI.ToggleMaster()
  elseif verb == "sr" or verb == "softres" or verb == "reserves" or verb == "réserves" then
    UI.ShowSoftRes()
  elseif verb == "export" or verb == "exporter" then
    UI.ShowExport()
  elseif verb == "config" or verb == "reglages" or verb == "réglages" or verb == "options" then
    UI.ShowSettings()
  elseif verb == "jet" or verb == "roll" then
    local link = U.FirstItemLink(rest) or (U.ItemId(rest) and rest) or tonumber(rest)
    if not link then
      U.Print("/butin jet suivi d'un objet (Maj+clic sur l'objet pour mettre son lien).")
      return
    end
    UI.PrepareRoll(link)
  elseif verb == "donner" or verb == "give" then
    local link = U.FirstItemLink(rest)
    local name = link and U.Trim(rest:gsub("|c[^|]*|Hitem:.-|h|r", ""):gsub("|Hitem:.-|h.-|h", "")) or nil
    if not link or not name or name == "" then
      U.Print("/butin donner <objet> <Prénom Nom>")
      return
    end
    local member = U.FindMember(name, (U.Roster()))
    if not member then
      U.Print(name .. " n'est pas dans le groupe.")
      return
    end
    A.Give(link, member.key, member.class, "free")
  elseif verb == "nouvelle" or verb == "new" then
    S.New()
    U.Print("nouvelle séance ouverte.")
  else
    for _, line in ipairs(HELP) do U.Print(line) end
  end
end

local function onModifiedItemClick(link)
  if not (S.settings and S.settings.altClick) then return end
  if not (IsAltKeyDown and IsAltKeyDown()) or (IsShiftKeyDown and IsShiftKeyDown()) or (IsControlKeyDown and IsControlKeyDown()) then return end
  link = U.Readable(link)
  if type(link) ~= "string" or not link:find("item:", 1, true) then return end
  if not canDistribute() then return end
  UI.PrepareRoll(link)
end

local function onTooltipItem(tooltip, data)
  if tooltip ~= GameTooltip and tooltip ~= ItemRefTooltip then return end
  local id = data and tonumber(U.Readable(data.id))
  if not id then return end
  local hard = ns.SoftRes.Hard(id)
  if hard then
    tooltip:AddLine("Réservé (HR)" .. (hard.player ~= "" and (" pour : " .. hard.player) or ""), 1, 0.38, 0.38, true)
  end
  local entries = ns.SoftRes.For(id)
  if #entries == 0 then return end
  local names = {}
  for i, entry in ipairs(entries) do
    names[i] = U.ColoredName(entry.player, entry.class) .. ((entry.count or 1) > 1 and (" x" .. entry.count) or "")
      .. ((entry.plus or 0) > 0 and (" +" .. entry.plus) or "")
  end
  tooltip:AddLine("Réservé (SR) par : " .. table.concat(names, ", "), 0.85, 0.66, 0.24, true)
end

local rosterPending = false
local function onRoster()
  if rosterPending then return end
  rosterPending = true
  C_Timer.After(2, function()
    rosterPending = false
    S.NotePlayers()
  end)
end

-- Up to 2.0.0 the add-on was called ForeverRaids. Both loaded would mean two loot windows and
-- every roll announced twice, so the old one is turned off (all characters) from the next
-- /reload, and the player is told to delete its folder.
local OLD_ADDON = "ForeverRaids"
local function retireOldAddon()
  local addons = C_AddOns
  if not (addons and addons.IsAddOnLoaded and addons.DisableAddOn) then return end
  if not addons.IsAddOnLoaded(OLD_ADDON) then return end
  addons.DisableAddOn(OLD_ADDON)
  if addons.SaveAddOns then addons.SaveAddOns() end
  U.Print("l'ancien add-on " .. OLD_ADDON .. " est encore installé. Il est désactivé dès ton prochain /reload,"
    .. " et tu peux supprimer son dossier dans Interface/AddOns.")
end

local events = {
  PLAYER_LOGIN = retireOldAddon,
  CHAT_MSG_SYSTEM = function(message) R.OnSystemMessage(message) end,
  CHAT_MSG_LOOT = function(message) A.OnLootMessage(message) end,
  LOOT_OPENED = function(...) ns.LootWindow.OnOpened(...) end,
  LOOT_CLOSED = function() ns.LootWindow.OnClosed() end,
  CHAT_MSG_ADDON = C.OnAddonMessage,
  ENCOUNTER_END = A.OnEncounterEnd,
  GROUP_ROSTER_UPDATE = onRoster,
  TRADE_SHOW = T.OnShow,
  TRADE_CLOSED = T.OnClosed,
  TRADE_PLAYER_ITEM_CHANGED = T.OnItemChanged,
  TRADE_ACCEPT_UPDATE = T.OnItemChanged,
  UI_INFO_MESSAGE = T.OnInfoMessage,
}

local frame = CreateFrame("Frame")
frame:RegisterEvent("ADDON_LOADED")
frame:SetScript("OnEvent", function(self, event, ...)
  if event == "ADDON_LOADED" then
    if ... ~= ADDON then return end
    self:UnregisterEvent("ADDON_LOADED")
    S.Init()
    ns.SoftRes.Init()
    C.Register()
    for name in pairs(events) do self:RegisterEvent(name) end
    if HandleModifiedItemClick and hooksecurefunc then hooksecurefunc("HandleModifiedItemClick", onModifiedItemClick) end
    if TooltipDataProcessor and TooltipDataProcessor.AddTooltipPostCall and Enum and Enum.TooltipDataType then
      TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, onTooltipItem)
    end
    return
  end
  local handler = events[event]
  if handler then handler(...) end
end)

SLASH_BIGOUTSNADDONLOOT1 = "/butin"
SLASH_BIGOUTSNADDONLOOT2 = "/floot"
SlashCmdList.BIGOUTSNADDONLOOT = command

-- Addon compartment (the add-on list next to the minimap).
function BigoutsNaddon_OnAddonCompartmentClick()
  UI.ToggleMaster()
end

-- For tests.
ns.Command = command
ns.OnModifiedItemClick = onModifiedItemClick
ns.OnTooltipItem = onTooltipItem

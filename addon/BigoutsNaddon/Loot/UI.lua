-- BigoutsNaddon, loot module: windows.
--
--   Butin du raid (/butin)   items to hand out, items owed (to trade), awards of the session
--   Jet                      the master looter's roll: timer, rolls sorted, award, tie, cancel
--   Jet (raider)             Besoin / Second / Passer when someone starts a roll
--   Réservations (/butin sr) paste a softres.it export
--   Export (/butin export)   the code for the website
--   Réglages (/butin config)
--
-- Built from Blizzard templates only (UIPanelButtonTemplate, InputBoxTemplate,
-- UIPanelScrollFrameTemplate, UICheckButtonTemplate), so it follows the game's look.

local _, ns = ...
local U, S, R, A = ns.Util, ns.Store, ns.Rolls, ns.Awards

local UI = {}
ns.UI = UI

local GOLD = "ffd8a83c"
local KIND_COLOR = { sr = "ffd8a83c", ms = "ff4cd964", os = "ff5ac8fa", free = "ffc0c0c0", de = "ffb48cff" }
local QUESTION_ICON = 134400

local function colored(code, text) return "|c" .. code .. tostring(text) .. "|r" end

local function kindText(kind, roll)
  local label = A.KIND_LABEL[kind] or kind or "?"
  return colored(KIND_COLOR[kind] or "ffffffff", label .. (roll and (" " .. roll) or ""))
end

---------------------------------------------------------------------------------------------
-- Building blocks

local function savePosition(frame)
  local point, _, relative, x, y = frame:GetPoint()
  if point and S.db then
    S.db.positions = S.db.positions or {}
    S.db.positions[frame:GetName()] = { point, relative, x, y }
  end
end

local function restorePosition(frame)
  local saved = S.db and S.db.positions and S.db.positions[frame:GetName()]
  if type(saved) == "table" and saved[1] then
    frame:ClearAllPoints()
    frame:SetPoint(saved[1], UIParent, saved[2] or saved[1], tonumber(saved[3]) or 0, tonumber(saved[4]) or 0)
  end
end

local function Window(name, title, width, height)
  local f = CreateFrame("Frame", name, UIParent, BackdropTemplateMixin and "BackdropTemplate" or nil)
  f:SetSize(width, height)
  f:SetPoint("CENTER")
  f:SetFrameStrata("DIALOG")
  f:SetToplevel(true)
  f:SetClampedToScreen(true)
  f:SetMovable(true)
  f:EnableMouse(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", f.StartMoving)
  f:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    savePosition(self)
  end)
  f:Hide()
  if f.SetBackdrop then
    f:SetBackdrop({
      bgFile = "Interface\\Buttons\\WHITE8X8",
      edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
      edgeSize = 14,
      insets = { left = 3, right = 3, top = 3, bottom = 3 },
    })
    f:SetBackdropColor(0.07, 0.06, 0.05, 0.96)
    f:SetBackdropBorderColor(0.8, 0.65, 0.35, 1)
  end
  f.title = f:CreateFontString(nil, "OVERLAY", "GameFontNormalLarge")
  f.title:SetPoint("TOPLEFT", 14, -12)
  f.title:SetText(title)
  f.close = CreateFrame("Button", nil, f, "UIPanelCloseButton")
  f.close:SetPoint("TOPRIGHT", -3, -3)
  table.insert(UISpecialFrames, name)
  restorePosition(f)
  return f
end

local function Text(parent, font, text)
  local fs = parent:CreateFontString(nil, "OVERLAY", font or "GameFontHighlightSmall")
  fs:SetJustifyH("LEFT")
  if fs.SetWordWrap then fs:SetWordWrap(false) end
  if text then fs:SetText(text) end
  return fs
end

local function Button(parent, text, width, onClick, tooltip)
  local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
  b:SetSize(width or 90, 22)
  b:SetText(text)
  b:SetScript("OnClick", onClick)
  if tooltip then
    b:SetScript("OnEnter", function(self)
      GameTooltip:SetOwner(self, "ANCHOR_TOP")
      GameTooltip:SetText(tooltip, 1, 1, 1, 1, true)
      GameTooltip:Show()
    end)
    b:SetScript("OnLeave", function() GameTooltip:Hide() end)
  end
  return b
end

local function insertLink(link)
  local insert = ChatEdit_InsertLink or (ChatFrameUtil and ChatFrameUtil.InsertLink)
  if insert and link then insert(link) end
end

--- An item: icon and link, its tooltip on hover, Shift+click puts it in chat.
local function ItemCell(parent, size)
  local cell = CreateFrame("Button", nil, parent)
  cell:SetHeight(size or 18)
  cell.icon = cell:CreateTexture(nil, "ARTWORK")
  cell.icon:SetSize(size or 18, size or 18)
  cell.icon:SetPoint("LEFT")
  cell.text = Text(cell, size and size > 24 and "GameFontNormal" or "GameFontHighlightSmall")
  cell.text:SetPoint("LEFT", cell.icon, "RIGHT", 5, 0)
  cell.text:SetPoint("RIGHT")
  cell:SetScript("OnEnter", function(self)
    local link = self.link or self.itemString
    if not link then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:SetHyperlink(link)
    GameTooltip:Show()
  end)
  cell:SetScript("OnLeave", function() GameTooltip:Hide() end)
  cell:SetScript("OnClick", function(self)
    if IsModifiedClick and IsModifiedClick("CHATLINK") then insertLink(self.link) end
  end)
  function cell:SetItem(item)
    item = item or {}
    local info = (item.link and item) or (item.string and U.ItemInfo(item.string)) or (item.itemString and U.ItemInfo(item.itemString)) or item
    self.link = info.link or item.link
    self.itemString = item.string or item.itemString or (item.id and ("item:" .. item.id)) or (type(item.item) == "number" and ("item:" .. item.item)) or nil
    self.icon:SetTexture(info.icon or item.icon or QUESTION_ICON)
    self.text:SetText(self.link or info.name or item.name or ("objet " .. tostring(item.id or item.item or "?")))
  end
  return cell
end

--- A scrolling list of rows built by build(content) and filled by fill(row, data, index).
local function List(parent, rowHeight, build, fill)
  local scroll = CreateFrame("ScrollFrame", nil, parent, "UIPanelScrollFrameTemplate")
  local content = CreateFrame("Frame", nil, scroll)
  content:SetSize(1, 1)
  scroll:SetScrollChild(content)
  local list = { scroll = scroll, content = content, rows = {} }
  scroll:SetScript("OnSizeChanged", function(self, width) content:SetWidth(width) end)
  list.empty = Text(scroll, "GameFontDisable")
  list.empty:SetPoint("TOP", 0, -24)
  function list:SetData(data, emptyText)
    content:SetWidth(scroll:GetWidth())
    for i, item in ipairs(data) do
      local row = self.rows[i]
      if not row then
        row = build(content)
        self.rows[i] = row
      end
      row:ClearAllPoints()
      row:SetPoint("TOPLEFT", content, "TOPLEFT", 0, -(i - 1) * rowHeight)
      row:SetPoint("RIGHT", content, "RIGHT", 0, 0)
      row:SetHeight(rowHeight)
      fill(row, item, i)
      row:Show()
    end
    for i = #data + 1, #self.rows do self.rows[i]:Hide() end
    content:SetHeight(math.max(1, #data * rowHeight))
    self.empty:SetText(#data == 0 and (emptyText or "") or "")
  end
  return list
end

-- Only our own entry is written: assigning the StaticPopupDialogs global itself would taint it.
StaticPopupDialogs.BIGOUTSNADDON_LOOT_CONFIRM = {
  text = "%s",
  button1 = YES or "Oui",
  button2 = NO or "Non",
  OnAccept = function(_, data) if type(data) == "function" then data() end end,
  timeout = 0,
  whileDead = true,
  hideOnEscape = true,
  preferredIndex = 3,
}

local function confirm(text, onYes)
  if StaticPopup_Show then
    StaticPopup_Show("BIGOUTSNADDON_LOOT_CONFIRM", text, nil, onYes)
  else
    onYes()
  end
end

--- Menu of the group's members; pick(member) on a click.
local function memberMenu(owner, title, pick)
  local _, members = U.Roster()
  if not (MenuUtil and MenuUtil.CreateContextMenu) then
    U.Print("menu indisponible sur ce client : /butin donner <nom> fait la même chose.")
    return
  end
  MenuUtil.CreateContextMenu(owner, function(_, root)
    root:CreateTitle(title)
    for _, member in ipairs(members) do
      root:CreateButton(U.ColoredName(member.key, member.class), function() pick(member) end)
    end
  end)
end

---------------------------------------------------------------------------------------------
-- Butin du raid

local master
local TABS = { "pending", "owed", "awards" }
local TAB_LABEL = { pending = "À distribuer", owed = "À échanger", awards = "Attribués" }

-- Giving an item without a roll ends the roll of that item, if any (no award twice).
local function giveWithoutRoll(item, member, kind, pending)
  local roll = R.current
  if roll and (roll.item.id == item.id or (pending and roll.pending == pending)) then
    if roll.state == "running" then R.Cancel() else R.current = nil end
  end
  A.Give(item, member.key, member.class, kind, nil, { pending = pending })
  S.Notify("roll")
end

local function giveMenu(owner, item, pending)
  if not (MenuUtil and MenuUtil.CreateContextMenu) then
    U.Print("menu indisponible sur ce client : /butin donner <objet> <Prénom Nom>.")
    return
  end
  local _, members = U.Roster()
  MenuUtil.CreateContextMenu(owner, function(_, root)
    root:CreateTitle("Donner sans jet à")
    for _, member in ipairs(members) do
      root:CreateButton(U.ColoredName(member.key, member.class), function()
        confirm(string.format("Donner %s à %s ?", U.ItemLabel(item), member.key), function()
          giveWithoutRoll(item, member, "free", pending)
        end)
      end)
    end
    root:CreateDivider()
    local de = root:CreateButton("Désenchantement / banque")
    for _, member in ipairs(members) do
      de:CreateButton(U.ColoredName(member.key, member.class), function()
        giveWithoutRoll(item, member, "de", pending)
      end)
    end
  end)
end

local function hardText(itemId)
  local hard = ns.SoftRes.Hard(itemId)
  if not hard then return nil end
  return "|cffff6060HR" .. (hard.player ~= "" and (" : " .. hard.player) or "") .. "|r"
end

local function srSummary(itemId)
  local hard = hardText(itemId)
  if hard then return hard end
  local split = R.Reservers(itemId)
  if #split.present == 0 and #split.absent == 0 then return "" end
  local parts = {}
  for _, entry in ipairs(split.present) do parts[#parts + 1] = U.ColoredName(U.FirstName(entry.key), entry.class) end
  for _, entry in ipairs(split.absent) do parts[#parts + 1] = "|cff808080" .. U.FirstName(entry.key) .. "|r" end
  return colored(GOLD, "SR ") .. table.concat(parts, ", ")
end

local function buildPendingRow(parent)
  local row = CreateFrame("Frame", nil, parent)
  row.item = ItemCell(row)
  row.item:SetPoint("LEFT", 2, 0)
  row.item:SetWidth(250)
  row.sr = Text(row)
  row.sr:SetPoint("LEFT", row.item, "RIGHT", 6, 0)
  row.sr:SetWidth(120)
  row.remove = Button(row, "×", 24, function(self) A.RemovePending(self:GetParent().entry.id) end,
    "Retirer de la liste (l'objet ne bouge pas)")
  row.remove:SetPoint("RIGHT", -2, 0)
  row.give = Button(row, "Donner…", 70, function(self)
    local entry = self:GetParent().entry
    giveMenu(self, entry.item, entry)
  end, "Sans jet : à un joueur, ou pour désenchantement / banque")
  row.give:SetPoint("RIGHT", row.remove, "LEFT", -4, 0)
  row.roll = Button(row, "Jet", 56, function(self) UI.RollFor(self:GetParent().entry) end,
    "Annonce le jet en raid (ou propose de le donner à son seul réservataire)")
  row.roll:SetPoint("RIGHT", row.give, "LEFT", -4, 0)
  return row
end

local function fillPendingRow(row, entry)
  row.entry = entry
  row.item:SetItem(entry.item)
  row.sr:SetText(srSummary(entry.item.id))
end

local function findInBags(award)
  if not (ns.Trade and ns.Trade.Find) then return nil end
  return ns.Trade.Find(award)
end

local function buildOwedRow(parent)
  local row = CreateFrame("Frame", nil, parent)
  row.item = ItemCell(row)
  row.item:SetPoint("LEFT", 2, 0)
  row.item:SetWidth(220)
  row.who = Text(row)
  row.who:SetPoint("LEFT", row.item, "RIGHT", 6, 0)
  row.who:SetWidth(130)
  row.left = Text(row, "GameFontDisableSmall")
  row.left:SetPoint("LEFT", row.who, "RIGHT", 4, 0)
  row.left:SetWidth(80)
  row.undo = Button(row, "Annuler", 64, function(self)
    local award = self:GetParent().award
    confirm(string.format("Annuler l'attribution de %s à %s ?", U.ItemLabel(award), award.player), function() A.Undo(award.uid) end)
  end, "L'objet redevient à distribuer")
  row.undo:SetPoint("RIGHT", -2, 0)
  row.done = Button(row, "Remis", 56, function(self) A.MarkTraded(self:GetParent().award.uid, true) end,
    "Marquer comme remis (si l'échange s'est fait sans l'add-on)")
  row.done:SetPoint("RIGHT", row.undo, "LEFT", -4, 0)
  return row
end

local function fillOwedRow(row, award)
  row.award = award
  row.item:SetItem(award)
  row.who:SetText("→ " .. U.ColoredName(award.player, award.class))
  local slot = findInBags(award)
  local entry = A.EntryOf(award)
  if slot then
    row.left:SetText(slot.left and ("encore " .. slot.left) or "échangeable")
  elseif entry and entry.where == "corpse" then
    row.left:SetText("|cffffd100sur le corps|r")
  else
    row.left:SetText("|cffff6060absent des sacs|r")
  end
end

local function buildAwardRow(parent)
  local row = CreateFrame("Button", nil, parent)
  row:RegisterForClicks("RightButtonUp")
  row.time = Text(row, "GameFontDisableSmall")
  row.time:SetPoint("LEFT", 2, 0)
  row.time:SetWidth(40)
  row.item = ItemCell(row)
  row.item:SetPoint("LEFT", row.time, "RIGHT", 2, 0)
  row.item:SetWidth(210)
  row.who = Text(row)
  row.who:SetPoint("LEFT", row.item, "RIGHT", 6, 0)
  row.who:SetWidth(140)
  row.kind = Text(row)
  row.kind:SetPoint("LEFT", row.who, "RIGHT", 4, 0)
  row.kind:SetWidth(100)
  row.state = Text(row, "GameFontDisableSmall")
  row.state:SetPoint("LEFT", row.kind, "RIGHT", 4, 0)
  row.state:SetPoint("RIGHT", -2, 0)
  row:SetScript("OnClick", function(self)
    local award = self.award
    if not (MenuUtil and MenuUtil.CreateContextMenu) then return end
    MenuUtil.CreateContextMenu(self, function(_, root)
      root:CreateTitle(award.name ~= "" and award.name or "Attribution")
      root:CreateButton("Annuler l'attribution", function()
        confirm(string.format("Annuler l'attribution de %s à %s ?", U.ItemLabel(award), award.player), function() A.Undo(award.uid) end)
      end)
      if award.traded then
        root:CreateButton("Marquer à échanger", function() A.MarkTraded(award.uid, false) end)
      else
        root:CreateButton("Marquer remis", function() A.MarkTraded(award.uid, true) end)
      end
    end)
  end)
  return row
end

local function fillAwardRow(row, award)
  row.award = award
  row.time:SetText(date("%H:%M", award.at))
  row.item:SetItem(award)
  row.who:SetText(U.ColoredName(award.player, award.class))
  row.kind:SetText(kindText(award.kind, award.roll))
  row.state:SetText(award.traded and "|cff4cd964remis|r" or "à échanger")
end

local function createMaster()
  local f = Window("BigoutsNaddonLootFrame", "Butin du raid", 640, 430)
  f.session = Text(f, "GameFontHighlightSmall")
  f.session:SetPoint("TOPLEFT", f.title, "BOTTOMLEFT", 0, -6)
  f.session:SetWidth(340)

  local x = -30
  local function headerButton(text, width, onClick, tip)
    local b = Button(f, text, width, onClick, tip)
    b:SetPoint("TOPRIGHT", x, -10)
    x = x - width - 4
    return b
  end
  headerButton("Réglages", 74, function() UI.ShowSettings() end)
  headerButton("Exporter", 74, function() UI.ShowExport() end, "Le code à coller sur le site (raid → onglet Butin)")
  headerButton("Réservations", 96, function() UI.ShowSoftRes() end, "Importer les soft reserves de softres.it")
  f.newSession = Button(f, "Nouvelle séance", 120, function()
    confirm("Ouvrir une nouvelle séance ? La séance en cours reste dans l'historique (Exporter).", function() S.New() end)
  end, "Une séance = un raid : c'est ce que tu exportes vers le site")
  f.newSession:SetPoint("TOPRIGHT", -30, -36)
  f.showRoll = Button(f, "Voir le jet", 90, function() UI.ShowRoll() end, "Le jet en cours ou terminé, pas encore attribué")
  f.showRoll:SetPoint("RIGHT", f.newSession, "LEFT", -4, 0)

  f.tabs = {}
  local previous
  for _, key in ipairs(TABS) do
    local tab = Button(f, TAB_LABEL[key], 130, function() UI.ShowMaster(key) end)
    if previous then tab:SetPoint("LEFT", previous, "RIGHT", 4, 0) else tab:SetPoint("TOPLEFT", 12, -64) end
    previous = tab
    f.tabs[key] = tab
  end

  local area = CreateFrame("Frame", nil, f)
  area:SetPoint("TOPLEFT", 12, -92)
  area:SetPoint("BOTTOMRIGHT", -32, 34)
  f.lists = {
    pending = List(area, 26, buildPendingRow, fillPendingRow),
    owed = List(area, 26, buildOwedRow, fillOwedRow),
    awards = List(area, 22, buildAwardRow, fillAwardRow),
  }
  for _, list in pairs(f.lists) do list.scroll:SetAllPoints(area) end

  f.hint = Text(f, "GameFontDisableSmall",
    "Alt+clic sur un objet (sacs, butin, lien) pour préparer son jet · clic droit sur une attribution pour la corriger")
  f.hint:SetPoint("BOTTOMLEFT", 14, 12)
  f.hint:SetPoint("RIGHT", -14, 0)
  f.tab = "pending"
  return f
end

function UI.RefreshMaster()
  if not (master and master:IsShown()) then return end
  local session = S.Current()
  master.session:SetText(session and ("Séance : " .. S.Describe(session)) or "Aucune séance : elle s'ouvre au premier objet reçu en raid.")
  local pending = A.Pending(session)
  local owed = session and A.Owed(nil, session) or {}
  local awards = {}
  for i = #(session and session.awards or {}), 1, -1 do awards[#awards + 1] = session.awards[i] end
  local counts = { pending = #pending, owed = #owed, awards = #awards }
  local roll = R.current
  master.showRoll:SetShown(roll ~= nil and (roll.state == "running" or roll.state == "ended"))
  for key, tab in pairs(master.tabs) do
    tab:SetText(string.format("%s (%d)", TAB_LABEL[key], counts[key]))
    if key == master.tab then tab:LockHighlight() else tab:UnlockHighlight() end
  end
  for key, list in pairs(master.lists) do
    if key == master.tab then list.scroll:Show() else list.scroll:Hide() end
  end
  if master.tab == "pending" then
    master.lists.pending:SetData(pending, "Rien à distribuer. Les objets des boss arrivent ici quand tu ouvres leur corps.")
  elseif master.tab == "owed" then
    master.lists.owed:SetData(owed, "Tout a été remis.")
  else
    master.lists.awards:SetData(awards, "Aucune attribution dans cette séance.")
  end
end

function UI.ShowMaster(tab)
  master = master or createMaster()
  if tab then master.tab = tab end
  master:Show()
  UI.RefreshMaster()
end

function UI.ToggleMaster()
  if master and master:IsShown() then master:Hide() else UI.ShowMaster() end
end

---------------------------------------------------------------------------------------------
-- Jet (master looter)

local rollFrame

local function buildRollRow(parent)
  local row = CreateFrame("Button", nil, parent)
  row.selected = row:CreateTexture(nil, "BACKGROUND")
  row.selected:SetAllPoints()
  row.selected:SetColorTexture(0.85, 0.66, 0.24, 0.25)
  row.selected:Hide()
  row:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
  row.rank = Text(row, "GameFontDisableSmall")
  row.rank:SetPoint("LEFT", 4, 0)
  row.rank:SetWidth(18)
  row.who = Text(row)
  row.who:SetPoint("LEFT", row.rank, "RIGHT", 2, 0)
  row.who:SetWidth(150)
  row.value = Text(row, "GameFontHighlight")
  row.value:SetPoint("LEFT", row.who, "RIGHT", 4, 0)
  row.value:SetWidth(34)
  row.kind = Text(row)
  row.kind:SetPoint("LEFT", row.value, "RIGHT", 4, 0)
  row.kind:SetPoint("RIGHT", -4, 0)
  row:SetScript("OnClick", function(self)
    if self.entry and self.entry.kind then
      rollFrame.selected = self.entry
      rollFrame.picked = true
      UI.RefreshRoll()
    end
  end)
  return row
end

local function fillRollRow(row, entry, index)
  row.entry = entry
  row.rank:SetText(entry.kind and index or "")
  row.who:SetText(U.ColoredName(entry.key, entry.class))
  row.value:SetText(entry.kind and entry.value or ("|cff808080" .. entry.value .. "|r"))
  local plus = (entry.plus or 0) > 0 and colored("ffff9f40", "  +" .. entry.plus) or ""
  if entry.kind then
    row.kind:SetText(kindText(entry.kind) .. plus)
  else
    row.kind:SetText(string.format("|cff808080%s (%d-%d)|r", entry.reason or "?", entry.low or 0, entry.high or 0))
  end
  row.selected:SetShown(rollFrame.selected == entry)
end

local function createRoll()
  local f = Window("BigoutsNaddonRollFrame", "Jet", 400, 380)
  f.item = ItemCell(f, 28)
  f.item:SetPoint("TOPLEFT", 14, -38)
  f.item:SetPoint("RIGHT", -14, 0)
  f.status = Text(f, "GameFontNormal")
  f.status:SetPoint("TOPLEFT", f.item, "BOTTOMLEFT", 0, -8)
  f.status:SetPoint("RIGHT", -14, 0)
  f.sr = Text(f)
  f.sr:SetPoint("TOPLEFT", f.status, "BOTTOMLEFT", 0, -4)
  f.sr:SetPoint("RIGHT", -14, 0)

  local area = CreateFrame("Frame", nil, f)
  area:SetPoint("TOPLEFT", 12, -112)
  area:SetPoint("BOTTOMRIGHT", -32, 66)
  f.list = List(area, 20, buildRollRow, fillRollRow)
  f.list.scroll:SetAllPoints(area)

  -- Bottom buttons: two rows, shown according to the roll's state.
  f.start = Button(f, "Lancer le jet", 120, function() UI.StartPrepared(false) end)
  f.startAll = Button(f, "Jet pour tous", 110, function() UI.StartPrepared(true) end,
    "Ignorer les réservations : tout le monde lance Besoin / Second")
  f.giveSr = Button(f, "Donner au SR", 110, function()
    local only = f.prepared and f.prepared.only
    if only then
      local item, pending = f.prepared.item, f.prepared.pending
      confirm(string.format("Donner %s à %s (réservation) ?", U.ItemLabel(item), only.key), function()
        A.Give(item, only.key, only.class, "sr", nil, { pending = pending })
        f.prepared = nil
        f:Hide()
      end)
    end
  end)
  f.stop = Button(f, "Arrêter", 90, function() R.Stop() end, "Termine le jet maintenant")
  f.cancel = Button(f, "Annuler", 90, function()
    if f.prepared then
      f.prepared = nil
      f:Hide()
    else
      R.Cancel()
      f:Hide()
    end
  end)
  f.award = Button(f, "Attribuer", 170, function()
    local entry = f.selected
    local roll = R.current
    if not (entry and roll) then return end
    confirm(string.format("Donner %s à %s (%s %d) ?", U.ItemLabel(roll.item), entry.key, A.KIND_LABEL[entry.kind] or "", entry.value), function()
      R.AwardTo(entry)
    end)
  end)
  f.tie = Button(f, "Relancer l'égalité", 130, function()
    local ok, why = R.RerollTie()
    if not ok then U.Print(why) end
    f.selected, f.picked = nil, false
  end)
  f.give = Button(f, "Donner…", 80, function(self)
    local item = (R.current and R.current.item) or (f.prepared and f.prepared.item)
    local pending = (R.current and R.current.pending) or (f.prepared and f.prepared.pending)
    if not item then return end
    giveMenu(self, item, pending)
  end, "Sans jet : à un joueur, ou pour désenchantement / banque")
  f.done = Button(f, "Fermer", 90, function()
    R.Clear()
    f:Hide()
  end)
  f.start:SetPoint("BOTTOMLEFT", 12, 38)
  f.startAll:SetPoint("LEFT", f.start, "RIGHT", 4, 0)
  f.giveSr:SetPoint("LEFT", f.startAll, "RIGHT", 4, 0)
  f.award:SetPoint("BOTTOMLEFT", 12, 38)
  f.tie:SetPoint("LEFT", f.award, "RIGHT", 4, 0)
  f.stop:SetPoint("BOTTOMLEFT", 12, 38)
  f.give:SetPoint("BOTTOMLEFT", 12, 12)
  f.cancel:SetPoint("LEFT", f.give, "RIGHT", 4, 0)
  f.done:SetPoint("BOTTOMRIGHT", -12, 12)
  f:SetScript("OnHide", function()
    if R.current and R.current.state ~= "running" then R.Clear() end
  end)
  return f
end

local function srLine(itemId)
  local hard = hardText(itemId)
  if hard then return hard .. " (réservation hard de softres.it)" end
  local split = R.Reservers(itemId)
  if #split.present == 0 and #split.absent == 0 then return "" end
  local present, absent = {}, {}
  for _, entry in ipairs(split.present) do
    present[#present + 1] = U.ColoredName(entry.key, entry.class) .. ((entry.plus or 0) > 0 and (" +" .. entry.plus) or "")
  end
  for _, entry in ipairs(split.absent) do absent[#absent + 1] = entry.key end
  local text = colored(GOLD, "Réservé par : ") .. (#present > 0 and table.concat(present, ", ") or "personne du groupe")
  if #absent > 0 then text = text .. " |cff808080(absent : " .. table.concat(absent, ", ") .. ")|r" end
  return text
end

function UI.RefreshRoll()
  if not (rollFrame and rollFrame:IsShown()) then return end
  local f = rollFrame
  local roll = R.current
  local prepared = not roll and f.prepared
  local item = roll and roll.item or (prepared and prepared.item)
  if not item then
    f:Hide()
    return
  end
  f.item:SetItem(item)
  f.sr:SetText(roll and roll.tie and ("Égalité entre " .. roll.tie.names) or srLine(item.id))
  local state = roll and roll.state or "prepared"
  local rolls = roll and R.Sorted(roll) or {}
  -- The leader is selected until the master looter picks another roll.
  if roll and (not f.picked or not f.selected) then f.selected = R.Leaders(roll)[1] end
  f.list:SetData(rolls, state == "prepared" and "Personne n'a encore lancé." or "En attente des /roll…")

  for _, b in ipairs({ f.start, f.startAll, f.giveSr, f.stop, f.award, f.tie, f.give, f.cancel, f.done }) do b:Hide() end
  if state == "prepared" then
    f.status:SetText("Prêt à lancer")
    local split = R.Reservers(item.id)
    f.prepared.only = #split.present == 1 and split.present[1] or nil
    f.start:Show()
    if #split.present > 0 then f.startAll:Show() end
    if f.prepared.only then
      f.giveSr:SetText("Donner à " .. U.FirstName(f.prepared.only.key))
      f.giveSr:Show()
    end
    f.give:Show()
    f.cancel:Show()
  elseif state == "running" then
    f.status:SetText(string.format("Jet en cours : |cffffffff%d s|r", roll.left or 0))
    f.stop:Show()
    f.cancel:Show()
  elseif state == "ended" then
    local leaders = R.Leaders(roll)
    f.status:SetText(#leaders > 1 and "Égalité !" or (#leaders == 1 and "Jet terminé" or "Jet terminé : aucun dé valable"))
    if f.selected then
      f.award:SetText("Attribuer à " .. U.FirstName(f.selected.key))
      f.award:Show()
    end
    if #leaders > 1 then f.tie:Show() end
    f.give:Show()
    f.cancel:Show()
  elseif state == "awarded" then
    local award = roll.award
    f.status:SetText(award and ("Attribué à " .. U.ColoredName(award.player, award.class)) or "Attribué")
    f.done:Show()
  end
end

--- Opens the roll window on an item, ready to start (Alt+click, the Jet button of a reserved item).
function UI.PrepareRoll(item, pending)
  if R.IsRunning() then
    U.Print("un jet est déjà en cours.")
    UI.ShowRoll()
    return
  end
  if R.current then R.Clear() end
  local info = type(item) == "table" and item or U.ItemInfo(item)
  if not info.id then return end
  if not pending then
    for _, entry in ipairs(A.Pending(S.Current())) do
      if entry.item.id == info.id then
        pending = entry
        break
      end
    end
  end
  rollFrame = rollFrame or createRoll()
  rollFrame.prepared = { item = (pending and pending.item) or info, pending = pending }
  rollFrame.selected, rollFrame.picked = nil, false
  rollFrame:Show()
  UI.RefreshRoll()
end

function UI.StartPrepared(ignoreSR)
  local prepared = rollFrame and rollFrame.prepared
  if not prepared then return end
  local roll, why = R.Start(prepared.item, { pending = prepared.pending, ignoreSR = ignoreSR })
  if not roll then
    U.Print(why)
    return
  end
  rollFrame.prepared = nil
  rollFrame.selected, rollFrame.picked = nil, false
  UI.RefreshRoll()
end

--- The Jet button of an item to hand out: rolls right away, unless one player of the group
--- reserved it (then the window offers to give it to them).
function UI.RollFor(entry)
  local current = R.current
  if current and current.pending == entry and current.state ~= "awarded" then
    UI.ShowRoll()
    return
  end
  local split = R.Reservers(entry.item.id)
  if #split.present == 1 or R.IsRunning() then
    UI.PrepareRoll(entry.item, entry)
    return
  end
  local roll, why = R.Start(entry.item, { pending = entry })
  if not roll then
    U.Print(why)
    return
  end
  UI.ShowRoll()
end

function UI.ShowRoll()
  rollFrame = rollFrame or createRoll()
  rollFrame.prepared = nil
  rollFrame.selected, rollFrame.picked = nil, false
  rollFrame:Show()
  UI.RefreshRoll()
end

---------------------------------------------------------------------------------------------
-- Jet (raider)

local popup

local function createPopup()
  local f = Window("BigoutsNaddonRollPopup", "Jet de butin", 330, 132)
  if not (S.db and S.db.positions and S.db.positions.BigoutsNaddonRollPopup) then
    f:ClearAllPoints()
    f:SetPoint("TOP", UIParent, "TOP", 0, -140)
  end
  f.item = ItemCell(f, 26)
  f.item:SetPoint("TOPLEFT", 14, -36)
  f.item:SetPoint("RIGHT", -14, 0)
  f.info = Text(f)
  f.info:SetPoint("TOPLEFT", f.item, "BOTTOMLEFT", 0, -6)
  f.info:SetPoint("RIGHT", -14, 0)
  f.need = Button(f, "Besoin", 90, function() ns.Raider.Roll("high") end)
  f.greed = Button(f, "Second", 90, function() ns.Raider.Roll("off") end)
  f.pass = Button(f, "Passer", 90, function() ns.Raider.Pass() end)
  f.need:SetPoint("BOTTOMLEFT", 14, 12)
  f.greed:SetPoint("LEFT", f.need, "RIGHT", 6, 0)
  f.pass:SetPoint("LEFT", f.greed, "RIGHT", 6, 0)
  f:SetScript("OnUpdate", function(self, elapsed)
    self.tick = (self.tick or 0) + elapsed
    if self.tick < 0.25 then return end
    self.tick = 0
    local entry = ns.Raider.active
    if not entry then
      self:Hide()
      return
    end
    local left = math.ceil((entry.startedAt + entry.seconds) - GetTime())
    if left < -2 then
      self:Hide()
      return
    end
    self.title:SetText(string.format("Jet de butin · %d s", math.max(0, left)))
  end)
  return f
end

function UI.ShowRollPopup(entry)
  popup = popup or createPopup()
  local info = U.ItemInfo(entry.itemString)
  popup.item:SetItem({ link = info.link, string = entry.itemString, icon = info.icon, name = info.name, id = info.id })
  if not info.link and Item and Item.CreateFromItemID and info.id then
    local item = Item:CreateFromItemID(info.id)
    item:ContinueOnItemLoad(function()
      if ns.Raider.active == entry then
        local loaded = U.ItemInfo(entry.itemString)
        popup.item:SetItem({ link = loaded.link, string = entry.itemString, icon = loaded.icon, name = loaded.name, id = loaded.id })
      end
    end)
  end
  local who = table.concat(entry.names, ", ")
  popup.need:Hide()
  popup.greed:Hide()
  popup.pass:Show()
  popup.pass:SetText("Passer")
  if entry.mode == "open" then
    popup.info:SetText(string.format("Besoin = /roll %d · Second = /roll %d", entry.high, entry.offHigh))
    popup.need:SetText("Besoin")
    popup.need:Show()
    if entry.offHigh > 0 then popup.greed:Show() end
  elseif entry.allowed then
    popup.info:SetText((entry.mode == "tie" and "Égalité entre " or colored(GOLD, "Réservé par ")) .. who)
    popup.need:SetText(string.format("/roll %d", entry.high))
    popup.need:Show()
  else
    popup.info:SetText((entry.mode == "tie" and "Égalité entre " or colored(GOLD, "Réservé par ")) .. who .. " : pas pour toi.")
    popup.pass:SetText("Fermer")
  end
  popup:Show()
  if PlaySound and SOUNDKIT and SOUNDKIT.IG_MAINMENU_OPEN then pcall(PlaySound, SOUNDKIT.IG_MAINMENU_OPEN) end
end

function UI.HideRollPopup()
  if popup then popup:Hide() end
end

---------------------------------------------------------------------------------------------
-- Réservations (softres.it)

local softres

local function buildSrRow(parent)
  local row = CreateFrame("Frame", nil, parent)
  row.item = ItemCell(row)
  row.item:SetPoint("LEFT", 2, 0)
  row.item:SetWidth(230)
  row.who = Text(row)
  row.who:SetPoint("LEFT", row.item, "RIGHT", 6, 0)
  row.who:SetPoint("RIGHT", -2, 0)
  return row
end

local function fillSrRow(row, group)
  row.item:SetItem({ id = group.item, string = "item:" .. group.item, name = group.name })
  local parts = {}
  for _, entry in ipairs(group.entries) do
    parts[#parts + 1] = U.ColoredName(entry.player, entry.class) .. ((entry.count or 1) > 1 and (" x" .. entry.count) or "")
      .. ((entry.plus or 0) > 0 and (" +" .. entry.plus) or "")
  end
  row.who:SetText(table.concat(parts, ", "))
end

local function createSoftRes()
  local f = Window("BigoutsNaddonSoftResFrame", "Réservations (softres.it)", 560, 470)
  f.help = Text(f, "GameFontHighlightSmall",
    "Sur softres.it : ton raid → Export → copie l'export Gargul (ou le CSV), puis colle-le ici (Ctrl+V).")
  f.help:SetPoint("TOPLEFT", f.title, "BOTTOMLEFT", 0, -6)
  f.help:SetPoint("RIGHT", -14, 0)

  local scroll = CreateFrame("ScrollFrame", nil, f, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", 16, -56)
  scroll:SetSize(500, 70)
  local box = CreateFrame("EditBox", nil, scroll)
  box:SetMultiLine(true)
  box:SetAutoFocus(false)
  box:SetMaxLetters(0)
  box:SetFontObject(ChatFontNormal or GameFontHighlightSmall)
  box:SetWidth(490)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  scroll:SetScrollChild(box)
  local border = CreateFrame("Frame", nil, f, BackdropTemplateMixin and "BackdropTemplate" or nil)
  border:SetPoint("TOPLEFT", scroll, -6, 6)
  border:SetPoint("BOTTOMRIGHT", scroll, 26, -6)
  if border.SetBackdrop then
    border:SetBackdrop({ edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border", edgeSize = 12 })
    border:SetBackdropBorderColor(0.5, 0.45, 0.35, 1)
  end
  f.box = box

  f.import = Button(f, "Importer", 100, function()
    local ok, message = ns.SoftRes.Import(box:GetText())
    if ok then
      box:SetText("")
      box:ClearFocus()
    end
    U.Print(ok and message or ("|cffff6060" .. message .. "|r"))
    UI.RefreshSoftRes()
  end)
  f.import:SetPoint("TOPLEFT", scroll, "BOTTOMLEFT", -2, -12)
  f.check = Button(f, "Vérifier le raid", 120, function() ns.SoftRes.CheckGroup() end,
    "Dans le chat : qui n'a rien réservé, et les réservataires absents")
  f.check:SetPoint("LEFT", f.import, "RIGHT", 6, 0)
  f.clear = Button(f, "Effacer", 90, function()
    confirm("Effacer toutes les réservations importées ?", function()
      ns.SoftRes.Clear()
      UI.RefreshSoftRes()
    end)
  end)
  f.clear:SetPoint("LEFT", f.check, "RIGHT", 6, 0)
  f.status = Text(f)
  f.status:SetPoint("TOPLEFT", f.import, "BOTTOMLEFT", 2, -8)
  f.status:SetPoint("RIGHT", -14, 0)

  local area = CreateFrame("Frame", nil, f)
  area:SetPoint("TOPLEFT", 12, -196)
  area:SetPoint("BOTTOMRIGHT", -32, 14)
  f.list = List(area, 22, buildSrRow, fillSrRow)
  f.list.scroll:SetAllPoints(area)
  return f
end

function UI.RefreshSoftRes()
  if not (softres and softres:IsShown()) then return end
  softres.status:SetText(ns.SoftRes.Summary())
  softres.list:SetData(ns.SoftRes.ByItem(), "Aucune réservation importée.")
end

function UI.ShowSoftRes()
  softres = softres or createSoftRes()
  softres:Show()
  UI.RefreshSoftRes()
end

---------------------------------------------------------------------------------------------
-- Export

local export

local function createExport()
  local f = Window("BigoutsNaddonLootExportFrame", "Exporter vers le site", 470, 150)
  f.prev = Button(f, "<", 26, function() UI.ShowExport(f.index - 1) end)
  f.prev:SetPoint("TOPLEFT", 14, -38)
  f.next = Button(f, ">", 26, function() UI.ShowExport(f.index + 1) end)
  f.next:SetPoint("LEFT", f.prev, "RIGHT", 4, 0)
  f.what = Text(f)
  f.what:SetPoint("LEFT", f.next, "RIGHT", 8, 0)
  f.what:SetPoint("RIGHT", -14, 0)
  local box = CreateFrame("EditBox", nil, f, "InputBoxTemplate")
  box:SetPoint("TOPLEFT", 22, -70)
  box:SetPoint("TOPRIGHT", -18, -70)
  box:SetHeight(22)
  box:SetAutoFocus(false)
  box:SetMaxLetters(0)
  box:SetScript("OnEditFocusGained", function(self) self:HighlightText() end)
  box:SetScript("OnMouseUp", function(self) self:HighlightText() end)
  box:SetScript("OnEscapePressed", function() f:Hide() end)
  box:SetScript("OnTextChanged", function(self, userInput)
    if userInput then
      self:SetText(f.code or "")
      self:HighlightText()
    end
  end)
  f.box = box
  f:SetScript("OnHide", function() box:ClearFocus() end)
  f.hint = Text(f, "GameFontNormalSmall", "Ctrl+C, puis sur le site : le raid → onglet Butin → Importer depuis l'add-on.")
  f.hint:SetPoint("TOPLEFT", box, "BOTTOMLEFT", -6, -10)
  f.hint:SetPoint("RIGHT", -14, 0)
  return f
end

--- index: position in the saved sessions (default: the current, else the latest).
function UI.ShowExport(index)
  local sessions = S.Sessions()
  if #sessions == 0 then
    U.Print("rien à exporter : aucune séance de butin enregistrée.")
    return
  end
  if not index then
    index = #sessions
    for i, session in ipairs(sessions) do
      if session.id == S.db.current then index = i end
    end
  end
  index = math.max(1, math.min(#sessions, index))
  export = export or createExport()
  local session = sessions[index]
  export.index = index
  export.code = ns.Export.Code(session)
  export.what:SetText(string.format("%s |cff808080(%d/%d)|r", S.Describe(session), index, #sessions))
  export.prev:SetEnabled(index > 1)
  export.next:SetEnabled(index < #sessions)
  export.box:SetText(export.code)
  export.box:SetCursorPosition(0)
  export:Show()
  export.box:SetFocus()
  export.box:HighlightText()
end

---------------------------------------------------------------------------------------------
-- Réglages

local settingsFrame

local function createSettings()
  local f = Window("BigoutsNaddonLootSettingsFrame", "Réglages du butin", 400, 380)
  local y = -42
  local function checkbox(key, label)
    local cb = CreateFrame("CheckButton", nil, f, "UICheckButtonTemplate")
    cb:SetSize(24, 24)
    cb:SetPoint("TOPLEFT", 14, y)
    local text = Text(f, "GameFontHighlight", label)
    text:SetPoint("LEFT", cb, "RIGHT", 4, 0)
    cb:SetScript("OnShow", function(self) self:SetChecked(S.settings[key] and true or false) end)
    cb:SetScript("OnClick", function(self) S.settings[key] = self:GetChecked() and true or false end)
    y = y - 28
  end
  local function number(key, label, min, max)
    local box = CreateFrame("EditBox", nil, f, "InputBoxTemplate")
    box:SetSize(44, 20)
    box:SetPoint("TOPLEFT", 22, y)
    box:SetAutoFocus(false)
    box:SetNumeric(true)
    box:SetMaxLetters(3)
    local text = Text(f, "GameFontHighlight", label)
    text:SetPoint("LEFT", box, "RIGHT", 8, 0)
    local function save(self)
      local v = tonumber(self:GetText())
      if v then S.settings[key] = math.max(min, math.min(max, v)) end
      self:SetText(tostring(S.settings[key]))
      self:ClearFocus()
    end
    box:SetScript("OnShow", function(self) self:SetText(tostring(S.settings[key])) end)
    box:SetScript("OnEnterPressed", save)
    box:SetScript("OnEditFocusLost", save)
    box:SetScript("OnEscapePressed", function(self)
      self:SetText(tostring(S.settings[key]))
      self:ClearFocus()
    end)
    y = y - 28
  end
  number("rollSeconds", "secondes pour lancer les dés", 5, 120)
  number("countdown", "secondes avant la fin pour le rappel (0 : aucun)", 0, 30)
  number("msMax", "dé de Besoin (/roll 100)", 2, 1000)
  number("osMax", "dé de Second (/roll 99)", 2, 1000)
  number("minQuality", "qualité minimale listée (2 vert, 3 bleu, 4 violet)", 0, 5)
  checkbox("raidWarning", "Annoncer les jets en avertissement raid")
  checkbox("plusOnePriority", "Besoin : priorité à qui a eu le moins d'objets ce soir (+1)")
  checkbox("autoTrade", "Mettre les objets dus dans la fenêtre d'échange")
  checkbox("autoOpen", "Ouvrir la fenêtre au butin d'un boss (corps ouvert ou objet reçu)")
  checkbox("altClick", "Alt+clic sur un objet prépare son jet")
  checkbox("popup", "Fenêtre Besoin / Second / Passer quand un jet commence")
  return f
end

function UI.ShowSettings()
  settingsFrame = settingsFrame or createSettings()
  settingsFrame:Hide()
  settingsFrame:Show()
end

---------------------------------------------------------------------------------------------
-- Refresh on data changes

S.Listen("awards", function()
  UI.RefreshMaster()
  UI.RefreshRoll()
end)
S.Listen("session", UI.RefreshMaster)
S.Listen("roll", function()
  UI.RefreshRoll()
  UI.RefreshMaster()
end)
S.Listen("softres", function()
  UI.RefreshSoftRes()
  UI.RefreshMaster()
  UI.RefreshRoll()
end)

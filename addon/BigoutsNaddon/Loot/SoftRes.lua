-- BigoutsNaddon, loot module: soft reserves imported from softres.it.
--
-- Accepted, pasted as is:
--   * the "Gargul" export of softres.it: standard base64 of zlib-compressed JSON
--     { metadata = { id, ... }, softreserves = [{ name, class, note, plusOnes, items = [{ id, note, order }] }],
--       hardreserves = [{ id, for, note }] } (an item reserved twice is listed twice);
--   * the same JSON, plain or base64 without compression;
--   * the CSV export, with a header line naming its columns: "Item Name, Item ID, From, Raider Name,
--     Raider Class, Raider Spec, Raider Note, Extra Reserves, Date" today, "ItemId, Name, Class,
--     Note, Plus" before the 2026 rewrite of the site.
-- One list at a time (the raid of the night); a new import replaces it. Names are matched to the
-- group with U.FindMember: "Firstname Surname", or a first name alone when one member has it.

local _, ns = ...
local U, S = ns.Util, ns.Store

local SR = {}
ns.SoftRes = SR

local CLASSES = {
  WARRIOR = true, PALADIN = true, HUNTER = true, ROGUE = true, PRIEST = true, SHAMAN = true,
  MAGE = true, WARLOCK = true, DRUID = true, DEATHKNIGHT = true, MONK = true, DEMONHUNTER = true, EVOKER = true,
}
local CLASS_FR = {
  GUERRIER = "WARRIOR", CHASSEUR = "HUNTER", VOLEUR = "ROGUE", PRETRE = "PRIEST", ["PRÊTRE"] = "PRIEST",
  CHAMAN = "SHAMAN", DEMONISTE = "WARLOCK", ["DÉMONISTE"] = "WARLOCK", DRUIDE = "DRUID",
}

local byItem = {} -- item id -> list of entries (rebuilt from the saved list)

local function classToken(value)
  if type(value) ~= "string" then return "" end
  local token = value:upper():gsub("[%s_%-]", "")
  if CLASSES[token] then return token end
  return CLASS_FR[token] or ""
end

-- One line per player and item; count > 1 when the player reserved the item several times.
local function rebuild()
  byItem = {}
  local data = S.db and S.db.softres
  for _, entry in ipairs(data and data.entries or {}) do
    local list = byItem[entry.item] or {}
    byItem[entry.item] = list
    local same
    for _, other in ipairs(list) do
      if U.SameName(other.player, entry.player) then same = other end
    end
    if same then
      same.count = same.count + 1
    else
      list[#list + 1] = { item = entry.item, player = entry.player, class = entry.class, plus = entry.plus, note = entry.note, count = 1 }
    end
  end
  for _, list in pairs(byItem) do
    table.sort(list, function(a, b)
      if (a.plus or 0) ~= (b.plus or 0) then return (a.plus or 0) > (b.plus or 0) end
      return a.player < b.player
    end)
  end
end

function SR.Init()
  rebuild()
end

--- The reserves of an item: { player, class, plus, note, count } (an empty list when none).
function SR.For(itemId)
  return byItem[tonumber(itemId) or -1] or {}
end

--- The hard reserve of an item ({ item, player, note }), or nil.
function SR.Hard(itemId)
  local data = S.db and S.db.softres
  for _, entry in ipairs(data and data.hard or {}) do
    if entry.item == tonumber(itemId) then return entry end
  end
end

function SR.Clear()
  S.db.softres = nil
  rebuild()
  S.Notify("softres")
end

--- Reserves grouped by item, for the window: { item, name, entries }.
function SR.ByItem()
  local out = {}
  for item, entries in pairs(byItem) do
    local info = U.ItemInfo(item)
    out[#out + 1] = { item = item, name = info.name or ("objet " .. item), entries = entries }
  end
  table.sort(out, function(a, b) return a.name < b.name end)
  return out
end

--- The saved list as exported to the website.
function SR.Snapshot()
  local out = U.Array({})
  local data = S.db and S.db.softres
  for _, entry in ipairs(data and data.entries or {}) do
    out[#out + 1] = { item = entry.item, player = entry.player, class = entry.class or "", plus = entry.plus or 0, note = entry.note or "" }
  end
  return out
end

function SR.Summary()
  local data = S.db and S.db.softres
  if not data or #data.entries == 0 then return "Aucune réservation importée." end
  local players = {}
  for _, entry in ipairs(data.entries) do players[entry.player:lower()] = true end
  local text = string.format("%s de %s", U.Plural(#data.entries, "réservation"), U.Plural(U.Count(players), "joueur"))
  if data.hard and #data.hard > 0 then text = text .. ", " .. U.Plural(#data.hard, "objet") .. " en HR" end
  if data.raidId and data.raidId ~= "" then text = text .. " · softres.it/raid/" .. data.raidId end
  return text .. " · importé " .. U.Clock(data.importedAt)
end

---------------------------------------------------------------------------------------------
-- Parsing

local function number(value)
  local n = tonumber(value)
  if not n then return nil end
  return math.floor(n)
end

local function addEntry(list, item, player, class, plus, note)
  item = number(item)
  player = U.PlayerKey(player)
  if not item or item <= 0 or not player then return end
  list[#list + 1] = { item = item, player = player, class = classToken(class), plus = math.max(0, number(plus) or 0), note = type(note) == "string" and note or "" }
end

-- softres.it JSON (decoded): softreserves / hardreserves, field names tolerated in a few spellings.
local function fromJson(data)
  if type(data) ~= "table" then return nil, "format inconnu" end
  local reserves = data.softreserves or data.softReserves or data.reserves
  if type(reserves) ~= "table" then return nil, "pas de liste de réservations (softreserves)" end
  local entries, hard = {}, {}
  for _, person in ipairs(reserves) do
    if type(person) == "table" then
      local name = person.name or person.character or person.player
      local plus = person.plus or person.plusOnes or person.sr_plus or person.srPlus
      local items = person.items or person.itemIds or person.item
      if type(items) ~= "table" then items = { items } end
      for _, item in ipairs(items) do
        if type(item) == "table" then
          addEntry(entries, item.id or item.itemId or item.item_id, name, person.class, item.sr_plus or item.plus or plus, person.note)
        else
          addEntry(entries, item, name, person.class, plus, person.note)
        end
      end
    end
  end
  for _, entry in ipairs(type(data.hardreserves) == "table" and data.hardreserves or {}) do
    if type(entry) == "table" then
      local item = number(entry.id or entry.itemId)
      if item and item > 0 then
        hard[#hard + 1] = { item = item, player = U.Trim(entry["for"] or entry.reservedFor or ""), note = type(entry.note) == "string" and entry.note or "" }
      end
    end
  end
  local meta = type(data.metadata) == "table" and data.metadata or {}
  return { entries = entries, hard = hard, raidId = type(meta.id) == "string" and meta.id or "", instance = meta.instance }
end

local function csvFields(line)
  local fields, pos = {}, 1
  while pos <= #line + 1 do
    local c = line:sub(pos, pos)
    if c == '"' then
      local value, i = {}, pos + 1
      while true do
        local q = line:find('"', i, true)
        if not q then
          value[#value + 1] = line:sub(i)
          pos = #line + 2
          break
        end
        value[#value + 1] = line:sub(i, q - 1)
        if line:sub(q + 1, q + 1) == '"' then
          value[#value + 1] = '"'
          i = q + 2
        else
          pos = q + 2
          break
        end
      end
      fields[#fields + 1] = table.concat(value)
    else
      local comma = line:find(",", pos, true) or (#line + 1)
      fields[#fields + 1] = line:sub(pos, comma - 1)
      pos = comma + 1
    end
  end
  return fields
end

local function fromCsv(text)
  local lines = {}
  for line in (text .. "\n"):gmatch("([^\r\n]*)\r?\n") do
    if U.Trim(line) ~= "" then lines[#lines + 1] = line end
  end
  if #lines < 1 then return nil, "CSV vide" end
  local columns = {}
  for i, name in ipairs(csvFields(lines[1])) do
    columns[(U.Trim(name):lower():gsub("[%s_\"]", ""))] = i
  end
  local itemCol = columns.itemid or columns.id
  local nameCol = columns.raidername or columns.name or columns.character or columns.player
  if not (itemCol and nameCol) then return nil, "colonnes « Item ID » et « Raider Name » introuvables dans le CSV" end
  local classCol = columns.raiderclass or columns.class
  local noteCol = columns.raidernote or columns.note
  local entries = {}
  for i = 2, #lines do
    local f = csvFields(lines[i])
    addEntry(entries, f[itemCol], f[nameCol], classCol and f[classCol], columns.plus and f[columns.plus], noteCol and f[noteCol])
  end
  return { entries = entries, hard = {} }
end

--- Reads a pasted export. Returns the parsed list ({ entries, hard, raidId }) and its source name,
--- or nil and a French reason.
function SR.Parse(text)
  text = U.Trim(text)
  if text == "" then return nil, "rien à importer : colle l'export de softres.it." end
  local first = text:sub(1, 1)
  if first == "{" then
    local data, err = U.JsonDecode(text)
    if not data then return nil, "JSON illisible : " .. err end
    local list, why = fromJson(data)
    return list, list and "json" or why
  end
  if text:find(",", 1, true) and text:find("\n", 1, true) and text:lower():find("item", 1, true) then
    local list, why = fromCsv(text)
    return list, list and "csv" or why
  end
  local raw = U.Base64Decode(text)
  if not raw or raw == "" then return nil, "export illisible : colle l'export « Gargul » ou le CSV de softres.it." end
  local json = raw
  if raw:sub(1, 1) ~= "{" then
    local inflated, why = ns.Inflate.Any(raw)
    if not inflated then return nil, "export illisible (décompression : " .. tostring(why) .. ")." end
    json = inflated
  end
  local data, err = U.JsonDecode(json)
  if not data then return nil, "export illisible (JSON : " .. err .. ")." end
  local list, why = fromJson(data)
  return list, list and "gargul" or why
end

function SR.Import(text)
  local list, source = SR.Parse(text)
  if not list then return false, source end
  if #list.entries == 0 and #list.hard == 0 then return false, "l'export ne contient aucune réservation." end
  S.db.softres = {
    importedAt = U.Now(),
    source = source,
    raidId = list.raidId or "",
    entries = list.entries,
    hard = list.hard,
  }
  rebuild()
  local current = S.Current()
  if current and U.Now() - (current.lastAt or 0) < 6 * 3600 then current.reserves = SR.Snapshot() end
  S.Notify("softres")
  return true, "réservations importées : " .. SR.Summary()
end

--- Prints who in the group has no reserve, and the reservers who are not in the group.
function SR.CheckGroup()
  local data = S.db and S.db.softres
  if not data or #data.entries == 0 then
    U.Print("aucune réservation importée.")
    return
  end
  local byId, members = U.Roster()
  local reserved, absent = {}, {}
  for _, entry in ipairs(data.entries) do
    local member = U.FindMember(entry.player, byId)
    if member then
      reserved[member.key:lower()] = true
    else
      absent[entry.player] = true
    end
  end
  local missing = {}
  for _, member in ipairs(members) do
    if not reserved[member.key:lower()] then missing[#missing + 1] = U.ColoredName(member.key, member.class) end
  end
  local away = {}
  for name in pairs(absent) do away[#away + 1] = name end
  table.sort(away)
  U.Print(#missing == 0 and "tout le groupe a réservé." or ("sans réservation : " .. table.concat(missing, ", ")))
  if #away > 0 then U.Print("réservataires absents du groupe : " .. table.concat(away, ", ")) end
end

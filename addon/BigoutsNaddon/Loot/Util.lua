-- BigoutsNaddon, loot module: shared helpers (names, items, JSON, base64, message patterns).
--
-- WoW: Forever names a character "Firstname Surname" (no realm); chat and links also carry the
-- form "Firstname-Surname". U.PlayerKey folds both into "Firstname Surname", the key used
-- everywhere in the loot module, in its saved data and in the export read by the website.

local _, ns = ...

local U = {}
ns.Util = U

U.VERSION = "2.1.0"
U.TAG = "|cffd8a83cBigoutsNaddon|r"

-- JSON null, for the export's nullable fields (a Lua nil would drop the key).
U.NULL = setmetatable({}, { __tostring = function() return "null" end })

---------------------------------------------------------------------------------------------
-- Game values

-- Some clients hand out "secret" values in restricted contexts (boss encounters): treat them
-- as missing.
function U.Readable(value)
  if value == nil then return nil end
  if type(issecretvalue) == "function" and issecretvalue(value) then return nil end
  return value
end

function U.Now()
  return (GetServerTime and GetServerTime()) or time()
end

function U.Print(message)
  print(U.TAG .. " : " .. tostring(message))
end

---------------------------------------------------------------------------------------------
-- Player names

--- "Firstname Surname" for a name in any of its forms, or nil when it is missing or unreadable:
--- ends trimmed, runs of spaces folded, the link form "Firstname-Surname" turned into the
--- spaced one.
function U.PlayerKey(name)
  name = U.Readable(name)
  if type(name) ~= "string" then return nil end
  name = name:gsub("%s+", " "):gsub("^ ", ""):gsub(" $", "")
  if name == "" then return nil end
  if not name:find(" ", 1, true) then
    local first, surname = name:match("^([^%-]+)%-([^%-]+)$")
    if first then return first .. " " .. surname end
  end
  return name
end

--- Lower-cased key, for comparisons and table keys.
function U.NameId(name)
  local key = U.PlayerKey(name)
  return key and key:lower() or nil
end

function U.SameName(a, b)
  local x, y = U.NameId(a), U.NameId(b)
  return x ~= nil and x == y
end

--- First name alone, for short labels.
function U.FirstName(name)
  local key = U.PlayerKey(name)
  return key and (key:match("^(%S+)") or key) or "?"
end

--- The unit's "Firstname Surname". On Forever the second return of UnitNameUnmodified (and of
--- UnitName) is the surname.
function U.UnitKey(unit)
  local first, surname
  if UnitNameUnmodified then first, surname = UnitNameUnmodified(unit) end
  first, surname = U.Readable(first), U.Readable(surname)
  if type(first) ~= "string" or first == "" or first == UNKNOWNOBJECT then
    first, surname = UnitName(unit)
    first, surname = U.Readable(first), U.Readable(surname)
  end
  if type(first) ~= "string" or first == "" or first == UNKNOWNOBJECT then return nil end
  if type(surname) == "string" and surname ~= "" then return U.PlayerKey(first .. " " .. surname) end
  return U.PlayerKey(first)
end

function U.MyName()
  return U.UnitKey("player") or "?"
end

function U.IsMe(name)
  return U.SameName(name, U.MyName())
end

---------------------------------------------------------------------------------------------
-- Group

--- The group's members: a table keyed by NameId and a list, each member
--- { key = "Firstname Surname", unit, class = "PRIEST", rank = 0 member / 1 assistant / 2 leader }.
--- Solo, the player alone (so everything can be tried out of a group).
function U.Roster()
  local byId, list = {}, {}
  local function add(unit, rank)
    local key = U.UnitKey(unit)
    if not key or byId[key:lower()] then return end
    local _, class = UnitClass(unit)
    local member = { key = key, unit = unit, class = U.Readable(class) or "", rank = rank or 0 }
    byId[key:lower()] = member
    list[#list + 1] = member
  end
  if IsInRaid and IsInRaid() then
    for i = 1, (GetNumGroupMembers() or 0) do
      local _, rank = GetRaidRosterInfo(i)
      add("raid" .. i, tonumber(U.Readable(rank)) or 0)
    end
  elseif IsInGroup and IsInGroup() then
    add("player", UnitIsGroupLeader("player") and 2 or 0)
    for i = 1, (GetNumSubgroupMembers and GetNumSubgroupMembers() or 0) do
      add("party" .. i, UnitIsGroupLeader("party" .. i) and 2 or 0)
    end
  else
    add("player", 2)
  end
  table.sort(list, function(a, b) return a.key < b.key end)
  return byId, list
end

--- The member a name designates: the exact name, or a bare first name shared by one member only.
function U.FindMember(name, byId)
  local id = U.NameId(name)
  if not id then return nil end
  if byId[id] then return byId[id] end
  if id:find(" ", 1, true) then return nil end
  local found
  for _, member in pairs(byId) do
    local first = member.key:match("^(%S+)")
    if first and first:lower() == id then
      if found then return nil end
      found = member
    end
  end
  return found
end

function U.IsGrouped()
  return (IsInGroup and IsInGroup()) and true or false
end

--- The master looter's name when the loot method is master loot, else nil.
function U.MasterLooterKey()
  local get = (C_PartyInfo and C_PartyInfo.GetLootMethod) or GetLootMethod
  if not get then return nil end
  local ok, method, partyIndex, raidIndex = pcall(get)
  if not ok then return nil end
  method = U.Readable(method)
  partyIndex, raidIndex = tonumber(U.Readable(partyIndex)), tonumber(U.Readable(raidIndex))
  if not (method == 2 or method == "master") then return nil end
  local unit = raidIndex and ("raid" .. raidIndex) or (partyIndex == 0 and "player")
    or (partyIndex and ("party" .. partyIndex)) or nil
  return unit and U.UnitKey(unit) or nil
end

function U.IsMasterLooter()
  return U.IsMe(U.MasterLooterKey())
end

--- A player name as chat messages print it: plain, colored, or a player link.
function U.PlainName(text)
  text = U.Readable(text)
  if type(text) ~= "string" then return nil end
  local target = text:match("|Hplayer:([^:|]+)")
  if target then return target end
  return (text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("[%[%]]", ""))
end

function U.CanLead()
  if not U.IsGrouped() then return true end
  return (UnitIsGroupLeader("player") or (IsInRaid() and UnitIsGroupAssistant("player"))) and true or false
end

---------------------------------------------------------------------------------------------
-- Classes

function U.ClassColorCode(class)
  if type(class) ~= "string" or class == "" then return "ffffffff" end
  if C_ClassColor and C_ClassColor.GetClassColor then
    local color = C_ClassColor.GetClassColor(class)
    if color and color.GenerateHexColor then return color:GenerateHexColor() end
  end
  local color = RAID_CLASS_COLORS and RAID_CLASS_COLORS[class]
  return color and color.colorStr or "ffffffff"
end

function U.ColoredName(name, class)
  return "|c" .. U.ClassColorCode(class) .. tostring(name or "?") .. "|r"
end

---------------------------------------------------------------------------------------------
-- Items

function U.ItemId(item)
  if type(item) == "number" then return item end
  if type(item) ~= "string" then return nil end
  return tonumber(item:match("item:(%d+)"))
end

--- The "item:..." part of a link (id, enchant, bonus ids), or the string itself when it is one.
function U.ItemString(item)
  if type(item) == "number" then return "item:" .. item end
  if type(item) ~= "string" then return nil end
  return item:match("item:[%-%d:]*")
end

--- The first item link in a text, or nil.
function U.FirstItemLink(text)
  if type(text) ~= "string" then return nil end
  return text:match("|c[^|]*|Hitem:[^|]*|h.-|h|r") or text:match("|Hitem:[^|]*|h.-|h")
end

--- What the client knows of an item (a link, an item string or an id). Fields may be missing
--- while the client has not cached the item yet.
function U.ItemInfo(item)
  local info = { id = U.ItemId(item), string = U.ItemString(item) }
  if not info.id then return info end
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if get then
    local ok, name, link, quality, level, _, _, _, _, _, icon = pcall(get, type(item) == "string" and item or info.id)
    if ok then
      info.name, info.link, info.quality, info.ilvl, info.icon = name, link, quality, level, icon
    end
  end
  if type(item) == "string" and item:find("|Hitem:", 1, true) then info.link = item end
  if not info.icon then
    local instant = (C_Item and C_Item.GetItemInfoInstant) or GetItemInfoInstant
    if instant then
      local ok, _, _, _, _, icon = pcall(instant, info.id)
      if ok then info.icon = icon end
    end
  end
  if info.link and C_Item and C_Item.GetDetailedItemLevelInfo then
    local ok, level = pcall(C_Item.GetDetailedItemLevelInfo, info.link)
    if ok and tonumber(level) then info.ilvl = tonumber(level) end
  end
  if not info.name and info.link then info.name = info.link:match("|h%[(.-)%]|h") end
  return info
end

--- A clickable link when the client has one, else the item's name or id.
function U.ItemLabel(item)
  if type(item) == "table" then
    return item.link or item.name or ("objet " .. tostring(item.id or "?"))
  end
  local info = U.ItemInfo(item)
  return info.link or info.name or ("objet " .. tostring(info.id or "?"))
end

---------------------------------------------------------------------------------------------
-- Game message formats (RANDOM_ROLL_RESULT, LOOT_ITEM_SELF...) turned into Lua patterns

local compiled = {}

--- Pattern for a printf-style game string: %s → (.-), %d → number, positional %2$s handled.
--- Returns the pattern and, for each capture, the argument number it holds.
function U.FormatToPattern(fmt)
  local parts, order, n, i = {}, {}, 0, 1
  while i <= #fmt do
    local pos, conv, nexti = fmt:match("^%%(%d*)%$?([sd])()", i)
    if conv then
      n = n + 1
      order[n] = tonumber(pos) or n
      parts[#parts + 1] = conv == "d" and "(%-?%d+)" or "(.-)"
      i = nexti
    elseif fmt:sub(i, i + 1) == "%%" then
      parts[#parts + 1] = "%%"
      i = i + 2
    else
      local c = fmt:sub(i, i)
      parts[#parts + 1] = c:find("[%^%$%(%)%.%[%]%*%+%-%?%%]") and ("%" .. c) or c
      i = i + 1
    end
  end
  return "^" .. table.concat(parts) .. "$", order
end

--- The arguments of a game string found in a message, in argument order, or nil.
function U.MatchFormat(text, fmt)
  if type(text) ~= "string" or type(fmt) ~= "string" or fmt == "" then return nil end
  local entry = compiled[fmt]
  if not entry then
    local pattern, order = U.FormatToPattern(fmt)
    entry = { pattern = pattern, order = order }
    compiled[fmt] = entry
  end
  local caps = { text:match(entry.pattern) }
  if #caps == 0 then return nil end
  local args = {}
  for k, arg in ipairs(entry.order) do args[arg] = caps[k] end
  return args
end

---------------------------------------------------------------------------------------------
-- JSON

local ARRAY = { __jsonArray = true }

--- Marks a table as a JSON array (an empty table would otherwise be written as {}).
function U.Array(t) return setmetatable(t or {}, ARRAY) end

local function jsonString(value)
  local escaped = tostring(value):gsub('[%c"\\]', function(c)
    if c == '"' then return '\\"' end
    if c == "\\" then return "\\\\" end
    if c == "\n" then return "\\n" end
    if c == "\t" then return "\\t" end
    return string.format("\\u%04x", c:byte())
  end)
  return '"' .. escaped .. '"'
end

local function jsonNumber(n)
  if n ~= n or n == math.huge or n == -math.huge then return "0" end
  if n == math.floor(n) and math.abs(n) < 2 ^ 53 then return string.format("%d", n) end
  return string.format("%.14g", n)
end

local function encode(value, out)
  local kind = type(value)
  if value == nil or value == U.NULL then
    out[#out + 1] = "null"
  elseif kind == "boolean" then
    out[#out + 1] = value and "true" or "false"
  elseif kind == "number" then
    out[#out + 1] = jsonNumber(value)
  elseif kind == "string" then
    out[#out + 1] = jsonString(value)
  elseif kind == "table" then
    if getmetatable(value) == ARRAY or (#value > 0 and next(value, #value) == nil) then
      out[#out + 1] = "["
      for i = 1, #value do
        if i > 1 then out[#out + 1] = "," end
        encode(value[i], out)
      end
      out[#out + 1] = "]"
    else
      local keys = {}
      for k in pairs(value) do keys[#keys + 1] = tostring(k) end
      table.sort(keys)
      out[#out + 1] = "{"
      for i, k in ipairs(keys) do
        if i > 1 then out[#out + 1] = "," end
        out[#out + 1] = jsonString(k)
        out[#out + 1] = ":"
        local v = value[k]
        if v == nil then v = value[tonumber(k)] end
        encode(v, out)
      end
      out[#out + 1] = "}"
    end
  else
    out[#out + 1] = "null"
  end
end

function U.JsonEncode(value)
  local out = {}
  encode(value, out)
  return table.concat(out)
end

local function utf8char(code)
  if code < 0x80 then return string.char(code) end
  if code < 0x800 then return string.char(0xC0 + math.floor(code / 64), 0x80 + code % 64) end
  if code < 0x10000 then
    return string.char(0xE0 + math.floor(code / 4096), 0x80 + math.floor(code / 64) % 64, 0x80 + code % 64)
  end
  return string.char(0xF0 + math.floor(code / 262144), 0x80 + math.floor(code / 4096) % 64,
    0x80 + math.floor(code / 64) % 64, 0x80 + code % 64)
end

--- Decodes JSON text. Returns the value, or nil and an error message. Objects and arrays are
--- plain tables; null is U.NULL inside arrays and a missing key inside objects.
function U.JsonDecode(text)
  if type(text) ~= "string" then return nil, "pas du texte" end
  local pos = 1
  local function fail(what) error({ json = what .. " (caractère " .. pos .. ")" }) end
  local function skip()
    pos = text:find("[^ \t\r\n]", pos) or (#text + 1)
  end
  local value
  local function str()
    pos = pos + 1
    local parts = {}
    while true do
      local stop = text:find('["\\]', pos)
      if not stop then fail("texte non fermé") end
      parts[#parts + 1] = text:sub(pos, stop - 1)
      if text:sub(stop, stop) == '"' then
        pos = stop + 1
        return table.concat(parts)
      end
      local esc = text:sub(stop + 1, stop + 1)
      local simple = ({ b = "\b", f = "\f", n = "\n", r = "\r", t = "\t", ['"'] = '"', ["\\"] = "\\", ["/"] = "/" })[esc]
      if simple then
        parts[#parts + 1] = simple
        pos = stop + 2
      elseif esc == "u" then
        local code = tonumber(text:sub(stop + 2, stop + 5), 16)
        if not code then fail("\\u invalide") end
        pos = stop + 6
        if code >= 0xD800 and code <= 0xDBFF and text:sub(pos, pos + 1) == "\\u" then
          local low = tonumber(text:sub(pos + 2, pos + 5), 16)
          if low and low >= 0xDC00 and low <= 0xDFFF then
            code = 0x10000 + (code - 0xD800) * 0x400 + (low - 0xDC00)
            pos = pos + 6
          end
        end
        parts[#parts + 1] = utf8char(code)
      else
        fail("échappement invalide")
      end
    end
  end
  function value()
    skip()
    local c = text:sub(pos, pos)
    if c == "{" then
      pos = pos + 1
      local obj = {}
      skip()
      if text:sub(pos, pos) == "}" then pos = pos + 1 return obj end
      while true do
        skip()
        if text:sub(pos, pos) ~= '"' then fail("clé attendue") end
        local key = str()
        skip()
        if text:sub(pos, pos) ~= ":" then fail("« : » attendu") end
        pos = pos + 1
        local v = value()
        if v ~= U.NULL then obj[key] = v end
        skip()
        local d = text:sub(pos, pos)
        pos = pos + 1
        if d == "}" then return obj end
        if d ~= "," then fail("« , » ou « } » attendu") end
      end
    elseif c == "[" then
      pos = pos + 1
      local arr = U.Array({})
      skip()
      if text:sub(pos, pos) == "]" then pos = pos + 1 return arr end
      while true do
        arr[#arr + 1] = value()
        skip()
        local d = text:sub(pos, pos)
        pos = pos + 1
        if d == "]" then return arr end
        if d ~= "," then fail("« , » ou « ] » attendu") end
      end
    elseif c == '"' then
      return str()
    elseif text:sub(pos, pos + 3) == "true" then
      pos = pos + 4
      return true
    elseif text:sub(pos, pos + 4) == "false" then
      pos = pos + 5
      return false
    elseif text:sub(pos, pos + 3) == "null" then
      pos = pos + 4
      return U.NULL
    else
      local num = text:match("^-?%d+%.?%d*[eE]?[-+]?%d*", pos)
      if not num or num == "" or num == "-" then fail("valeur inattendue") end
      pos = pos + #num
      return tonumber(num) or fail("nombre invalide")
    end
  end
  local ok, result = pcall(function()
    local v = value()
    skip()
    if pos <= #text then fail("texte en trop") end
    return v
  end)
  if ok then return result end
  if type(result) == "table" and result.json then return nil, result.json end
  return nil, tostring(result)
end

---------------------------------------------------------------------------------------------
-- Base64 (plain arithmetic: no dependency on the bit library)

local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
local DECODE = {}
for i = 1, 64 do
  DECODE[B64:byte(i)] = i - 1
  DECODE[B64URL:byte(i)] = i - 1
end

--- base64url without padding.
function U.Base64UrlEncode(data)
  local out = {}
  for i = 1, #data, 3 do
    local a, b, c = data:byte(i, i + 2)
    local n = a * 65536 + (b or 0) * 256 + (c or 0)
    local chars = 2 + (b and 1 or 0) + (c and 1 or 0)
    for k = 1, chars do
      local index = math.floor(n / 64 ^ (4 - k)) % 64
      out[#out + 1] = B64URL:sub(index + 1, index + 1)
    end
  end
  return table.concat(out)
end

--- Standard or url alphabet, padding optional, whitespace ignored. Nil on a foreign character.
function U.Base64Decode(text)
  if type(text) ~= "string" then return nil end
  text = text:gsub("%s", ""):gsub("=+$", "")
  local out, n, bits = {}, 0, 0
  for i = 1, #text do
    local v = DECODE[text:byte(i)]
    if v == nil then return nil end
    n = n * 64 + v
    bits = bits + 6
    if bits >= 8 then
      bits = bits - 8
      local byte = math.floor(n / 2 ^ bits) % 256
      out[#out + 1] = string.char(byte)
      n = n % 2 ^ bits
    end
  end
  return table.concat(out)
end

---------------------------------------------------------------------------------------------
-- Misc

function U.Trim(text)
  return (tostring(text or ""):gsub("^%s+", ""):gsub("%s+$", ""))
end

--- "21:05", or "09/12 21:05" when not today.
function U.Clock(ts)
  if not ts then return "" end
  if date("%Y-%m-%d", ts) == date("%Y-%m-%d", U.Now()) then return date("%H:%M", ts) end
  return date("%d/%m %H:%M", ts)
end

function U.RandomId(length)
  local chars = "abcdefghijklmnopqrstuvwxyz0123456789"
  local out = {}
  for i = 1, length or 10 do
    local k = math.random(1, #chars)
    out[i] = chars:sub(k, k)
  end
  return table.concat(out)
end

function U.Plural(n, one, many)
  return n .. " " .. (n > 1 and (many or (one .. "s")) or one)
end

function U.Count(t)
  local n = 0
  for _ in pairs(t or {}) do n = n + 1 end
  return n
end

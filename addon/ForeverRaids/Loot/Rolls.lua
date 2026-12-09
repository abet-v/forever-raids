-- Forever Raids, loot module: rolls.
--
-- The master looter puts an item up: the add-on announces it (raid warning when allowed), counts
-- down, reads every /roll from the system messages (RANDOM_ROLL_RESULT, whatever the client's
-- language) and sorts them: soft reserve, then main spec (/roll 100), then off spec (/roll 99),
-- highest first. Only the first roll of each player counts. On an item soft-reserved by players
-- of the group, only they roll. A tie can be rolled again between the tied players. The master
-- looter picks the winner (the first by default); nothing is ever awarded on its own.

local _, ns = ...
local U, S, C = ns.Util, ns.Store, ns.Comm

local R = {}
ns.Rolls = R

local GRACE = 2 -- seconds a late roll still counts after the end (chat lag)
local RANK = { sr = 1, ms = 2, os = 3 }

R.KIND_LABEL = { sr = "Réservation", ms = "Besoin", os = "Second" }

R.current = nil
local ticker

local function changed()
  S.Notify("roll")
end

function R.IsRunning()
  return R.current ~= nil and R.current.state == "running"
end

--- Soft reserves of an item split by presence in the group: { present = {...}, absent = {...} }.
function R.Reservers(itemId)
  local byId = U.Roster()
  local present, absent = {}, {}
  for _, entry in ipairs(ns.SoftRes.For(itemId)) do
    local member = U.FindMember(entry.player, byId)
    if member then
      present[#present + 1] = { key = member.key, class = member.class ~= "" and member.class or entry.class, plus = entry.plus, note = entry.note }
    else
      absent[#absent + 1] = { key = entry.player, class = entry.class, plus = entry.plus, note = entry.note }
    end
  end
  return { present = present, absent = absent }
end

local function names(list)
  local out = {}
  for i, entry in ipairs(list) do out[i] = entry.key end
  return table.concat(out, ", ")
end

--- Starts a roll. item: a link, item string or id, or an ItemInfo table. opts:
---   pending  the received item being handed out (awarded with it)
---   ignoreSR roll for everyone even when the item is soft-reserved
---   tie      { ids = {nameId = true}, keys = {...}, names = "A, B", kind = "ms", high = 100 } to settle a tie
--- Returns the roll, or nil and a reason.
function R.Start(item, opts)
  opts = opts or {}
  if R.IsRunning() then return nil, "un jet est déjà en cours" end
  local info = type(item) == "table" and item or U.ItemInfo(item)
  if not info.id then return nil, "objet inconnu" end
  local previous = R.current
  if previous and previous.state == "ended" and not opts.tie then
    U.Print("le jet de " .. U.ItemLabel(previous.item) .. " n'a pas été attribué : il reste à distribuer.")
  end
  local settings = S.settings
  local session = S.Active()
  S.NotePlayers(session)
  local roll = {
    id = U.RandomId(6),
    item = info,
    pending = opts.pending,
    startedAt = U.Now(),
    seconds = math.max(5, tonumber(opts.seconds) or settings.rollSeconds),
    ms = settings.msMax,
    os = settings.osMax,
    rolls = {},
    byId = {},
    srIds = {},
    reservers = {},
    state = "running",
    tie = opts.tie,
  }
  roll.left = roll.seconds
  if not opts.ignoreSR and not opts.tie then
    roll.reservers = R.Reservers(info.id).present
    for _, entry in ipairs(roll.reservers) do roll.srIds[entry.key:lower()] = true end
  end
  roll.srMode = #roll.reservers > 0
  R.current = roll

  local label = U.ItemLabel(info)
  if roll.tie then
    C.Announce(string.format("Égalité pour %s entre %s : relancez /roll %d (%d s)", label, roll.tie.names, roll.tie.high, roll.seconds), true)
  elseif roll.srMode then
    C.Announce(string.format("Jet pour %s, réservé par %s : eux seuls lancent /roll %d (%d s)", label, names(roll.reservers), roll.ms, roll.seconds), true)
  else
    C.Announce(string.format("Jet pour %s : /roll %d = Besoin, /roll %d = Second (%d s)", label, roll.ms, roll.os, roll.seconds), true)
  end
  -- Raiders' windows: mode open (Besoin / Second), sr or tie (one die, for the listed players).
  local mode, high, low2, who = "open", roll.ms, roll.os, {}
  if roll.tie then
    mode, high, low2, who = "tie", roll.tie.high, 0, roll.tie.keys
  elseif roll.srMode then
    mode, low2 = "sr", 0
    for i, entry in ipairs(roll.reservers) do who[i] = entry.key end
  end
  C.Send("R", roll.id, info.string or ("item:" .. info.id), roll.seconds, mode, high, low2, table.concat(who, ","))

  if ticker then ticker:Cancel() end
  ticker = C_Timer.NewTicker(1, R.Tick)
  changed()
  return roll
end

function R.Tick()
  local roll = R.current
  if not roll or roll.state ~= "running" then
    if ticker then ticker:Cancel() ticker = nil end
    return
  end
  roll.left = roll.left - 1
  local countdown = S.settings.countdown or 0
  if countdown > 0 and roll.left == countdown then
    C.Announce(string.format("Plus que %d s pour %s", countdown, U.ItemLabel(roll.item)), false)
  end
  if roll.left <= 0 then
    R.Stop()
  else
    changed()
  end
end

--- Ends the roll (timer or by hand) and tells who leads.
function R.Stop()
  local roll = R.current
  if not roll or roll.state ~= "running" then return end
  if ticker then ticker:Cancel() ticker = nil end
  roll.state = "ended"
  roll.left = 0
  roll.endedAt = U.Now()
  C.Announce(string.format("Fin des jets pour %s", U.ItemLabel(roll.item)), false)
  C.Send("X", roll.id)
  local leaders = R.Leaders(roll)
  if #leaders == 1 then
    U.Print(string.format("%s mène avec %d (%s). Attribue-le depuis la fenêtre du jet.",
      U.ColoredName(leaders[1].key, leaders[1].class), leaders[1].value, R.KIND_LABEL[leaders[1].kind] or "?"))
  elseif #leaders > 1 then
    U.Print("égalité entre " .. names(leaders) .. " : « Relancer l'égalité » les départage.")
  else
    U.Print("personne n'a lancé de dé valable pour " .. U.ItemLabel(roll.item) .. ".")
  end
  changed()
end

function R.Cancel()
  local roll = R.current
  if not roll then return end
  if ticker then ticker:Cancel() ticker = nil end
  if roll.state == "running" then
    C.Announce(string.format("Jet annulé pour %s", U.ItemLabel(roll.item)), false)
    C.Send("X", roll.id)
  end
  R.current = nil
  changed()
end

--- Why a roll counts or not: its kind ("sr", "ms", "os"), or nil and a reason.
function R.Classify(roll, entry)
  if entry.repeated then return nil, "relance ignorée" end
  if not entry.inGroup then return nil, "hors du groupe" end
  if entry.low ~= 1 then return nil, "mauvais dé" end
  local id = entry.key:lower()
  if roll.tie then
    if not roll.tie.ids[id] then return nil, "pas dans l'égalité" end
    if entry.high == roll.tie.high then return roll.tie.kind end
    return nil, "mauvais dé"
  end
  if roll.srMode then
    if not roll.srIds[id] then return nil, "pas de réservation" end
    if entry.high == roll.ms then return "sr" end
    return nil, "mauvais dé"
  end
  if entry.high == roll.ms then return "ms" end
  if entry.high == roll.os then return "os" end
  return nil, "mauvais dé"
end

--- Records a roll read from chat. Returns the entry, or nil when no roll is listening.
function R.AddRoll(name, value, low, high)
  local roll = R.current
  if not roll then return nil end
  local now = U.Now()
  if roll.state ~= "running" and not (roll.state == "ended" and now - (roll.endedAt or 0) <= GRACE) then return nil end
  local byId = U.Roster()
  local member = U.FindMember(name, byId)
  local key = member and member.key or U.PlayerKey(name)
  if not key then return nil end
  local id = key:lower()
  local entry = {
    key = key,
    class = member and member.class or "",
    value = tonumber(value) or 0,
    low = tonumber(low) or 0,
    high = tonumber(high) or 0,
    at = now,
    order = #roll.rolls + 1,
    inGroup = member ~= nil,
    repeated = roll.byId[id] ~= nil,
  }
  entry.kind, entry.reason = R.Classify(roll, entry)
  entry.plus = S.PlusOnes(S.Current(), key)
  roll.rolls[#roll.rolls + 1] = entry
  if not entry.repeated then roll.byId[id] = entry end
  changed()
  return entry
end

--- CHAT_MSG_SYSTEM: "<name> obtient un 87 (1-100)." in the client's language.
function R.OnSystemMessage(message)
  message = U.Readable(message)
  if not R.current or type(message) ~= "string" then return end
  local args = U.MatchFormat(message, RANDOM_ROLL_RESULT)
  if not args then return end
  R.AddRoll(args[1], args[2], args[3], args[4])
end

local function before(a, b)
  local ra, rb = a.kind and RANK[a.kind] or 9, b.kind and RANK[b.kind] or 9
  if ra ~= rb then return ra < rb end
  if a.kind and S.settings.plusOnePriority and a.kind == "ms" and (a.plus or 0) ~= (b.plus or 0) then
    return (a.plus or 0) < (b.plus or 0)
  end
  if a.value ~= b.value then return a.value > b.value end
  return a.order < b.order
end

--- The rolls, best first; the ones that do not count last.
function R.Sorted(roll)
  roll = roll or R.current
  local list = {}
  for i, entry in ipairs(roll and roll.rolls or {}) do list[i] = entry end
  table.sort(list, before)
  return list
end

local function sameRank(a, b)
  if a.kind ~= b.kind or a.value ~= b.value then return false end
  if S.settings.plusOnePriority and a.kind == "ms" and (a.plus or 0) ~= (b.plus or 0) then return false end
  return true
end

--- The best valid rolls: one entry, several on a tie, none when nobody rolled right.
function R.Leaders(roll)
  local list = R.Sorted(roll)
  local top = list[1]
  if not top or not top.kind then return {} end
  local tied = { top }
  for i = 2, #list do
    local entry = list[i]
    if not (entry.kind and sameRank(top, entry)) then break end
    tied[#tied + 1] = entry
  end
  return tied
end

--- Rolls again between the tied leaders of the ended roll.
function R.RerollTie()
  local roll = R.current
  if not roll or roll.state ~= "ended" then return nil, "aucun jet terminé" end
  local leaders = R.Leaders(roll)
  if #leaders < 2 then return nil, "pas d'égalité" end
  local tie = { ids = {}, keys = {}, names = names(leaders), kind = leaders[1].kind, high = leaders[1].high }
  for i, entry in ipairs(leaders) do
    tie.ids[entry.key:lower()] = true
    tie.keys[i] = entry.key
  end
  R.current = nil
  return R.Start(roll.item, { pending = roll.pending, tie = tie })
end

--- Awards the item of the current roll. entry: a roll entry, or { key, class } for a direct
--- award (kind defaults to "free").
function R.AwardTo(entry, kind)
  local roll = R.current
  if not roll or not entry or not entry.key then return nil end
  if roll.state == "running" then R.Stop() end
  local award = ns.Awards.Give(roll.item, entry.key, entry.class, kind or entry.kind or "free", entry.value,
    { pending = roll.pending })
  roll.state = "awarded"
  roll.award = award
  changed()
  return award
end

--- Forgets a finished roll (its window closes).
function R.Clear()
  if R.current and R.current.state ~= "running" then
    R.current = nil
    changed()
  end
end

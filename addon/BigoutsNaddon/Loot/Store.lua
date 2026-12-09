-- BigoutsNaddon, loot module: saved data (BigoutsNaddonDB.loot) and raid sessions.
--
-- A session is one raid night in one instance: the items the master looter received, the
-- awards, the bosses killed, the players seen and the soft reserves used. It is what /butin
-- export sends to the website. A new one opens on the first loot activity after 6 idle hours or
-- in another raid instance; the master looter can also open one by hand.

local _, ns = ...
local U = ns.Util

local S = {}
ns.Store = S

S.DEFAULTS = {
  rollSeconds = 20, -- length of a roll
  countdown = 5, -- "5 s left" warning; 0 = none
  msMax = 100, -- /roll 100 = main spec (Besoin)
  osMax = 99, -- /roll 99 = off spec (Second)
  minQuality = 3, -- items received from this quality on are listed to hand out (3 rare, 4 epic)
  raidWarning = true, -- roll starts in raid warning when allowed
  autoTrade = true, -- put owed items in the trade window
  plusOnePriority = false, -- main-spec rolls: fewer wins tonight first
  popup = true, -- roll window with Besoin / Second / Passer buttons when a roll starts
  autoOpen = true, -- open the loot window when an item to hand out arrives
  altClick = true, -- Alt+click an item to prepare its roll
}

local MAX_SESSIONS = 40
local IDLE = 6 * 3600

-- Tiny internal notifications, so windows refresh when the data changes.
local listeners = {}
function S.Listen(topic, fn)
  listeners[topic] = listeners[topic] or {}
  table.insert(listeners[topic], fn)
end
function S.Notify(topic, ...)
  for _, fn in ipairs(listeners[topic] or {}) do fn(...) end
end

function S.Init()
  if type(BigoutsNaddonDB) ~= "table" then BigoutsNaddonDB = {} end
  local db = BigoutsNaddonDB
  if type(db.loot) ~= "table" then db.loot = {} end
  local loot = db.loot
  loot.version = 1
  if type(loot.settings) ~= "table" then loot.settings = {} end
  for key, value in pairs(S.DEFAULTS) do
    if type(loot.settings[key]) ~= type(value) then loot.settings[key] = value end
  end
  if type(loot.sessions) ~= "table" then loot.sessions = {} end
  S.db = loot
  S.settings = loot.settings
  S.Prune()
end

function S.Prune()
  while #S.db.sessions > MAX_SESSIONS do table.remove(S.db.sessions, 1) end
end

function S.Find(id)
  if not id then return nil end
  for _, session in ipairs(S.db.sessions) do
    if session.id == id then return session end
  end
end

function S.Sessions()
  return S.db.sessions
end

--- The current session, without opening one.
function S.Current()
  return S.Find(S.db.current)
end

--- The instance the player raids in: { name, instanceId, size } and true, or a bare zone. A
--- dungeon counts when the group is a raid group: the client files Upper Blackrock Spire, done at
--- ten, as a dungeon ("party") of the Blackrock Spire map.
function S.Zone()
  local name, kind, _, _, maxPlayers, _, _, instanceId = GetInstanceInfo()
  if kind == "raid" or (kind == "party" and IsInRaid and IsInRaid()) then
    return { name = U.Readable(name) or "", instanceId = U.Readable(instanceId), size = U.Readable(maxPlayers) }, true
  end
  return { name = "" }, false
end

function S.New()
  local now = U.Now()
  local zone, inRaid = S.Zone()
  local session = {
    id = U.RandomId(10),
    startedAt = now,
    lastAt = now,
    zone = inRaid and zone or { name = "" },
    by = U.MyName(),
    players = {}, -- "Firstname Surname" -> class token
    bosses = {}, -- { id, name, at }
    items = {}, -- received items to hand out: { id, item = {...}, at, boss, state, award }
    awards = {},
    counter = 0,
  }
  table.insert(S.db.sessions, session)
  S.db.current = session.id
  S.Prune()
  S.NotePlayers(session)
  S.Notify("session")
  return session
end

--- The session to record into now: the current one, or a new one after 6 idle hours or in
--- another raid instance. A session opened outside a raid takes the first raid it records in.
function S.Active()
  local now = U.Now()
  local session = S.Current()
  local zone, inRaid = S.Zone()
  if session and now - (session.lastAt or session.startedAt or 0) > IDLE then session = nil end
  if session and inRaid then
    local mine = session.zone and session.zone.instanceId
    if mine and zone.instanceId and mine ~= zone.instanceId then
      session = nil
    elseif not mine then
      session.zone = zone
    end
  end
  session = session or S.New()
  session.lastAt = now
  return session
end

--- Records everyone in the raid group into the session (only in a raid group).
function S.NotePlayers(session)
  session = session or S.Current()
  if not session or not (IsInRaid and IsInRaid()) then return end
  if U.Now() - (session.lastAt or 0) > IDLE then return end
  local _, list = U.Roster()
  for _, member in ipairs(list) do
    if member.key then session.players[member.key] = member.class or "" end
  end
end

function S.NotePlayer(session, name, class)
  local key = U.PlayerKey(name)
  if not (session and key) then return end
  if not session.players[key] or session.players[key] == "" then session.players[key] = class or "" end
end

--- Main-spec awards a player got in the session ("+1").
function S.PlusOnes(session, name)
  local n = 0
  for _, award in ipairs(session and session.awards or {}) do
    if award.kind == "ms" and U.SameName(award.player, name) then n = n + 1 end
  end
  return n
end

function S.Describe(session)
  if not session then return "aucune séance" end
  local zone = session.zone and session.zone.name ~= "" and session.zone.name or "hors raid"
  return string.format("%s · %s · %s", zone, U.Clock(session.startedAt), U.Plural(#session.awards, "attribution"))
end

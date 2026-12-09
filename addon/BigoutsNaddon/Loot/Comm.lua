-- BigoutsNaddon, loot module: raid chat announcements and hidden add-on messages.
--
-- Everything goes through one queue, one message every GAP seconds. While the client locks
-- chat (InChatMessagingLockdown: boss encounters and the like) the queue waits; a message held
-- longer than MAX_AGE is dropped. Out of a group, announcements are printed for you alone and
-- add-on messages loop back, so the whole flow can be tried solo.
--
-- Add-on messages (prefix FRaidLoot), fields separated by "~":
--   R~rollId~itemString~seconds~mode~high~offHigh~names  a roll starts: mode open (Besoin /roll high,
--                                                        Second /roll offHigh), sr or tie (/roll high, only
--                                                        the listed players "A,B")
--   X~rollId                                             the roll is over or cancelled
--   A~itemString~winner~kind                             an item was awarded

local _, ns = ...
local U, S = ns.Util, ns.Store

local C = {}
ns.Comm = C

C.PREFIX = "FRaidLoot"
local GAP = 0.3
local LOCK_RETRY = 2
local MAX_AGE = 300
local MAX_CHAT = 255

local queue = {}
local pumping = false
local handlers = {}

function C.Locked()
  local api = C_ChatInfo
  if not (api and api.InChatMessagingLockdown) then return false end
  local ok, locked = pcall(api.InChatMessagingLockdown)
  return ok and locked == true
end

local function sendChat(text, channel)
  local send = (C_ChatInfo and C_ChatInfo.SendChatMessage) or SendChatMessage
  send(text, channel)
end

local function sendAddon(text, channel)
  if C_ChatInfo and C_ChatInfo.SendAddonMessage then
    C_ChatInfo.SendAddonMessage(C.PREFIX, text, channel)
  end
end

local function pump()
  if #queue == 0 then
    pumping = false
    return
  end
  if C.Locked() then
    C_Timer.After(LOCK_RETRY, pump)
    return
  end
  local entry = table.remove(queue, 1)
  if U.Now() - entry.at <= MAX_AGE then
    if entry.kind == "chat" then
      pcall(sendChat, entry.text, entry.channel)
    else
      pcall(sendAddon, entry.text, entry.channel)
    end
  end
  if #queue > 0 then
    C_Timer.After(GAP, pump)
  else
    pumping = false
  end
end

local function push(entry)
  entry.at = U.Now()
  queue[#queue + 1] = entry
  if not pumping then
    pumping = true
    pump()
  end
end

function C.Pending()
  return #queue
end

--- A chat line fits in 255 bytes; a cut never splits an item link.
function C.Fit(text)
  if #text <= MAX_CHAT then return text end
  local cut = MAX_CHAT - 3
  local start = 1
  while true do
    local s, e = text:find("|c[^|]*|Hitem:.-|h|r", start)
    if not s or s > cut then break end
    if e > cut then
      cut = s - 1
      break
    end
    start = e + 1
  end
  return text:sub(1, cut):gsub("%s+$", "") .. "..."
end

--- The group's chat channel, or nil out of a group. warning: raid warning when allowed.
function C.ChatChannel(warning)
  if IsInRaid and IsInRaid() then
    if warning and S.settings.raidWarning and (UnitIsGroupLeader("player") or UnitIsGroupAssistant("player")) then
      return "RAID_WARNING"
    end
    return "RAID"
  end
  if IsInGroup and LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE)
    and not IsInGroup(LE_PARTY_CATEGORY_HOME) then
    return "INSTANCE_CHAT"
  end
  if IsInGroup and IsInGroup() then return "PARTY" end
  return nil
end

function C.Announce(text, warning)
  text = C.Fit(text)
  local channel = C.ChatChannel(warning)
  if not channel then
    U.Print("|cff999999(hors groupe, toi seul le vois)|r " .. text)
    return
  end
  push({ kind = "chat", text = text, channel = channel })
end

local function addonChannel()
  if IsInRaid and IsInRaid() then return "RAID" end
  if IsInGroup and LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE)
    and not IsInGroup(LE_PARTY_CATEGORY_HOME) then
    return "INSTANCE_CHAT"
  end
  if IsInGroup and IsInGroup() then return "PARTY" end
  return nil
end

--- Sends an add-on message to the group (looped back to yourself out of a group).
function C.Send(...)
  local fields = {}
  for i = 1, select("#", ...) do
    fields[i] = tostring(select(i, ...) or ""):gsub("[~\r\n]", " ")
  end
  local text = table.concat(fields, "~")
  if #text > 255 then text = text:sub(1, 255) end
  local channel = addonChannel()
  if not channel then
    C.Deliver(text, U.MyName())
    return
  end
  push({ kind = "addon", text = text, channel = channel })
end

function C.On(kind, fn)
  handlers[kind] = fn
end

function C.Deliver(text, sender)
  local fields = {}
  for field in (text .. "~"):gmatch("([^~]*)~") do fields[#fields + 1] = field end
  local fn = handlers[fields[1]]
  if fn then fn(fields, U.PlayerKey(sender)) end
end

function C.OnAddonMessage(prefix, text, _, sender)
  if prefix ~= C.PREFIX then return end
  text, sender = U.Readable(text), U.Readable(sender)
  if type(text) ~= "string" or not sender then return end
  C.Deliver(text, sender)
end

function C.Register()
  local api = C_ChatInfo
  if api and api.RegisterAddonMessagePrefix then
    if not (api.IsAddonMessagePrefixRegistered and api.IsAddonMessagePrefixRegistered(C.PREFIX)) then
      api.RegisterAddonMessagePrefix(C.PREFIX)
    end
  end
end

--- Whether a sender may start rolls for us: ourselves, the group's leader or assistants, or
--- the master looter.
function C.Trusted(sender)
  if not sender then return false end
  if U.IsMe(sender) then return true end
  local byId = U.Roster()
  local member = U.FindMember(sender, byId)
  if not member then return false end
  if member.rank and member.rank >= 1 then return true end
  return U.SameName(U.MasterLooterKey(), member.key)
end

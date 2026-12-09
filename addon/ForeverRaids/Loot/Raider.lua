-- Forever Raids, loot module: the raider's side. When the master looter (or a leader) starts a
-- roll, a small window offers Besoin (/roll 100), Second (/roll 99) and Passer, or a single
-- button on an item soft-reserved by a few players or on a tie. The buttons only roll the dice:
-- the result is the game's own /roll, which everyone sees in chat.

local _, ns = ...
local U, S, C = ns.Util, ns.Store, ns.Comm

local P = {}
ns.Raider = P

P.active = nil

local function roll(max)
  max = tonumber(max)
  if not max or max < 1 then return end
  if RandomRoll then
    RandomRoll(1, max)
  elseif SlashCmdList and SlashCmdList.RANDOM then
    SlashCmdList.RANDOM("1 " .. max)
  end
end

C.On("R", function(fields, sender)
  if not S.settings.popup or not C.Trusted(sender) then return end
  local entry = {
    id = fields[2],
    itemString = fields[3],
    seconds = tonumber(fields[4]) or 20,
    mode = fields[5] or "open",
    high = tonumber(fields[6]) or 100,
    offHigh = tonumber(fields[7]) or 0,
    names = {},
    sender = sender,
    startedAt = GetTime and GetTime() or 0,
  }
  for name in (fields[8] or ""):gmatch("[^,]+") do entry.names[#entry.names + 1] = name end
  entry.allowed = entry.mode == "open"
  for _, name in ipairs(entry.names) do
    if U.IsMe(name) then entry.allowed = true end
  end
  P.active = entry
  if ns.UI and ns.UI.ShowRollPopup then ns.UI.ShowRollPopup(entry) end
end)

C.On("X", function(fields)
  if P.active and P.active.id == fields[2] then
    P.active = nil
    if ns.UI and ns.UI.HideRollPopup then ns.UI.HideRollPopup() end
  end
end)

--- which: "high" (Besoin, or the only die of a reserved item or a tie) or "off" (Second).
function P.Roll(which)
  local entry = P.active
  if not entry or entry.rolled then return end
  local max = which == "off" and entry.offHigh or entry.high
  if not max or max < 1 then return end
  entry.rolled = true
  roll(max)
  if ns.UI and ns.UI.HideRollPopup then ns.UI.HideRollPopup() end
end

function P.Pass()
  if P.active then P.active.rolled = true end
  if ns.UI and ns.UI.HideRollPopup then ns.UI.HideRollPopup() end
end

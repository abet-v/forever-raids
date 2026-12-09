-- BigoutsNaddon, loot module: the code pasted on the website (raid page, Butin tab).
--
-- "!FRL1!" followed by the base64url (no padding) of this JSON (src/server/loot/code.ts reads it):
--   { v = 1, kind = "loot", addon, id (session), startedAt, endedAt (unix seconds),
--     zone = { name, instanceId, size }, exportedBy,
--     players = [["Firstname Surname", "CLASS"], ...], bosses = [{ id, name, at }],
--     reserves = [{ item, player, class, plus, note }],
--     awards = [{ uid, item, itemString, name, quality, ilvl, player, class, kind, roll, boss,
--                 bossName, at, by, traded, note }] }

local _, ns = ...
local U, S = ns.Util, ns.Store

local E = {}
ns.Export = E

E.PREFIX = "!FRL1!"

local function orNull(value)
  if value == nil then return U.NULL end
  return value
end

function E.Data(session)
  local players = U.Array({})
  local keys = {}
  for key in pairs(session.players or {}) do keys[#keys + 1] = key end
  table.sort(keys)
  for _, key in ipairs(keys) do players[#players + 1] = U.Array({ key, session.players[key] or "" }) end

  local bosses = U.Array({})
  for _, boss in ipairs(session.bosses or {}) do
    bosses[#bosses + 1] = { id = orNull(boss.id), name = boss.name or "", at = boss.at or session.startedAt }
  end

  local reserves = U.Array({})
  local source = session.reserves
  if not source and session.id == S.db.current then source = ns.SoftRes.Snapshot() end
  for _, entry in ipairs(source or {}) do
    reserves[#reserves + 1] = { item = entry.item, player = entry.player, class = entry.class or "", plus = entry.plus or 0, note = entry.note or "" }
  end

  local awards = U.Array({})
  for _, award in ipairs(session.awards or {}) do
    awards[#awards + 1] = {
      uid = award.uid,
      item = award.item,
      itemString = award.itemString or "",
      name = award.name or "",
      quality = orNull(award.quality),
      ilvl = tonumber(award.ilvl) or 0,
      player = award.player,
      class = award.class or "",
      kind = award.kind,
      roll = orNull(award.roll),
      boss = orNull(award.boss),
      bossName = award.bossName or "",
      at = award.at,
      by = award.by or "",
      traded = award.traded and true or false,
      note = award.note or "",
    }
  end

  local zone = session.zone or {}
  return {
    v = 1,
    kind = "loot",
    addon = U.VERSION,
    id = session.id,
    startedAt = session.startedAt,
    endedAt = orNull(session.lastAt),
    zone = { name = zone.name or "", instanceId = orNull(zone.instanceId), size = orNull(zone.size) },
    exportedBy = U.MyName(),
    players = players,
    bosses = bosses,
    reserves = reserves,
    awards = awards,
  }
end

function E.Code(session)
  return E.PREFIX .. U.Base64UrlEncode(U.JsonEncode(E.Data(session)))
end

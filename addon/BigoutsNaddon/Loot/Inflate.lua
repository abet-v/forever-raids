-- BigoutsNaddon, loot module: DEFLATE decompression (RFC 1951) with the zlib wrapper
-- (RFC 1950), in plain Lua 5.1 arithmetic. It reads the compressed soft-reserve exports of
-- softres.it. Small inputs only (a few hundred KB at most), so clarity beats speed: this is a
-- port of zlib's puff.c, which decodes Huffman codes bit by bit.

local _, ns = ...

local I = {}
ns.Inflate = I

local MAXBITS = 15
local LBASE = { 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258 }
local LEXT = { 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0 }
local DBASE = { 1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073,
  4097, 6145, 8193, 12289, 16385, 24577 }
local DEXT = { 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13 }
local ORDER = { 16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15 }

local function fail(why) error({ inflate = why }, 0) end

local function reader(data, start)
  local s = { data = data, pos = start or 1, buf = 0, cnt = 0 }
  function s.bits(n)
    local buf, cnt = s.buf, s.cnt
    while cnt < n do
      local byte = data:byte(s.pos)
      if not byte then fail("données tronquées") end
      s.pos = s.pos + 1
      buf = buf + byte * 2 ^ cnt
      cnt = cnt + 8
    end
    local p = 2 ^ n
    local value = buf % p
    s.buf = (buf - value) / p
    s.cnt = cnt - n
    return value
  end
  return s
end

-- Canonical Huffman table from code lengths (lengths[0..n-1]).
local function construct(lengths, n)
  local h = { count = {}, symbol = {} }
  for len = 0, MAXBITS do h.count[len] = 0 end
  for sym = 0, n - 1 do
    local len = lengths[sym] or 0
    h.count[len] = h.count[len] + 1
  end
  local offs = { [1] = 0 }
  for len = 1, MAXBITS - 1 do offs[len + 1] = offs[len] + h.count[len] end
  for sym = 0, n - 1 do
    local len = lengths[sym] or 0
    if len ~= 0 then
      h.symbol[offs[len]] = sym
      offs[len] = offs[len] + 1
    end
  end
  return h
end

local function decode(s, h)
  local code, first, index = 0, 0, 0
  for len = 1, MAXBITS do
    code = code + s.bits(1)
    local count = h.count[len]
    if code - count < first then return h.symbol[index + (code - first)] end
    index = index + count
    first = (first + count) * 2
    code = code * 2
  end
  fail("code de Huffman invalide")
end

local function codes(s, out, lencode, distcode)
  while true do
    local sym = decode(s, lencode)
    if sym < 256 then
      out[#out + 1] = sym
    elseif sym == 256 then
      return
    else
      sym = sym - 257
      if sym >= 29 then fail("longueur invalide") end
      local len = LBASE[sym + 1] + s.bits(LEXT[sym + 1])
      local dsym = decode(s, distcode)
      if dsym >= 30 then fail("distance invalide") end
      local dist = DBASE[dsym + 1] + s.bits(DEXT[dsym + 1])
      local from = #out - dist
      if from < 0 then fail("distance trop loin") end
      for i = 1, len do out[#out + 1] = out[from + i] end
    end
  end
end

local fixedLen, fixedDist
local function fixed(s, out)
  if not fixedLen then
    local lengths = {}
    for sym = 0, 143 do lengths[sym] = 8 end
    for sym = 144, 255 do lengths[sym] = 9 end
    for sym = 256, 279 do lengths[sym] = 7 end
    for sym = 280, 287 do lengths[sym] = 8 end
    fixedLen = construct(lengths, 288)
    local dl = {}
    for sym = 0, 29 do dl[sym] = 5 end
    fixedDist = construct(dl, 30)
  end
  codes(s, out, fixedLen, fixedDist)
end

local function dynamic(s, out)
  local nlen = s.bits(5) + 257
  local ndist = s.bits(5) + 1
  local ncode = s.bits(4) + 4
  if nlen > 286 or ndist > 30 then fail("en-tête dynamique invalide") end
  local lengths = {}
  for i = 1, 19 do lengths[ORDER[i]] = 0 end
  for i = 1, ncode do lengths[ORDER[i]] = s.bits(3) end
  local lencode = construct(lengths, 19)
  local all, index = {}, 0
  while index < nlen + ndist do
    local sym = decode(s, lencode)
    if sym < 16 then
      all[index] = sym
      index = index + 1
    else
      local len, rep = 0, 0
      if sym == 16 then
        if index == 0 then fail("répétition sans longueur") end
        len = all[index - 1]
        rep = 3 + s.bits(2)
      elseif sym == 17 then
        rep = 3 + s.bits(3)
      else
        rep = 11 + s.bits(7)
      end
      if index + rep > nlen + ndist then fail("trop de longueurs") end
      for _ = 1, rep do
        all[index] = len
        index = index + 1
      end
    end
  end
  local litlen, distlen = {}, {}
  for i = 0, nlen - 1 do litlen[i] = all[i] end
  for i = 0, ndist - 1 do distlen[i] = all[nlen + i] end
  codes(s, out, construct(litlen, nlen), construct(distlen, ndist))
end

local function bytesToString(out)
  local parts = {}
  for i = 1, #out, 4096 do
    parts[#parts + 1] = string.char(unpack(out, i, math.min(i + 4095, #out)))
  end
  return table.concat(parts)
end

--- Raw DEFLATE data → string, or nil and a reason.
function I.Raw(data, start)
  local ok, result = pcall(function()
    local s = reader(data, start)
    local out = {}
    repeat
      local last = s.bits(1)
      local kind = s.bits(2)
      if kind == 0 then
        s.buf, s.cnt = 0, 0
        local a, b, c, d = data:byte(s.pos, s.pos + 3)
        if not d then fail("bloc tronqué") end
        local len = a + b * 256
        if len ~= 65535 - (c + d * 256) then fail("bloc stocké invalide") end
        s.pos = s.pos + 4
        for i = 0, len - 1 do
          local byte = data:byte(s.pos + i)
          if not byte then fail("bloc tronqué") end
          out[#out + 1] = byte
        end
        s.pos = s.pos + len
      elseif kind == 1 then
        fixed(s, out)
      elseif kind == 2 then
        dynamic(s, out)
      else
        fail("type de bloc invalide")
      end
    until last == 1
    return bytesToString(out)
  end)
  if ok then return result end
  return nil, type(result) == "table" and result.inflate or tostring(result)
end

--- zlib data (2-byte header, DEFLATE, Adler-32) → string, or nil and a reason.
function I.Zlib(data)
  local cmf, flg = data:byte(1, 2)
  if not flg or cmf % 16 ~= 8 or (cmf * 256 + flg) % 31 ~= 0 then return nil, "pas un flux zlib" end
  if math.floor(flg / 32) % 2 == 1 then return nil, "dictionnaire zlib non géré" end
  return I.Raw(data, 3)
end

--- Whatever it is: zlib, else raw DEFLATE.
function I.Any(data)
  if type(data) ~= "string" or data == "" then return nil, "vide" end
  local text = I.Zlib(data)
  if text then return text end
  return I.Raw(data)
end

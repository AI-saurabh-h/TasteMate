// One hash holds the session and its bounded thread state. All mutations gate
// on the same QR binding and absolute expiry, so a late write cannot recreate it.
const clock = `
local stamp = redis.call('TIME')
local now = tonumber(stamp[1]) * 1000 + math.floor(tonumber(stamp[2]) / 1000)
`;

const active = `
if redis.call('HGET', KEYS[1], 'code') ~= ARGV[1] or
   (tonumber(redis.call('HGET', KEYS[1], 'expires')) or 0) <= now then
  return {'missing'}
end
`;

export const openSession =
  clock +
  `
local count = redis.call('INCR', KEYS[2])
if count == 1 then redis.call('PEXPIRE', KEYS[2], 60000) end
if count > 75 then return {'limited'} end
local expires = now + 14400000
local reviewExpires = now + 1209600000
redis.call('HSET', KEYS[1], 'code', ARGV[1], 'locale', ARGV[2],
  'thread', ARGV[3], 'reviewSecret', ARGV[4], 'expires', expires,
  'reviewExpires', reviewExpires, 'consent', ARGV[5])
redis.call('PEXPIREAT', KEYS[1], expires)
return {'ok', tostring(expires)}
`;

export const readSession =
  clock +
  active +
  `
return {'ok', redis.call('HGET', KEYS[1], 'locale'),
  redis.call('HGET', KEYS[1], 'expires'), redis.call('HGET', KEYS[1], 'consent')}
`;

export const beginTurn =
  clock +
  active +
  `
if ARGV[3] == 'voice' and redis.call('EXISTS', KEYS[3]) == 1 then
  return {'missing'}
end
if (tonumber(redis.call('HGET', KEYS[1], 'pendingUntil')) or 0) > now then
  return {'pending'}
end
local window = tonumber(redis.call('HGET', KEYS[1], 'window')) or 0
local count = tonumber(redis.call('HGET', KEYS[1], 'count')) or 0
if window <= now then window = now + 60000 count = 0 end
if count >= 6 then return {'limited'} end
redis.call('HSET', KEYS[1], 'window', window, 'count', count + 1,
  'pending', ARGV[2], 'pendingKind', ARGV[3], 'pendingUntil', now + tonumber(ARGV[4]))
return {'ok', redis.call('HGET', KEYS[1], 'locale'),
  redis.call('HGET', KEYS[1], 'preferences') or '{}'}
`;

export const readTurn =
  clock +
  active +
  `
if redis.call('HGET', KEYS[1], 'pending') ~= ARGV[2] or
   (tonumber(redis.call('HGET', KEYS[1], 'pendingUntil')) or 0) <= now then
  return {'missing'}
end
return {'ok', redis.call('HGET', KEYS[1], 'locale'), redis.call('HGET', KEYS[1], 'pendingKind')}
`;

export const finishTurn =
  clock +
  active +
  `
if redis.call('HGET', KEYS[1], 'pending') ~= ARGV[2] or
   (tonumber(redis.call('HGET', KEYS[1], 'pendingUntil')) or 0) <= now then
  return {'missing'}
end
if ARGV[5] == 'voice' and redis.call('HGET', KEYS[1], 'pendingKind') ~= 'voice' then
  return {'missing'}
end
if ARGV[5] == 'voice' then redis.call('SET', KEYS[3], 'done', 'PX', 330000) end
redis.call('HDEL', KEYS[1], 'pending', 'pendingUntil', 'pendingKind')
redis.call('HSET', KEYS[1], 'checkpoint', ARGV[3], 'lastTurn', ARGV[2])
if ARGV[3] == 'staff_handoff' then redis.call('HSET', KEYS[1], 'kitchenOffered', '1') end
if ARGV[4] ~= '' then redis.call('HSET', KEYS[1], 'preferences', ARGV[4]) end
if redis.call('HGET', KEYS[1], 'consent') == '1' then
  local expires = tonumber(redis.call('HGET', KEYS[1], 'reviewExpires'))
  redis.call('HSET', KEYS[2], 'code', ARGV[1], 'reviewSecret',
    redis.call('HGET', KEYS[1], 'reviewSecret'), 'guest', '[redacted]', 'outcome', 'menu_fallback')
  redis.call('PEXPIREAT', KEYS[2], expires)
end
return {'ok'}
`;

export const readShortlist =
  clock +
  active +
  `
return {'ok', redis.call('HGET', KEYS[1], 'locale'),
  redis.call('HGET', KEYS[1], 'expires'),
  redis.call('HGET', KEYS[1], 'shortlistRevision') or '0',
  redis.call('HGET', KEYS[1], 'shortlist') or '[]',
  redis.call('HGET', KEYS[1], 'kitchenOffered') or '0',
  redis.call('HGET', KEYS[1], 'shareKitchen') or '0',
  redis.call('HGET', KEYS[1], 'feedback') or ''}
`;

export const writeShortlist =
  clock +
  active +
  `
if (redis.call('HGET', KEYS[1], 'shortlistRevision') or '0') ~= ARGV[2] then
  return {'conflict'}
end
if ARGV[4] == '1' and redis.call('HGET', KEYS[1], 'kitchenOffered') ~= '1' then
  return {'handoff_unavailable'}
end
redis.call('HINCRBY', KEYS[1], 'shortlistRevision', 1)
redis.call('HSET', KEYS[1], 'shortlist', ARGV[3], 'shareKitchen', ARGV[4])
return {'ok'}
`;

export const writeFeedback =
  clock +
  active +
  `
local first = redis.call('HEXISTS', KEYS[1], 'feedback') == 0
redis.call('HSET', KEYS[1], 'feedback', ARGV[2])
if first then return {'first'} end
return {'ok'}
`;

export const abandonTurn = `
if redis.call('HGET', KEYS[1], 'code') == ARGV[1] and
   redis.call('HGET', KEYS[1], 'pending') == ARGV[2] then
  redis.call('HDEL', KEYS[1], 'pending', 'pendingUntil', 'pendingKind')
end
return {'ok'}
`;

export const cancelVoiceTurn =
  clock +
  active +
  `
redis.call('SET', KEYS[3], 'done', 'PX', 330000, 'NX')
if redis.call('HGET', KEYS[1], 'pending') == ARGV[2] and
   redis.call('HGET', KEYS[1], 'pendingKind') == 'voice' then
  redis.call('HDEL', KEYS[1], 'pending', 'pendingUntil', 'pendingKind')
end
return {'ok'}
`;

export const closeSession = `
local code = redis.call('HGET', KEYS[1], 'code')
if code and code ~= ARGV[1] then return {'missing'} end
redis.call('DEL', KEYS[1])
return {'ok'}
`;

export const deleteReview = `
local code = redis.call('HGET', KEYS[1], 'code')
local reviewCode = redis.call('HGET', KEYS[2], 'code')
if code and (code ~= ARGV[1] or redis.call('HGET', KEYS[1], 'reviewSecret') ~= ARGV[2]) then
  return {'missing'}
end
if reviewCode and (reviewCode ~= ARGV[1] or redis.call('HGET', KEYS[2], 'reviewSecret') ~= ARGV[2]) then
  return {'missing'}
end
if code then
  redis.call('HSET', KEYS[1], 'consent', '0')
end
redis.call('DEL', KEYS[2])
return {'ok'}
`;

-- KEYS: offer, exp ; ARGV: mode(accept|decline|expire|revoke), orderId, driverId, now
-- The ONE place an offer is consumed. accept/decline/expire/revoke race on the same key; the first
-- to run deletes it, everyone else sees 404 (or a tombstone => 410).
-- returns {code} on refusal (403/404/410/0) or {1, driverId, token} when this call consumed the offer.
if redis.call('EXISTS', KEYS[1]) == 0 then
  if ARGV[1] == 'accept' and redis.call('GET', 'gf:offer:expired:' .. ARGV[3]) == ARGV[2] then return {410} end
  return {404}
end
local h = redis.call('HMGET', KEYS[1], 'driverId', 'expiresAtMs', 'token')
local mode, now = ARGV[1], tonumber(ARGV[4])
if (mode == 'accept' or mode == 'decline') and h[1] ~= ARGV[3] then return {403} end
if mode == 'accept' and tonumber(h[2]) <= now then return {410} end
if mode == 'expire' and tonumber(h[2]) > now then return {0} end
redis.call('DEL', KEYS[1], 'gf:offer:drv:' .. h[1])
redis.call('ZREM', KEYS[2], ARGV[2])
if mode == 'expire' then redis.call('SET', 'gf:offer:expired:' .. h[1], ARGV[2], 'PX', 60000) end
return {1, h[1], h[3]}

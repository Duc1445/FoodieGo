-- KEYS: pending, leases ; ARGV: now
-- Jobs whose lease expired (owner died or stalled) go back to pending, due now.
local ids = redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', ARGV[1], 'LIMIT', 0, 100)
local n = 0
for _, id in ipairs(ids) do
  redis.call('ZREM', KEYS[2], id)
  if redis.call('EXISTS', 'gf:job:' .. id) == 1 then
    redis.call('ZADD', KEYS[1], ARGV[1], id)
    redis.call('HSET', 'gf:job:' .. id, 'leaseOwner', '')
    n = n + 1
  end
end
return n

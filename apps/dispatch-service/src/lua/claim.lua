-- KEYS: pending, leases ; ARGV: now, instance, limit, leaseMs
-- Moves due jobs from pending to leases and stamps the lease owner. Atomic: two claimers never get the same job.
local ids = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, tonumber(ARGV[3]))
for _, id in ipairs(ids) do
  redis.call('ZREM', KEYS[1], id)
  redis.call('ZADD', KEYS[2], tonumber(ARGV[1]) + tonumber(ARGV[4]), id)
  redis.call('HSET', 'gf:job:' .. id, 'leaseOwner', ARGV[2])
end
return ids

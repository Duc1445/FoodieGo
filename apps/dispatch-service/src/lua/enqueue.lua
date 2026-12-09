-- KEYS: job, pending ; ARGV: orderId, dueMs, k1, v1, k2, v2 ...
-- Idempotent: an existing job is never overwritten.
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
for i = 3, #ARGV, 2 do redis.call('HSET', KEYS[1], ARGV[i], ARGV[i + 1]) end
redis.call('ZADD', KEYS[2], ARGV[2], ARGV[1])
return 1

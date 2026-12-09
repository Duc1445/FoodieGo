-- KEYS: job, pending, leases ; ARGV: orderId, dueMs
-- Puts a still-existing job back in pending (releasing any lease).
redis.call('ZREM', KEYS[3], ARGV[1])
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('ZADD', KEYS[2], ARGV[2], ARGV[1])
return 1

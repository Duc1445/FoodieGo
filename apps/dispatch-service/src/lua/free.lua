-- KEYS: drv ; ARGV: orderId
-- Frees a driver only if it is still bound to that order (never clobbers a newer assignment or OFFLINE).
if redis.call('HGET', KEYS[1], 'orderId') ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'status', 'AVAILABLE')
redis.call('HDEL', KEYS[1], 'orderId', 'phase', 'phaseAtMs')
return 1

-- KEYS: offer, offerDrv, exp ; ARGV: orderId, driverId, expiresAtMs, token
-- One live offer per order: refuses when one exists.
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
redis.call('HSET', KEYS[1], 'driverId', ARGV[2], 'expiresAtMs', ARGV[3], 'token', ARGV[4])
redis.call('PEXPIRE', KEYS[1], 120000)
redis.call('SET', KEYS[2], ARGV[1], 'PX', 120000)
redis.call('ZADD', KEYS[3], ARGV[3], ARGV[1])
return 1

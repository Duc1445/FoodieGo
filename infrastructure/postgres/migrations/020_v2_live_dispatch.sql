-- v2 live dispatch: city/geo columns, RIDE orders, driver trail, driver reviews.
-- Idempotent: safe to re-run. No PostGIS (Postgres 15 alpine).

-- Restaurants: city
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS city_id VARCHAR(32);
UPDATE restaurants SET city_id = 'danang' WHERE city_id IS NULL;

-- Addresses: coordinates + city
ALTER TABLE addresses
  ADD COLUMN IF NOT EXISTS latitude  DECIMAL(10,8),
  ADD COLUMN IF NOT EXISTS longitude DECIMAL(11,8),
  ADD COLUMN IF NOT EXISTS city_id   VARCHAR(32);

-- Users: simulated (bot) accounts
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_simulated BOOLEAN NOT NULL DEFAULT false;

-- Orders: RIDE support
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS service_type           VARCHAR(8) NOT NULL DEFAULT 'FOOD',
  ADD COLUMN IF NOT EXISTS city_id                VARCHAR(32),
  ADD COLUMN IF NOT EXISTS pickup_lat             DECIMAL(10,8),
  ADD COLUMN IF NOT EXISTS pickup_lng             DECIMAL(11,8),
  ADD COLUMN IF NOT EXISTS dropoff_lat            DECIMAL(10,8),
  ADD COLUMN IF NOT EXISTS dropoff_lng            DECIMAL(11,8),
  ADD COLUMN IF NOT EXISTS distance_m             INT,
  ADD COLUMN IF NOT EXISTS surge_multiplier       NUMERIC(3,2) DEFAULT 1.00,
  ADD COLUMN IF NOT EXISTS driver_id              UUID NULL,
  ADD COLUMN IF NOT EXISTS dispatch_fencing_token BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stuck                  BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS search_started_at      TIMESTAMPTZ;

ALTER TABLE orders ALTER COLUMN restaurant_id DROP NOT NULL;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_service_type_check;
ALTER TABLE orders ADD CONSTRAINT orders_service_type_check
  CHECK (service_type IN ('FOOD', 'RIDE'));

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_service_shape_check;
ALTER TABLE orders ADD CONSTRAINT orders_service_shape_check
  CHECK (
    (service_type = 'FOOD' AND restaurant_id IS NOT NULL)
    OR (service_type = 'RIDE' AND pickup_lat IS NOT NULL AND dropoff_lat IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS idx_orders_driver_id ON orders(driver_id) WHERE driver_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_searching ON orders(status) WHERE status = 'SEARCHING_DRIVER';

-- Driver trail (owned by location-service; no FKs by design)
CREATE TABLE IF NOT EXISTS driver_trail (
  id          BIGSERIAL PRIMARY KEY,
  driver_id   UUID NOT NULL,
  order_id    UUID NULL,
  city_id     VARCHAR(32),
  lat         DOUBLE PRECISION NOT NULL,
  lng         DOUBLE PRECISION NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_driver_trail_recorded_at ON driver_trail(recorded_at);
CREATE INDEX IF NOT EXISTS idx_driver_trail_order ON driver_trail(order_id);

-- Driver reviews live in chat_review.reviews (migration 019)
ALTER TABLE chat_review.reviews
  ADD COLUMN IF NOT EXISTS target_type VARCHAR(16) NOT NULL DEFAULT 'RESTAURANT',
  ADD COLUMN IF NOT EXISTS driver_id   UUID NULL;
ALTER TABLE chat_review.reviews ALTER COLUMN restaurant_id DROP NOT NULL;

ALTER TABLE chat_review.reviews DROP CONSTRAINT IF EXISTS reviews_target_type_check;
ALTER TABLE chat_review.reviews ADD CONSTRAINT reviews_target_type_check
  CHECK (target_type IN ('RESTAURANT', 'DRIVER'));

-- One review per order and target (019 allowed one per order)
ALTER TABLE chat_review.reviews DROP CONSTRAINT IF EXISTS reviews_order_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_reviews_order_target
  ON chat_review.reviews(order_id, target_type);
CREATE INDEX IF NOT EXISTS idx_chat_reviews_driver
  ON chat_review.reviews(driver_id, created_at DESC) WHERE driver_id IS NOT NULL;

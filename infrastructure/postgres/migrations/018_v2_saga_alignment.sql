-- v2 saga alignment (M2): 7-state order machine, saga facts on orders, inventory_stock backfill.
-- Idempotent: safe to re-run.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS payment_status   VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS inventory_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

-- Old 13-state vocabulary -> CREATED / SEARCHING_DRIVER / ASSIGNED / PICKED_UP / DELIVERED / CANCELLED / FAILED
CREATE OR REPLACE FUNCTION pg_temp.map_order_status(s TEXT) RETURNS TEXT AS $$
  SELECT CASE s
    WHEN 'PENDING' THEN 'CREATED'
    WHEN 'PENDING_RESERVATION' THEN 'CREATED'
    WHEN 'RESERVED' THEN 'CREATED'
    WHEN 'READY_FOR_PAYMENT' THEN 'CREATED'
    WHEN 'PAID' THEN 'SEARCHING_DRIVER'
    WHEN 'CONFIRMED' THEN 'SEARCHING_DRIVER'
    WHEN 'MERCHANT_ACCEPTED' THEN 'SEARCHING_DRIVER'
    WHEN 'PREPARING' THEN 'SEARCHING_DRIVER'
    WHEN 'READY' THEN 'SEARCHING_DRIVER'
    WHEN 'READY_FOR_PICKUP' THEN 'SEARCHING_DRIVER'
    WHEN 'DRIVER_ACCEPTED' THEN 'ASSIGNED'
    WHEN 'DELIVERING' THEN 'PICKED_UP'
    WHEN 'COMPLETED' THEN 'DELIVERED'
    WHEN 'EXPIRED' THEN 'CANCELLED'
    WHEN 'REFUNDED' THEN 'CANCELLED'
    WHEN 'PAYMENT_FAILED' THEN 'FAILED'
    ELSE s
  END
$$ LANGUAGE sql IMMUTABLE;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;

UPDATE orders
SET status = pg_temp.map_order_status(status)
WHERE status NOT IN ('CREATED','SEARCHING_DRIVER','ASSIGNED','PICKED_UP','DELIVERED','CANCELLED','FAILED');

UPDATE order_status_history
SET previous_status = pg_temp.map_order_status(previous_status),
    new_status      = pg_temp.map_order_status(new_status);

-- Orders already past payment/reservation carry those facts.
UPDATE orders
SET payment_status = 'AUTHORIZED', inventory_status = 'RESERVED'
WHERE status IN ('SEARCHING_DRIVER','ASSIGNED','PICKED_UP','DELIVERED')
  AND payment_status = 'PENDING' AND inventory_status = 'PENDING';

ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('CREATED','SEARCHING_DRIVER','ASSIGNED','PICKED_UP','DELIVERED','CANCELLED','FAILED'));

-- Inventory SKU = menu_items.id. Give every menu item a stock row.
INSERT INTO inventory_stock (stock_item_id, total_quantity, reserved_quantity)
SELECT id::text, 1000, 0 FROM menu_items
ON CONFLICT (stock_item_id) DO NOTHING;

-- One reservation per order (idempotent ReserveInventoryCommand).
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_reservation_order ON inventory_reservations(order_id);
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'duplicate reservations exist, unique index skipped';
END $$;

CREATE INDEX IF NOT EXISTS idx_delivery_order_id ON delivery(order_id);

-- Merchant acceptance is a fact, not a state (7-state model). Customers can cancel only while NULL.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS merchant_accepted_at TIMESTAMP WITH TIME ZONE;

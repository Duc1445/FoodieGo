// Inventory SKU = menu_items.id. Every menu item needs a stock row or ReserveInventoryCommand fails.
export async function seedInventoryStock(pool, quantity = 1000) {
  console.log('[Demo] Seeding Inventory Stock...');
  await pool.query(
    `INSERT INTO inventory_stock (stock_item_id, total_quantity, reserved_quantity)
     SELECT id::text, $1, 0 FROM menu_items
     ON CONFLICT (stock_item_id) DO UPDATE SET total_quantity = EXCLUDED.total_quantity, reserved_quantity = 0`,
    [quantity],
  );
}

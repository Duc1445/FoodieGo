import pool from '../../../config/database.js';
import { isCash } from '../../checkout/state/order.state.js';

const point = (lat, lng) =>
  lat == null || lng == null ? null : { lat: Number(lat), lng: Number(lng) };

export class OrderRepository {
  async findOrdersByUserId(userId) {
    const client = await pool.connect();
    try {
      const query = `
        SELECT id, restaurant_id as "restaurantId", status, total, merchant_accepted_at as "merchantAcceptedAt", created_at as "createdAt",
          service_type as "serviceType", city_id as "cityId", driver_id as "driverId", stuck
        FROM orders
        WHERE user_id = $1
        ORDER BY created_at DESC
      `;
      const result = await client.query(query, [userId]);
      return result.rows;
    } finally {
      client.release();
    }
  }

  async findOrdersByRestaurantId(restaurantId) {
    const client = await pool.connect();
    try {
      const query = `
        SELECT id, user_id as "userId", restaurant_id as "restaurantId", status, total, merchant_accepted_at as "merchantAcceptedAt", created_at as "createdAt",
          service_type as "serviceType", city_id as "cityId", driver_id as "driverId", stuck
        FROM orders
        WHERE restaurant_id = $1
        ORDER BY created_at DESC
      `;
      const result = await client.query(query, [restaurantId]);
      return result.rows;
    } finally {
      client.release();
    }
  }

  async findOrderDetailById(orderId) {
    const client = await pool.connect();
    try {
      const query = `
        SELECT 
          o.id, o.user_id, o.restaurant_id, o.status, 
          o.subtotal, o.delivery_fee, o.tax, o.discount, o.total, o.created_at, o.payment_method,
          o.payment_status, o.inventory_status, o.merchant_accepted_at,
          o.service_type, o.city_id, o.pickup_lat, o.pickup_lng, o.dropoff_lat, o.dropoff_lng,
          o.distance_m, o.surge_multiplier, o.driver_id, o.stuck, r.name AS restaurant_name,
          (
            SELECT COALESCE(json_agg(ur.user_id), '[]'::json)
            FROM user_restaurants ur
            WHERE ur.restaurant_id = o.restaurant_id
          ) as merchant_user_ids,
          (
            SELECT COALESCE(json_agg(json_build_object(
              'from', h.previous_status, 'to', h.new_status, 'actorRole', h.actor_role,
              'reason', h.note, 'at', h.changed_at
            ) ORDER BY h.changed_at), '[]'::json)
            FROM order_status_history h
            WHERE h.order_id = o.id
          ) as history,
          (
            SELECT json_build_object(
              'id', d.id,
              'driverId', d.driver_id,
              'status', d.status,
              'driverName', u.full_name,
              'driverPhone', u.phone
            )
            FROM delivery d
            LEFT JOIN users u ON d.driver_id = u.id
            WHERE d.order_id = o.id
            LIMIT 1
          ) as delivery,
          (
            SELECT COALESCE(json_agg(
              json_build_object(
                'code', p.code,
                'discountValue', pu.discount_value
              )
            ), '[]'::json)
            FROM promotion_usages pu
            JOIN promotions p ON pu.promotion_id = p.id
            WHERE pu.order_id = o.id
          ) as promotions,
          COALESCE(
            json_agg(
              json_build_object(
                'id', oi.id,
                'menuItemId', oi.menu_item_id,
                'quantity', oi.quantity,
                'itemName', oi.item_name,
                'itemPrice', oi.item_price
              )
            ) FILTER (WHERE oi.id IS NOT NULL), 
            '[]'::json
          ) as items
        FROM orders o
        LEFT JOIN order_items oi ON o.id = oi.order_id
        LEFT JOIN restaurants r ON r.id = o.restaurant_id
        WHERE o.id = $1
        GROUP BY o.id, r.name
      `;
      const result = await client.query(query, [orderId]);
      if (result.rows.length === 0) return null;

      const row = result.rows[0];
      return {
        id: row.id,
        userId: row.user_id,
        customerId: row.user_id,
        driverId: row.driver_id ?? row.delivery?.driverId ?? null,
        serviceType: row.service_type || 'FOOD',
        cityId: row.city_id ?? null,
        pickup: point(row.pickup_lat, row.pickup_lng),
        dropoff: point(row.dropoff_lat, row.dropoff_lng),
        distanceM: row.distance_m ?? null,
        surgeMultiplier: row.surge_multiplier == null ? 1 : Number(row.surge_multiplier),
        stuck: !!row.stuck,
        paymentMethod: row.payment_method ?? null,
        restaurantName: row.restaurant_name ?? null,
        merchantUserIds: row.merchant_user_ids || [],
        merchantAcceptedAt: row.merchant_accepted_at,
        paymentStatus: row.payment_status,
        inventoryStatus: row.inventory_status,
        delivery: row.delivery || null,
        restaurantId: row.restaurant_id,
        status: row.status,
        subtotal: row.subtotal,
        deliveryFee: row.delivery_fee,
        tax: row.tax,
        discount: row.discount,
        total: row.total,
        createdAt: row.created_at,
        items: row.items,
        history: row.history || [],
      };
    } finally {
      client.release();
    }
  }

  async updateOrderStatus(orderId, status) {
    const client = await pool.connect();
    try {
      const query = `
        UPDATE orders
        SET status = $2, updated_at = NOW()
        WHERE id = $1
        RETURNING id, status
      `;
      const result = await client.query(query, [orderId, status]);
      if (result.rows.length === 0) return null;
      return result.rows[0];
    } finally {
      client.release();
    }
  }

  // --- SAGA EVALUATOR METHODS ---

  async findByIdForUpdate(trx, orderId) {
    const result = await trx.query(
      `SELECT id, user_id, restaurant_id, status, total, delivery_fee, payment_method, payment_status,
              inventory_status, merchant_accepted_at, service_type, city_id, pickup_lat, pickup_lng,
              dropoff_lat, dropoff_lng, driver_id, dispatch_fencing_token, surge_multiplier, stuck
       FROM orders WHERE id = $1 FOR UPDATE`,
      [orderId],
    );
    return result.rows[0] || null;
  }

  async markMerchantAccepted(trx, orderId) {
    await trx.query(
      `UPDATE orders SET merchant_accepted_at = COALESCE(merchant_accepted_at, NOW()), search_started_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [orderId],
    );
  }

  async setFact(trx, orderId, column, value) {
    if (!['payment_status', 'inventory_status'].includes(column)) throw new Error('bad column');
    await trx.query(`UPDATE orders SET ${column} = $2, updated_at = NOW() WHERE id = $1`, [
      orderId,
      value,
    ]);
  }

  /** Dispatch-owned columns. driverId: undefined keeps, null clears. Caller holds the row lock. */
  async setDispatch(trx, orderId, { driverId, fencingToken, searchStarted, stuck } = {}) {
    const sets = [];
    const vals = [orderId];
    const add = (col, v) => {
      vals.push(v);
      sets.push(`${col} = $${vals.length}`);
    };
    if (driverId !== undefined) add('driver_id', driverId);
    if (fencingToken != null) add('dispatch_fencing_token', fencingToken);
    if (stuck !== undefined) add('stuck', stuck);
    if (searchStarted) sets.push('search_started_at = NOW()');
    if (!sets.length) return;
    await trx.query(`UPDATE orders SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, vals);
  }

  async createRideOrder(trx, o) {
    const { rows } = await trx.query(
      `INSERT INTO orders (
         user_id, restaurant_id, service_type, status, subtotal, delivery_fee, tax, discount, total,
         currency, payment_method, payment_status, inventory_status, city_id,
         pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, distance_m, surge_multiplier, search_started_at
       ) VALUES ($1, NULL, 'RIDE', 'CREATED', $2, $2, 0, 0, $2, 'VND', 'cash', 'COD_PENDING', 'NONE',
                 $3, $4, $5, $6, $7, $8, $9, NOW())
       RETURNING id`,
      [
        o.userId,
        o.fareVnd,
        o.cityId,
        o.pickup.lat,
        o.pickup.lng,
        o.dropoff.lat,
        o.dropoff.lng,
        o.distanceM,
        o.surgeMultiplier,
      ],
    );
    return rows[0].id;
  }

  /** Orders waiting for a driver, shaped for the dispatch-service poller. */
  async findSearching() {
    const { rows } = await pool.query(
      `SELECT o.id, o.city_id, o.service_type, o.pickup_lat, o.pickup_lng, o.dropoff_lat,
              o.dropoff_lng, o.distance_m, o.delivery_fee, o.total, o.payment_method,
              o.search_started_at, r.name AS restaurant_name
       FROM orders o LEFT JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.status = 'SEARCHING_DRIVER'
       ORDER BY o.search_started_at NULLS LAST`,
    );
    return rows.map((o) => ({
      orderId: o.id,
      cityId: o.city_id,
      serviceType: o.service_type,
      pickup: point(o.pickup_lat, o.pickup_lng),
      dropoff: point(o.dropoff_lat, o.dropoff_lng),
      distanceM: o.distance_m,
      fareVnd: Number(o.service_type === 'RIDE' ? o.total : o.delivery_fee),
      cashVnd: isCash(o.payment_method) ? Number(o.total) : 0,
      restaurantName: o.restaurant_name ?? null,
      searchStartedAtMs: o.search_started_at ? new Date(o.search_started_at).getTime() : null,
    }));
  }

  async getAllOrders({ status, page = 1, limit = 50 } = {}) {
    const offset = (page - 1) * limit;
    let query = `
      SELECT id, user_id as "userId", restaurant_id as "restaurantId", status, total, merchant_accepted_at as "merchantAcceptedAt", created_at as "createdAt", updated_at as "updatedAt",
        service_type as "serviceType", city_id as "cityId", driver_id as "driverId", stuck
      FROM orders
    `;
    const params = [];
    let paramCount = 0;

    if (status) {
      paramCount++;
      query += ` WHERE status = $${paramCount}`;
      params.push(status);
    }

    query += ` ORDER BY created_at DESC LIMIT $${paramCount + 1} OFFSET $${paramCount + 2}`;
    params.push(limit, offset);

    const { rows } = await pool.query(query, params);
    return rows;
  }

  async findById(orderId) {
    const { rows } = await pool.query(
      'SELECT id, user_id as "userId", restaurant_id as "restaurantId", status, subtotal, delivery_fee as "deliveryFee", tax, discount, total, created_at as "createdAt", updated_at as "updatedAt" FROM orders WHERE id = $1',
      [orderId],
    );
    return rows[0] || null;
  }

  async getAdminStats() {
    const { rows } = await pool.query(`
      SELECT 
        -- Support Metrics
        (SELECT COUNT(*) FROM support_tickets) AS total_tickets,
        (SELECT COUNT(*) FROM support_tickets WHERE status = 'OPEN') AS open_tickets,
        (SELECT COUNT(*) FROM support_tickets WHERE status = 'CLOSED') AS closed_tickets,
        
        -- Promotion Metrics
        (SELECT COUNT(*) FROM promotions) AS total_promotions,
        (SELECT COUNT(*) FROM promotions WHERE is_active = true) AS active_promotions,
        (SELECT COUNT(*) FROM promotions WHERE promotion_type = 'merchant' AND approval_status = 'PENDING') AS pending_voucher_approvals,
        
        -- Platform Health & User Metrics
        (SELECT COUNT(*) FROM restaurants) AS total_restaurants,
        (SELECT COUNT(*) FROM restaurants WHERE is_active = true) AS active_restaurants,
        (SELECT COUNT(*) FROM users WHERE role = 'customer') AS total_customers,
        (SELECT COUNT(*) FROM users WHERE role = 'driver') AS total_drivers,
        (SELECT COUNT(*) FROM users WHERE role = 'merchant') AS total_merchants
    `);
    return (
      rows[0] || {
        total_tickets: 0,
        open_tickets: 0,
        closed_tickets: 0,
        total_promotions: 0,
        active_promotions: 0,
        pending_voucher_approvals: 0,
        total_restaurants: 0,
        active_restaurants: 0,
        total_customers: 0,
        total_drivers: 0,
        total_merchants: 0,
      }
    );
  }

  async getMerchantStats(restaurantId) {
    const { rows: generalStats } = await pool.query(
      `
      SELECT 
        (SELECT COUNT(*) FROM orders WHERE restaurant_id = $1) AS total_orders,
        (SELECT COALESCE(SUM(total), 0) FROM orders WHERE restaurant_id = $1 AND status = 'DELIVERED') AS total_revenue
    `,
      [restaurantId],
    );

    const { rows: revenueByDay } = await pool.query(
      `
      SELECT TO_CHAR(created_at, 'YYYY-MM-DD') as date, COALESCE(SUM(total), 0) as revenue
      FROM orders
      WHERE restaurant_id = $1 AND status = 'DELIVERED' AND created_at >= NOW() - INTERVAL '30 days'
      GROUP BY TO_CHAR(created_at, 'YYYY-MM-DD')
      ORDER BY date ASC
    `,
      [restaurantId],
    );

    const { rows: revenueByMonth } = await pool.query(
      `
      SELECT TO_CHAR(created_at, 'YYYY-MM') as month, COALESCE(SUM(total), 0) as revenue
      FROM orders
      WHERE restaurant_id = $1 AND status = 'DELIVERED' AND created_at >= NOW() - INTERVAL '12 months'
      GROUP BY TO_CHAR(created_at, 'YYYY-MM')
      ORDER BY month ASC
    `,
      [restaurantId],
    );

    return {
      total_orders: generalStats[0]?.total_orders || 0,
      total_revenue: generalStats[0]?.total_revenue || 0,
      revenue_by_day: revenueByDay,
      revenue_by_month: revenueByMonth,
    };
  }
}

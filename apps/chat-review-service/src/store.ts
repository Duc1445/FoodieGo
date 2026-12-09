import pg from 'pg';

export interface Message { id: string; orderId: string; senderId: string; senderRole: string; text: string; createdAt: string }
export interface Review { id: string; userId: string; restaurantId: string | null; driverId: string | null; targetType: string; orderId: string | null; rating: number; comment: string | null; isActive: boolean; createdAt: string; updatedAt: string }

export interface Store {
  listMessages(orderId: string): Promise<Message[]>;
  addMessage(m: { orderId: string; senderId: string; senderRole: string; text: string }): Promise<Message>;
  /** returns null when the order already has a review */
  addReview(r: { userId: string; restaurantId: string | null; driverId: string | null; targetType: string; orderId: string; rating: number; comment: string | null }): Promise<Review | null>;
  listDriverReviews(driverId: string, limit: number, offset: number): Promise<Review[]>;
  driverRating(driverId: string): Promise<{ averageRating: number; totalReviews: number }>;
  listReviews(restaurantId: string, limit: number, offset: number): Promise<Review[]>;
  reviewByOrder(orderId: string): Promise<Review | null>;
  rating(restaurantId: string): Promise<{ averageRating: number; totalReviews: number }>;
}

const msgSql = `id, order_id AS "orderId", sender_id AS "senderId", sender_role AS "senderRole", text, created_at AS "createdAt"`;
const revSql = `id, user_id AS "userId", restaurant_id AS "restaurantId", driver_id AS "driverId", target_type AS "targetType", order_id AS "orderId", rating, comment, is_active AS "isActive", created_at AS "createdAt", updated_at AS "updatedAt"`;

export function pgStore(pool: pg.Pool): Store {
  return {
    async listMessages(orderId) {
      return (await pool.query(`SELECT ${msgSql} FROM chat_review.messages WHERE order_id = $1 ORDER BY created_at, id`, [orderId])).rows;
    },
    async addMessage(m) {
      return (await pool.query(
        `INSERT INTO chat_review.messages (order_id, sender_id, sender_role, text) VALUES ($1,$2,$3,$4) RETURNING ${msgSql}`,
        [m.orderId, m.senderId, m.senderRole, m.text])).rows[0];
    },
    async addReview(r) {
      const { rows } = await pool.query(
        `INSERT INTO chat_review.reviews (user_id, restaurant_id, driver_id, target_type, order_id, rating, comment) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (order_id, target_type) DO NOTHING RETURNING ${revSql}`,
        [r.userId, r.restaurantId, r.driverId, r.targetType, r.orderId, r.rating, r.comment]);
      return rows[0] ?? null;
    },
    async listReviews(restaurantId, limit, offset) {
      return (await pool.query(
        `SELECT ${revSql} FROM chat_review.reviews WHERE restaurant_id = $1 AND is_active ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
        [restaurantId, limit, offset])).rows;
    },
    async listDriverReviews(driverId, limit, offset) {
      return (await pool.query(
        `SELECT ${revSql} FROM chat_review.reviews WHERE driver_id = $1 AND target_type = 'DRIVER' AND is_active ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
        [driverId, limit, offset])).rows;
    },
    async driverRating(driverId) {
      return (await pool.query(
        `SELECT COALESCE(ROUND(AVG(rating), 2), 0)::float AS "averageRating", COUNT(*)::int AS "totalReviews"
         FROM chat_review.reviews WHERE driver_id = $1 AND target_type = 'DRIVER' AND is_active`, [driverId])).rows[0];
    },
    async rating(restaurantId) {
      return (await pool.query(
        `SELECT COALESCE(ROUND(AVG(rating), 2), 0)::float AS "averageRating", COUNT(*)::int AS "totalReviews"
         FROM chat_review.reviews WHERE restaurant_id = $1 AND is_active`, [restaurantId])).rows[0];
    },
    async reviewByOrder(orderId) {
      return (await pool.query(`SELECT ${revSql} FROM chat_review.reviews WHERE order_id = $1 AND is_active`, [orderId])).rows[0] ?? null;
    },
  };
}

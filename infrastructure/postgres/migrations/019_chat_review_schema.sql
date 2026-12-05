-- M4: chat-review-service schema. No foreign keys to other services' tables (Option 2A).
CREATE SCHEMA IF NOT EXISTS chat_review;

CREATE TABLE IF NOT EXISTS chat_review.messages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id    UUID NOT NULL,
  sender_id   TEXT NOT NULL,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('customer','driver','merchant','admin')),
  text        TEXT NOT NULL CHECK (char_length(text) BETWEEN 1 AND 1000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_order ON chat_review.messages(order_id, created_at);

CREATE TABLE IF NOT EXISTS chat_review.reviews (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       TEXT NOT NULL,
  restaurant_id UUID NOT NULL,
  order_id      UUID UNIQUE,
  rating        INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment       TEXT CHECK (char_length(comment) <= 2000),
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_reviews_restaurant ON chat_review.reviews(restaurant_id, created_at DESC);

-- One-off copy of legacy reviews (data only, no FK). Idempotent.
DO $$
BEGIN
  IF to_regclass('public.reviews') IS NOT NULL THEN
    INSERT INTO chat_review.reviews (id, user_id, restaurant_id, order_id, rating, comment, is_active, created_at, updated_at)
    SELECT id, user_id::text, restaurant_id, order_id, rating, comment, is_active, created_at, updated_at
    FROM public.reviews
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

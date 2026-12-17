-- MemoryGarden: Paddle Billing (MoR) isolated subscription & customer schema
-- Additive migration — strictly isolated from private sanctuary/memory data.
-- DO NOT run destructively; apply manually in Neon SQL Editor after review.
--
-- Privacy boundary:
--   - No foreign keys or columns referencing private memories, photos, or reflections.
--   - Keys on opaque local/linked user_id (8-64 chars) only.
--   - Transaction-local Row-Level Security (RLS) restricts user-scoped reads to
--     `current_setting('app.current_user_id', true)`.

CREATE TABLE IF NOT EXISTS mg_billing_customer (
  user_id TEXT PRIMARY KEY,
  paddle_customer_id TEXT NOT NULL UNIQUE,
  paddle_environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (paddle_environment IN ('sandbox', 'production')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mg_billing_customer_user_len CHECK (char_length(user_id) BETWEEN 8 AND 64)
);

CREATE TABLE IF NOT EXISTS mg_billing_subscription (
  paddle_subscription_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  paddle_customer_id TEXT NOT NULL,
  price_id TEXT NOT NULL,
  plan_interval TEXT NOT NULL CHECK (plan_interval IN ('month', 'year')),
  status TEXT NOT NULL CHECK (status IN ('active', 'trialing', 'past_due', 'paused', 'canceled')),
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  paddle_environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (paddle_environment IN ('sandbox', 'production')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mg_billing_sub_user_len CHECK (char_length(user_id) BETWEEN 8 AND 64)
);

CREATE INDEX IF NOT EXISTS mg_billing_sub_user_idx
  ON mg_billing_subscription (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS mg_billing_sub_customer_idx
  ON mg_billing_subscription (paddle_customer_id);

CREATE TABLE IF NOT EXISTS mg_billing_webhook_event (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable and force Row-Level Security on user-owned billing tables.
-- User-scoped API queries MUST wrap reads in a transaction with:
--   SELECT set_config('app.current_user_id', $1, true);
-- Webhook / system writes MUST set:
--   SELECT set_config('app.billing_role', 'webhook_writer', true);
ALTER TABLE mg_billing_customer ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_billing_customer FORCE ROW LEVEL SECURITY;

ALTER TABLE mg_billing_subscription ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_billing_subscription FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mg_billing_customer_owner_read ON mg_billing_customer;
CREATE POLICY mg_billing_customer_owner_read
  ON mg_billing_customer
  FOR SELECT
  USING (
    user_id = current_setting('app.current_user_id', true)
    OR current_setting('app.billing_role', true) = 'webhook_writer'
  );

DROP POLICY IF EXISTS mg_billing_customer_webhook_write ON mg_billing_customer;
CREATE POLICY mg_billing_customer_webhook_write
  ON mg_billing_customer
  FOR ALL
  USING (current_setting('app.billing_role', true) = 'webhook_writer')
  WITH CHECK (current_setting('app.billing_role', true) = 'webhook_writer');

DROP POLICY IF EXISTS mg_billing_subscription_owner_read ON mg_billing_subscription;
CREATE POLICY mg_billing_subscription_owner_read
  ON mg_billing_subscription
  FOR SELECT
  USING (
    user_id = current_setting('app.current_user_id', true)
    OR current_setting('app.billing_role', true) = 'webhook_writer'
  );

DROP POLICY IF EXISTS mg_billing_subscription_webhook_write ON mg_billing_subscription;
CREATE POLICY mg_billing_subscription_webhook_write
  ON mg_billing_subscription
  FOR ALL
  USING (current_setting('app.billing_role', true) = 'webhook_writer')
  WITH CHECK (current_setting('app.billing_role', true) = 'webhook_writer');

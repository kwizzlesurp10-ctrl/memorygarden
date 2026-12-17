import { isValidUserId } from '../../lib/api-ids.js'
import type { SqlTag } from '../../lib/account-linking.js'
import { kvGet, kvSet, type KvEnv } from './kv.js'
import type { PaddleEnvName } from './paddle.js'

export type BillingSubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'paused'
  | 'canceled'

export type BillingPlanInterval = 'month' | 'year'

export interface StoredPaddleCustomer {
  userId: string
  paddleCustomerId: string
  environment: PaddleEnvName
  updatedAt: string
}

export interface StoredPaddleSubscription {
  userId: string
  paddleCustomerId: string
  paddleSubscriptionId: string
  priceId: string
  planInterval: BillingPlanInterval
  status: BillingSubscriptionStatus
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  environment: PaddleEnvName
  updatedAt: string
}

export interface SubscriptionSummary {
  tier: 'free' | 'sanctuary'
  active: boolean
  status: BillingSubscriptionStatus | 'none'
  planInterval: BillingPlanInterval | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  hasPortalAccess: boolean
  /** Sanctuary invariant: existing memories and exports always remain accessible. */
  gracefulReadOnlyAccess: true
  updatedAt: string
}

const VALID_STATUSES: ReadonlySet<string> = new Set([
  'active',
  'trialing',
  'past_due',
  'paused',
  'canceled',
])

export function normalizeSubscriptionStatus(raw: unknown): BillingSubscriptionStatus {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (VALID_STATUSES.has(s)) {
    return s as BillingSubscriptionStatus
  }
  return 'canceled'
}

export function extractCustomUserId(customData: unknown): string | null {
  if (!customData || typeof customData !== 'object') return null
  const record = customData as Record<string, unknown>
  const candidate =
    typeof record.userId === 'string'
      ? record.userId
      : typeof record.user_id === 'string'
        ? record.user_id
        : null
  if (!candidate) return null
  const trimmed = candidate.trim()
  return isValidUserId(trimmed) ? trimmed : null
}

export function isSubscriptionEntitled(status: BillingSubscriptionStatus): boolean {
  return status === 'active' || status === 'trialing'
}

export function deriveSubscriptionSummary(
  subscription: StoredPaddleSubscription | null,
  customer: StoredPaddleCustomer | null = null,
): SubscriptionSummary {
  const now = new Date().toISOString()
  if (!subscription) {
    return {
      tier: 'free',
      active: false,
      status: 'none',
      planInterval: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      hasPortalAccess: Boolean(customer?.paddleCustomerId),
      gracefulReadOnlyAccess: true,
      updatedAt: customer?.updatedAt ?? now,
    }
  }

  const active = isSubscriptionEntitled(subscription.status)
  return {
    tier: active ? 'sanctuary' : 'free',
    active,
    status: subscription.status,
    planInterval: subscription.planInterval,
    currentPeriodEnd: subscription.currentPeriodEnd,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
    hasPortalAccess: Boolean(subscription.paddleCustomerId || customer?.paddleCustomerId),
    gracefulReadOnlyAccess: true,
    updatedAt: subscription.updatedAt,
  }
}

// Strictly isolated KV key namespace — never overlaps `mg:user:<id>` sanctuary docs.
function billingSubKey(userId: string): string {
  return `mg:billing:paddle:sub:${userId}`
}

function billingCustomerByUserKey(userId: string): string {
  return `mg:billing:paddle:cust-by-user:${userId}`
}

function billingUserByCustomerKey(paddleCustomerId: string): string {
  return `mg:billing:paddle:user-by-cust:${paddleCustomerId}`
}

function billingEventKey(eventId: string): string {
  return `mg:billing:paddle:event:${eventId}`
}

export async function hasProcessedPaddleEvent(
  eventId: string,
  kv: KvEnv | null,
  sql: SqlTag | null,
): Promise<boolean> {
  if (kv) {
    const raw = await kvGet(kv, billingEventKey(eventId))
    if (raw === '1') return true
  }
  if (sql) {
    try {
      const rows = (await sql`
        SELECT event_id FROM mg_billing_webhook_event WHERE event_id = ${eventId} LIMIT 1
      `) as Array<{ event_id: string }>
      if (rows.length > 0) return true
    } catch {
      // Table may not be migrated yet; KV remains authoritative fallback.
    }
  }
  return false
}

export async function markPaddleEventProcessed(
  eventId: string,
  eventType: string,
  kv: KvEnv | null,
  sql: SqlTag | null,
): Promise<void> {
  if (kv) {
    await kvSet(kv, billingEventKey(eventId), '1')
  }
  if (sql) {
    try {
      await sql`
        INSERT INTO mg_billing_webhook_event (event_id, event_type)
        VALUES (${eventId}, ${eventType})
        ON CONFLICT (event_id) DO NOTHING
      `
    } catch {
      // Table not migrated yet — ignore when KV fallback already succeeded.
    }
  }
}

export async function upsertBillingCustomer(
  customer: StoredPaddleCustomer,
  kv: KvEnv | null,
  sql: SqlTag | null,
): Promise<boolean> {
  let persisted = false
  if (kv) {
    const ok1 = await kvSet(kv, billingCustomerByUserKey(customer.userId), JSON.stringify(customer))
    const ok2 = await kvSet(kv, billingUserByCustomerKey(customer.paddleCustomerId), customer.userId)
    persisted = ok1 && ok2
  }
  if (sql) {
    try {
      await sql`
        WITH ctx AS MATERIALIZED (
          SELECT set_config('app.billing_role', 'webhook_writer', true)
        )
        INSERT INTO mg_billing_customer (user_id, paddle_customer_id, paddle_environment, updated_at)
        SELECT ${customer.userId}, ${customer.paddleCustomerId}, ${customer.environment}, now()
        FROM ctx
        ON CONFLICT (user_id) DO UPDATE SET
          paddle_customer_id = EXCLUDED.paddle_customer_id,
          paddle_environment = EXCLUDED.paddle_environment,
          updated_at = now()
      `
      persisted = true
    } catch {
      // Allow KV-only deployments before SQL migration 002 is applied.
    }
  }
  return persisted
}

export async function resolveUserIdByPaddleCustomer(
  paddleCustomerId: string,
  kv: KvEnv | null,
  sql: SqlTag | null,
): Promise<string | null> {
  if (kv) {
    const fromKv = await kvGet(kv, billingUserByCustomerKey(paddleCustomerId))
    if (fromKv && isValidUserId(fromKv)) return fromKv
  }
  if (sql) {
    try {
      const rows = (await sql`
        WITH ctx AS MATERIALIZED (
          SELECT set_config('app.billing_role', 'webhook_writer', true)
        )
        SELECT c.user_id
        FROM mg_billing_customer c, ctx
        WHERE c.paddle_customer_id = ${paddleCustomerId}
        LIMIT 1
      `) as Array<{ user_id: string }>
      const id = rows[0]?.user_id
      if (id && isValidUserId(id)) return id
    } catch {
      // Ignore if SQL table not yet applied.
    }
  }
  return null
}

export async function upsertBillingSubscription(
  subscription: StoredPaddleSubscription,
  kv: KvEnv | null,
  sql: SqlTag | null,
): Promise<boolean> {
  let persisted = false
  if (kv) {
    const ok = await kvSet(kv, billingSubKey(subscription.userId), JSON.stringify(subscription))
    if (subscription.paddleCustomerId) {
      await kvSet(kv, billingUserByCustomerKey(subscription.paddleCustomerId), subscription.userId)
      await kvSet(
        kv,
        billingCustomerByUserKey(subscription.userId),
        JSON.stringify({
          userId: subscription.userId,
          paddleCustomerId: subscription.paddleCustomerId,
          environment: subscription.environment,
          updatedAt: subscription.updatedAt,
        } satisfies StoredPaddleCustomer),
      )
    }
    persisted = ok
  }
  if (sql) {
    try {
      await sql`
        WITH ctx AS MATERIALIZED (
          SELECT set_config('app.billing_role', 'webhook_writer', true)
        )
        INSERT INTO mg_billing_subscription (
          paddle_subscription_id,
          user_id,
          paddle_customer_id,
          price_id,
          plan_interval,
          status,
          current_period_end,
          cancel_at_period_end,
          paddle_environment,
          updated_at
        )
        SELECT
          ${subscription.paddleSubscriptionId},
          ${subscription.userId},
          ${subscription.paddleCustomerId},
          ${subscription.priceId},
          ${subscription.planInterval},
          ${subscription.status},
          ${subscription.currentPeriodEnd},
          ${subscription.cancelAtPeriodEnd},
          ${subscription.environment},
          now()
        FROM ctx
        ON CONFLICT (paddle_subscription_id) DO UPDATE SET
          price_id = EXCLUDED.price_id,
          plan_interval = EXCLUDED.plan_interval,
          status = EXCLUDED.status,
          current_period_end = EXCLUDED.current_period_end,
          cancel_at_period_end = EXCLUDED.cancel_at_period_end,
          paddle_environment = EXCLUDED.paddle_environment,
          updated_at = now()
      `
      persisted = true
    } catch {
      // Allow KV-only deployments before SQL migration 002 is applied.
    }
  }
  return persisted
}

export async function readBillingStateForUser(
  userId: string,
  kv: KvEnv | null,
  sql: SqlTag | null,
): Promise<{
  subscription: StoredPaddleSubscription | null
  customer: StoredPaddleCustomer | null
}> {
  if (sql) {
    try {
      const subRows = (await sql`
        WITH ctx AS MATERIALIZED (
          SELECT set_config('app.current_user_id', ${userId}, true)
        )
        SELECT
          s.paddle_subscription_id,
          s.user_id,
          s.paddle_customer_id,
          s.price_id,
          s.plan_interval,
          s.status,
          s.current_period_end,
          s.cancel_at_period_end,
          s.paddle_environment,
          s.updated_at
        FROM mg_billing_subscription s, ctx
        WHERE s.user_id = ${userId}
        ORDER BY s.updated_at DESC
        LIMIT 1
      `) as Array<{
        paddle_subscription_id: string
        user_id: string
        paddle_customer_id: string
        price_id: string
        plan_interval: BillingPlanInterval
        status: BillingSubscriptionStatus
        current_period_end: string | null
        cancel_at_period_end: boolean
        paddle_environment: PaddleEnvName
        updated_at: string
      }>

      const custRows = (await sql`
        WITH ctx AS MATERIALIZED (
          SELECT set_config('app.current_user_id', ${userId}, true)
        )
        SELECT c.user_id, c.paddle_customer_id, c.paddle_environment, c.updated_at
        FROM mg_billing_customer c, ctx
        WHERE c.user_id = ${userId}
        LIMIT 1
      `) as Array<{
        user_id: string
        paddle_customer_id: string
        paddle_environment: PaddleEnvName
        updated_at: string
      }>

      const row = subRows[0]
      const custRow = custRows[0]
      if (row || custRow) {
        return {
          subscription: row
            ? {
                userId: row.user_id,
                paddleCustomerId: row.paddle_customer_id,
                paddleSubscriptionId: row.paddle_subscription_id,
                priceId: row.price_id,
                planInterval: row.plan_interval === 'year' ? 'year' : 'month',
                status: normalizeSubscriptionStatus(row.status),
                currentPeriodEnd: row.current_period_end
                  ? new Date(row.current_period_end).toISOString()
                  : null,
                cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
                environment: row.paddle_environment === 'production' ? 'production' : 'sandbox',
                updatedAt: new Date(row.updated_at).toISOString(),
              }
            : null,
          customer: custRow
            ? {
                userId: custRow.user_id,
                paddleCustomerId: custRow.paddle_customer_id,
                environment: custRow.paddle_environment === 'production' ? 'production' : 'sandbox',
                updatedAt: new Date(custRow.updated_at).toISOString(),
              }
            : null,
        }
      }
    } catch {
      // Fall back to KV if Neon table is not migrated yet.
    }
  }

  let subscription: StoredPaddleSubscription | null = null
  let customer: StoredPaddleCustomer | null = null

  if (kv) {
    const rawSub = await kvGet(kv, billingSubKey(userId))
    if (rawSub) {
      try {
        subscription = JSON.parse(rawSub) as StoredPaddleSubscription
      } catch {
        subscription = null
      }
    }
    const rawCust = await kvGet(kv, billingCustomerByUserKey(userId))
    if (rawCust) {
      try {
        customer = JSON.parse(rawCust) as StoredPaddleCustomer
      } catch {
        customer = null
      }
    }
  }

  return { subscription, customer }
}

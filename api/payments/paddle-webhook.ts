import { EventName } from '@paddle/paddle-node-sdk'
import { getNeonSql } from '../lib/db.js'
import { getKvEnv } from './lib/kv.js'
import {
  clientIpFromRequest,
  createPaddleClient,
  getPaddleWebhookSecret,
  isPaddleWebhookIp,
  resolvePaddleEnv,
  resolvePaddlePlanInterval,
} from './lib/paddle.js'
import {
  extractCustomUserId,
  hasProcessedPaddleEvent,
  markPaddleEventProcessed,
  normalizeSubscriptionStatus,
  resolveUserIdByPaddleCustomer,
  upsertBillingCustomer,
  upsertBillingSubscription,
} from './lib/paddle-subscriptions.js'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

/**
 * Node.js Vercel Serverless Function (Web Fetch signature — raw body preserved unparsed).
 * Verifies `Paddle-Signature` (`ts=...;h1=...`, HMAC-SHA256, 5s replay tolerance) via
 * `@paddle/paddle-node-sdk` `paddle.webhooks.unmarshal(rawBody, secretKey, signature)`.
 */
export async function POST(req: Request): Promise<Response> {
  const envName = resolvePaddleEnv()

  if (process.env.PADDLE_ENFORCE_WEBHOOK_IP?.trim().toLowerCase() === 'true') {
    const { allowed, sourceAvailable } = await isPaddleWebhookIp(
      clientIpFromRequest(req),
      envName,
    )
    if (!sourceAvailable) {
      return jsonResponse(503, { error: 'Paddle IP allowlist unavailable' })
    }
    if (!allowed) {
      return jsonResponse(403, { error: 'Forbidden' })
    }
  }

  const paddle = createPaddleClient()
  const webhookSecret = getPaddleWebhookSecret()
  if (!paddle || !webhookSecret) {
    return jsonResponse(503, { error: 'Paddle webhook is not configured' })
  }

  const kv = getKvEnv()
  const sql = getNeonSql()
  if (!kv && !sql) {
    return jsonResponse(503, { error: 'Billing storage is not configured' })
  }

  const signature = req.headers.get('paddle-signature') ?? ''
  if (!signature) {
    return jsonResponse(400, { error: 'Missing Paddle-Signature header' })
  }

  // Exact raw request body required for HMAC verification.
  const rawBody = await req.text()

  let eventData: Awaited<ReturnType<typeof paddle.webhooks.unmarshal>>
  try {
    eventData = await paddle.webhooks.unmarshal(rawBody, webhookSecret, signature)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid webhook signature'
    console.error('Paddle webhook verification failed:', message)
    return jsonResponse(400, { error: 'Invalid signature' })
  }

  const eventId = eventData.eventId
  const eventType = eventData.eventType

  if (await hasProcessedPaddleEvent(eventId, kv, sql)) {
    return jsonResponse(200, { received: true, duplicate: true })
  }

  const now = new Date().toISOString()
  const data = asRecord(eventData.data)

  if (
    eventType === EventName.CustomerCreated ||
    eventType === EventName.CustomerUpdated
  ) {
    const customerId = asString(data.id)
    const userId = extractCustomUserId(data.customData)
    if (customerId && userId) {
      const saved = await upsertBillingCustomer(
        {
          userId,
          paddleCustomerId: customerId,
          environment: envName,
          updatedAt: now,
        },
        kv,
        sql,
      )
      if (!saved) {
        return jsonResponse(500, { error: 'Failed to persist billing customer' })
      }
    }
  } else if (
    eventType === EventName.SubscriptionCreated ||
    eventType === EventName.SubscriptionUpdated ||
    eventType === EventName.SubscriptionActivated ||
    eventType === EventName.SubscriptionCanceled ||
    eventType === EventName.SubscriptionPaused ||
    eventType === EventName.SubscriptionPastDue
  ) {
    const subscriptionId = asString(data.id)
    const customerId = asString(data.customerId)
    const userId =
      extractCustomUserId(data.customData) ??
      (customerId ? await resolveUserIdByPaddleCustomer(customerId, kv, sql) : null)

    if (subscriptionId && customerId && userId) {
      const items = Array.isArray(data.items) ? data.items : []
      const firstItem = asRecord(items[0])
      const priceObj = asRecord(firstItem.price)
      const priceId = asString(priceObj.id) ?? 'unknown'
      const billingCycle = asRecord(priceObj.billingCycle ?? data.billingCycle)
      const planInterval = resolvePaddlePlanInterval(priceId, asString(billingCycle.interval))

      const currentBillingPeriod = asRecord(data.currentBillingPeriod)
      const currentPeriodEnd = asString(currentBillingPeriod.endsAt)
      const scheduledChange = asRecord(data.scheduledChange)
      const cancelAtPeriodEnd = asString(scheduledChange.action) === 'cancel'

      const saved = await upsertBillingSubscription(
        {
          userId,
          paddleCustomerId: customerId,
          paddleSubscriptionId: subscriptionId,
          priceId,
          planInterval,
          status: normalizeSubscriptionStatus(data.status),
          currentPeriodEnd,
          cancelAtPeriodEnd,
          environment: envName,
          updatedAt: now,
        },
        kv,
        sql,
      )
      if (!saved) {
        return jsonResponse(500, { error: 'Failed to persist subscription update' })
      }
    }
  } else if (eventType === EventName.TransactionCompleted) {
    const customerId = asString(data.customerId)
    const subscriptionId = asString(data.subscriptionId)
    const userId =
      extractCustomUserId(data.customData) ??
      (customerId ? await resolveUserIdByPaddleCustomer(customerId, kv, sql) : null)

    if (customerId && userId) {
      const savedCustomer = await upsertBillingCustomer(
        {
          userId,
          paddleCustomerId: customerId,
          environment: envName,
          updatedAt: now,
        },
        kv,
        sql,
      )
      if (!savedCustomer) {
        return jsonResponse(500, { error: 'Failed to persist billing customer' })
      }
    }

    if (subscriptionId && customerId && userId) {
      const items = Array.isArray(data.items) ? data.items : []
      const firstItem = asRecord(items[0])
      const priceObj = asRecord(firstItem.price)
      const priceId = asString(priceObj.id) ?? 'unknown'
      const billingCycle = asRecord(priceObj.billingCycle)
      const planInterval = resolvePaddlePlanInterval(priceId, asString(billingCycle.interval))
      const billingPeriod = asRecord(data.billingPeriod)
      const currentPeriodEnd = asString(billingPeriod.endsAt)

      const savedSub = await upsertBillingSubscription(
        {
          userId,
          paddleCustomerId: customerId,
          paddleSubscriptionId: subscriptionId,
          priceId,
          planInterval,
          status: 'active',
          currentPeriodEnd,
          cancelAtPeriodEnd: false,
          environment: envName,
          updatedAt: now,
        },
        kv,
        sql,
      )
      if (!savedSub) {
        return jsonResponse(500, { error: 'Failed to persist subscription activation' })
      }
    }
  }

  await markPaddleEventProcessed(eventId, eventType, kv, sql)
  return jsonResponse(200, { received: true, eventType })
}

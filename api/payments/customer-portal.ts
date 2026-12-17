import { resolveRequestAuth } from '../lib/auth-guard.js'
import { getNeonSql } from '../lib/db.js'
import { resolveLocalUserIdForProtectedRoute } from '../lib/session-user-id.js'
import { getKvEnv } from './lib/kv.js'
import { createPaddleClient } from './lib/paddle.js'
import { readBillingStateForUser } from './lib/paddle-subscriptions.js'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  })
}

export function OPTIONS(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  })
}

/**
 * Generates an authenticated, short-lived Paddle Customer Portal session server-side.
 * Requires `PADDLE_API_KEY` with `Write Customer Portal Sessions` scope.
 */
export async function POST(req: Request): Promise<Response> {
  const paddle = createPaddleClient()
  if (!paddle) {
    return jsonResponse(503, { error: 'Paddle billing is not configured' })
  }

  const sql = getNeonSql()
  const kv = getKvEnv()
  if (!sql && !kv) {
    return jsonResponse(503, { error: 'Billing storage is not configured' })
  }

  let bodyUserId: string | null = null
  try {
    const body = (await req.json()) as { userId?: unknown }
    if (typeof body?.userId === 'string') bodyUserId = body.userId
  } catch {
    // Empty body is valid when signed in via Neon Auth.
  }

  const authResult = await resolveRequestAuth(req, sql)
  if ('error' in authResult) return authResult.error
  const identity = resolveLocalUserIdForProtectedRoute(authResult, bodyUserId)
  if (!identity.ok) return jsonResponse(identity.status, { error: identity.error })

  const { subscription, customer } = await readBillingStateForUser(identity.userId, kv, sql)
  const customerId = subscription?.paddleCustomerId ?? customer?.paddleCustomerId
  if (!customerId) {
    return jsonResponse(404, { error: 'No billing profile found for this account yet' })
  }

  const subscriptionIds = subscription?.paddleSubscriptionId
    ? [subscription.paddleSubscriptionId]
    : []

  try {
    const portalSession = await paddle.customerPortalSessions.create(
      customerId,
      subscriptionIds,
    )
    const overviewUrl = portalSession.urls?.general?.overview
    if (!overviewUrl) {
      return jsonResponse(502, { error: 'Paddle did not return a customer portal URL' })
    }
    return jsonResponse(200, { url: overviewUrl })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create portal session'
    console.error('Paddle customer portal creation failed:', message)
    return jsonResponse(502, { error: 'Could not open billing portal right now' })
  }
}

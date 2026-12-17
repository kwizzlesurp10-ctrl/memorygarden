import { resolveRequestAuth } from '../lib/auth-guard.js'
import { getNeonSql } from '../lib/db.js'
import { resolveLocalUserIdForProtectedRoute } from '../lib/session-user-id.js'
import { getKvEnv } from './lib/kv.js'
import {
  deriveSubscriptionSummary,
  readBillingStateForUser,
} from './lib/paddle-subscriptions.js'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization',
    },
  })
}

export function OPTIONS(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization',
    },
  })
}

/**
 * Returns strictly isolated billing status for the authenticated user.
 * Never reads or returns private sanctuary memories.
 */
export async function GET(req: Request): Promise<Response> {
  const sql = getNeonSql()
  const kv = getKvEnv()
  if (!sql && !kv) {
    return jsonResponse(200, deriveSubscriptionSummary(null, null))
  }

  const url = new URL(req.url)
  const authResult = await resolveRequestAuth(req, sql)
  if ('error' in authResult) return authResult.error
  const identity = resolveLocalUserIdForProtectedRoute(authResult, url.searchParams.get('userId'))
  if (!identity.ok) return jsonResponse(identity.status, { error: identity.error })

  const { subscription, customer } = await readBillingStateForUser(identity.userId, kv, sql)
  return jsonResponse(200, deriveSubscriptionSummary(subscription, customer))
}

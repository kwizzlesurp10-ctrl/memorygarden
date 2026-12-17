import { describe, expect, it } from 'vitest'
import {
  deriveSubscriptionSummary,
  extractCustomUserId,
  isSubscriptionEntitled,
  normalizeSubscriptionStatus,
  type StoredPaddleSubscription,
} from '../../../api/payments/lib/paddle-subscriptions'
import {
  ipInCidrs,
  resolvePaddlePlanInterval,
} from '../../../api/payments/lib/paddle'

describe('Paddle Billing isolated subscription logic', () => {
  it('validates customData.userId safely', () => {
    expect(extractCustomUserId({ userId: 'abc12345-user-id' })).toBe('abc12345-user-id')
    expect(extractCustomUserId({ user_id: 'fallback-12345678' })).toBe('fallback-12345678')
    expect(extractCustomUserId({ userId: 'bad' })).toBeNull()
    expect(extractCustomUserId({ userId: 'invalid space!' })).toBeNull()
    expect(extractCustomUserId(null)).toBeNull()
  })

  it('normalizes subscription lifecycle statuses', () => {
    expect(normalizeSubscriptionStatus('active')).toBe('active')
    expect(normalizeSubscriptionStatus('trialing')).toBe('trialing')
    expect(normalizeSubscriptionStatus('past_due')).toBe('past_due')
    expect(normalizeSubscriptionStatus('paused')).toBe('paused')
    expect(normalizeSubscriptionStatus('canceled')).toBe('canceled')
    expect(normalizeSubscriptionStatus('unknown')).toBe('canceled')
  })

  it('grants entitlements only for active/trialing and keeps graceful read/export fallback on cancel/past_due', () => {
    const baseSub: StoredPaddleSubscription = {
      userId: 'user-12345678',
      paddleCustomerId: 'ctm_01abc',
      paddleSubscriptionId: 'sub_01xyz',
      priceId: 'pri_01yearly',
      planInterval: 'year',
      status: 'active',
      currentPeriodEnd: '2027-12-17T00:00:00.000Z',
      cancelAtPeriodEnd: false,
      environment: 'sandbox',
      updatedAt: '2026-12-17T00:00:00.000Z',
    }

    const activeSummary = deriveSubscriptionSummary(baseSub)
    expect(activeSummary.tier).toBe('sanctuary')
    expect(activeSummary.active).toBe(true)
    expect(activeSummary.hasPortalAccess).toBe(true)
    expect(activeSummary.gracefulReadOnlyAccess).toBe(true)

    const canceledSummary = deriveSubscriptionSummary({ ...baseSub, status: 'canceled' })
    expect(canceledSummary.tier).toBe('free')
    expect(canceledSummary.active).toBe(false)
    expect(canceledSummary.hasPortalAccess).toBe(true)
    expect(canceledSummary.gracefulReadOnlyAccess).toBe(true)

    const pastDueSummary = deriveSubscriptionSummary({ ...baseSub, status: 'past_due' })
    expect(isSubscriptionEntitled('past_due')).toBe(false)
    expect(pastDueSummary.tier).toBe('free')
    expect(pastDueSummary.hasPortalAccess).toBe(true)
    expect(pastDueSummary.gracefulReadOnlyAccess).toBe(true)
  })

  it('resolves plan interval from billing cycle or price ID', () => {
    expect(resolvePaddlePlanInterval('pri_any', 'year')).toBe('year')
    expect(resolvePaddlePlanInterval('pri_any', 'month')).toBe('month')
    expect(resolvePaddlePlanInterval('pri_any', null)).toBe('month')
  })

  it('matches Paddle IPv4 and IPv4-mapped IPv6 CIDRs accurately', () => {
    const cidrs = ['34.194.127.46/32', '54.234.237.108/32', '10.0.0.0/24']
    expect(ipInCidrs('34.194.127.46', cidrs)).toBe(true)
    expect(ipInCidrs('::ffff:54.234.237.108', cidrs)).toBe(true)
    expect(ipInCidrs('10.0.0.42', cidrs)).toBe(true)
    expect(ipInCidrs('192.168.1.1', cidrs)).toBe(false)
    expect(ipInCidrs('not-an-ip', cidrs)).toBe(false)
  })
})

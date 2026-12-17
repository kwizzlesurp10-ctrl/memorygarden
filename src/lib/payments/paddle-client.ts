import {
  initializePaddle,
  type Paddle,
  type PaddleEventData,
} from '@paddle/paddle-js'
import { authFetch } from '@/lib/auth/auth-fetch'
import type {
  BillingPlanInterval,
  SubscriptionSummary,
} from '../../../api/payments/lib/paddle-subscriptions'

export type { BillingPlanInterval, SubscriptionSummary }

export interface PaddleClientConfig {
  token: string
  environment: 'sandbox' | 'production'
  monthlyPriceId: string
  yearlyPriceId: string
}

export interface LocalizedPlanPrices {
  month: string
  year: string
  currencyCode: string | null
  localized: boolean
}

const DEFAULT_FALLBACK_PRICES: LocalizedPlanPrices = {
  month: '$4.99',
  year: '$39.99',
  currencyCode: 'USD',
  localized: false,
}

type CheckoutCompletedHandler = (transactionId: string) => void

let paddleInstancePromise: Promise<Paddle | null> | null = null
const checkoutCompletedListeners = new Set<CheckoutCompletedHandler>()

export function getPaddleClientConfig(): PaddleClientConfig {
  const env = import.meta.env as Record<string, string | undefined>
  const token = (
    env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN ??
    env.VITE_PADDLE_CLIENT_TOKEN ??
    ''
  ).trim()
  const rawEnv = (
    env.NEXT_PUBLIC_PADDLE_ENV ??
    env.VITE_PADDLE_ENV ??
    'sandbox'
  )
    .trim()
    .toLowerCase()
  const environment: 'sandbox' | 'production' =
    rawEnv === 'production' ? 'production' : 'sandbox'
  const monthlyPriceId = (
    env.NEXT_PUBLIC_PADDLE_PRICE_MONTHLY ??
    env.VITE_PADDLE_PRICE_MONTHLY ??
    ''
  ).trim()
  const yearlyPriceId = (
    env.NEXT_PUBLIC_PADDLE_PRICE_YEARLY ??
    env.VITE_PADDLE_PRICE_YEARLY ??
    ''
  ).trim()

  return { token, environment, monthlyPriceId, yearlyPriceId }
}

export function isPaddleCheckoutConfigured(): boolean {
  const cfg = getPaddleClientConfig()
  return Boolean(cfg.token && (cfg.monthlyPriceId || cfg.yearlyPriceId))
}

function handlePaddleEvent(event: PaddleEventData): void {
  if (event.name === 'checkout.completed') {
    const data = event.data as { transaction_id?: string; id?: string } | undefined
    const txnId = data?.transaction_id ?? data?.id ?? ''
    for (const listener of checkoutCompletedListeners) {
      listener(txnId)
    }
  } else if (event.name === 'checkout.closed') {
    checkoutCompletedListeners.clear()
  }
}

export async function getPaddleClient(): Promise<Paddle | null> {
  if (typeof window === 'undefined') return null
  const cfg = getPaddleClientConfig()
  if (!cfg.token) return null

  if (!paddleInstancePromise) {
    paddleInstancePromise = initializePaddle({
      environment: cfg.environment,
      token: cfg.token,
      eventCallback: handlePaddleEvent,
    })
      .then((instance) => instance ?? null)
      .catch((err) => {
        console.error('Paddle initialization failed:', err)
        paddleInstancePromise = null
        return null
      })
  }

  return paddleInstancePromise
}

export async function fetchLocalizedPlanPrices(): Promise<LocalizedPlanPrices> {
  const cfg = getPaddleClientConfig()
  if (!cfg.token || (!cfg.monthlyPriceId && !cfg.yearlyPriceId)) {
    return DEFAULT_FALLBACK_PRICES
  }

  const paddle = await getPaddleClient()
  if (!paddle) return DEFAULT_FALLBACK_PRICES

  const items: Array<{ priceId: string; quantity: number }> = []
  if (cfg.monthlyPriceId) items.push({ priceId: cfg.monthlyPriceId, quantity: 1 })
  if (cfg.yearlyPriceId) items.push({ priceId: cfg.yearlyPriceId, quantity: 1 })
  if (items.length === 0) return DEFAULT_FALLBACK_PRICES

  try {
    const preview = await paddle.PricePreview({ items })
    const lineItems = preview.data?.details?.lineItems ?? []
    let month = DEFAULT_FALLBACK_PRICES.month
    let year = DEFAULT_FALLBACK_PRICES.year
    for (const item of lineItems) {
      if (item.price?.id === cfg.monthlyPriceId && item.formattedTotals?.subtotal) {
        month = item.formattedTotals.subtotal
      }
      if (item.price?.id === cfg.yearlyPriceId && item.formattedTotals?.subtotal) {
        year = item.formattedTotals.subtotal
      }
    }
    return {
      month,
      year,
      currencyCode: preview.data?.currencyCode ?? null,
      localized: true,
    }
  } catch {
    return DEFAULT_FALLBACK_PRICES
  }
}

export async function openSanctuaryCheckout(params: {
  interval: BillingPlanInterval
  userId: string
  email?: string | null
  onCompleted?: CheckoutCompletedHandler
}): Promise<{ opened: boolean; error?: string }> {
  const cfg = getPaddleClientConfig()
  const priceId =
    params.interval === 'year' ? cfg.yearlyPriceId : cfg.monthlyPriceId

  if (!cfg.token || !priceId) {
    return {
      opened: false,
      error: 'Paddle checkout is not configured in this environment yet.',
    }
  }

  const paddle = await getPaddleClient()
  if (!paddle) {
    return {
      opened: false,
      error: 'Could not initialize Paddle checkout. Check your network or content blocker.',
    }
  }

  if (params.onCompleted) {
    const wrapped: CheckoutCompletedHandler = (txnId) => {
      checkoutCompletedListeners.delete(wrapped)
      params.onCompleted?.(txnId)
    }
    checkoutCompletedListeners.add(wrapped)
  }

  try {
    paddle.Checkout.open({
      items: [{ priceId, quantity: 1 }],
      customData: {
        userId: params.userId,
        planInterval: params.interval,
      },
      customer: params.email ? { email: params.email } : undefined,
      settings: {
        displayMode: 'overlay',
        theme: 'light',
        variant: 'one-page',
        allowLogout: true,
      },
    })
    return { opened: true }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to open checkout'
    return { opened: false, error: message }
  }
}

export async function fetchSubscriptionSummary(
  userId: string,
): Promise<SubscriptionSummary> {
  const search = new URLSearchParams({ userId })
  const res = await authFetch(`/api/payments/subscription?${search.toString()}`)
  const data = (await res.json()) as SubscriptionSummary & { error?: string }
  if (!res.ok) {
    throw new Error(data.error ?? 'Could not load membership status')
  }
  return data
}

export async function openCustomerPortal(userId: string): Promise<string> {
  const res = await authFetch('/api/payments/customer-portal', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId }),
  })
  const data = (await res.json()) as { url?: string; error?: string }
  if (!res.ok || !data.url) {
    throw new Error(data.error ?? 'Could not open billing portal')
  }
  window.open(data.url, '_blank', 'noopener,noreferrer')
  return data.url
}

export async function waitForActiveSubscription(params: {
  userId: string
  attempts?: number
  delayMs?: number
}): Promise<SubscriptionSummary | null> {
  const attempts = params.attempts ?? 10
  const delayMs = params.delayMs ?? 1500
  for (let i = 0; i < attempts; i += 1) {
    try {
      const summary = await fetchSubscriptionSummary(params.userId)
      if (summary.active) return summary
    } catch {
      // Retry while webhook settles.
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs))
  }
  return null
}

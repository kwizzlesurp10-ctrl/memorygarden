import { Environment, Paddle } from '@paddle/paddle-node-sdk'

export type PaddleEnvName = 'sandbox' | 'production'

const CIDR_CACHE_TTL_MS = 15 * 60 * 1000
const FETCH_TIMEOUT_MS = 5000

interface CidrCacheEntry {
  cidrs: string[]
  expiresAt: number
}

const cidrCache = new Map<string, CidrCacheEntry>()

export function resolvePaddleEnv(): PaddleEnvName {
  const raw = (
    process.env.PADDLE_ENV ??
    process.env.NEXT_PUBLIC_PADDLE_ENV ??
    'sandbox'
  )
    .trim()
    .toLowerCase()
  return raw === 'production' ? 'production' : 'sandbox'
}

export function getPaddleApiKey(): string | null {
  const key = process.env.PADDLE_API_KEY?.trim()
  return key && key.length > 0 ? key : null
}

export function getPaddleWebhookSecret(): string | null {
  const secret = (
    process.env.PADDLE_NOTIFICATION_WEBHOOK_SECRET ??
    process.env.PADDLE_WEBHOOK_SECRET ??
    ''
  ).trim()
  return secret.length > 0 ? secret : null
}

export function createPaddleClient(): Paddle | null {
  const apiKey = getPaddleApiKey()
  if (!apiKey) return null
  const env = resolvePaddleEnv()
  return new Paddle(apiKey, {
    environment: env === 'production' ? Environment.production : Environment.sandbox,
  })
}

export function resolvePaddlePlanInterval(
  priceId: string | null | undefined,
  billingCycleInterval?: string | null,
): 'month' | 'year' {
  const normalizedCycle = billingCycleInterval?.trim().toLowerCase()
  if (normalizedCycle === 'year') return 'year'
  if (normalizedCycle === 'month') return 'month'

  const yearlyId = (
    process.env.NEXT_PUBLIC_PADDLE_PRICE_YEARLY ??
    process.env.PADDLE_PRICE_YEARLY ??
    ''
  ).trim()
  if (priceId && yearlyId && priceId.trim() === yearlyId) {
    return 'year'
  }
  return 'month'
}

function getPaddleApiBase(envName: PaddleEnvName): string {
  return envName === 'production'
    ? 'https://api.paddle.com'
    : 'https://sandbox-api.paddle.com'
}

function parseIpv4(ip: string): number | null {
  let normalized = ip.trim()
  if (normalized.toLowerCase().startsWith('::ffff:')) {
    normalized = normalized.slice(7)
  }
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(normalized)) {
    return null
  }
  const parts = normalized.split('.')
  let result = 0
  for (const part of parts) {
    const octet = Number(part)
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) {
      return null
    }
    result = ((result << 8) | octet) >>> 0
  }
  return result >>> 0
}

export function ipInCidrs(ip: string, cidrs: readonly string[]): boolean {
  const ipInt = parseIpv4(ip)
  if (ipInt === null) return false

  for (const cidr of cidrs) {
    const trimmed = cidr.trim()
    const slashIdx = trimmed.indexOf('/')
    const baseStr = slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx)
    const prefixStr = slashIdx === -1 ? '32' : trimmed.slice(slashIdx + 1)

    if (!/^\d+$/.test(prefixStr)) continue
    const prefix = Number(prefixStr)
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) continue

    const baseInt = parseIpv4(baseStr)
    if (baseInt === null) continue

    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0
    if (((ipInt & mask) >>> 0) === ((baseInt & mask) >>> 0)) {
      return true
    }
  }
  return false
}

export function clientIpFromRequest(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim()
    if (first) return first
  }
  return req.headers.get('x-real-ip')?.trim() ?? ''
}

export async function isPaddleWebhookIp(
  ip: string,
  envName: PaddleEnvName,
): Promise<{ allowed: boolean; sourceAvailable: boolean }> {
  const apiBase = getPaddleApiBase(envName)
  const now = Date.now()
  const cached = cidrCache.get(apiBase)
  let cidrs: string[] | null = cached && now < cached.expiresAt ? cached.cidrs : null

  if (!cidrs) {
    try {
      const res = await fetch(`${apiBase}/ips`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
      if (!res.ok) throw new Error(`Paddle /ips returned ${res.status}`)
      const payload = (await res.json()) as { data?: { ipv4_cidrs?: unknown } }
      const rawCidrs = payload?.data?.ipv4_cidrs
      if (!Array.isArray(rawCidrs)) throw new Error('Missing data.ipv4_cidrs')
      const filtered = rawCidrs.filter((item): item is string => typeof item === 'string')
      if (filtered.length === 0) throw new Error('Empty ipv4_cidrs')
      cidrCache.set(apiBase, { cidrs: filtered, expiresAt: now + CIDR_CACHE_TTL_MS })
      cidrs = filtered
    } catch (err) {
      console.error('Failed to refresh Paddle webhook IP allowlist:', err)
      cidrs = cached ? cached.cidrs : null
    }
  }

  if (!cidrs) return { allowed: false, sourceAvailable: false }
  return { allowed: ipInCidrs(ip, cidrs), sourceAvailable: true }
}

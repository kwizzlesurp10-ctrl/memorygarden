#!/usr/bin/env node
/**
 * Seed MemoryGarden Sanctuary monthly & yearly subscription catalog in Paddle.
 * Defaults strictly to `sandbox` — pass PADDLE_ENV=production only after explicit review.
 *
 * Usage:
 *   export PADDLE_API_KEY="pdl_sdbx_..."
 *   node scripts/paddle-seed-memorygarden.mjs
 */

const ENV = (process.env.PADDLE_ENV || 'sandbox').trim().toLowerCase()
const API_BASE =
  ENV === 'production' ? 'https://api.paddle.com' : 'https://sandbox-api.paddle.com'

async function paddleRequest(method, pathname, body) {
  const key = process.env.PADDLE_API_KEY?.trim()
  if (!key) {
    throw new Error(
      'PADDLE_API_KEY not set. Create a Paddle API key with product.write and price.write scopes.',
    )
  }
  const res = await fetch(`${API_BASE}${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(`Paddle ${method} ${pathname} -> ${res.status}: ${JSON.stringify(json)}`)
  }
  return json.data ?? json
}

async function main() {
  console.log(`Seeding MemoryGarden Sanctuary catalog in Paddle (${ENV}: ${API_BASE})`)

  const product = await paddleRequest('POST', '/products', {
    name: 'MemoryGarden Sanctuary',
    description:
      'Support MemoryGarden and unlock seasonal botanical collections, cross-device cloud sync, and unlimited Garden AI reflections. Core local sanctuary always stays free.',
    tax_category: 'standard',
    type: 'standard',
  })

  const monthly = await paddleRequest('POST', '/prices', {
    product_id: product.id,
    name: 'Sanctuary Monthly',
    description: 'MemoryGarden Sanctuary monthly membership (USD)',
    unit_price: { amount: '499', currency_code: 'USD' },
    billing_cycle: { interval: 'month', frequency: 1 },
    quantity: { minimum: 1, maximum: 1 },
  })

  const yearly = await paddleRequest('POST', '/prices', {
    product_id: product.id,
    name: 'Sanctuary Yearly',
    description: 'MemoryGarden Sanctuary yearly membership (USD — save ~33%)',
    unit_price: { amount: '3999', currency_code: 'USD' },
    billing_cycle: { interval: 'year', frequency: 1 },
    quantity: { minimum: 1, maximum: 1 },
  })

  console.log('\nCreated Paddle catalog items:')
  console.log(`  Product ID:                       ${product.id}`)
  console.log(`  NEXT_PUBLIC_PADDLE_PRICE_MONTHLY: ${monthly.id} ($4.99/month)`)
  console.log(`  NEXT_PUBLIC_PADDLE_PRICE_YEARLY:  ${yearly.id} ($39.99/year)`)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})

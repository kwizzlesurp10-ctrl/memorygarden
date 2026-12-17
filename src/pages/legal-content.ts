export type LegalPageId = 'privacy' | 'terms' | 'refunds'

export interface LegalSection {
  heading: string
  paragraphs: string[]
  bullets?: string[]
}

export interface LegalPageContent {
  id: LegalPageId
  title: string
  lastUpdated: string
  intro: string[]
  sections: LegalSection[]
}

const sharedIntro =
  'MemoryGarden (memorygarden.space) is a local-first digital sanctuary for personal memories. By default, your photos, audio notes, and garden data stay on your device. Optional cloud sync, sign-in, Garden AI reflections, and Sanctuary Membership billing are described transparently below.'

export const LEGAL_PAGES: Record<LegalPageId, LegalPageContent> = {
  privacy: {
    id: 'privacy',
    title: 'Privacy Policy',
    lastUpdated: 'December 17, 2026',
    intro: [sharedIntro],
    sections: [
      {
        heading: 'Data on your device',
        paragraphs: [
          'Memories, photos (stored in IndexedDB), audio notes, reflections, preferences, and an anonymous local profile id stay in your browser unless you explicitly export, share, or turn on cloud sync.',
        ],
      },
      {
        heading: 'Optional cloud sync',
        paragraphs: [
          'If you sign in and enable cloud sync, MemoryGarden stores a per-account JSON document containing memory text, positions, traits, and preferences. Photos and audio recordings remain local on each device.',
        ],
      },
      {
        heading: 'Billing isolation (Paddle Merchant of Record)',
        paragraphs: [
          'Sanctuary Membership subscriptions are processed by Paddle.com as Merchant of Record. Paddle handles payment cards, invoices, and local sales tax/VAT directly.',
          'Our server stores only isolated billing metadata (opaque user id, Paddle customer id, subscription id, plan interval, and subscription status) with Row-Level Security — strictly separated from private sanctuary memories.',
        ],
      },
      {
        heading: 'AI reflections',
        paragraphs: [
          'When you request Garden AI reflections or emotional classification, only the text you submit is sent to the configured AI provider via /api/llm. Photos are never sent in these flows.',
        ],
      },
      {
        heading: 'Contact',
        paragraphs: [
          'Operated by Keith S. (kwizzlesurp.com · Sevtech · Dragon&PandaDuo, Minneapolis, MN, USA). For privacy or data requests, email kwizzlesurp10@gmail.com.',
        ],
      },
    ],
  },
  terms: {
    id: 'terms',
    title: 'Terms of Service',
    lastUpdated: 'December 17, 2026',
    intro: [
      sharedIntro,
      'These terms govern your use of memorygarden.space. Core local garden features remain free with no subscription required.',
    ],
    sections: [
      {
        heading: 'The service',
        paragraphs: [
          'MemoryGarden lets you plant and tend digital memories in a personal botanical sanctuary. Optional Sanctuary Membership (monthly or yearly) unlocks cross-device cloud sync, seasonal cosmetics, and expanded AI reflections.',
        ],
      },
      {
        heading: 'Your memories always stay yours',
        paragraphs: [
          'You retain full ownership of every memory, photo, and reflection you create. Cancelling or pausing a paid membership never locks you out of existing memories or local JSON exports.',
        ],
      },
      {
        heading: 'Subscriptions & billing',
        paragraphs: [
          'Payments, renewals, taxes, and receipts are handled by Paddle.com as Merchant of Record. Subscriptions renew automatically each billing period until cancelled via the in-app Manage Billing portal (Paddle Customer Portal).',
        ],
      },
      {
        heading: 'Acceptable use',
        bullets: [
          'Do not attempt to access another user’s sync document, billing profile, or entitlements.',
          'Do not abuse AI or community endpoints to generate spam or unlawful content.',
          'Do not attempt to bypass payment verification or webhook checks.',
        ],
        paragraphs: [],
      },
      {
        heading: 'Disclaimers',
        paragraphs: [
          'MemoryGarden is provided “as is” and is not medical care, therapy, or a guaranteed archival backup service. Use in-app Export & Backup to keep personal copies of important memories.',
        ],
      },
    ],
  },
  refunds: {
    id: 'refunds',
    title: 'Refund Policy',
    lastUpdated: 'December 17, 2026',
    intro: [
      'Order processing, invoicing, taxes, and refunds for Sanctuary Membership (monthly or yearly) are handled by Paddle.com as Merchant of Record.',
    ],
    sections: [
      {
        heading: '14-day refund window',
        paragraphs: [
          'You may request a full refund within 14 days of your initial Sanctuary Membership purchase or renewal if the service did not meet your expectations or you subscribed by mistake.',
          'To request a refund, email kwizzlesurp10@gmail.com with your Paddle receipt/transaction id, or use the support link in your Paddle receipt email.',
        ],
      },
      {
        heading: 'Cancelling a subscription',
        paragraphs: [
          'Cancel anytime in two clicks via Menu → Sanctuary Membership → Manage billing. Access to member perks continues through the end of the current paid period, and your local memories and exports remain permanently accessible.',
        ],
      },
      {
        heading: 'Taxes & receipts',
        paragraphs: [
          'Paddle calculates and remits applicable sales tax or VAT based on your location and sends official receipts directly by email.',
        ],
      },
    ],
  },
}

export function normalizeLegalPath(pathname: string): LegalPageId | null {
  const normalized = pathname.replace(/\/+$/, '') || '/'
  if (normalized === '/privacy') return 'privacy'
  if (normalized === '/terms') return 'terms'
  if (normalized === '/refunds') return 'refunds'
  return null
}

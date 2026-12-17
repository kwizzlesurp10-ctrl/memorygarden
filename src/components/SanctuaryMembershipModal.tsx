import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Check,
  Crown,
  Leaf,
  Lock,
  ArrowSquareOut,
  Sparkle,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import { CheckoutLegalLinks } from '@/components/CheckoutLegalLinks'
import {
  fetchLocalizedPlanPrices,
  isPaddleCheckoutConfigured,
  openCustomerPortal,
  openSanctuaryCheckout,
  waitForActiveSubscription,
  type BillingPlanInterval,
  type LocalizedPlanPrices,
  type SubscriptionSummary,
} from '@/lib/payments/paddle-client'
import { cn } from '@/lib/utils'

interface SanctuaryMembershipModalProps {
  open: boolean
  onClose: () => void
  userId: string
  accountEmail?: string | null
  subscription: SubscriptionSummary | null
  onSubscriptionUpdated: (next: SubscriptionSummary) => void
  onRequireSignIn?: () => Promise<boolean>
}

const FREE_ITEMS = [
  'Unlimited local memories, photos & voice notes',
  'Floating memorial candles & dreamed hybrid plants',
  '2D seasonal sanctuary views & 3D garden walk',
  'Full JSON export & offline backup anytime',
]

const SUPPORTER_ITEMS = [
  'Cross-device encrypted-in-transit cloud sync',
  'Starlight & seasonal botanical cosmetic unlocks',
  'Expanded Garden AI reflections & memory links',
  'Directly sustains an ad-free, private sanctuary',
]

export function SanctuaryMembershipModal({
  open,
  onClose,
  userId,
  accountEmail,
  subscription,
  onSubscriptionUpdated,
  onRequireSignIn,
}: SanctuaryMembershipModalProps) {
  const [interval, setInterval] = useState<BillingPlanInterval>('year')
  const [prices, setPrices] = useState<LocalizedPlanPrices>({
    month: '$4.99',
    year: '$39.99',
    currencyCode: 'USD',
    localized: false,
  })
  const [busy, setBusy] = useState(false)
  const [portalBusy, setPortalBusy] = useState(false)

  const configured = isPaddleCheckoutConfigured()
  const isActive = subscription?.active === true
  const statusLabel = subscription?.status ?? 'none'

  useEffect(() => {
    if (!open) return
    let cancelled = false
    void fetchLocalizedPlanPrices().then((next) => {
      if (!cancelled) setPrices(next)
    })
    return () => {
      cancelled = true
    }
  }, [open])

  const handleStartCheckout = async () => {
    if (onRequireSignIn) {
      const signedIn = await onRequireSignIn()
      if (!signedIn) return
    }
    setBusy(true)
    const result = await openSanctuaryCheckout({
      interval,
      userId,
      email: accountEmail,
      onCompleted: () => {
        toast.info('Confirming your Sanctuary membership…')
        void waitForActiveSubscription({ userId }).then((updated) => {
          if (updated) {
            onSubscriptionUpdated(updated)
            toast.success('Welcome to Sanctuary Membership — thank you for nurturing MemoryGarden.')
            onClose()
          } else {
            toast.message('Payment received — your membership will activate in a moment.')
          }
        })
      },
    })
    setBusy(false)
    if (!result.opened && result.error) {
      toast.error(result.error)
    }
  }

  const handleOpenPortal = async () => {
    setPortalBusy(true)
    try {
      await openCustomerPortal(userId)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open billing portal')
    } finally {
      setPortalBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto p-6">
        <DialogHeader className="space-y-2 text-left">
          <div className="flex items-center gap-2">
            <Crown size={24} weight="duotone" className="text-primary" />
            <DialogTitle className="text-xl font-bold">Sanctuary Membership</DialogTitle>
            {isActive ? (
              <Badge variant="secondary" className="ml-auto">
                Active ({subscription?.planInterval === 'year' ? 'Yearly' : 'Monthly'})
              </Badge>
            ) : null}
          </div>
          <DialogDescription>
            Your core garden is always free and local-first. Support MemoryGarden with a calm monthly or yearly membership — cancel in two clicks anytime.
          </DialogDescription>
        </DialogHeader>

        {isActive || subscription?.hasPortalAccess ? (
          <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-sm font-semibold">
                {isActive
                  ? 'Sanctuary Supporter active'
                  : statusLabel === 'past_due'
                    ? 'Payment needs attention'
                    : statusLabel === 'paused'
                      ? 'Membership paused'
                      : 'Previous membership ended'}
              </p>
              <p className="text-xs text-muted-foreground">
                {subscription?.currentPeriodEnd
                  ? `${subscription.cancelAtPeriodEnd ? 'Access ends' : 'Renews'} ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}.`
                  : 'Your existing memories and exports always remain yours.'}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 shrink-0"
              disabled={portalBusy}
              onClick={() => void handleOpenPortal()}
            >
              <ArrowSquareOut size={16} className="mr-2" />
              {portalBusy ? 'Opening…' : 'Manage billing'}
            </Button>
          </div>
        ) : null}

        {!isActive ? (
          <div className="space-y-4">
            <div
              role="radiogroup"
              aria-label="Billing interval"
              className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/40 p-1.5"
            >
              <button
                type="button"
                role="radio"
                aria-checked={interval === 'month'}
                onClick={() => setInterval('month')}
                className={cn(
                  'min-h-11 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  interval === 'month'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Monthly · {prices.month}/mo
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={interval === 'year'}
                onClick={() => setInterval('year')}
                className={cn(
                  'min-h-11 rounded-lg px-3 py-2 text-sm font-medium transition-colors flex items-center justify-center gap-2',
                  interval === 'year'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span>Yearly · {prices.year}/yr</span>
                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary">
                  Save 33%
                </span>
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-card/60 p-4 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Leaf size={18} weight="duotone" className="text-primary" />
                  <h3 className="text-sm font-semibold">Free Sanctuary</h3>
                </div>
                <ul className="space-y-2 text-xs text-muted-foreground">
                  {FREE_ITEMS.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check size={14} className="mt-0.5 shrink-0 text-primary" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Sparkle size={18} weight="duotone" className="text-primary" />
                  <h3 className="text-sm font-semibold">Sanctuary Supporter</h3>
                </div>
                <ul className="space-y-2 text-xs text-foreground/90">
                  {SUPPORTER_ITEMS.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check size={14} className="mt-0.5 shrink-0 text-primary" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="rounded-lg border border-border/80 bg-muted/30 p-3 flex items-start gap-2.5 text-xs text-muted-foreground">
              <Lock size={16} className="mt-0.5 shrink-0 text-primary" />
              <p>
                Billing is processed securely by Paddle (Merchant of Record, handling local tax/VAT) in a ledger strictly isolated from your private memories. Cancelling never locks you out of existing memories or exports.
              </p>
            </div>

            <CheckoutLegalLinks />

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <Button type="button" variant="outline" className="min-h-11 sm:flex-1" onClick={onClose}>
                Stay on Free
              </Button>
              <Button
                type="button"
                className="min-h-11 sm:flex-1"
                disabled={busy || !configured}
                onClick={() => void handleStartCheckout()}
              >
                {busy
                  ? 'Opening Paddle checkout…'
                  : configured
                    ? `Support Sanctuary (${interval === 'year' ? `${prices.year}/yr` : `${prices.month}/mo`})`
                    : 'Checkout configuring…'}
              </Button>
            </div>
            {!configured ? (
              <p className="text-center text-xs text-muted-foreground">
                Set <code>NEXT_PUBLIC_PADDLE_CLIENT_TOKEN</code> and subscription price IDs to enable live overlay checkout.
              </p>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

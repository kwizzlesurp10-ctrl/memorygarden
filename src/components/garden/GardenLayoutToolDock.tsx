import { useCallback, useEffect, useState } from 'react'
import type { Candle, HybridGenome } from '@/lib/types'
import type { ScenePalette } from '@/lib/garden/palettes'
import { DreamPlantPanel } from '@/components/garden/DreamPlantPanel'
import { RemembranceCandlesPanel } from '@/components/garden/RemembranceCandlesPanel'

type LayoutTool = 'dream' | 'candles'

interface GardenLayoutToolDockProps {
  palette: ScenePalette
  rimStrength: number
  motion: boolean
  candles: Candle[]
  seedCount?: number
  onPlant: (genome: HybridGenome, idea: string) => void
  onSaveDreamToShed?: (genome: HybridGenome, idea: string) => void
  onAddWeeklyToShed?: (genome: HybridGenome, idea: string, isoWeek: string) => boolean
  weeklyAlreadySaved?: boolean
  onLightCandle: (candle: Omit<Candle, 'id'>) => void
  onExtinguishCandle: (id: string) => void
  onOpenShed?: () => void
  onDockPanelOpenChange?: (open: boolean) => void
}

const pillButtonBase =
  'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border bg-[#120e18]/78 px-3.5 py-2 text-xs font-medium tracking-wide text-[#faf4ec] shadow-[0_6px_22px_rgba(0,0,0,0.42)] backdrop-blur-md transition-colors hover:bg-[#1a1424]/92 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffb877]/70 sm:px-4 sm:text-sm'

export function GardenLayoutToolDock({
  palette,
  rimStrength,
  motion,
  candles,
  seedCount = 0,
  onPlant,
  onSaveDreamToShed,
  onAddWeeklyToShed,
  weeklyAlreadySaved,
  onLightCandle,
  onExtinguishCandle,
  onOpenShed,
  onDockPanelOpenChange,
}: GardenLayoutToolDockProps) {
  const [openTool, setOpenTool] = useState<LayoutTool | null>(null)

  const close = useCallback(() => setOpenTool(null), [])

  const toggle = useCallback((tool: LayoutTool) => {
    setOpenTool((prev) => (prev === tool ? null : tool))
  }, [])

  useEffect(() => {
    if (!openTool) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openTool, close])

  useEffect(() => {
    onDockPanelOpenChange?.(openTool !== null)
  }, [openTool, onDockPanelOpenChange])

  return (
    <>
      {openTool !== null && (
        <div
          className="fixed inset-0 z-20"
          aria-hidden
          onClick={close}
          data-testid="garden-layout-tool-backdrop"
        />
      )}

      <div
        className="absolute bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+3.75rem))] left-3 right-3 z-30 flex w-auto max-w-md flex-col items-stretch gap-2.5 pointer-events-none sm:bottom-14 sm:right-auto sm:w-[min(100%,440px)]"
        role="group"
        aria-label="Garden sanctuary rituals"
      >
        {openTool === 'dream' && (
          <div id="garden-tool-dream-panel" className="pointer-events-auto w-full" data-testid="garden-tool-dream-panel">
            <DreamPlantPanel
              palette={palette}
              rimStrength={rimStrength}
              motion={motion}
              onPlant={onPlant}
              onSaveToShed={onSaveDreamToShed}
              onAddWeeklyToShed={onAddWeeklyToShed}
              weeklyAlreadySaved={weeklyAlreadySaved}
              onClose={close}
            />
          </div>
        )}

        {openTool === 'candles' && (
          <div id="garden-tool-candles-panel" className="pointer-events-auto w-full" data-testid="garden-tool-candles-panel">
            <RemembranceCandlesPanel
              candles={candles}
              onLight={onLightCandle}
              onExtinguish={onExtinguishCandle}
              onClose={close}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
          <button
            type="button"
            aria-label="Dream a plant"
            aria-expanded={openTool === 'dream'}
            aria-controls="garden-tool-dream-panel"
            data-testid="garden-tool-dream-toggle"
            onClick={() => toggle('dream')}
            className={`${pillButtonBase} border-[#ffb877]/45 ${openTool === 'dream' ? 'bg-[#ffb877]/22 text-[#fff4e6] ring-1 ring-[#ffb877]/55' : ''}`}
          >
            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#ffb877" strokeWidth={1.7} aria-hidden="true" className="shrink-0">
              <path d="M12 3v3M12 18v3M4.5 7.5l2.2 2.2M17.3 14.3l2.2 2.2M3 12h3M18 12h3M4.5 16.5l2.2-2.2M17.3 9.7l2.2-2.2" strokeLinecap="round" />
              <path d="M12 8c-2.2 0-4 1.6-4 3.6 0 2.8 4 6.4 4 6.4s4-3.6 4-6.4C16 9.6 14.2 8 12 8z" fill="#ffb877" fillOpacity={0.25} stroke="#ffb877" />
            </svg>
            <span>Dream a Plant</span>
          </button>

          <button
            type="button"
            aria-label="Light a candle for memorial"
            aria-expanded={openTool === 'candles'}
            aria-controls="garden-tool-candles-panel"
            data-testid="garden-tool-candles-toggle"
            onClick={() => toggle('candles')}
            className={`${pillButtonBase} border-[#ffd88a]/45 ${openTool === 'candles' ? 'bg-[#ffd88a]/22 text-[#fff8e6] ring-1 ring-[#ffd88a]/55' : ''}`}
          >
            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
              <path
                d="M12 4c0 2-1.5 3.2-1.5 5.2 0 1.2.6 2.2 1.5 2.8v6.5c0 .8-.6 1.5-1.4 1.5h2.8c-.8 0-1.4-.7-1.4-1.5v-6.5c.9-.6 1.5-1.6 1.5-2.8C13.5 7.2 12 6 12 4z"
                fill="#ffd88a"
                fillOpacity={0.4}
                stroke="#ffd88a"
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
              <ellipse cx={12} cy={20.5} rx={5} ry={1.2} fill="#ffd88a" fillOpacity={0.25} />
            </svg>
            <span>Light a Candle</span>
            {candles.length > 0 ? (
              <span
                className="rounded-full bg-[#ffd88a]/22 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#ffe8b3]"
                aria-label={`${candles.length} lit`}
              >
                {candles.length}
              </span>
            ) : null}
          </button>

          {onOpenShed && seedCount > 0 ? (
            <button
              type="button"
              aria-label={`Open storage shed (${seedCount} saved ${seedCount === 1 ? 'seed' : 'seeds'})`}
              data-testid="garden-tool-shed-toggle"
              onClick={() => {
                close()
                onOpenShed()
              }}
              className={`${pillButtonBase} border-[#d4c4ff]/40`}
            >
              <span>Shed</span>
              <span className="rounded-full bg-[#d4c4ff]/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#ece2ff]">
                {seedCount}
              </span>
            </button>
          ) : null}
        </div>
      </div>
    </>
  )
}

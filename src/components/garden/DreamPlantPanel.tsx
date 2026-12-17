import { Suspense, lazy, useMemo, useRef, useState } from 'react'
import Maximize2Icon from 'lucide-react/dist/esm/icons/maximize-2'
import type { HybridGenome } from '@/lib/types'
import type { ScenePalette } from '@/lib/garden/palettes'
import { dreamPlant } from '@/lib/garden/dream-plant'
import { getPlantOfWeek } from '@/lib/garden/plant-of-week'
import { HybridGrowthStrip } from '@/components/plants/hybrid-builder'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DREAM_CLOSEUP_DEFAULT_STAGE_INDEX } from '@/lib/garden/dream-closeup'
import { cn } from '@/lib/utils'

const DreamPlantCloseupOverlay = lazy(() =>
  import('@/components/garden/DreamPlantCloseupOverlay').then((m) => ({
    default: m.DreamPlantCloseupOverlay,
  })),
)

interface DreamPlantPanelProps {
  palette: ScenePalette
  rimStrength: number
  motion: boolean
  onPlant: (genome: HybridGenome, idea: string) => void
  onSaveToShed?: (genome: HybridGenome, idea: string) => void
  onAddWeeklyToShed?: (genome: HybridGenome, idea: string, isoWeek: string) => boolean
  weeklyAlreadySaved?: boolean
  onClose?: () => void
}

const DREAM_IDEAS = [
  "grandmother's teacup",
  'summer rain on cedar',
  'midnight porch lantern',
] as const

const dockInputClass =
  'h-11 border-[#f0e7da]/28 bg-[#0d0913]/85 text-[#f5efe6] shadow-sm placeholder:text-[#f0e7da]/55 focus-visible:border-[#ffb877]/50 focus-visible:ring-[#ffb877]/35'

export function DreamPlantPanel({
  palette,
  rimStrength,
  motion,
  onPlant,
  onSaveToShed,
  onAddWeeklyToShed,
  weeklyAlreadySaved = false,
  onClose,
}: DreamPlantPanelProps) {
  const [idea, setIdea] = useState('')
  const [dreaming, setDreaming] = useState(false)
  const [genome, setGenome] = useState<HybridGenome | null>(null)
  const [source, setSource] = useState<'ai' | 'local'>('ai')
  const [closeupOpen, setCloseupOpen] = useState(false)
  const [savedCurrentSeed, setSavedCurrentSeed] = useState<number | null>(null)
  const closeupTriggerRef = useRef<HTMLButtonElement>(null)

  const weekly = useMemo(() => getPlantOfWeek(), [])
  const weeklySaved = weeklyAlreadySaved

  const handleDream = async (overrideIdea?: string) => {
    const trimmed = (overrideIdea ?? idea).trim()
    if (!trimmed || dreaming) return
    if (overrideIdea !== undefined) setIdea(overrideIdea)
    setDreaming(true)
    try {
      const result = await dreamPlant(trimmed)
      setGenome(result.genome)
      setSource(result.source)
      setSavedCurrentSeed(null)
    } finally {
      setDreaming(false)
    }
  }

  return (
    <div className="mg-garden-dock-panel max-h-[min(70vh,520px)] overflow-y-auto p-4 font-sans space-y-3">
      <div className="flex w-full items-center gap-2">
        {import.meta.env.DEV ? (
          <span className="rounded-md border border-[#ffb877]/45 bg-[#ffb877]/18 px-2 py-0.5 font-mono text-xs font-medium text-[#ffddb0]">
            3a
          </span>
        ) : null}
        <h3 className="text-lg font-semibold text-[#faf4ec]">Dream a plant</h3>
        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="ml-auto size-8 text-[#f0e7da]/80 hover:bg-[#f0e7da]/10 hover:text-[#faf4ec]"
            aria-label="Close dream a plant panel"
          >
            ✕
          </Button>
        )}
      </div>

      <div className="mg-garden-dock-panel-inset space-y-2.5 p-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#d4c4ff]">
            Plant of the week
          </span>
          <span className="text-xs text-[#f0e7da]/75">
            {weekly.daysLeft} day{weekly.daysLeft === 1 ? '' : 's'} left
          </span>
        </div>
        <p className="text-sm font-semibold text-[#faf4ec]">{weekly.genome.name}</p>
        <p className="text-xs text-[#f0e7da]/85">{weekly.genome.essence}</p>
        {weekly.evolvedFromName && (
          <p className="text-[11px] text-[#f0e7da]/70">Evolved from {weekly.evolvedFromName}</p>
        )}
        <p className="text-[11px] font-mono text-[#d4c4ff]/85">theme: {weekly.theme}</p>
        <HybridGrowthStrip
          genome={weekly.genome}
          palette={palette}
          rimStrength={rimStrength}
          motion={motion}
          density="dock"
        />
        <Button
          type="button"
          disabled={weeklySaved}
          size="default"
          variant="secondary"
          className={cn(
            'h-10 w-full border border-[#d4c4ff]/45 bg-[#d4c4ff]/18 text-sm font-medium text-[#f0e8ff]',
            'hover:bg-[#d4c4ff]/28 disabled:opacity-45',
          )}
          onClick={() => onAddWeeklyToShed?.(weekly.genome, weekly.theme, weekly.isoWeek)}
        >
          {weeklySaved ? 'Already in your shed this week' : 'Add to my shed'}
        </Button>
      </div>

      <div className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
          <Input
            type="text"
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleDream()}
            placeholder="e.g. my grandmother's typewriter · the smell of rain"
            aria-label="Describe a memory or idea to dream a plant"
            className={cn(dockInputClass, 'flex-1')}
          />
          <Button
            type="button"
            onClick={() => void handleDream()}
            disabled={dreaming || idea.trim().length === 0}
            size="lg"
            className="min-h-11 shrink-0 bg-[#ffb877] px-6 text-sm font-semibold text-[#1c1408] shadow-sm hover:bg-[#ffc98f] sm:min-w-[7.5rem]"
          >
            {dreaming ? 'Dreaming…' : 'Dream it'}
          </Button>
        </div>
        {!genome && !dreaming ? (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Quick plant ideas">
            {DREAM_IDEAS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => void handleDream(prompt)}
                className="rounded-full border border-[#f0e7da]/20 bg-[#0d0913]/65 px-2.5 py-1 text-[11px] text-[#f0e7da]/80 transition-colors hover:border-[#ffb877]/45 hover:text-[#ffddb0]"
              >
                {prompt}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {genome && (
        <div className="space-y-3 rounded-xl border border-[#f0e7da]/18 bg-[#0d0913]/65 p-4">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-xl font-semibold text-[#faf4ec]">{genome.name}</span>
            <span className="font-mono text-xs text-[#f0e7da]/80">
              {genome.base} × {genome.graft}
            </span>
            <span className="font-mono text-xs text-[#ffb877]">glyph: {genome.motif.label}</span>
            <span className="text-xs text-[#f0e7da]/70">
              {source === 'local' ? 'offline dream — seeded from your words' : 'dreamt by AI'}
            </span>
          </div>
          <p className="text-sm text-[#f0e7da]/90">{genome.essence}</p>
          <HybridGrowthStrip genome={genome} palette={palette} rimStrength={rimStrength} motion={motion} density="dock" />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            <Button
              ref={closeupTriggerRef}
              type="button"
              variant="secondary"
              className="min-h-11 gap-2 border border-[#d4c4ff]/45 bg-[#d4c4ff]/18 text-sm font-medium text-[#f0e8ff] hover:bg-[#d4c4ff]/28"
              data-testid="dream-plant-closeup-trigger"
              aria-haspopup="dialog"
              onClick={() => setCloseupOpen(true)}
            >
              <Maximize2Icon className="size-4 shrink-0" aria-hidden />
              Close-up
            </Button>
            {onSaveToShed ? (
              <Button
                type="button"
                variant="outline"
                disabled={savedCurrentSeed === genome.seed}
                className="min-h-11 border-[#f0e7da]/30 bg-[#0d0913]/70 text-sm text-[#f0e7da] hover:bg-[#f0e7da]/14 disabled:opacity-50"
                data-testid="dream-plant-save-shed"
                onClick={() => {
                  onSaveToShed(genome, idea.trim() || genome.name)
                  setSavedCurrentSeed(genome.seed)
                }}
              >
                {savedCurrentSeed === genome.seed ? 'Saved in shed' : 'Save to shed'}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              className="min-h-11 flex-1 border-[#ffb877]/50 bg-[#ffb877]/18 font-medium text-[#ffecd4] hover:bg-[#ffb877]/28"
              data-testid="dream-plant-store-garden"
              onClick={() => onPlant(genome, idea.trim() || genome.name)}
            >
              Plant it in the garden
            </Button>
          </div>
        </div>
      )}
      {genome && (
        <Suspense fallback={null}>
          <DreamPlantCloseupOverlay
            key={
              closeupOpen
                ? `open-${genome.seed}-${DREAM_CLOSEUP_DEFAULT_STAGE_INDEX}`
                : `idle-${genome.seed}`
            }
            open={closeupOpen}
            onClose={() => setCloseupOpen(false)}
            onPlant={() => {
              onPlant(genome, idea.trim() || genome.name)
              setCloseupOpen(false)
            }}
            genome={genome}
            palette={palette}
            rimStrength={rimStrength}
            motion={motion}
            initialStageIndex={DREAM_CLOSEUP_DEFAULT_STAGE_INDEX}
            returnFocusRef={closeupTriggerRef}
          />
        </Suspense>
      )}
    </div>
  )
}

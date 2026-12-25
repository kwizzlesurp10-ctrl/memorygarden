import {
  ArrowLeft,
  Camera,
  Clock,
  CloudRain,
  Compass,
  Eye,
  MoonStars,
  Pause,
  PersonSimpleWalk,
  Play,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  Sun,
  SunHorizon,
} from '@phosphor-icons/react'
import type {
  GardenWorld,
  PlayerState,
  WalkGazeTarget,
  WalkPerfStats,
  WorldPlant,
} from '@/lib/open-world/types'
import type { WalkComfortPrefs } from '@/lib/open-world/walk-style'
import type { WalkWeatherMode } from './enhancements'

export type ScenicBookmarkId = 'pergola' | 'pond' | 'sanctuary' | 'vesper'
import type { GardenGiftType } from '@/lib/types'
import type { PlantHealthStatus } from '@/lib/tending-logic'
import { GIFT_METADATA } from '@/lib/garden-gifts'
import { OpenWorldMinimap } from './OpenWorldMinimap'
import { VirtualJoystick } from './VirtualJoystick'

interface OpenWorldHudProps {
  world: GardenWorld
  player: PlayerState
  nearby: WorldPlant | null
  locked: boolean
  coarse: boolean
  webglFailed: boolean
  onExit: () => void
  onLock: () => void
  onInteract: () => void
  onWater?: () => void
  canWater?: boolean
  moistureLevel?: number
  healthStatus?: PlantHealthStatus
  onStick: (stick: { x: number; y: number } | null) => void
  streak?: { currentStreak: number; streakShields: number }
  dewCurrency?: number
  canHarvestDew?: boolean
  onHarvestDew?: () => void
  bondPartnerName?: string
  onLeaveGift?: (giftType: GardenGiftType) => void
  onOpenGift?: (giftId: string) => void
  captureMode?: boolean
  hidePointerHint?: boolean
  todOverride?: number | null
  onTodChange?: (hour: number | null) => void
  guidedStroll?: boolean
  onToggleGuidedStroll?: () => void
  onCapturePostcard?: () => void
  onSelectBookmark?: (id: ScenicBookmarkId) => void
  weatherMode?: WalkWeatherMode
  onCycleWeather?: () => void
  soundEnabled?: boolean
  onToggleSound?: () => void
  nearVesperPortal?: boolean
  onEnterVesper?: () => void
  gazeTarget?: WalkGazeTarget | null
  comfortPrefs?: WalkComfortPrefs
  onToggleHeadBob?: () => void
  onToggleTendingCue?: () => void
  onToggleDebugOverlay?: () => void
  perfStats?: WalkPerfStats | null
  reducedMotion?: boolean
}

const ATMOSPHERE_PRESETS: Array<{ id: string; label: string; hour: number }> = [
  { id: 'dawn', label: 'Dawn', hour: 6.3 },
  { id: 'day', label: 'Midday', hour: 13.0 },
  { id: 'golden', label: 'Golden', hour: 18.2 },
  { id: 'dusk', label: 'Twilight', hour: 19.35 },
  { id: 'night', label: 'Starlight', hour: 22.2 },
]

export function OpenWorldHud({
  world,
  player,
  nearby,
  locked,
  coarse,
  webglFailed,
  onExit,
  onLock,
  onInteract,
  onWater,
  canWater = true,
  moistureLevel,
  healthStatus,
  onStick,
  streak,
  dewCurrency,
  canHarvestDew = false,
  onHarvestDew,
  bondPartnerName,
  onLeaveGift,
  onOpenGift,
  captureMode = false,
  hidePointerHint = false,
  todOverride = null,
  onTodChange,
  guidedStroll = false,
  onToggleGuidedStroll,
  onCapturePostcard,
  onSelectBookmark,
  weatherMode = 'clear',
  onCycleWeather,
  soundEnabled = false,
  onToggleSound,
  nearVesperPortal = false,
  onEnterVesper,
  gazeTarget = null,
  comfortPrefs,
  onToggleHeadBob,
  onToggleTendingCue,
  onToggleDebugOverlay,
  perfStats = null,
  reducedMotion = false,
}: OpenWorldHudProps) {
  if (captureMode) return null
  const groveMilestone = world.groveMilestone
  const activeGifts = nearby?.activeGifts ?? []
  const firstUnopenedGift = activeGifts[0] ?? null
  const statusChips = (
    <>
      {streak ? (
        <div
          className={`flex items-center gap-2 rounded-full border border-[#f0e7da]/20 bg-black/45 px-3 py-2 text-xs backdrop-blur-sm shadow-sm ${coarse ? 'flex-wrap justify-end' : ''}`}
        >
            <span className="flex items-center gap-1 font-semibold text-amber-300" title="Daily Mindful Stewardship Streak">
              🔥 {streak.currentStreak}d
            </span>
            <span className="text-[#f0e7da]/30">·</span>
            <span className="flex items-center gap-1 text-cyan-300 font-medium" title="Dewdrops of Grace (Missed Day Protection)">
              💧 ×{streak.streakShields}
            </span>
            {dewCurrency !== undefined ? (
              <>
                <span className="text-[#f0e7da]/30">·</span>
                <span className="flex items-center gap-1 text-emerald-300 font-medium" title="Spendable Dew Currency">
                  ✨ {dewCurrency} Dew
                </span>
              </>
            ) : null}
          </div>
        ) : null}

      {bondPartnerName ? (
        <div
          className="flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-950/45 px-3 py-2 text-xs text-amber-200 backdrop-blur-sm shadow-sm"
          title="Active 48-Hour Garden Bond (Twin Fireflies at Entrance)"
        >
          <span>💕</span>
          <span className="font-medium">Bond · {bondPartnerName}</span>
        </div>
      ) : null}

      {groveMilestone ? (
        <div
          className={`flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200 backdrop-blur-sm shadow-sm ${coarse ? '' : 'hidden sm:flex'}`}
          title="The Grove Project — Collective Sanctuary Unlocks"
        >
          <span>🌸</span>
          <span className="font-medium">
            Grove Tier {groveMilestone.currentTier} · {groveMilestone.totalCommunityWaterings}/
            {groveMilestone.nextMilestoneAt}
          </span>
        </div>
      ) : null}
    </>
  )

  return (
    <div className="pointer-events-none absolute inset-0 z-10 text-[#f0e7da]">
      <div className="pointer-events-auto absolute left-3 top-3 flex items-center gap-2">
        <button
          type="button"
          onClick={onExit}
          className="flex items-center gap-2 rounded-full border border-[#f0e7da]/25 bg-black/45 px-3 py-2 text-sm backdrop-blur-sm hover:bg-black/60 transition-colors"
          aria-label="Leave the garden path"
        >
          <ArrowLeft size={16} />
          Leave path
        </button>

        {coarse ? null : statusChips}
      </div>

      <div className="pointer-events-auto absolute right-3 top-3 flex w-[min(92vw,10.5rem)] flex-col items-end gap-2">
        <OpenWorldMinimap world={world} player={player} hasMorningDew={canHarvestDew} />
        {coarse ? statusChips : null}
      </div>

      {/* Whisper-quiet center reticle: appears only when an interactive target is in range or gaze */}
      {!webglFailed && gazeTarget ? (
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5"
          aria-hidden="true"
          data-testid="walk-gaze-reticle"
        >
          <span
            className={`flex h-3.5 w-3.5 items-center justify-center rounded-full border ${
              reducedMotion ? '' : 'transition-all duration-300'
            } ${
              gazeTarget.kind === 'gift'
                ? 'border-amber-300/85 bg-amber-300/15 shadow-[0_0_10px_rgba(251,191,36,0.45)]'
                : gazeTarget.kind === 'vesper'
                ? 'border-[#c6a0ff]/85 bg-[#c6a0ff]/15 shadow-[0_0_10px_rgba(198,160,255,0.45)]'
                : gazeTarget.kind === 'pond'
                ? 'border-sky-300/80 bg-sky-300/15 shadow-[0_0_10px_rgba(125,211,252,0.4)]'
                : 'border-[#fff8ee]/75 bg-[#fff8ee]/12 shadow-[0_0_8px_rgba(255,248,238,0.3)]'
            }`}
          >
            <span className="h-1 w-1 rounded-full bg-[#fff8ee]/90" />
          </span>
          {locked ? (
            <span className="rounded-full bg-[#0d0913]/65 px-2 py-0.5 text-[10px] tracking-wide text-[#f0e7da]/85 backdrop-blur-sm">
              {gazeTarget.label}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Lightweight dev/toggleable Three.js telemetry overlay (Alt+Shift+D) */}
      {comfortPrefs?.showDebugOverlay && perfStats ? (
        <div
          className="pointer-events-none absolute left-3 top-14 rounded-xl border border-[#f0e7da]/20 bg-[#090710]/78 px-3 py-2 font-mono text-[10px] leading-relaxed text-[#f0e7da]/85 shadow-lg backdrop-blur-md"
          data-testid="walk-debug-overlay"
        >
          <div className="flex items-center gap-2 font-semibold text-[#fff8ee]">
            <span>{perfStats.fps} fps</span>
            <span className="text-[#f0e7da]/40">·</span>
            <span>{perfStats.drawCalls} calls</span>
            <span className="text-[#f0e7da]/40">·</span>
            <span>{perfStats.triangles.toLocaleString()} tris</span>
          </div>
          <div className="text-[#f0e7da]/70">
            plants {perfStats.activePlants} (LOD hi {perfStats.lodDetailPlants}) · inst{' '}
            {perfStats.instancedMeshes}
          </div>
          <div className="text-[#f0e7da]/60">
            style {perfStats.artStyle} · {perfStats.season}
          </div>
        </div>
      ) : null}

      {webglFailed ? (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-[#0d0913]/90 px-6 text-center">
          <div className="max-w-md space-y-3">
            <PersonSimpleWalk size={36} className="mx-auto" />
            <p className="text-lg font-medium">This device cannot open the walkable garden.</p>
            <p className="text-sm text-[#f0e7da]/70">WebGL is unavailable. Return to the illustrated garden to keep tending memories.</p>
            <button
              type="button"
              onClick={onExit}
              className="rounded-full border border-[#f0e7da]/30 px-4 py-2 text-sm"
            >
              Back to garden
            </button>
          </div>
        </div>
      ) : null}

      {!webglFailed && !locked && !coarse && !hidePointerHint ? (
        <div className="pointer-events-auto absolute bottom-4 left-4 flex items-center gap-2">
          <button
            type="button"
            onClick={onLock}
            aria-label="Lock pointer to look around the garden"
            className="flex items-center gap-2 rounded-full border border-[#f0e7da]/22 bg-[#0d0913]/52 px-3.5 py-2 text-xs text-[#f0e7da]/90 shadow-lg backdrop-blur-md hover:bg-[#0d0913]/72 transition-colors"
          >
            <span className="font-medium text-[#fff8ee]">Drag or click to look</span>
            <span className="hidden lg:inline text-[#f0e7da]/55">· WASD walk · Shift run · Q water · E remember</span>
          </button>
        </div>
      ) : null}

      {!webglFailed && (onTodChange || onToggleGuidedStroll || onCapturePostcard || onSelectBookmark) ? (
        <div
          className="pointer-events-auto absolute bottom-4 right-4 flex flex-wrap items-center justify-end gap-1.5"
          data-testid="walk-atmosphere-controls"
        >
          {onSelectBookmark ? (
            <div
              className="hidden md:flex items-center gap-0.5 rounded-full border border-[#f0e7da]/22 bg-[#0d0913]/55 p-1 backdrop-blur-md shadow-lg"
              role="group"
              aria-label="Scenic viewpoints"
            >
              <Compass size={13} className="ml-2 mr-1 text-[#f0e7da]/60" />
              {(
                [
                  { id: 'pergola', label: 'Gate' },
                  { id: 'pond', label: 'Koi Pond' },
                  { id: 'sanctuary', label: 'Sanctuary' },
                  { id: 'vesper', label: 'VESPER' },
                ] as const
              ).map((bm) => (
                <button
                  key={bm.id}
                  type="button"
                  onClick={() => onSelectBookmark(bm.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    bm.id === 'vesper'
                      ? 'text-[#c6a0ff] hover:text-[#eef3ff] hover:bg-[#c6a0ff]/20'
                      : 'text-[#f0e7da]/78 hover:text-[#fff8ee] hover:bg-white/12'
                  }`}
                >
                  {bm.label}
                </button>
              ))}
            </div>
          ) : null}

          {onTodChange ? (
            <div
              className="flex items-center gap-0.5 rounded-full border border-[#f0e7da]/22 bg-[#0d0913]/55 p-1 backdrop-blur-md shadow-lg"
              role="group"
              aria-label="Garden time of day"
            >
              {ATMOSPHERE_PRESETS.map((preset) => {
                const active = todOverride !== null && Math.abs(todOverride - preset.hour) < 0.2
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onTodChange(active ? null : preset.hour)}
                    title={preset.label}
                    className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-[#f0e7da]/28 text-[#fff8ee] shadow-sm'
                        : 'text-[#f0e7da]/72 hover:text-[#fff8ee] hover:bg-white/10'
                    }`}
                  >
                    {preset.id === 'dawn' || preset.id === 'golden' ? (
                      <SunHorizon size={13} />
                    ) : preset.id === 'day' ? (
                      <Sun size={13} />
                    ) : (
                      <MoonStars size={13} />
                    )}
                    <span className="hidden sm:inline">{preset.label}</span>
                  </button>
                )
              })}
              {todOverride !== null ? (
                <button
                  type="button"
                  onClick={() => onTodChange(null)}
                  title="Return to live local time"
                  className="flex items-center gap-1 rounded-full px-2 py-1 text-[11px] text-[#f0e7da]/65 hover:text-[#fff8ee] hover:bg-white/10 transition-colors"
                >
                  <Clock size={12} />
                </button>
              ) : null}
            </div>
          ) : null}

          {onToggleGuidedStroll ? (
            <button
              type="button"
              onClick={onToggleGuidedStroll}
              aria-pressed={guidedStroll}
              title={guidedStroll ? 'Pause guided stroll' : 'Start cinematic guided stroll'}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md shadow-lg transition-colors ${
                guidedStroll
                  ? 'border-amber-300/50 bg-amber-500/25 text-amber-100'
                  : 'border-[#f0e7da]/22 bg-[#0d0913]/55 text-[#f0e7da]/85 hover:bg-[#0d0913]/75'
              }`}
            >
              {guidedStroll ? <Pause size={13} weight="fill" /> : <Play size={13} weight="fill" />}
              <span>{guidedStroll ? 'Strolling' : 'Stroll'}</span>
            </button>
          ) : null}

          {onCycleWeather ? (
            <button
              type="button"
              onClick={onCycleWeather}
              aria-pressed={weatherMode === 'rain'}
              title={weatherMode === 'rain' ? 'Clear the rain' : 'Gentle garden rain'}
              aria-label="Toggle gentle garden rain"
              className={`flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-md shadow-lg transition-colors ${
                weatherMode === 'rain'
                  ? 'border-sky-300/50 bg-sky-500/25 text-sky-100'
                  : 'border-[#f0e7da]/22 bg-[#0d0913]/55 text-[#f0e7da]/85 hover:bg-[#0d0913]/75'
              }`}
            >
              <CloudRain size={14} />
            </button>
          ) : null}

          {onToggleSound ? (
            <button
              type="button"
              onClick={onToggleSound}
              aria-pressed={soundEnabled}
              title={soundEnabled ? 'Mute garden soundscape' : 'Play ambient garden soundscape'}
              aria-label={soundEnabled ? 'Mute garden soundscape' : 'Play ambient garden soundscape'}
              className={`flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-md shadow-lg transition-colors ${
                soundEnabled
                  ? 'border-emerald-300/50 bg-emerald-500/25 text-emerald-100'
                  : 'border-[#f0e7da]/22 bg-[#0d0913]/55 text-[#f0e7da]/85 hover:bg-[#0d0913]/75'
              }`}
            >
              {soundEnabled ? <SpeakerHigh size={14} /> : <SpeakerSlash size={14} />}
            </button>
          ) : null}

          {onToggleTendingCue ? (
            <button
              type="button"
              onClick={onToggleTendingCue}
              aria-pressed={Boolean(comfortPrefs?.showTendingCue)}
              title={
                comfortPrefs?.showTendingCue
                  ? 'Hide gentle light path toward plants needing care'
                  : 'Show gentle light path toward plants needing care'
              }
              aria-label="Toggle gentle tending light path"
              className={`flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-md shadow-lg transition-colors ${
                comfortPrefs?.showTendingCue
                  ? 'border-amber-300/45 bg-amber-500/20 text-amber-100'
                  : 'border-[#f0e7da]/22 bg-[#0d0913]/55 text-[#f0e7da]/75 hover:bg-[#0d0913]/75'
              }`}
            >
              <Sparkle size={14} />
            </button>
          ) : null}

          {onToggleHeadBob ? (
            <button
              type="button"
              onClick={onToggleHeadBob}
              aria-pressed={Boolean(comfortPrefs?.reduceHeadBob)}
              title={
                comfortPrefs?.reduceHeadBob
                  ? 'Steady camera active (head-bob reduced)'
                  : 'Reduce walking head-bob for comfort'
              }
              aria-label="Toggle reduced head-bob comfort mode"
              className={`flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-md shadow-lg transition-colors ${
                comfortPrefs?.reduceHeadBob
                  ? 'border-emerald-300/45 bg-emerald-500/20 text-emerald-100'
                  : 'border-[#f0e7da]/22 bg-[#0d0913]/55 text-[#f0e7da]/75 hover:bg-[#0d0913]/75'
              }`}
            >
              <Eye size={14} />
            </button>
          ) : null}

          {onToggleDebugOverlay && import.meta.env.DEV ? (
            <button
              type="button"
              onClick={onToggleDebugOverlay}
              aria-pressed={Boolean(comfortPrefs?.showDebugOverlay)}
              title="Toggle 3D performance stats (Alt+Shift+D)"
              aria-label="Toggle 3D performance overlay"
              className={`flex h-8 items-center justify-center rounded-full border px-2 font-mono text-[10px] backdrop-blur-md shadow-lg transition-colors ${
                comfortPrefs?.showDebugOverlay
                  ? 'border-sky-300/50 bg-sky-500/25 text-sky-100'
                  : 'border-[#f0e7da]/22 bg-[#0d0913]/55 text-[#f0e7da]/70 hover:bg-[#0d0913]/75'
              }`}
            >
              FPS
            </button>
          ) : null}

          {onCapturePostcard ? (
            <button
              type="button"
              onClick={onCapturePostcard}
              title="Save a postcard snapshot of this view"
              aria-label="Save a postcard snapshot"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#f0e7da]/22 bg-[#0d0913]/55 text-[#f0e7da]/85 backdrop-blur-md shadow-lg hover:bg-[#0d0913]/75 transition-colors"
            >
              <Camera size={14} />
            </button>
          ) : null}
        </div>
      ) : null}

      {nearVesperPortal && !nearby && !webglFailed && onEnterVesper ? (
        <div
          className="pointer-events-auto absolute bottom-28 left-1/2 w-[min(92vw,420px)] -translate-x-1/2 overflow-hidden rounded-2xl border border-[#c6a0ff]/45 bg-[#090814]/82 p-4 text-center shadow-2xl backdrop-blur-md"
          data-testid="vesper-portal-prompt"
        >
          <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-[#c6a0ff]">
            <span>✦</span>
            <span>VESPER · Sonic Sanctuary</span>
          </div>
          <p className="mt-1 text-sm text-[#eef3ff]/90">
            Step through the Resonance Archway into a walkable 3D visual music world for{' '}
            <span className="font-medium text-[#8ab4ff]">Nocturnal Transmissions</span>.
          </p>
          <button
            type="button"
            onClick={onEnterVesper}
            className="mt-3 inline-flex items-center gap-2 rounded-full bg-[#c6a0ff] hover:bg-[#d8bcff] px-4 py-1.5 text-xs font-semibold text-[#120b22] transition-colors shadow-md"
          >
            {coarse ? 'Enter VESPER 3D Experience' : 'E · Enter VESPER 3D Experience'}
          </button>
        </div>
      ) : null}

      {canHarvestDew && !nearby && !nearVesperPortal && !webglFailed ? (
        <div className="pointer-events-auto absolute bottom-28 left-1/2 w-[min(92vw,400px)] -translate-x-1/2 overflow-hidden rounded-2xl border border-emerald-400/40 bg-black/65 p-4 text-center shadow-2xl backdrop-blur-md">
          <div className="flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
            <span>✨</span>
            <span>Dawn Morning Dew Gathered</span>
          </div>
          <p className="mt-1 text-sm text-[#f0e7da]/90">
            Shimmering morning mist drifts over the pond waters.
          </p>
          <button
            type="button"
            onClick={onHarvestDew}
            className="mt-3 inline-flex items-center gap-2 rounded-full bg-emerald-400 hover:bg-emerald-300 px-4 py-1.5 text-xs font-semibold text-slate-950 transition-colors shadow-md"
          >
            {coarse ? 'Harvest Morning Dew (+3 Dew)' : 'E · Harvest Morning Dew (+3 Dew)'}
          </button>
        </div>
      ) : null}

      {nearby && !webglFailed ? (
        <div className="pointer-events-auto absolute bottom-28 left-1/2 w-[min(92vw,440px)] -translate-x-1/2 overflow-hidden rounded-2xl border border-[#f0e7da]/25 bg-black/60 shadow-2xl backdrop-blur-md">
          <div className="flex gap-3 p-3.5">
            {nearby.photoUrl ? (
              <img
                src={nearby.photoUrl}
                alt=""
                className="h-16 w-16 flex-shrink-0 rounded-lg object-cover border border-[#f0e7da]/20"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-wide text-[#f0e7da]/60 truncate">
                  {nearby.plantedBy
                    ? `Planted with love by ${nearby.plantedBy.login}`
                    : nearby.isSanctuaryCircle
                    ? 'The Sanctuary Circle'
                    : 'A memory grows here'}
                </p>
                {moistureLevel !== undefined ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide ${
                      healthStatus === 'thriving'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : healthStatus === 'healthy'
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                        : healthStatus === 'thirsty'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        : healthStatus === 'wilting'
                        ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                        : 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                    }`}
                  >
                    💧 {Math.round(moistureLevel)}% · {healthStatus ?? 'healthy'}
                  </span>
                ) : null}
              </div>
              <p className="line-clamp-2 text-sm font-medium mt-0.5">{nearby.title}</p>

              {nearby.hasUnreadReflection ? (
                <div className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-sky-300/30 bg-sky-500/15 px-2.5 py-0.5 text-[11px] text-sky-200">
                  <span>✦</span>
                  <span>
                    {(nearby.unreadReflectionCount ?? 1) === 1
                      ? 'An unread reflection rests here'
                      : `${nearby.unreadReflectionCount} unread reflections rest here`}
                  </span>
                </div>
              ) : null}

              {firstUnopenedGift && onOpenGift ? (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-amber-300/30 bg-amber-950/35 px-2.5 py-1.5">
                  <div className="min-w-0 text-[11px] text-amber-100/90">
                    <span className="font-medium">
                      {GIFT_METADATA[firstUnopenedGift.giftType].icon}{' '}
                      {GIFT_METADATA[firstUnopenedGift.giftType].label}
                    </span>
                    <span className="text-amber-200/70">
                      {' '}
                      from {firstUnopenedGift.senderLogin}
                      {firstUnopenedGift.giftType === 'dew_vial' ? ' · +20% Pure Dew' : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenGift(firstUnopenedGift.id)}
                    className="flex-shrink-0 rounded-full bg-amber-300/90 hover:bg-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-950 transition-colors"
                  >
                    Open
                  </button>
                </div>
              ) : null}

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {onWater ? (
                  canWater ? (
                    <button
                      type="button"
                      onClick={onWater}
                      className="rounded-full bg-cyan-500/90 hover:bg-cyan-400 px-3 py-1 text-xs font-semibold text-slate-950 transition-colors shadow-sm"
                    >
                      {nearby.isSleepingSeed
                        ? coarse
                          ? '💧 Send Gentle Care'
                          : 'Q · Send Gentle Care'
                        : coarse
                        ? nearby.plantedBy
                          ? '💧 Water with Care'
                          : moistureLevel !== undefined && moistureLevel <= 0
                          ? '✨ Revive'
                          : '💧 Water'
                        : nearby.plantedBy
                        ? 'Q · Water with Care'
                        : moistureLevel !== undefined && moistureLevel <= 0
                        ? 'Q · Revive (80%)'
                        : 'Q · Water (+25%)'}
                    </button>
                  ) : (
                    <span className="rounded-full bg-emerald-500/15 border border-emerald-500/25 px-2.5 py-1 text-xs text-emerald-300/80">
                      ✓ Soil is moist
                    </span>
                  )
                ) : null}

                {!nearby.isSleepingSeed ? (
                  <button
                    type="button"
                    onClick={onInteract}
                    className="rounded-full bg-[#f0e7da] hover:bg-white px-3 py-1 text-xs font-medium text-[#1a1220] transition-colors"
                  >
                    {coarse
                      ? nearby.plantedBy
                        ? 'Read Memory'
                        : 'Remember'
                      : nearby.plantedBy
                      ? 'E · Read Memory'
                      : 'E · Remember'}
                  </button>
                ) : null}
              </div>

              {onLeaveGift && !nearby.isSleepingSeed ? (
                <div className="mt-2.5 flex items-center gap-1.5 border-t border-[#f0e7da]/15 pt-2">
                  <span className="text-[10px] uppercase tracking-wider text-[#f0e7da]/55">
                    Leave 3D Gift:
                  </span>
                  {(['blossom_note', 'paper_lantern', 'dew_vial', 'wind_chime'] as const).map(
                    (gType) => (
                      <button
                        key={gType}
                        type="button"
                        onClick={() => onLeaveGift(gType)}
                        title={`Leave ${GIFT_METADATA[gType].label}: ${GIFT_METADATA[gType].description}`}
                        className="rounded-full border border-[#f0e7da]/20 bg-white/5 hover:bg-white/15 px-2 py-0.5 text-[11px] transition-colors"
                      >
                        {GIFT_METADATA[gType].icon} {GIFT_METADATA[gType].label.split(' ')[0]}
                      </button>
                    ),
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {coarse && !webglFailed ? (
        <div className="pointer-events-auto absolute bottom-6 left-4">
          <VirtualJoystick onChange={onStick} />
        </div>
      ) : null}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Compass,
  Queue,
  Pause,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  X,
} from '@phosphor-icons/react'
import type { PlayerState } from '@/lib/open-world/types'
import type { VesperTrack } from '@/lib/vesper/catalog'
import { formatVesperTime, type VesperPlayerState } from '@/lib/vesper/audio-engine'
import { getVesperPreset, VESPER_PRESET_LIST, type VesperPresetId } from '@/lib/vesper/presets'
import {
  VESPER_ARENA_RADIUS,
  VESPER_RETURN_GATE_POS,
  type VesperProximityTarget,
  type VesperTrackNodeLayout,
} from './VesperEngine'
import { VirtualJoystick } from '../VirtualJoystick'

interface VesperWalkHudProps {
  player: PlayerState
  trackLayouts: readonly VesperTrackNodeLayout[]
  audioState: VesperPlayerState
  nearby: VesperProximityTarget
  locked: boolean
  coarse: boolean
  webglFailed: boolean
  presetOverride: VesperPresetId | null
  visualIntensity: number
  onReturnToGarden: () => void
  onLock: () => void
  onTogglePlay: () => void
  onNext: (dir: 1 | -1) => void
  onSeek: (fraction: number) => void
  onVolumeChange: (vol: number) => void
  onToggleMute: () => void
  onStartRadio: () => void
  onSelectTrack: (track: VesperTrack, glide?: boolean) => void
  onSelectPresetOverride: (preset: VesperPresetId | null) => void
  onToggleVisualIntensity: () => void
  onGlideToRadio: () => void
  onGlideToReturnGate: () => void
  onStick: (stick: { x: number; y: number } | null) => void
}

const RADAR_SIZE = 116

function VesperRadar({
  player,
  trackLayouts,
  activeTrackId,
}: {
  player: PlayerState
  trackLayouts: readonly VesperTrackNodeLayout[]
  activeTrackId: string | null
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    canvas.width = RADAR_SIZE
    canvas.height = RADAR_SIZE

    const half = RADAR_SIZE / 2
    const scale = (RADAR_SIZE * 0.44) / VESPER_ARENA_RADIUS
    const toPx = (wx: number, wz: number) => ({
      x: half + wx * scale,
      y: half + wz * scale,
    })

    ctx.fillStyle = 'rgba(7,8,16,0.84)'
    ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE)

    // Arena ring
    ctx.strokeStyle = 'rgba(138,180,255,0.22)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(half, half, VESPER_ARENA_RADIUS * scale, 0, Math.PI * 2)
    ctx.stroke()

    // Central Radio Spire
    ctx.fillStyle = '#c6a0ff'
    ctx.beginPath()
    ctx.arc(half, half, 3.2, 0, Math.PI * 2)
    ctx.fill()

    // Return Gate beacon (emerald)
    const rg = toPx(VESPER_RETURN_GATE_POS.x, VESPER_RETURN_GATE_POS.z)
    ctx.fillStyle = '#34d399'
    ctx.fillRect(rg.x - 3, rg.y - 2, 6, 4)

    // 10 Track Monoliths
    for (const item of trackLayouts) {
      const p = toPx(item.x, item.z)
      const preset = getVesperPreset(item.track.preset)
      const active = item.track.id === activeTrackId
      if (active) {
        ctx.strokeStyle = preset.palette[0]
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.arc(p.x, p.y, 5.2, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.fillStyle = preset.palette[0]
      ctx.beginPath()
      ctx.arc(p.x, p.y, active ? 3.0 : 2.2, 0, Math.PI * 2)
      ctx.fill()
    }

    // Player heading triangle
    const me = toPx(player.x, player.z)
    ctx.save()
    ctx.translate(me.x, me.y)
    ctx.rotate(-player.yaw)
    ctx.fillStyle = '#eef3ff'
    ctx.beginPath()
    ctx.moveTo(0, -5.5)
    ctx.lineTo(3.6, 4.5)
    ctx.lineTo(-3.6, 4.5)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }, [player, trackLayouts, activeTrackId])

  return (
    <canvas
      ref={canvasRef}
      width={RADAR_SIZE}
      height={RADAR_SIZE}
      className="h-[116px] w-[116px] rounded-xl border border-[#8ab4ff]/30 shadow-xl"
      aria-label="VESPER Sonic Sanctuary radar"
      data-testid="vesper-radar"
    />
  )
}

export function VesperWalkHud({
  player,
  trackLayouts,
  audioState,
  nearby,
  locked,
  coarse,
  webglFailed,
  presetOverride,
  visualIntensity,
  onReturnToGarden,
  onLock,
  onTogglePlay,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onStartRadio,
  onSelectTrack,
  onSelectPresetOverride,
  onToggleVisualIntensity,
  onGlideToRadio,
  onGlideToReturnGate,
  onStick,
}: VesperWalkHudProps) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerTab, setDrawerTab] = useState<'tracks' | 'presets'>('tracks')

  const activeTrack = audioState.track
  const activePreset = getVesperPreset(presetOverride ?? activeTrack?.preset ?? 'vesper')
  const progressFrac =
    audioState.duration > 0 ? Math.min(1, audioState.currentTime / audioState.duration) : 0

  return (
    <div className="pointer-events-none absolute inset-0 z-20 text-[#eef3ff]">
      {/* Top-left: Return to Garden + Realm Pill */}
      <div className="pointer-events-auto absolute left-3 top-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onReturnToGarden}
          data-testid="vesper-return-garden-btn"
          className="flex items-center gap-2 rounded-full border border-[#6ee7b7]/35 bg-[#090c14]/75 px-3.5 py-2 text-sm font-medium text-[#e6fff4] backdrop-blur-md transition-colors hover:bg-[#111c1a]/90"
        >
          <ArrowLeft size={16} />
          <span>Return to Garden</span>
        </button>

        <div className="hidden sm:flex items-center gap-2 rounded-full border border-[#8ab4ff]/25 bg-[#07080e]/70 px-3 py-1.5 text-xs backdrop-blur-md">
          <span className="font-semibold tracking-wider text-[#c6a0ff]">VESPER</span>
          <span className="text-[#eef3ff]/30">·</span>
          <span className="text-[#eef3ff]/80">
            {audioState.mode === 'radio' ? 'Endless Radio' : 'Nocturnal Transmissions'}
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-medium"
            style={{
              backgroundColor: `${activePreset.palette[0]}26`,
              color: activePreset.palette[0],
            }}
          >
            {activePreset.label}
          </span>
        </div>
      </div>

      {/* Top-right: Radar + Quick Spatial Landmarks */}
      <div className="pointer-events-auto absolute right-3 top-3 flex flex-col items-end gap-2">
        <VesperRadar
          player={player}
          trackLayouts={trackLayouts}
          activeTrackId={activeTrack?.id ?? null}
        />
        <div
          className="hidden md:flex items-center gap-0.5 rounded-full border border-[#8ab4ff]/25 bg-[#07080e]/70 p-1 text-[11px] backdrop-blur-md"
          role="group"
          aria-label="VESPER viewpoints"
        >
          <Compass size={13} className="ml-1.5 mr-1 text-[#8ab4ff]/70" />
          <button
            type="button"
            onClick={onGlideToRadio}
            className="rounded-full px-2 py-0.5 text-[#eef3ff]/80 hover:bg-white/10 hover:text-white"
          >
            Spire
          </button>
          <button
            type="button"
            onClick={onGlideToReturnGate}
            className="rounded-full px-2 py-0.5 text-[#6ee7b7]/85 hover:bg-white/10 hover:text-[#a7f3d0]"
          >
            Garden Gate
          </button>
        </div>
      </div>

      {/* WebGL fallback */}
      {webglFailed ? (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-[#07080e]/92 px-6 text-center">
          <div className="max-w-md space-y-3">
            <Radio size={36} className="mx-auto text-[#c6a0ff]" />
            <p className="text-lg font-semibold">WebGL is unavailable for VESPER 3D</p>
            <p className="text-sm text-[#eef3ff]/70">
              You can still stream Nocturnal Transmissions using the player controls below, or return to your garden.
            </p>
            <button
              type="button"
              onClick={onReturnToGarden}
              className="rounded-full border border-[#eef3ff]/30 px-4 py-2 text-sm"
            >
              Return to Garden
            </button>
          </div>
        </div>
      ) : null}

      {/* Streaming error banner (non-blocking) */}
      {audioState.error ? (
        <div
          role="alert"
          className="pointer-events-auto absolute left-1/2 top-16 w-[min(92vw,420px)] -translate-x-1/2 rounded-xl border border-amber-400/40 bg-[#1a120a]/90 px-4 py-2 text-center text-xs text-amber-200 shadow-lg backdrop-blur-md"
        >
          {audioState.error}
        </div>
      ) : null}

      {/* Proximity Action Card */}
      {nearby && !webglFailed ? (
        <div
          className="pointer-events-auto absolute bottom-28 left-1/2 w-[min(92vw,430px)] -translate-x-1/2 rounded-2xl border border-[#c6a0ff]/35 bg-[#080a14]/82 p-3.5 shadow-2xl backdrop-blur-md"
          data-testid="vesper-proximity-card"
        >
          {nearby.kind === 'track' ? (
            <div className="flex items-center gap-3">
              <img
                src={nearby.track.cover}
                alt=""
                className="h-14 w-14 shrink-0 rounded-lg border border-white/15 object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-mono uppercase tracking-wider text-[#8ab4ff]">
                  Track {String(nearby.track.number).padStart(2, '0')} · {nearby.track.bpm} BPM ·{' '}
                  {getVesperPreset(nearby.track.preset).label}
                </p>
                <p className="truncate text-sm font-semibold">{nearby.track.title}</p>
                <p className="line-clamp-1 text-xs text-[#eef3ff]/70">{nearby.track.mood}</p>
              </div>
              <button
                type="button"
                onClick={() => onSelectTrack(nearby.track, false)}
                className="shrink-0 rounded-full bg-[#c6a0ff] px-3.5 py-1.5 text-xs font-semibold text-[#120b22] hover:bg-[#d8bcff]"
              >
                {activeTrack?.id === nearby.track.id && audioState.playing
                  ? 'Playing'
                  : coarse
                    ? 'Play'
                    : 'E · Play'}
              </button>
            </div>
          ) : nearby.kind === 'radio' ? (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-[#c6a0ff]">
                  VESPER Core Spire
                </p>
                <p className="text-sm font-semibold">Endless Radio Broadcast</p>
                <p className="text-xs text-[#eef3ff]/70">
                  Shuffled transmission morphing across all 11 visual realms.
                </p>
              </div>
              <button
                type="button"
                onClick={onStartRadio}
                className="shrink-0 rounded-full bg-[#8ab4ff] px-3.5 py-1.5 text-xs font-semibold text-[#0b1020] hover:bg-[#b0ccff]"
              >
                {coarse ? 'Tune Radio' : 'E · Radio'}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-[#6ee7b7]">
                  Botanical Portal
                </p>
                <p className="text-sm font-semibold">MemoryGarden Sanctuary</p>
                <p className="text-xs text-[#eef3ff]/70">
                  Step back through the archway to your 3D garden path.
                </p>
              </div>
              <button
                type="button"
                onClick={onReturnToGarden}
                className="shrink-0 rounded-full bg-[#6ee7b7] px-3.5 py-1.5 text-xs font-semibold text-[#072017] hover:bg-[#a7f3d0]"
              >
                {coarse ? 'Return' : 'E · Return'}
              </button>
            </div>
          )}
        </div>
      ) : null}

      {/* Viewport-bounded Tracks & 11-Presets Popover Drawer */}
      {drawerOpen ? (
        <div
          className="pointer-events-auto absolute bottom-24 right-3 z-30 flex max-h-[min(60dvh,420px)] w-[min(92vw,360px)] flex-col overflow-hidden rounded-2xl border border-[#8ab4ff]/30 bg-[#080a14]/94 shadow-2xl backdrop-blur-xl"
          data-testid="vesper-tracks-drawer"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-2.5">
            <div className="flex gap-1.5" role="tablist" aria-label="VESPER catalog and visuals">
              <button
                type="button"
                role="tab"
                aria-selected={drawerTab === 'tracks'}
                onClick={() => setDrawerTab('tracks')}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  drawerTab === 'tracks'
                    ? 'bg-[#c6a0ff]/25 text-[#eef3ff]'
                    : 'text-[#eef3ff]/65 hover:text-white'
                }`}
              >
                Tracks ({trackLayouts.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={drawerTab === 'presets'}
                onClick={() => setDrawerTab('presets')}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  drawerTab === 'presets'
                    ? 'bg-[#8ab4ff]/25 text-[#eef3ff]'
                    : 'text-[#eef3ff]/65 hover:text-white'
                }`}
              >
                3D Visuals ({VESPER_PRESET_LIST.length})
              </button>
            </div>
            <button
              type="button"
              aria-label="Close VESPER drawer"
              onClick={() => setDrawerOpen(false)}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[#eef3ff]/70 hover:bg-white/10 hover:text-white"
            >
              <X size={15} />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {drawerTab === 'tracks' ? (
              <div className="space-y-1">
                {trackLayouts.map(({ track }) => {
                  const isActive = activeTrack?.id === track.id
                  const p = getVesperPreset(track.preset)
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => {
                        onSelectTrack(track, true)
                        setDrawerOpen(false)
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                        isActive ? 'bg-white/14 ring-1 ring-[#c6a0ff]/50' : 'hover:bg-white/8'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: p.palette[0] }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[#eef3ff]">
                          {String(track.number).padStart(2, '0')} · {track.title}
                        </p>
                        <p className="truncate text-[11px] text-[#eef3ff]/60">{track.mood}</p>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-[#eef3ff]/55">
                        {track.duration}
                      </span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="space-y-1.5 p-1">
                <button
                  type="button"
                  onClick={() => onSelectPresetOverride(null)}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs transition-colors ${
                    presetOverride === null
                      ? 'border-[#c6a0ff]/60 bg-[#c6a0ff]/18 text-white'
                      : 'border-white/10 text-[#eef3ff]/75 hover:bg-white/8'
                  }`}
                >
                  <span className="font-medium">Auto (follow active track)</span>
                  <span className="text-[10px] opacity-70">Default</span>
                </button>
                <div className="grid grid-cols-2 gap-1.5">
                  {VESPER_PRESET_LIST.map((preset) => {
                    const selected = presetOverride === preset.id
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onSelectPresetOverride(preset.id)}
                        className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition-colors ${
                          selected
                            ? 'border-white/50 bg-white/15 text-white'
                            : 'border-white/10 bg-white/[0.03] text-[#eef3ff]/80 hover:bg-white/10'
                        }`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{
                            background: `linear-gradient(135deg, ${preset.palette[0]}, ${preset.palette[1] ?? preset.palette[0]})`,
                          }}
                        />
                        <span className="truncate font-medium">{preset.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Desktop Pointer-Lock Hint */}
      {!webglFailed && !locked && !coarse ? (
        <div className="pointer-events-auto absolute bottom-24 left-3 hidden lg:block">
          <button
            type="button"
            onClick={onLock}
            className="rounded-full border border-white/15 bg-[#07080e]/60 px-3 py-1.5 text-[11px] text-[#eef3ff]/75 backdrop-blur-md hover:bg-[#07080e]/85 hover:text-white"
          >
            Drag or click to look · WASD walk · Space play · R radio · E interact
          </button>
        </div>
      ) : null}

      {/* Mobile Virtual Joystick */}
      {coarse && !webglFailed ? (
        <div className="pointer-events-auto absolute bottom-24 left-4">
          <VirtualJoystick onChange={onStick} />
        </div>
      ) : null}

      {/* Bottom Nocturnal Transport Dock */}
      <div
        className="pointer-events-auto absolute bottom-3 left-3 right-3 mx-auto flex max-w-4xl items-center gap-3 rounded-2xl border border-[#8ab4ff]/25 bg-[#07080f]/82 px-3.5 py-2.5 shadow-2xl backdrop-blur-xl"
        data-testid="vesper-transport-dock"
      >
        {/* Active track info */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {activeTrack ? (
            <img
              src={activeTrack.cover}
              alt=""
              className="h-10 w-10 shrink-0 rounded-lg border border-white/15 object-cover"
            />
          ) : (
            <div className="h-10 w-10 shrink-0 rounded-lg bg-[#c6a0ff]/20" />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-[#eef3ff]">
              {activeTrack?.title ?? 'VESPER · Nocturnal Transmissions'}
            </p>
            <p className="truncate text-[11px] text-[#eef3ff]/65">
              {activeTrack
                ? `${activeTrack.artistName} · ${activeTrack.bpm} BPM`
                : 'Walk to a monolith or press Play'}
            </p>
          </div>
        </div>

        {/* Transport buttons */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous track"
            onClick={() => onNext(-1)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#eef3ff]/80 hover:bg-white/10 hover:text-white"
          >
            <SkipBack size={16} weight="fill" />
          </button>
          <button
            type="button"
            aria-label={audioState.playing ? 'Pause music' : 'Play music'}
            onClick={onTogglePlay}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#c6a0ff] text-[#120b22] shadow-md transition-colors hover:bg-[#d8bcff]"
          >
            {audioState.playing ? <Pause size={17} weight="fill" /> : <Play size={17} weight="fill" />}
          </button>
          <button
            type="button"
            aria-label="Next track"
            onClick={() => onNext(1)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#eef3ff]/80 hover:bg-white/10 hover:text-white"
          >
            <SkipForward size={16} weight="fill" />
          </button>
        </div>

        {/* Scrubber */}
        <div className="hidden md:flex flex-1 items-center gap-2">
          <span className="w-8 text-right font-mono text-[10px] text-[#eef3ff]/60">
            {formatVesperTime(audioState.currentTime)}
          </span>
          <input
            type="range"
            aria-label="Seek track position"
            min={0}
            max={1000}
            value={Math.round(progressFrac * 1000)}
            onChange={(e) => onSeek(Number(e.target.value) / 1000)}
            className="h-1 flex-1 cursor-pointer accent-[#c6a0ff]"
          />
          <span className="w-8 font-mono text-[10px] text-[#eef3ff]/60">
            {audioState.duration > 0
              ? formatVesperTime(audioState.duration)
              : activeTrack?.duration ?? '0:00'}
          </span>
        </div>

        {/* Volume + Radio + Visuals + Drawer */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label={audioState.muted ? 'Unmute VESPER audio' : 'Mute VESPER audio'}
            onClick={onToggleMute}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#eef3ff]/80 hover:bg-white/10 hover:text-white"
          >
            {audioState.muted ? <SpeakerSlash size={16} /> : <SpeakerHigh size={16} />}
          </button>
          <input
            type="range"
            aria-label="VESPER volume"
            min={0}
            max={100}
            value={audioState.muted ? 0 : Math.round(audioState.volume * 100)}
            onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
            className="hidden lg:block h-1 w-16 cursor-pointer accent-[#8ab4ff]"
          />
          <button
            type="button"
            onClick={onStartRadio}
            aria-pressed={audioState.mode === 'radio'}
            title="Endless shuffled VESPER Radio"
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              audioState.mode === 'radio'
                ? 'border-[#8ab4ff]/60 bg-[#8ab4ff]/25 text-[#eef3ff]'
                : 'border-white/15 bg-white/5 text-[#eef3ff]/80 hover:bg-white/12'
            }`}
          >
            <Radio size={14} />
            <span className="hidden sm:inline">Radio</span>
          </button>
          <button
            type="button"
            onClick={onToggleVisualIntensity}
            title={visualIntensity > 0.75 ? 'Visual intensity: Full' : 'Visual intensity: Calm'}
            aria-label="Toggle 3D visual intensity"
            className="hidden sm:flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/5 text-[#eef3ff]/80 hover:bg-white/12 hover:text-white"
          >
            <Sparkle size={14} weight={visualIntensity > 0.75 ? 'fill' : 'regular'} />
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            aria-expanded={drawerOpen}
            aria-label="Open VESPER tracks and 3D visual presets"
            className={`flex h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors ${
              drawerOpen
                ? 'border-[#c6a0ff]/60 bg-[#c6a0ff]/25 text-white'
                : 'border-white/15 bg-white/5 text-[#eef3ff]/80 hover:bg-white/12'
            }`}
          >
            <Queue size={15} />
            <span className="hidden sm:inline">Tracks</span>
          </button>
        </div>
      </div>
    </div>
  )
}

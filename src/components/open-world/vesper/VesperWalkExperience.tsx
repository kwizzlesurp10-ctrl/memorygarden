import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { isTypingTarget } from '@/lib/open-world/input'
import type { PlayerState } from '@/lib/open-world/types'
import { EYE_HEIGHT } from '@/lib/open-world/constants'
import { vesperAllTracks, vesperReleases, type VesperTrack } from '@/lib/vesper/catalog'
import { VesperAudioController, type VesperPlayerState } from '@/lib/vesper/audio-engine'
import type { VesperPresetId } from '@/lib/vesper/presets'
import {
  computeVesperTrackLayout,
  VesperEngine,
  type VesperProximityTarget,
} from './VesperEngine'
import { VesperWalkHud } from './VesperWalkHud'

export interface VesperWalkExperienceProps {
  onReturnToGarden: () => void
  autoStart?: boolean
}

export function VesperWalkExperience({
  onReturnToGarden,
  autoStart = true,
}: VesperWalkExperienceProps) {
  const reducedMotion = useReducedMotion()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<VesperEngine | null>(null)
  const audioRef = useRef<VesperAudioController | null>(null)
  const lookPointer = useRef<number | null>(null)
  const lastLook = useRef({ x: 0, y: 0 })
  const pointerDragged = useRef(false)
  const onReturnRef = useRef(onReturnToGarden)

  useEffect(() => {
    onReturnRef.current = onReturnToGarden
  }, [onReturnToGarden])

  const trackLayouts = useMemo(() => computeVesperTrackLayout(vesperAllTracks), [])

  const [player, setPlayer] = useState<PlayerState>({
    x: 0,
    y: EYE_HEIGHT,
    z: 21.5,
    yaw: 0,
    pitch: 0.04,
    bob: 0,
  })
  const [locked, setLocked] = useState(false)
  const [failed, setFailed] = useState(false)
  const [nearby, setNearby] = useState<VesperProximityTarget>(null)
  const [presetOverride, setPresetOverride] = useState<VesperPresetId | null>(null)
  const [visualIntensity, setVisualIntensity] = useState(1)
  const [coarse, setCoarse] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
  )
  const [audioState, setAudioState] = useState<VesperPlayerState>({
    queue: vesperAllTracks,
    index: 0,
    mode: 'album',
    track: vesperAllTracks[0] ?? null,
    playing: false,
    currentTime: 0,
    duration: 0,
    volume: 0.85,
    muted: false,
    error: null,
  })

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)')
    const onChange = () => setCoarse(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Mount audio controller & Three.js engine together with guaranteed cleanup
  useEffect(() => {
    const audio = new VesperAudioController()
    audioRef.current = audio
    const unsub = audio.subscribe((next) => setAudioState(next))

    if (autoStart && vesperReleases[0]) {
      audio.playRelease(vesperReleases[0].slug, 0)
    }

    const canvas = canvasRef.current
    if (canvas) {
      const engine = new VesperEngine(canvas, vesperAllTracks, {
        reducedMotion,
        hooks: {
          onPlayer: (nextPlayer, isLocked) => {
            setPlayer(nextPlayer)
            setLocked(isLocked)
          },
          onProximity: (target) => setNearby(target),
          onSelectTrack: (track) => {
            setPresetOverride(null)
            audio.playTrackById(track.id)
          },
          onToggleRadio: () => {
            setPresetOverride(null)
            audio.startRadio()
          },
          onReturnToGarden: () => onReturnRef.current(),
          sampleAudio: (nowSec) => audio.sampleAudio(nowSec),
        },
      })
      engineRef.current = engine
      setFailed(engine.failed)
    }

    return () => {
      unsub()
      engineRef.current?.dispose()
      engineRef.current = null
      audio.dispose()
      audioRef.current = null
    }
    // Mount once per realm entry; reactive props sync via dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    engineRef.current?.setActiveTrack(
      audioState.track,
      audioState.mode === 'radio',
      presetOverride,
    )
  }, [audioState.track, audioState.mode, presetOverride])

  useEffect(() => {
    engineRef.current?.setVisualIntensity(visualIntensity)
  }, [visualIntensity])

  // Keyboard shortcuts for VESPER transport (guarded against typing targets)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return
      if (e.code === 'Space') {
        e.preventDefault()
        audioRef.current?.toggle()
      } else if (e.code === 'KeyR') {
        e.preventDefault()
        setPresetOverride(null)
        audioRef.current?.startRadio()
      } else if (e.code === 'KeyM') {
        e.preventDefault()
        audioRef.current?.toggleMute()
      } else if (e.code === 'BracketRight') {
        e.preventDefault()
        audioRef.current?.next(1)
      } else if (e.code === 'BracketLeft') {
        e.preventDefault()
        audioRef.current?.next(-1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handleSelectTrack = useCallback((track: VesperTrack, glide = false) => {
    setPresetOverride(null)
    audioRef.current?.playTrackById(track.id)
    if (glide) engineRef.current?.glideToTrack(track.id)
  }, [])

  const handleStartRadio = useCallback(() => {
    setPresetOverride(null)
    audioRef.current?.startRadio()
  }, [])

  const handleToggleVisualIntensity = useCallback(() => {
    setVisualIntensity((v) => (v > 0.75 ? 0.55 : 1))
  }, [])

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#07080e]"
      data-testid="vesper-walk-experience"
      aria-label="VESPER 3D visual music walkthrough"
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none cursor-grab active:cursor-grabbing"
        tabIndex={0}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('[data-testid="open-world-joystick"]')) return
          if (e.button !== 0 && !coarse) return
          lookPointer.current = e.pointerId
          pointerDragged.current = false
          lastLook.current = { x: e.clientX, y: e.clientY }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (lookPointer.current !== e.pointerId) return
          const dx = e.clientX - lastLook.current.x
          const dy = e.clientY - lastLook.current.y
          if (Math.hypot(dx, dy) > 2) pointerDragged.current = true
          lastLook.current = { x: e.clientX, y: e.clientY }
          engineRef.current?.addLook(dx, dy)
        }}
        onPointerUp={(e) => {
          if (lookPointer.current === e.pointerId) {
            lookPointer.current = null
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId)
            }
            if (!pointerDragged.current && !locked) {
              engineRef.current?.handleCanvasClick(e.clientX, e.clientY)
            }
          }
        }}
        onPointerCancel={() => {
          lookPointer.current = null
        }}
        onDoubleClick={() => {
          if (!coarse) engineRef.current?.requestLock()
        }}
      />

      <VesperWalkHud
        player={player}
        trackLayouts={trackLayouts}
        audioState={audioState}
        nearby={nearby}
        locked={locked}
        coarse={coarse}
        webglFailed={failed}
        presetOverride={presetOverride}
        visualIntensity={visualIntensity}
        onReturnToGarden={onReturnToGarden}
        onLock={() => engineRef.current?.requestLock()}
        onTogglePlay={() => audioRef.current?.toggle()}
        onNext={(dir) => audioRef.current?.next(dir)}
        onSeek={(frac) => audioRef.current?.seek(frac)}
        onVolumeChange={(v) => audioRef.current?.setVolume(v)}
        onToggleMute={() => audioRef.current?.toggleMute()}
        onStartRadio={handleStartRadio}
        onSelectTrack={handleSelectTrack}
        onSelectPresetOverride={setPresetOverride}
        onToggleVisualIntensity={handleToggleVisualIntensity}
        onGlideToRadio={() => engineRef.current?.glideToRadio()}
        onGlideToReturnGate={() => engineRef.current?.glideToReturnGate()}
        onStick={(stick) => engineRef.current?.setStick(stick)}
      />
    </div>
  )
}

export default VesperWalkExperience

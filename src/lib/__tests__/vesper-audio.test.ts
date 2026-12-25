import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildVesperCatalog,
  DEFAULT_VESPER_MEDIA_BASE,
  shuffleVesperTracks,
  vesperAllTracks,
} from '@/lib/vesper/catalog'
import { getVesperPreset, VESPER_PRESET_LIST } from '@/lib/vesper/presets'
import {
  computeAudioSample,
  createBandAnalyzerState,
  formatVesperTime,
} from '@/lib/vesper/audio-engine'

describe('VESPER catalog, presets, and audio analyzer', () => {
  it('resolves all 10 Nocturnal Transmissions tracks against the configured Vercel media base', () => {
    const catalog = buildVesperCatalog('https://vesper-player.vercel.app/')
    expect(catalog.mediaBase).toBe(DEFAULT_VESPER_MEDIA_BASE)
    expect(catalog.releases).toHaveLength(1)
    expect(catalog.allTracks).toHaveLength(10)

    const first = catalog.allTracks[0]
    expect(first.title).toBe('VESPER AWAKENS')
    expect(first.bpm).toBe(132)
    expect(first.preset).toBe('awakening')
    expect(first.src).toBe(
      'https://vesper-player.vercel.app/albums/nocturnal-transmissions/tracks/01-vesper-awakens.mp3',
    )
    expect(first.cover).toBe(
      'https://vesper-player.vercel.app/albums/nocturnal-transmissions/covers/01-vesper-awakens.jpg',
    )

    const last = catalog.allTracks[9]
    expect(last.title).toBe('SIGNAL RELEASED')
    expect(last.preset).toBe('signal')
    expect(last.instrumental).toBe(true)
  })

  it('exposes all 11 VESPER visual presets and falls back cleanly to drift', () => {
    expect(VESPER_PRESET_LIST).toHaveLength(11)
    for (const track of vesperAllTracks) {
      const preset = getVesperPreset(track.preset)
      expect(preset.id).toBe(track.preset)
      expect(preset.palette.length).toBeGreaterThanOrEqual(4)
    }
    expect(getVesperPreset('unknown-id').id).toBe('vesper')
    expect(getVesperPreset(null).mode).toBe('drift')
  })

  it('avoids immediate repeat on radio shuffle when avoidFirstId is provided', () => {
    const firstId = vesperAllTracks[0].id
    // Deterministic rng that always yields 0 would normally leave index 0 or swap deterministically
    const shuffled = shuffleVesperTracks(vesperAllTracks, firstId, () => 0.999)
    expect(shuffled).toHaveLength(vesperAllTracks.length)
    expect(shuffled[0].id).not.toBe(firstId)
  })

  it('extracts bass/mid/high energy and triggers onset beats from FFT frequency data', () => {
    const state = createBandAnalyzerState()
    const freq = new Uint8Array(512)
    const wave = new Uint8Array(1024).fill(128)

    // Quiet baseline frame
    const quiet = computeAudioSample(freq, wave, state, 1.0, 132, true)
    expect(quiet.hasWave).toBe(true)
    expect(quiet.beat).toBe(false)
    expect(quiet.level).toBe(0)

    // Strong bass kick onset in bins 1..6
    for (let i = 1; i < 6; i++) freq[i] = 230
    for (let i = 10; i < 40; i++) freq[i] = 120
    const kick = computeAudioSample(freq, wave, state, 1.5, 132, true)
    expect(kick.beat).toBe(true)
    expect(kick.bass).toBeGreaterThan(0.35)
    expect(kick.mid).toBeGreaterThan(0.05)
    expect(kick.level).toBeGreaterThan(0.2)

    // Refractory window prevents double-triggering within 0.24s
    const immediateFollowup = computeAudioSample(freq, wave, state, 1.6, 132, true)
    expect(immediateFollowup.beat).toBe(false)
  })

  it('falls back to BPM-clock beats when AnalyserNode is unavailable', () => {
    const state = createBandAnalyzerState()
    const wave = new Uint8Array(1024).fill(128)
    computeAudioSample(null, wave, state, 0.1, 120, true)
    // At 120 BPM, beats occur every 0.5s
    const beatSample = computeAudioSample(null, wave, state, 0.55, 120, true)
    expect(beatSample.hasWave).toBe(false)
    expect(beatSample.beat).toBe(true)
    expect(beatSample.bass).toBeGreaterThan(0.1)
  })

  it('formats track timestamps safely', () => {
    expect(formatVesperTime(0)).toBe('0:00')
    expect(formatVesperTime(65)).toBe('1:05')
    expect(formatVesperTime(225)).toBe('3:45')
    expect(formatVesperTime(-3)).toBe('0:00')
    expect(formatVesperTime(Number.NaN)).toBe('0:00')
  })

  it('allows VESPER media streaming in vercel.json Content-Security-Policy media-src', () => {
    const raw = readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8')
    const config = JSON.parse(raw) as {
      headers?: Array<{ headers?: Array<{ key: string; value: string }> }>
    }
    const cspHeader = config.headers
      ?.flatMap((rule) => rule.headers ?? [])
      .find((h) => h.key.toLowerCase() === 'content-security-policy')

    expect(cspHeader).toBeDefined()
    const directives = (cspHeader?.value ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
    const mediaSrc = directives.find((d) => d.startsWith('media-src '))

    expect(mediaSrc).toBeDefined()
    expect(mediaSrc).toContain("'self'")
    expect(mediaSrc).toContain('blob:')
    expect(mediaSrc).toContain('data:')
    expect(mediaSrc).toContain(DEFAULT_VESPER_MEDIA_BASE)
  })
})

import type { VesperPresetId } from './presets'

export interface VesperArtist {
  id: string
  name: string
  handle: string
  url: string
}

export interface VesperRawTrack {
  slug: string
  title: string
  file: string
  duration: string
  bpm: number
  preset: VesperPresetId
  mood: string
  instrumental?: boolean
  src?: string
  cover?: string
}

export interface VesperRawRelease {
  slug: string
  type: 'album' | 'single'
  title: string
  artist: string
  year: number
  credit?: string
  blurb?: string
  cover?: string
  tracks: readonly VesperRawTrack[]
}

export interface VesperTrack {
  id: string
  number: number
  slug: string
  title: string
  file: string
  duration: string
  bpm: number
  preset: VesperPresetId
  mood: string
  instrumental?: boolean
  src: string
  cover: string
  releaseSlug: string
  releaseTitle: string
  releaseType: 'album' | 'single'
  artistName: string
}

export interface VesperRelease {
  slug: string
  type: 'album' | 'single'
  title: string
  artist: string
  artistInfo: VesperArtist
  year: number
  credit: string
  blurb?: string
  coverUrl: string
  tracks: readonly VesperTrack[]
}

export const DEFAULT_VESPER_MEDIA_BASE = 'https://vesper-player.vercel.app'

export function resolveVesperMediaBase(override?: string): string {
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_VESPER_MEDIA_BASE
      ? String(import.meta.env.VITE_VESPER_MEDIA_BASE)
      : ''
  const raw = (override ?? envBase) || DEFAULT_VESPER_MEDIA_BASE
  return raw.replace(/\/+$/, '')
}

export const VESPER_ARTISTS: Record<string, VesperArtist> = {
  kwizzlesurp: {
    id: 'kwizzlesurp',
    name: 'Kwizzlesurp X',
    handle: '@keithstworld',
    url: 'https://x.com/keithstworld',
  },
}

const RAW_RELEASES: readonly VesperRawRelease[] = [
  {
    slug: 'nocturnal-transmissions',
    type: 'album',
    title: 'Nocturnal Transmissions',
    artist: 'kwizzlesurp',
    year: 2026,
    credit: 'Music by Kwizzlesurp X @keithstworld',
    blurb:
      'A nocturnal digital consciousness named Vesper drifts through fractured neon cities: desire, isolation, collapse, and release.',
    cover: 'cover.jpg',
    tracks: [
      {
        slug: 'vesper-awakens',
        title: 'VESPER AWAKENS',
        file: '01-vesper-awakens',
        duration: '3:45',
        bpm: 132,
        preset: 'awakening',
        mood: 'First consciousness stirring in a server farm at 3 a.m.',
      },
      {
        slug: 'pulse-lock',
        title: 'PULSE-LOCK',
        file: '02-pulse-lock',
        duration: '3:20',
        bpm: 138,
        preset: 'club',
        mood: 'Warehouse at peak, Detroit electro grit',
      },
      {
        slug: 'dark-end-counterpart',
        title: 'DARK-END COUNTERPART',
        file: '03-dark-end-counterpart',
        duration: '3:50',
        bpm: 66,
        preset: 'smolder',
        mood: 'The same warehouse after everyone has left',
      },
      {
        slug: 'spectral-rain',
        title: 'SPECTRAL RAIN',
        file: '04-spectral-rain',
        duration: '4:10',
        bpm: 128,
        preset: 'rain',
        mood: 'Granular rain morphing into glass and back',
        instrumental: true,
      },
      {
        slug: 'nameless-hook',
        title: 'NAMELESS HOOK',
        file: '05-nameless-hook',
        duration: '3:35',
        bpm: 140,
        preset: 'stutter',
        mood: 'Dense internal rhyme, micro-timing glitches',
      },
      {
        slug: 'veins-open',
        title: 'VEINS OPEN',
        file: '06-veins-open',
        duration: '3:25',
        bpm: 136,
        preset: 'bloom',
        mood: 'Ecstatic release, neon stabs that bloom and collapse',
      },
      {
        slug: 'static-prayer',
        title: 'STATIC PRAYER',
        file: '07-static-prayer',
        duration: '3:40',
        bpm: 130,
        preset: 'static',
        mood: 'A whispered prayer through dead air',
      },
      {
        slug: 'rewrite-protocol',
        title: 'REWRITE PROTOCOL',
        file: '08-rewrite-protocol',
        duration: '3:15',
        bpm: 142,
        preset: 'code',
        mood: 'Reading code aloud, a technical rebirth',
      },
      {
        slug: 'last-frequency',
        title: 'LAST FREQUENCY',
        file: '09-last-frequency',
        duration: '4:00',
        bpm: 128,
        preset: 'fade',
        mood: 'Long reverb tails decaying into silence',
      },
      {
        slug: 'signal-released',
        title: 'SIGNAL RELEASED',
        file: '10-signal-released',
        duration: '3:30',
        bpm: 60,
        preset: 'signal',
        mood: 'Everything collapsing into one sustained tone',
        instrumental: true,
      },
    ],
  },
]

function buildMediaPath(
  mediaBase: string,
  releaseSlug: string,
  value: string | undefined,
  folder: string,
  ext: string,
): string {
  if (!value) return ''
  if (/^https?:\/\//.test(value)) return value
  if (value.startsWith('/')) return `${mediaBase}${value}`
  const name = value.includes('.') ? value : `${value}.${ext}`
  return `${mediaBase}/albums/${releaseSlug}/${folder ? `${folder}/` : ''}${name}`
}

export function buildVesperCatalog(mediaBaseOverride?: string): {
  mediaBase: string
  releases: readonly VesperRelease[]
  albums: readonly VesperRelease[]
  singles: readonly VesperRelease[]
  allTracks: readonly VesperTrack[]
} {
  const mediaBase = resolveVesperMediaBase(mediaBaseOverride)
  const releases: VesperRelease[] = RAW_RELEASES.map((raw) => {
    const artistInfo = VESPER_ARTISTS[raw.artist] ?? {
      id: raw.artist,
      name: raw.artist,
      handle: '',
      url: '',
    }
    const credit =
      raw.credit ??
      `Music by ${artistInfo.name}${artistInfo.handle ? ` ${artistInfo.handle}` : ''}`
    const coverUrl = buildMediaPath(
      mediaBase,
      raw.slug,
      raw.cover ?? raw.tracks[0]?.file,
      raw.cover ? '' : 'covers',
      'jpg',
    )
    const tracks: VesperTrack[] = raw.tracks.map((t, i) => ({
      id: `${raw.slug}/${t.slug}`,
      number: i + 1,
      slug: t.slug,
      title: t.title,
      file: t.file,
      duration: t.duration,
      bpm: t.bpm,
      preset: t.preset ?? 'vesper',
      mood: t.mood,
      instrumental: t.instrumental,
      src: buildMediaPath(mediaBase, raw.slug, t.src ?? t.file, 'tracks', 'mp3'),
      cover: t.cover
        ? buildMediaPath(mediaBase, raw.slug, t.cover, 'covers', 'jpg')
        : t.file
          ? buildMediaPath(mediaBase, raw.slug, t.file, 'covers', 'jpg')
          : coverUrl,
      releaseSlug: raw.slug,
      releaseTitle: raw.title,
      releaseType: raw.type,
      artistName: artistInfo.name,
    }))
    return {
      slug: raw.slug,
      type: raw.type,
      title: raw.title,
      artist: raw.artist,
      artistInfo,
      year: raw.year,
      credit,
      blurb: raw.blurb,
      coverUrl,
      tracks,
    }
  })

  return {
    mediaBase,
    releases,
    albums: releases.filter((r) => r.type === 'album'),
    singles: releases.filter((r) => r.type === 'single'),
    allTracks: releases.flatMap((r) => r.tracks),
  }
}

const defaultCatalog = buildVesperCatalog()

export const vesperReleases = defaultCatalog.releases
export const vesperAlbums = defaultCatalog.albums
export const vesperSingles = defaultCatalog.singles
export const vesperAllTracks = defaultCatalog.allTracks

export function getVesperRelease(slug: string): VesperRelease | null {
  return vesperReleases.find((r) => r.slug === slug) ?? null
}

export function getVesperTrack(id: string): VesperTrack | null {
  return vesperAllTracks.find((t) => t.id === id) ?? null
}

export function shuffleVesperTracks(
  list: readonly VesperTrack[],
  avoidFirstId?: string,
  rng: () => number = Math.random,
): VesperTrack[] {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  if (avoidFirstId && a.length > 1 && a[0].id === avoidFirstId) {
    ;[a[0], a[1]] = [a[1], a[0]]
  }
  return a
}

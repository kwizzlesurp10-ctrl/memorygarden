# Mission: Transform VESPER Audio Player into a Walkable 3D Audiovisual Realm Reachable Inside MemoryGarden's 3D Garden Walkthrough

## Context & Repositories
You are working across two existing Vite + React 19 projects on this machine:
1. **Target App — MemoryGarden (`/home/keef/memorygarden`)**
   - Tech stack: React 19, TypeScript, Vite 8, Tailwind CSS 4, Three.js (`0.184.0`) with `EffectComposer` + `UnrealBloomPass` + `OutputPass`, `ACESFilmicToneMapping`.
   - Existing 3D Walkthrough architecture:
     - `src/components/open-world/OpenWorldGarden.tsx` (React host, pointer-lock/drag-look, ambient audio bridge, HUD wiring)
     - `src/components/open-world/engine.ts` (`OpenWorldEngine` — Three.js scene, camera, shadows, bloom composer, raycaster, `guidedStroll`, scenic bookmark glides)
     - `src/components/open-world/OpenWorldHud.tsx` (HUD, `OpenWorldMinimap`, scenic viewpoint bookmarks, mobile `VirtualJoystick`, proximity action card)
     - `src/lib/open-world/layout.ts`, `src/lib/open-world/types.ts`, `src/lib/open-world/locomotion.ts`, `src/lib/open-world/input.ts` (world layout, bounds, paths, collision, first-person movement)
     - `src/lib/ambient-garden-engine.ts` (procedural garden soundscape)
2. **Source App — VESPER Audio Player (`/home/keef/vesper-player`)**
   - Live Vercel deployment: `https://vesper-player.vercel.app` (`vercel.json` already serves `/albums/(.*)` with `Access-Control-Allow-Origin: *` and `Cache-Control: public, max-age=86400`).
   - Current state to transform into 3D:
     - **Catalog (`src/data/catalog.js`)**: Album **Nocturnal Transmissions** (2026, Kwizzlesurp X `@keithstworld`) with 10 tracks (`01-vesper-awakens` through `10-signal-released`), each with `title`, `slug`, `src` MP3, `cover` JPG, `duration`, `bpm`, `preset`, `mood`, and `instrumental` flag, structured to support future albums/singles cleanly.
     - **Playback & Web Audio Graph (`src/player/PlayerProvider.jsx`)**: Album queue + endless shuffled **Radio Mode**, `<audio crossOrigin="anonymous">` routed into Web Audio `AnalyserNode` (`fftSize: 1024`, `smoothingTimeConstant: 0.8`), `MediaSession` hardware media keys, seek/volume/prev/next.
     - **Audio Analysis & 11 Visual Presets (`src/visuals/presets.js`, `src/visuals/engine.js`)**: Real-time `bass` / `mid` / `high` / `level` bands, rolling-average onset `beat` detection, 1024-sample time-domain `wave` buffer, BPM-clock synthetic fallback when paused/unavailable, smooth 2.4s preset crossfades, and all 11 visual modes:
       `drift` (`vesper`), `breath` (`awakening`), `pulse` (`club`), `smolder`, `rain`, `stutter`, `bloom`, `static`, `code`, `fade`, `signal`.

---

## Core Product Goal
Build a **walkable 3D visual music experience** inside MemoryGarden ("**VESPER: Sonic Sanctuary**") that:
1. Is **physically reachable directly from inside MemoryGarden's 3D Garden Walkthrough** (`viewMode === 'walk'`) via a diegetic 3D portal landmark (and a quick-glide HUD bookmark), with seamless return to the exact spot in the 3D Garden.
2. Transforms **VESPER's entire current audio player + 11 audio-reactive visual presets + album/radio catalog** into an immersive, navigable Three.js 3D space you walk through—**not** a flat 2D iframe or modal overlay.

---

## Detailed Architectural Requirements

### 1. Diegetic Portal Entry & Realm Transition (Inside MemoryGarden 3D Walkthrough)
- **3D Portal Landmark**: Add a dedicated **Vesper Resonance Archway** landmark in `src/lib/open-world/layout.ts` and render it inside `OpenWorldEngine` (on a dedicated nocturnal grove branch path, cleanly separated from `pond`, `shed`, `sanctuaryCircle`, and memory beds so no plants overlap it).
  - Visually harmonize with MemoryGarden's aesthetic while hinting at Vesper: mossy stone/obsidian archway with subtle pulsing violet/cyan rim glow, floating sound-ring particles, and a softly rotating vinyl/signal halo.
  - Display the portal marker on `OpenWorldMinimap`.
  - Add a `"Vesper"` scenic bookmark in `OpenWorldHud` that smoothly glides the player toward the archway, and when within proximity, show a HUD prompt (`E · Enter VESPER Soundscape` on desktop / tap button on mobile).
- **Seamless Realm Switching**:
  - Entering the portal triggers a short camera glide + bloom/fog crossfade, smoothly fades out `GardenAmbientEngine` (remembering whether it was enabled), disposes or cleanly pauses the garden render loop without leaking WebGL buffers/listeners, and mounts the **Vesper 3D Walkthrough Realm**.
  - Exiting the Vesper realm (via the physical **Return to Garden** gate inside the 3D music world, a persistent HUD `"Return to Garden"` button, or `Esc` exit flow) disposes all Vesper Three.js GPU resources cleanly, pauses/stops Vesper audio, restores the player's prior garden pose outside the portal, and restores `GardenAmbientEngine` if it was active.
  - Preserve all existing MemoryGarden 3D walkthrough capture bridges (`walk-capture-bridge.ts`), plant tending (`Q`/`E`), and `pixel-art` / `watercolor` modes without regression.

### 2. VESPER Audio & Catalog Integration Layer (TypeScript, Lazy-Loaded)
- Create a clean, typed module under `src/lib/vesper/` (`catalog.ts`, `presets.ts`, `audio-engine.ts`):
  - **Media Base Configuration**: Read `VITE_VESPER_MEDIA_BASE` with default `'https://vesper-player.vercel.app'` so MP3s (`/albums/<slug>/tracks/<file>.mp3`) and covers (`/albums/<slug>/covers/<file>.jpg`, `/albums/<slug>/cover.jpg`) stream directly over HTTPS with `crossOrigin="anonymous"` using Vesper's existing CORS headers.
  - **Catalog Schema**: Mirror Vesper's `releases` (`albums` / `singles`), `artists`, and `allTracks` structure (including all 10 tracks of *Nocturnal Transmissions* with exact metadata, BPM, mood, and preset IDs), plus optional runtime JSON catalog fetch support so new Vesper releases can appear automatically.
  - **Web Audio + Analysis Engine**:
    - Port Vesper's `PlayerProvider` state machine (Album mode, Endless shuffled Radio mode, play/pause, next/prev with 3s restart-on-back behavior, seek, volume, `MediaSession` metadata & transport handlers).
    - Port Vesper's frequency band extractor (`bass`, `mid`, `high`, `level`, smoothed energy, onset `beat` trigger, normalized time-domain waveform array, and BPM-clock fallback when audio is paused or `AnalyserNode` is blocked).
    - Respect browser autoplay policies gracefully: initialize/resume `AudioContext` on the portal entry click/keypress (`E`) so music starts cleanly without silent failures, and surface non-blocking error toasts if a track fails to load offline.

### 3. The Walkable 3D VESPER Visual Music World (`src/components/open-world/vesper/`)
Design a nocturnal, high-craft Three.js architectural space (**Nocturnal Transmission Pavilion / Neon Observatory Walkway** surrounded by an endless reactive sky dome, reflective dark-glass floor, and radial listening gallery) sharing MemoryGarden's locomotion system (`WASD`, `Shift` sprint, pointer-lock & click-drag look, mobile `VirtualJoystick`, `useReducedMotion`):
- **Spatialized Album & Track Installations**:
  - Arrange the **10 tracks of *Nocturnal Transmissions*** as walkable 3D sonic monoliths / listening pedestals in a circular amphitheater around a central **Vesper Core Reactor / Radio Spire**.
  - Each track monolith displays its **album/track cover texture** (loaded with CORS-safe `TextureLoader` and graceful fallback), track number, glowing title/BPM sigil, and a localized audio-reactive aura tinted by its preset palette.
  - Walking up to any monolith surfaces a proximity HUD card showing track title, mood text, BPM, duration, and `E · Play Track` (or click/raycast directly). Walking up to the central **Radio Spire** lets you trigger **Endless Radio Mode** (`E · Tune VESPER Radio`).
  - Include a subtle **3D spatial proximity resonance** (monoliths brighten and pulse as you approach; the currently playing track's monolith projects a beam/conduit into the central sky reactor).
- **True 3D Translation of All 11 VESPER Visual Presets (with Smooth 2.4s Crossfades)**:
  1. `vesper` (`drift`): Floating luminous polyhedra & soft additive bokeh orbs drifting upward through midnight fog, repelled gently by the player's position.
  2. `awakening` (`breath`): Expansive breathing concentric light-halo rings & slow rising motes around the central spire with fine vertical light-drop filaments.
  3. `club` (`pulse`): Beat-triggered expanding 3D shockwave tori, radial spark bursts, sweeping volumetric laser planes, and synchronized strobe bloom (clamped/disabled under `prefers-reduced-motion`).
  4. `smolder`: Low crimson volumetric ember plumes, drifting ash particles, dark moody vignette lighting, and beat-synced horizon light streaks.
  5. `rain`: 3D slanted spectral glass-rain instanced streaks, expanding glowing floor ripple rings where drops strike the reflective floor, and high-frequency crystalline glints.
  6. `stutter`: Quantized 16th-note BPM-stepped floating horizontal equalizer light-bars orbiting the gallery that snap and flare on mid/high transients.
  7. `bloom`: Continuous curl-noise particle blossoms erupting from the central core into spiraling neon petals on every bass peak.
  8. `static`: Layered procedural scanline/film-grain sky shader, floating pale dust motes, and subtle beat-driven horizontal glitch displacement planes.
  9. `code`: 3D vertical rain curtains of glowing monospace glyph columns surrounding the walkway that accelerate with audio level and glitch magenta on beats.
  10. `fade`: Ultra-slow decaying memory wisps and wide concentric floor ripples with long ghostly trails and muted lavender/indigo fog.
  11. `signal`: Multi-ribbon 3D live oscilloscope waveform ribbons spanning the sky/gallery walls driven directly by the 1024-sample Web Audio time-domain `wave` buffer, with rising light sparks.
- **Performance & Accessibility Safeguards**:
  - Code-split / lazy-load the entire Vesper 3D module so MemoryGarden's initial load and 2D garden bundle size do not regress.
  - Adaptive DPR & particle density throttling to hold smooth FPS on mobile/integrated GPUs.
  - Strict `prefers-reduced-motion` support (disable strobe flashes, reduce particle velocity/density, soften camera bob).
  - Full GPU disposal (`geometry`, `material`, `texture`, `EffectComposer`, `AudioContext`/listeners) on unmount/realm exit.

### 4. Minimalist Diegetic VESPER 3D HUD
- Build a clean, unobtrusive dark-glass HUD (`VesperWalkHud.tsx`):
  - Top-left: `"Return to Garden"` button + current realm/mode pill (`Album` / `Radio`).
  - Top-right: Mini-radar showing the 10 track monoliths, central Radio Spire, active track beacon, and Return Gate.
  - Bottom transport dock: Current track cover thumbnail, title, mood subtitle, Play/Pause (`Space`), Prev/Next, interactive seek bar, volume slider, **Radio Mode** toggle, **Tracklist / Preset Quick-Jump** popover (viewport-constrained & scrollable), and a **Visual Intensity** toggle.
  - Ensure all keyboard controls (`Space`, `WASD`, `E`, `M`, `R`) ignore typing targets (`isTypingTarget`) and never conflict with MemoryGarden's global shortcuts.

---

## Execution Plan & Verification Gates
1. **Audit & Plan**: Inspect `OpenWorldGarden.tsx`, `engine.ts`, `OpenWorldHud.tsx`, `layout.ts`, `ambient-garden-engine.ts`, and `vesper-player/src/*`. Preserve all unrelated uncommitted changes in `/home/keef/memorygarden`.
2. **Core VESPER Data + Audio Engine**: Implement `src/lib/vesper/{catalog,presets,audio-engine}.ts` with unit tests.
3. **3D Portal in MemoryGarden**: Add the Vesper Resonance Archway to `layout.ts`, `engine.ts`, `OpenWorldHud.tsx`, and `OpenWorldGarden.tsx` with proximity interaction, minimap icon, scenic bookmark, and clean audio handoff.
4. **3D VESPER Realm & 11 Presets**: Build `VesperWalkExperience`, `VesperEngine`, the 10 track monoliths + Radio Spire + Return Gate, all 11 preset renderers with crossfading, reflective floor, bloom, and `VesperWalkHud`.
5. **Verify End-to-End**: Run `typecheck`, `lint`, `test`, `build`, and live browser verification.

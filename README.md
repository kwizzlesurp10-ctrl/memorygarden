# MemoryGarden 🌱

**Production:** [memorygarden.vercel.app](https://memorygarden.vercel.app)

[content-to-enhance id="introduction"]
MemoryGarden is a calm, emotional space for the moments that matter: plant each memory like a seed, tend it over time, and watch it grow across an illustrated garden, a first-person **Walk** built on **Three.js**, and community groves — never rushed, never noisy, always yours. Choose among **six plant art styles** (from watercolor to pixel-art); the 2D canvas and 3D Walk share growth through **`elder`**, with optional **trait slots** and a gentle **unlock** economy that rewards revisits without turning the garden into a grind. The app is **local-first** by default; optional Edge APIs on Vercel add AI, sync, Stripe payments, and shared gardens when you configure them.
[/content-to-enhance]

## What is MemoryGarden?

[content-to-enhance id="memory-garden-concept"]
MemoryGarden reimagines how we preserve and revisit memories. Instead of flipping through static albums, your moments live as plants in a garden that responds to you:

- **Grow over time** — Plants advance through eight stages (`seed` → `sprout` → `seedling` → `young` → `bud` → `bloom` → `mature` → `elder`) as you visit and reflect; neglect and care both leave traces you can feel.
- **Reflect emotions** — AI-assisted tone hints shape variety, hybrid genetics, and color so the garden mirrors how each memory feels.
- **Encourage reflection** — Add notes when you revisit; **Dream a Plant** (with fullscreen close-up preview), **Garden Lens**, and a **canvas plant close-up** overlay deepen the story; **gentle whispers** (rule-of-three) nudge you back without guilt.
- **Create connections** — Spatial proximity, clustering, parent-linked **hybrids**, and **3D gifts** at plant bases weave social bonds into the landscape.
- **Adapt to seasons** — Light, mood, **weather-linked canvas atmosphere**, and seasonal gradients follow real time; **The Grove Project** unlocks five community milestone tiers as collective waterings grow.
- **Express yourself** — Stage-gated **trait slots** (palette, pattern, adornments) and a **Garden Unlocks** wallet let you personalize plants as you tend, separate from paid cosmetics.
[/content-to-enhance]

## Features

[content-to-enhance id="core-features"]
### 🌿 Plant & Tend Memories
- **Planting**: Upload a photo (IndexedDB for blobs), write about the moment, and watch your memory sprout on the canvas.
- **Tending**: Open memories often to advance stages; reflections and growth metrics deepen each return visit. **Edit plant** (when unlocked) adjusts variety/stage metadata without erasing your history.
- **Traits & unlocks**: `trait-system` slots unlock with growth; earn currency via achievements in **Garden Unlocks** and reroll cosmetics thoughtfully.
- **Hybrids**: Link two parent memories to spawn a genetically seeded hybrid variety.
- **Dream a Plant**: LLM-driven hybrid genomes (JSON + SVG motifs) from a poetic prompt; review growth in a **fullscreen close-up** overlay with per-stage scrubbing before you store the seed in the shed.
- **Fertilizer Boost**: **Garden Boost** (standard) is free; **Premium** and **Legendary** fertilizer and the **Starlight** cosmetic pack use **Stripe Checkout** — entitlements apply only after webhook verification (see [PAYMENTS.md](./PAYMENTS.md)).

### ✨ AI-Powered Insights
- **Emotional tone**: Text is classified (`kind: classify`); on **Anthropic**, **Haiku** classifies and **Sonnet** reflects. With **xAI Grok**, both kinds share **`XAI_MODEL`** (default `grok-4.20-0309-non-reasoning`) with different token limits.
- **Dream JSON**: Hybrid genomes call **`POST /api/llm`** with **`jsonMode: true`** so motifs return as structured JSON for SVG rendering.
- **Garden AI**: Poetic reflections and prompts that connect nearby memories without overwhelming your voice.
- **Memory Clusters**: Thematic or temporal groupings for mood-first browsing.

### 🎨 Beautiful Views
- **Garden**: Illustrated pan-and-zoom canvas with **six SVG art-style filters** (`watercolor`, `botanical-illustration`, `pixel-art`, `oil-painting`, `studio-ghibli`, `photorealistic`), **Garden Lens** (loupe detail on a memory), and **tap-to-close-up** on canvas plants.
- **Walk**: First-person open world — **Three.js** terrain, **CC0 Kenney / Quaternius** scenery with hybrid dusk tinting, watercolor pond/shoreline/rocks, and **pixel-art → voxel** plants with stepped oaks, voxel hills, and night tints when that style is active.
- **Timeline**, **Clusters**, **Bloom Wall**: Chronological, grouped, and spotlight layouts for full blooms.
- **Storage Shed**: Archive and restore memories without losing your garden history.
- **Community explore**: Browse public groves when **`DATABASE_URL`** (Neon) powers `/api/gardens`.

### 👥 Collaboration, Gifts & Privacy
- **Collaborative / community gardens**: Join, plant, water, and reflect via the Gardens API.
- **3D gifts & dew vials**: Leave mesh-backed gifts at a plant; opening converts notes into keepsake reflections.
- **Gentle whispers**: At most three compassionate re-engagement prompts per week (anniversaries, gifts, thirst, solstice).
- **Privacy**: **camouflage** (coordinate-stable hiding) and **sleeping_seed** (contemplation-ring placeholders) for shared views.
- **Legal**: Draft policies at **`/privacy`**, **`/terms`**, and **`/refunds`** (marked for counsel review in the UI).

### 🌓 Living Atmosphere
- **Day / night**, **seasonal mood**, and **weather overlays** on the canvas with optional ambient sound.
- **Grove Project** (five tiers): birdbath → fireflies → sakura → starlight fountain → aurora as community waterings rise.

### ⌨️ Power user affordances
- **Keyboard shortcuts** (`?` cheat sheet), **PWA** install, and **`web+memorygarden://`** protocol handlers when supported.
- **Accessibility**: `GardenPlantAccessibilityLayer` + `memoryPlantA11yLabel` for screen-reader-friendly plants, reduced-motion respect (canvas + Walk), and a mobile shell tuned for contrast and touch targets.
[/content-to-enhance]

## Technical Architecture

[content-to-enhance id="how-it-works"]
MemoryGarden is a client-heavy **React 19 + TypeScript** app tuned for smooth, organic motion and local-first data.

### Frontend stack
- **Vite** — Dev server and production bundle.
- **Tailwind CSS** + **Framer Motion** + **Radix UI** — Layout, springs, and accessible primitives.
- **Persistence** — `useKV` from `@/lib/storage` scopes structured data per local user in **localStorage**; photos and heavy blobs use **IndexedDB**.
- **Plant art styles** — `PLANT_ART_STYLES` + SVG `PlantArtStyleDefs`; Walk reads the same `ArtStyle` for mesh vs voxel plant rendering and dusk readability.
- **Validation** — `src/lib/validation.ts` exposes `ValidationResult<T>` (discriminated success/error) for memories, gardens, preferences, and API payloads.
- **Traits & unlocks** — `src/lib/trait-system.ts` and `src/lib/unlock-system.ts` drive stage-gated cosmetics and achievement currency client-side.
- **LLM client** — `getLLMProvider()` in `src/lib/llm-client.ts`: HTTP **`POST /api/llm`** first, optional **`window.spark`** where present, then a static no-network fallback.
- **Analytics** — `@vercel/analytics` in `main.tsx` when deployed on Vercel (privacy-preserving page views only).

### Walk (open world)
- **`OpenWorldEngine`** (`src/components/open-world/engine.ts`) — **three** WebGL renderer, terrain mesh, instanced plant groups with **3D mesh parity to 2D growth stages**, CC0 GLB scenery from `public/models/cc0/`, and hooks for proximity, watering SFX, elder capture poses, and pond interact.

### Edge API routes (Vercel)
| Route | Purpose |
| --- | --- |
| **`POST /api/llm`** | Body `{ prompt, kind?: 'classify' \| 'reflect', jsonMode?: boolean }`. Prefers **`XAI_API_KEY`** (Grok), else **`ANTHROPIC_API_KEY`** (Haiku / Sonnet). Rate-limited; returns **503** when unconfigured. |
| **`GET\|POST /api/sync`** | Optional per-user document in **Vercel KV** (`KV_REST_*`). Photos do **not** sync — metadata and reflections do. When **`NEON_AUTH_BASE_URL`** is set, requires a verified session (`api/lib/session-user-id.ts`). |
| **`POST /api/gardens`** | Community gardens on **Neon** (`DATABASE_URL`); actions `join`, `leave`, `plant`, `water`, `reflect`; privacy query `camouflage` \| `sleeping_seed`. |
| **`POST /api/payments/create-checkout-session`**, **`POST /api/payments/webhook`**, **`GET /api/payments/entitlements`**, **`POST /api/payments/consume`** | Stripe Checkout, webhook fulfillment, KV entitlements. See **[PAYMENTS.md](./PAYMENTS.md)**. |
| **`GET /api/auth/me`**, **`POST /api/auth/link-local`**, **`POST /api/auth/restore-entitlements`** | Neon-linked account restore, JWT verification (`NEON_AUTH_JWKS_URL` optional), entitlement merge when auth is enabled. |

### Sub-projects
- **Volatility Sentinel** (`volatility-sentinel/`) — Standalone Python example (CoinGecko); run separately from the Vite app.
[/content-to-enhance]

## Getting Started

[content-to-enhance id="usage"]
### Prerequisites
- **Node.js** `^22.12` or `^24` (see `package.json` `engines`)
- **pnpm** 9 (`packageManager` field)

### Installation
1. Clone the repository:
   ```bash
   git clone https://github.com/kwizzlesurp10-ctrl/memorygarden.git
   cd memorygarden
   ```
2. Install dependencies:
   ```bash
   pnpm install --frozen-lockfile
   ```
   Alternatively: `npm install --legacy-peer-deps` (matches `.npmrc` if you do not use pnpm).

### Development
```bash
pnpm run dev
```
Default Vite port **5173** unless overridden.

### Production build
```bash
pnpm run build
pnpm run typecheck   # strict TS pass
```
Output lands in **`dist/`** for static hosting.

### Quality checks
```bash
pnpm run lint
pnpm test
```

### Preview the production bundle
```bash
pnpm run preview
```

## Testing

**Vitest** covers garden logic, storage, validation, LLM client wiring, grove milestones, gentle whispers, privacy camouflage, payments entitlements, Neon session user id / auth guard, dream close-up bounds, plant art-style filters, CC0 walk assets, open-world helpers, voxel/pixel walk cues, trait/unlock systems, and plant accessibility labels.

### Commands
- **One-off**: `pnpm test` — **875** tests across **91** files (current mainline; all passing).
- **Watch**: `pnpm run test:watch`
- **Coverage**: `pnpm run test:coverage`
[/content-to-enhance]

## Deployment

[content-to-enhance id="configuration"]
Deploy as a **Vercel** static SPA plus Edge functions. Minimum viable deploy needs only the built `dist/`; features light up per env var.

### AI — `/api/llm`
- Set **`XAI_API_KEY`** for Grok — both `classify` and `reflect` use **`XAI_MODEL`** (optional; default `grok-4.20-0309-non-reasoning`). Set **`jsonMode: true`** in the client for Dream hybrid JSON.
- Otherwise set **`ANTHROPIC_API_KEY`** — classify uses `claude-haiku-4-5-20251001`, reflect uses `claude-sonnet-4-6`.
- Without keys, the route returns **503** and the UI falls back gracefully.

### Sync — `/api/sync`
- **`KV_REST_API_URL`** + **`KV_REST_API_TOKEN`** (Upstash / Vercel KV).
- Syncs structured garden JSON per user; **photos stay on-device** (IndexedDB).
- With **`NEON_AUTH_BASE_URL`**, sync requires a verified JWT; KV `userId` binds to the linked primary local profile (`api/lib/session-user-id.ts`), not a spoofed client id.

### Auth — Neon (production cutover)
- **`NEON_AUTH_BASE_URL`** (server / Edge) and **`VITE_NEON_AUTH_URL`** (client build). Optional **`NEON_AUTH_JWKS_URL`** overrides JWKS discovery (`api/lib/neon-jwt.ts`).
- **`DATABASE_URL`** + migration `db/migrations/001_mg_neon_account_linking.sql` for account linking.
- When auth is enabled, **sync and payments require sign-in**; local-only gardening without sign-in still works.
- Operator checklist: **[docs/GO_LIVE.md](./docs/GO_LIVE.md)** · transfer packet: **[SALE_READINESS.md](./SALE_READINESS.md)**.

### Community — `/api/gardens`
- **`DATABASE_URL`** → Neon Postgres (serverless driver).

### Payments — `/api/payments/*`
- Stripe Checkout + webhook fulfillment; entitlements in KV.
- Price IDs and webhook setup: **[PAYMENTS.md](./PAYMENTS.md)** (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_*`, `PUBLIC_APP_URL`, optional **`VITE_STRIPE_PUBLISHABLE_KEY`**, **`VERCEL_URL`** fallback for return URLs).
- Idempotent live product helper: `pnpm run stripe:setup-live` (run locally with live key — not from CI).

### Build & CI
- Pushes to **`main`**: install + `pnpm run build` (or equivalent CI recipe).
- **`.npmrc`** `legacy-peer-deps=true` when using npm.
- Header **Sync to cloud** reflects real KV status and backs off on **503** so users are never misled.

## Privacy & Data
- **Local-first**: Memories and media default to the browser; nothing leaves the device except explicit sync, share, community publish, or AI text you submit.
- **AI payloads**: Classification uses truncated text; reflections may include short neighboring snippets — not photos or full account profiles.
- **Community privacy**: Non-owners see camouflaged or sleeping-seed projections per garden policy.
- **Export**: Full-garden export from settings when you want a portable archive.
[/content-to-enhance]

## Roadmap

[content-to-enhance id="roadmap"]
Directions worth prioritizing as MemoryGarden matures:

- **Collaboration** — Richer shared-garden presence, invites, and conflict-safe merges for joint tending.
- **Export & print** — Higher-fidelity PDF and poster layouts from Bloom Wall and timeline.
- **Accessibility & i18n** — Continue canvas and Walk HUD audits, `GardenPlantAccessibilityLayer` coverage, reduced-motion paths, and extract copy for translation.
- **Performance at scale** — Continue canvas virtualization, Walk LOD, voxel budget for pixel-art mode, and asset prioritization for gardens with **500+** plants.
- **Progression balance** — Tune trait/unlock pacing so achievements feel rewarding without overshadowing quiet reflection.
- **Auth & entitlements** — Smoother Neon-linked restore across devices without weakening local-first defaults; counsel-approved legal copy and operator contact on public pages; keep operator docs (e.g. **SALE_READINESS.md**) aligned with current test counts and LLM env vars.
[/content-to-enhance]

## FAQ

[content-to-enhance id="faq"]
**Where does my data live?**  
By default on your device: scoped localStorage for structured data and IndexedDB for photos/audio. Cloud sync of metadata is optional (KV). Community gardens store shared rows in Neon when `DATABASE_URL` is set.

**Are photos sent to the AI?**  
No. AI routes use text (and brief reflection context), not image bytes. `api/sync.ts` explicitly excludes photo payloads from KV documents.

**Which LLM runs in production?**  
`POST /api/llm` prefers **xAI Grok** when `XAI_API_KEY` is set (one shared `XAI_MODEL` for classify and reflect); otherwise **Anthropic** Haiku (classify) or Sonnet (reflect). **Dream a Plant** may set **`jsonMode: true`** for structured hybrid JSON. The browser never sees API keys. Spark builds may still use `window.spark.llm` via `getLLMProvider()` order.

**Do I need to sign in?**  
Not for local gardening. When **`NEON_AUTH_BASE_URL`** is configured in production, **cloud sync** and **Stripe checkout** require a verified Neon session; free Garden Boost still works without sign-in.

**What are plant stages and art styles?**  
Eight stages — `seed`, `sprout`, `seedling`, `young`, `bud`, `bloom`, `mature`, `elder` — computed in `getPlantStage()` from visits, age, and growth signals (`src/lib/types.ts`). Six **`ArtStyle`** values filter 2D SVG plants and steer Walk rendering (including **voxel** mode for `pixel-art`). **Trait slots** unlock as stages advance; **Garden Unlocks** tracks achievement currency separately from Stripe entitlements.

**How do community privacy modes work?**  
**`camouflage`** keeps private memories visually indistinguishable without leaking text/coordinates to non-owners; **`sleeping_seed`** shows contemplation-ring placeholders. Query param on garden reads matches `api/gardens/lib/community-memory-privacy.ts`.

**How do I contribute or report an issue?**  
Open GitHub issues and pull requests on [kwizzlesurp10-ctrl/memorygarden](https://github.com/kwizzlesurp10-ctrl/memorygarden).
[/content-to-enhance]

## License

MIT — see [LICENSE](./LICENSE) (includes GitHub Spark template copyright notice).

---

**Remember**: Your garden is yours alone. Take your time, be gentle with yourself, and let your memories grow. 🌺
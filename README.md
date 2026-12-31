# MemoryGarden 🌱

**Production:** [memorygarden.vercel.app](https://memorygarden.vercel.app)

[content-to-enhance id="introduction"]
MemoryGarden is a calm, emotional space for the moments that matter: plant each memory like a seed, tend it over time, and watch it grow across an illustrated garden, a first-person **Walk** built on **Three.js**, and community groves — never rushed, never noisy, always yours. Choose among **six plant art styles** (from watercolor to pixel-art); the 2D canvas and 3D Walk share growth through **`elder`**. Unlock **five cosmetic trait slots** per plant (palette → aura) via **PlantCustomizer**, and spend garden currencies from **Garden Collection** (dew, sunlight, pollen, starlight). The app is **local-first** by default; optional Edge APIs on Vercel add AI, cloud sync, **Stripe** consumables, **Paddle** Sanctuary Membership, Neon auth, and shared gardens when you configure them.
[/content-to-enhance]

## What is MemoryGarden?

[content-to-enhance id="memory-garden-concept"]
MemoryGarden reimagines how we preserve and revisit memories. Instead of flipping through static albums, your moments live as plants in a garden that responds to you:

- **Grow over time** — Plants advance through eight stages (`seed` → `sprout` → `seedling` → `young` → `bud` → `bloom` → `mature` → `elder`) as you visit and reflect; neglect and care both leave traces you can feel.
- **Dress each plant** — Five **trait slots** unlock with stage (`palette`, `pattern`, `adornment`, `accent`, `aura`); cosmetics are earned via the **Garden Collection** wallet, never pay-to-win growth.
- **Reflect emotions** — AI-assisted tone hints shape variety, hybrid genetics, and color so the garden mirrors how each memory feels.
- **Encourage reflection** — Add notes when you revisit; **Dream a Plant** (JSON genome + fullscreen close-up preview), **Garden Lens**, and a **canvas plant close-up** overlay deepen the story; **gentle whispers** (rule-of-three) nudge you back without guilt.
- **Create connections** — Spatial proximity, clustering, parent-linked **hybrids**, and **3D gifts** at plant bases weave social bonds into the landscape.
- **Adapt to seasons** — Canvas **WeatherEffects** and Walk **gentle rain** (HUD toggle) layer mood on real time and season; **The Grove Project** unlocks five community milestone tiers as collective waterings grow.
[/content-to-enhance]

## Features

[content-to-enhance id="core-features"]
### 🌿 Plant & Tend Memories
- **Planting**: Upload a photo (IndexedDB for blobs), write about the moment, and watch your memory sprout on the canvas.
- **Tending**: Open memories often to advance stages; reflections and growth metrics deepen each return visit.
- **PlantCustomizer**: Edit **five trait slots** (palette, pattern, adornment, accent, aura) from **MemoryCard** once each slot unlocks by stage.
- **Garden Collection**: Earn **dew / sunlight / pollen / starlight** while tending; spend on palettes, patterns, and adornments (cosmetic-only).
- **Hybrids**: Link two parent memories to spawn a genetically seeded hybrid variety.
- **Dream a Plant**: LLM hybrid genomes via **`jsonMode`** on `/api/llm`; review growth in a **fullscreen close-up** overlay with per-stage scrubbing before you store the seed in the shed.
- **Fertilizer Boost**: **Garden Boost** (standard) is free; **Premium** and **Legendary** fertilizer and the **Starlight** cosmetic pack use **Stripe Checkout** — entitlements apply only after webhook verification (see [PAYMENTS.md](./PAYMENTS.md)).
- **Sanctuary Membership**: Optional monthly/yearly subscription via **Paddle** overlay checkout + Customer Portal (billing isolated from memory payloads; see legal copy at **`/privacy`**).

### ✨ AI-Powered Insights
- **Emotional tone**: Text is classified (`kind: classify`) with **Claude Haiku** or fast Grok; reflections use **Claude Sonnet** or the configured Grok model (`XAI_MODEL`).
- **Garden AI**: Poetic reflections and prompts that connect nearby memories without overwhelming your voice.
- **Memory Clusters**: Thematic or temporal groupings for mood-first browsing.

### 🎨 Beautiful Views
- **Garden**: Illustrated pan-and-zoom canvas with **six SVG art-style filters**, **`WeatherEffects`** (rain, mist, sunbeams tied to **GardenMood**), **Garden Lens**, and **tap-to-close-up** on canvas plants.
- **Walk**: First-person open world — **Three.js** terrain, **CC0 Kenney / Quaternius** scenery, watercolor pond/shoreline, **pixel-art → voxel** plants, **gentle rain** streaks (HUD toggle), guided stroll, and narrow **trunk colliders** on elder oaks so canopy scale does not block movement.
- **Timeline**, **Clusters**, **Bloom Wall**: Chronological, grouped, and spotlight layouts for full blooms.
- **Storage Shed**: Archive and restore memories without losing your garden history.
- **Community explore**: Browse public groves when **`DATABASE_URL`** (Neon) powers `/api/gardens`.

### 👥 Collaboration, Gifts & Privacy
- **Collaborative / community gardens**: Join, plant, water, and reflect via the Gardens API.
- **3D gifts & dew vials**: Leave mesh-backed gifts at a plant; opening converts notes into keepsake reflections.
- **Gentle whispers**: At most three compassionate re-engagement prompts per week (anniversaries, gifts, thirst, solstice).
- **Privacy**: **camouflage** (coordinate-stable hiding) and **sleeping_seed** (contemplation-ring placeholders) for shared views.
- **Legal**: Draft policies at **`/privacy`**, **`/terms`**, and **`/refunds`** (Paddle Merchant-of-Record language where subscriptions are enabled).

### 🌓 Living Atmosphere
- **Day / night** and **seasonal mood** with optional ambient sound.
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
- **Traits & unlocks** — `src/lib/trait-system.ts` (slot progression + visuals), `src/lib/unlock-system.ts` (wallet + catalog), **`PlantCustomizer`** + **`GardenUnlocks`** UI.
- **Plant art styles** — `PLANT_ART_STYLES` + SVG `PlantArtStyleDefs`; Walk reads the same `ArtStyle` for mesh vs voxel plant rendering and dusk readability.
- **Validation** — `src/lib/validation.ts` exposes `ValidationResult<T>` (discriminated success/error) for memories, gardens, preferences, and API payloads.
- **LLM client** — `getLLMProvider()` in `src/lib/llm-client.ts`: HTTP **`POST /api/llm`** first, optional **`window.spark`** where present, then a static no-network fallback.

### Walk (open world)
- **`OpenWorldEngine`** (`src/components/open-world/engine.ts`) — **three** WebGL renderer, terrain mesh, instanced plant groups with **3D mesh parity to 2D growth stages**, CC0 GLB scenery from `public/models/cc0/`, **`layoutGardenWorld`** trunk colliders (`plantColliderRadius`), proximity care paths, watering SFX, elder capture poses, and pond interact.

### Edge API routes (Vercel)
| Route | Purpose |
| --- | --- |
| **`POST /api/llm`** | Body: `{ prompt, kind?: 'classify' \| 'reflect', jsonMode?: boolean }`. Prefers **`XAI_API_KEY`** (Grok, `XAI_MODEL`), else **`ANTHROPIC_API_KEY`** (Haiku / Sonnet). Rate-limited; **503** when unconfigured. |
| **`GET\|POST /api/sync`** | Optional per-user document in **Vercel KV** (`KV_REST_*`). Photos do **not** sync. With Neon auth, requires verified JWT (`session-user-id` binds KV to linked local id). |
| **`/api/gardens`** | Community gardens on **Neon** (`DATABASE_URL`); join, plant, water, reflect; privacy query `camouflage` \| `sleeping_seed`. |
| **`/api/payments/*`** | **Stripe** Checkout + webhook fulfillment; **Paddle** subscription webhook + **`customer-portal`**; entitlements merged in KV. See **[PAYMENTS.md](./PAYMENTS.md)**. |
| **`GET /api/auth/me`** | Returns linked Neon session + local link snapshot when JWT valid. |
| **`POST /api/auth/link-local`** | Links current browser local id to signed-in Neon user (**409** if already linked elsewhere). |
| **`GET /api/auth/restore-entitlements`** | Merges KV entitlements across all linked local ids for a new device. |

JWT verification uses **`NEON_AUTH_BASE_URL`** with optional **`NEON_AUTH_JWKS_URL`** override (`api/lib/neon-jwt.ts`).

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

**Vitest** covers garden logic, storage, validation, LLM client wiring, grove milestones, gentle whispers, privacy camouflage, payments entitlements, Neon session user id / auth guard, dream close-up bounds, plant art-style filters, CC0 walk assets, open-world helpers, voxel/pixel walk cues, and plant accessibility labels.

### Commands
- **One-off**: `pnpm test` — **919** tests across **100** files (current mainline; all passing).
- **Watch**: `pnpm run test:watch`
- **Coverage**: `pnpm run test:coverage`
[/content-to-enhance]

## Deployment

[content-to-enhance id="configuration"]
Deploy as a **Vercel** static SPA plus Edge functions. Minimum viable deploy needs only the built `dist/`; features light up per env var.

### AI — `/api/llm`
- Set **`XAI_API_KEY`** for Grok (`XAI_MODEL` optional; default `grok-4.20-0309-non-reasoning`). Classify + reflect share the same Grok model when xAI is primary.
- Otherwise set **`ANTHROPIC_API_KEY`** — classify uses `claude-haiku-4-5-20251001`, reflect uses `claude-sonnet-4-6`.
- **`jsonMode: true`** in the POST body enables JSON object responses (Dream hybrids and structured classify output).
- Without keys, the route returns **503** and the UI falls back gracefully.

### Sync — `/api/sync`
- **`KV_REST_API_URL`** + **`KV_REST_API_TOKEN`** (Upstash / Vercel KV).
- Syncs structured garden JSON per user; **photos stay on-device** (IndexedDB).
- With **`NEON_AUTH_BASE_URL`**, sync requires a verified JWT; KV `userId` binds to the linked primary local profile (`api/lib/session-user-id.ts`), not a spoofed client id.

### Auth — Neon (production cutover)
- **`NEON_AUTH_BASE_URL`** (server / Edge) and **`VITE_NEON_AUTH_URL`** (client build).
- **`NEON_AUTH_JWKS_URL`** — optional JWKS override; default `${NEON_AUTH_BASE_URL}/.well-known/jwks.json`.
- **`DATABASE_URL`** + migration `db/migrations/001_mg_neon_account_linking.sql` for account linking (`/api/auth/me`, `link-local`, `restore-entitlements`).
- When auth is enabled, **sync and payments require sign-in**; local-only gardening without sign-in still works.
- Operator checklist: **[docs/GO_LIVE.md](./docs/GO_LIVE.md)** · transfer packet: **[SALE_READINESS.md](./SALE_READINESS.md)**.

### Community — `/api/gardens`
- **`DATABASE_URL`** → Neon Postgres (serverless driver).

### Payments — Stripe consumables & Paddle subscriptions
- **Stripe** Checkout + webhook fulfillment for fertilizer SKUs and cosmetic packs; entitlements in KV.
- Price IDs and webhook setup: **[PAYMENTS.md](./PAYMENTS.md)** (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_*`, `PUBLIC_APP_URL` or **`VERCEL_URL`**).
- **Paddle** Sanctuary Membership: `PADDLE_API_KEY`, `PADDLE_NOTIFICATION_WEBHOOK_SECRET` (or `PADDLE_WEBHOOK_SECRET`), `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` (or `VITE_PADDLE_*`), price IDs (`NEXT_PUBLIC_PADDLE_PRICE_MONTHLY` / `YEARLY`), optional `PADDLE_ENV` (`sandbox` \| `production`).
- Idempotent live Stripe helper: `pnpm run stripe:setup-live` (run locally with live key — not from CI). Paddle seed script: `scripts/paddle-seed-memorygarden.mjs`.

### Build & CI
- Pushes to **`main`**: install + `pnpm run build` (or equivalent CI recipe).
- **`.npmrc`** `legacy-peer-deps=true` when using npm.
- Header **Sync to cloud** reflects real KV status and backs off on **503** so users are never misled.

## Privacy & Data
- **Local-first**: Memories and media default to the browser; nothing leaves the device except explicit sync, share, community publish, or AI text you submit.
- **AI payloads**: Classification uses truncated text; reflections may include short neighboring snippets — not photos or full account profiles.
- **Billing isolation**: Paddle subscription metadata (customer id, status) is stored separately from sanctuary memory rows (see **`/privacy`**).
- **Community privacy**: Non-owners see camouflaged or sleeping-seed projections per garden policy.
- **Export**: Full-garden export from settings when you want a portable archive.
[/content-to-enhance]

## Roadmap

[content-to-enhance id="roadmap"]
Directions worth prioritizing as MemoryGarden matures:

- **Collaboration** — Richer shared-garden presence, invites, and conflict-safe merges for joint tending.
- **Export & print** — Higher-fidelity PDF and poster layouts from Bloom Wall and timeline.
- **Traits & collection** — More earn paths for Garden Collection currencies; seasonal limited cosmetics without growth paywalls.
- **Accessibility & i18n** — Continue canvas and Walk HUD audits, `GardenPlantAccessibilityLayer` coverage, reduced-motion paths, and extract copy for translation.
- **Performance at scale** — Continue canvas virtualization, Walk LOD, voxel budget for pixel-art mode, and asset prioritization for gardens with **500+** plants.
- **Auth & billing** — Smoother Neon-linked restore across devices; unified post-purchase UX across Stripe consumables and Paddle subscriptions; counsel-approved legal copy on public pages.
[/content-to-enhance]

## FAQ

[content-to-enhance id="faq"]
**Where does my data live?**  
By default on your device: scoped localStorage for structured data and IndexedDB for photos/audio. Cloud sync of metadata is optional (KV). Community gardens store shared rows in Neon when `DATABASE_URL` is set.

**Are photos sent to the AI?**  
No. AI routes use text (and brief reflection context), not image bytes. `api/sync.ts` explicitly excludes photo payloads from KV documents.

**Which LLM runs in production?**  
`POST /api/llm` prefers **xAI Grok** when `XAI_API_KEY` is set (classify + reflect share **`XAI_MODEL`**); otherwise **Anthropic** Haiku (classify) or Sonnet (reflect). Pass **`jsonMode: true`** for structured JSON (Dream hybrids). The browser never sees API keys. Spark builds may still use `window.spark.llm` via `getLLMProvider()` order.

**Do I need to sign in?**  
Not for local gardening. When **`NEON_AUTH_BASE_URL`** is configured in production, **cloud sync** and paid checkout require a verified Neon session; free Garden Boost and cosmetic earn loops still work without sign-in. Use **`/api/auth/link-local`** then **`restore-entitlements`** to merge purchases on a new browser.

**Stripe vs Paddle — what charges what?**  
**Stripe** handles one-time **fertilizer boosts** and the **Starlight** cosmetic pack. **Paddle** (Merchant of Record) handles **Sanctuary Membership** subscriptions, tax, and the Customer Portal. Memory content never lives in billing tables.

**What are plant stages, traits, and art styles?**  
Eight stages through **`elder`**, computed in `getPlantStage()` from visits, age, and growth signals. **Five trait slots** unlock between `sprout` and `bloom` (`src/lib/trait-system.ts`). Six **`ArtStyle`** values filter 2D SVG plants and steer Walk rendering (including **voxel** mode for `pixel-art`).

**How do community privacy modes work?**  
**`camouflage`** keeps private memories visually indistinguishable without leaking text/coordinates to non-owners; **`sleeping_seed`** shows contemplation-ring placeholders. Query param on garden reads matches `api/gardens/lib/community-memory-privacy.ts`.

**How do I contribute or report an issue?**  
Open GitHub issues and pull requests on [kwizzlesurp10-ctrl/memorygarden](https://github.com/kwizzlesurp10-ctrl/memorygarden).
[/content-to-enhance]

## License

MIT — see [LICENSE](./LICENSE) (includes GitHub Spark template copyright notice).

---

**Remember**: Your garden is yours alone. Take your time, be gentle with yourself, and let your memories grow. 🌺
---
name: offline-mode
type: brainstorm
status: PLANNED
ready_for_planning: yes
created: 2026-11-10
plans: [docs/plans/offline-mode/offline-mode-orchestrate-plan.md, docs/plans/offline-mode/offline-mode-plan.md]
---
# Brainstorm Scope: Offline mode

## Goal
- Intended outcome: the phone/PWA client stays useful when the server is unreachable. The moment that matters most is a grocery trip with no connection to the home server.
- Affected users: people using the LAN browser or installed PWA client (phone, tablet), and desktop remote mode. The local desktop app is unaffected, because its server runs inside the app.
- Why it matters: today a lost connection leaves only a "Server connection lost" banner, and an offline launch shows a plain-text offline page.

## In Scope
- **Automatic snapshot.** While connected, the device keeps an up-to-date local copy of core data, with no manual "make available offline" step. Contents: grocery lists and shop view, recipes (list and detail), meal plan (a few weeks around today), prep lists. Text only.
- **Global read-only lock.** While the server is unreachable, every write is blocked except the grocery writes below (HTTPS tier only). Mutation controls are visibly disabled.
- **Two tiers, decided by whether the browser allowed the app to be cached:**
  - Plain HTTP (today's LAN setup): if the app is already open and the connection drops, it keeps showing the last synced data, read-only. It is lost if the page reloads or the PWA is closed. No offline edits, nothing to sync.
  - Trusted HTTPS (Tailscale or a reverse proxy with a real certificate): the app launches with no connection, shows the snapshot, and the grocery area is fully editable.
- **Offline grocery writes (HTTPS tier).** Check and uncheck items; add, edit and delete items; create, rename and delete whole lists. Changes are kept on the device and replayed on reconnect.
- **Reconnect.** Apply every queued change that still fits, then show a short notice listing what was skipped and why (for example "Eggs was removed at home"). Then refresh the snapshot from the server.
- **Freshness.** A visible "last synced" time while offline. Photos show a placeholder offline. Pages outside the snapshot show a "needs connection" message.
- **Honest labeling.** The app states that offline shopping needs the HTTPS setup (for example in LAN settings), so nobody relies on the plain HTTP tier at the store.
- **Setup guide.** A step-by-step guide for putting the app behind Tailscale HTTPS. It assumes the reader already knows Tailscale basics and does not repeat them.
- **Foundation for later.** The snapshot, lock and replay pieces are built so other pages can be upgraded to offline writes one at a time.

## Out of Scope
- Offline writes on any page other than grocery (meal plan, recipes, prep lists, pantry, settings). They stay read-only for now.
- Photos in the snapshot (later).
- Pantry and home dashboard in the snapshot (later).
- Stats, settings, import/export and data archive while offline (needs-connection message).
- Built-in HTTPS or certificate provisioning inside the app, and a phone wrapper app. Both were considered and not chosen.
- Merging duplicate items by name.
- Conflict resolution beyond last-write-wins plus the skipped-changes notice.
- Fence: the local desktop mode and the existing plain HTTP LAN pairing flow must keep working as they do today.

## Repository Context
- confirmed: Electron desktop app; React renderer (Vite), embedded Hono API, Prisma + SQLite, TanStack Query. Three runtime modes: desktop local, desktop remote, browser LAN (static web server on port 4173, API on 3001). `docs/architecture.md` section 3.
- confirmed: all requests pass through `fetchJson` / `fetchBinary` / `fetchBlob` in `src/renderer/lib/api.ts` (`api.ts:147`, `:186`), using `cache: "no-store"`. This is the single choke point for a write lock.
- confirmed: no persisted query cache and no IndexedDB. `components/providers/query-provider.tsx` creates a plain `QueryClient` (`staleTime: 30_000`, `refetchOnWindowFocus: true`). localStorage holds UI preferences and the browser connection (URL and token).
- confirmed: `src/renderer/public/sw.js` is network-only and returns a plain-text offline message for navigations; the app shell is not cached. Registered in browser mode only (`main.tsx:31`, `lib/service-worker.ts`), with no secure-context guard and errors swallowed.
- confirmed: the LAN web server, API and pairing link are plain HTTP (`src/main/server/static-web.ts:1`, `:84`; `src/main/server/start.ts:89-101`; `src/main/server/lib/lan.ts:82-84`; `src/renderer/pages/settings.tsx:1034`). `docs/lan-browser-access.md:201-205`: HTTPS and certificate provisioning are outside the current LAN pairing implementation.
- likely: over plain HTTP on a LAN IP the service worker never registers, so the existing registration is a silent no-op (browser behavior, not tested on a device).
- confirmed: connectivity detection exists. `lib/connection.ts` polls `GET /api/health` with backoff; `components/layout/connection-banner.tsx` shows the lost-connection banner.
- likely: `docs/architecture.md` section 11 says mutation buttons are disabled while disconnected, but no code was found doing it.
- confirmed: live sync uses SSE (`lib/sync-stream.ts`, `lib/use-live-sync.ts`) with a full query sweep on revision change, plus 20 s list polling (`lib/query-intervals.ts`).
- confirmed: a rejected token (401) resets the browser connection and redirects to `/connect` (`api.ts:128-145`).
- confirmed: bearer-token auth only, no user accounts; several devices share one dataset with last-write-wins (`docs/architecture.md:300`).
- confirmed: no pagination; list endpoints return full arrays.
- confirmed: meal photos need the bearer header and load through `components/ui/AuthenticatedImage.tsx`; no thumbnails found.
- confirmed: grocery routes are `grocery-list` and `grocery-list/shop/:id` (`src/renderer/router.tsx`).
- unknown: how grocery and prep-list writes are made in the pages (plain handlers or `useMutation`); recipe photo storage; real data and photo sizes.

## Acceptance Criteria
- With the HTTPS setup, the installed PWA opens with the server unreachable and shows grocery lists, recipes, the meal plan window and prep lists from the last sync, with a "last synced" time.
- With the HTTPS setup and no connection, a user can check, add, edit and delete grocery items and create, rename and delete lists. The changes survive closing and reopening the app.
- On reconnect, queued changes are applied, a notice lists any that were skipped with the reason, and the screen then matches the server.
- While offline, every non-grocery write control is disabled, and no write request is sent.
- On plain HTTP, losing the connection with the app open leaves the last data readable and all writes disabled, including grocery. The app says offline shopping needs the HTTPS setup.
- Pages outside the snapshot show a needs-connection message instead of an error; photos show a placeholder.
- The local desktop app and plain HTTP LAN pairing behave as before.
- The Tailscale guide takes a user who knows Tailscale from the current LAN setup to a working HTTPS address the phone can install from.

## Assumptions and Decisions
- Settled: priority scenario is the store, on the phone or PWA.
- Settled: read-only everywhere offline except grocery; grocery is the first, experimental offline-write page; build the foundation for other pages to follow.
- Settled: grocery offline writes cover items and whole lists.
- Settled: replay rule is "apply what fits, then tell me what was skipped".
- Settled: snapshot is automatic, core text, no photos.
- Settled: HTTPS comes from a setup in front of the app (Tailscale or reverse proxy), not from the app itself.
- Settled: two tiers. Plain HTTP is read-only while the app stays open; trusted HTTPS gives offline launch and grocery editing.
- Settled: ship a Tailscale setup guide that assumes Tailscale basics.
- Leaning: allow duplicate items rather than merge by name (suggested, not explicitly confirmed).
- Leaning: show a "last synced" time as the freshness signal.
- Assumption: with Tailscale HTTPS, both the web page and the API can be served at trusted HTTPS addresses the app can use, without mixed-content blocking. Not verified. Blocking for the HTTPS tier.
- Assumption: an installed PWA on iOS and Android keeps its stored snapshot long enough between uses. Not verified. Not blocking, but shapes the freshness wording.
- Open (blocking): how the pairing link and stored connection work when the app is reached at an HTTPS address instead of `http://<lan-ip>`.
- Open (blocking): how live sync, the 20 s polling and the 401 reset behave while offline and on reconnect, so they do not wipe the snapshot or the queued changes before replay.
- Open (not blocking): whether a list created offline can be built from the meal plan, or only as an empty list (generation may need the server).
- Open (not blocking): the size of the meal plan window in the snapshot.
- Open (not blocking): what the app shows when the snapshot is missing or very old.

## Authorization and Handoff
- Limits on implementation or external actions: brainstorm only. Nothing is approved to build. No commits were made.
- Ready for planning: yes, through `/pace-scope-shaper`, which should verify the two blocking open items and the Tailscale assumption first.

## Ledger
- Parked: photos offline; pantry and home dashboard in the snapshot; offline writes for other pages; built-in HTTPS; phone wrapper app.
- Dropped: "send a standalone copy of the list to the phone" as a smaller alternative.
- Pre-mortem risks raised: app never opens offline (resolved into the HTTPS tier); snapshot missing or stale at the store; reconnect wiping offline state.
- Note: with Tailscale the phone can also reach the home server from the store whenever it has signal, so true offline is only needed where there is no signal.

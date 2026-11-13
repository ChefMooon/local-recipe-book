---
title: "Offline PWA snapshot, write lock and offline grocery (HTTPS tier) - Implementation Plan"
plan_profile: FULL
status: DRAFT # Options: DRAFT | IN_PROGRESS | BLOCKED | COMPLETED
verification_status: NOT_RUN # Options: NOT_RUN | PARTIAL | PASSED | FAILED
current_phase: 1 / 19
created: 2026-11-10
last_updated: 2026-11-11
---

# Codex Pace handoff

This document is a **source brief and draft**, not Pace Orchestrate's live plan. The scope, decisions, proposed phases, and acceptance ledgers below are input to a fresh Codex `/pace-orchestrate` planning stage. They have not been revalidated against the current checkout. The phase statuses and evidence placeholders are historical draft data, not a live execution record.

To start: paste this document into a Codex conversation as the scope brief and invoke `/pace-orchestrate`. A path alone is not the skill's documented input. Ask the coordinator to preserve the decisions and proposed phase detail, revalidate repository facts, dependencies, test commands, and changed files, and post a complete Pace-format plan in the conversation. It must assign a model and reasoning effort to each phase, with file ownership, observable acceptance criteria, checks, and risks. Review and explicitly approve that posted plan before implementation. This document's DRAFT status is not approval.

Pace's posted session plan is the plan of record. During execution, keep phase status, verifier evidence, decisions, and manual-check results in the conversation; do not update this file or any other plan file. The phase records and ledgers below are source templates to translate into that session plan. For a later session, paste the latest complete session plan and use `/pace-orchestrate resume`; a file path alone does not resume the run. Do not execute the other offline-mode plan as a separate run.

The Phase 13 prerequisite remains in force. At this review, the slot-cleanup plan says COMPLETED, while the meal-bank plan's front matter still says APPROVED with automated verification passed and manual validation pending. Recheck their current state before Phase 13; do not infer completion or waive the gate without the user's confirmation.

# Overall Plan Completion Status

* **Total Phases Completed:** 0 / 19
* **Summary of Outcome:** Not started. Planned execution and validation summary; do not claim final validation passed unless every mandatory check passes for the current criteria and implementation.

# Specification & Overview

### 1. Scope & Objective
- **Goal:** Make the browser/PWA client useful when the home server is unreachable (the grocery-trip case). Today a lost connection leaves only a "Server connection lost" banner and an offline launch shows a plain-text page.
- **In-Scope:**
  - **Snapshot (browser/PWA runtime only):** persisted, text-only copy of grocery lists and shop view, recipe list and detail, a meal-plan window around today, prep lists (list and prep view), plus the preferences and meal-type queries those pages need. Stored per server URL + token; purged on connection change, disconnect, or token rejection. No photos (placeholder offline); legacy base64 photo data is stripped.
  - **Global write lock:** while the server is unreachable every write is blocked and its control is visibly disabled. Grocery is the only exception, and only on the HTTPS tier.
  - **Two tiers:** plain HTTP (today's LAN setup): an already-open app keeps showing the last data read-only (in memory; lost on reload), no offline edits, grocery also disabled. Trusted HTTPS (secure context): the installed PWA launches offline from a cached app shell, shows the snapshot, and grocery is fully editable.
  - **Offline grocery writes (HTTPS tier):** check/uncheck, add/edit/delete items; create/rename/delete lists (also favourite, date, reorder as present in the UI). Queued on the device (persisted), replayed on reconnect before the refresh; a notice lists skipped changes and why.
  - **Freshness and labeling:** "last synced" time while offline; photo placeholders; "needs connection" for home, pantry, stats and settings; settings text stating offline shopping needs the HTTPS setup.
  - **Same-origin HTTPS support:** optional public base URL setting, HTTPS pairing link/QR, and a `/connect` form that accepts full URLs. The page and the API share one HTTPS address; a proxy routes `/api/*` to the API server.
  - **Server changes (approved):** grocery create routes accept an optional client-generated `id` and are idempotent; grocery routes return 404 (not 400) for a missing list or item.
  - **Docs:** Tailscale HTTPS setup guide (assumes Tailscale basics) plus updates to existing docs.
  - **Foundation:** the snapshot, lock and outbox are reusable so other pages can gain offline writes later.
- **Out-of-Scope:**
  - Offline writes outside grocery (meal plan, recipes, prep lists, pantry, settings).
  - Photos, pantry, and the home dashboard in the snapshot.
  - Stats, settings, import/export and data archive while offline (needs-connection message only).
  - Built-in HTTPS or certificate provisioning; a phone wrapper app.
  - A separate-origin HTTPS topology (CORS / allowed-origins UI).
  - Merging duplicate items; conflict handling beyond last-write-wins plus the skipped-changes notice.
  - Desktop local and desktop remote modes (must behave exactly as today); the existing plain-HTTP LAN pairing flow (must keep working).
  - Changing the two pantry-review grocery endpoints (stay online-only, status codes unchanged).

### 2. Technical Constraints & Architecture

**Repository facts (verified before planning; line numbers may have drifted, find symbols by name):**
- Electron app; React/Vite renderer (`src/renderer`), embedded Hono API (`src/main/server`), Prisma + SQLite, TanStack Query v5, react-router 7. Browser LAN mode: static web server on port 4173 (`src/main/server/static-web.ts`), API on 3001.
- All renderer requests go through `fetchJson` / `fetchBinary` / `fetchBlob` in `src/renderer/lib/api.ts`, except raw `fetch` in `ingestRecipe` (api.ts), the health check (`lib/connection.ts`), `lib/sync-stream.ts`, `lib/platform/browser.ts` (runtime-config, pairing) and `pages/connect.tsx` (`verifyConnection`). A network failure from `fetch` is a raw `TypeError`; only HTTP errors become `ApiError`.
- `QueryProvider` (`components/providers/query-provider.tsx`) creates `new QueryClient` with `staleTime` 30000, `refetchOnWindowFocus` true and `retry: shouldRetryQuery`; no `gcTime`/`networkMode`. It is mounted in three places in `app.tsx`.
- No persist library, IndexedDB library, or fake-indexeddb is installed; jsdom has no IndexedDB. Do not add npm dependencies.
- Grocery pages call `fetchJson` inline with optimistic `setQueryData` and whole-cache rollback; temp ids are `temp-${Date.now()}`. Server ids are cuid; the Prisma id columns are plain strings (no schema change needed).
- `public/sw.js` is network-only; `static-web.ts` returns `index.html` with status 200 for any unknown path and serves `index.html` and `sw.js` with `no-store`, everything else `immutable`.
- Type-check: there is no type-check script. Use `npx tsc --noEmit -p tsconfig.web.json` (renderer + shared) and `npx tsc --noEmit -p tsconfig.node.json` (main). Both are unconfirmed; Phase 1 confirms them.
- Tests: Vitest, co-located `*.test.ts(x)`, jsdom via `// @vitest-environment jsdom`, setup file `src/renderer/test/setup-tests.ts`. Test storage is always the in-memory fake from Phase 1, never real IndexedDB.
- Commands: test `npm run test` (single file `npx vitest run <path>`); lint `npm run lint`; web build `npm run build:web`; full build `npm run build`; format `npx prettier --write <files>`.
- Project rules (`.github/copilot-instructions.md`): follow `docs/STYLE-GUIDE.md` for UI changes; never call `window.api.invoke` outside `lib/platform/electron.ts` (use `getPlatform()`); one source of truth per doc topic.

**Hard rules for every phase:**
- No new npm dependencies. No Prisma schema change. Do not commit, push, or stage anything.
- Desktop (Electron runtime) behavior and the plain-HTTP LAN pairing flow must not change. Every new renderer behavior is gated on the offline tier (`none` = no-op).
- Do not edit files owned by other plans in `docs/plans/` (see section 4).
- "Locate" means find the named symbol by searching the repo; do not guess file paths that are not listed.

**Design decisions (settled; every phase relies on these):**

**D1. Tiers.** One value `OfflineTier = "none" | "readonly" | "full"`. `none`: Electron runtime; nothing in this feature activates. `full`: browser runtime AND `window.isSecureContext` AND `indexedDB` exists AND `navigator.serviceWorker` exists. `readonly`: any other browser runtime. The store defaults to `none` until `initOfflineStore` is called from `main.tsx`, so existing tests are unaffected. `http://localhost` dev counts as `full`.

**D2. One offline source of truth.** Module-level store `lib/offline/offline-store.ts` with subscribe + `useSyncExternalStore` (same pattern as `lib/config.ts`), reachable from non-React `fetchJson`. `reachability: "online" | "offline"` is fed only by `useServerConnection` status in `AppContent`: `connected` sets online, `disconnected` sets offline, `connecting` keeps the previous value. Initial value: `navigator.onLine ? "online" : "offline"` on browser tiers. A `fetchJson` network failure never flips state itself; it calls `requestConnectionRecheck()`, which runs the registered `retry` from `useServerConnection`. Sync-stream status and `navigator.onLine` are not consulted anywhere else.

**D3. Unreachable definition.** `isServerUnreachable()` = `tier !== "none" && reachability === "offline"`. `writesLocked = isServerUnreachable()`; `groceryWritesLocked = writesLocked && tier !== "full"`; `groceryQueueEnabled = tier === "full"`.

**D4. Request guard in `lib/api.ts`.** When `isServerUnreachable()`, `fetchJson`, `fetchBlob`/`fetchBinary` and `ingestRecipe` throw `ServerUnreachableError` before calling `fetch`, for every method. `ServerUnreachableError` extends `Error` (not `ApiError`). Raw fetches are NOT guarded: health, sync-stream, runtime-config, pairing, `/connect` `verifyConnection`. `shouldRetryQuery` never retries `ServerUnreachableError`. A non-`ApiError` thrown by `fetch` triggers `requestConnectionRecheck()` and is rethrown unchanged.

**D5. Query client (browser runtime only).** `gcTime` 24 hours; `networkMode: "always"` for queries and mutations. Electron keeps today's options byte-identical.

**D6. Persistence.** Hand-written IndexedDB key-value wrapper behind the injectable `OfflineStorage` interface (`get`, `set`, `delete`, `clear`). Database `local-recipe-book-offline`, object store `kv`. In-memory implementation for tests and fallback. Records: `snapshot:<scopeKey>` and `queue:<scopeKey>`. `scopeKey` = SHA-256 hex of `url + "\n" + token` via `crypto.subtle`, with a deterministic non-crypto string-hash fallback when `subtle` is missing. The raw token is never stored. Persistence happens only on tier `full`; tier `readonly` relies on the in-memory query cache.

**D7. Snapshot contents.** TanStack `dehydrate`/`hydrate`, restricted to `status === "success"` and this exact-shape allowlist (prefix matching would pull in home-dashboard and pantry keys):
- `["grocery-lists"]` (length 1)
- `["grocery-list", id]` (length 2, `id` a string, not `"current"`, not starting with `temp-`)
- `["recipes", x]` (length 2: `"all"` or a filter object)
- any key whose first element is `"recipe"`
- `["meals", "unscheduled"]`
- `["meals", view, fromISO, toISO]` (length 4, `view` in day|week|month)
- `["prep-lists"]` (length 1)
- `["prep-list", id]` (length 2)
- `["preferences"]` (length 1)
- any key whose first element is `"meal-types"` or `"meal-sub-types"`

Before persisting, deep-replace any string starting with `data:` under a property named `photoUrl` or `photoDataUrl` with `null`. Record shape: `{version: 1, savedAt, lastSyncedAt, state}`; a version mismatch deletes the record.

**D8. Snapshot age.** No expiry; a snapshot of any age is shown with the "last synced" time. `lastSyncedAt` is set whenever an allowlisted query fetch succeeds while online. Saves are debounced 2 s after cache changes and also run on `visibilitychange` to hidden and on `pagehide`. A save while offline keeps the previous `lastSyncedAt`.

**D9. Missing snapshot.** A snapshot page offline with no cached data for its key renders `NeedsConnectionState` variant `no-snapshot`: title "Not available offline yet", description "Connect to your server once to save this for offline use." Recipes list: if the filtered key has no data offline but `["recipes","all"]` has, show the unfiltered list with the note "Showing all recipes. Filters need a connection." Meal plan: if the current range has no real data offline (`!data || isPlaceholderData`), show "This period isn't saved for offline use" in place of the calendar body; never show placeholder data from another range.

**D10. Snapshot warmer.** Tier `full`, online only, single-flight, sequential, 400 ms pause between network requests; stops on `ApiError` 429 or when unreachable (server rate limit is 180 requests per 60 s). Uses `queryClient.fetchQuery` with `staleTime` 10 min (recipe details 24 h). Runs 3 s after first becoming online, after each reconnect refresh, and every 30 min while the page is visible. Order: (1) grocery-lists, seeding `["grocery-list", id]` via `setQueryData` only where no entry exists; (2) preferences; (3) meal-types profiles; (4) meal-sub-types; (5) prep-lists, then each prep-list; (6) meals unscheduled; (7) meals week view, weeks -2 to +4; (8) meals month view, months -1 to +1; (9) meals day view, days -1 to +7; (10) recipes all; (11) recipe detail for up to 500 recipes. Recipe iterations and made-history are snapshotted only if visited; the detail page treats them as empty offline.

**D11. Grocery write path.** Tier `full`: every grocery write goes through the outbox, online or offline (applies optimistically, coalesces, persists, then flushes). Other tiers keep today's direct code path untouched, including temp ids. Outbox entities use client ids from `createUuid()` (`lib/uuid.ts`).

**D12. Queued operations.** Seven kinds: `list.create {listId, name, date}`, `list.update {listId, patch}`, `list.delete {listId}`, `item.create {listId, itemId, fields}`, `item.update {listId, itemId, patch}`, `item.delete {listId, itemId}`, `list.reorder {listId, itemIds}`. Entry shape `{opId, createdAt, op, label, attempts, sending}`. All operations set state, so they are idempotent. `item.update` carrying `checked` sends `operationIdentity: "grocery-queue:<opId>"`, stable across retries.

**D13. Coalescing** (applied at enqueue, never into an entry with `sending: true`): `item.update` merges into an existing `item.update` for the same item, or into an unsent `item.create`. `list.update` merges into an existing `list.update`, or into an unsent `list.create`. `list.reorder` replaces an earlier unsent reorder for the list. `item.delete` drops the item's queued updates; if an unsent `item.create` exists, both are dropped and the id is removed from queued reorders. `list.delete` drops all queued operations for the list; if an unsent `list.create` exists, nothing is enqueued.

**D14. Replay.** Sequential and in order. Runs on reconnect, on enqueue when online, and on a 30 s timer while online with pending entries.

| Outcome | Action |
| --- | --- |
| 2xx | Remove the entry |
| Network error, `ServerUnreachableError`, 408, 429, 5xx | Stop, keep the entry, increment `attempts`, request a recheck. After 5 attempts on 5xx, skip with reason "server error" |
| 401 | Stop; the existing reject flow purges |
| 404 on a delete | Treat as success, silently |
| 404 on `item.update` | Skip: "<label> was removed at home" |
| 404 on `list.create`, `list.update` or `item.create` | Skip, and cascade-skip every later entry for that `listId`, as one notice: "<list label> was removed at home (N changes not applied)" |
| 404 on reorder | Skip: "Item order for <list label> could not be applied because the list changed at home" |
| 409 | Skip: "<label> could not be added (already exists in another list)" |
| Other 4xx | Skip: "<label> was rejected by the server: <message>" |

Responses are never written to the cache. After the queue drains, invalidate `["grocery-lists"]` and `["grocery-list"]`. Skipped entries go to the store's in-memory `skipped` list, shown until dismissed.

**D15. Replay before refresh.** `fetchJson` GETs whose path starts with `/api/grocery-lists` await `waitForQueueDrain()` when `pendingCount > 0`; if entries are still pending afterwards they throw `ServerUnreachableError`. `lib/use-live-sync.ts` wraps every invalidation and resync in `runAfterQueueDrain(fn)`, which is synchronous when nothing is pending or no drainer is registered (so desktop is unchanged). Reconnect sequence: set online, flush the outbox, `invalidateDataManagementQueries`, run the warmer.

**D16. Restore.** Tier `full`, config ready: compute `scopeKey`, hydrate the snapshot, load the queue (resetting `sending`), and re-apply every queued operation to the cache (operations are idempotent). `AppContent` renders the Outlet only once `snapshotReady` is true; it fails open after 1500 ms; `snapshotReady` is immediately true on other tiers.

**D17. Purge.** `purgeOfflineData()` clears the whole object store, the outbox, and the store counters. Called at the four `queryClient.clear()` sites and in `handleRejectedBrowserToken`, fire-and-forget with a catch. A network failure never calls it.

**D18. "Mark all complete" in the shop view.** Queue path: enqueue `checked: true` for each unchecked item, `await flush()`. If online and drained, continue to the existing pantry-review flow. Otherwise toast "Pantry review needs a connection and was skipped" and navigate to `/grocery-list`. Pantry-review endpoints stay online-only and unchanged.

**D19. Disabling controls.** Explicit `disabled={writesLocked}` (or a `readOnly`/`writesDisabled` prop) on every control whose handler causes a non-GET request. `WriteLockFieldset` (a `<fieldset disabled>` with reset CSS) is used only around form bodies of edit modals, never around page regions. Close and Cancel buttons stay enabled. Drag uses the existing `dragDisabled` props. Keyboard shortcuts and undo/redo get explicit early returns. While `writesLocked` the runtime sets `document.documentElement.dataset.offlineLocked = "true"`; a global rule `[data-offline-locked="true"] :is(button,input,select,textarea):disabled { opacity: .55; cursor: not-allowed; }` styles it. Grocery controls on tier `full` are never disabled; on tier `readonly` they are disabled while offline.

**D20. Needs-connection routes.** Home (index), pantry, stats and settings are wrapped in `RequiresConnection`. When `isServerUnreachable()` it shows `NeedsConnectionState`: title "This page needs a connection", description "Available offline: Grocery Lists, Recipes, Meal Plan and Prep Lists." It links to those four pages, plus a "Connection settings" link to `/connect` in the browser runtime.

**D21. Photos.** `AuthenticatedImage` renders a placeholder box ("Photo unavailable offline", `role="img"`, the `alt` as `aria-label`) when `isServerUnreachable()` and `src` is a non-`data:` URL, and does not fetch. Online behavior is unchanged. Stripped legacy base64 photos render nothing.

**D22. Server grocery errors.** New unmocked file `src/main/server/lib/grocery-errors.ts` exports `GroceryNotFoundError` and `GroceryConflictError` (both extend `Error`, messages unchanged) and `groceryErrorStatus(error): 404 | 409 | 400`. Route tests mock `../services.js`, so these classes must live outside it. Grocery routes return `{error}` with that status. The two pantry-review routes keep a hard-coded 400.

**D23. Client ids on the server.** `id` is optional on POST `/grocery-lists` and POST `/grocery-lists/:id/items`, validated by `z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/)`. Other item-body fields stay unvalidated, as today. Nested `items[]` take no ids. If the id already exists, return the existing serialized entity with status 201, without creating or publishing anything and without pantry side effects (for items the entity is the whole list). An item id that exists under a different list is `GroceryConflictError` (409). A Prisma `P2002` race triggers a refetch and returns the existing entity.

**D24. Service worker.** `public/sw.js` stays a plain file. A custom Vite plugin (web build only) prepends `self.__LRB_PRECACHE__ = {buildId, urls};` to `out/web/sw.js`. The worker falls back to `{buildId: "dev", urls: []}` and is then pass-through, as today. Cache name `lrb-shell-<buildId>`. Install precaches every URL with `cache: "no-store"`; it rejects if a response is not ok or if an `/assets/*` response is `text/html`. Activate deletes other `lrb-shell-*` caches. `skipWaiting`, `clients.claim` and the existing reload on `controllerchange` are kept. Fetch handling covers same-origin GET only; it bypasses `/api/*`, `/runtime-config.json`, `/sw.js` and all non-GET requests. Navigations: cached `/index.html` first, then network, then the plain-text offline response. Precached URLs: cache-first, then network. Everything else: network.

**D25. Public base URL.** New setting `lan_public_base_url` (string, default `""`), normalized by shared `normalizePublicBaseUrl`: https only, no credentials, path, query or hash; stored as the origin. It does not replace the server's own `apiUrl`; the LAN flow is unchanged and `start.ts` is untouched. LAN status gains `publicBaseUrl: string | null`. `runtime-config.json` returns the public URL for both `apiUrl` and `webUrl` only when the request's host matches the public hostname (host = first `X-Forwarded-Host` value, else `Host`, port stripped); otherwise today's values. The public origin is appended to `allowedOrigins`. The HTTPS setup still requires LAN access and browser access to be enabled; that gating is not relaxed.

**D26. Browser on an https page.** When `window.location.protocol === "https:"`, the runtime-config `apiUrl` is replaced by `window.location.origin`.

**D27. Pairing link.** When `publicBaseUrl` is set, settings show a link-type choice: "Secure (HTTPS)" (default) or "Local network (HTTP)". Secure link: `<publicBaseUrl>/connect#api=<enc(publicBaseUrl)>&token=<enc(token)>`.

**D28. `/connect` form.** If the host field starts with `http://` or `https://`, parse it as a full URL: the API URL is its origin, the port field is disabled and ignored, and a path other than `/` gives the error "Enter the address without a path". Otherwise today's host + port behavior applies. On an https page the host field is prefilled with `window.location.origin`. Paste accepts full URLs without a port.

**D29. Banner texts** (`ConnectionBanner`, driven by the store): Tier `full`, offline: "Offline. Showing data from <last synced>. Grocery lists can still be edited; other changes need a connection." plus, if `pendingCount > 0`, "<N> grocery change(s) waiting to sync." Tier `readonly`, offline: "Server connection lost. Showing data from <last synced>, read-only. Offline shopping needs the HTTPS setup." Tier `none`: today's texts. Online with pending entries or replaying: "Syncing <N> grocery change(s)…" with `role="status"`. `<last synced>` is "today HH:MM", "yesterday HH:MM" or a locale date and time; "an earlier session" when null.

### 3. Codex execution and delegation

Use the current Codex `pace-orchestrate` skill for the planning gate, implementation, independent verification, and wrap-up. The coordinator posts the plan in the session, delegates each approved phase with a self-contained brief, and records verifier results in the session. Select each phase's implementer model according to the skill's risk-based routing; independent phase and whole-change verification normally use `gpt-6.1-terra` at medium effort. No model assignment in this source document overrides the current skill or the user's later choices. Never select Astra.

Default to sequential execution in the shared checkout, in phase order. Parallel work requires user agreement at the plan approval gate, satisfied dependencies, and verified non-overlapping file ownership. The historical parallel-group labels below are candidates to reassess, not permission to parallelize. Never create a worktree without explicit user permission. Do not commit, push, or stage; Pace wrap-up may suggest a review and commit.

### 4. Decisions & Change Log

| Decision | Source and date | Supersedes | Affected scope or acceptance criteria |
| --- | --- | --- | --- |
| Same-origin HTTPS only (page and API share one address behind a proxy) | User, 2026-11-10 | Separate-origin topology | Phases 16, 17, 18; out-of-scope list |
| Client-generated grocery ids with idempotent create | User, 2026-11-10 | Client-side id remap | Phases 3, 6, 9 |
| Missing grocery list/item returns 404 | User, 2026-11-10 | Matching error text on 400 | Phases 3, 6 |
| Offline mode is browser/PWA runtime only; desktop local and remote unchanged | User, 2026-11-10 | Desktop remote offline | D1; all phases |
| Phase 13 (meal plan write lock) must wait for `docs/plans/meal-bank-drawer-redesign/meal-bank-drawer-redesign-orchestrate-plan.md` and `docs/plans/meal-plan-slot-cleanup/meal-plan-slot-cleanup-plan.md` to finish, because they rework meal-plan controls. Recheck their current status; do not edit those plans. | User, 2026-11-10 | None | Phase 13 dependencies and first task |
| Use this document as a Codex Pace source brief; the session plan and current Pace workflow govern execution. | User, 2026-11-11 | Earlier Copilot/Helm execution and model instructions | Section 3 and handoff |

---

# Execution Plan & Handoffs

## Phase 1: Offline foundation (store, error, hook, storage)
- **Status:** NOT_STARTED
- **Objective:** Add the offline store, typed error, lock hook, and injectable storage with IndexedDB and in-memory implementations.
- **Exit Deliverable:** The interfaces in D2, D3, D6 exist exactly as named below; later phases import them.

### Tasks
- [ ] Run `npx tsc --noEmit -p tsconfig.web.json` and `npx tsc --noEmit -p tsconfig.node.json`. Record in the session phase record whether each runs. If one fails because of configuration (not code), record that and rely on lint, test and build for later phases.
- [ ] Create `src/renderer/lib/offline/errors.ts`: `class ServerUnreachableError extends Error` (name "ServerUnreachableError", default message "Server is unreachable") and `isServerUnreachableError(e)`.
- [ ] Create `src/renderer/lib/offline/offline-store.ts` (import nothing from `lib/api` or `lib/platform`):
  - Types `OfflineTier`, `Reachability`, `SkippedChange {label, reason}`, `OfflineState {tier, reachability, lastSyncedAt: number|null, pendingCount, replaying, skipped: SkippedChange[], snapshotReady}`. Defaults: tier "none", reachability "online", null, 0, false, [], true.
  - Functions: `getOfflineState`, `subscribeOfflineState`, `initOfflineStore({tier, initialReachability})`, `detectOfflineTier({runtime, isSecureContext, hasIndexedDb, hasServiceWorker})` per D1, `setReachability`, `setLastSyncedAt`, `setPendingCount`, `setReplaying`, `setSkippedChanges` (appends), `dismissSkippedChanges`, `setSnapshotReady`, `isServerUnreachable` (D3).
  - `registerRecheck(fn|null)` and `requestConnectionRecheck()` (debounced 1 s; no-op with no registered function).
  - `registerQueueDrainer(fn|null)`, `waitForQueueDrain(): Promise<void>` (resolves immediately with no drainer; never rejects), `runAfterQueueDrain(fn)` per D15.
  - `resetOfflineStoreForTests()`.
  - The state object is replaced immutably; listeners fire only on an actual change.
- [ ] Create `src/renderer/lib/offline/use-offline.ts`: `useOfflineState()` via `useSyncExternalStore`; `useOfflineLock()` returning `{tier, offline, writesLocked, groceryWritesLocked, groceryQueueEnabled, lastSyncedAt, pendingCount}` per D3.
- [ ] Create `src/renderer/lib/offline/storage.ts`:
  - `interface OfflineStorage { get<T>(key): Promise<T|undefined>; set(key, value): Promise<void>; delete(key): Promise<void>; clear(): Promise<void> }`.
  - `createMemoryOfflineStorage()` (clones values with `structuredClone` on set and get).
  - `createIndexedDbOfflineStorage(dbName = "local-recipe-book-offline")`: object store "kv", one transaction per call, rejecting with the IDB error.
  - `getOfflineStorage()`: lazy singleton, IndexedDB when `globalThis.indexedDB` exists, else memory. `setOfflineStorageForTests(s|null)`.
  - `computeScopeKey(url, token): Promise<string>` per D6.
- [ ] Add tests: `offline-store.test.ts`, `storage.test.ts`, `use-offline.test.tsx` (same folder).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Store defaults leave every existing test unaffected | Mandatory | `npm run test` passes | PENDING |
| Lock hook reflects tier and reachability per D3 | Mandatory | `npx vitest run src/renderer/lib/offline` | PENDING |
| Memory storage round-trips and isolates values; `computeScopeKey` is stable and differs when url or token differs | Mandatory | `npx vitest run src/renderer/lib/offline/storage.test.ts` | PENDING |
| Lint and type-check clean | Mandatory | `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Only new files under `src/renderer/lib/offline/`. No existing file is edited.

### Session phase record template
- **Artifacts created/modified:** [To be recorded in the session after verification.]
- **Decisions/deviations:** [None, or link to the decision/change log entry.]
- **Next-phase context:** Phase 2 imports `isServerUnreachable`, `ServerUnreachableError`, `requestConnectionRecheck`, `waitForQueueDrain`, `getOfflineState` from these files.

## Phase 2: Request guard and query client options
- **Status:** NOT_STARTED
- **Objective:** Block all API requests while the server is unreachable and keep cached data visible offline in the browser runtime.
- **Dependencies:** Phase 1.

### Tasks
- [ ] `src/renderer/lib/api.ts`, in the shared request path used by `fetchJson` and `fetchBinary`: before `fetch`, `if (isServerUnreachable()) throw new ServerUnreachableError()`.
- [ ] api.ts: for GET requests whose path starts with `/api/grocery-lists`, when `getOfflineState().pendingCount > 0`: `await waitForQueueDrain()`; if `pendingCount` is still above 0, throw `ServerUnreachableError("Pending grocery changes have not synced yet")`.
- [ ] api.ts: wrap the `fetch` call; on a thrown non-`ApiError`, call `requestConnectionRecheck()` and rethrow the same error.
- [ ] api.ts: `ingestRecipe` gets the same unreachable guard before its raw fetch.
- [ ] Open `src/renderer/lib/preferences.tsx`. If it calls `fetchJson` without handling rejection, add a catch that ignores `ServerUnreachableError` and keeps the current behavior for other errors. If it does not fetch, make no change.
- [ ] `components/providers/query-provider.tsx`: `shouldRetryQuery` returns false for `ServerUnreachableError`. When `getPlatform().runtime === "browser"`, add `gcTime: 24 * 60 * 60 * 1000` and `networkMode: "always"` to queries and `networkMode: "always"` to mutations. Electron options stay byte-identical.
- [ ] Tests in `lib/api.test.ts` (and a `query-provider.test.tsx` if none exists), using the fetch stub pattern already in that file.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| With tier "full" and reachability offline, GET and POST both throw `ServerUnreachableError` and the fetch stub is not called | Mandatory | `npx vitest run src/renderer/lib/api.test.ts` | PENDING |
| With tier "none" and offline, fetch is called (desktop unchanged) | Mandatory | same test file | PENDING |
| A `TypeError` from fetch triggers the registered recheck and is rethrown | Mandatory | same test file | PENDING |
| A grocery GET waits for the drainer and throws when entries remain pending; a non-grocery GET does not wait | Mandatory | same test file | PENDING |
| `shouldRetryQuery` returns false for `ServerUnreachableError` | Mandatory | `npx vitest run src/renderer/components/providers` | PENDING |
| Existing suite, lint and types pass | Mandatory | `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` | PENDING |

### Scope & Diff Guardrails
- Raw fetches (health, sync-stream, runtime-config, pairing, `verifyConnection`) must remain unguarded.
- Electron `QueryClient` options must be unchanged.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 7 registers the queue drainer and recheck; Phase 6 provides the outbox that `waitForQueueDrain` waits on.

## Phase 3: Server grocery routes (404, client ids, idempotent create)
- **Status:** NOT_STARTED
- **Objective:** Grocery routes return 404 for missing entities and accept optional client ids with idempotent create.
- **Dependencies:** None (parallel group A).

### Tasks
- [ ] Create `src/main/server/lib/grocery-errors.ts` per D22.
- [ ] `src/main/server/services/grocery-service.ts`: `getListOrThrow` throws `GroceryNotFoundError("Grocery list not found")`; the item-not-found sites in `updateGroceryItem` and `deleteGroceryItem` throw `GroceryNotFoundError("Grocery item not found")`; the reorder count mismatch throws `GroceryNotFoundError("Some grocery items were not found")`. Message texts stay unchanged (`restoreGroceryListSnapshot` and data-management rely on them).
- [ ] Service: add a list-existence pre-check via `getListOrThrow` at the start of `updateGroceryList`, `createGroceryItem` and `reorderGroceryItems`.
- [ ] Service, `createGroceryList(input)` with optional `id`: if given and `findUnique` finds the list (with items), return it serialized without create or publish; otherwise pass the id to Prisma create; on Prisma `P2002`, refetch by id and return the existing list. The internal caller `addPantryItemToCurrentList` is unchanged.
- [ ] Service, `createGroceryItem(listId, input)` with optional `id`: if the item exists in the same list, return `serializeGroceryList(getListOrThrow(listId))` with no create, no publish, no pantry side effect; if it exists under a different list, throw `GroceryConflictError("Grocery item id already exists in another list")`; on `P2002`, apply the same resolution by refetch.
- [ ] Routes `src/main/server/routes/grocery-lists.ts`: export `clientIdSchema` per D23. Add `id: clientIdSchema.optional()` to `createGroceryListSchema`. In POST items, validate only `body.id` when present (invalid id returns 400 `{error: "Invalid grocery item id"}`), pass the id through. In every grocery route's catch except the two pantry-review routes, return `c.json({error: message}, groceryErrorStatus(error))`. Success statuses unchanged; idempotent hits still return 201.
- [ ] Tests: extend the `../services.js` mock in `routes/grocery-lists.test.ts` and the `prismaMock` in `services/grocery-service.test.ts` (add `groceryList.findUnique`, `groceryItem.{findUnique, create, aggregate}` as needed).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| PATCH list, DELETE list, POST item, PATCH item, DELETE item and reorder return 404 on `GroceryNotFoundError`, 409 on `GroceryConflictError`, 400 on a plain `Error` | Mandatory | `npx vitest run src/main/server/routes/grocery-lists.test.ts` | PENDING |
| POST list with a valid id passes it to the service; an invalid id returns 400 | Mandatory | same file | PENDING |
| Pantry-review routes still return 400 for a not-found error | Mandatory | same file | PENDING |
| Existing list id returns the existing list with no `create` call and no publish; existing item id in the same list makes no create call; item id in another list throws the conflict error; `updateGroceryList` on a missing list throws not-found | Mandatory | `npx vitest run src/main/server/services/grocery-service.test.ts` | PENDING |
| `grocery-pantry-lifecycle.test.ts` and `error-contract.test.ts` still pass | Mandatory | `npx vitest run src/main/server` | PENDING |
| Lint and node types clean | Mandatory | `npm run lint`; `npx tsc --noEmit -p tsconfig.node.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- No Prisma schema change. No renderer file changes. Success status codes and response shapes stay as today.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** The outbox (Phase 6) sends `id` on creates and treats 404/409 per D14.

## Phase 4: Snapshot module (allowlist, strip, save, restore, purge)
- **Status:** NOT_STARTED
- **Objective:** Pure library that persists and restores the allowlisted query cache per scope.
- **Dependencies:** Phase 1 (parallel group B with Phase 6).

### Tasks
- [ ] Create `src/renderer/lib/offline/snapshot.ts`:
  - `isSnapshotQueryKey(key)` exactly per D7.
  - `stripInlinePhotoData(value)` per D7 (returns a deep copy; never mutates input).
  - `buildSnapshotState(queryClient)`: `dehydrate` with `shouldDehydrateQuery` (success and allowlisted), then strip each query's `state.data`.
  - `saveSnapshot(storage, scopeKey, queryClient, lastSyncedAt)`: writes `snapshot:<scopeKey>` as `{version: 1, savedAt: Date.now(), lastSyncedAt, state}`.
  - `restoreSnapshot(storage, scopeKey, queryClient): Promise<{restored: boolean, lastSyncedAt: number|null}>`: missing record gives `restored: false`; wrong version deletes the record and gives `restored: false`; otherwise hydrate.
  - `clearAllOfflineRecords(storage)` calls `storage.clear()`.
- [ ] Create `snapshot.test.ts` with: an allowlist table test (accepts each listed shape; rejects `["meals","upcoming",3]`, `["meals","heatmap",13]`, `["grocery-list","current"]`, `["grocery-list","temp-list-1"]`, `["pantry"]`, `["stats"]`, `["menu-export-preview"]`); strip behavior; save/restore round trip into a fresh QueryClient with memory storage; error/pending queries not saved; different `scopeKey` restores nothing; version mismatch deletes the record.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Allowlist accepts exactly the D7 shapes and rejects the listed others | Mandatory | `npx vitest run src/renderer/lib/offline/snapshot.test.ts` | PENDING |
| Strip removes a `data:` `photoUrl`, keeps an http one, and does not mutate input | Mandatory | same file | PENDING |
| Round trip, scope isolation and version mismatch behave per D7/D8 | Mandatory | same file | PENDING |
| Lint and types clean | Mandatory | `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Only new files under `src/renderer/lib/offline/`.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 7 calls `saveSnapshot`/`restoreSnapshot`.

## Phase 5: Shared snapshot query functions and warmer
- **Status:** NOT_STARTED
- **Objective:** Give each snapshot query one shared fetch function (used by pages and the warmer) and add the warmer.
- **Dependencies:** Phases 1 and 4.

### Tasks
- [ ] Create `src/renderer/lib/offline/snapshot-queries.ts`. For each key below, move the page's inline `queryFn` body verbatim into an exported function and make the page call it. Keys, options and behavior stay the same: `fetchGroceryLists`, `fetchGroceryList(id)`, `fetchPreferences`, `fetchMealTypeProfiles`, `fetchMealSubTypes` (from `app.tsx`), `fetchPrepLists`, `fetchPrepList(id)`, `fetchUnscheduledMeals`, `fetchMealsInRange(fromISO, toISO)`, `fetchAllRecipes` (the `["recipes","all"]` query), `fetchRecipeDetail(id)`.
- [ ] Pages to edit (only to replace the inline `queryFn`): `pages/grocery-list.tsx`, `pages/grocery-list/shop.tsx`, `pages/recipes.tsx`, `pages/recipes/detail.tsx`, `pages/meal-plan.tsx`, `pages/prep-lists.tsx`, `pages/prep-lists/prep.tsx`, `app.tsx`.
- [ ] If two pages have differing `["preferences"]` `queryFn` bodies, STOP and record the difference in the session phase record. Do not pick one.
- [ ] Export `mealsRangeKey(view, date)` returning `["meals", view, fromISO, toISO]` using `toRangeByView` from `lib/calendar.ts` exactly as `pages/meal-plan.tsx` builds its key; make `meal-plan.tsx` use it.
- [ ] Create `snapshot-warmer.ts`: `createSnapshotWarmer(queryClient, {delayMs = 400, now = () => new Date()})` with a single-flight `run(): Promise<void>` implementing D10. It checks `isServerUnreachable()` before each request, catches and stops on any error, and never throws.
- [ ] Create `snapshot-warmer.test.ts` (fetch stubbed, `delayMs` 0, fixed `now`).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Existing page tests pass unchanged after the `queryFn` moves | Mandatory | `npm run test` | PENDING |
| Warmer requests the expected meal keys (7 weeks, 3 months, 9 days, plus unscheduled) | Mandatory | `npx vitest run src/renderer/lib/offline/snapshot-warmer.test.ts` | PENDING |
| Warmer seeds `["grocery-list", id]` without overwriting an existing entry; caps recipe details at 500 | Mandatory | same file | PENDING |
| Warmer stops when the store goes offline and on a 429; a second `run()` during a run does not duplicate requests | Mandatory | same file | PENDING |
| Lint and types clean | Mandatory | `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Page edits are limited to replacing `queryFn` bodies and the meal-plan key helper; no other behavior change in those pages.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 7 runs the warmer; Phases 9 to 14 reuse the shared functions.

## Phase 6: Grocery operations and outbox (queue, coalesce, replay)
- **Status:** NOT_STARTED
- **Objective:** Persisted grocery write queue with optimistic cache application, coalescing and classified replay.
- **Dependencies:** Phase 1 (parallel group B with Phase 4).

### Tasks
- [ ] Create `src/renderer/lib/offline/grocery-ops.ts`:
  - Types `GroceryOp` and `QueuedGroceryOp` per D12; `coalesce(queue, entry): QueuedGroceryOp[]` (pure) per D13.
  - `applyGroceryOpToCache(queryClient, op)`: updates `["grocery-lists"]` and `["grocery-list", listId]` using the `lib/grocery.ts` helpers (`deriveGroceryList`, `upsertGroceryList`, `updateGroceryListInCollection`, `removeGroceryListFromCollection`, `sortGroceryLists`); read their signatures first. `list.create` builds `{id, name, date, favourite: false, createdAt and updatedAt as now ISO, items: []}`. `item.create` appends with `sortOrder` = max + 1 and is a no-op if the id is already present. Updates and deletes on missing targets are no-ops. Reorder orders known ids first, in the given order; the rest keep their relative order. `list.delete` also removes the `["grocery-list", id]` query.
  - `toRequest(entry): {method, path, body?}`: `list.create` POST `/api/grocery-lists` `{id, name, date}`; `list.update` PATCH `/api/grocery-lists/:listId` with the patch; `list.delete` DELETE `/api/grocery-lists/:listId`; `item.create` POST `/api/grocery-lists/:listId/items` `{id: itemId, ...fields}`; `item.update` PATCH `/api/grocery-lists/:listId/items/:itemId` with the patch plus `operationIdentity` only when the patch has `checked`; `item.delete` DELETE `/api/grocery-lists/:listId/items/:itemId`; `list.reorder` POST `/api/grocery-lists/:listId/reorder` `{itemIds}`.
- [ ] Create `grocery-outbox.ts`: `createGroceryOutbox({storage, scopeKey, queryClient, execute = default using fetchJson, isOnline = () => !isServerUnreachable()})` returning:
  - `load()`: reads `queue:<scopeKey>`, resets `sending`, re-applies all operations to the cache, sets `pendingCount`.
  - `submit(op, label)`: cancels grocery queries, applies optimistically, coalesces, persists, sets `pendingCount`, starts a flush without awaiting it; the returned promise resolves once persisted.
  - `flush(): Promise<{drained: boolean}>`: single-flight, per D14; sets `replaying`; persists after each entry; pushes skipped entries with `setSkippedChanges`; on drain invalidates `["grocery-lists"]` and `["grocery-list"]`.
  - `pendingCount()`, `clear()`, `dispose()`. Registers itself with `registerQueueDrainer(() => flush().then(() => undefined))` and unregisters on dispose. Runs a 30 s retry timer while online with pending entries.
- [ ] Export `getGroceryOutbox()` / `setGroceryOutbox(outbox|null)` singleton accessors.
- [ ] Tests `grocery-ops.test.ts` and `grocery-outbox.test.ts` (memory storage, fake `execute`, real QueryClient).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Every D13 coalescing rule is covered: toggles collapse to the final state with one request; text edits collapse; create-then-delete offline sends nothing; edits to an offline-created item or list merge into the create | Mandatory | `npx vitest run src/renderer/lib/offline/grocery-ops.test.ts src/renderer/lib/offline/grocery-outbox.test.ts` | PENDING |
| Queue and cache survive "reopen": a new outbox and new QueryClient on the same storage, then `load()` | Mandatory | same files | PENDING |
| Replay order is preserved and every D14 table row is covered, including the cascade-skip after a 404 on `item.create` and the silent delete 404 | Mandatory | same files | PENDING |
| A network error keeps the entry and stops; `operationIdentity` is stable across a retry; no invalidation happens before the queue drains | Mandatory | same files | PENDING |
| Lint and types clean | Mandatory | `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- No page code is changed in this phase; only new files under `src/renderer/lib/offline/`.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 7 creates and loads the outbox; Phases 9 and 10 call `submit`.

## Phase 7: Offline runtime wiring
- **Status:** NOT_STARTED
- **Objective:** Connect the store, snapshot, outbox and warmer to the app lifecycle, gate the reconnect refresh behind replay, and purge on connection change.
- **Dependencies:** Phases 2, 4, 5 and 6.
- **Exit Deliverable:** `useOfflineRuntime`, `purgeOfflineData` and `getGroceryOutbox()` populated at runtime.

### Tasks
- [ ] `src/renderer/main.tsx`: before render, call `initOfflineStore({tier: detectOfflineTier({runtime: getPlatform().runtime, isSecureContext: window.isSecureContext, hasIndexedDb: "indexedDB" in window, hasServiceWorker: "serviceWorker" in navigator}), initialReachability: navigator.onLine ? "online" : "offline"})`.
- [ ] Create `lib/offline/purge.ts`: `purgeOfflineData(): Promise<void>` per D17 (`getOfflineStorage().clear()`, `getGroceryOutbox()?.clear()`, `setPendingCount(0)`, `setLastSyncedAt(null)`, `dismissSkippedChanges()`; never throws). Call it with `void` next to each of the four `queryClient.clear()` calls (`pages/connect.tsx` three sites, `pages/settings.tsx` one site) and inside `handleRejectedBrowserToken` before the redirect.
- [ ] Create `lib/offline/use-offline-runtime.ts`: `useOfflineRuntime({config, connectionStatus, retry}): {snapshotReady}`.
  - Tier "none": return `{snapshotReady: true}` and do nothing else.
  - Both browser tiers: map status to reachability per D2; `registerRecheck(retry)`; mirror `writesLocked` to `document.documentElement.dataset.offlineLocked` (remove the attribute when false); subscribe to the query cache and call `setLastSyncedAt(Date.now())` on a successful fetch of an allowlisted key while online.
  - Tier "full" with config ready, keyed on url and token: `setSnapshotReady(false)`; compute `scopeKey`; `restoreSnapshot` and set `lastSyncedAt` from it; create the outbox, `setGroceryOutbox`, `load()`; `setSnapshotReady(true)`, with a 1500 ms fail-open timer. Schedule saves per D8. On the offline-to-online transition and on first online after restore: `await outbox.flush()`, then `invalidateDataManagementQueries(queryClient)`, then run the warmer; also run the warmer every 30 min while visible. Cleanup disposes the outbox, timers and subscriptions. Read the token field name from the config type in `lib/config.ts`.
- [ ] `app.tsx` `AppContent`: call the hook with the existing `useServerConnection` result. Render `<Outlet/>` only when `snapshotReady`; before that render nothing inside `AppShell`.
- [ ] `lib/use-live-sync.ts`: wrap each invalidation and each `resyncAfterInterruption` call in `runAfterQueueDrain(() => …)`.
- [ ] `app.test.tsx`: mock `@/lib/offline/use-offline-runtime` to return `{snapshotReady: true}` and keep the existing assertions.
- [ ] Tests `use-offline-runtime.test.tsx` and `purge.test.ts` (memory storage via `setOfflineStorageForTests`, tier forced "full").

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Restore hydrates before `snapshotReady` becomes true | Mandatory | `npx vitest run src/renderer/lib/offline/use-offline-runtime.test.tsx` | PENDING |
| On reconnect the outbox flush runs before the invalidation (spy order) | Mandatory | same file | PENDING |
| A purge empties storage and resets counters; a network failure (status `disconnected`) does not clear storage | Mandatory | `npx vitest run src/renderer/lib/offline` | PENDING |
| A scope change (different token) does not restore the old snapshot; tier "none" does nothing; `runAfterQueueDrain` is synchronous with nothing pending | Mandatory | same files | PENDING |
| Full suite, lint and types pass; desktop path unchanged (tier "none" early return) | Mandatory | `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Edits to `connect.tsx`/`settings.tsx` are limited to adding the `purgeOfflineData()` calls.
- Tier "none" must take an early return with no side effects.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Pages can now read `getGroceryOutbox()` and the lock hook with real state.

## Phase 8: Needs-connection routes, photo placeholder, locked styling
- **Status:** NOT_STARTED
- **Objective:** Shared offline UI pieces: needs-connection state and route wrapper, write-lock fieldset, image placeholder, and disabled styling.
- **Dependencies:** Phases 1 and 2.

### Tasks
- [ ] Create `src/renderer/components/offline/NeedsConnectionState.tsx` (+ CSS module): props `{variant: "needs-connection" | "no-snapshot", title?, description?}`, texts per D20 and D9. Renders links to `/grocery-list`, `/recipes`, `/meal-plan`, `/prep-lists`, and a `/connect` link only when `getPlatform().runtime === "browser"`. Style it like `components/ui/route-error-state.tsx`.
- [ ] Create `RequiresConnection.tsx`: uses `useOfflineLock().offline`; shows `NeedsConnectionState` when offline, otherwise its children.
- [ ] `router.tsx`: wrap the index (home), pantry, stats and settings elements with `<RequiresConnection>`, inside `withRouteFallback`.
- [ ] Create `WriteLockFieldset.tsx` (+ CSS module): `<fieldset disabled={locked}>` with CSS `border:0; margin:0; padding:0; min-inline-size:0`; props `locked`, `children`, `className?`.
- [ ] `components/ui/AuthenticatedImage.tsx` per D21 (+ test).
- [ ] Add the global CSS rule from D19 to the global stylesheet imported by `main.tsx`.
- [ ] Tests for `RequiresConnection`, `AuthenticatedImage` and `WriteLockFieldset`.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| `RequiresConnection` renders children online and the message offline (tier "readonly", offline); snapshot routes are unaffected | Mandatory | `npx vitest run src/renderer/components/offline` | PENDING |
| `AuthenticatedImage` offline renders the placeholder and does not call `fetchBlob`; online unchanged | Mandatory | `npx vitest run src/renderer/components/ui` | PENDING |
| `WriteLockFieldset` disables a nested button | Mandatory | `npx vitest run src/renderer/components/offline` | PENDING |
| Full suite, lint and types pass | Mandatory | `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Follow `docs/STYLE-GUIDE.md` for the new components.

### UI Validation
- **Viewport(s):** 375x812 and 1280x800.
- **Interactions/states:** needs-connection card on home, pantry, stats and settings with the store forced offline; image placeholder; disabled-control dimming.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** Tier `full` needs a secure context (`http://localhost` counts). If the preview cannot force offline, rely on the unit tests.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phases 9 to 14 use `NeedsConnectionState`, `WriteLockFieldset` and `useOfflineLock()`.

## Phase 9: Grocery list page on the outbox
- **Status:** NOT_STARTED
- **Objective:** Grocery list page writes go through the outbox on tier "full", and grocery controls are disabled on tier "readonly" while offline.
- **Dependencies:** Phases 3, 5, 6, 7 and 8 (parallel group C with 10, 12, 14).

### Tasks
- [ ] In `pages/grocery-list.tsx`: `const {groceryWritesLocked, offline, groceryQueueEnabled} = useOfflineLock()` and `const outbox = groceryQueueEnabled ? getGroceryOutbox() : null`.
- [ ] At the top of each handler, when `outbox` is set, submit the matching operation and return; leave the existing code below unchanged for the direct path. Mapping: `patchList` → `list.update`; `patchItem` → `item.update`; `onCreateItem` → `item.create` with `itemId = createUuid()` and the same default fields as today's request body; `onDeleteItem` → `item.delete`; `onDeleteList` → `list.delete` plus the existing `setSelectedId` logic; `onReorder` → `list.reorder`; NewListModal `onCreate` → `list.create` with `listId = createUuid()`, then `setSelectedId(listId)`. Labels: the item name or list name at the time of the action.
- [ ] Query: `refetchInterval` is `false` while `pendingCount > 0`, else unchanged.
- [ ] If `offline` and the lists query has no data, render `<NeedsConnectionState variant="no-snapshot"/>`.
- [ ] Add `readOnly?: boolean` to `ListEditor`, `ItemRow`, `ListsSidebar` and `QuickReference` (under `components/grocery-list/`). When true, disable: list-name input, change date, delete list, add-item input and button, checkbox, all item field inputs, move up/down, remove, drag, favourite star; drag and move handlers become no-ops. Pass `readOnly={groceryWritesLocked}`. Disable the page's "+ New List" button the same way.
- [ ] Tests: update existing grocery component tests as needed and add `pages/grocery-list.offline.test.tsx`.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| With tier forced "full" and a fake outbox, each handler submits the expected operation and no fetch is made | Mandatory | `npx vitest run src/renderer/pages/grocery-list.offline.test.tsx` | PENDING |
| With tier "readonly" and offline, controls are disabled and no fetch is made | Mandatory | same file | PENDING |
| With tier "none", the existing direct-fetch behavior is unchanged | Mandatory | `npx vitest run src/renderer/pages src/renderer/components/grocery-list` | PENDING |
| `readOnly` prop works on `ItemRow` and `ListEditor` | Mandatory | component tests under `components/grocery-list` | PENDING |
| Lint and types clean | Mandatory | `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- The direct (non-outbox) code path must remain byte-identical in behavior for tiers "none" and "readonly".

### UI Validation
- **Viewport(s):** 375x812 and 1280x800.
- **Interactions/states:** add, check, edit, delete an item and create a list with the outbox active; disabled controls on tier "readonly" while offline; no-snapshot state.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** Unit tests cover offline states if the preview cannot simulate them.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 10 applies the same pattern to the shop view.

## Phase 10: Shop view on the outbox
- **Status:** NOT_STARTED
- **Objective:** Shop view check-off works offline on tier "full" and is disabled on tier "readonly" while offline.
- **Dependencies:** Phases 5, 6, 7 and 8 (parallel group C).

### Tasks
- [ ] `pages/grocery-list/shop.tsx` `toggleItem`: when the outbox is active, submit `item.update {checked}` and return; otherwise use the existing path.
- [ ] `markAllComplete` per D18; on the queue path do not call pantry-review unless online and drained.
- [ ] Disable item toggles and "Mark all complete" when `groceryWritesLocked`.
- [ ] If `offline` and there is no list data, render `NeedsConnectionState` `no-snapshot` instead of "Loading shopping view...".
- [ ] Guard the preferences side effect so missing preferences data does not throw.
- [ ] Add `pages/grocery-list/shop.offline.test.tsx`.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| A toggle with a fake outbox submits `item.update` | Mandatory | `npx vitest run src/renderer/pages/grocery-list` | PENDING |
| Mark-all offline enqueues one update per unchecked item, makes no pantry-review request, and navigates to `/grocery-list` | Mandatory | same | PENDING |
| Tier "readonly" offline: controls disabled; tier "none": unchanged | Mandatory | same | PENDING |
| Lint and types clean | Mandatory | `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Pantry-review GET/POST behavior and endpoints must not change.

### UI Validation
- **Viewport(s):** 375x812.
- **Interactions/states:** tap-to-check offline, "Mark all complete" offline with the toast, disabled state on tier "readonly", no-snapshot state.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** Unit tests cover offline states if the preview cannot simulate them.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]

## Phase 11: Banner, last synced and skipped-changes notice
- **Status:** NOT_STARTED
- **Objective:** Show offline state, tier-specific text, last-synced time, pending count and the replay notice.
- **Dependencies:** Phase 7.

### Tasks
- [ ] Create `lib/offline/format-last-synced.ts`: `formatLastSynced(ts: number|null, now: Date): string` per D29 (+ test).
- [ ] `components/layout/connection-banner.tsx` (+ CSS module, test): read `useOfflineState()` internally and render the D29 texts. For tier "none" the output must be identical to today. Keep the "Retry now" button.
- [ ] Create `components/offline/ReplayNotice.tsx` (+ CSS, test): when `skipped.length > 0`, render a `role="status"` panel titled "Some offline changes were not applied". List the first five entries as "label: reason" (reason alone when it already contains the label), then "and N more". A "Dismiss" button calls `dismissSkippedChanges()`.
- [ ] `app.tsx`: render `<ReplayNotice/>` directly under `<ConnectionBanner/>`; update `app.test.tsx` mocks as needed.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Banner text is correct for each tier and state; tier "none" text equals today's strings | Mandatory | `npx vitest run src/renderer/components/layout` | PENDING |
| Notice lists entries, truncates after five, and dismisses | Mandatory | `npx vitest run src/renderer/components/offline` | PENDING |
| `formatLastSynced` cases (today, yesterday, older, null) | Mandatory | `npx vitest run src/renderer/lib/offline` | PENDING |
| Lint and types clean | Mandatory | `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Tier "none" banner output must not change.

### UI Validation
- **Viewport(s):** 375x812 and 1280x800.
- **Interactions/states:** banner offline (tier full and readonly), pending count, syncing status, notice with 1 and 7 entries.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** Use unit tests if the preview cannot force offline.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]

## Phase 12: Recipes offline (read states and write lock)
- **Status:** NOT_STARTED
- **Objective:** Recipes list and detail read from the snapshot offline, and every recipe write control is disabled.
- **Dependencies:** Phases 5 and 8 (parallel group C).

### Tasks
- [ ] `pages/recipes.tsx`: with `writesLocked`, disable Import from URL, Import JSON (input disabled, label `aria-disabled` and dimmed) and Add Recipe; disable Export when `offline`. Show the load-error and rate-limit UI only when not offline and there is no data. Apply the D9 fallback to `["recipes","all"]` with the note. If offline with no data at all, show `NeedsConnectionState` `no-snapshot`.
- [ ] `components/recipes/RecipeCard.tsx`: add `actionsDisabled?: boolean` disabling the favourite, edit and delete buttons; pass `writesLocked`.
- [ ] `pages/recipes/detail.tsx`: if offline with no recipe data, show `NeedsConnectionState` `no-snapshot`. Missing iterations or made-history data offline render as empty lists with no error UI.
- [ ] `RecipeDetail`: favourite, Edit, Duplicate and Delete disabled when `writesLocked`.
- [ ] `RecipeMadeHistoryModal`: add `readOnly?: boolean` disabling add, edit, delete and photo controls; pass `writesLocked`.
- [ ] In `AddRecipeModal`, `DerivedRecipesModal`, `IngestModal` and `RecipeDeleteDialog` add `disabled={writesLocked}` to the submit or confirm button via `useOfflineLock()`. Cancel and Close stay enabled. (Search for these components under `src/renderer/components/recipes`.)
- [ ] Add or update tests next to each touched file.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Recipes page offline (tier "readonly", offline, cache seeded): list visible, Add and Import disabled | Mandatory | `npx vitest run src/renderer/pages/recipes.tsx src/renderer/pages/recipes` | PENDING |
| Unfiltered fallback note appears when only `["recipes","all"]` is cached | Mandatory | same | PENDING |
| `RecipeCard` with `actionsDisabled`; detail page with no snapshot | Mandatory | `npx vitest run src/renderer/components` | PENDING |
| Online behavior unchanged; full suite, lint and types pass | Mandatory | `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Online (reachable) behavior of every touched component must be unchanged.

### UI Validation
- **Viewport(s):** 375x812 and 1280x800.
- **Interactions/states:** list and detail offline with seeded cache; disabled actions; fallback note; no-snapshot state.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** Unit tests cover offline states if the preview cannot force offline.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]

## Phase 13: Meal plan offline (read states and write lock)
- **Status:** NOT_STARTED
- **Objective:** Meal plan shows snapshot ranges offline, and every meal write path is disabled.
- **Dependencies:** Phases 5 and 8. GATED: do not start until BOTH `docs/plans/meal-bank-drawer-redesign/meal-bank-drawer-redesign-orchestrate-plan.md` and `docs/plans/meal-plan-slot-cleanup/meal-plan-slot-cleanup-plan.md` are finished (their status is COMPLETED, or the user confirms they will not run). If either is still pending, mark this phase `BLOCKED` and ask the user.

### Tasks
- [ ] Revalidate first: read the CURRENT `pages/meal-plan.tsx` and `components/meal-plan/*` (WeekView, DayView, MonthView, MealBankSidecar, EditModal, SlotManagerModal, DuplicateMealModal, DeleteConfirmationModal, DropIntentPopover, RecipeSearchModal, TrashDropZone, `use-meal-undo-redo.ts`). If a component named below was renamed, removed or restructured by those plans, map each task to the equivalent current control and record the mapping in the session phase record. Do not edit the other plans.
- [ ] `pages/meal-plan.tsx`: `writesLocked` disables Add Meal, Undo and Redo; the Ctrl/Cmd+Z/Y keydown handler returns early when locked; pass `dragDisabled={writesLocked}` where `false` is passed today; each mutation handler (find handlers that call `fetchJson` with a non-GET method) starts with `if (isServerUnreachable()) return;`.
- [ ] `use-meal-undo-redo.ts`: add a `locked` argument; when locked, `canUndo` and `canRedo` are false and undo/redo are no-ops.
- [ ] `WeekView`, `DayView`, `MonthView`, `MealBankSidecar`, `TrashDropZone`: add `writesDisabled?: boolean` disabling every raw button that adds, moves, edits, duplicates, removes or schedules. Drag and drop is covered by `dragDisabled`. Opening a meal to view stays enabled.
- [ ] `EditModal`: add `readOnly?: boolean`; wrap the form body in `WriteLockFieldset`; disable Save, Delete, unlink recipe and photo attach; Close stays enabled.
- [ ] `SlotManagerModal`, `DuplicateMealModal`, `DeleteConfirmationModal`, `DropIntentPopover`, `RecipeSearchModal` (when used to assign) and the conflict dialog: the confirm or submit button is disabled when `writesLocked`, via the hook.
- [ ] Offline range with no data per D9, checking `isPlaceholderData`.
- [ ] Add or update tests next to each touched file.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Undo hook when locked: `canUndo`/`canRedo` false, no requests | Mandatory | `npx vitest run src/renderer/components/meal-plan` | PENDING |
| `EditModal` with `readOnly`: Save disabled, Close enabled; `WeekView` with `writesDisabled` | Mandatory | same | PENDING |
| Page offline with a seeded range is visible and Add Meal is disabled; an unseeded range shows the message | Mandatory | `npx vitest run src/renderer/pages/meal-plan.tsx` | PENDING |
| Online behavior unchanged; full suite, lint and types pass | Mandatory | `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Do not edit `docs/plans/meal-bank-drawer-redesign/**` or `docs/plans/meal-plan-slot-cleanup/**`.
- Do not change meal-plan layout or behavior other than the lock and offline states.

### UI Validation
- **Viewport(s):** 375x812 and 1280x800; day, week and month views.
- **Interactions/states:** offline with seeded range: browse, open meal read-only, disabled add/drag/undo; unseeded range message.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** Unit tests cover offline states if the preview cannot force offline.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [Record the gate check result and any component mapping.]

## Phase 14: Prep lists offline (read states and write lock)
- **Status:** NOT_STARTED
- **Objective:** Prep lists and the prep view are readable offline with all writes disabled, including check-off.
- **Dependencies:** Phases 5 and 8 (parallel group C).

### Tasks
- [ ] `pages/prep-lists.tsx`: disable every write control when `writesLocked`: new list, name input, favourite, rename, notes textarea, add/move/remove items, item field inputs, generator, delete, and the delete-dialog confirm. Selection and navigation stay enabled. If offline with no data, show `NeedsConnectionState` `no-snapshot`.
- [ ] `pages/prep-lists/prep.tsx`: item toggles and "Mark all complete" are disabled when `writesLocked`. If offline with no data, show `NeedsConnectionState` `no-snapshot`.
- [ ] Add or update tests next to both files.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Offline with a seeded cache: the list is visible and controls are disabled | Mandatory | `npx vitest run src/renderer/pages/prep-lists.tsx src/renderer/pages/prep-lists` | PENDING |
| Prep view toggles are disabled and no fetch is made | Mandatory | same | PENDING |
| Online unchanged; lint and types pass | Mandatory | `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Prep-list check-off is a server write here and must be disabled offline (it is not grocery).

### UI Validation
- **Viewport(s):** 375x812 and 1280x800.
- **Interactions/states:** list and prep view offline with seeded cache; disabled controls; no-snapshot state.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** Unit tests cover offline states if the preview cannot force offline.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]

## Phase 15: Service worker app shell and precache build plugin
- **Status:** NOT_STARTED
- **Objective:** The installed PWA launches offline from a precached shell on the web build.
- **Dependencies:** None (parallel group A). Phase 17 also edits `lib/platform/browser.ts` and runs after this phase.

### Tasks
- [ ] Create `vite-plugins/sw-precache.mts`: a pure `buildPrecacheManifest(files: {url: string, content?: Buffer}[]): {buildId, urls}` (includes `/index.html`, everything under `/assets/` except `*.map`, `/manifest.webmanifest`, `/favicon.ico`, `/icons/*`; excludes `/sw.js` and `/runtime-config.json`; `buildId` = first 12 hex chars of the SHA-256 of the sorted urls plus the `index.html` content) and `swPrecachePlugin()` whose `closeBundle` hook walks `out/web` and prepends `self.__LRB_PRECACHE__ = <json>;\n` to `out/web/sw.js`. Register it only in `vite.web.config.mts`. Include the plugin in `tsconfig.node.json` only if needed. Add a test file next to it.
- [ ] `src/renderer/public/sw.js` per D24. The install step must not fail when `urls` is empty.
- [ ] Locate `manifest.webmanifest` (under `src/renderer/public`) and add `"id": "/"` and `"scope": "/"`.
- [ ] `lib/platform/browser.ts` `getBrowserRuntimeConfig`: abort the fetch after 3000 ms; failure returns null as today. Add a test that `resolveBrowserServerConfig` returns the saved connection when the runtime-config fetch rejects.
- [ ] `lib/connection.ts`: if the health fetch has no abort/timeout, add a 5000 ms abort only when `getPlatform().runtime === "browser"`; if one already exists, make no change.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| `buildPrecacheManifest` includes and excludes the right urls and has a stable `buildId` | Mandatory | `npx vitest run vite-plugins` | PENDING |
| `getBrowserRuntimeConfig` timeout and saved-connection fallback | Mandatory | `npx vitest run src/renderer/lib/platform` | PENDING |
| Existing service-worker registration tests still pass | Mandatory | `npx vitest run src/renderer/lib/service-worker.test.ts` | PENDING |
| After `npm run build:web`, the first line of `out/web/sw.js` starts with `self.__LRB_PRECACHE__` and lists `/index.html` and hashed assets; the dev worker stays pass-through | Mandatory | `npm run build:web`; then read the first line of `out/web/sw.js` | PENDING |
| Lint and node types clean | Mandatory | `npm run lint`; `npx tsc --noEmit -p tsconfig.node.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- Keep `skipWaiting`, `clients.claim` and the `controllerchange` reload as today.
- The plugin is registered only in `vite.web.config.mts`, not in the Electron build config.
- `sw.js` itself cannot be unit-tested here; it is verified by build inspection and the manual checklist in Phase 19.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 17 edits `browser.ts` for the https same-origin rule.

## Phase 16: Public base URL setting (shared and main process)
- **Status:** NOT_STARTED
- **Objective:** Add `lan_public_base_url` and expose it through LAN status, runtime-config and CORS.
- **Dependencies:** None (parallel group A).

### Tasks
- [ ] Create `src/shared/config/public-base-url.ts`: `normalizePublicBaseUrl(input): {ok: true, value: string} | {ok: false, error: string}` per D25 (empty string is ok) with a test in `src/shared/config/__tests__`.
- [ ] `src/shared/config/settings.ts`: add the key to `AppSettingKeySchema`, defaults (`""`) and `APP_SETTING_TYPES` (string); if per-key validators exist, add one using the helper.
- [ ] `src/main/index.ts`: an `ensureSetting` call alongside the other `lan_*` keys.
- [ ] `src/main/server/lib/lan.ts`: read the setting, expose `publicBaseUrl` (null when empty or invalid), append it to `allowedOrigins` when set.
- [ ] `src/main/server/static-web.ts`: runtime-config response per D25 with the host matching rule.
- [ ] `src/main/ipc/index.ts` `lan:getStatus`: add `publicBaseUrl`. Locate and update the renderer type for LAN status. `lan:pairing-code` is unchanged.
- [ ] Tests next to `lan.ts` and `static-web.ts` (create if absent).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Normalizer accepts `https://a.ts.net`, strips a trailing slash, rejects http, a path, a query and credentials | Mandatory | `npx vitest run src/shared` | PENDING |
| Runtime-config returns public URLs for a matching `X-Forwarded-Host`/`Host` and LAN URLs otherwise; settings default is `""` | Mandatory | `npx vitest run src/main src/shared` | PENDING |
| With the setting empty, all outputs are identical to today | Mandatory | `npm run test` (existing tests unchanged) | PENDING |
| Lint and both type-checks clean | Mandatory | `npm run lint`; `npx tsc --noEmit -p tsconfig.node.json`; `npx tsc --noEmit -p tsconfig.web.json` (if the commands run) | PENDING |

### Scope & Diff Guardrails
- Do not edit `src/main/server/start.ts` (the server's own `apiUrl` is unchanged).
- Do not relax LAN-enabled gating.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]

## Phase 17: Settings UI, pairing link, /connect form, https same-origin
- **Status:** NOT_STARTED
- **Objective:** Users can set the public HTTPS address, pair via an HTTPS link or QR, and connect manually with a full URL.
- **Dependencies:** Phases 7, 15 and 16.

### Tasks
- [ ] `pages/settings.tsx`: add `lanPublicBaseUrlDraft` state loaded from settings; `handleSaveLanSettings` validates with `normalizePublicBaseUrl` (on error show the message inline and abort the save) and always writes the key, including `""`. The restart and refresh flow is unchanged.
- [ ] `components/settings/categories/NetworkSettings.tsx`: add an input "Public HTTPS address (optional)", placeholder `https://my-pc.example.ts.net`, help text "Full https address of a proxy that serves this app and its /api on one address. Required for offline shopping. See the Tailscale HTTPS setup guide." Add the static note "Offline shopping (editing grocery lists without a connection) only works over the HTTPS setup. Over plain LAN HTTP the app is read-only when the server is unreachable." When `lanStatus.publicBaseUrl` is set, show the link-type choice per D27.
- [ ] Create `src/renderer/lib/pairing-link.ts`: `buildPairingLink({webUrl, apiUrl, token})` used for both link types; the LAN output string is identical to today's. `canShowLanQrCode` is unchanged for LAN; for the secure link it requires the same conditions plus `publicBaseUrl`.
- [ ] `components/settings/LanQrCodeModal.tsx`: eyebrow "Secure Access" when the link is https, else "LAN Access".
- [ ] `pages/connect.tsx` per D28: change `composeApiUrl`, `parseApiUrlParts` (https default with no port; return the full origin as host and an empty port), the paste handler, the `handleConnect` validation, and the prefill on https pages.
- [ ] `lib/platform/browser.ts` per D26, in the runtime-config resolution.
- [ ] Tests: `pairing-link.test.ts` (LAN exact current format; secure), update `connect.qa.test.tsx` and `browser.test.ts`.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| `buildPairingLink` produces the exact current LAN format and the secure format | Mandatory | `npx vitest run src/renderer/lib/pairing-link.test.ts` | PENDING |
| `/connect`: a full https URL connects with `apiUrl` equal to the origin and `verifyConnection` called with it; a URL with a path shows the error; host + port behavior unchanged; pasting `https://x.ts.net` works | Mandatory | `npx vitest run src/renderer/pages` | PENDING |
| `browser.ts`: on an https location the `apiUrl` is the origin; an http location is unchanged | Mandatory | `npx vitest run src/renderer/lib/platform` | PENDING |
| Existing pairing tests pass unchanged; lint and types clean | Mandatory | `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json` (if the command runs) | PENDING |

### Scope & Diff Guardrails
- The plain-HTTP pairing link string and 4-digit pairing flow must be unchanged.

### UI Validation
- **Viewport(s):** 375x812 and 1280x800.
- **Interactions/states:** settings with and without a public address; invalid address error; link-type choice; QR modal eyebrow; `/connect` with full URL, path error, port-less paste.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** The LAN settings UI is Electron-only; use unit tests and the browser `/connect` page if the preview cannot open settings.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]

## Phase 18: Documentation
- **Status:** NOT_STARTED
- **Objective:** Tailscale HTTPS guide plus updates to existing docs.
- **Dependencies:** Phases 3, 7, 15, 16 and 17.

### Tasks
- [ ] Create `docs/tailscale-https-setup.md`. It assumes Tailscale is installed and both devices are on the tailnet. Sections: what it gives you (tiers table); prerequisites (LAN access and browser access enabled, MagicDNS and HTTPS certificates enabled); proxy setup (`/` to `http://127.0.0.1:4173`, `/api` to the API on port 3001 with the `/api` prefix preserved; state that `tailscale serve --set-path` strips the mount path by default so the upstream must be `http://127.0.0.1:3001/api`; mark this "verify on your device"; include a Caddy fallback example); the app setting (Public HTTPS address); pairing with the HTTPS link or QR, then installing the PWA; live updates (SSE) through the proxy (no buffering; 25 s heartbeat); security warnings (never use Funnel or public exposure; the 4-digit pairing code is for a trusted network only, prefer the link or QR; the rate limiter keys on `X-Forwarded-For`, so the proxy must set it, otherwise all clients share one bucket); existing LAN-paired devices must re-pair on the https address; the manual verification checklist from Phase 19; troubleshooting.
- [ ] `docs/lan-browser-access.md`: section 5 add a `lan_public_base_url` row; section 7 add offline and HTTPS troubleshooting; section 9 link the guide; add a short "Offline behaviour" subsection (tiers, snapshot contents, write lock) as the single source of truth.
- [ ] `docs/architecture.md`: section 3 notes the offline tiers; rewrite section 11 to match the real behavior (the store, the request guard, the outbox, replay-before-refresh).
- [ ] `docs/local-recipe-book-config.md`: the new setting.
- [ ] `docs/STRUCTURE.md` map row, plus a `.github/copilot-instructions.md` Documentation Map link.
- [ ] `docs/developer-guide.md`: the service-worker precache plugin in the web build, and the type-check commands if confirmed working in Phase 1.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| All listed docs are updated and the guide contains every listed section | Mandatory | Review each file against the task list | PENDING |
| No duplicated topic: other docs link to the guide | Mandatory | Review | PENDING |
| Formatting and lint pass | Mandatory | `npx prettier --check docs .github/copilot-instructions.md`; `npm run lint` | PENDING |

### Scope & Diff Guardrails
- Documentation files only. Do not edit `docs/plans/**`.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]

## Phase 19: Integration verification and manual device checklist
- **Status:** NOT_STARTED
- **Objective:** Prove the end-to-end offline flow in tests, run every check, and hand the manual device checks to the user.
- **Dependencies:** Phases 9 to 15, 17 and 18.

### Tasks
- [ ] Create `src/renderer/lib/offline/offline-flow.integration.test.ts` (memory storage, real QueryClient, stubbed fetch): seed and save a snapshot; go offline; submit a create-list, a create-item in that list, a toggle, an edit and a delete; simulate reopen (new QueryClient, restore, outbox load) and assert the cache shows the offline edits; go online with one 404 response and assert the request order, that no grocery GET happens before the last queued request, the skipped-notice content, and that the queue is empty; assert restore under a different token is empty; assert storage is intact after a network failure.
- [ ] Run the full checks (see ledger). Fix only defects found in earlier phases; record each fix in the session phase record.
- [ ] Verify `out/web/sw.js` has the injected manifest and that `/index.html` is listed.
- [ ] Record the manual checklist below in the session phase record as "pending user". Do not attempt it.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| End-to-end offline flow passes in the integration test | Mandatory | `npx vitest run src/renderer/lib/offline/offline-flow.integration.test.ts` | PENDING |
| Full test, lint and build pass | Mandatory | `npm run test`; `npm run lint`; `npm run build` | PENDING |
| Both type-checks pass | Mandatory | `npx tsc --noEmit -p tsconfig.web.json`; `npx tsc --noEmit -p tsconfig.node.json` (if the commands run; otherwise record that) | PENDING |
| `out/web/sw.js` begins with the injected manifest and lists `/index.html` | Mandatory | `npm run build:web`; read the first line of `out/web/sw.js` | PENDING |
| **Manual Validation:** (a) Tailscale routing: `https://<host>/api/health` returns ok and live updates arrive | Optional | Owner: user. Reason: needs a Tailscale device. Settles the unverified `--set-path` behavior | PENDING |
| **Manual Validation:** (b) The HTTPS QR pairs a phone | Optional | Owner: user. Reason: needs a phone | PENDING |
| **Manual Validation:** (c) The installed PWA opens in airplane mode showing grocery, recipes, meal plan and prep, with "last synced" | Optional | Owner: user. Reason: needs a phone | PENDING |
| **Manual Validation:** (d) Offline grocery check, add, edit, delete and list create, rename, delete survive a close and reopen | Optional | Owner: user. Reason: needs a phone | PENDING |
| **Manual Validation:** (e) Reconnect applies the changes once, and the notice lists an item deleted at home | Optional | Owner: user. Reason: needs a phone plus a second device | PENDING |
| **Manual Validation:** (f) Non-grocery controls are disabled offline | Optional | Owner: user | PENDING |
| **Manual Validation:** (g) Home, pantry, stats and settings show "needs connection" offline | Optional | Owner: user | PENDING |
| **Manual Validation:** (h) A plain-HTTP LAN client is read-only offline with the HTTPS message | Optional | Owner: user | PENDING |
| **Manual Validation:** (i) Desktop local and desktop remote are unchanged | Optional | Owner: user | PENDING |
| **Manual Validation:** (j) Plain-HTTP 4-digit pairing still works | Optional | Owner: user | PENDING |

### Scope & Diff Guardrails
- Fixes are limited to defects found; no new features.
- Do not mark any **Manual Validation** row passed without the user's attestation.

### Session phase record template
- **Artifacts created/modified:** [To be filled.]
- **Decisions/deviations:** [None, or link.]

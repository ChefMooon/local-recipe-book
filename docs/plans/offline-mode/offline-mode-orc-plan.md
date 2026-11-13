---
name: offline-mode
type: orc-plan
status: COMPLETED
source_brainstorm: docs/plans/offline-mode/offline-mode-brainstorm.md
planner: opus
implementer: claude
dispatch: ctx_dcc2c6b1e5c7
created: 2026-11-12
---
# Plan: offline-mode

## Plan (approved)
# Plan: Offline PWA snapshot, write lock and offline grocery (HTTPS tier)

## Objective and scope
Make the browser/PWA client useful when the home server is unreachable.
- **Snapshot:** a persisted, text-only copy of grocery, recipes, the meal-plan window and prep lists.
- **Write lock:** every write is blocked and visibly disabled while the server is unreachable.
- **Offline grocery:** on the trusted-HTTPS tier, grocery edits are queued on the device and replayed on reconnect, before the refresh, with a notice of what was skipped.
- **Offline launch:** a service-worker app shell lets the installed PWA open offline.
- **Same-origin HTTPS support:** a public base URL setting, pairing link/QR, and a /connect form that accepts full URLs.
- **Docs:** a Tailscale HTTPS guide plus updates to existing docs.

Desktop (local and remote) and the plain-HTTP pairing flow must behave exactly as today. Everything listed as out of scope in the brief stays out.

## Conventions and checks
- Test: `npm run test` (single file: `npx vitest run <path>`). Tests are co-located `*.test.ts(x)`; jsdom via the `// @vitest-environment jsdom` pragma. Persistent storage in tests is always the in-memory fake from Phase 1; never real IndexedDB.
- Lint: `npm run lint`. Format: `npx prettier --write <touched files>`.
- Type-check (no script exists): `npx tsc --noEmit -p tsconfig.web.json` for renderer and shared, `npx tsc --noEmit -p tsconfig.node.json` for main. Both commands are untested guesses. The first implementer confirms they run; if one fails on configuration rather than code, record it in `result:` and rely on lint, test and build.
- Build: `npm run build:web` (output `out/web`); the full build is `npm run build`.
- Rules: UI changes follow docs/STYLE-GUIDE.md. Never call `window.api.invoke` outside lib/platform/electron.ts; use `getPlatform()`. No new npm dependencies. No Prisma schema change. Do not commit.
- Every phase brief relies on the "Design decisions" section; pass that section to each implementer.
- "Locate" in a step means find the named symbol by search. Line numbers come from digests and may have drifted.

## Design decisions

**D1. Tiers.** One value, `OfflineTier = "none" | "readonly" | "full"`. Reason: a single switch keeps desktop untouched.
- `none`: Electron runtime. Nothing in this feature activates.
- `full`: browser runtime, and `window.isSecureContext`, and `indexedDB` exists, and `navigator.serviceWorker` exists.
- `readonly`: any other browser runtime.
- The store defaults to `none` until `initOfflineStore` is called from main.tsx, so existing tests are unaffected. `http://localhost` dev counts as `full`, which is intended.

**D2. One offline source of truth.** A module-level store, `lib/offline/offline-store.ts`, with subscribe plus `useSyncExternalStore`, the same pattern as lib/config.ts. Reason: it is reachable from non-React `fetchJson`.
- `reachability: "online" | "offline"` is fed only by `useServerConnection` status in AppContent: `connected` sets online, `disconnected` sets offline, `connecting` keeps the previous value.
- The initial value is `navigator.onLine ? "online" : "offline"` on browser tiers.
- A `fetchJson` network failure never flips state itself; it calls `requestConnectionRecheck()`, which runs the registered `retry` from `useServerConnection`.
- Sync-stream status and `navigator.onLine` are not consulted anywhere else.

**D3. Unreachable definition.** `isServerUnreachable()` is `tier !== "none" && reachability === "offline"`. Then:
- `writesLocked = isServerUnreachable()`
- `groceryWritesLocked = writesLocked && tier !== "full"`
- `groceryQueueEnabled = tier === "full"`

**D4. Request guard in lib/api.ts.** When `isServerUnreachable()`, `fetchJson`, `fetchBlob`/`fetchBinary` and `ingestRecipe` throw `ServerUnreachableError` before calling `fetch`, for every method. Reason: no write leaves the device, and reads to an unreachable Tailscale host do not hang.
- `ServerUnreachableError` extends `Error`, not `ApiError`.
- Raw fetches are not guarded: health, sync-stream, runtime-config, pairing, and `/connect` `verifyConnection`.
- `shouldRetryQuery` never retries `ServerUnreachableError`.
- A non-`ApiError` thrown by `fetch` triggers `requestConnectionRecheck()` and is rethrown unchanged.

**D5. Query client, browser runtime only.** `gcTime` 24 hours, `networkMode: "always"` for queries and mutations. Electron keeps today's options. Reason: cached data must stay visible offline, and desktop must not change.

**D6. Persistence.** A hand-written IndexedDB key-value wrapper behind the injectable `OfflineStorage` interface (`get`, `set`, `delete`, `clear`). Reason: no library is installed and jsdom has no IndexedDB.
- Database `local-recipe-book-offline`, object store `kv`.
- An in-memory implementation serves tests and fallback.
- Records: `snapshot:<scopeKey>` and `queue:<scopeKey>`.
- `scopeKey` is the SHA-256 hex of `url + "\n" + token` via `crypto.subtle`, with a deterministic non-crypto string-hash fallback when `subtle` is missing. The raw token is never stored.
- Persistence happens only on tier `full`. Tier `readonly` relies on the in-memory query cache.

**D7. Snapshot contents.** TanStack `dehydrate`/`hydrate` from `@tanstack/react-query`, restricted to `status === "success"` and this exact-shape allowlist. Reason: prefix matching would pull in home-dashboard and pantry keys.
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

Before persisting, deep-replace any string starting with `data:` under a property named `photoUrl` or `photoDataUrl` with `null`. The record is `{version: 1, savedAt, lastSyncedAt, state}`; a version mismatch deletes the record.

**D8. Snapshot age.** No expiry. A snapshot of any age is shown with the "last synced" time. Reason: stale data beats none in a shop.
- `lastSyncedAt` is set whenever an allowlisted query fetch succeeds while online.
- Saves are debounced 2 s after cache changes, and also run on `visibilitychange` to hidden and on `pagehide`.
- A save while offline keeps the previous `lastSyncedAt`.

**D9. Missing snapshot.** If a snapshot page is offline with no cached data for its key, it renders `NeedsConnectionState` variant `no-snapshot`: title "Not available offline yet", description "Connect to your server once to save this for offline use."
- Recipes list: if the filtered key has no data offline but `["recipes","all"]` has, show the unfiltered list with the note "Showing all recipes. Filters need a connection."
- Meal plan: if the current range has no real data offline (`!data || isPlaceholderData`), show "This period isn't saved for offline use" in place of the calendar body. Never show placeholder data from another range.

**D10. Snapshot warmer.** Tier `full`, online only, single-flight, sequential, 400 ms pause between network requests. It stops on `ApiError` 429 or when unreachable. Reason: the server rate limit is 180 requests per 60 s.
- It uses `queryClient.fetchQuery` with `staleTime` 10 min; recipe details use 24 h.
- It runs 3 s after first becoming online, after each reconnect refresh, and every 30 min while the page is visible.
- Order and window:
  1. grocery-lists, seeding `["grocery-list", id]` via `setQueryData` only where no entry exists
  2. preferences
  3. meal-types profiles
  4. meal-sub-types
  5. prep-lists, then each prep-list
  6. meals unscheduled
  7. meals week view, weeks -2 to +4
  8. meals month view, months -1 to +1
  9. meals day view, days -1 to +7
  10. recipes all
  11. recipe detail for up to 500 recipes
- Recipe iterations and made-history are snapshotted only if visited. The detail page treats them as empty offline.

**D11. Grocery write path.**
- Tier `full`: every grocery write goes through the outbox, online or offline. It applies optimistically, coalesces, persists, then flushes.
- Other tiers: today's direct code path is kept untouched, including temp ids.
- Reason: one robust path for the PWA, zero change for desktop.
- Outbox entities use client ids from `createUuid()`.

**D12. Queued operations.** Seven kinds:
- `list.create {listId, name, date}`
- `list.update {listId, patch}`
- `list.delete {listId}`
- `item.create {listId, itemId, fields}`
- `item.update {listId, itemId, patch}`
- `item.delete {listId, itemId}`
- `list.reorder {listId, itemIds}`

Each entry is `{opId, createdAt, op, label, attempts, sending}`. All operations set state, so they are idempotent. `item.update` carrying `checked` sends `operationIdentity: "grocery-queue:<opId>"`, stable across retries.

**D13. Coalescing.** Applied at enqueue, never into an entry with `sending: true`.
- `item.update` merges into an existing `item.update` for the same item, or into an unsent `item.create`.
- `list.update` merges into an existing `list.update`, or into an unsent `list.create`.
- `list.reorder` replaces an earlier unsent reorder for the list.
- `item.delete` drops the item's queued updates. If an unsent `item.create` exists, both are dropped and the id is removed from queued reorders.
- `list.delete` drops all queued operations for the list. If an unsent `list.create` exists, nothing is enqueued.

**D14. Replay.** Sequential and in order. It runs on reconnect, on enqueue when online, and on a 30 s timer while online with pending entries.

| Outcome | Action |
|---|---|
| 2xx | Remove the entry |
| Network error, `ServerUnreachableError`, 408, 429, 5xx | Stop, keep the entry, increment `attempts`, request a recheck. After 5 attempts on 5xx, skip with reason "server error" |
| 401 | Stop; the existing reject flow purges |
| 404 on a delete | Treat as success, silently |
| 404 on `item.update` | Skip: "<label> was removed at home" |
| 404 on `list.create`, `list.update` or `item.create` | Skip, and cascade-skip every later entry for that `listId`, as one notice: "<list label> was removed at home (N changes not applied)" |
| 404 on reorder | Skip: "Item order for <list label> could not be applied because the list changed at home" |
| 409 | Skip: "<label> could not be added (already exists in another list)" |
| Other 4xx | Skip: "<label> was rejected by the server: <message>" |

- Responses are never written to the cache.
- After the queue drains, invalidate `["grocery-lists"]` and `["grocery-list"]`.
- Skipped entries go to the store's `skipped` list. It is in-memory and shown until dismissed.

**D15. Replay before refresh.**
- `fetchJson` GETs whose path starts with `/api/grocery-lists` await `waitForQueueDrain()` when `pendingCount > 0`. If entries are still pending afterwards, they throw `ServerUnreachableError`.
- lib/use-live-sync.ts wraps every invalidation and resync in `runAfterQueueDrain(fn)`. That is synchronous when nothing is pending or no drainer is registered, so desktop is unchanged.
- The reconnect sequence is: set online, flush the outbox, `invalidateDataManagementQueries`, run the warmer.

**D16. Restore.** Tier `full`, config ready: compute `scopeKey`, hydrate the snapshot, load the queue (resetting `sending`), and re-apply every queued operation to the cache. Operations are idempotent, so this covers a close inside the save debounce.
- AppContent renders the Outlet only once `snapshotReady` is true.
- It fails open after 1500 ms, and is immediately true on other tiers.

**D17. Purge.** `purgeOfflineData()` clears the whole object store, the outbox, and the store counters. It is called at the four `queryClient.clear()` sites and in `handleRejectedBrowserToken`, fire-and-forget with a catch. A network failure never calls it. The scope key is the second line of defence against showing another server's data.

**D18. "Mark all complete" in the shop view.**
- Queue path: enqueue `checked: true` for each unchecked item, `await flush()`. If online and drained, continue to the existing pantry-review flow. Otherwise toast "Pantry review needs a connection and was skipped" and navigate to `/grocery-list`.
- Pantry-review endpoints stay online-only and unchanged.

**D19. Disabling controls.** An explicit `disabled={writesLocked}` (or a `readOnly`/`writesDisabled` prop) on every control whose handler causes a non-GET request. Reason: a page-wide `<fieldset disabled>` would also disable navigation and filters.
- `WriteLockFieldset` (a `<fieldset disabled>` with reset CSS) is used only around form bodies of edit modals, never around page regions.
- Close and Cancel buttons stay enabled.
- Drag uses the existing `dragDisabled` props.
- Keyboard shortcuts and undo/redo get explicit early returns.
- Visible styling: the runtime sets `document.documentElement.dataset.offlineLocked = "true"` while `writesLocked`. A global rule `[data-offline-locked="true"] :is(button,input,select,textarea):disabled { opacity: .55; cursor: not-allowed; }` applies it. There is no effect on desktop.
- Grocery controls on tier `full` are never disabled. On tier `readonly` they are disabled while offline.

**D20. Needs-connection routes.** Home (index), pantry, stats and settings are wrapped in `RequiresConnection`. When `isServerUnreachable()` it shows `NeedsConnectionState`: title "This page needs a connection", description "Available offline: Grocery Lists, Recipes, Meal Plan and Prep Lists." It links to those four pages, plus a "Connection settings" link to `/connect` in the browser runtime.

**D21. Photos.** `AuthenticatedImage` renders a placeholder box ("Photo unavailable offline", `role="img"`, the `alt` as `aria-label`) when `isServerUnreachable()` and `src` is a non-`data:` URL. It does not fetch. Online behaviour is unchanged. Stripped legacy base64 photos render nothing.

**D22. Server grocery errors.** A new unmocked file, `src/main/server/lib/grocery-errors.ts`, exports `GroceryNotFoundError` and `GroceryConflictError` (both extend `Error`, messages unchanged) and `groceryErrorStatus(error): 404 | 409 | 400`. Reason: route tests mock `../services.js`, so the classes must live elsewhere.
- Grocery routes return `{error}` with that status.
- The two pantry-review routes keep a hard-coded 400.

**D23. Client ids on the server.** `id` is optional on POST `/grocery-lists` and POST `/grocery-lists/:id/items`, validated by `z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/)`. Other item-body fields stay unvalidated, as today.
- Nested `items[]` take no ids; the client never sends nested items offline.
- If the id already exists, return the existing serialized entity with status 201, without creating or publishing anything and without pantry side effects. For items the entity is the whole list.
- An item id that exists under a different list is `GroceryConflictError`, status 409.
- A Prisma P2002 race triggers a refetch and returns the existing entity.

**D24. Service worker.** `public/sw.js` stays a plain file. A custom Vite plugin, used by the web build only, prepends `self.__LRB_PRECACHE__ = {buildId, urls};` to `out/web/sw.js`. The service worker falls back to `{buildId: "dev", urls: []}` and is then pass-through, as today.
- Cache name: `lrb-shell-<buildId>`.
- Install precaches every URL with `cache: "no-store"`. It rejects if a response is not ok, or if an `/assets/*` response is `text/html`.
- Activate deletes other `lrb-shell-*` caches.
- `skipWaiting`, `clients.claim` and the existing reload on `controllerchange` are kept.
- Fetch handling covers same-origin GET only. It bypasses `/api/*`, `/runtime-config.json`, `/sw.js` and all non-GET requests.
- Navigations: cached `/index.html` first, then network, then the plain-text offline response.
- Precached URLs: cache-first, then network.
- Everything else: network.

**D25. Public base URL.** A new setting `lan_public_base_url` (string, default `""`), normalized by the shared `normalizePublicBaseUrl`: https only, no credentials, path, query or hash; stored as the origin.
- It does not replace the server's own `apiUrl`. The LAN flow is unchanged and start.ts is untouched.
- LAN status gains `publicBaseUrl: string | null`.
- `runtime-config.json` returns the public URL for both `apiUrl` and `webUrl` only when the request's host matches the public hostname. The host is the first `X-Forwarded-Host` value, else `Host`, with the port stripped. Otherwise it returns today's values.
- The public origin is appended to `allowedOrigins`.
- The HTTPS setup still requires LAN access and browser access to be enabled. Gating is not relaxed.

**D26. Browser on an https page.** When `window.location.protocol === "https:"`, the runtime-config `apiUrl` is replaced by `window.location.origin`. Reason: same-origin is the only supported HTTPS topology, and this does not depend on proxy headers.

**D27. Pairing link.** When `publicBaseUrl` is set, settings show a link-type choice, "Secure (HTTPS)" (the default) or "Local network (HTTP)". The secure link is `<publicBaseUrl>/connect#api=<enc(publicBaseUrl)>&token=<enc(token)>`.

**D28. /connect form.**
- If the host field starts with `http://` or `https://`, it is parsed as a full URL. The API URL is its origin, the port field is disabled and ignored, and a path other than `/` gives the error "Enter the address without a path".
- Otherwise today's host plus port behaviour applies.
- On an https page the host field is prefilled with `window.location.origin`.
- Paste accepts full URLs without a port.

**D29. Banner texts** (ConnectionBanner, driven by the store):
- Tier `full`, offline: "Offline. Showing data from <last synced>. Grocery lists can still be edited; other changes need a connection." If `pendingCount > 0`, add "<N> grocery change(s) waiting to sync."
- Tier `readonly`, offline: "Server connection lost. Showing data from <last synced>, read-only. Offline shopping needs the HTTPS setup."
- Tier `none`: today's texts.
- Online with pending entries or replaying: "Syncing <N> grocery change(s)…" with `role="status"`.
- `<last synced>` is "today HH:MM", "yesterday HH:MM" or a locale date and time; "an earlier session" when null.

## Phases

### Phase 1: Offline foundation (store, error, hook, storage)
- status: PENDING
- depends_on: []
- model: sonnet
- review: own
- review_reason: every later phase builds on these interfaces
- goal: Add the offline store, typed error, lock hook, and injectable storage with IndexedDB and in-memory implementations.
- files (all new, under src/renderer/lib/offline/): offline-store.ts, errors.ts, use-offline.ts, storage.ts, offline-store.test.ts, storage.test.ts, use-offline.test.tsx
- steps:
  1. errors.ts: `class ServerUnreachableError extends Error` (name "ServerUnreachableError", default message "Server is unreachable") and `isServerUnreachableError(e)`.
  2. offline-store.ts, importing nothing from lib/api or lib/platform:
     - Types: `OfflineTier`, `Reachability`, `SkippedChange {label, reason}`, `OfflineState {tier, reachability, lastSyncedAt: number|null, pendingCount, replaying, skipped: SkippedChange[], snapshotReady}`.
     - Defaults: tier "none", reachability "online", null, 0, false, [], true.
     - Functions: `getOfflineState`, `subscribeOfflineState`, `initOfflineStore({tier, initialReachability})`, `detectOfflineTier({runtime, isSecureContext, hasIndexedDb, hasServiceWorker})` per D1, `setReachability`, `setLastSyncedAt`, `setPendingCount`, `setReplaying`, `setSkippedChanges`, `dismissSkippedChanges`, `setSnapshotReady`, `isServerUnreachable` (D3).
     - `registerRecheck(fn|null)` and `requestConnectionRecheck()`, debounced 1 s, a no-op with no registered function.
     - `registerQueueDrainer(fn|null)`, `waitForQueueDrain(): Promise<void>` (resolves immediately with no drainer; never rejects), and `runAfterQueueDrain(fn)` per D15.
     - `resetOfflineStoreForTests()`.
     - The state object is replaced immutably. Listeners fire only on an actual change.
  3. use-offline.ts: `useOfflineState()` via `useSyncExternalStore`; `useOfflineLock()` returning `{tier, offline, writesLocked, groceryWritesLocked, groceryQueueEnabled, lastSyncedAt, pendingCount}` per D3.
  4. storage.ts:
     - `interface OfflineStorage { get<T>(key): Promise<T|undefined>; set(key, value): Promise<void>; delete(key): Promise<void>; clear(): Promise<void> }`.
     - `createMemoryOfflineStorage()`, which clones values with `structuredClone` on set and get.
     - `createIndexedDbOfflineStorage(dbName = "local-recipe-book-offline")`: object store "kv", one transaction per call, rejecting with the IDB error.
     - `getOfflineStorage()`: a lazy singleton, IndexedDB when `globalThis.indexedDB` exists, else memory.
     - `setOfflineStorageForTests(s|null)`.
     - `computeScopeKey(url, token): Promise<string>` per D6.
- acceptance: The store defaults leave every existing test unaffected. The lock hook reflects tier and reachability. The memory storage round-trips and isolates values. `computeScopeKey` is stable, and differs when the url or the token differs.
- checks: `npx vitest run src/renderer/lib/offline`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 2: Request guard and query client options
- status: PENDING
- depends_on: [1]
- model: sonnet
- review: own
- review_reason: central write lock; touches every request
- goal: Block all API requests while the server is unreachable and make cached data stay visible offline in the browser runtime.
- files: src/renderer/lib/api.ts, src/renderer/lib/api.test.ts, src/renderer/components/providers/query-provider.tsx (plus a new query-provider.test.tsx if none exists), src/renderer/lib/preferences.tsx (only if step 5 applies)
- steps:
  1. api.ts, in the shared request path used by `fetchJson` and `fetchBinary`: before `fetch`, `if (isServerUnreachable()) throw new ServerUnreachableError()`.
  2. api.ts, for GET requests whose path starts with `/api/grocery-lists` when `getOfflineState().pendingCount > 0`: `await waitForQueueDrain()`. If `pendingCount` is still above 0, throw `ServerUnreachableError("Pending grocery changes have not synced yet")`.
  3. api.ts: wrap the `fetch` call. On a thrown non-`ApiError`, call `requestConnectionRecheck()` and rethrow the same error.
  4. api.ts: `ingestRecipe` gets the same unreachable guard before its raw fetch.
  5. Open lib/preferences.tsx. If it calls `fetchJson` without handling rejection, add a catch that ignores `ServerUnreachableError` and keeps the current behaviour for other errors. If it does not fetch, make no change.
  6. query-provider.tsx: `shouldRetryQuery` returns false for `ServerUnreachableError`. When `getPlatform().runtime === "browser"`, add `gcTime: 24 * 60 * 60 * 1000` and `networkMode: "always"` to queries and `networkMode: "always"` to mutations. Electron options stay byte-identical.
- tests added in api.test.ts:
  - With tier "full" and reachability offline: GET and POST both throw `ServerUnreachableError` and the fetch stub is not called.
  - With tier "none" and reachability offline: fetch is called.
  - A `TypeError` from fetch triggers the registered recheck and is rethrown.
  - A grocery GET waits for the drainer and throws when entries are still pending.
  - A non-grocery GET does not wait.
  - `shouldRetryQuery` returns false for `ServerUnreachableError`.
- acceptance: No request leaves when unreachable on browser tiers. Behaviour is unchanged on tier "none". Existing api tests pass.
- checks: `npx vitest run src/renderer/lib/api.test.ts src/renderer/components/providers`; `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 3: Server grocery routes (404, client ids, idempotent create)
- status: PENDING
- depends_on: []
- model: sonnet
- review: own
- review_reason: public API and data-write behaviour
- goal: Grocery routes return 404 for missing entities and accept optional client ids with idempotent create.
- files: src/main/server/lib/grocery-errors.ts (new), src/main/server/services/grocery-service.ts, src/main/server/routes/grocery-lists.ts, src/main/server/routes/grocery-lists.test.ts, src/main/server/services/grocery-service.test.ts. Parallel-safe with every renderer phase.
- steps:
  1. grocery-errors.ts per D22.
  2. Service: `getListOrThrow` throws `GroceryNotFoundError("Grocery list not found")`. The item-not-found sites in `updateGroceryItem` and `deleteGroceryItem` throw `GroceryNotFoundError("Grocery item not found")`. The reorder count mismatch throws `GroceryNotFoundError("Some grocery items were not found")`. Message texts stay unchanged.
  3. Service: add a list-existence pre-check via `getListOrThrow` at the start of `updateGroceryList`, `createGroceryItem` and `reorderGroceryItems`.
  4. Service, `createGroceryList(input)` with an optional `id`:
     - If the id is given and `findUnique` finds the list (with items), return it serialized without create or publish.
     - Otherwise pass the id to Prisma create.
     - On Prisma error code P2002, refetch by id and return the existing list.
     - The internal caller `addPantryItemToCurrentList` is unchanged.
  5. Service, `createGroceryItem(listId, input)` with an optional `id`:
     - If the item exists in the same list, return `serializeGroceryList(getListOrThrow(listId))` with no create, no publish and no pantry side effect.
     - If it exists under a different list, throw `GroceryConflictError("Grocery item id already exists in another list")`.
     - On P2002, apply the same resolution by refetch.
  6. Routes: export `clientIdSchema` per D23. Add `id: clientIdSchema.optional()` to `createGroceryListSchema`. In POST items, validate only `body.id` when present; an invalid id returns 400 `{error: "Invalid grocery item id"}`. Pass the id through.
  7. Routes: in every grocery route's catch except the two pantry-review routes, return `c.json({error: message}, groceryErrorStatus(error))`. Success statuses are unchanged; idempotent hits still return 201.
- tests added:
  - Route tests (extend the `../services.js` mock with the needed functions): PATCH list, DELETE list, POST item, PATCH item, DELETE item and reorder each return 404 when the service throws `GroceryNotFoundError`, 409 for `GroceryConflictError`, and 400 for a plain `Error`.
  - POST list with a valid id passes the id to the service. An invalid id returns 400.
  - A pantry-review route with a not-found error still returns 400.
  - Service tests (extend `prismaMock` with `groceryList.findUnique`, `groceryItem.{findUnique, create, aggregate}` as needed): an existing list id returns the existing list with no `create` call and no publish. An existing item id in the same list makes no create call. An item id in a different list throws the conflict error. `updateGroceryList` on a missing list throws not-found.
- acceptance: The tests above pass. `grocery-pantry-lifecycle.test.ts` and `error-contract.test.ts` still pass.
- checks: `npx vitest run src/main/server`; `npm run lint`; `npx tsc --noEmit -p tsconfig.node.json`
- result:

### Phase 4: Snapshot module (allowlist, strip, save, restore, purge)
- status: PENDING
- depends_on: [1]
- model: sonnet
- review: batch-1
- goal: Pure library that persists and restores the allowlisted query cache per scope.
- files (new): src/renderer/lib/offline/snapshot.ts, snapshot.test.ts. Parallel-safe with Phases 2, 3 and 6.
- steps:
  1. `isSnapshotQueryKey(key)` exactly per D7.
  2. `stripInlinePhotoData(value)` per D7. It returns a deep copy and never mutates its input.
  3. `buildSnapshotState(queryClient)`: `dehydrate` with `shouldDehydrateQuery` (success and allowlisted), then strip each query's `state.data`.
  4. `saveSnapshot(storage, scopeKey, queryClient, lastSyncedAt)`: writes `snapshot:<scopeKey>` as `{version: 1, savedAt: Date.now(), lastSyncedAt, state}`.
  5. `restoreSnapshot(storage, scopeKey, queryClient): Promise<{restored: boolean, lastSyncedAt: number|null}>`. A missing record gives `restored: false`. A wrong version deletes the record and gives `restored: false`. Otherwise hydrate.
  6. `clearAllOfflineRecords(storage)` calls `storage.clear()`.
- tests:
  - A table test of the allowlist: accepts each listed shape; rejects `["meals","upcoming",3]`, `["meals","heatmap",13]`, `["grocery-list","current"]`, `["grocery-list","temp-list-1"]`, `["pantry"]`, `["stats"]`, `["menu-export-preview"]`.
  - Strip removes a `data:` `photoUrl`, keeps an http one, and leaves the input unmutated.
  - A save and restore round trip into a fresh QueryClient using memory storage.
  - Queries in error or pending state are not saved.
  - A different `scopeKey` restores nothing.
  - A version mismatch deletes the record.
- acceptance: Tests pass.
- checks: `npx vitest run src/renderer/lib/offline/snapshot.test.ts`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 5: Shared snapshot query functions and warmer
- status: PENDING
- depends_on: [1, 4]
- model: sonnet
- review: batch-1
- goal: Give snapshot queries one shared fetch function each, used by both pages and warmer, and add the warmer.
- files:
  - New: src/renderer/lib/offline/snapshot-queries.ts, snapshot-warmer.ts, snapshot-warmer.test.ts.
  - Edited, only to move the `queryFn`: pages/grocery-list.tsx, pages/grocery-list/shop.tsx, pages/recipes.tsx, pages/recipes/detail.tsx, pages/meal-plan.tsx, pages/prep-lists.tsx, pages/prep-lists/prep.tsx, app.tsx.
- steps:
  1. For each key below, move the page's inline `queryFn` body verbatim into an exported function in snapshot-queries.ts and make the page call it. Keys, options and behaviour stay the same.
     - `fetchGroceryLists`, `fetchGroceryList(id)`
     - `fetchPreferences`
     - `fetchMealTypeProfiles`, `fetchMealSubTypes` (from app.tsx)
     - `fetchPrepLists`, `fetchPrepList(id)`
     - `fetchUnscheduledMeals`, `fetchMealsInRange(fromISO, toISO)`
     - `fetchAllRecipes` (the `["recipes","all"]` query)
     - `fetchRecipeDetail(id)`
  2. If two pages have differing `["preferences"]` `queryFn` bodies, stop and report in `result:`. Do not pick one.
  3. Export `mealsRangeKey(view, date)`, returning `["meals", view, fromISO, toISO]` using `toRangeByView` from lib/calendar.ts exactly as pages/meal-plan.tsx builds its key. Make meal-plan.tsx use it.
  4. snapshot-warmer.ts: `createSnapshotWarmer(queryClient, {delayMs = 400, now = () => new Date()})` with a single-flight `run(): Promise<void>`, implementing D10. It checks `isServerUnreachable()` before each request, catches and stops on any error, and never throws.
- tests (fetch stubbed, `delayMs` 0, fixed `now`):
  - Requests the expected meal keys: 7 weeks, 3 months, 9 days, and unscheduled.
  - Seeds `["grocery-list", id]` without overwriting an existing entry.
  - Caps recipe details at 500.
  - Stops when the store goes offline.
  - Stops on 429.
  - A second `run()` during a run does not duplicate requests.
- acceptance: All existing page tests pass unchanged. Warmer tests pass.
- checks: `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 6: Grocery operations and outbox (queue, coalesce, replay)
- status: PENDING
- depends_on: [1]
- model: sonnet
- review: own
- review_reason: subtle ordering, idempotency and data-loss logic
- goal: Persisted grocery write queue with optimistic cache application, coalescing and classified replay.
- files (new, under src/renderer/lib/offline/): grocery-ops.ts, grocery-ops.test.ts, grocery-outbox.ts, grocery-outbox.test.ts. Parallel-safe with Phases 2, 3, 4 and 5.
- steps:
  1. grocery-ops.ts:
     - Types `GroceryOp` and `QueuedGroceryOp` per D12.
     - `coalesce(queue, entry): QueuedGroceryOp[]`, pure, per D13.
     - `applyGroceryOpToCache(queryClient, op)`: updates `["grocery-lists"]` and `["grocery-list", listId]` using lib/grocery.ts helpers (`deriveGroceryList`, `upsertGroceryList`, `updateGroceryListInCollection`, `removeGroceryListFromCollection`, `sortGroceryLists`). Read their signatures first.
     - `list.create` builds `{id, name, date, favourite: false, createdAt and updatedAt as now ISO, items: []}`.
     - `item.create` appends with `sortOrder` equal to max plus 1, and is a no-op if the id is already present.
     - Updates and deletes on missing targets are no-ops.
     - Reorder orders known ids first, in the given order; the rest keep their relative order.
     - `list.delete` also removes the `["grocery-list", id]` query.
     - `toRequest(entry): {method, path, body?}` per the mapping below.
  2. Request mapping:
     - `list.create`: POST `/api/grocery-lists` `{id, name, date}`
     - `list.update`: PATCH `/api/grocery-lists/:listId` with the patch
     - `list.delete`: DELETE `/api/grocery-lists/:listId`
     - `item.create`: POST `/api/grocery-lists/:listId/items` `{id: itemId, ...fields}`
     - `item.update`: PATCH `/api/grocery-lists/:listId/items/:itemId` with the patch, plus `operationIdentity` only when the patch has `checked`
     - `item.delete`: DELETE `/api/grocery-lists/:listId/items/:itemId`
     - `list.reorder`: POST `/api/grocery-lists/:listId/reorder` `{itemIds}`
  3. grocery-outbox.ts: `createGroceryOutbox({storage, scopeKey, queryClient, execute = default using fetchJson, isOnline = () => !isServerUnreachable()})` returning:
     - `load()`: reads `queue:<scopeKey>`, resets `sending`, re-applies all operations to the cache, and sets `pendingCount`.
     - `submit(op, label)`: cancels grocery queries, applies optimistically, coalesces, persists, sets `pendingCount`, and starts a flush without awaiting it. The returned promise resolves once persisted.
     - `flush(): Promise<{drained: boolean}>`: single-flight, per D14. It sets `replaying`, persists after each entry, pushes skipped entries with `setSkippedChanges` (appending), and on drain invalidates `["grocery-lists"]` and `["grocery-list"]`.
     - `pendingCount()`, `clear()`, `dispose()`.
     - It registers itself with `registerQueueDrainer(() => flush().then(() => undefined))` and unregisters on dispose.
     - It runs a 30 s retry timer while online with pending entries.
  4. Export the `getGroceryOutbox()` / `setGroceryOutbox(outbox|null)` singleton accessors.
- tests (memory storage, fake `execute`, real QueryClient):
  - Each coalescing rule.
  - Toggles collapse to the final state with one request.
  - Text edits collapse.
  - Create then delete offline sends nothing.
  - Editing an item or list created offline merges into the create.
  - Queue and cache survive "reopen": a new outbox and new QueryClient on the same storage, then `load()`.
  - Replay order is preserved.
  - Every row of the D14 table, including the cascade-skip after a 404 on `item.create` and the silent delete 404.
  - A network error keeps the entry and stops.
  - `operationIdentity` is stable across a retry.
  - No invalidation happens before the queue drains.
- acceptance: Tests pass. No page code is changed.
- checks: `npx vitest run src/renderer/lib/offline`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 7: Offline runtime wiring
- status: PENDING
- depends_on: [2, 4, 5, 6]
- model: sonnet
- review: own
- review_reason: startup, reconnect ordering and purge paths
- goal: Connect the store, snapshot, outbox and warmer to the app lifecycle, gate reconnect refresh behind replay, and purge on connection change.
- files:
  - New: src/renderer/lib/offline/use-offline-runtime.ts, use-offline-runtime.test.tsx, purge.ts, purge.test.ts.
  - Edited: src/renderer/main.tsx, app.tsx, app.test.tsx, lib/use-live-sync.ts (and its test if present), pages/connect.tsx (three clear sites), pages/settings.tsx (one clear site), and the file containing `handleRejectedBrowserToken`.
- steps:
  1. main.tsx: before render, call `initOfflineStore({tier: detectOfflineTier({runtime: getPlatform().runtime, isSecureContext: window.isSecureContext, hasIndexedDb: "indexedDB" in window, hasServiceWorker: "serviceWorker" in navigator}), initialReachability: navigator.onLine ? "online" : "offline"})`.
  2. purge.ts: `purgeOfflineData(): Promise<void>` per D17. It runs `getOfflineStorage().clear()`, `getGroceryOutbox()?.clear()`, `setPendingCount(0)`, `setLastSyncedAt(null)` and `dismissSkippedChanges()`, and never throws. Call it with `void` next to each of the four `queryClient.clear()` calls and inside `handleRejectedBrowserToken` before the redirect.
  3. use-offline-runtime.ts: `useOfflineRuntime({config, connectionStatus, retry}): {snapshotReady}`.
     - Tier "none": return `{snapshotReady: true}` and do nothing else.
     - Both browser tiers: map status to reachability per D2; `registerRecheck(retry)`; mirror `writesLocked` to `document.documentElement.dataset.offlineLocked`, removing the attribute when false; subscribe to the query cache and call `setLastSyncedAt(Date.now())` on a successful fetch of an allowlisted key while online.
     - Tier "full" with config ready, keyed on url and token: `setSnapshotReady(false)`; compute `scopeKey`; `restoreSnapshot` and set `lastSyncedAt` from it; create the outbox, `setGroceryOutbox`, `load()`; `setSnapshotReady(true)`, with a 1500 ms fail-open timer.
     - Tier "full": schedule saves per D8.
     - Tier "full", on the offline-to-online transition and on first online after restore: `await outbox.flush()`, then `invalidateDataManagementQueries(queryClient)`, then run the warmer. Also run the warmer every 30 min while visible.
     - Cleanup disposes the outbox, timers and subscriptions.
     - Read the token field name from the config type in lib/config.ts.
  4. app.tsx, AppContent: call the hook with the existing `useServerConnection` result. Render `<Outlet/>` only when `snapshotReady`; before that render nothing inside AppShell.
  5. use-live-sync.ts: wrap each invalidation and each `resyncAfterInterruption` call in `runAfterQueueDrain(() => …)`.
  6. app.test.tsx: mock `@/lib/offline/use-offline-runtime` to return `{snapshotReady: true}` and keep the existing assertions.
- tests (memory storage via `setOfflineStorageForTests`, tier forced "full"):
  - Restore hydrates before `snapshotReady`.
  - On reconnect, the flush runs before the invalidation: spy order.
  - A purge empties storage and resets counters.
  - A network failure (status `disconnected`) does not clear storage.
  - A scope change (different token) does not restore the old snapshot.
  - Tier "none" does nothing.
  - `runAfterQueueDrain` is synchronous with nothing pending.
- acceptance: The tests above pass. The desktop path is unchanged (tier "none" early return). The full test suite is green.
- checks: `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 8: Needs-connection routes, photo placeholder, locked styling
- status: PENDING
- depends_on: [1, 2]
- model: sonnet
- review: batch-2
- goal: Shared offline UI pieces: needs-connection state and route wrapper, write-lock fieldset, image placeholder, and disabled styling.
- files:
  - New, under src/renderer/components/offline/: NeedsConnectionState.tsx (plus CSS module), RequiresConnection.tsx, WriteLockFieldset.tsx (plus CSS module), and tests.
  - Edited: src/renderer/router.tsx, components/ui/AuthenticatedImage.tsx (plus a test), and the global stylesheet imported by main.tsx.
  - Parallel-safe with Phases 3 to 7. No shared files.
- steps:
  1. NeedsConnectionState: props `{variant: "needs-connection" | "no-snapshot", title?, description?}`, with texts per D20 and D9. It renders links to `/grocery-list`, `/recipes`, `/meal-plan`, `/prep-lists`, and a `/connect` link only when `getPlatform().runtime === "browser"`. Style it like `RouteErrorState`.
  2. RequiresConnection: `isServerUnreachable` via `useOfflineLock().offline` shows NeedsConnectionState; otherwise it renders its children.
  3. router.tsx: wrap the index (home), pantry, stats and settings elements with `<RequiresConnection>`, inside `withRouteFallback`.
  4. WriteLockFieldset: `<fieldset disabled={locked}>` with CSS `border:0; margin:0; padding:0; min-inline-size:0`. Props: `locked`, `children`, `className?`.
  5. AuthenticatedImage per D21.
  6. Add the global CSS rule from D19.
- tests:
  - RequiresConnection renders children online and the message offline (tier "readonly", offline).
  - AuthenticatedImage offline renders the placeholder and does not call `fetchBlob`. Online is unchanged.
  - WriteLockFieldset disables a nested button.
- acceptance: With the store offline, the four routes show the message; the snapshot routes are unaffected.
- checks: `npx vitest run src/renderer/components/offline src/renderer/components/ui`; `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 9: Grocery list page on the outbox
- status: PENDING
- depends_on: [3, 5, 6, 7, 8]
- model: sonnet
- review: own
- review_reason: main user-facing offline write path
- goal: Grocery list page writes go through the outbox on tier "full", and grocery controls are disabled on tier "readonly" while offline.
- files: src/renderer/pages/grocery-list.tsx, components/grocery-list/{ListEditor, ItemRow, ListsSidebar, QuickReference, NewListModal}.tsx and their tests, plus a new pages/grocery-list.offline.test.tsx. Parallel-safe with Phases 10, 12, 13 and 14.
- steps:
  1. In the page: `const outbox = useOfflineLock().groceryQueueEnabled ? getGroceryOutbox() : null` and `const {groceryWritesLocked, offline} = useOfflineLock()`.
  2. At the top of each handler, when `outbox` is set, submit the matching operation and return. Leave the existing code below unchanged for the direct path.
     - `patchList`: `list.update`
     - `patchItem`: `item.update`
     - `onCreateItem`: `item.create` with `itemId = createUuid()` and the same default fields as today's request body
     - `onDeleteItem`: `item.delete`
     - `onDeleteList`: `list.delete`, plus the existing `setSelectedId` logic
     - `onReorder`: `list.reorder`
     - NewListModal `onCreate`: `list.create` with `listId = createUuid()`, then `setSelectedId(listId)`
     - Labels: the item name or list name at the time of the action.
  3. Query: `refetchInterval` is `false` while `pendingCount > 0`, else unchanged.
  4. If `offline` and the lists query has no data, render `<NeedsConnectionState variant="no-snapshot"/>`.
  5. Add `readOnly?: boolean` to ListEditor, ItemRow, ListsSidebar and QuickReference. When true, every write control from Digest 3 is disabled, and drag and move handlers are no-ops: name input, change date, delete list, add-item input and button, checkbox, all field inputs, move up and down, remove, drag, favourite star. Pass `readOnly={groceryWritesLocked}`. Disable the page's "+ New List" button the same way.
- tests:
  - With the tier forced "full" and a fake outbox, each handler submits the expected operation and no fetch is made.
  - With tier "readonly" and offline, controls are disabled and no fetch is made.
  - With tier "none", the existing behaviour (the direct fetch) is unchanged.
  - Component tests for the `readOnly` prop on ItemRow and ListEditor.
- acceptance: The tests above pass. Existing grocery tests pass.
- checks: `npx vitest run src/renderer/pages src/renderer/components/grocery-list`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 10: Shop view on the outbox
- status: PENDING
- depends_on: [5, 6, 7, 8]
- model: sonnet
- review: batch-2
- goal: Shop view check-off works offline on tier "full" and is disabled on tier "readonly" while offline.
- files: src/renderer/pages/grocery-list/shop.tsx, a new shop.offline.test.tsx
- steps:
  1. `toggleItem`: when the outbox is active, submit `item.update {checked}` and return. Otherwise use the existing path.
  2. `markAllComplete` per D18. On the queue path, do not call pantry-review unless online and drained.
  3. Disable item toggles and "Mark all complete" when `groceryWritesLocked`.
  4. If `offline` and there is no list data, render `NeedsConnectionState` `no-snapshot` instead of "Loading shopping view...".
  5. Guard the preferences side effect so that missing preferences data does not throw.
- tests:
  - A toggle with a fake outbox submits the operation.
  - Mark-all offline enqueues one update per unchecked item, makes no pantry-review request, and navigates.
  - Readonly offline: controls are disabled.
  - Tier "none": unchanged.
- acceptance: Tests pass.
- checks: `npx vitest run src/renderer/pages/grocery-list`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 11: Banner, last synced and skipped-changes notice
- status: PENDING
- depends_on: [7]
- model: sonnet
- review: batch-2
- goal: Show offline state, tier-specific text, last-synced time, pending count and the replay notice.
- files: src/renderer/components/layout/connection-banner.tsx (plus CSS and test), new components/offline/ReplayNotice.tsx (plus CSS and test), new lib/offline/format-last-synced.ts (plus test), app.tsx, app.test.tsx
- steps:
  1. `formatLastSynced(ts: number|null, now: Date): string` per D29.
  2. ConnectionBanner reads `useOfflineState()` internally and renders the D29 texts. For tier "none" the output is identical to today. The "Retry now" button is kept.
  3. ReplayNotice: when `skipped.length > 0`, render a `role="status"` panel titled "Some offline changes were not applied". List the first five entries as "label: reason", or the reason alone when it already contains the label, then "and N more". A "Dismiss" button calls `dismissSkippedChanges()`.
  4. app.tsx: render `<ReplayNotice/>` directly under `<ConnectionBanner/>`.
- tests:
  - Banner text for each tier and state.
  - Tier "none" snapshot-equal to the current strings.
  - Notice list and dismiss.
  - Formatter cases.
- acceptance: Tests pass.
- checks: `npx vitest run src/renderer/components/layout src/renderer/components/offline src/renderer/lib/offline`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 12: Recipes offline (read states and write lock)
- status: PENDING
- depends_on: [5, 8]
- model: sonnet
- review: batch-3
- goal: Recipes list and detail read from the snapshot offline, and every recipe write control is disabled.
- files: src/renderer/pages/recipes.tsx, pages/recipes/detail.tsx, recipe components (RecipeCard, RecipeDetail, RecipeMadeHistoryModal, AddRecipeModal, DerivedRecipesModal, IngestModal, RecipeDeleteDialog; locate them) and tests. Parallel-safe with Phases 9, 10, 13 and 14.
- steps:
  1. recipes.tsx:
     - Disable when `writesLocked`: Import from URL, Import JSON (input disabled, label `aria-disabled` and dimmed), Add Recipe.
     - Export is disabled when `offline`.
     - The load-error and rate-limit UI shows only when not offline and there is no data.
     - Apply the D9 fallback to `["recipes","all"]` with the note.
     - If offline with no data at all, show NeedsConnectionState `no-snapshot`.
  2. RecipeCard: add `actionsDisabled?: boolean`, disabling the favourite, edit and delete buttons. Pass `writesLocked`.
  3. detail.tsx: if offline with no recipe data, show NeedsConnectionState `no-snapshot`. Missing iterations or made-history data offline render as empty lists with no error UI.
  4. RecipeDetail: favourite, Edit, Duplicate and Delete are disabled when `writesLocked`.
  5. RecipeMadeHistoryModal: add `readOnly?: boolean`, disabling the add, edit, delete and photo controls. Pass `writesLocked`.
  6. In AddRecipeModal, DerivedRecipesModal, IngestModal and RecipeDeleteDialog, add `disabled={writesLocked}` to the submit or confirm button via `useOfflineLock()`. Cancel and Close stay enabled.
- tests:
  - recipes page offline (tier "readonly", offline, cache seeded): the list is visible and Add and Import are disabled.
  - The unfiltered fallback note appears when only `["recipes","all"]` is cached.
  - `RecipeCard` with `actionsDisabled`.
  - Detail page with no snapshot.
- acceptance: Tests pass. Online behaviour is unchanged.
- checks: `npx vitest run src/renderer/pages/recipes.tsx src/renderer/pages/recipes src/renderer/components`; `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 13: Meal plan offline (read states and write lock)
- status: PENDING
- depends_on: [5, 8]
- model: sonnet
- review: batch-3
- goal: Meal plan shows snapshot ranges offline, and every meal write path is disabled.
- files: src/renderer/pages/meal-plan.tsx, components/meal-plan/* (WeekView, DayView, MonthView, MealBankSidecar, EditModal, SlotManagerModal, DuplicateMealModal, DeleteConfirmationModal, DropIntentPopover, RecipeSearchModal, TrashDropZone, use-meal-undo-redo.ts) and tests
- steps:
  1. meal-plan.tsx:
     - `writesLocked` disables Add Meal, Undo and Redo.
     - The Ctrl/Cmd+Z/Y keydown handler returns early when locked.
     - Pass `dragDisabled={writesLocked}` where `false` is passed today.
     - Each mutation handler (locate the handlers that call `fetchJson` with a non-GET method) starts with `if (isServerUnreachable()) return;`.
  2. use-meal-undo-redo.ts: add a `locked` argument. When locked, `canUndo` and `canRedo` are false and undo and redo are no-ops.
  3. WeekView, DayView, MonthView, MealBankSidecar and TrashDropZone: add `writesDisabled?: boolean`, disabling every raw button that adds, moves, edits, duplicates, removes or schedules. Drag and drop is covered by `dragDisabled`. Opening a meal to view it stays enabled.
  4. EditModal: add `readOnly?: boolean`. Wrap the form body in `WriteLockFieldset`. Disable Save, Delete, unlink recipe and photo attach. Close stays enabled.
  5. SlotManagerModal, DuplicateMealModal, DeleteConfirmationModal, DropIntentPopover, RecipeSearchModal (when used to assign) and the conflict dialog: the confirm or submit button is disabled when `writesLocked`, via the hook.
  6. Offline range with no data per D9, checking `isPlaceholderData`.
- tests:
  - The undo hook when locked.
  - EditModal with `readOnly` (Save disabled, Close enabled).
  - WeekView with `writesDisabled`.
  - Page offline with a seeded range visible and Add Meal disabled.
  - Page offline with an unseeded range shows the message.
- acceptance: Tests pass. Online behaviour is unchanged.
- checks: `npx vitest run src/renderer/pages/meal-plan.tsx src/renderer/components/meal-plan`; `npm run test`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 14: Prep lists offline (read states and write lock)
- status: PENDING
- depends_on: [5, 8]
- model: sonnet
- review: batch-3
- goal: Prep lists and the prep view are readable offline with all writes disabled, including check-off.
- files: src/renderer/pages/prep-lists.tsx, pages/prep-lists/prep.tsx, tests
- steps:
  1. prep-lists.tsx: disable every write control when `writesLocked`: new list, name input, favourite, rename, notes textarea, add, move and remove items, item field inputs, generator, delete, and the delete-dialog confirm. Selection and navigation stay enabled. If offline with no data, show NeedsConnectionState `no-snapshot`.
  2. prep.tsx: item toggles and "Mark all complete" are disabled when `writesLocked`. If offline with no data, show NeedsConnectionState `no-snapshot`.
- tests:
  - Offline with a seeded cache: the list is visible and controls are disabled.
  - Prep view toggles are disabled and no fetch is made.
  - Online is unchanged.
- acceptance: Tests pass.
- checks: `npx vitest run src/renderer/pages/prep-lists.tsx src/renderer/pages/prep-lists`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 15: Service worker app shell and precache build plugin
- status: PENDING
- depends_on: []
- model: sonnet
- review: own
- review_reason: caching mistakes can strand clients on a broken shell
- goal: The installed PWA launches offline from a precached shell on the web build.
- files: public/sw.js, vite.web.config.mts, new vite-plugins/sw-precache.mts with a test, the web manifest source file (locate `manifest.webmanifest`), src/renderer/lib/platform/browser.ts with its test, src/renderer/lib/connection.ts, tsconfig.node.json (only if needed to include the plugin). Parallel-safe with Phases 1 to 14, except that Phase 17 also edits browser.ts and runs after this phase.
- steps:
  1. Plugin: a pure `buildPrecacheManifest(files: {url: string, content?: Buffer}[]): {buildId, urls}`.
     - Includes `/index.html`, everything under `/assets/` except `*.map`, `/manifest.webmanifest`, `/favicon.ico` and `/icons/*`.
     - Excludes `/sw.js` and `/runtime-config.json`.
     - `buildId` is the first 12 hex characters of the SHA-256 of the sorted urls plus the index.html content.
     - A Vite plugin `swPrecachePlugin()` with a `closeBundle` hook walks `out/web` and prepends `self.__LRB_PRECACHE__ = <json>;\n` to `out/web/sw.js`.
     - Register it only in vite.web.config.mts.
  2. sw.js per D24. The install step must not fail when `urls` is empty.
  3. Manifest: add `"id": "/"` and `"scope": "/"`.
  4. browser.ts, `getBrowserRuntimeConfig`: abort the fetch after 3000 ms. Failure returns null, as today.
  5. connection.ts: if the health fetch has no abort or timeout, add a 5000 ms abort only when `getPlatform().runtime === "browser"`. If one already exists, make no change.
  6. Verify by test that `resolveBrowserServerConfig` returns the saved connection when the runtime-config fetch rejects.
- tests:
  - `buildPrecacheManifest` includes, excludes, and has a stable `buildId`.
  - The browser.ts timeout and saved-connection case.
  - The existing lib/service-worker.test.ts still passes.
  - sw.js itself is verified by build inspection and the manual checklist.
- acceptance: After `npm run build:web`, `out/web/sw.js` starts with `self.__LRB_PRECACHE__` listing index.html and the hashed assets. The dev service worker stays pass-through.
- checks: `npx vitest run vite-plugins src/renderer/lib/platform src/renderer/lib/service-worker.test.ts`; `npm run build:web`, then inspect the first line of `out/web/sw.js`; `npm run lint`; `npx tsc --noEmit -p tsconfig.node.json`
- result:

### Phase 16: Public base URL setting (shared and main process)
- status: PENDING
- depends_on: []
- model: sonnet
- review: batch-4
- goal: Add `lan_public_base_url` and expose it through LAN status, runtime-config and CORS.
- files: new src/shared/config/public-base-url.ts with a test in src/shared/config/__tests__, src/shared/config/settings.ts, src/main/index.ts, src/main/server/lib/lan.ts, src/main/server/static-web.ts, src/main/ipc/index.ts, the renderer platform type for LAN status (locate), tests next to lan.ts and static-web.ts if present, else new. Parallel-safe with all renderer offline phases.
- steps:
  1. `normalizePublicBaseUrl(input): {ok: true, value: string} | {ok: false, error: string}` per D25. An empty string is ok.
  2. settings.ts: add the key to `AppSettingKeySchema`, the defaults (`""`) and `APP_SETTING_TYPES` (string). If per-key validators exist, add one using the helper.
  3. main/index.ts: an `ensureSetting` call alongside the other `lan_*` keys.
  4. lan.ts: read the setting, expose `publicBaseUrl` (null when empty or invalid), and append it to `allowedOrigins` when set.
  5. static-web.ts: the runtime-config response per D25, with host matching as specified.
  6. IPC `lan:getStatus`: add `publicBaseUrl`. Update the renderer type. `lan:pairing-code` is unchanged.
- tests:
  - Normalizer: accepts `https://a.ts.net`, strips a trailing slash, and rejects http, a path, a query and credentials.
  - Runtime-config returns public URLs for a matching `X-Forwarded-Host` or `Host`, and LAN URLs otherwise.
  - Settings default.
- acceptance: With the setting empty, all outputs are identical to today.
- checks: `npx vitest run src/shared src/main`; `npm run lint`; `npx tsc --noEmit -p tsconfig.node.json`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 17: Settings UI, pairing link, /connect form, https same-origin
- status: PENDING
- depends_on: [7, 15, 16]
- model: sonnet
- review: batch-4
- goal: Users can set the public HTTPS address, pair via an HTTPS link or QR, and connect manually with a full URL.
- files: src/renderer/pages/settings.tsx, components/settings/categories/NetworkSettings.tsx, components/settings/LanQrCodeModal.tsx, pages/connect.tsx, lib/platform/browser.ts, new lib/pairing-link.ts with a test (or extend the helper covered by settings-pairing.test.ts if one exists), connect.qa.test.tsx, browser.test.ts
- steps:
  1. settings.tsx:
     - `lanPublicBaseUrlDraft` state, loaded from settings.
     - `handleSaveLanSettings` validates with `normalizePublicBaseUrl`. On an error it shows the message inline and aborts the save. It always writes the key, including `""`.
     - The restart and refresh flow is unchanged.
  2. NetworkSettings:
     - An input "Public HTTPS address (optional)", placeholder `https://my-pc.example.ts.net`, with help text: "Full https address of a proxy that serves this app and its /api on one address. Required for offline shopping. See the Tailscale HTTPS setup guide."
     - A static note: "Offline shopping (editing grocery lists without a connection) only works over the HTTPS setup. Over plain LAN HTTP the app is read-only when the server is unreachable."
     - When `lanStatus.publicBaseUrl` is set, a link-type choice per D27.
  3. `buildPairingLink({webUrl, apiUrl, token})`, used for both link types. The LAN output string is identical to today's. `canShowLanQrCode` is unchanged for LAN. For the secure link it requires the same conditions plus `publicBaseUrl`.
  4. LanQrCodeModal: the eyebrow is "Secure Access" when the link is https, else "LAN Access".
  5. connect.tsx per D28. Change `composeApiUrl`, `parseApiUrlParts` (https default with no port; return the full origin as host and an empty port), the paste handler, the `handleConnect` validation, and the prefill on https pages.
  6. browser.ts per D26, in the runtime-config resolution.
- tests:
  - `buildPairingLink` for LAN (exact current format) and secure.
  - connect: a full https URL connects with `apiUrl` equal to the origin and `verifyConnection` is called with it. A URL with a path gives an error. Host plus port behaviour is unchanged. Pasting `https://x.ts.net` works.
  - browser.ts: on an https location the `apiUrl` is the origin; an http location is unchanged.
- acceptance: Tests pass. Existing pairing tests pass unchanged.
- checks: `npx vitest run src/renderer/pages src/renderer/lib/platform src/renderer/lib/pairing-link.test.ts`; `npm run lint`; `npx tsc --noEmit -p tsconfig.web.json`
- result:

### Phase 18: Documentation
- status: PENDING
- depends_on: [3, 7, 15, 16, 17]
- model: sonnet
- review: batch-4
- goal: Tailscale HTTPS guide plus updates to existing docs.
- files: docs/tailscale-https-setup.md (new), docs/lan-browser-access.md, docs/architecture.md, docs/local-recipe-book-config.md, docs/STRUCTURE.md, .github/copilot-instructions.md, docs/developer-guide.md
- steps:
  1. The new guide. It assumes Tailscale is installed and both devices are on the tailnet. Sections:
     - What it gives you: tiers table.
     - Prerequisites: LAN access and browser access enabled, MagicDNS and HTTPS certificates enabled.
     - Proxy setup: `/` to `http://127.0.0.1:4173`, `/api` to the API on port 3001 with the `/api` prefix preserved. State that `tailscale serve --set-path` strips the mount path by default, so the upstream must be `http://127.0.0.1:3001/api`. Mark this as "verify on your device". Include a Caddy fallback example.
     - App setting: Public HTTPS address.
     - Pairing with the HTTPS link or QR, then installing the PWA.
     - Live updates (SSE) through the proxy: no buffering; 25 s heartbeat.
     - Security warnings: never use Funnel or public exposure. The 4-digit pairing code is for a trusted network only; prefer the link or QR. The rate limiter keys on `X-Forwarded-For`, so the proxy must set it, otherwise all clients share one bucket.
     - Existing LAN-paired devices must re-pair on the https address.
     - Verification checklist: the manual list from Phase 19.
     - Troubleshooting.
  2. lan-browser-access.md: section 5, add a `lan_public_base_url` row. Section 7, add offline and HTTPS troubleshooting. Section 9, link the guide. Add a short "Offline behaviour" subsection (tiers, snapshot contents, write lock) as the single source of truth.
  3. architecture.md: section 3 notes the offline tiers. Section 11 is rewritten to match the real behaviour: the store, the request guard, the outbox, and replay-before-refresh.
  4. local-recipe-book-config.md: the new setting.
  5. STRUCTURE.md map row, plus a copilot-instructions Documentation Map link.
  6. developer-guide.md: the service-worker precache plugin in the web build, and the type-check commands if confirmed working.
- acceptance: All listed docs are updated. There is no duplicated topic: the other docs link to the guide.
- checks: `npx prettier --check docs .github/copilot-instructions.md`; `npm run lint`
- result:

### Phase 19: Integration verification and manual device checklist
- status: PENDING
- depends_on: [9, 10, 11, 12, 13, 14, 15, 17, 18]
- model: sonnet
- review: own
- review_reason: final gate across all acceptance criteria
- goal: Prove the end-to-end offline flow in tests, run every check, and hand the manual device checks to the user.
- files: new src/renderer/lib/offline/offline-flow.integration.test.ts. Fixes are limited to defects found.
- steps:
  1. Integration test with memory storage, a real QueryClient and stubbed fetch:
     - Seed and save a snapshot, go offline, then submit a create-list, a create-item in that list, a toggle, an edit and a delete.
     - Simulate reopen: a new QueryClient, restore, and outbox load. Assert that the cache shows the offline edits.
     - Go online with one 404 response. Assert the request order, that no grocery GET happens before the last queued request, the skipped notice content, and that the queue is empty.
     - Assert that restore under a different token is empty.
     - Assert that storage is intact after a network failure.
  2. Run the full checks.
  3. Verify `out/web/sw.js` manifest injection and that `out/web/index.html` is listed.
  4. Record in `result:` the manual checklist as "pending user". Do not attempt it.
- manual checklist, in the guide and repeated in `result:`:
  - (a) Tailscale routing: `https://<host>/api/health` returns ok, and live updates arrive.
  - (b) The HTTPS QR pairs a phone.
  - (c) The installed PWA opens in airplane mode showing grocery, recipes, meal plan and prep, with last synced.
  - (d) Offline grocery check, add, edit, delete and list create, rename, delete survive a close and reopen.
  - (e) Reconnect applies the changes once, and the notice lists an item deleted at home.
  - (f) Non-grocery controls are disabled offline.
  - (g) Home, pantry, stats and settings show needs-connection.
  - (h) Plain-HTTP LAN client: read-only with the HTTPS message.
  - (i) Desktop local and desktop remote unchanged.
  - (j) Plain-HTTP 4-digit pairing still works.
- acceptance: All automated checks are green. The checklist is delivered.
- checks: `npm run test`; `npm run lint`; `npm run build`; `npx tsc --noEmit -p tsconfig.web.json`; `npx tsc --noEmit -p tsconfig.node.json`
- result:

## Decisions and deviations
(empty)

## Risks and open questions
- **Tailscale path handling is unverified.** Whether `tailscale serve --set-path /api` strips the prefix is not confirmed. The guide gives the `…:3001/api` upstream and a Caddy fallback; manual check (a) settles it.
- **`useServerConnection` internals were not inspected.** If it does not poll while connected, offline detection relies on the recheck triggered by a failed request (D4). If its health fetch has no timeout, Phase 15 step 5 adds one for the browser only.
- **Warm time on large libraries.** Recipe detail warming is one request per recipe at 400 ms, about 3.5 minutes for 500 recipes on first sync. A user who goes offline before it finishes sees "Not available offline yet" on unwarmed recipes.
- **Filter variants offline.** Offline recipes fall back to the unfiltered list when the filtered key is not cached (D9).
- **Skipped notice is in-memory.** A reload before dismissing loses it.
- **Disconnect discards pending edits silently.** User-initiated disconnect or server change purges queued grocery edits without confirmation (D17).
- **Online refetch can briefly overwrite optimistic state.** On tier "full", a non-grocery-triggered refetch racing a pending queue is prevented for grocery GETs by D15. SSE-driven invalidations are also gated.
- **Service-worker update reloads the page.** `skipWaiting` plus the existing reload-on-controllerchange can reload mid-edit. Queued edits survive; unsaved text in a non-grocery form does not, as today.
- **Legacy base64 photos show nothing offline.** They are stripped, so no placeholder appears for them (D21).
- **Type-check commands are unconfirmed.** See Conventions.
- **Validation left as is.** POST item body fields other than `id` stay unvalidated (D23) to avoid an unapproved behaviour change.
- **HTTPS setup still needs LAN access enabled.** A loopback-only mode is a possible follow-up (D25).

## Summary

**Phase order:** 1 → 2 → (4, 6) → 5 → 7 → 8 → (9, 10, 12, 13, 14) → 11 → 17 → 18 → 19. Phases 3, 15 and 16 can run at any time before the phases that depend on them.

**Parallel groups (disjoint files):**
- Phases 3, 15 and 16 run alongside everything from the start.
- Phases 4 and 6 run together after 1, alongside 2.
- Phase 8 runs alongside 4 to 7, after 2.
- Phases 9, 10, 12, 13 and 14 run together after 5 and 8. Phases 9 and 10 also need 7.
- Phases 11 and 17 both follow 7 and are disjoint, except that 11 edits app.tsx and 17 edits settings.tsx and connect.tsx, which 7 touched earlier. Both may run in parallel with the page phases.
- Sequential by shared files: app.tsx (5 → 7 → 11), api.ts (2 → 7), browser.ts (15 → 17), pages (5 → page phases), settings.tsx and connect.tsx (7 → 17).

**Main risks:** unverified Tailscale path routing, offline-detection latency in `useServerConnection`, first-sync warm time for recipe details, and silent loss of queued edits on user-initiated disconnect.

No NEEDS: the remaining unknowns are handled by explicit conditional steps inside the phases (Phase 2 step 5, Phase 5 step 2, Phase 15 step 5).
## Run log
### 1. Implementer started (2026-11-12)
Resume of a Codex run that hit its usage limit (~79 files already modified). Harness: Claude worker, dispatch ctx_dcc2c6b1e5c7, run run_40fdd2137272. Worker told to audit all 19 phases first, then finish.

### 2. Implementer report (2026-11-12)
STATUS: done (manual device checklist pending user). Phases 1-12, 14-16 already done by Codex run; 13 code-complete, worker added locked-undo + EditModal readOnly tests; worker did 17, 18, 19 and fixed LanStatus typing. CHECKS: npm test pass (166 files/1116 tests), lint pass, build pass (sw.js precache OK); tsc reports pre-existing errors in unrelated files; prettier docs baseline already failing. OPEN: manual checklist (a)-(j) in docs/tailscale-https-setup.md; WeekView/page-level meal-plan offline tests missing; extra store fields (ownership, queueReady) vs plan. Nothing committed.

### 3. Review round 1 (2026-11-12)
Reviewer: Claude phase-verifier subagent. Verdict: PARTIAL (tests 1116 pass, lint clean; security checks held).
Findings: F1 major grocery-outbox.ts: D14 5xx-after-5-attempts skip missing, blocks queue. F2 major app.tsx: meal-types/sub-types mount prefetch deleted for desktop. F3 major use-offline-runtime.ts: restore >1500ms never sets queueReady. F4 minor grocery-list.tsx: desktop error-wrapper change + double toast on full tier. F5 minor ownership/canSubmit blocks editing when Web Locks unsupported (conflicts D19). F6 minor grocery-service updateGroceryItem transaction rewrite out of scope. F7 minor WeekView/page-level offline tests missing. F8 minor sw.js cache name differs from D24.
Dropped: slow-restore delay on all GETs (acceptable), CRLF/whitespace churn, unread-phase caveats.

### 4. Fixes chosen and sent (2026-11-13)
User chose F1-F5 + F7. Skipped: F6 (service transaction rewrite), F8 (sw cache name). Sent to dispatch ctx_dcc2c6b1e5c7 (follow-up ctx_23460362dc0c).

### 5. Fixes result (2026-11-13)
F1-F5, F7 applied. Checks: lint pass; test pass 168 files/1121 tests (one flaky unrelated whats-new test passed on rerun); build pass. Deviation: F5 fixed in ownership.ts (missing Web Locks => 'owned'), consumers unchanged. Not applied: F6, F8. Nothing committed.

### 6. Final summary (2026-11-13)
All 19 phases implemented (1-12, 14-16 by prior Codex run; 13, 17-19 plus fixes by Claude worker). One review round; F1-F5, F7 applied, F6/F8 skipped. Final checks: lint, test (1121), build pass; tsc has pre-existing errors in unrelated files. Open: manual device checklist (a)-(j) in docs/tailscale-https-setup.md; F6 and F8 deviations. Implementer model: Claude worker (exact model not reported). Nothing committed.

<!-- run-log-end -->

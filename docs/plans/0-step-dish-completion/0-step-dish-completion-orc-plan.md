---
name: 0-step-dish-completion
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/medium
implementer: antigravity gemini-4-neon
dispatch: ctx_894abcb7ec34
created: 2026-11-24
phases: 5/5
size: L
files: 25
plan_time: 5m24s
plan_usage: +3% session
impl_time: 50m58s
impl_usage: +26% session, +6% weekly
models: [antigravity/gemini-4-neon, antigravity/flash, claude/sonnet]
---
# Plan: 0-step-dish-completion

## Plan (approved)

### Summary
A live meal-event dish with zero steps becomes one implicit, checkable task (`0/1` → `1/1`) backed by a new nullable `MealEventDish.doneAt` column. Shared graph logic (dish state, arrow satisfaction, event progress, task list), the service/API, the Canvas card, phone `DishSheet`, `EventNowList`, and calendar summaries all read it. No `VISION.md` or `STRATEGY.md` exists at the repo root (checked), so there is no alignment statement to make.

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|----|------|-------|-------|---------------|--------|------|
| P1 | Shared types, zod schema, graph logic (+ tests, test fixtures `doneAt: null`) | 10 | 7 | no | medium | L |
| P2 | DB column, bootstrap, service (dish check, step-transition resets) + service tests | 4 | 6 | yes | medium | M |
| P3 | Client API + "Mark done" row in Canvas card / phone sheet, More menu, overlay wiring and progress copy | 10 | 9 | no | medium | L |
| P4 | List view (`EventNowList`) dish tasks, "No tasks yet" | 3 | 6 | no | medium | M |
| P5 | Calendar summary copy ("tasks") | 3 | 3 | yes | low | S |

Size L · 5 phases · 25 files · 2 parallel_safe · longest chain P1 → P3 → P4 · risk medium (persisted schema change via runtime bootstrap; completion semantics are shared by arrows, lock state, progress and list, so a wrong rule shows up on every surface).

### Design decisions

1. **Persist the dish-level check as `MealEventDish.doneAt DateTime?`** (not a hidden step, not a client-only flag). Reason: the scope forbids a literal step, the check must survive reloads, sync to the phone/LAN view, and drive server-computed calendar summaries (`listEventsInRange`).
2. **Schema change goes in three places**: `prisma/schema.prisma`, the `CREATE TABLE` for `MealEventDish` in `src/main/server/lib/schema.ts`, and an `ensureMissingColumns("MealEventDish", { doneAt: ... })` entry in the same file (existing DBs). There is no `prisma/migrations` folder; this project bootstraps SQLite at runtime (verified: `schema.ts` holds `CREATE TABLE IF NOT EXISTS` and `ensureMissingColumns`). Existing rows get `NULL` = unchecked, so there is no backfill (matches scope).
3. **"Implicit task" rule lives only in `src/shared/meal-event-graph.ts`**: a dish with `mealId !== null` and no items counts `totalCount = 1`, `doneCount = dish.doneAt !== null ? 1 : 0`. Reason: `getDishStates`, `getEventProgress`, `isArrowSatisfied` and `deriveTaskList` are the single source of truth for Canvas, list, arrows and (server-side) calendar summaries. "Live" here is `mealId !== null`, exactly what the current functions use; detached dishes stay excluded.
4. **Arrow semantics**: a whole-dish arrow from a 0-step source is satisfied only when `source.doneAt !== null`. Anchored arrows are unchanged (a dangling anchor still counts as satisfied; a 0-step dish cannot have an anchor because deleting a step already nulls `sourceItemId`). Incoming-arrow locking needs no change beyond (3); a 0-step dish locks, shows `Waiting on …`, and goes to `Later` exactly like a stepped dish.
5. **Step-count transitions are enforced on the server, in the same transaction as the step change**:
   - `addItem` clears `dish.doneAt` when it is non-null (switch to step-derived `0/1`; later deleting the step does not resurrect the check).
   - `deleteItem` needs no code: a stepped dish always has `doneAt = null` (decision above), so deleting its last step leaves a `0/1` dish.
   - `resetDishChecklist` also sets `doneAt = null` (it replaces all steps and may end at 0 steps).
6. **Setting the dish check**: extend `UpdateMealEventDishSchema` with `done: z.boolean().optional()` and reuse the existing `PATCH /meal-events/:id/dishes/:dishId` route (no new route, no `ApiPaths` change). Service rules: `done: true` stamps `doneAt = now` only if currently null (idempotent, like `updateItem`); `done: false` clears; `done: true` on a dish that has steps, or on an orphaned dish (`mealId === null`), throws `MealEventConflictError` (409). Reason: a stepped dish's completion is derived; letting it be stamped directly would corrupt decision 5.
7. **Task list model**: `TaskEntry` and `DoneTaskEntry` gain `kind: "step" | "dish"` and `key: string` (`item:<id>` / `dish:<id>`); `itemId` becomes `string | null` (null for dish tasks). A dish task has `text = dish name ?? "Untitled dish"`, `dayOffset = 0` (due on the event day), and sorts after steps of the same dish order slot (`item sortOrder = -1`). It participates in `activeDate`/`now`/`later`/lock grouping like any undone item; if checked it goes to `doneItems` on the event day. `getReminderOffsets` is untouched, so 0-step dishes never create prep-day reminders (offset 0 and no items).
8. **Client mutation**: a dedicated `useTickDish` (optimistic `dish.doneAt` update with rollback, same pattern as `useTickItem`/`applyOptimisticTick`) calling `updateMealEventDish(eventId, dishId, { done })`. Pending state is `pendingDishId`, separate from `pendingItemId`.
9. **Handler wiring**: new required prop `onTickDish: (dishId: string, done: boolean) => void` on `EventCanvas`, `DishNode`, `DishSheet`, `EventNowList` (mirrors required `onTickItem`); `DishChecklist` gets `dishDoneAt`, `onTickDish?: (done: boolean) => void`, `dishPending?` and renders the row only when `items.length === 0 && onTickDish`. The overlay guards with `writesDisabled` exactly like `handleTick` (offline/read-only phone guards apply).
10. **More menu (resolves the open copy question)**: keep the existing labels `Mark all done` and `Reset checklist`. For a 0-step dish `Mark all done` is enabled while unchecked and calls the dish tick; it is disabled once `doneCount === totalCount`. `Reset checklist` keeps its current confirm flow (it re-copies the meal's current steps) and, via decision 5, also clears the dish check. Reason: consistent with stepped dishes, no new copy to invent.
11. **Checked row visual (resolves the open item)**: reuse the existing ticked-step styling (`rowDone` → muted text + line-through); the label stays `Mark done` and the checkbox carries the state. No new CSS.
12. **Copy**: event-wide progress changes to `"X of Y tasks done"` (overlay header, `SlotEventHeader` sr-only text); empty list `"No tasks yet"`; `EventReminderMarker` `kind="event"` text says `N task(s) left`; `kind="reminder"` (prep-day) keeps `steps`. Per-dish `aria-label` on `DishNode` stays `"<name>, x of y steps done…"` for stepped dishes (existing tests); for a 0-step dish it is `"<name>, done"` / `"<name>, not done"` (+ `, waiting on …` when locked). These per-dish and marker wordings are **proposals** (the scope only fixes the event-progress and empty-list copy).
13. **UI spec** (see below).

#### UI spec
- **Source:** `docs/STYLE-GUIDE.md` ("Warm utility" design system, v1.2) — conform; do not change it; no `docs/DESIGN.md` phase (existing guide). Platform: Electron desktop app plus responsive phone/PWA web view (`PHONE_MEDIA_QUERY = (max-width: 600px)`, min window 900×600). Styling: CSS Modules (`event-plan.module.css`, `slot-event.module.css`) + Tailwind + local primitives in `src/renderer/components/ui/`.
- **Tokens and theme:** reuse only existing semantic tokens/classes (`--primary`, `--text-muted`, `--border`, etc.) through existing classes; no hard-coded colors; light, dark and custom themes inherit automatically. Done state uses the existing `.statusDone`/`.chipDone`/`.nodeDone` styling already driven by `isDone`.
- **Components:** reuse `DishChecklist` rows (`planStyles.rows`, `.row`, `.rowLabel`, `.checkbox`, `.rowText`, `.rowDone`, `.rowPending`, `.rowDisabled`), `PopoverMenu`/`MenuItem`, `TaskRow` in `EventNowList`, `.nodeProgressTrack`. Create nothing new. Icons: `@phosphor-icons/react` via `VisualIcon` + `icon-registry`; this feature adds **no new icon buttons** (native checkboxes + existing `Mark all done` menu item with its existing `done` icon). Tooltip component `src/renderer/components/ui/tooltip.tsx` unchanged.
- **Layout and sizes:** the `Mark done` row is the sole entry in the checklist area of the 280px Canvas card and the phone bottom sheet, above the add-step form on the Canvas card (hidden form on the sheet, which is `readOnly`). The existing `@media (max-width: 600px)` 44px row touch target applies to it unchanged. It vanishes as soon as the dish has ≥1 step.
- **States:** default (unchecked, `0/1`); checked (`1/1`, line-through label, green Done banner/card via `isDone` when not locked); pending (`rowPending`, `aria-busy`, checkbox disabled until the request settles); disabled (`writesDisabled`: offline or read-only phone — `rowDisabled`, `not-allowed` cursor); locked (existing locked banner; row still checkable like steps); error (existing overlay "Couldn't save. Try again." banner; optimistic check rolls back). List view: the dish task appears under `Now`/`Later`/`Done (N)` of the `Event day` card with only the dish name (no subtitle); locked dish tasks show the existing `Waiting on …` line.
- **Interaction:** the row is a native `<input type="checkbox">` in a `<label>`: Tab-reachable in DOM order before the add-step field, Space toggles, focus ring from existing `.checkbox:focus-visible`. Clicking the row must not select/drag the card beyond existing behavior for step rows. More menu item follows existing menu keyboard behavior.
- **Accessibility:** checkbox name via `aria-labelledby` to the `Mark done` text; progress remains non-color-only (`0/1` text + track); `aria-live="polite"` on the overlay progress region already announces the new `X of Y tasks done`. Contrast inherited from existing tokens (STYLE-GUIDE 4.5:1 text, 3:1 non-text).
- **Content:** `Mark done`, `Waiting on …`, `X of Y tasks done`, `No tasks yet`, `N task(s) left` (see decision 12; the last is a proposal).
- **Polish:** none requested; no new motion (existing reduced-motion overrides cover the track).

### Phases

#### P1 — Shared types, schema, graph logic
- **goal:** Model the implicit dish task in shared code and make every consumer of `getDishStates`/`getEventProgress`/`isArrowSatisfied`/`deriveTaskList` see 0-step dishes as `0/1`/`1/1`.
- **depends_on:** none
- **ui:** no
- **parallel_safe:** no · **effort:** medium
- **files owned (modify):**
  - `src/shared/meal-event-types.ts` — add `doneAt: string | null` to `MealEventDish` (inherited by `MealEventDishView`).
  - `src/shared/schemas/meal-event-schemas.ts` — add `done: z.boolean().optional()` to `UpdateMealEventDishSchema`.
  - `src/shared/meal-event-graph.ts`
  - ripple tests: `src/shared/meal-event-graph.test.ts` (dish factory near line 30; tests "counts empty, orphaned and missing sources as done" ~line 111 and "treats a dish with no items as a satisfied source" ~line 240 must be rewritten), `src/shared/schemas/meal-event-schemas.test.ts` (add `done` cases).
  - ripple test fixtures (dish object factories need `doneAt: null` because the type field is required; search `detailsVisible: false`): `src/renderer/components/meal-plan/event/ConnectMenu.test.tsx` (~36), `DishChecklist.test.tsx` (~36, ~800, ~829), `EventCanvas.test.tsx` (~38), `EventNowList.test.tsx` (~45), `MealEventPlanOverlay.test.tsx` (~42). (Behavioral edits to those files belong to later phases.)
- **steps:**
  1. Add `doneAt` to `MealEventDish`; add `done` to the dish update schema.
  2. In `meal-event-graph.ts` add a small helper that returns the set of live (`mealId !== null`) dish ids with no items, used by all functions below.
  3. `isArrowSatisfied`: for a whole-dish arrow (no `sourceItemId`) from a live source with no items, return `source.doneAt !== null` instead of vacuous true. Leave orphaned/missing/dangling-anchor behavior unchanged.
  4. `getDishStates`: for a dish with no items set `totalCount = 1`, `doneCount = dish.doneAt !== null ? 1 : 0`; lock logic unchanged.
  5. `getEventProgress`: add one implicit task per live 0-step dish (done when `doneAt !== null`); `fraction` computed over the new totals.
  6. `deriveTaskList`: add `kind`, `key`, nullable `itemId` to `TaskEntry`/`DoneTaskEntry` (decision 7); build dish tasks for live 0-step dishes due on `eventDateKey`; include them in the `undone`/`activeDate` calculation, `now`/`later`/lock status (dish with no `firstUndone` step → `now` when on `activeDate` and unlocked), sorting, and `doneItems`. Update existing step entries with `kind: "step"`, `key: item:<id>`.
  7. Update/add tests: 0-step dish `0/1`→`1/1`; outgoing whole-dish arrow pending then satisfied; incoming arrow locks a 0-step dish (`blockedBy`, status `later`); event progress counts it; task list shows it on the event day with `kind: "dish"`, moves to `doneItems` when checked; `getReminderOffsets` ignores it; orphaned/`mealId === null` dishes excluded.
- **acceptance criteria:** the new/updated shared tests pass; `getDishStates` returns `{doneCount:0,totalCount:1}` for an unchecked live 0-step dish; `getEventProgress` totals include 0-step dishes; typecheck is clean for web and node projects (all fixtures compile).
- **checks:** `npx vitest run src/shared`; `npm run typecheck:web`; `npm run typecheck:node` (node project may fail until P2 regenerates the Prisma client; if so run it after P2 and note it).

#### P2 — Database, bootstrap and service
- **goal:** Persist the dish check and enforce step-transition resets server-side.
- **depends_on:** P1
- **ui:** no
- **parallel_safe:** yes (files disjoint from P3–P5) · **effort:** medium
- **files owned (modify):** `prisma/schema.prisma`, `src/main/server/lib/schema.ts`, `src/main/server/services/meal-event-service.ts`; ripple test `src/main/server/services/meal-event-service.test.ts` (the `updateDish` test ~line 250 and any `toEqual` on dish shape). Check `src/main/server/routes/meal-events.test.ts` for strict dish-shape expectations; edit only if it breaks.
- **steps:**
  1. `schema.prisma`: add `doneAt DateTime?` to `MealEventDish`.
  2. `lib/schema.ts`: add `"doneAt" DATETIME` to the `CREATE TABLE IF NOT EXISTS "MealEventDish"` (~line 43), and `doneAt: 'ALTER TABLE "MealEventDish" ADD COLUMN "doneAt" DATETIME'` in the existing `ensureMissingColumns("MealEventDish", …)` call (~line 933).
  3. Run `npm run db:generate` so the Prisma client has the field.
  4. Service: `toDish` returns `doneAt: row.doneAt?.toISOString() ?? null`.
  5. Service `updateDish`: handle `input.done` per decision 6 (count items for the dish inside the tx; conflict errors with clear messages such as "Only a dish with no steps can be marked done directly.").
  6. Service `addItem`: if `dish.doneAt !== null` set it to null in the same tx. Service `resetDishChecklist`: set `doneAt: null` on the dish in the same tx. Add tests: check/uncheck idempotency; conflict on stepped and orphaned dish; add step clears check and delete-then-no-resurrection; delete last step of a completed stepped dish leaves `doneAt` null; reset clears; `listEventsInRange` summary counts a checked/unchecked 0-step dish in `doneCount`/`totalCount` and leaves `undoneByOffset` unchanged.
- **acceptance criteria:** service tests pass; a DB created from the old `CREATE TABLE` gains the column through bootstrap; existing events read with `doneAt: null`.
- **checks:** `npx vitest run src/main/server`; `npm run typecheck:node`. Not verified by the planner: that the test DB bootstrap path runs `ensureMissingColumns` in tests; the implementer should confirm by running the new tests against a fresh DB.

#### P3 — Client API, Canvas card, phone sheet, More menu, overlay
- **goal:** Users can check/uncheck a 0-step dish from the Canvas card, phone `DishSheet`, and card More menu; progress copy says tasks.
- **depends_on:** P1 (P2 for runtime behavior)
- **ui:** yes
- **parallel_safe:** no · **effort:** medium
- **files owned (modify):** `src/renderer/lib/meal-events-api.ts`, `src/renderer/components/meal-plan/event/DishChecklist.tsx`, `DishNode.tsx`, `DishSheet.tsx`, `EventCanvas.tsx`, `MealEventPlanOverlay.tsx`. Ripple tests: `DishChecklist.test.tsx` (the "No steps. Add one below." assertion ~line 347 becomes a `Mark done` row assertion; add tick/disabled/pending cases; Mark all done menu cases ~611–770), `EventCanvas.test.tsx` and `ConnectMenu.test.tsx` (pass the new required `onTickDish` where they render `EventCanvas`/`DishNode`), `MealEventPlanOverlay.test.tsx` (lines ~164 and ~196: `"… steps done"` → `"… tasks done"`; per-dish aria-labels at ~219/~223 stay), `src/renderer/lib/meal-events-api.test.ts` (add optimistic dish-tick test).
- **steps:**
  1. `meal-events-api.ts`: add `applyOptimisticDishTick` and `useTickDish` (decision 8): optimistic `dishes[].doneAt`, rollback on error, `onSettled` invalidates `MEAL_EVENTS_KEY`.
  2. `DishChecklist.tsx`: add `dishDoneAt?`, `onTickDish?`, `dishPending?` props; when `items.length === 0 && onTickDish`, render in place of the empty-text paragraph a `<ul className={planStyles.rows}>` with one `<li>` reusing `.row`/`.rowDone`/`.rowPending`/`.rowDisabled`, containing `<label className={planStyles.rowLabel}>` with a `<input type="checkbox" className={planStyles.checkbox} aria-labelledby=…>` and `<span className={planStyles.rowText}>Mark done</span>`; `disabled = writesDisabled || dishPending`. When no `onTickDish`, keep the old empty text. Keep the add-step form unchanged (non-readOnly).
  3. `DishNode.tsx`: new props `onTickDish` (required) and `pendingDish?`; pass to `DishChecklist` as `onTickDish={(done) => onTickDish(dish.id, done)}`, `dishDoneAt={dish.doneAt}`, `dishPending`. `Mark all done` disabled when `readOnly || state.doneCount === state.totalCount` (drop the `totalCount === 0` clause). `onMarkAllDone` handler (overlay) must work for a 0-step dish. Per-dish `aria-label` per decision 12.
  4. `DishSheet.tsx`: new props `onTickDish` (required), `pendingDish?`; pass through to `DishChecklist` (still `readOnly`).
  5. `EventCanvas.tsx`: new props `onTickDish` (required), `pendingDishId?`; pass `onTickDish`, `pendingDish={pendingDishId === dish.id}` to `DishNode` (~line 862).
  6. `MealEventPlanOverlay.tsx`: add `const tickDish = useTickDish()`; `handleTickDish(dishId, done)` guarded by `writesDisabled`; `pendingDishId` from `tickDish.variables`; include `tickDish.isPending`/`isError` in `saving`/`saveFailed`; `handleMarkAllDone`: when the dish has no items and `doneAt === null`, call `tickDish.mutateAsync({eventId, dishId, done: true})` through `trackEdit`; pass `onTickDish`/`pendingDishId` to `EventCanvas` and `DishSheet`. Change header text to `{doneCount} of {totalCount} tasks done`.
  7. `EventNowList` is **not** touched here (P4); to keep typecheck green, P3 must not pass props that `EventNowList` does not yet accept.
  8. Update tests per the ripple list; assert: unchecked row shows `0/1` chip and track; checking calls `PATCH …/dishes/:id` with `{done:true}`; row disappears once a step exists; locked dish still shows the banner and is checkable; `writesDisabled` disables it.
  9. Visual check below.
- **acceptance criteria:** scope bullets for Canvas card, phone `DishSheet`, More menu, overlay progress copy; arrows leaving a checked 0-step dish render satisfied (`EventArrows`/`EventCanvas` use `isArrowSatisfied`, no code change needed); `Reset checklist` still confirms and works for a 0-step dish.
- **UI acceptance criteria:** (a) a live 0-step dish card shows chip `0/1`, a progress track, and exactly one checkbox row labeled `Mark done`; (b) checking it shows `1/1`, line-through label, and the green Done banner when unlocked; (c) Tab reaches the checkbox before the add-step input with a visible focus ring, Space toggles; (d) offline/read-only state disables the checkbox with `not-allowed` cursor; (e) the phone sheet shows the same row and no add-step form; (f) no hard-coded colors; existing tokens/classes only; (g) 44px touch target at ≤600px width.
- **UI check:** run `npm run dev:web` (or `npm run dev`), open an event containing a 0-step dish (e.g. Garlic Bread), view at 1440×900 and 390×844 in light and dark; screenshot if a tool is available, otherwise record "visual check not run". Screens affected: Canvas card, phone `DishSheet`, plan overlay header.
- **checks:** `npx vitest run src/renderer/components/meal-plan/event src/renderer/lib/meal-events-api.test.ts`; `npm run typecheck:web`; `npm run lint`.

#### P4 — List view
- **goal:** 0-step live dishes show as Event-day tasks in `EventNowList` and can be ticked.
- **depends_on:** P3
- **ui:** yes
- **parallel_safe:** no · **effort:** medium
- **files owned (modify):** `src/renderer/components/meal-plan/event/EventNowList.tsx`, `MealEventPlanOverlay.tsx` (only the `<EventNowList …>` props), ripple test `EventNowList.test.tsx` (and the list-view cases in `MealEventPlanOverlay.test.tsx` if they assert "No steps yet" — search first).
- **steps:**
  1. `EventNowListProps`: add required `onTickDish(dishId, done)` and `pendingDishId?`.
  2. Make `TaskRow` take a `taskKey`, `kind`, `onToggle(done)` and render the dish-name subtitle (`nowRowMeta`) only when `kind === "step"`; use `entry.key` for React keys and the `aria-labelledby` id (replace `now-item-${itemId}-text`).
  3. For `kind === "dish"` entries route the checkbox to `onTickDish(entry.dishId, …)`; disable when `writesDisabled || pendingDishId === entry.dishId`; same for entries in `Done (N)`.
  4. Replace empty copy `"No steps yet"` with `"No tasks yet"`; it still appears only when `deriveTaskList` returns no days (no live dishes and no items).
  5. Overlay: pass `onTickDish={handleTickDish}` and `pendingDishId` to `EventNowList`.
  6. Tests: event with only 0-step dishes renders them (not the empty state) under `Event day` with just the dish name; checking moves it into `Done (N)`; locked dish sits in `Later` with `Waiting on …`; empty event shows `No tasks yet`; `pickFocusDayKey`/`resolveFocusDayKey` still behave (dish tasks count as open).
- **acceptance criteria:** list-view bullets in the scope; `Done (N)` counts include checked 0-step dishes.
- **UI acceptance criteria:** dish task row shows only the dish name (no duplicated subtitle); `Waiting on …` line still appears for locked dish tasks; checkbox keyboard-operable with accessible name = dish name; tokens/classes unchanged.
- **UI check:** `npm run dev:web`, open an event in List view at 1440×900 and 390×844, light and dark; else "visual check not run". Affected screen: List view.
- **checks:** `npx vitest run src/renderer/components/meal-plan/event`; `npm run typecheck:web`; `npm run lint`.

#### P5 — Calendar summary copy
- **goal:** Calendar surfaces say "tasks" for event-wide progress and event-day remaining; counts already come from the server summary (P2) and `getEventProgress` (P1).
- **depends_on:** none (copy only; counts need P1+P2 at runtime)
- **ui:** yes
- **parallel_safe:** yes · **effort:** low
- **files owned (modify):** `src/renderer/components/meal-plan/SlotEventHeader.tsx`; ripple tests `src/renderer/components/meal-plan/SlotEventHeader.test.tsx` (lines ~33, ~54), `src/renderer/components/meal-plan/WeekViewDragNav.test.tsx` (~317).
- **steps:**
  1. sr-only text `{doneCount} of {totalCount} tasks done`.
  2. `markerText` for `kind === "event"`: `${count} ${count === 1 ? "task" : "tasks"} left`; keep `steps` wording for `kind === "reminder"` (prep-day) — **proposal**, see decision 12. `MonthView.tsx` needs no change (`count={event.totalCount - event.doneCount}` already uses the summary).
  3. Update tests; add a case that the reminder marker text is unchanged.
- **acceptance criteria:** header sr-only text reads `X of Y tasks done`; `MonthView` event-day count includes unchecked 0-step dishes (via summary); prep-day reminders unchanged.
- **UI acceptance criteria:** no visual change (visible `x/y` text and track unchanged); screen-reader text updated.
- **UI check:** week and month calendar at 1440×900 and 390×844 in light/dark; else "visual check not run".
- **checks:** `npx vitest run src/renderer/components/meal-plan/SlotEventHeader.test.tsx src/renderer/components/meal-plan/WeekViewDragNav.test.tsx`; `npm run typecheck:web`.

### Acceptance criteria (overall)
- Live 0-step dish: `0/1`; one `Mark done` row in Canvas card and phone `DishSheet`; appears on Event day in `EventNowList` with just its name; counts in `X of Y tasks done` (overlay, `SlotEventHeader`, `MonthView` event-day count); outgoing whole-dish arrows stay pending until checked (P1, P3, P4, P5).
- Checking from Canvas card, `DishSheet`, `EventNowList`, or More menu → `1/1`, Done state when unlocked, moves to `Done (N)`, updates progress, satisfies arrows (P1–P4).
- Incoming arrows lock a 0-step dish like a stepped dish (P1 tests, existing lock UI).
- Add step to checked 0-step dish → step-derived `0/1`, row gone, check cleared server-side; deleting that step leaves `0/1` (P2 tests).
- Delete last step of completed stepped dish → unchecked 0-step dish (P2 test).
- Event with only 0-step dishes shows them in the list; `No tasks yet` only with no live dishes (P4).
- No prep-day reminders for 0-step dishes; no backfill: existing rows read unchecked (P1/P2 tests).
- Detached (`mealId === null`) dishes excluded everywhere.

### Checks (overall)
Run after the last phase (none were run by the planner; this plan is untested):
- `npm run db:generate`
- `npm run typecheck` — both web and node exit 0.
- `npm run test` — all Vitest suites pass.
- `npm run lint` — no new errors.
- `npm run build:web` — succeeds.
- Manual smoke (`npm run dev` or `dev:web`): create an event with a 0-step dish (e.g. Garlic Bread) and an arrow Garlic Bread → another dish; verify lock/unlock on check, step add/delete transitions, List view, and calendar counts. If no GUI is available, mark "manual smoke not run".

### Risks and open questions
- Runtime schema change goes through `src/main/server/lib/schema.ts` bootstrap, not Prisma migrations; unverified in this plan that nothing else (e.g. data-management export/restore) enumerates `MealEventDish` columns — a repo grep found `MealEventDish` only in the service, `meal-service`, `meal-type-service`, `schema.ts` and tests, but the implementer should recheck `docs/data-management.md`-related code if a restore path fails.
- `Reset checklist` on a 0-step dish copies the linked meal's current steps; if the meal now has steps the dish becomes stepped. Intended; not called out in the scope.
- Copy proposals needing user confirmation: per-dish aria-label for 0-step dishes (`"<name>, done/not done"`), `N tasks left` on event-day calendar markers, keeping `steps` wording for prep-day reminders and stepped-dish aria-labels.
- Optimistic UI for the dish check relies on the 409 conflict path refetching the graph; a race where a step is added elsewhere while the check is in flight resolves to the server state.
- No open question blocks implementation.

### Out of scope / do not touch
- Prep-day scheduling, custom day offsets/times, or reminders for 0-step dishes.
- Auto-creating a default editable step on dish add.
- Backfilling or auto-completing 0-step dishes on past events.
- Non-live/detached dishes (`mealId === null`) in progress, arrows, or the list.
- `docs/STYLE-GUIDE.md` and any new `DESIGN.md`; new icons, tooltips, routes, `ApiPaths`, or CSS classes.
- `prisma/dev.db` and any data files; no commits made by implementers unless the coordinator asks.

## Run log

### 1. Planned (2026-11-24)
- Planner: `sonnet/medium` (effective `claude-sonnet-5-5`, Orca worker `ctx_c5d6884c2488`)
- Scouts: UI scout `flash` (Antigravity `research`); planner read repo directly (no worker scouts)
- Time: `5m24s` (worker `3m37s` + UI scout `1m47s`)
- Usage (approximate): `+3% session` (Claude: 17% → 20% session; 43% → 43% weekly)

### 2. Implementer started (2026-11-24)
- Harness: `antigravity`
- Requested model/effort: `gemini-4-neon`/`high`
- Dispatch: `ctx_894abcb7ec34` (run `run_3539bbb1c776`, kept open)
- Pre-start usage baseline (antigravity): session 14%, weekly 23%

### 3. Implementer report (2026-11-24)
- STATUS: `done`
- DELEGATION: `delegated` (5 phases, size L, 25 files)
- PHASES: P1 (`inherit`, done), P2 (`inherit`, done), P5 (`flash`, done, parallel with P2), P3 (`inherit`, done), P4 (`inherit`, done)
- FILES CHANGED: 25 files modified (`git diff --stat`: +1498/-163) matching the plan (Prisma schema, SQLite bootstrap, meal-event service, shared types/schemas/graph, client API, Canvas card/DishSheet/More menu/overlay, EventNowList, SlotEventHeader, and all corresponding tests)
- CHECKS RUN: `npm run db:generate` (pass), `npx vitest run src/shared` (17/17 files, 135 tests pass), `npx vitest run src/main/server` (44/44 files, 293 tests pass), `npx vitest run src/renderer/components/meal-plan/SlotEventHeader.test.tsx src/renderer/components/meal-plan/WeekViewDragNav.test.tsx` (2/2 files, 28 tests pass), `npx vitest run src/renderer/components/meal-plan/event src/renderer/lib/meal-events-api.test.ts` (7/7 files, 108 tests pass), `npm run typecheck` (web & node pass), `npm run test` (200/201 files, 1 unrelated timing flake in `update-provider.whats-new.test.tsx` passed 16/16 on rerun), `npm run lint` (pass), `npm run build:web` (pass); UI visual checks (P3/P4/P5) and manual GUI smoke not run (headless worker)
- DEVIATIONS: `byDishThenItem` in `meal-event-graph.ts` compares `kind` (step before dish) before `itemSortOrder` so dish tasks (`-1`) sort after steps in the same dish slot (Decision 7); `ConnectMenu.test.tsx` needed only P1's `doneAt: null` fixture update (renders `MealEventPlanOverlay`, not `EventCanvas`/`DishNode` directly)
- OPEN ISSUES: Visual UI verification (1440×900 & 390×844, light/dark) and manual GUI smoke test not run
- MODELS: Orchestrator Gemini 4 Neon (High); P1–P4 subagents passed `Model: inherit`; P5 subagent passed `Model: flash`
- `cost: stage=implement harness=antigravity model=gemini-4-neon/high time=32m45s usage=+26% session, +6% weekly`

### 4. Review round 1 (2026-11-24)
- Reviewer: `claude` (`sonnet`/`medium`, effective `claude-sonnet-5-5`, dispatch `ctx_601d3773b53f`)
- Verdict: `clean` (1 minor finding)
- Distilled findings:
  - **F1** (`minor`) `src/renderer/components/meal-plan/event/DishNode.tsx:143-148` — `progressText` outputs `"not done"` for an orphaned (`mealId === null`) 0-step dish instead of keeping `"0 of 0 steps done"`. **Fix:** only use `"done"` / `"not done"` when `items.length === 0 && dish.mealId !== null`; keep `${state.doneCount} of ${state.totalCount} steps done` otherwise (and add/confirm test coverage if needed).
- Dropped: none.
- Checks run by reviewer: `npm run typecheck` (web+node pass), `npm run lint` (pass), targeted Vitest suites across `src/shared`, `src/main/server/services`, `src/renderer/components/meal-plan`, and `meal-events-api.test.ts` (66 files, 651 tests pass). Unverified: visual UI checks (1440×900 & 390×844, light/dark, focus ring, 44px touch target), manual GUI smoke, full `npm run test` / `build:web`, fresh-DB `ensureMissingColumns` runtime check (inspected only).
- `cost: stage=review harness=claude model=sonnet/medium time=3m54s usage=+3% session`

### 5. Review fixes sent (2026-11-24)
- User choice: apply `F1` (`DishNode.tsx:143-148` orphaned 0-step dish `aria-label` + test)
- Sent to implementer `ctx_894abcb7ec34` as follow-up dispatch `ctx_61020e4514d2` (same open terminal)
- Pre-fix usage baseline (antigravity): session 41%, weekly 30%

### 6. Review fixes applied (2026-11-24)
- Dispatch: `ctx_61020e4514d2` (follow-up of `ctx_894abcb7ec34`, reused open terminal)
- STATUS: `done`, DELEGATION: `direct` (tiny single-file fix + unit test)
- FIXED: `F1` — `DishNode.tsx:143-148` now gates `"done"` / `"not done"` on `items.length === 0 && dish.mealId !== null` so orphaned 0-step dishes keep `"0 of 0 steps done"`; added focused `DishNode` unit test in `DishChecklist.test.tsx`.
- NOT FIXED / DISPUTED: none
- CHECKS RUN: `npx vitest run src/renderer/components/meal-plan/event` (6 files, 102 tests pass), `npm run typecheck:web` (pass), `npm run lint` (pass), `npm run build:web` (pass)
- MODELS: Gemini 4 Neon (High), direct (no subagents)
- `cost: stage=fixes harness=antigravity model=gemini-4-neon/high time=4m12s usage=+0% session`

### 7. Summary (2026-11-24)
- **Built:** Persisted nullable `MealEventDish.doneAt` across Prisma schema, SQLite runtime bootstrap (`schema.ts`), and `meal-event-service` (with idempotent check/uncheck, 409 conflicts for stepped/orphaned dishes, and server-side resets on `addItem` / `resetDishChecklist`); modeled live 0-step dishes as implicit `0/1`→`1/1` tasks in `meal-event-graph.ts` (dish states, outgoing whole-dish arrows, event progress, task list); added optimistic `useTickDish`, `Mark done` checkbox row in `DishChecklist` / `DishNode` / `DishSheet`, More menu `Mark all done` support, `EventNowList` Event-day dish tasks and `"No tasks yet"`, and `"tasks"` copy across overlay header and `SlotEventHeader`.
- **Files changed:** 25 modified files across `prisma/`, `src/main/server/`, `src/shared/`, and `src/renderer/` (all planned; no extra files).
- **Checks run:** `npm run db:generate` (pass), `npm run typecheck` web & node (pass), `npm run lint` (pass), `npm run build:web` (pass), all targeted Vitest suites (pass), full `npm run test` (200/201 files; 1 unrelated timing flake in `update-provider.whats-new.test.tsx` passed 16/16 on rerun); post-fix checks (`vitest` on `meal-plan/event` 6/6 files / 102 tests, `typecheck:web`, `lint`, `build:web`) all pass. Not run: visual UI checks (1440×900 & 390×844, light/dark) and manual GUI smoke.
- **Review & fixes:** 1 review round (`claude` `sonnet/medium`, verdict `clean`, 1 minor finding `F1`). Applied `F1` (gated `DishNode` `"done"`/`"not done"` `aria-label` on `items.length === 0 && dish.mealId !== null` + unit test); none skipped.
- **Open issues:** Visual UI verification (1440×900 & 390×844, light/dark) and manual GUI smoke test remain to be checked in a GUI session.
- **Models reported:** Implementer orchestrator `antigravity` Gemini 4 Neon (High), subagents `inherit` (P1–P4) and `flash` (P5), fix direct on Gemini 4 Neon (High); reviewer `claude` `sonnet/medium` (`claude-sonnet-5-5`).
- **Cost summary** (plan size `L`, 5 phases, 25 files):
  - `plan`: `claude` `sonnet/medium` — `5m24s`, `+3% session`
  - `implement`: `antigravity` `gemini-4-neon/high` — `32m45s`, `+26% session, +6% weekly`
  - `review`: `claude` `sonnet/medium` — `3m54s`, `+3% session`
  - `fixes`: `antigravity` `gemini-4-neon/high` — `4m12s`, `+0% session`
  - **Totals:** `46m15s` total (`36m57s` implement + fixes); usage deltas: Claude `+3% session` (plan), `+3% session` (review); Antigravity `+26% session, +6% weekly` (implement), `+0% session` (fixes) — Size `L`

### 8. User-requested UI change sent (2026-11-24)
- Request: replace the full-width `Done` banner above `DishChecklist` on `DishNode` with an inline `✓ Done` badge in `.nodeProgress` (replacing the 100% progress track when done, zero layout shift), smooth state-change transitions/animations respecting `prefers-reduced-motion`, and switch all three progress bars (overlay header, `DishNode`, `SlotEventHeader`) from `width` transitions to GPU-composited `transform: scaleX(...)` with a `240ms cubic-bezier(0.22, 1, 0.36, 1)` curve
- Sent to implementer `ctx_61020e4514d2` as follow-up dispatch `ctx_0c81210f2b9b` (same open terminal)
- Pre-change usage baseline (antigravity): session 45%, weekly 31%

### 9. User-requested UI change applied (2026-11-24)
- Dispatch: `ctx_0c81210f2b9b` (follow-up of `ctx_61020e4514d2`, reused open terminal)
- STATUS: `done`, DELEGATION: `direct` (small UI refinement + addenda)
- CHANGED:
  - `DishNode.tsx` + `event-plan.module.css`: removed full-width `.statusDone` banner above `DishChecklist` (and dead `.statusDone` CSS), rendered inline `.nodeDoneBadge` (`✓ Done`) inside `.nodeProgress` in place of `.nodeProgressTrack` when `isDone`, added smooth transitions on `.chip`/`.rowText` and `prefers-reduced-motion`-gated enter animations on `.nodeDoneBadge`/`.nodeProgressTrack`.
  - `MealEventPlanOverlay.tsx`, `DishNode.tsx`, `SlotEventHeader.tsx`, `event-plan.module.css`, `slot-event.module.css`: switched all three progress bar fills to GPU-composited `transform: scaleX(...)` (`width: 100%`, `transform-origin: left center`, `will-change: transform`, `240ms cubic-bezier(0.22, 1, 0.36, 1)`) and added all transitioned/animated classes to `@media (prefers-reduced-motion: reduce)`.
  - `DishChecklist.test.tsx`, `EventCanvas.test.tsx`, `SlotEventHeader.test.tsx`: updated assertions for inline Done badge, track restoration, and `scaleX(...)` progress fills.
- CHECKS RUN: `npx vitest run src/renderer/components/meal-plan` (27 files, 340 tests pass), `npm run typecheck:web` (pass), `npm run lint` (pass), `npm run build:web` (pass)
- MODELS: Gemini 4 Neon (High), direct (no subagents)
- `cost: stage=fixes harness=antigravity model=gemini-4-neon/high time=14m01s usage=n/a`

### 10. Final summary (2026-11-24)
- **Built:** Full 0-step dish completion across DB/service/shared/UI (5/5 phases), review fix `F1` (orphaned dish `aria-label`), plus user-requested UI polish (inline header `✓ Done` badge eliminating layout shift, smooth state transitions, and GPU-composited `scaleX(...)` progress bars across overlay header, `DishNode`, and `SlotEventHeader`).
- **Files changed:** 27 modified files (`+1752 / -207`) across `prisma/`, `src/main/server/`, `src/shared/`, and `src/renderer/`.
- **Checks run:** All planned checks plus post-change `npx vitest run src/renderer/components/meal-plan` (27/27 files, 340 tests), `npm run typecheck:web`, `npm run lint`, and `npm run build:web` pass.
- **Review & fixes:** 1 review round (`claude` `sonnet/medium`, verdict `clean`, 1 minor finding `F1` applied); 1 user-requested UI follow-up round applied.
- **Models reported:** Implementer `antigravity` Gemini 4 Neon (High) with `inherit` (P1–P4) & `flash` (P5) subagents, direct for fixes; reviewer `claude` `sonnet/medium` (`claude-sonnet-5-5`).
- **Cost summary** (plan size `L`, 5 phases, 25 planned / 27 actual files):
  - `plan`: `claude` `sonnet/medium` — `5m24s`, `+3% session`
  - `implement`: `antigravity` `gemini-4-neon/high` — `32m45s`, `+26% session, +6% weekly`
  - `review`: `claude` `sonnet/medium` — `3m54s`, `+3% session`
  - `fixes` (F1): `antigravity` `gemini-4-neon/high` — `4m12s`, `+0% session`
  - `fixes` (UI polish): `antigravity` `gemini-4-neon/high` — `14m01s`, `n/a`
  - **Totals:** `1h0m16s` total (`50m58s` implement + fixes); usage deltas: Claude `+3% session` (plan), `+3% session` (review); Antigravity `+26% session, +6% weekly` (implement), `+0% session` (F1), `n/a` (UI polish) — Size `L`

<!-- run-log-end -->

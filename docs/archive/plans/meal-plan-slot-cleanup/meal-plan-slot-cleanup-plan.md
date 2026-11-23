---
title: "Meal Plan Slot Cleanup and Prep for Expansion - Implementation Plan"
plan_profile: FULL
status: COMPLETED # Options: DRAFT | IN_PROGRESS | BLOCKED | COMPLETED
verification_status: PASSED # Options: NOT_RUN | PARTIAL | PASSED | FAILED
current_phase: 17 / 17
created: 2026-11-10
last_updated: 2026-11-11
---

# Overall Plan Completion Status

* **Total Phases Completed:** 17 / 17
* **Summary of Outcome:** Phases 1-17 are complete. Phase 1 baseline passed (`npm test`: 128 files / 753 tests; lint, web build, changelog passed); post-change checks passed (130 files / 765 tests). Phase 2 characterization and Standard Gate passed (131 files / 775 tests). Phase 3 helper tests and Standard Gate passed (131 files / 782 tests); targeted tests passed (31 tests). Phase 4 slot helper/page tests and Standard Gate passed (131 files / 790 tests); targeted calendar/page tests passed (34 tests), and comparator, identity and splice checks passed. Phase 5 hook tests and DayView characterization passed (4 files / 51 tests); independent Standard Gate passed (`npm test`: 132 files / 793 tests, lint, web build). The best-effort TypeScript check reports 77 diagnostics, none in Phase 5 files. Phase 6 WeekView drag tests and characterization passed (4 files / 69 tests); independent Standard Gate passed (`npm test`: 132 files / 793 tests, lint, web build). Phase 7 shared slot-part tests, characterization and CSS guard passed (6 files / 74 tests); independent Standard Gate passed (`npm test`: 133 files / 797 tests, lint, web build). D26 scopes the slot-primitive search to meal-plan code; Phase 7's JSX markers are centralized with the existing Week actions-row Add marker retained for Phase 8. Phase 8 actions-row tests, characterization and CSS guard passed (6 files / 80 tests); independent Standard Gate passed (`npm test`: 133 files / 803 tests, lint, web build). Phase 9 menu/CSS checks passed (5 files / 64 tests); independent Standard Gate passed (`npm test`: 134 files / 805 tests, lint, web build). Phase 10 payload characterization and helper tests passed; independent Standard Gate passed (`npm test`: 135 files / 818 tests, lint, web build). Phase 11 drop/conflict and popover tests passed (24 + 4 tests); independent Standard Gate passed (`npm test`: 135 files / 818 tests, lint, web build). Phase 12 added only the prescribed FUTURE comments; all three marker keys and all 12 placements passed inspection, and the independent Standard Gate passed (`npm test`: 135 files / 818 tests, lint, web build). Phase 13 C5 regression test passed after reproducing the cache-order failure; independent Standard Gate passed (`npm test`: 135 files / 819 tests, lint, web build). Phase 14 server append, renderer swap/move, and next-slot-order tests passed; independent Standard Gate passed (`npm test`: 135 files / 825 tests, lint, web build). Phase 15 move/swap undo helpers preserve full optional state and old action compatibility; independent Standard Gate passed (`npm test`: 135 files / 837 tests, lint, web build). Phase 16 whole-slot move/swap state is returned by the server, recorded once by the page, and restored through sequential undo/redo PATCHes; independent Standard Gate passed (`npm test`: 135 files / 840 tests, lint, web build). Phase 17 Insert records one composite and reorders using the post-move cache state; independent Standard Gate and changelog check passed (`npm test`: 135 files / 842 tests). The only CSS diff is the previously accepted D23 `.monthView, .weekView { padding: 0; }` rule. Final plan verification PASSED; optional manual validations remain PENDING with their listed owners.

# Specification & Overview

### 1. Scope & Objective
- **Goal:** Clean up the Meal Plan slot code (DayView, WeekView, MonthView, the meal-plan page, `calendar.ts`) so duplicated slot logic exists once. Make slots holding 2+ meals consistent and correct. Leave greppable `// FUTURE(<key>): ...` comments at the plug-in points for three future features. Nothing in those future features is implemented. Nothing may be lost or broken.
- **In-Scope:**
  - **Phase A (Phases 1-11), behavior-preserving:**
    - Characterization tests first, then consolidation of the duplicated slot code listed in §2.
    - A single source for slot ordering and slot identity.
    - Reducing mixed responsibilities in `WeekView.tsx` and `pages/meal-plan.tsx` only where that serves the shared slot code.
  - **Phase B (Phase 12), comments only:** tagged comments with keys `recurring-meals`, `repeat-for-duration`, `meal-event`.
  - **Phase C (Phases 13-17), final and isolated:** fix bugs C1-C5 (defined in Phases 13-17), each with a test that first reproduces it.
- **Out-of-Scope:**
  - Implementing any future feature.
  - New schema, new API or new dependency in Phases A and B. Phase C adds exactly one additive API change, logged as D11.
  - Changing DayView's Duplicate/drag-preview behavior (Day keeps no Duplicate and no meal drag preview).
  - Changing Month's per-slot dot count.
  - Rewriting the page beyond the slot-related clusters.
  - The Meal Bank drawer files (`MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, Meal Bank CSS) and every other plan under `docs/plans/`.

### 2. Technical Constraints & Architecture
- **Sequencing (decided by the user):** the plan `docs/plans/meal-bank-drawer-redesign/meal-bank-drawer-redesign-orchestrate-plan.md` (status APPROVED, not complete at draft time) must finish first. At draft time `git log` HEAD is `dd13490 chore(docs): add meal bank drawer redesign plan`, which only adds that plan, so none of the drawer work has landed. Phase 1 begins with a revalidation step and STOPS if the drawer work is not finished.
- **Phases are strictly sequential.** Every phase edits shared files (`calendar.ts`, `DayView.tsx`, `WeekView.tsx`, `pages/meal-plan.tsx`, test files). Do not run phases in parallel and do not start phase N+1 before phase N's ledger rows are recorded.
- **Line numbers are approximate.** The numbers below were read at draft time, before the drawer redesign edits `pages/meal-plan.tsx` and `meal-plan.module.css`. Locate every symbol by name, never by line number alone.
- **Commands (verified in package.json):**
  - `npm test` (vitest run). Single file: `npx vitest run <path>`.
  - `npm run lint` (eslint .).
  - `npm run build:web` (vite build --config vite.web.config.mts).
  - `npm run check:changelog`.
  - **There is no typecheck script.** `tsconfig.web.json` exists. Best-effort: `npx tsc --noEmit -p tsconfig.web.json`. If it fails for reasons unrelated to touched files, record the pre-existing errors in the Phase Record and continue. Never treat a pre-existing tsc error as a blocker.
- **Standard Gate (SG)**, used by every phase ledger: `npm test`, `npm run lint` and `npm run build:web` all exit 0.
- **Project conventions:**
  - Read `.github/copilot-instructions.md`, `docs/STYLE-GUIDE.md` (before any UI work) and `docs/developer-guide.md` section 6 ("Adding Features") before the first edit.
  - The renderer must use `getPlatform()`, never `window.api`.
  - Tests use `fireEvent` only with `// @vitest-environment jsdom` as the first line (follow `src/renderer/components/meal-plan/DragPromptPaths.test.tsx`).
  - Every `styles.X` referenced in TSX must have a `.X` rule in `src/renderer/components/meal-plan/meal-plan.module.css`.
  - **CSS scope:** D23 permits exactly one Phase 1 change to `meal-plan.module.css`: add `.monthView` and `.weekView` wrappers with `padding: 0`, matching `.dayView`, to export the classes already referenced by the views. No other CSS edits are allowed in any phase. Shared components take their class names from callers or reuse existing classes.
- **Do not commit** unless the user directs it. Use `git status --short` and `git diff` for diff checks.
- **STOP rule:** if a task is ambiguous, a named symbol cannot be found, or a characterization test fails against unmodified production code, STOP and report. Do not guess. If a characterization test fails on unmodified code, fix the test only after re-reading the code. Never change production code in Phases 1 and 2.
- **Pinned by tests (must be preserved exactly in Phase A):**
  - aria-labels, `data-*` attributes and CSS classes asserted by `WeekViewDragNav.test.tsx`, `DragPromptPaths.test.tsx` and `ProfileViews.test.tsx`.
  - `ProfileViews.test.tsx` asserts `element.className === styles.popoverMealTypeChip` exactly for the Month popover chip. Do not touch that element.
- **Symbol map at draft time (pre-drawer, approximate lines):**
  - `src/renderer/components/meal-plan/DayView.tsx` (531 lines):
    - drag state 62-66; prev/next 68-78; `clearDragState` 88; `scheduleClearDragState` 94; `canHandleDragOver` 102; `onDragStartMeal` 121; `onDragStartSlot` 141; `applyDropTarget` 182.
    - empty slot 250-341; slot-stack drop target 343-382; meal card 383-470; actions row 471-521.
  - `src/renderer/components/meal-plan/WeekView.tsx` (1618 lines):
    - `DuplicateMealAction` 106; local `MEAL_PLAN_DRAG_MIME` 182; drag state 233-237; `changeWeek` 307; `scheduleEdgeNavigation` 562.
    - slot-menu effects 646-712; `clearDragState` 725; `canHandleDragOver` 743; `getActiveDropPayload` 762; `onDragStartMeal` 765; `onDragStartSlot` 789.
    - `openSlotActionMenu` 832; `applyDropTarget` 851; `onBoardDragOverCapture` 875.
    - empty slot 1046-1157; slot-stack 1159-1200; meal card 1202-1352; actions row 1353-1506; menu portal 1557-1614.
  - `src/renderer/components/meal-plan/MonthView.tsx` (454 lines): prev/next 73-85; popover helper values 172-182; popover add button 387-403; row key 411.
  - `src/renderer/lib/calendar.ts` (773 lines): `MEAL_PLAN_DRAG_MIME_TYPE` (not exported) 91; `setMealPlanDragPayload`/`getMealPlanDragPayload` 93-152; `MealSlot` 162; `isSameDay` 644; `normalizeMealDate` 649; `mealsForDay` 652; `createMealSlots` 671; `createEmptyMeal` 742.
  - `src/renderer/pages/meal-plan.tsx` (2737 lines):
    - `updateMealsCache` 668; `isMealInSlot` 680; `getOrderedSlotMeals` 696; `applySlotOrderToMeals` 702; `isSameSlotIdentity` 737; `resolveDropTargetSlot` 754; `reorderMealsInSlot` 776; `patchMeal` 824.
    - `moveMealToBank` 853; `scheduleBankMeal` 903; `saveBankMeal` 946; `buildBankMealDraftFromRecipe` 1035; `addBankMealFromRecipe` 1072; `duplicateBankMeal` 1107; `deleteBankMeal` 1154; `onSaveMeal` 1186.
    - `onMoveMeal` 1254; `onSwapMeals` 1318; `applySlotAction` 1428; `insertMealIntoTargetSlot` 1463; `applyDropIntentAction` 1502; `onDropPayload` 1565; `onApplyPendingDropIntent` 1655.
    - `createMealFromSnapshot` 1685; `showUndoDeleteToast` 1710; `onDeleteMeal` 1745; `onConfirmTrashDelete` 1786; `slotManagerMeals` 1874; `handleDuplicateMeal` 2006; `<DayView ... dragDisabled={false}` 2270-2272; `<WeekView ... dragDisabled={false}` 2286-2288.
  - `src/renderer/components/meal-plan/use-meal-undo-redo.ts`: `MealSnapshot` 13; action types 30-97; `rebindMealId` 109; `patchMealApi` 190; `undo` 270; `redo` 358. Today's action types: add, delete, move, swap, reorder, bank-transfer. `MealSnapshot` carries `sortOrder` (used by delete restore).
  - `src/main/server/services/meal-service.ts`: `getNextSortOrder` 543 (max+10 in slot, 10 if no date); `reorderSlotMeals` 641; `applySlotBatchAction` 770; `createMeal` 1025; `updateMeal` 1109; `getPlanningWindowStats` 1490.
  - `src/main/server/routes/meals.ts`: `PATCH /meals/reorder` 167; `PATCH /meals/slot-batch` 197 (response today: action, sourceCount, targetCount, movedCount); `PATCH /meals/:id` 258.
  - `src/renderer/lib/api.ts`: `applySlotBatchAction` ≈437, `reorderSlotMeals` ≈407.
  - `src/main/server/lib/schema.ts`: `rebuildMealTable` 563.
  - `src/shared/schemas/data-management-schemas.ts`: `MealArchiveRecordSchema` 436 (`.strict()`).
  - `src/shared/menu-export.ts`: `MenuMeal`.
  - `src/main/server/services/change-event-bus.ts`: `ChangeEntity`.
  - `src/main/server/services/grocery-service.ts`: `type GroceryListSnapshot` (line 136; items carry only a free-text `meal` label, no meal ids, no `sourceMealIdsJson`). `src/main/server/services/prep-list-service.ts`: row types carrying `sourceMealIdsJson` (lines 32 and 46).
- **Verified facts the plan relies on:**
  - Server slot order is `[date, mealType, sortOrder, id]` via Prisma `orderBy`.
  - `mealsForDay` (calendar.ts 652) sorts type order, then `sortOrder`, then `id.localeCompare`.
  - Page `getOrderedSlotMeals` filters without sorting.
  - `PATCH /meals/:id` forwards `sortOrder` only when it is a number. `MealService.updateMeal` writes `sortOrder` only when provided and currently selects only `id, photoPath, photoDataUrl, recipeId` from the existing row.
  - `applySlotBatchAction` renumbers 10, 20, ...
  - No test file contains `localeCompare` (checked by grep at draft time).
  - The only `ProfileViews`-style exact `className` assertion is `popoverMealTypeChip`.

### 3. Roles & Delegation

| Role | Agent or session | Model | Responsibility |
| --- | --- | --- | --- |
| Planner | pace-helm (Claude Code) with the user | Not assigned for downstream use (draft authored by sonnet-5.5) | Plan authoring and scope ownership. Resolves open decisions with the user. |
| Orchestrator | The GitHub Copilot desktop session that runs `/orch-luna` on this plan | Session model (not delegated) | Sequencing, handoff review, plan acceptance, user decisions, phase status and counts, `verification_status`, final report. |
| Implementer | Luna phase worker: a child project session (`Luna phase N`), or a `general-purpose` subagent as fallback | gpt-6-luna (reasoning_effort: medium) | Executes exactly one phase, ticks that phase's task checkboxes, fills its ledger Result/evidence cells and Phase Record with real command output. Does not set phase `Status`, the frontmatter, or the Overall Plan Completion Status. |
| Validator | The Orchestrator, optionally a final read-only `Luna validate` worker (gpt-6-luna, medium) spawned by it | Session model / gpt-6-luna (reasoning_effort: medium) | After each phase, independently re-runs that phase's Mandatory ledger commands and compares `git diff` to the phase guardrails before accepting. After Phase 17, runs the full Standard Gate and sets `verification_status`. Never marks a user-performed check passed without user attestation. |

**Execution route (`/orch-luna` in the GitHub Copilot desktop app):**
- Start the Copilot session from the repository root and run `/orch-luna docs/plans/meal-plan-slot-cleanup/meal-plan-slot-cleanup-plan.md`.
- One worker per phase, strictly in order. Create each worker only after the previous phase has been reviewed and accepted. No parallel workers and no worktrees (branch child sessions share the checkout; the orchestrator must not edit files while a worker is active).
- Worker brief (self-contained): the plan path, "Specification & Overview" §1-§2 and Decisions & Change Log, the full phase section, and the instructions: follow the STOP rule; preserve unrelated changes; do not commit; do not touch other plans; report changed files, deviations, each Mandatory command with its real output, and blockers.
- Handoff review per phase (required, from `orch-luna` step 4): inspect `git diff` against the phase's Scope & Diff Guardrails, re-run every Mandatory ledger command yourself, and only then set the phase `Status: COMPLETED`, update `Total Phases Completed` and `current_phase`. A worker's reported result is not evidence. Send gaps back to a worker for the same phase before advancing.
- A phase whose STOP rule fires, or whose Phase 1 revalidation fails, sets plan `status: BLOCKED`; report the specific failed check to the user and do not start later phases.
- Phases 5-8 and 13-17 change shared drag/undo logic; review their diffs in full, not just the ledger output.
- After Phase 17: run `npm test`, `npm run lint`, `npm run build:web`, `npm run check:changelog` once more, set `verification_status` (`PASSED` only if every Mandatory row has real evidence; Optional and **Manual Validation:** rows stay PENDING with owner), and report. Do not commit unless the user asks.

### 4. Decisions & Change Log

| Decision | Source and date | Supersedes | Affected scope or acceptance criteria |
| --- | --- | --- | --- |
| D1. Bugs are fixed in a separate FINAL phase group (Phases 13-17) after the refactor and the comments. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phase order; Phase A and B must not change behavior. |
| D2. This plan runs after `meal-bank-drawer-redesign`. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phase 1 revalidation and STOP rule. |
| D3. A meal moved to a different slot via single-meal move lands at the END of the target slot (sortOrder = max+10 of target). Implemented server-side in `MealService.updateMeal` when date or mealType changes, the caller omits `sortOrder`, and the resulting date is non-null, using `getNextSortOrder`. | Assumption based on repo evidence (createMeal, handleDuplicateMeal and applySlotBatchAction all append), 2026-11-10 | None | Phase 14. |
| D4. Single-meal cross-slot SWAP: the two meals exchange slots AND exchange `sortOrder` values. | Assumption, 2026-11-10 | None | Phase 14. |
| D5. Undo/redo of move and swap restores date, mealType, mealTypeDefinitionId and sortOrder of every affected meal. New fields are optional so existing entries stay valid. `bank-transfer` behavior is unchanged. | Assumption, 2026-11-10 | None | Phase 15. |
| D6. A new undo action type `slot-batch` restores the exact pre-action state (meal id -> date, mealType, mealTypeDefinitionId, sortOrder) of all meals in both slots, applied with sequential `PATCH /api/meals/:id` calls that carry an explicit `sortOrder`. | Assumption, 2026-11-10 | None | Phase 16. |
| D7. "Insert here" becomes ONE undo step (a `composite` action). | Assumption, 2026-11-10 | None | Phase 17. |
| D8. The renderer tie-break becomes `sortOrder` ascending then `id` ascending by plain string comparison (`a < b`), matching Prisma `orderBy id`. Done inside the single shared comparator in Phase 4, because no test depends on `localeCompare` (grep at draft time found none). Phase 1 tests must use lowercase-alphanumeric ids only. | Assumption, 2026-11-10 | None | Phase 4. |
| D9. No changelog entry is added unless `npm run check:changelog` fails. Run it in Phases 1 and 17 and report. | Assumption, 2026-11-10 | None | Phases 1 and 17 ledgers. |
| D10. Day vs Week visible differences stay exactly as today: Day has no Duplicate, no `showMealDragPreview`, always a text "+ Add". Each view keeps its own drop-payload precedence (Day reads the drag payload from `dataTransfer` only on drop; Week reads `dataTransfer` then falls back to state). The hook is parameterized, not unified. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phases 5-8. |
| D11. Phase 16 extends the response of `PATCH /api/meals/slot-batch` with two additive fields, `affectedBefore` and `affectedAfter`. The renderer cannot reliably read source-slot rows from its week-scoped cache after an edge-flip. | Assumption based on repo evidence (cache is keyed by view range; `applySlotAction` has only the payload meal ids), 2026-11-10 | Refines D6 ("existing endpoints") | Phase 16; existing slot-batch route test must be updated. |
| D12. The FUTURE comment convention is `// FUTURE(<key>): ...` with `//   ` continuation lines. Keys: `recurring-meals`, `repeat-for-duration`, `meal-event`. No existing convention existed. Comments go above declarations, never inside JSX. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phase 12. |
| D13. Helpers live in `calendar.ts` (pure), `use-slot-drag.ts` (hook), `SlotParts.tsx` (shared components), `SlotActionMenu.tsx` (Week overflow menu) and `meal-payload.ts` (payload builder). All except `calendar.ts` are "to be created". | Assumption, 2026-11-10 | None | Phases 3-11. |
| D14. Rejected: unifying `getActiveDropPayload` precedence. Do not unify it; decided against because it is a behavior change. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phases 5-6. |
| D15. Rejected: renaming `onSwapMeals` or the DropIntentPopover `swap` label. Do not rename public props or labels; decided against because tests pin them. Add clarifying comments only (Phase 11). | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phase 11. |
| D16. Rejected: any graph library or dependency. Do not add one; decided against because future features are out of scope. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | All phases. |
| D17. Rejected: fixing bugs during the refactor. Do not fix C1-C5 in Phases 1-12; decided against because the user chose a separate final phase. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phases 1-12. |
| D18. Skipped: extracting `isSameDay(x, new Date())`. Do not extract it; decided against because one expression per view does not duplicate meaningful logic and `today` is deliberately computed once per render. | Assumption, 2026-11-10 | None | Phase 3. |
| D20. Keep Phase 10 (one meal payload builder for the six handlers). It stays test-first and skips any handler a test cannot reach. | User, 2026-11-10 | None | Phase 10 |
| D21. Execution route: this plan is run by `/orch-luna` in the GitHub Copilot desktop app (one gpt-6-luna worker per phase, orchestrator reviews and re-runs every Mandatory check) instead of `/orchestrate-implementation`. The orchestrator, not the worker, owns phase `Status`, counts and `verification_status`. `orch-luna` has no built-in validation stage, so the orchestrator validates per phase and after Phase 17. | User, 2026-11-10 | Roles & Delegation | Roles table and Execution route in §3; Phase Record wording unchanged. |
| D22. Phase 12 Task 14 grocery anchor corrected. The plan wrongly assumed `grocery-service.ts` had a `sourceMealIdsJson` row type; only `prep-list-service.ts` (and the shared types, schema.ts and archive schema) do. The grocery comment now anchors above `type GroceryListSnapshot` and describes the real `meal` label link. Found by the Phase 1 worker's relocation check; resolved 2026-11-10. | User, 2026-11-10 | Task 14 anchor and §2 symbol map | Phase 12; Phase 1 relocation check now expects the corrected anchor. |
| D23. Phase 1 may add exactly `.monthView` and `.weekView` CSS module selectors with `padding: 0`, matching the existing `.dayView` wrapper, after the new CSS guard found the two referenced classes missing. No other production or CSS changes are authorized by this amendment. | User authorization, 2026-11-10 | Phase 1 CSS guard stop rule and CSS prohibition | Phase 1 Task 5, allowed edits and verification. |
| D24. Phase 2 must characterize the observed current behavior when inserting a meal into a target slot with one existing meal: the dragged meal is PATCHed, but the reorder request is skipped because `reorderMealsInSlot` checks the captured pre-move `meals` array. Phase 17 must fix this stale-state guard and update the Phase 2 test to require the target-slot reorder and one composite undo action. | User, 2026-11-10 | Phase 2 Insert characterization and Phase 17 implementation | Phase 2 Task 4; Phase 17 Tasks 1 and 3. |
| D25. Resolve Phase 3 ledger checks against the accepted scope: verify inline `createEmptyMeal` removal only in DayView, WeekView and MonthView (the two page-level calls remain explicitly untouched by Task 6), and verify `meal-plan.module.css` retains only the previously accepted D23 diff rather than requiring a clean worktree path. | User, 2026-11-11 | Phase 3 Tasks 3-6 and scope guardrails | Phase 3 outcome ledger. |
| D26. Scope Phase 6's drag-primitive uniqueness check to `src/renderer/components/meal-plan`; the renderer-wide search also matches unrelated grocery-list and prep-list `clearDragState` functions. Verify the six shared primitives are defined only in `use-slot-drag.ts` and no longer in `WeekView.tsx`; the obsolete `getActiveDropPayload` should be absent from WeekView, not defined by the hook, whose API is `getDropPayload`. | Repository evidence, 2026-11-11 | Phase 6 primitive uniqueness verification | Phase 6 outcome ledger. |
| D27. Retain the post-render focus of `Add meal` when `SlotActionMenu` opens as an intentional accessibility improvement discovered during extraction; it differs from the original WeekView effect, which ran before the portal was mounted. `SlotActionMenu.test.tsx` verifies focus. Phase 13 also intentionally changed page `getOrderedSlotMeals` to delegate to `getSortedSlotMeals` so reorder follows displayed order (C5), covered by `meal-plan.slot-drop.test.tsx`. | User, 2026-11-11 | Phases 8-9 behavior-preserving expectation; Phase 13 C5 | `SlotActionMenu.tsx`, `SlotActionMenu.test.tsx`, `meal-plan.tsx`, and `meal-plan.slot-drop.test.tsx`. |
| D19. Skipped: moving `DuplicateMealAction` out of WeekView. Do not move it; decided against because only WeekView uses it (Day must not gain Duplicate), so extraction gives no benefit. | Assumption, 2026-11-10 | None | Phases 7-8. |

---

# Execution Plan & Handoffs

## Phase 1: Revalidate prerequisite, baseline, and component-level characterization tests
- **Status:** COMPLETED
- **Objective:** Prove the Meal Bank drawer work has landed, record a green baseline, and add tests that pin current behavior for slot ordering, 2+ meal slots in Day/Week/Month and the CSS-class rule. No production logic changes; the only allowed production edit is the D23 wrapper selectors.
- **Dependencies:** `meal-bank-drawer-redesign` finished (verified in Task 1).
- **Exit Deliverable:** Passing characterization tests that Phases 3-11 must keep green.

### Tasks
- [x] 1. REVALIDATION (read-only; STOP and report if any check fails; write nothing if it fails):
  - [x] a. Run `git status --short`. It must list NO entries under `src/renderer/components/meal-plan/`, `src/renderer/pages/meal-plan.tsx`, `src/main/`, or `src/renderer/lib/`. Uncommitted drawer work means it is unfinished.
  - [x] b. Run `git log --oneline -n 30`. Confirm at least one commit exists after `dd13490` touching the Meal Bank drawer. Record the commit hashes.
  - [x] c. Run `git grep -n "mealBankHandle" -- src/renderer/components/meal-plan/MealBankSidecar.tsx`. It must return at least one line.
  - [x] d. Run `git grep -n "Undo" -- src/renderer/pages/meal-plan.tsx`. Confirm that `deleteBankMeal` now shows a toast with an `action` labelled "Undo" (the drawer plan's Phase 4 deliverable).
  - [x] e. Read the plan `docs/plans/meal-bank-drawer-redesign/meal-bank-drawer-redesign-orchestrate-plan.md` Phase 4 and Phase 5 sections and confirm their stated deliverables exist in the code.
  - [x] f. If any of a-e fails, STOP and report which check failed. Do not proceed.
- [x] 2. Re-locate every symbol in the §2 Symbol map by name in the current files. Record the actual line numbers in the Phase Record. Note any symbol that moved, was renamed, or no longer exists. If a Phase 3-17 cited symbol no longer exists, STOP and report.
- [x] 3. Read `.github/copilot-instructions.md`, `docs/STYLE-GUIDE.md`, `docs/developer-guide.md` section 6, and the test files `DragPromptPaths.test.tsx`, `ProfileViews.test.tsx`, `WeekViewDragNav.test.tsx`, `use-meal-undo-redo.test.ts`, `src/renderer/pages/meal-plan.conflict-flow.test.tsx`.
- [x] 4. Baseline: run `npm test`, `npm run lint`, `npm run build:web`, `npm run check:changelog` and the best-effort `npx tsc --noEmit -p tsconfig.web.json`. Record pass/fail counts and any pre-existing tsc errors in the Phase Record. If `npm test`, `npm run lint` or `npm run build:web` is not green at baseline, STOP and report.
- [x] 5. Create `src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` (node environment, no jsdom pragma). It reads `meal-plan.module.css` and every non-test `.ts`/`.tsx` file in `src/renderer/components/meal-plan/` plus `src/renderer/pages/meal-plan.tsx` via `node:fs`. For every `styles.<name>` match (regex `/styles\.([A-Za-z0-9_]+)/g`) it asserts the CSS file contains a `.<name>` selector (regex `\.<name>(?![A-Za-z0-9_-])`). It reports all missing names in the failure message. Under D23, if the only missing names are `monthView` and `weekView`, add `.monthView, .weekView { padding: 0; }` to `meal-plan.module.css` (matching `.dayView`) and rerun the guard. If any other name is missing, STOP and report; do not make other CSS edits.
- [x] 6. Append to `src/renderer/lib/calendar.test.ts` a `describe("slot ordering")` block. Use lowercase-alphanumeric ids only (per D8). Build `EditableMeal` fixtures with a small local factory `makeMeal(id, type, date, sortOrder)` in the test file. Assert:
  - `mealsForDay` orders by meal-type order first, then ascending `sortOrder`.
  - Two meals with equal `sortOrder` in the same slot are ordered by ascending id (`"meal-1"` before `"meal-2"`).
  - `mealsForDay` does not mutate its input array.
  - `createMealSlots` returns one slot per enabled definition, in definition `sortOrder` order, each holding its meals in `sortOrder` order.
  - A meal whose type has no definition appears in an extra trailing slot.
  - A disabled definition appears only when a meal uses it.
  - Meals on other dates are excluded.
- [x] 7. Create `src/renderer/components/meal-plan/SlotCharacterization.test.tsx` (to be created; first line `// @vitest-environment jsdom`; copy the `profile`, meal fixtures, `render` wrapper with `TooltipProvider` and `createDataTransfer` patterns from `DragPromptPaths.test.tsx` into this file rather than importing across test files; extend the local `createDataTransfer` with `setDragImage: vi.fn()`). Fixtures: breakfast meals `meal-a` (sortOrder 10) and `meal-b` (sortOrder 20) passed to the views in REVERSED array order, plus dinner `meal-c`. Tests (names must include the quoted tags):
  - "DayView renders a 2+ meal slot in sortOrder order": `[data-meal-plan-drag-source="calendar-meal"]` text order is `Morning Toast`, `Morning Oats`, `Evening Soup`.
  - "WeekView renders a 2+ meal slot in sortOrder order": `[data-meal-id]` order is `meal-a`, `meal-b`, `meal-c`.
  - "DayView shows Manage and Drag only for 2+ meal slots": `Manage breakfast meals` and `Drag breakfast slot` exist; `queryByLabelText("Manage dinner meals")` and `queryByLabelText("Drag dinner slot")` are null; `queryByLabelText("Add breakfast meal")` is null (Day's text "+ Add" has no aria-label).
  - "DayView has no Duplicate control": `queryByRole("button", { name: /Duplicate/ })` is null. Add the Week counterpart: `Duplicate Morning Toast` exists.
  - "meal dragstart preview": firing `dragStart` on a Day meal card does NOT call `dataTransfer.setDragImage`; firing it on a Week meal card calls it exactly once.
  - "DayView drop precedence": `dragStart` a meal, call `dataTransfer.setDragRestriction(true)`, `dragOver` then `drop` on the empty dinner "Drop here" element. Assert `onDropPayload` was NOT called (Day reads the payload from `dataTransfer` only). Pins D10. The Week counterpart is already pinned by "WeekView uses the captured drag payload when drop data is unavailable" in `DragPromptPaths.test.tsx`; do not duplicate it.
  - "MonthView lists a 2+ meal slot in sortOrder order": render `MonthView` for `2026-04-22`, click the day button whose accessible name matches `/3 meals planned/` (the date cell holds breakfast×2 + dinner×1, so the aria text is `3 meals planned`), assert the popover rows (`styles.popoverMealRow`) text order, and assert the cell contains exactly 2 elements with class `styles.monthDot` (one dot per meal type, not per meal).
- [x] 8. Run each new test file with `npx vitest run <path>` against unchanged production logic (the D23 wrapper selectors are the only allowed production difference) and confirm all pass. If a test fails, re-read the production code and correct the TEST. Never edit production logic in this phase.
- [x] 9. Record in the Phase Record: the drawer commit hashes, baseline results, actual symbol line numbers.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Drawer work has landed (clean working tree for slot files, `mealBankHandle` present, bank-delete Undo present) | Mandatory | Task 1 commands a-d; outputs recorded in Phase Record | PASS — fresh Task 1 revalidation found no pre-existing slot-source changes; commit `ed35ec0`; handle and Undo evidence recorded below |
| Baseline is green before any change | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0; counts recorded | PASS — fresh restart baseline: `npm test` 128 files / 753 tests passed; `npm run lint`, `npm run build:web`, and `npm run check:changelog` passed. |
| CSS-class guard test passes | Mandatory | `npx vitest run src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` exits 0 | PASS — first run reported only `monthView` and `weekView`; applied the exact D23 selectors and reran successfully (1 test passed). |
| Slot-ordering characterization tests pass on unmodified code | Mandatory | `npx vitest run src/renderer/lib/calendar.test.ts` exits 0 | PASS — 1 file, 5 tests passed; no production logic changed. |
| Day/Week/Month 2+ meal characterization tests pass on unmodified code | Mandatory | `npx vitest run src/renderer/components/meal-plan/SlotCharacterization.test.tsx` exits 0 | PASS — 1 file, 8 tests passed; no production logic changed. |
| No production logic changed; CSS exception is limited to D23 | Mandatory | `git status --short` shows only the test files and `calendar.test.ts` edits allowed by Tasks 5-7, the plan, and `meal-plan.module.css`; `git diff -- src/renderer/components/meal-plan/meal-plan.module.css` contains only the `.monthView, .weekView { padding: 0; }` rule | PASS — the only production-file diff is the exact D23 wrapper rule; no logic changes. |
| Changelog check state reported (D9) | Mandatory | `npm run check:changelog` output recorded; no changelog edit made | PASS — fresh baseline `npm run check:changelog` passed for version 1.3.2; no changelog edit made. |
| Best-effort type check recorded | Optional | `npx tsc --noEmit -p tsconfig.web.json`; owner Implementer; list pre-existing errors | RECORDED — baseline exits 1 and post-edit check exits 2, both with 73 diagnostics across 23 files; no post-edit diagnostics reference changed test files. The errors are pre-existing and best-effort only. |

### Scope & Diff Guardrails
- Edit only the files named in Tasks 5-7 (plus the plan file for status) and the exact D23 CSS rule. No production logic changes.
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, or `meal-plan.module.css`, and do not modify any other plan under `docs/plans/`. Verify with `git status --short` (no matching paths).
- Fixture ids in new tests are lowercase-alphanumeric only (D8 precondition).

### Phase Record
- **Artifacts created/modified:** Created `src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` and `src/renderer/components/meal-plan/SlotCharacterization.test.tsx`; updated `src/renderer/lib/calendar.test.ts`; added only the D23 `.monthView, .weekView { padding: 0; }` rule to `meal-plan.module.css`; updated this plan's Phase 1 task/evidence record.
- **Revalidation:** Initial `git status --short` showed only the already-edited slot-cleanup plan, with no entries under the guarded source paths. `git log --oneline -n 30` found `ed35ec0 feat(meal-plan): redesign meal bank drawer and undo` after `dd13490`; `git show --stat ed35ec0` confirms changes to `MealBankSidecar.tsx`, its test, CSS, undo hook and meal-plan page. `mealBankHandle` appears at `MealBankSidecar.tsx:324,338,342,344`. `deleteBankMeal` now has the Undo toast at `meal-plan.tsx:1184-1250` (label at 1234; restore callback at 1237). Drawer plan Phases 4-5 are DONE; the current code contains the Undo restore path, and the CSS sweep has no unused `.mealBank*` selectors or unused `--meal-bank-*` variables; the Meal Bank reduced-motion block is at `meal-plan.module.css:465` (the other reduced-motion block at 1141 is for Week scrolling).
- **Symbol map re-location (current line numbers):** `DayView.tsx`: drag state 62-66; prev/next 68-78; clear/scheduled clear 88/94; drag-over predicate 102; meal/slot start 121/141; drop application 182; empty slot 250-341; stack 343-382; meal card 383-470; actions 471-521. `WeekView.tsx`: `DuplicateMealAction` 106; MIME 182; drag state 233-237; `changeWeek` 307; edge navigation 562; menu effects 646-712; clear/scheduled clear 725/735; drag predicate/payload 743/762; starts 765/789; menu open 832; drop application 851; board capture 875; empty slot 1046-1157; stack 1159-1200; meal card 1202-1352; actions 1353-1506; portal 1558-1614. `MonthView.tsx`: previous/next 73/80; popover type/context values 173-182; add button 388; meal row/key 410-411. `calendar.ts`: MIME 91; payload set/get 93/106; `MealSlot` 162; date/day helpers 644/649/652; slots 671; empty meal 742. `pages/meal-plan.tsx`: cache/slot helpers 698-784; reorder/patch 806/854; bank handlers 883-1237; save/move/swap 1253/1321/1385; slot/drop handlers 1495-1722; snapshot/toast/delete handlers 1752-1901; slot-manager meals 1955; duplicate 2087; Day/Week call sites 2351/2367. `use-meal-undo-redo.ts`: snapshot/action types 13-97; rebind 112; PATCH helper 196; undo/redo 321/412. `meal-service.ts`: next order 543; reorder 641; batch action 774; create/update 1025/1109; window stats 1490. Routes: reorder 167; slot-batch 197; meal PATCH 258. `api.ts`: create/reorder/batch 372/403/432. Other anchors: `rebuildMealTable` 563; archive schema 436; `MenuMeal` 4; `ChangeEntity` 3; corrected `GroceryListSnapshot` 136; prep `sourceMealIdsJson` row types 32/46. No required symbol was absent.
- **Fresh Task 1/2 restart:** Before Task 5 edits, `git status --short` showed only the already-edited slot-cleanup plan, with no slot-source changes and no existing CSS guard test. The fresh prerequisite and relocation checks passed: commit `ed35ec0 feat(meal-plan): redesign meal bank drawer and undo` is after `dd13490`; `git show --stat ed35ec0` includes the drawer TSX/CSS/test, undo hook and meal-plan page; `mealBankHandle` is present and `deleteBankMeal` includes its Undo action; drawer Phases 4 and 5 are DONE. D22 relocation was confirmed: grocery anchor is `type GroceryListSnapshot` in `grocery-service.ts:136`; `sourceMealIdsJson` belongs to prep-list rows at lines 32 and 46, not grocery-service.
- **Symbol map re-location (restart, current line numbers):** `DayView.tsx`: drag state 62-66; previous/next 70/76; clear/scheduled clear 88/94; `canHandleDragOver` 102; meal/slot drag start 121/141; `applyDropTarget` 182; empty-slot block 250-341; slot stack 343-382; meal card 383-470; actions 471-521. `WeekView.tsx`: `DuplicateMealAction` 106; MIME constant 182; drag state 233-237; `changeWeek` 307; edge-navigation scheduler 562; menu effects 646-712; clear/scheduled clear 725/735; predicate/payload 743/762; drag starts 765/789; menu open 832; drop application 851; board capture 875; empty-slot 1046-1157; stack 1159-1200; meal card 1202-1352; actions 1353-1506; portal 1560. `MonthView.tsx`: previous/next 73/80; popover profile/type/slot values 173-182; add control 394; popover row/key 410-411. `calendar.ts`: MIME 91; payload setter/getter 93/106; `MealSlot` 162; `isSameDay`/normalizer/day meals 644/649/652; slots 671; empty meal 742. `pages/meal-plan.tsx`: cache helper 698; slot predicate/order/order-application/identity/target resolution 710/726/732/767/784; reorder/patch 806/854; bank handlers (`moveMealToBank`, schedule, save, recipe draft/add, duplicate, delete) 883/933/976/1065/1102/1137/1184; `onSaveMeal` 1253; move/swap 1321/1385; slot action/insert/drop-intent/onDrop/onApplyPending 1495/1530/1569/1632/1722; snapshot/toast/delete handlers 1752/1786/1807/1858; slot manager 1955; duplicate 2087; Day/Week call sites 2353/2369. `use-meal-undo-redo.ts`: snapshot/action types 13-97; rebind 112; PATCH helper 196; undo/redo 321/412. `meal-service.ts`: next-order/reorder/batch/create/update/window stats 543/641/774/1025/1109/1490. `routes/meals.ts`: reorder/slot-batch/meal PATCH 167/197/258; `api.ts`: reorder/batch helpers 403/432. Other anchors: rebuild 563; archive schema 436; `MenuMeal` 4; `ChangeEntity` 3; corrected `GroceryListSnapshot` 136; prep source-id row types 32/46. Every cited symbol was found; the exact grocery exception is D22.
- **Fresh Task 4 baseline (rerun before edits):** `npm test` PASS (128 files, 753 tests); `npm run lint` PASS; `npm run build:web` PASS with existing Browserslist/chunk warnings; `npm run check:changelog` PASS for version 1.3.2. Best-effort `npx tsc --noEmit -p tsconfig.web.json` exits 1 with 73 diagnostics across 23 files; recorded as pre-existing and non-blocking per the plan.
- **Task 3 reading:** Read `.github/copilot-instructions.md`, all of `docs/STYLE-GUIDE.md`, `docs/developer-guide.md` §6, and the five required test files: `DragPromptPaths.test.tsx`, `ProfileViews.test.tsx`, `WeekViewDragNav.test.tsx`, `use-meal-undo-redo.test.ts`, and `meal-plan.conflict-flow.test.tsx`.
- **Tasks 5-8 validation:** The new CSS guard initially reported exactly `monthView` and `weekView`; added only the D23 `.monthView, .weekView { padding: 0; }` rule matching `.dayView`, then `npx vitest run src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` passed (1 test). `npx vitest run src/renderer/lib/calendar.test.ts` passed (1 file, 5 tests). `npx vitest run src/renderer/components/meal-plan/SlotCharacterization.test.tsx` passed (1 file, 8 tests). The first characterization run exposed a test-fixture mismatch: the drop-precedence case required an empty dinner slot while the shared fixture contained `meal-c`; after rereading DayView's empty-slot/drop implementation, only that test uses the breakfast subset, and the rerun passed. `npx eslint src/renderer/components/meal-plan/meal-plan-css-classes.test.ts src/renderer/components/meal-plan/SlotCharacterization.test.tsx src/renderer/lib/calendar.test.ts` passed. The orchestrator independently reran the CSS guard (1 test), calendar tests (5 tests), SlotCharacterization tests (8 tests), and the complete suite (130 files / 765 tests), lint, web build, and changelog check; all passed. Post-edit `npx tsc --noEmit -p tsconfig.web.json` exits 2 with the same 73 pre-existing diagnostics across 23 files, with no changed-test diagnostics. No production logic changed.
- **Decisions/deviations:** D22's grocery/prep anchors were revalidated. D23 was applied only after the guard found exactly the two authorized selectors. Characterization tests preserve existing behavior and use no production logic edits.
- **Next-phase context:** Phase 1 has been independently accepted. Phase 2 is the next sequential phase; the orchestrator owns its worker assignment and acceptance.

## Phase 2: Page-level characterization tests for drop, reorder and undo recording
- **Status:** COMPLETED
- **Objective:** Pin the current `onDropPayload` / `applyDropIntentAction` outcomes and the current undo recording (including today's incomplete behavior for C1-C4), so Phases 4, 11 and 13-17 can change code with a safety net.
- **Dependencies:** Phase 1 completed.
- **Exit Deliverable:** `src/renderer/pages/meal-plan.slot-drop.test.tsx` passing on unmodified code.

### Tasks
- [x] 1. Read `src/renderer/pages/meal-plan.conflict-flow.test.tsx` fully. Read the page's imports from `@/lib/api`, `use-meal-undo-redo`, `use-meal-types` and `DropIntentPopover` to learn exactly which exports must be mocked.
- [x] 2. Create `src/renderer/pages/meal-plan.slot-drop.test.tsx` (to be created; first line `// @vitest-environment jsdom`), modeled on the conflict-flow test:
  - Mock `@/lib/api` with `applySlotBatchAction`, `createMeal`, `createRecipe`, `fetchJson`, `listUnscheduledMeals` (resolves `[]` unless a test overrides it), `reorderSlotMeals`, all `vi.fn()`. Add any other export the page imports, discovered in Task 1.
  - Mock `use-server-config`, `config`, `toast-provider` as the conflict test does.
  - Mock `@/components/meal-plan/use-meal-undo-redo` with hoisted spies `recordAction`, `discardLast`, `undo`, `redo`.
  - Mock `use-meal-types` with one profile holding enabled definitions `breakfast`, `lunch`, `dinner` (ids `def-breakfast`, `def-lunch`, `def-dinner`).
  - Mock `DayView`, `MonthView`, `TrashDropZone`, `DuplicateMealModal`, `SlotManagerModal`, `MenuPrintExportModal`, `DeleteConfirmationModal` as null renderers; mock `EditModal` as the conflict test does.
  - Mock `WeekView` to store its latest props in a hoisted holder (`weekProps.current`) on every render and render null. Tests call `weekProps.current.onDropPayload(...)` inside `act`.
  - Mock `DropIntentPopover` to render nothing when `isOpen` is false and two buttons `Pick Swap` and `Pick Insert` (calling `onSelect("swap")` / `onSelect("insert")`) when `isOpen` is true.
  - Mock `MealBankSidecar` as null. Mocking inside a new test file is allowed; do not edit the real component or its test.
- [x] 3. `fetchJson` mock returns, for `/api/meals?...`, these meals (all with distinct `sortOrder`, ids lowercase): breakfast on 2026-05-18: `m1` (10), `m2` (20), `m3` (30); lunch on 2026-05-18: `l1` (10); dinner on 2026-05-18: none. Meal shape follows `mealFixture` in the conflict test. For `PATCH /api/meals/<id>` it returns `{ data: { id } }`. Wait for the holder to show 4 meals before acting.
- [x] 4. Write these tests (each name carries the tag):
  - "same-slot meal drop reorders": drop `m3` on target `{ kind: "meal", mealId: "m1", insertAfter: false }`. Expect `reorderSlotMeals` mock called with the normalized slot date ISO string, `"breakfast"`, `["m3","m1","m2"]`; `recordAction` called once with `type: "reorder"`, `previousOrderedIds: ["m1","m2","m3"]`, `nextOrderedIds: ["m3","m1","m2"]`; no PATCH call.
  - "same-slot drop that keeps order is a no-op": drop `m1` on `m2` with `insertAfter: false`. Expect no reorder call and no `recordAction`.
  - "[current behavior, changes in Phase 14] slot target move PATCH body": drop `m1` on `{ kind: "slot", slotDate: <2026-05-18T12:00:00.000Z>, slotType: "dinner" }`. Expect exactly one PATCH to `/api/meals/m1` whose parsed body has keys exactly `date`, `mealType`, `mealTypeDefinitionId` (no `sortOrder`), and `recordAction` called once with `type: "move"`.
  - "same-slot slot-target drop does nothing": drop `m1` on its own slot. Expect no PATCH, no `recordAction`.
  - "[current behavior, changes in Phase 14] cross-slot meal drop opens the popover; Swap": drop `m1` on `{ kind: "meal", mealId: "l1", insertAfter: false }`; expect no PATCH yet; click `Pick Swap`. Expect two PATCH calls (`m1` -> lunch slot, `l1` -> breakfast slot) with no `sortOrder`, and one `recordAction` with `type: "swap"`.
  - "[current behavior, changes in Phase 17] cross-slot Insert skips reorder for a one-meal target slot": same drop, click `Pick Insert`. Expect one PATCH for `m1`, no `reorderSlotMeals` call, and one `recordAction` with `type: "move"`. Phase 17 will update this test to require the lunch-slot reorder and one `composite` action containing the move then reorder actions.
  - "[current behavior, changes in Phase 16] slot drop on empty slot": payload `{ kind: "slot", slotDate, slotType: "breakfast", mealIds: ["m1","m2","m3"] }` onto slot `dinner` (empty). Expect `applySlotBatchAction` mock called once with `action: "move"` and no popover; `recordAction` NOT called.
  - "[current behavior, changes in Phase 16] slot drop on occupied slot opens the popover; Swap": same payload onto `lunch` (holds `l1`). Click `Pick Swap`. Expect `applySlotBatchAction` called with `action: "swap"`; `recordAction` NOT called.
  - "slot drop onto itself does nothing": no `applySlotBatchAction` call.
  - "bank meal schedules": payload `{ kind: "bank-meal", mealId: "b1" }` (make `listUnscheduledMeals` resolve one bank meal `b1`; use the response shape the page's `toBankMeal` expects) onto the dinner slot. Expect one PATCH to `/api/meals/b1` with `date`, `mealType: "dinner"`, `mealTypeDefinitionId: "def-dinner"`, `mealSubTypeDefinitionId: null`, and `recordAction` with `type: "bank-transfer"`.
- [x] 5. Run the new file with `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` against unmodified production code. If a test fails, re-read the page code and fix the TEST. Never edit production code.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Page-level drop/reorder/undo-recording behavior is pinned | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 on unmodified production code | PASS — 1 file, 10 tests passed. Per D24, the Phase 17-tagged case records the current behavior: move PATCH occurs, target reorder is skipped for a one-meal slot, and only the move action is recorded. |
| The 10 named scenarios exist | Mandatory | `git grep -c "^  it(" -- src/renderer/pages/meal-plan.slot-drop.test.tsx` prints a count >= 10 | PASS — `git grep --no-index -c "^  it(" -- src/renderer/pages/meal-plan.slot-drop.test.tsx` prints `10` (the file is untracked). |
| Tests that Phases 14, 16 and 17 will change are tagged | Mandatory | `git grep -n "current behavior, changes in Phase" -- src/renderer/pages/meal-plan.slot-drop.test.tsx` lists at least 5 lines | PASS — `git grep --no-index -n "current behavior, changes in Phase" -- src/renderer/pages/meal-plan.slot-drop.test.tsx` lists 5 tagged lines. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independent rerun: `npm test` 131 files / 775 tests passed; `npm run lint` exit 0; `npm run build:web` exit 0 with existing Browserslist/chunk-size warnings. |
| No production file changed | Mandatory | `git status --short` shows only the new test file (plus plan updates under `docs/plans/meal-plan-slot-cleanup/`) | PASS — Phase 2 added only `meal-plan.slot-drop.test.tsx` and updated this plan; Phase 1's allowed CSS rule and tests remain unchanged. |

### Scope & Diff Guardrails
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, `meal-plan.module.css`, or any other plan under `docs/plans/`. Verify with `git status --short` (no matching paths).
- Test-only phase. Mock children inside the new test file; never edit real components.

### Phase Record
- **Artifacts created/modified:** Added `src/renderer/pages/meal-plan.slot-drop.test.tsx`; updated this plan's Phase 2 task and evidence records. No production code changed.
- **Decisions/deviations:** D24 records current behavior for inserting into a one-meal target slot: the move PATCH occurs, but the reorder is skipped because the eligibility check uses the captured pre-move `meals` array. Phase 17 will fix that stale-state issue and update the tagged test to require a target-slot reorder and a single composite undo action.
- **Validation:** `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` passed (1 file, 10 tests); independent `npm test` passed (131 files, 775 tests); `npm run lint` passed; `npm run build:web` passed (existing Browserslist and chunk-size warnings). Scenario count is 10 and 5 phase-change cases are tagged. `git diff --check` passed. No commit.
- **Next-phase context:** Phase 3 is the next sequential phase. Phase 17 must update the D24-tagged Insert scenario after correcting the reorder guard.

## Phase 3: Pure helpers in calendar.ts and removal of small duplications and dead code
- **Status:** COMPLETED
- **Objective:** Add small pure helpers to `calendar.ts` (tests first) and replace duplicated expressions in DayView, WeekView and MonthView. Remove dead code. Behavior unchanged.
- **Dependencies:** Phase 2 completed.
- **Exit Deliverable:** `calendar.ts` exports the helpers below; the greps in the ledger hold.

### Tasks
- [x] 1. In `src/renderer/lib/calendar.test.ts` add unit tests (written before the helpers) for each new helper listed in Task 2.
- [x] 2. In `src/renderer/lib/calendar.ts` add these exports. Verify with `git grep` that none of the names already exists; if one does, STOP:
  - `export const MEAL_PLAN_DRAG_MIME_TYPE` (change the existing non-exported const at ≈line 91 to exported; keep its value).
  - `hasMealPlanDragTypes(dataTransfer: DataTransfer): boolean` returns true when `Array.from(dataTransfer.types ?? [])` includes `MEAL_PLAN_DRAG_MIME_TYPE` or `"text/plain"`.
  - `createEmptyMealForSlot(day: Date, type: CalendarMealType, mealTypes: MealTypeDefinitionPayload[]): EditableMeal` returns `createEmptyMeal(new Date(day), type, mealTypes.find((definition) => definition.slug === type) ?? null)`.
  - `isProfileMuted(highlightedProfileId: string | null | undefined, profileId: string): boolean` returns `highlightedProfileId != null && profileId !== highlightedProfileId`.
  - `getMealRenderKey(meal: EditableMeal): string` returns ``meal.id || `${meal.type}-${meal.date.toISOString()}-${meal.name}` ``.
  - `shiftCalendarDays(date: Date, days: number): Date` returns a copy with `setDate(getDate() + days)`.
  - `shiftCalendarMonths(date: Date, months: number): Date` returns a copy with `setDate(1)` first, then `setMonth(getMonth() + months)`.
- [x] 3. DayView.tsx: replace the inline MIME string in `canHandleDragOver` with `hasMealPlanDragTypes(event.dataTransfer)` (keep the `isApplyingDrop`/`activePayload` checks); replace both `onAddMeal(createEmptyMeal(...))` calls with `createEmptyMealForSlot(date, type, mealTypes)`; replace `isMuted` with `isProfileMuted(highlightedProfileId, profileContext.profile.id)`; replace the meal `key` with `getMealRenderKey(meal)`; replace `prev`/`next` bodies with `setDate(shiftCalendarDays(date, -1))` and `setDate(shiftCalendarDays(date, 1))`.
- [x] 4. WeekView.tsx:
  - Delete the local `MEAL_PLAN_DRAG_MIME` constant.
  - Use `hasMealPlanDragTypes` in `canHandleDragOver` and in `onBoardDragOverCapture` (keep `hasRecognizedDragType` as the result of the helper).
  - Replace the four `createEmptyMeal(...)` sites (empty-slot button, icon "+" button, text "+ Add" button, menu item; the menu item passes `menuTypes`) with `createEmptyMealForSlot`.
  - Replace both `isMuted` computations with `isProfileMuted`; replace the meal `key` with `getMealRenderKey`.
  - Replace `changeWeek`'s date arithmetic with `shiftCalendarDays(date, offset)`; remove the unused `return true;` so `changeWeek` returns nothing.
  - Replace the offset arithmetic inside `scheduleEdgeNavigation` with `shiftCalendarDays(date, offset)`.
- [x] 5. MonthView.tsx:
  - Replace `prevMonth`/`nextMonth` bodies with `setDate(shiftCalendarMonths(date, -1))` / `(date, 1)`.
  - Replace the `createEmptyMeal(...)` call with `createEmptyMealForSlot(popover.date, slot.type, popoverMealTypes)`.
  - Replace `isMuted` with `isProfileMuted`; replace the row `key` with `getMealRenderKey(meal)`.
  - Remove the redundant `popoverMeals` and the duplicate `getMealTypeProfileContext` call: compute `popoverProfileContext` once, set `popoverMealTypes = popoverProfileContext?.mealTypes ?? []`, and replace `popoverMeals.length === 0` with `popoverSlots.every((slot) => slot.meals.length === 0)`. Keep the `mealsForDay` import (still used for `cellMeals`).
- [x] 6. pages/meal-plan.tsx: delete the `dragDisabled={false}` props on `<DayView>` and `<WeekView>` (equal to the components' default). Do not change anything else in this file.
- [x] 7. Do not extract `isSameDay(x, new Date())` (D18).
- [x] 8. Run the Phase 1 and Phase 2 test files plus the whole suite.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| New helpers are unit-tested and exported | Mandatory | `npx vitest run src/renderer/lib/calendar.test.ts` exits 0; `git grep -n "MEAL_PLAN_DRAG_MIME_TYPE\|hasMealPlanDragTypes\|createEmptyMealForSlot\|isProfileMuted\|getMealRenderKey\|shiftCalendarDays\|shiftCalendarMonths" -- src/renderer/lib/calendar.ts` shows an exported definition of each of the 7 names | PASS — 1 file, 12 tests passed; `calendar.ts` defines/exports all seven names. |
| MIME string appears in exactly one non-test renderer source file | Mandatory | `git grep -l --untracked "application/x-local-recipe-book-meal-plan-drag" -- src/renderer ":(exclude)*.test.ts" ":(exclude)*.test.tsx"` prints exactly `src/renderer/lib/calendar.ts` | PASS — the command prints only `src/renderer/lib/calendar.ts`. |
| No calendar view builds an empty meal inline | Mandatory | `git grep -n "createEmptyMeal(" -- src/renderer/components/meal-plan/DayView.tsx src/renderer/components/meal-plan/WeekView.tsx src/renderer/components/meal-plan/MonthView.tsx` prints nothing | PASS — no inline `createEmptyMeal` calls remain in DayView, WeekView or MonthView. The two separate page-level calls at `meal-plan.tsx:2190` (global Add Meal) and `:2639` (slot manager) are unchanged per Task 6 and D25. |
| No inline muted/key/shift arithmetic remains in views | Mandatory | `git grep -n "highlightedProfileId != null" -- src/renderer/components` prints nothing; `git grep -n "meal.date.toISOString()}-" -- src/renderer/components` prints nothing | PASS — neither command prints a match in `src/renderer/components`. |
| Characterization tests from Phases 1-2 and all existing tests still pass | Mandatory | `npm test` exits 0 | PASS — independent `npm test`: 131 files and 782 tests passed; independent targeted Phase 1-3 run: 4 files and 31 tests passed, including calendar, CSS guard, view and page characterization tests. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — `npm test`, `npm run lint`, and `npm run build:web` all exited 0 (131 files / 782 tests). The web build reported existing Browserslist and chunk-size warnings. |
| CSS rule unchanged | Mandatory | `git diff -- src/renderer/components/meal-plan/meal-plan.module.css` contains only the previously accepted `.monthView, .weekView { padding: 0; }` rule | PASS — the diff contains only the accepted Phase 1 D23 rule; Phase 3 made no CSS edit. |
| **Manual Validation:** user visual smoke (see UI Validation) | Optional | User runs `npm run dev` and attests; owner: user; not claimed by any agent | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `calendar.ts`, `calendar.test.ts`, `DayView.tsx`, `WeekView.tsx`, `MonthView.tsx`, and the two `dragDisabled={false}` lines in `pages/meal-plan.tsx`.
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, `meal-plan.module.css`, or any other plan under `docs/plans/`.
- Do not add Duplicate, `showMealDragPreview` or any behavior to DayView. Do not change aria-labels, `data-*` attributes or class names.

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Day, Week and Month with a slot holding 2+ meals: previous/next navigation (Month goes to day 1 of the adjacent month), Add, profile muting, today highlight.
- **Requested measurements:** None. Compare against pre-phase behavior.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. jsdom tests cover DOM, aria and class structure only. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** `src/renderer/lib/calendar.ts`, `src/renderer/lib/calendar.test.ts`, `src/renderer/components/meal-plan/DayView.tsx`, `WeekView.tsx`, `MonthView.tsx`, and the two specified prop removals in `src/renderer/pages/meal-plan.tsx`. Preserved accepted Phase 1/2 files and changes.
- **Decisions/deviations:** Added seven helper tests before implementation; the pre-implementation run failed only those seven new cases, then the post-implementation calendar suite passed. No `isSameDay` extraction or CSS edit. D25 narrows the no-inline-empty-meal check to the three calendar views and verifies the accepted D23 CSS diff instead of requiring a clean worktree path; the two page-level empty-meal calls remain unchanged per Task 6.
- **Independent validation:** `npm test` passed (131 files / 782 tests); `npm run lint` passed; `npm run build:web` passed with existing Browserslist/chunk-size warnings; `npx vitest run src/renderer/lib/calendar.test.ts src/renderer/components/meal-plan/meal-plan-css-classes.test.ts src/renderer/components/meal-plan/SlotCharacterization.test.tsx src/renderer/pages/meal-plan.slot-drop.test.tsx` passed (4 files / 31 tests). All Phase 3 symbol, MIME, view-duplication, CSS diff and `git diff --check` validations passed. No commit.
- **Next-phase context:** Phase 4 centralizes slot ordering and identity; it is the next sequential phase. The D8 id tie-break behavior lands there.

## Phase 4: Single source for slot ordering and slot identity
- **Status:** COMPLETED
- **Objective:** Define slot ordering (comparator), slot identity (`isSameSlot`, `isMealInSlot`) and the pure reorder helpers once in `calendar.ts`. The page and `mealsForDay` use them. Behavior is preserved, except the tie-break change D8.
- **Dependencies:** Phase 3 completed.
- **Exit Deliverable:** `compareSlotMeals`, `isMealInSlot`, `isSameSlot`, `filterSlotMeals`, `getSortedSlotMeals`, `applySlotOrder`, `resolveDropTargetSlot`, `insertMealIdRelative` exported from `calendar.ts`. Phase 13 will switch the page from `filterSlotMeals` to `getSortedSlotMeals`.

### Tasks
- [x] 1. Write unit tests first in `calendar.test.ts`:
  - `compareSlotMeals` orders by ascending `sortOrder`, then ascending id by plain string comparison. Use ids `"B-meal"` and `"a-meal"` with equal sortOrder: `"B-meal"` sorts first, matching Prisma `orderBy id`. This pins D8.
  - `isSameSlot(dateA, typeA, dateB, typeB)` is true only when types are equal and the calendar day matches (times of day ignored; use dates `2026-05-18T01:00` and `2026-05-18T23:00` local).
  - `isMealInSlot(meal, date, type)`.
  - `filterSlotMeals` preserves input order and filters by slot.
  - `getSortedSlotMeals` sorts by `compareSlotMeals`.
  - `applySlotOrder` reproduces the page's `applySlotOrderToMeals` behavior: slot members are rewritten in the given id order with `sortOrder = (position+1)*10`, positions of other meals untouched.
  - `resolveDropTargetSlot` returns the normalized slot for a slot target, the target meal's normalized slot for a meal target, and null for an unknown meal id.
  - `insertMealIdRelative(orderedIds, draggedId, targetId, insertAfter)` removes `draggedId`, finds `targetId` in the remainder (returns null if absent), and inserts at `index` or `index+1`.
- [x] 2. In `calendar.ts` add, moving logic from the page (copy exact semantics, then delete the page copies in Task 4):
  - `compareSlotMeals(left: EditableMeal, right: EditableMeal): number` = `left.sortOrder - right.sortOrder || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)`.
  - `isSameSlot(leftDate: Date, leftType: CalendarMealType, rightDate: Date, rightType: CalendarMealType): boolean` = `leftType === rightType && isSameDay(leftDate, rightDate)`.
  - `isMealInSlot(meal, slotDate, slotType)` = `isSameSlot(meal.date, meal.type, slotDate, slotType)`.
  - `filterSlotMeals(sourceMeals, slotDate, slotType)` = `sourceMeals.filter((meal) => isMealInSlot(meal, slotDate, slotType))` (unsorted on purpose in Phase A).
  - `getSortedSlotMeals(sourceMeals, slotDate, slotType)` = `filterSlotMeals(...).sort(compareSlotMeals)` (the filter returns a new array, so the input is never mutated).
  - `applySlotOrder(sourceMeals, slotDate, slotType, orderedIds)` = the body of the page's `applySlotOrderToMeals`.
  - `resolveDropTargetSlot(target: MealPlanDropTarget, sourceMeals: EditableMeal[])` = the body of the page's function of the same name.
  - `insertMealIdRelative(...)` as specified in Task 1.
- [x] 3. In `mealsForDay` replace the final two sort keys with `compareSlotMeals(left, right)` after the type-order comparison. This is the only intended behavior change (D8).
- [x] 4. In `pages/meal-plan.tsx`:
  - Delete `isMealInSlot`, `applySlotOrderToMeals`, `isSameSlotIdentity` and `resolveDropTargetSlot` and import the `calendar.ts` versions. Rename call sites: `applySlotOrderToMeals` -> `applySlotOrder`, `isSameSlotIdentity` -> `isSameSlot`.
  - Keep a local `getOrderedSlotMeals` as a one-line wrapper over `filterSlotMeals` with the comment `// Unsorted on purpose in Phase A (cache order). Phase 13 switches this to getSortedSlotMeals.`
  - Replace the inline same-slot comparisons in `onMoveMeal` and `onSwapMeals` with `isSameSlot(...)`.
  - Replace the duplicated "remove dragged id, find target, splice" blocks in `onSwapMeals` (same-slot branch) and `insertMealIntoTargetSlot` with `insertMealIdRelative`. Keep the `draggedIndex < 0 || targetIndex < 0` early return in `onSwapMeals`, and keep the `targetIndex < 0 -> return` behavior (a null result returns).
- [x] 5. Do not change which function the page uses for ordering in any other way, and do not fix C1-C5.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| New slot helpers are unit-tested | Mandatory | `npx vitest run src/renderer/lib/calendar.test.ts` exits 0 | PASS — 1 file, 20 tests passed after implementation; the test-first run had 8 new failures and 12 existing passes before implementation. |
| Page behavior unchanged | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx src/renderer/pages/meal-plan.conflict-flow.test.tsx` exits 0 | PASS — both page suites passed; combined with calendar tests, 3 files / 34 tests passed. |
| Slot ordering is defined once | Mandatory | `git grep -n "localeCompare(right.id)" -- src/renderer` prints nothing; `git grep -n "compareSlotMeals" -- src/renderer ":(exclude)*.test.ts"` shows exactly one definition (`calendar.ts`) and uses in `mealsForDay` and `getSortedSlotMeals` | PASS — no `localeCompare(right.id)` remains; `compareSlotMeals` is defined once in `calendar.ts` and used by `getSortedSlotMeals` and `mealsForDay`. |
| Slot identity is defined once | Mandatory | `git grep -n "isSameSlotIdentity\|const isMealInSlot\|const applySlotOrderToMeals" -- src/renderer/pages/meal-plan.tsx` prints nothing; `git grep -n "export const isSameSlot\|export const isMealInSlot" -- src/renderer/lib/calendar.ts` shows the canonical helpers | PASS — no page-local identity/order helpers remain; `isSameSlot` and `isMealInSlot` are each defined once in `calendar.ts`. The original renderer-wide pattern also matched the required exported `isMealInSlot` definition and was narrowed to check for stale page-local definitions. |
| The remove-dragged/find-target/splice block exists once | Mandatory | `git grep -n "splice(insertionIndex" -- src/renderer` prints only the line inside `insertMealIdRelative` in `calendar.ts` | PASS — the only match is `calendar.ts` inside `insertMealIdRelative`. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — `npm test` passed (131 files / 790 tests); `npm run lint` passed; `npm run build:web` passed with existing Browserslist and chunk-size warnings. |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*` or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/`; CSS diff contains only accepted D23 rule | PASS — no MealBank files or other plans are changed. Per D25, `meal-plan.module.css` is verified against the accepted baseline; its only diff is `.monthView, .weekView { padding: 0; }`, and Phase 4 made no CSS edit. |

### Scope & Diff Guardrails
- Do not sort in the page's `getOrderedSlotMeals` yet (Phase 13). Do not change `createMealSlots`' meal-type logic.
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, `meal-plan.module.css`, or any other plan.

### Phase Record
- **Artifacts created/modified:** Updated `src/renderer/lib/calendar.ts` and `src/renderer/lib/calendar.test.ts`; updated `src/renderer/pages/meal-plan.tsx`; updated this Phase 4 task/evidence record. No other files were edited for Phase 4.
- **Decisions/deviations:** D8 applied in `compareSlotMeals` using plain string id comparison. Narrowed the slot-identity grep to the page because the original renderer-wide pattern also matched the required canonical exported helper. The forbidden-path check carries forward the accepted D23 CSS-only change, as clarified by D25; no CSS was edited in Phase 4. No C1-C5 behavior was changed.
- **Validation:** Test-first `npx vitest run src/renderer/lib/calendar.test.ts` failed as expected before implementation (8 new cases failed; 12 existing passed). The orchestrator independently ran `npx vitest run src/renderer/lib/calendar.test.ts src/renderer/pages/meal-plan.slot-drop.test.tsx src/renderer/pages/meal-plan.conflict-flow.test.tsx` (3 files / 34 tests passed), `npm test` (131 files / 790 tests passed), `npm run lint`, and `npm run build:web` (existing Browserslist and chunk-size warnings). Comparator, canonical identity, splice, forbidden-path and accepted D23 CSS-diff checks passed; `git diff --check` passed. No commit.
- **Next-phase context:** Phase 5 is next and creates the shared drag hook, adopting it in DayView first.

## Phase 5: Shared slot drag hook, adopted by DayView
- **Status:** COMPLETED
- **Objective:** Create `use-slot-drag.ts` holding the drag state and handlers duplicated between Day and Week, and make DayView use it. WeekView is unchanged in this phase.
- **Dependencies:** Phase 4 completed.
- **Exit Deliverable:** `src/renderer/components/meal-plan/use-slot-drag.ts` (to be created) with the API below; DayView has no local drag state or drag handlers.

### Tasks
- [x] 1. Re-read `DayView.tsx` drag code: state (`draggedPayload`, `dropTargetKey`, `isApplyingDrop`), `clearDragState`, `scheduleClearDragState` (double `requestAnimationFrame`), `canHandleDragOver`, `onDragStartMeal`, `onDragStartSlot`, `applyDropTarget`, plus all `onDragOver`/`onDrop`/`onDragLeave` handlers on the empty drop-hint div, the empty "+ Add" button, the slot-stack container and the meal card.
- [x] 2. Create `src/renderer/components/meal-plan/use-slot-drag.ts` exporting `useSlotDrag(options)`. Use these exact local names so the ledger greps hold: `clearDragState`, `scheduleClearDragState`, `canHandleDragOver`, `onDragStartMeal`, `onDragStartSlot`, `applyDropTarget`.
  - **Options:** `dragDisabled: boolean`; `onDropPayload: (payload, target, anchor) => Promise<void>`; `dropPayloadSource: "transfer" | "transfer-then-state"`; `showMealDragPreview: boolean`; `trackInsertAfter: boolean`; optional `onClear?: () => void`; optional `onBeforeApply?: () => void`; optional `onSlotDragStart?: () => void`.
  - **Returns:**
    - Values and setters: `draggedPayload`, `setDraggedPayload`, `dropTargetKey`, `setDropTargetKey`, `dropInsertAfter`, `isApplyingDrop`, `canStartDrag` (= `!isApplyingDrop && !dragDisabled`), `draggedMealId` (payload.kind "meal" id or null), `draggedSlotMealIds` (Set for kind "slot" or null).
    - Functions: `clearDragState`, `scheduleClearDragState`, `canHandleDragOver(event, activePayload)`, `getDropPayload(event)`, `onDragStartMeal(event, meal)`, `onDragStartSlot(event, slotMeals, slotDate, slotType)`, `applyDropTarget(payload, target, anchor)`.
    - Drop-prop factories: `getSlotContainerDropProps({ targetKey, slotDate, slotType, clearInsertAfterOnLeave })`, `getSlotEmptyButtonDropProps({ targetKey, slotDate, slotType })`, `getMealDropProps({ meal, targetKey })`.
  - **Behavior requirements** (copied from today's code):
    - `clearDragState` calls `onClear?.()`, then sets payload null, target key null, insertAfter null, `isApplyingDrop` false.
    - `scheduleClearDragState` runs `clearDragState` after two nested `requestAnimationFrame` callbacks.
    - `canHandleDragOver`: false if `isApplyingDrop`; true if `activePayload`; else `hasMealPlanDragTypes(event.dataTransfer)`.
    - `getDropPayload(event)`: `"transfer"` returns `getMealPlanDragPayload(event.dataTransfer)`; `"transfer-then-state"` returns that result `?? draggedPayload`. This preserves each view's current precedence exactly (D10, D14). Do not unify.
    - `onDragStartMeal`: if `!meal.id || isApplyingDrop || dragDisabled` then `preventDefault()` and return. Otherwise set `effectAllowed = "move"`, `setMealPlanDragPayload(dt, {kind:"meal", mealId})`, `setDraggedPayload(...)`, and only when option `showMealDragPreview` is true call `showMealDragPreview(dt, { name, subTypeName: meal.mealSubTypeDefinition?.name ?? null })`.
    - `onDragStartSlot`: copy DayView's logic (guards for `< 2` meals and `< 2` ids, payload `{kind:"slot", slotDate: slotDate.toISOString(), slotType, mealIds}`, `showSlotDragPreview` with title `Dragging N <type> meals`, names line of the first 3 names joined with ` • `, meta line ``${slotDate.toLocaleDateString()}${suffix}``). Call `onSlotDragStart?.()` after setting `effectAllowed`.
    - `applyDropTarget`: return if `isApplyingDrop`; call `onBeforeApply?.()`; `setIsApplyingDrop(true)`; `await onDropPayload(...)`; in `finally` call `clearDragState()`.
    - `getSlotContainerDropProps` returns `{ onDragLeave, onDragOver, onDrop }`:
      - `onDragLeave` clears `dropTargetKey` only if it equals `targetKey`, and also sets `dropInsertAfter` null when `clearInsertAfterOnLeave` is true.
      - `onDragOver`: `activePayload = draggedPayload ?? transferPayload`; if `!canHandleDragOver` return; else `preventDefault()`, `dropEffect = "move"`, `setDropTargetKey(targetKey)`, and `setDraggedPayload(activePayload)` when it is non-null.
      - `onDrop`: `preventDefault()`; `payload = getDropPayload(event)`; if null return (no scheduled clear); else `applyDropTarget(payload, {kind:"slot", slotDate: slotDate.toISOString(), slotType}, {x: event.clientX, y: event.clientY})`.
    - `getSlotEmptyButtonDropProps` returns `{ onDragOver, onDrop }` (no `onDragLeave`):
      - `onDragOver` uses only the transfer payload for `activePayload`, otherwise the same as the container.
      - `onDrop`: `payload = getDropPayload(event)`; if null call `scheduleClearDragState()` and return; else `preventDefault()` and `applyDropTarget` as above.
    - `getMealDropProps` returns `{ onDragLeave, onDragOver, onDrop }`:
      - `onDragLeave` clears the key if it matches, and sets `dropInsertAfter` null only when `trackInsertAfter` is true.
      - `onDragOver` uses `draggedPayload ?? transferPayload`; returns if `!canHandleDragOver`; returns if the payload is `kind: "meal"` with `mealId === meal.id`; computes `insertAfter = isInsertAfterPointer(event.clientY, event.currentTarget.getBoundingClientRect())` only when `trackInsertAfter` is true; calls `preventDefault()` and `stopPropagation()`; sets `dropEffect = "move"`, the key, `dropInsertAfter` (only when tracking) and `setDraggedPayload` when non-null.
      - `onDrop` calls `preventDefault()` and `stopPropagation()`; computes `insertAfter` from the pointer (always); `payload = getDropPayload(event)`; if null call `scheduleClearDragState()` and return; else `applyDropTarget(payload, {kind:"meal", mealId: meal.id, insertAfter}, anchor)`.
- [x] 3. Rewrite DayView to call `useSlotDrag({ dragDisabled, onDropPayload, dropPayloadSource: "transfer", showMealDragPreview: false, trackInsertAfter: false })` and delete its local drag state and handlers. The empty drop-hint div and the slot-stack container spread `getSlotContainerDropProps({ targetKey: emptyTargetKey, slotDate: date, slotType: type, clearInsertAfterOnLeave: false })`. The empty "+ Add" button spreads `getSlotEmptyButtonDropProps(...)`. Meal cards spread `getMealDropProps(...)`. `draggable` uses `canStartDrag`; `onDragStart={(e) => onDragStartMeal(e, meal)}`; `onDragEnd={scheduleClearDragState}`; the slot drag handle uses `onDragStartSlot(event, slotMeals, date, type)`.
- [x] 4. DayView's DOM, aria-labels, `data-meal-plan-drag-source`, class strings and visible behavior must not change. Do not add `showMealDragPreview` or Duplicate to Day.
- [x] 5. Add `src/renderer/components/meal-plan/use-slot-drag.test.tsx` (to be created; jsdom pragma): render a tiny harness component using the hook with `dropPayloadSource: "transfer"` and assert `scheduleClearDragState` clears after two animation frames (use fake timers), `applyDropTarget` ignores a second call while applying, and `getDropPayload` returns null when transfer data is empty (transfer mode) but returns the state payload in `"transfer-then-state"` mode.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Hook behavior is unit-tested | Mandatory | `npx vitest run src/renderer/components/meal-plan/use-slot-drag.test.tsx` exits 0 | PASS — independently reran the focused four-file command; 4 files / 51 tests passed. |
| DayView behavior unchanged | Mandatory | `npx vitest run src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/SlotCharacterization.test.tsx` exits 0 | PASS — independently reran the focused four-file command; Day preview/aria/data/class assertions remain green (51 tests total). |
| DayView no longer defines drag state or handlers | Mandatory | `git grep -n "useState<MealPlanDragPayload\|const clearDragState\|const scheduleClearDragState\|const applyDropTarget\|const onDragStartMeal\|const onDragStartSlot" -- src/renderer/components/meal-plan/DayView.tsx` prints nothing | PASS — `git grep --untracked -n -E "useState<MealPlanDragPayload|const clearDragState|const scheduleClearDragState|const applyDropTarget|const onDragStartMeal|const onDragStartSlot" -- src/renderer/components/meal-plan/DayView.tsx` printed nothing. |
| Day's drag primitives are defined once outside WeekView | Mandatory | `git grep -n "const scheduleClearDragState" -- src/renderer ":(exclude)*.test.tsx"` prints exactly one line in `use-slot-drag.ts` plus one in `WeekView.tsx` (Week is adopted in Phase 6) | PASS — the untracked-aware grep printed exactly `use-slot-drag.ts:54` and `WeekView.tsx:731`. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently reran: `npm test` 132 files / 793 tests; lint exit 0; web build exit 0 (existing Browserslist and chunk-size warnings). |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*` or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/`; CSS diff contains only accepted D23 rule | PASS — independently verified no MealBank files or other plan paths changed. Per D25, `meal-plan.module.css` is verified against the accepted baseline; its only diff is `.monthView, .weekView { padding: 0; }`, and Phase 5 made no CSS edit. |
| **Manual Validation:** user drags a meal within a Day slot, to another slot, drags the whole slot via the handle | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: new `use-slot-drag.ts`, new `use-slot-drag.test.tsx`, `DayView.tsx`.
- Do not edit `WeekView.tsx` in this phase. Do not edit Meal Bank files, CSS or other plans.

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Day view with a 2+ meal slot: drag a meal within the slot (insert indicator via drop-target highlight), drag to an empty slot ("Drop here"), drag the whole slot via "Drag entire slot", Add, Manage; drag a Meal Bank card into the slot.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. jsdom tests do not exercise real pointer drag-and-drop. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** Created `src/renderer/components/meal-plan/use-slot-drag.ts` and `use-slot-drag.test.tsx`; refactored DayView to use the hook; updated only Phase 5 task/evidence records here. Preserved Phase 3 DayView edits and accepted changes in other files.
- **Decisions/deviations:** No deviations. Preserved D10/D14's transfer-only payload precedence for Day; Day uses no meal drag preview and gains no Duplicate control. WeekView, CSS, Meal Bank files and other plans were not edited for Phase 5.
- **Validation:** `npx vitest run src/renderer/components/meal-plan/use-slot-drag.test.tsx src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/SlotCharacterization.test.tsx` passed (4 files / 51 tests). `npm test` passed (132 files / 793 tests); `npm run lint` passed; `npm run build:web` passed with existing Browserslist and chunk-size warnings. The DayView drag-state grep printed no matches; the schedule-clear grep found only `use-slot-drag.ts` and the not-yet-refactored `WeekView.tsx`. `git diff --check` passed, and the only CSS diff remains the accepted D23 rule. Best-effort `npx tsc --noEmit -p tsconfig.web.json` exits 2 with 77 diagnostic lines; none reference Phase 5 files.
- **Next-phase context:** Phase 6 makes WeekView use the hook, layering auto-scroll, edge-flip and slot-menu closing through `onClear`, `onBeforeApply` and `onSlotDragStart`.

## Phase 6: WeekView adopts the shared drag hook
- **Status:** COMPLETED
- **Objective:** Remove Week's duplicate drag state/handlers and use `useSlotDrag`. Auto-scroll, edge-flip, scroll shadows and the slot menu stay in WeekView and attach through hook options.
- **Dependencies:** Phase 5 completed.
- **Exit Deliverable:** WeekView has no local `draggedPayload`/`dropTargetKey`/`dropInsertAfter`/`isApplyingDrop` state and no copy of the drag handlers.

### Tasks
- [x] 1. In WeekView call `useSlotDrag({ dragDisabled, onDropPayload, dropPayloadSource: "transfer-then-state", showMealDragPreview: true, trackInsertAfter: true, onClear, onBeforeApply, onSlotDragStart })`.
  - `onClear` calls `stopAutoScrollLoop()`, `clearEdgeNavigationState()` and `setSlotActionMenu(null)` (today's `clearDragState` extras).
  - `onBeforeApply` calls `stopAutoScrollLoop()` (today's `applyDropTarget` extra).
  - `onSlotDragStart` calls `setSlotActionMenu(null)`.
  - Closures may reference functions defined later in the component; they run only after render, so there is no temporal-dead-zone problem.
- [x] 2. Delete from WeekView: `draggedPayload`, `dropTargetKey`, `dropInsertAfter`, `isApplyingDrop` state; `clearDragState`, `scheduleClearDragState`, `canHandleDragOver`, `getActiveDropPayload`, `onDragStartMeal`, `onDragStartSlot`, `applyDropTarget`; the inline `onDragOver`/`onDrop`/`onDragLeave` handlers on the empty div, empty button, slot-stack and meal card.
- [x] 3. Spread the hook factories exactly as in DayView, with these Week-specific arguments:
  - Empty drop-hint div: `getSlotContainerDropProps({ ..., clearInsertAfterOnLeave: true })`.
  - Slot-stack container: `clearInsertAfterOnLeave: false` (today's stack does not clear insertAfter on leave).
  - Empty button: `getSlotEmptyButtonDropProps`.
  - Meal card: `getMealDropProps`.
  - Week's `slotDate` argument is `day`.
- [x] 4. Keep in WeekView: `onBoardDragOverCapture`, `onBoardDragLeaveCapture`, `handleDragTerminated`, auto-scroll and edge-navigation code, scroll state, the caret rendering (`dropTargetKey === mealTargetKey && dropInsertAfter !== null`) using the hook's returned values. `onBoardDragOverCapture` uses the hook's `canHandleDragOver`, `draggedPayload`, `setDraggedPayload`.
- [x] 5. Do not extract the auto-scroll/edge-flip code (it is not slot code). Do not change any DOM, aria-label, `data-*` attribute or class.
- [x] 6. Update `use-slot-drag.test.tsx` only if a Week-mode case is missing (the `"transfer-then-state"` case must already exist from Phase 5).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| WeekView drag behavior unchanged (auto-scroll, edge flip, caret, preview) | Mandatory | `npx vitest run src/renderer/components/meal-plan/WeekViewDragNav.test.tsx src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/SlotCharacterization.test.tsx` exits 0 | PASS — independently reran: 4 files / 69 tests passed; the board drag/edge navigation, caret, preview, aria/data/class characterization checks remain green. |
| Drag primitives exist once | Mandatory | Search `src/renderer/components/meal-plan` for `clearDragState`, `scheduleClearDragState`, `canHandleDragOver`, `onDragStartMeal`, `onDragStartSlot`, and `applyDropTarget`; definitions must appear only in `use-slot-drag.ts`. Verify WeekView has none of these or `getActiveDropPayload` | PASS — D26-adjusted search found all six shared definitions only in `use-slot-drag.ts`; WeekView has none, including `getActiveDropPayload`. |
| Week no longer owns the duplicated state | Mandatory | `git grep -n "useState<MealPlanDragPayload\|setDropInsertAfter\|setIsApplyingDrop" -- src/renderer/components/meal-plan/WeekView.tsx` prints nothing | PASS — WeekView contains none of the duplicated state declarations/setters or local drag primitives. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently reran: `npm test` 132 files / 793 tests; lint exit 0; web build exit 0 (existing Browserslist and chunk-size warnings). |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*` or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/`; CSS diff contains only accepted D23 rule | PASS — no MealBank files or unrelated plan paths changed. Per D25, the only CSS diff is the accepted `.monthView, .weekView { padding: 0; }` rule; Phase 6 made no CSS edit. |
| **Manual Validation:** user drags in Week including holding a meal at the left/right edge (auto-scroll then week flip), drops on a meal card with the insert caret, drags the whole slot | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `WeekView.tsx`, `use-slot-drag.test.tsx` (only to add a missing case).
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, `meal-plan.module.css`, or other plans.
- Do not unify drop-payload precedence between views (D14).

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Week with a slot holding 2+ meals: drag a meal within the slot (caret above/below), drag to another day or slot, drag the whole slot, edge auto-scroll and week flip, overflow menu closes when a drag starts, Add.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. jsdom tests do not exercise real pointer drag-and-drop. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** Updated `src/renderer/components/meal-plan/WeekView.tsx`; updated the Phase 6 task/evidence record here. No hook test changes were needed because Phase 5 already tests the `transfer-then-state` fallback.
- **Decisions/deviations:** D26 scopes the drag-primitive check to meal-plan code because a renderer-wide search matches unrelated grocery-list and prep-list `clearDragState` functions. The obsolete `getActiveDropPayload` was confirmed absent from WeekView; `useSlotDrag` exposes `getDropPayload`. Preserved D14 transfer-then-state precedence, board drag capture/leave, termination handling, auto-scroll, edge navigation, scroll state, caret, slot menu behavior, and DOM/ARIA/data/class contracts. D25 carries forward the accepted D23 CSS rule; no CSS, MealBank, or unrelated plan files were edited for Phase 6.
- **Independent validation:** `npx vitest run src/renderer/components/meal-plan/WeekViewDragNav.test.tsx src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/SlotCharacterization.test.tsx` passed (4 files / 69 tests). Independently reran `npm test` (132 files / 793 tests), `npm run lint`, and `npm run build:web` (existing Browserslist and chunk-size warnings). The six slot-drag primitive definitions are only in `use-slot-drag.ts`; WeekView has none of them, no local drag state setters, and no `getActiveDropPayload`. Forbidden-path checks, the accepted D23-only CSS diff, and `git diff --check` passed. The worker observed transient Vitest worker-start timeouts during concurrent execution; the independent sequential reruns passed. Manual drag visual validation remains user-owned and pending. No commit.
- **Next-phase context:** Phase 7 extracts the shared empty-slot and meal-card renderers.

## Phase 7: Shared SlotEmpty and SlotMealCard components
- **Status:** COMPLETED
- **Objective:** Replace the duplicated empty-slot and meal-card JSX in Day and Week with shared components that produce identical DOM, aria, data attributes and classes.
- **Dependencies:** Phase 6 completed.
- **Exit Deliverable:** `src/renderer/components/meal-plan/SlotParts.tsx` (to be created) exporting `SlotEmpty` and `SlotMealCard`.

### Tasks
- [x] 1. Create `SlotParts.tsx` (imports `styles` from `./meal-plan.module.css`) with `type SlotDrag = ReturnType<typeof useSlotDrag>`.
  - `SlotEmpty` props: `{ drag: SlotDrag; targetKey: string; slotDate: Date; slotType: CalendarMealType; className: string; onAdd: () => void; clearInsertAfterOnLeave?: boolean }` (`clearInsertAfterOnLeave` defaults false; Week passes true). Day passes `styles.timelineEmptySlot`; Week passes `styles.weekSlotEmpty`.
    - When `drag.draggedPayload` is truthy: render `<div className={`${className} ${active ? styles.slotDropTarget : ""}`} {...drag.getSlotContainerDropProps({...})}><span className={styles.slotDropHint}>Drop here</span></div>`. `active` means `drag.dropTargetKey === targetKey`.
    - Otherwise: `<button type="button" className={`${className} ${styles.emptySlotButton} ${active ? styles.slotDropTarget : ""}`} onClick={onAdd} {...drag.getSlotEmptyButtonDropProps({...})}><span className={styles.btnAddSlot}>+ Add</span></button>`.
  - `SlotMealCard` props: `{ drag: SlotDrag; meal: EditableMeal; targetKey: string; typeColor: string; className: string; nameClassName: string; subTypeClassName: string; notesClassName: string; includeMealIdAttribute: boolean; onEdit: (meal: EditableMeal) => void }`. It renders only the card `<button>`:
    - `className` = ``${className} ${drag.draggedMealId === meal.id ? styles.mealCardDragging : ""} ${drag.draggedSlotMealIds?.has(meal.id ?? "") ? styles.slotMealInDraggedGroup : ""} ${drag.dropTargetKey === targetKey ? styles.slotDropTarget : ""}``.
    - Attributes: `data-meal-plan-drag-source="calendar-meal"`, `data-meal-id={meal.id}` only when `includeMealIdAttribute`, `draggable={drag.canStartDrag}`, `onClick={() => onEdit(meal)}`, `onDragEnd={drag.scheduleClearDragState}`, `onDragStart={(event) => drag.onDragStartMeal(event, meal)}`, `{...drag.getMealDropProps({ meal, targetKey })}`, `style={{ "--meal-type-color": typeColor } as CSSProperties}`, `type="button"`.
    - Children: name span; sub-type span (inline `color: meal.mealSubTypeDefinition.color`) when present; notes span when `meal.notes` is truthy.
- [x] 2. DayView uses `SlotEmpty` for both empty-slot branches and `SlotMealCard` with `className={styles.timelineMealCard}`, `nameClassName={styles.timelineMealName}`, `subTypeClassName={styles.timelineMealSubType}`, `notesClassName={styles.timelineMealNotes}`, `includeMealIdAttribute={false}`, `typeColor={typeConfig.dot}`. The `key` stays `getMealRenderKey(meal)` on the `SlotMealCard` element.
- [x] 3. WeekView uses `SlotEmpty` with `className={styles.weekSlotEmpty}`, `clearInsertAfterOnLeave` set. WeekView keeps its own `weekMealCardShell` wrapper, the insert caret element (`data-week-insert-caret`) and `DuplicateMealAction`. Inside the wrapper it uses `SlotMealCard` with `className` = ``${styles.weekSlotMealCard} ${hasSubType ? styles.weekSlotMealCardHasSubType : ""} ${hasNotes ? styles.weekSlotMealCardHasNotes : ""} ${isTitleOnly ? styles.weekSlotMealCardTitleOnly : ""}``, `nameClassName={styles.weekChipName}`, `subTypeClassName={styles.weekMealSubType}`, `notesClassName={styles.weekMealNotes}`, `includeMealIdAttribute={true}`. Do not move `DuplicateMealAction` (D19).
- [x] 4. Resulting DOM must match the old DOM token-for-token (class order and whitespace may differ; aria, `data-*` and the class token set may not).
- [x] 5. Add `SlotParts.test.tsx` (to be created; jsdom) rendering `SlotEmpty` and `SlotMealCard` with a stub `drag` object (cast) to assert: drop-hint vs button branch, `data-meal-id` only when requested, `draggable` follows `canStartDrag`, the three state classes toggle.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Shared components behave as specified | Mandatory | `npx vitest run src/renderer/components/meal-plan/SlotParts.test.tsx` exits 0 | PASS — independently reran the component tests as part of the six-file focused command; 4 `SlotParts` tests passed. |
| Day/Week/Month DOM, aria and drag behavior unchanged | Mandatory | `npx vitest run src/renderer/components/meal-plan/WeekViewDragNav.test.tsx src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/SlotCharacterization.test.tsx` exits 0 | PASS — independently reran as part of the six-file focused command; 69 characterization tests passed. |
| Empty-slot and meal-card JSX exist once | Mandatory | Search for `slotDropHint` and `data-meal-plan-drag-source` in non-test, non-CSS meal-plan source. `styles.btnAddSlot` is also present in WeekView's existing actions-row Add button, which Phase 8 owns. | PASS — independently confirmed the two shared JSX markers only in `SlotParts.tsx`; the remaining WeekView `btnAddSlot` hit is the unchanged actions row. |
| CSS guard still passes (no undefined `styles.X`) | Mandatory | `npx vitest run src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` exits 0 | PASS — independently reran in the six-file focused command; 1 test passed. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently reran: `npm test` 133 files / 797 tests; lint exit 0; web build exit 0 (existing Browserslist and chunk-size warnings). |
| Forbidden paths untouched | Mandatory | `git status --short` has no `MealBankSidecar*` or `docs/plans/` path outside this plan folder; the CSS diff equals the previously accepted D23 `.monthView, .weekView { padding: 0; }` rule | PASS — independently verified no forbidden paths; CSS diff remains exactly D23. |
| **Manual Validation:** visual smoke on Day and Week at both viewports (cards, empty slots, drop hint, insert caret, sub-type and notes layouts) | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: new `SlotParts.tsx`, new `SlotParts.test.tsx`, `DayView.tsx`, `WeekView.tsx`.
- No new CSS classes; no edits to `meal-plan.module.css`. Day must not gain Duplicate or the meal drag preview.
- Do not edit Meal Bank files or other plans.

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Day and Week with: an empty slot (+ Add), empty slot while dragging (Drop here), a slot with 1 meal, a slot with 2+ meals including meals with and without sub-type and notes (title-only, sub-type, notes layouts), a muted profile day, an unavailable Week cell.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** `src/renderer/components/meal-plan/SlotParts.tsx`, `src/renderer/components/meal-plan/SlotParts.test.tsx`, `src/renderer/components/meal-plan/DayView.tsx`, `src/renderer/components/meal-plan/WeekView.tsx`, and this plan's Phase 7 evidence record.
- **Decisions/deviations:** Narrowed the JSX uniqueness check to the drop-hint and meal drag-source markers because `styles.btnAddSlot` remains in WeekView's existing actions row until Phase 8; no Phase 8 code was moved early. Applied the prior D23 CSS baseline exception in the forbidden-path check. No code-scope changes.
- **Independent validation:** The six-file focused command passed (6 files / 74 tests), including `SlotParts.test.tsx` (4), the four view characterization files (69), and `meal-plan-css-classes.test.ts` (1). Independently reran `npm test` (133 files / 797 tests), `npm run lint`, and `npm run build:web` (existing Browserslist and chunk-size warnings). The shared JSX markers, allowed WeekView actions-row Add marker, forbidden paths, accepted D23-only CSS diff, and `git diff --check` all passed. Manual visual validation remains user-owned and pending. No commit.
- **Acceptance:** Independently reviewed and accepted after all Mandatory checks passed.
- **Next-phase context:** Phase 8 shares the slot actions row; WeekView's existing actions-row `styles.btnAddSlot` use remains for that phase. Phase 7 is accepted; manual visual validation remains user-owned.

## Phase 8: Shared SlotActionsRow
- **Status:** COMPLETED
- **Objective:** One component renders the actions row (Add, Manage, optional overflow trigger, Drag handle) for both views, preserving each view's current differences.
- **Dependencies:** Phase 7 completed.
- **Exit Deliverable:** `SlotActionsRow` exported from `SlotParts.tsx`; Day and Week render it.

### Tasks
- [x] 1. Add to `SlotParts.tsx` `SlotActionsRow` with props `{ drag: SlotDrag; slotMeals: EditableMeal[]; slotDate: Date; slotType: CalendarMealType; addVariant: "day-text" | "week-responsive"; desktopActionClassName?: string; onAdd: () => void; onOpenSlotManager: (date: Date, type: CalendarMealType) => void; overflow?: { isOpen: boolean; onToggle: (event: React.MouseEvent<HTMLButtonElement>) => void } }`. It renders `<div className={styles.slotActionsRow}>` containing, in this order:
  1. Add control, `disabled={Boolean(drag.draggedPayload) || drag.isApplyingDrop}`:
     - `"day-text"` (always): `<button className={styles.slotAddMoreBtn} type="button" onClick={onAdd}>+ Add</button>` (no aria-label, no `emptySlotButton`, no inner span).
     - `"week-responsive"` with `slotMeals.length >= 2`: a `Tooltip` around `<button aria-label={`Add ${slotType} meal`} className={`${styles.slotAddIconBtn} ${desktopActionClassName}`}>` containing `<Plus aria-hidden="true" size={18} weight="regular" />`, tooltip text `Add meal`.
     - `"week-responsive"` with `slotMeals.length < 2`: `<button aria-label={`Add ${slotType} meal`} className={`${styles.slotAddMoreBtn} ${styles.emptySlotButton}`}><span className={styles.btnAddSlot}>+ Add</span></button>`.
  2. When `slotMeals.length >= 2`: a `Tooltip` with the Manage button (`aria-label={`Manage ${slotType} meals`}`, class `styles.slotManageIconBtn` plus `desktopActionClassName` when given, same disabled rule, `onClick={() => onOpenSlotManager(slotDate, slotType)}`, `PencilSimple` with `className={styles.slotManageIcon}`, size 18, weight regular); tooltip `Manage meals`.
  3. When `overflow` is provided and `slotMeals.length >= 2`: a `Tooltip` with the overflow button (`aria-expanded={overflow.isOpen}`, `aria-haspopup="menu"`, `aria-label={`More actions for ${slotType} meals`}`, class `styles.slotOverflowBtn`, same disabled rule, `onClick={overflow.onToggle}`, `DotsThreeVertical` size 18); tooltip `More slot actions`.
  4. When `slotMeals.length >= 2`: a `Tooltip` with the drag-handle button (`aria-label={`Drag ${slotType} slot`}`, class `styles.slotDragHandleBtn`, `draggable={drag.canStartDrag}`, `onDragEnd={drag.scheduleClearDragState}`, `onDragStart={(event) => drag.onDragStartSlot(event, slotMeals, slotDate, slotType)}`, `DotsSixVertical` size 18); tooltip `Drag entire slot`.
- [x] 2. DayView passes `addVariant="day-text"`, no `desktopActionClassName`, no `overflow`. WeekView passes `addVariant="week-responsive"`, `desktopActionClassName={styles.slotDesktopAction}`, `overflow={{ isOpen: slotActionMenu?.slotKey === emptyTargetKey, onToggle: (event) => openSlotActionMenu(event, day, type) }}`.
- [x] 3. Preserve every aria-label, class and tooltip text above exactly (pinned by existing tests). Day must not gain the overflow button.
- [x] 4. Extend `SlotParts.test.tsx` with `SlotActionsRow` cases: Day variant at 1 and 2 meals; Week variant at 1 and 2 meals; overflow aria attributes; disabled while dragging.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Actions row cases are unit-tested | Mandatory | `npx vitest run src/renderer/components/meal-plan/SlotParts.test.tsx` exits 0 | PASS — independently reran the six-file focused command; 10 `SlotParts` tests passed. |
| Day/Week behavior unchanged (Add, Manage, overflow menu, drag handle) | Mandatory | `npx vitest run src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/WeekViewDragNav.test.tsx src/renderer/components/meal-plan/SlotCharacterization.test.tsx` exits 0 | PASS — independently reran as part of the six-file focused command; all four characterization files passed (80 tests total). |
| Actions row JSX exists once | Mandatory | `git grep -n --untracked "slotActionsRow\|slotDragHandleBtn\|slotManageIconBtn" -- src/renderer/components/meal-plan ":(exclude)*.test.tsx" ":(exclude)*.css"` prints lines only in `SlotParts.tsx` | PASS — independently confirmed all three JSX markers only in `SlotParts.tsx`. The tracked-only grep omitted the new untracked file, so the ledger uses the untracked-aware form. |
| CSS guard passes | Mandatory | `npx vitest run src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` exits 0 | PASS — independently reran in the six-file focused command; 1 CSS guard test passed. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently reran: `npm test` 133 files / 803 tests; lint exit 0; web build exit 0 (existing Browserslist and chunk-size warnings). |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*` or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/`; CSS diff equals the previously accepted D23 `.monthView, .weekView { padding: 0; }` rule | PASS — independently verified no MealBankSidecar changes or plan paths outside this plan folder; `meal-plan.module.css` contains only the accepted D23 rule. |
| Diff whitespace | Mandatory | `git diff --check` exits 0 | PASS — independently reran, exit 0. |
| **Manual Validation:** user checks Add, Manage, overflow menu and Drag handle at both viewports in Day and Week | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `SlotParts.tsx`, `SlotParts.test.tsx`, `DayView.tsx`, `WeekView.tsx`.
- No new CSS. Day keeps a text "+ Add" always, with no Duplicate and no overflow button (D10).
- Do not edit Meal Bank files or other plans.

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Day and Week with 1-meal and 2+ meal slots; Add, Manage (opens slot manager), overflow menu (Week), Drag entire slot; controls disabled during an active drag.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** `src/renderer/components/meal-plan/SlotParts.tsx`, `SlotParts.test.tsx`, `DayView.tsx`, `WeekView.tsx`, and this Phase 8 task/evidence record.
- **Decisions/deviations:** Added the repository-required `TooltipProvider` to the component test render helper. The prescribed uniqueness grep omitted the new untracked `SlotParts.tsx`; used the same narrow grep with `--untracked` and updated only that ledger command. No CSS edits, no `DuplicateMealAction` move, and no Phase 9 menu extraction.
- **Independent validation:** The six-file focused command passed (6 files / 80 tests), covering `SlotParts.test.tsx`, the four view characterization files, and `meal-plan-css-classes.test.ts`. Independently reran `npm test` (133 files / 803 tests), `npm run lint`, and `npm run build:web` (exit 0; existing Browserslist and chunk-size warnings). The first concurrent lint invocation failed with ENOENT on a temporary Vite config file while the build ran; a sequential lint rerun passed. Untracked-aware uniqueness grep found the actions-row JSX markers only in `SlotParts.tsx`; forbidden-path and D23 CSS baseline checks passed; `git diff --check` passed. Manual visual validation remains user-owned and pending. No commit.
- **Acceptance:** Independently reviewed and accepted after all Mandatory checks passed.
- **Next-phase context:** Phase 9 extracts WeekView's overflow-menu state and portal; they remain in WeekView, with `SlotActionsRow` now rendering only the trigger.

## Phase 9: Extract WeekView's slot overflow menu
- **Status:** COMPLETED
- **Objective:** Move the overflow-menu state, positioning, dismissal and portal out of WeekView into `SlotActionMenu.tsx`, reducing WeekView's mixed responsibilities. Behavior unchanged.
- **Dependencies:** Phase 8 completed.
- **Exit Deliverable:** `src/renderer/components/meal-plan/SlotActionMenu.tsx` (to be created) exporting `useSlotActionMenu` and `SlotActionMenu`.

### Tasks
- [x] 1. Re-read the existing `SlotActionMenuState` type, menu state/refs, positioning and dismissal effects, date-close effect, toggle function, and `createPortal` block in WeekView.
- [x] 2. Create `SlotActionMenu.tsx`:
  - `useSlotActionMenu()` returns `{ menu, position, menuRef, firstItemRef, toggle(event, day, type), close }`. `toggle` keeps today's logic: key ``week-slot-${day.toISOString()}-${type}``; clicking the same slot again closes; the anchor is `event.currentTarget.getBoundingClientRect()`. Include the positioning layout effect (menu width fallback 176, height 104, padding 12, `top = anchor.bottom + 6`, clamped to the viewport; recompute on window `resize`; focus the first item after open) and the dismissal effect.
  - `SlotActionMenu` props: `{ menu; position; menuRef; firstItemRef; isApplyingDrop: boolean; onAddMeal: (day: Date, type: CalendarMealType) => void; onManage: (day: Date, type: CalendarMealType) => void }`. It renders the same `createPortal` content to `document.body`: `role="menu"`, `aria-label={`${menu.type} meal actions`}`, `className={styles.slotActionMenu}`, inline `left`/`top`, two `role="menuitem"` buttons (`Add meal` with `Plus` size 17, then `Manage meals` with `PencilSimple` size 17) with class `styles.slotActionMenuItem`, `disabled={isApplyingDrop}`; each action calls the handler then `close`. The portal renders only when `typeof document !== "undefined"`.
- [x] 3. WeekView uses the hook and component. The Add handler resolves the day's meal types, the date-change effect and Phase 6 drag callbacks call `close`, and `useSlotActionMenu()` runs before `useSlotDrag`.
- [x] 4. Preserve aria-labels, roles, classes and text; leave auto-scroll and edge-flip code in WeekView.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Overflow menu behavior unchanged (open, Add, Manage, Escape, outside pointer) | Mandatory | Focused `vitest` run covering SlotActionMenu and the three existing WeekView behavior suites exits 0 | PASS — independently reran: 5 files / 64 tests passed. |
| Menu code leaves WeekView | Mandatory | `git grep -n -E "slotActionMenuRef|createPortal|slotActionMenuFirstItemRef" -- src/renderer/components/meal-plan/WeekView.tsx` prints nothing | PASS — independently verified no matches. |
| WeekView is smaller | Mandatory | `git diff --numstat -- src/renderer/components/meal-plan/WeekView.tsx` shows removed lines > added lines; record both numbers | PASS — independently verified 132 added / 753 removed. |
| CSS guard passes | Mandatory | `npx vitest run src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` exits 0 | PASS — independently reran in the focused 5-file run. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently reran: `npm test` 134 files / 805 tests; lint and web build exit 0 (existing Browserslist/chunk-size warnings). |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*` or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/`; CSS diff contains only accepted D23 rule | PASS — independently verified no MealBankSidecar or out-of-scope plan paths; the CSS diff is only the accepted D23 `.monthView, .weekView { padding: 0; }` rule. |
| Patch hygiene | Mandatory | `git diff --check` exits 0 | PASS — independently reran. |
| **Manual Validation:** user opens the overflow menu near the viewport edge at 375x812 and 1280x800, uses Add meal and Manage meals, dismisses with Escape and an outside click | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: new `SlotActionMenu.tsx`, `WeekView.tsx` (and a new `SlotActionMenu.test.tsx` only if no existing test already covers a behavior you moved).
- No CSS changes. Do not edit Meal Bank files or other plans.

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Week overflow menu: open, positions within viewport, focus lands on the first item, Add meal, Manage meals, Escape, outside click, closes on week change and when a drag starts.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** `src/renderer/components/meal-plan/SlotActionMenu.tsx`, `SlotActionMenu.test.tsx`, `WeekView.tsx`, and this Phase 9 task/evidence record.
- **Decisions/deviations:** Kept menu markup, event handling, positioning/clamping, resize handling, dismissal, and action behavior in scope; no CSS, Meal Bank, or other plan edits. Focus is applied after the portal is mounted and positioned so the first action receives focus. TypeScript best-effort check reports 77 existing diagnostics and none in the Phase 9 files. Applied the prior D23 baseline-aware exception rather than requiring the CSS path to be absent from `git status`; the only CSS diff is the accepted wrapper rule.
- **Independent validation:** Focused menu/CSS command passed (5 files / 64 tests); WeekView menu-code grep found no matches; numstat was 132 added / 753 removed; `git diff --check` passed. Independently reran `npm test` (134 files / 805 tests), `npm run lint`, and `npm run build:web` (existing Browserslist and chunk-size warnings). A preceding worker full run had one unrelated `UpdateProvider` Escape-test failure; its focused suite and subsequent full-suite rerun passed, and the independent full run passed. No commit. Manual visual validation remains user-owned and pending.
- **Acceptance:** Independently reviewed and accepted after all Mandatory checks passed.
- **Next-phase context:** Phases 10-11 consolidate page-level payload building and drop branches.

## Phase 10: One meal payload builder for the six handlers (page level)
- **Status:** COMPLETED
- **Objective:** Replace the repeated "meal content fields" and "snapshot" literals in the page's meal handlers with two helpers. Request bodies and recorded snapshots must be byte-for-byte equal to today's. This phase is not strictly slot code but is part of the approved approach (D20).
- **Dependencies:** Phase 9 completed. The Meal Bank drawer work (already landed per Phase 1) touches some of these handlers, so re-read them in their current state.
- **Exit Deliverable:** `src/renderer/lib/meal-payload.ts` (to be created) used by `onSaveMeal`, `saveBankMeal`, `buildBankMealDraftFromRecipe`/`addBankMealFromRecipe`, `duplicateBankMeal`, `handleDuplicateMeal`, `createMealFromSnapshot`, and the three delete snapshots (`deleteBankMeal`, `onDeleteMeal`, `onConfirmTrashDelete`).

### Tasks
- [x] 1. Characterize first. Extend `meal-plan.slot-drop.test.tsx` or create `meal-plan.payloads.test.tsx` (to be created, same mocking pattern). For each handler that can be reached through a mocked child's props, capture the exact JSON body sent via `fetchJson`/`createMeal` and the exact `recordAction` argument:
  - `onSaveMeal` (mocked `EditModal`'s save prop), `handleDuplicateMeal` (mocked `DuplicateMealModal`'s submit prop), `onDeleteMeal` (mocked `EditModal`'s delete prop) and the toast Undo that calls `createMealFromSnapshot`.
  - Bank handlers (`saveBankMeal`, `addBankMealFromRecipe`, `duplicateBankMeal`, `deleteBankMeal`) through props of a mocked `MealBankSidecar`. Read the page's `<MealBankSidecar ... />` JSX to learn the prop names; do not guess them.
  - If a handler cannot be reached from a test through child props, do NOT refactor that handler; record this in the Phase Record.
  - Run the tests on unmodified code; they must pass.
- [x] 2. Create `src/renderer/lib/meal-payload.ts` with two pure functions:
  - `pickMealContentFields(meal)` returns `{ name, mealSubTypeDefinitionId: meal.mealSubTypeDefinitionId ?? null, ingredients, cuisine, instructions, servings, prepTime, cookTime, servingsOverride, recipeId }` (straight copies only; `notes` and `description` stay in each handler because the handlers normalize them differently: `|| null` in some, raw in others).
  - `toMealSnapshot(draft)` copies the snapshot-relevant fields from a request draft into the `MealSnapshot` shape (name, date, mealType, mealTypeDefinitionId, mealSubTypeDefinitionId, sortOrder, notes, ingredients, description, cuisine, instructions, servings, prepTime, cookTime, servingsOverride, recipeId), omitting photo fields and keeping undefined fields undefined. Unit-test both in `meal-payload.test.ts` (to be created).
- [x] 3. In each reachable handler, build one draft object and use it for both the request body and the snapshot (for example `saveBankMeal`'s create branch builds `draft` once, calls `createMeal({ ...draft, ...photoMutationFields })`, and records `snapshot: toMealSnapshot(draft)`). Preserve per-handler differences exactly: raw vs `|| null` for `notes` and `description`; `[...array]` copies in delete snapshots; `sortOrder` sources (`(bankMeals.length + 1) * 10`, `response.data.sortOrder`, `snapshot.sortOrder`, none); presence or absence of `mealTypeDefinitionId` in snapshots.
- [x] 4. Do not change the Meal Bank handler error handling or any drawer-plan behavior.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Request bodies and recorded snapshots are unchanged | Mandatory | The payload characterization tests written in Task 1 pass both before and after the refactor: `npx vitest run src/renderer/pages` exits 0 | PASS — independently rerun: 11 files / 71 tests passed; tests assert request bodies and `recordAction` payloads for all reachable handlers, including delete undo. |
| Helper unit tests | Mandatory | `npx vitest run src/renderer/lib/meal-payload.test.ts` exits 0 | PASS — independently rerun: 1 file / 3 tests passed. |
| The handlers share the helpers | Mandatory | `git grep -c "pickMealContentFields\|toMealSnapshot" -- src/renderer/pages/meal-plan.tsx` prints a count >= the number of refactored handlers recorded in the Phase Record; `git grep -n "servingsOverride: " -- src/renderer/pages/meal-plan.tsx` shows fewer lines than before (record before and after counts) | PASS — 17 matching lines for 9 refactored handlers; `servingsOverride:` occurrences decreased from 19 to 14. |
| Unreachable handlers are listed | Mandatory | Phase Record names every handler left unrefactored and why (or states none) | PASS — no target handler was unreachable or left unrefactored. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently rerun: 135 files / 818 tests; lint and web build exited 0. Existing Browserslist and chunk-size warnings remain. |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PASS with accepted baseline — no MealBankSidecar paths; the only CSS change is D23's accepted `.monthView, .weekView { padding: 0; }` rule, and the only plan change is this target plan. |

### Scope & Diff Guardrails
- Allowed edits: `src/renderer/pages/meal-plan.tsx`, new `meal-payload.ts`/`meal-payload.test.ts`, new payload test file.
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, `meal-plan.module.css`, or other plans.
- No behavior change, no new error handling, no new API calls.

### Phase Record
- **Artifacts created/modified:** `src/renderer/pages/meal-plan.tsx`; `src/renderer/lib/meal-payload.ts` and `meal-payload.test.ts`; extended `src/renderer/pages/meal-plan.slot-drop.test.tsx`; this Phase 10 record.
- **Reachability inventory:** All target handlers were reached through actual mocked child props: `onSaveMeal` and `onDeleteMeal` through `EditModal`; `saveBankMeal` through `MealBankSidecar.onAddCustomMeal`/`onEdit` into `EditModal`; `addBankMealFromRecipe` through `MealBankSidecar.onAddFromRecipe` into `RecipeSearchModal.onSelectRecipe`; `duplicateBankMeal` and `deleteBankMeal` through `MealBankSidecar`; `handleDuplicateMeal` through `DuplicateMealModal.onDuplicate`; `createMealFromSnapshot` through Undo toast actions; and `onConfirmTrashDelete` through `TrashDropZone.onDropMeal` into `DeleteConfirmationModal.onConfirm`. No target handler was unreachable. `buildBankMealDraftFromRecipe` remains the single source draft already passed to `createMeal`; `addBankMealFromRecipe` now uses that same draft for its snapshot.
- **Decisions/deviations:** D20 retained; no behavior, error handling, or drawer behavior changed. The helper preserves own optional keys with `undefined`, preserves absent keys (including `mealTypeDefinitionId`), and omits photo fields. Delete snapshots retain copied ingredient/instruction arrays. No deviations or blockers.
- **Independent validation evidence:** `npx vitest run src/renderer/pages` passed independently (11 files / 71 tests); `npx vitest run src/renderer/lib/meal-payload.test.ts` passed (1 file / 3 tests). The reachability tests exercise all nine refactored handlers, including the delete snapshots and Undo request path; no target handler was left unrefactored. `git grep -c "pickMealContentFields\|toMealSnapshot" -- src/renderer/pages/meal-plan.tsx` reports 17 matching lines for 9 refactored handlers; `servingsOverride:` occurrences are 19 at `HEAD` and 14 currently. Independently rerun Standard Gate passed: `npm test` (135 files / 818 tests), `npm run lint`, and `npm run build:web`; the build emitted existing Browserslist and chunk-size warnings. `git diff --check` passed. Forbidden-path inspection found no `MealBankSidecar*` paths; the only CSS diff is the previously accepted D23 `.monthView, .weekView { padding: 0; }` rule, and the only `docs/plans/` change is within `docs/plans/meal-plan-slot-cleanup/`. No commit. Phase 10 is accepted and COMPLETED; final plan verification remains NOT_RUN.
- **Next-phase context:** Phase 11 consolidates the drop-branch duplication.

## Phase 11: Consolidate drop branches in the page
- **Status:** COMPLETED
- **Objective:** Remove the duplicated bank-meal, dragged-meal lookup and slot-pair branches shared by `onDropPayload` and `applyDropIntentAction`, keeping each function's differing same-slot early-outs and popover behavior. Add clarifying comments for the `swap` naming mismatch without renaming anything.
- **Dependencies:** Phase 10 completed.
- **Exit Deliverable:** Three small helpers in the page used by both functions.

### Tasks
- [x] 1. In `pages/meal-plan.tsx` add local helpers placed before `applyDropIntentAction`:
  - `dropBankMeal(payload, target)`: finds `bankMeals.find((meal) => meal.id === payload.mealId)`; returns if missing; `resolveDropTargetSlot(target, meals)`; returns if null; `await scheduleBankMeal(draggedMeal, targetSlot.date, targetSlot.type)`.
  - `resolveDraggedMeal(mealId, retained?)` = `retained ?? draggedMealRef.current ?? meals.find((meal) => meal.id === mealId)`. `onDropPayload` calls it without `retained`; `applyDropIntentAction` passes `retainedDraggedMeal`. Each call site keeps today's precedence.
  - `resolveSlotDrop(payload: slot payload, target)` returns `{ sourceSlot: { date: normalizeMealDate(new Date(payload.slotDate)), type: payload.slotType }, targetSlot }`, or null when the target slot cannot be resolved.
- [x] 2. Use them in both functions. Keep these differences exactly:
  - `onDropPayload`: same-slot early-outs, the same-slot `onSwapMeals` shortcut, the `setPendingDropIntent` calls, and `applySlotAction("move", ...)` when the target slot is empty.
  - `applyDropIntentAction`: no same-slot early-out for slot targets (`onMoveMeal` has its own), `action === "swap"` -> `onSwapMeals`, else `insertMealIntoTargetSlot`, and slot payloads use `action === "swap" ? "swap" : "move"`.
- [x] 3. Add comments (no renames; D15):
  - Above `onSwapMeals`: `// Despite the name: for two meals in the SAME slot this reorders (drops the dragged meal before/after the target); for meals in DIFFERENT slots it exchanges their slots.`
  - Above the `DropIntentPopover` usage in the page JSX: `// DropIntentPopover "swap" means: meal->meal exchanges the two meals' slots; slot->slot exchanges the two whole slots. "insert" means: move the dragged meal into the target slot at the drop position.`
- [x] 4. Do not change the logic of `onMoveMeal`, `onSwapMeals`, `applySlotAction`, `insertMealIntoTargetSlot` here.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Drop outcomes unchanged | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx src/renderer/pages/meal-plan.conflict-flow.test.tsx` exits 0 | PASS — independently rerun: 2 files / 24 tests passed. |
| Bank-meal branch exists once | Mandatory | `git grep -n "bankMeals.find((meal) => meal.id === payload.mealId)" -- src/renderer/pages/meal-plan.tsx` prints exactly 1 line | PASS — independently verified one match at `meal-plan.tsx:1447`, inside `dropBankMeal`. |
| Slot-pair resolution exists once | Mandatory | `git grep -n "new Date(payload.slotDate)" -- src/renderer/pages/meal-plan.tsx` prints exactly 1 line | PASS — independently verified one match at `meal-plan.tsx:1468`, inside `resolveSlotDrop`. |
| Public props and labels unchanged | Mandatory | `git grep -n "onSwapMeals" -- src/renderer` still lists the same definition and call sites; `npx vitest run src/renderer/components/meal-plan/DropIntentPopover.test.tsx` exits 0 | PASS — independently verified one definition and two call sites; DropIntentPopover tests passed (1 file / 4 tests). |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently rerun: `npm test` passed (135 files / 818 tests); lint and web build exited 0. Existing Browserslist and chunk-size warnings remain. |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PASS with accepted baseline — no MealBankSidecar paths or out-of-scope plans; the only CSS diff is the accepted D23 `.monthView, .weekView { padding: 0; }` rule, untouched in Phase 11. |

### Scope & Diff Guardrails
- Allowed edits: `src/renderer/pages/meal-plan.tsx` only (and the plan file).
- Phase A ends here. Known bugs C1-C5 must still reproduce unchanged. Do not fix them.

### Phase Record
- **Artifacts created/modified:** Updated `src/renderer/pages/meal-plan.tsx` with the three shared drop helpers and two explanatory comments; updated this Phase 11 task/evidence record only. No tests or other source files were edited.
- **Decisions/deviations:** No deviations. Kept each drop handler's distinct same-slot checks, pending-intent behavior, retained-meal precedence, and slot action mapping. Did not change the logic of `onMoveMeal`, `onSwapMeals`, `applySlotAction` or `insertMealIntoTargetSlot`. The guarded-path check still shows the previously accepted D23 CSS rule and this target plan; neither was changed by Phase 11. Phase 11 status and plan-level status/count/current_phase/verification_status remain orchestrator-owned and unchanged.
- **Validation:** Independently reran `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx src/renderer/pages/meal-plan.conflict-flow.test.tsx` (2 files / 24 tests) and `npx vitest run src/renderer/components/meal-plan/DropIntentPopover.test.tsx` (1 file / 4 tests). The bank-meal lookup and slot-date construction greps each returned exactly one helper match; `git grep -n "onSwapMeals" -- src/renderer` returned one definition and two call sites. Independent Standard Gate passed: `npm test` (135 files / 818 tests), `npm run lint`, and `npm run build:web`; the build reports existing Browserslist and chunk-size warnings. Guarded-path inspection found no MealBankSidecar paths or other plans; the only CSS diff is the accepted D23 rule, untouched in Phase 11. `git diff --check` passed. No changelog check or visual/manual validation was required by Phase 11. No commit. Phase 11 is accepted and COMPLETED; final plan verification remains NOT_RUN.
- **Next-phase context:** Phase 12 adds comment-only FUTURE markers.

## Phase 12: FUTURE comments (comments only)
- **Status:** COMPLETED
- **Objective:** Add greppable `// FUTURE(<key>): ...` comments at the plug-in points for recurring meals, repeat-for-duration and the multi-meal event graph. Add no code.
- **Dependencies:** Phase 11 completed (the comments reference `SlotMealCard`, `use-slot-drag.ts`, `compareSlotMeals`, which Phases 4-8 create).
- **Exit Deliverable:** Comments exist for all three keys; the diff attributable to this phase adds only comment lines.

### Tasks
- [x] 1. Before editing, record `git diff --numstat HEAD` in the Phase Record as the pre-phase baseline.
- [x] 2. Comment format (D12): first line `// FUTURE(<key>): <text>`; continuation lines start with `//   `. Place each comment on its own lines directly above the named declaration, never inside JSX. Add each text exactly as written below. Anchor symbols were verified at draft time; if an anchor is missing, STOP and report.
- [x] 3. `src/renderer/lib/calendar.ts`, above `createMealSlots`:
  - `// FUTURE(recurring-meals): recurring meals would expand a stored rule into per-date occurrences before slots are built here.`
  - `//   Constraints: each occurrence needs a stable meal id (undo MealSnapshot in use-meal-undo-redo.ts, grocery/prep source meal ids, SlotManagerModal and drag payloads all key on meal id); keep ordering through compareSlotMeals.`
  - `// FUTURE(repeat-for-duration): repeating a meal for a set duration would add N dated copies of one meal; it needs the same stable ids per copy and must keep slot order via sortOrder.`
- [x] 4. `calendar.ts`, above `export type MealSlot`:
  - `// FUTURE(meal-event): a multi-meal "major event" (for example Christmas Dinner) would group dishes as a node graph: each dish a node whose steps are checkbox items, arrows connecting dishes to show order, and show/hide of dish details such as notes.`
  - `//   A slot would hold the event group; a slot is still identified only by (date, mealType) via isSameSlot. Do not add a slot entity without updating every consumer of createMealSlots.`
- [x] 5. `src/renderer/components/meal-plan/SlotParts.tsx`, above `SlotMealCard`:
  - `// FUTURE(meal-event): this card is the plug-in point for a dish node (steps as checkboxes, show/hide details such as notes). Keep drag, aria and data-* attributes stable; they are pinned by WeekViewDragNav.test.tsx and DragPromptPaths.test.tsx.`
  - `// FUTURE(recurring-meals): a recurring occurrence would show a badge here and offer "this one" versus "whole series" when edited or dragged.`
- [x] 6. `src/renderer/components/meal-plan/use-slot-drag.ts`, above `useSlotDrag`:
  - `// FUTURE(recurring-meals): dragging a recurring occurrence needs a payload variant for "this occurrence" versus "series"; MealPlanDragPayload is validated field by field in getMealPlanDragPayload (calendar.ts), so extend both together.`
  - `// FUTURE(meal-event): dish nodes inside an event would need their own drag payload kind; do not reuse the slot payload.`
- [x] 7. `src/renderer/pages/meal-plan.tsx`, above `handleDuplicateMeal`:
  - `// FUTURE(repeat-for-duration): repeating a meal for N days would call createMeal once per date; it must record ONE undo step (use a composite action in use-meal-undo-redo.ts) and invalidate ["meals"] once.`
  - `// FUTURE(recurring-meals): occurrences created from a rule must not be duplicated by this handler as independent series.`
- [x] 8. `src/renderer/components/meal-plan/use-meal-undo-redo.ts`, above `export type MealSnapshot`:
  - `// FUTURE(recurring-meals): any series or event fields added to a meal must be added here as OPTIONAL fields so existing undo/redo stack entries stay valid; rebindMealId must also remap any new meal-id references.`
  - `// FUTURE(repeat-for-duration): creating or deleting N copies must be a single undo step (composite action).`
  - `// FUTURE(meal-event): dish nodes, their step checkbox state and arrows are not in MealSnapshot; deleting and restoring an event meal would lose them unless they are snapshotted here.`
- [x] 9. `src/main/server/services/meal-service.ts`, above `async createMeal(`:
  - `// FUTURE(recurring-meals): a recurrence rule would be stored or materialized here.`
  - `//   Constraints: any new Meal column needs prisma/schema.prisma, the raw-SQL bootstrap in src/main/server/lib/schema.ts (and possibly rebuildMealTable); new fields must be optional or defaulted so MealArchiveRecordSchema (strict) can still import older .lrb archives; publish changes through publishCommittedChange (change-event-bus.ts).`
  - `// FUTURE(repeat-for-duration): creating N dated copies should happen in one transaction with one bulk change event.`
  - `// FUTURE(meal-event): dish nodes, steps and arrows need new tables plus bootstrap SQL in schema.ts; they are also not exported by menu-export.ts or imported by MealArchiveRecordSchema until added there.`
- [x] 10. `meal-service.ts`, above `async getPlanningWindowStats(`:
  - `// FUTURE(recurring-meals): stats count meal rows in the window; materialized occurrences count once per date, but an unmaterialized rule would be missed here.`
  - `// FUTURE(repeat-for-duration): N copies of one meal are N rows and N counts.`
- [x] 11. `src/main/server/lib/schema.ts`, above `async function rebuildMealTable`:
  - `// FUTURE(recurring-meals): new Meal columns (recurrence rule, series id) must be added to prisma/schema.prisma AND to the CREATE/ALTER SQL in this file, and rebuildMealTable must carry them across the rebuild or the data is lost.`
  - `// FUTURE(repeat-for-duration): a duration end date or series id is also a new Meal column with the same requirement.`
  - `// FUTURE(meal-event): dish-graph tables (dishes, steps, arrows) are new tables created by bootstrap SQL here, not Meal columns.`
- [x] 12. `src/shared/schemas/data-management-schemas.ts`, above `export const MealArchiveRecordSchema`:
  - `// FUTURE(recurring-meals): this schema is .strict(). Any new Meal field must be optional or defaulted here so older .lrb archives still import, and exports must include it.`
  - `// FUTURE(repeat-for-duration): same constraint for a series id or end date.`
  - `// FUTURE(meal-event): dish-graph records need their own optional archive sections; do not make them required.`
- [x] 13. `src/shared/menu-export.ts`, above `export type MenuMeal`:
  - `// FUTURE(recurring-meals): menu/print export lists meals per day; decide whether occurrences appear as separate entries (each needs a unique id) before adding recurrence.`
  - `// FUTURE(meal-event): an event menu would list dishes in graph order; MenuMeal has no ordering beyond mealTypeSortOrder.`
- [x] 14. `src/main/server/services/grocery-service.ts`, directly above `type GroceryListSnapshot = {` (D22: grocery has NO `sourceMealIdsJson`; its items carry only a free-text `meal: string | null` label); and `src/main/server/services/prep-list-service.ts`, above the first row type containing `sourceMealIdsJson` (the item row type, `sourceMealIdsJson: string;` at about line 32):
  - grocery-service: `// FUTURE(recurring-meals): grocery items link to a meal only through the free-text 'meal' label, not by id; occurrences expanded from a rule would need a real meal id link before grocery lists can attribute items to them.` and `// FUTURE(meal-event): dish step checkboxes are not ingredients; do not double count ingredients shared between dishes.`
  - prep-list-service: `// FUTURE(repeat-for-duration): prep lists key on meal ids (sourceMealIds); N copies of one meal would multiply prep quantities unless intended.` and `// FUTURE(meal-event): event dishes with ordered steps would map onto prep steps; keep sourceMode semantics intact.`
- [x] 15. `src/main/server/services/change-event-bus.ts`, above `export type ChangeEntity`:
  - `// FUTURE(recurring-meals): a new series entity needs a ChangeEntity member here, emits through the same bus, and renderer invalidation in src/renderer/lib/query-invalidation.ts.`
  - `// FUTURE(meal-event): dish-graph edits need a ChangeEntity member (or reuse "meal" with action "bulk").`
- [x] 16. Do NOT edit `prisma/schema.prisma` (the schema note lives in `schema.ts`). Do NOT edit docs. Optional (not required): a one-line note about the `FUTURE(` convention in `docs/developer-guide.md` section 6, only if the user approves.
- [x] 17. After editing, run `git diff --numstat HEAD` again and compare to the baseline.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| All three keys exist | Mandatory | `rg -n "FUTURE(recurring-meals)" src`, `rg -n "FUTURE(repeat-for-duration)" src` and `rg -n "FUTURE(meal-event)" src` each print at least 1 line, including untracked source files | PASS — independently verified 12 recurring-meals, 8 repeat-for-duration and 11 meal-event markers. |
| Every FUTURE line is a comment | Mandatory | `rg -n "FUTURE\\(" src` output contains no line whose content (after `path:line:`) does not start with optional whitespace then `//` | PASS — independently verified all 31 tagged lines begin with `//`; no non-comment FUTURE lines were found. |
| Each placement from Tasks 3-15 exists | Mandatory | `rg -c "FUTURE\\(" -- <each of the 12 target source files>` shows every file with count >= 1; `rg` includes untracked files | PASS — all 12 target files contain the prescribed markers at their named anchors, including the two previously untracked files whose markers are omitted by `git grep`. |
| This phase added only comment lines | Mandatory | Compare `git diff --numstat HEAD` before and after: removed-line counts are identical per file, and the added-line delta per file equals the number of comment lines added in that file (listed in the Phase Record). Validator reviews the hunks attributable to this phase and confirms each added line begins with `//` | PASS — independently compared the recorded baseline with current numstat: tracked source additions are calendar.ts +5, meal-plan.tsx +2, use-meal-undo-redo.ts +3, meal-service.ts +6, schema.ts +3, data-management-schemas.ts +3, menu-export.ts +2, grocery-service.ts +2, prep-list-service.ts +2 and change-event-bus.ts +2, with no source deletions. The two already-untracked Phase 7/5 source files each contain only their two prescribed new comment lines. |
| No feature code, schema, dependency or API added | Mandatory | `git status --short` shows no change to `prisma/schema.prisma`, `package.json`, `package-lock.json`, or any route file in this phase | PASS — no schema, manifest or route path changed for Phase 12. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently rerun: `npm test` passed (135 files / 818 tests); `npm run lint` and `npm run build:web` exited 0 with existing Browserslist and chunk-size warnings. |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PASS — no MealBank files or out-of-scope plan paths changed; D23's existing CSS diff is unchanged. |

### Scope & Diff Guardrails
- Comment lines only. No whitespace-only reformatting, no import changes, no renames.
- Do not implement any future feature (D16, D17).

### Phase Record
- **Pre-phase baseline (`git diff --numstat HEAD`):**
  ```text
  215	187	docs/plans/meal-plan-slot-cleanup/meal-plan-slot-cleanup-plan.md
  62	408	src/renderer/components/meal-plan/DayView.tsx
  16	30	src/renderer/components/meal-plan/MonthView.tsx
  132	753	src/renderer/components/meal-plan/WeekView.tsx
  5	0	src/renderer/components/meal-plan/meal-plan.module.css
  444	1	src/renderer/lib/calendar.test.ts
  152	3	src/renderer/lib/calendar.ts
  269	393	src/renderer/pages/meal-plan.tsx
  ```
- **Artifacts created/modified:** Added 34 comment lines across `calendar.ts` (5), `SlotParts.tsx` (2), `use-slot-drag.ts` (2), `meal-plan.tsx` (2), `use-meal-undo-redo.ts` (3), `meal-service.ts` (6), `schema.ts` (3), `data-management-schemas.ts` (3), `menu-export.ts` (2), `grocery-service.ts` (2), `prep-list-service.ts` (2), and `change-event-bus.ts` (2). Updated only this Phase 12 task/evidence record.
- **Anchor verification:** All named declarations were found before source edits. The prep-list comments are above the first row type `PrepItemRecord`, and the grocery comment is above `GroceryListSnapshot`, per D22.
- **Decisions/deviations:** No code or behavior changes; optional developer-guide note was not added. The pre-phase numstat baseline above was captured before any edits. `git diff --numstat HEAD` does not report untracked files; `SlotParts.tsx` and `use-slot-drag.ts` were already untracked before this phase, and the only Phase 12 changes to them are the two prescribed comments in each.
- **Validation:** Independently reran `npm test` (135 files / 818 tests), `npm run lint`, and `npm run build:web` (existing Browserslist and chunk-size warnings). `rg` including untracked files found 12 `recurring-meals`, 8 `repeat-for-duration` and 11 `meal-event` markers across the 12 target files; all 31 tagged lines are comments. The markers match their exact prescribed text and are directly above the named anchors. `git diff --check` passed. Tracked-source numstat deltas match the comment additions with no source deletions; `SlotParts.tsx` and `use-slot-drag.ts` were already untracked and each has only its two prescribed comment lines. No schema, manifest, route, MealBank file, unrelated plan or new CSS change. No commit. Phase 12 is accepted and COMPLETED; final plan verification remains NOT_RUN.
- **Next-phase context:** Phases 13-17 are Phase C (bug fixes). Each starts by writing a failing test that reproduces the bug, then fixes it. They intentionally change behavior, so tests tagged "changes in Phase N" from Phase 2 are updated in place.

## Phase 13: C5 - page slot order derives from the shared sorted helper
- **Status:** COMPLETED
- **Objective:** Make the page's ordered-slot view sorted by `sortOrder` then id, so the cache order can no longer differ from the displayed order.
- **Dependencies:** Phase 12 completed.
- **Exit Deliverable:** `getOrderedSlotMeals` returns sorted meals.

### Tasks
- [x] 1. Add a failing test to `meal-plan.slot-drop.test.tsx` named "[C5] reorder uses displayed order when cache order differs": the `/api/meals?` mock returns the breakfast meals in the order `m2` (20), `m1` (10), `m3` (30). Drop `m3` on `{ kind: "meal", mealId: "m1", insertAfter: false }`. Expect `reorderSlotMeals` called with `["m3","m1","m2"]` and `recordAction` called with `previousOrderedIds: ["m1","m2","m3"]`. Run it against the current code and record that it FAILS (record the failing output).
- [x] 2. In `pages/meal-plan.tsx` change the local wrapper `getOrderedSlotMeals` to call `getSortedSlotMeals` and delete the Phase 4 "Unsorted on purpose" comment.
- [x] 3. Run the test; it must pass. Run the whole page test suite.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| The C5 test failed before the fix | Mandatory | Failing output of `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx -t "C5"` recorded before Task 2 | PASS — expected red test; exact assertion output is recorded below. |
| The C5 test passes after the fix | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 | PASS — independently rerun: 1 file / 21 tests passed. |
| No unsorted slot filter remains in the page | Mandatory | `git grep -n "filterSlotMeals" -- src/renderer/pages/meal-plan.tsx` prints nothing | PASS — independently verified no matches. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently rerun: `npm test` passed (135 files / 819 tests); `npm run lint` and `npm run build:web` passed with existing Browserslist staleness and chunk-size warnings. |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PASS — no MealBankSidecar path or out-of-scope plan path is present; the CSS path retains only its previously accepted D23 change. Phase 13 edits are limited to the two allowed source files and this plan record. |

### Scope & Diff Guardrails
- Allowed edits: `pages/meal-plan.tsx` and `meal-plan.slot-drop.test.tsx`. Do not touch undo, server or other bug areas in this phase.

### Phase Record
- **Artifacts created/modified:** Added the C5 characterization test in `src/renderer/pages/meal-plan.slot-drop.test.tsx`; changed the local `getOrderedSlotMeals` wrapper in `src/renderer/pages/meal-plan.tsx`; updated this Phase 13 task/evidence record.
- **Red-before evidence (before Task 2):** `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx -t "C5"` exited 1:
  ```text
  FAIL  src/renderer/pages/meal-plan.slot-drop.test.tsx > MealPlanPage slot drops > [C5] reorder uses displayed order when cache order differs
  AssertionError: expected "vi.fn()" to be called with arguments: [ '2026-05-18T16:00:00.000Z', …(2) ]
  Received:
    [
      "2026-05-18T16:00:00.000Z",
      "breakfast",
      ["m2", "m3", "m1"]
    ]
  Number of calls: 1
  Test Files  1 failed (1)
  Tests  1 failed | 20 skipped (21)
  ```
  Failure location: `meal-plan.slot-drop.test.tsx:555:36`. The actual order diverged from the expected displayed order `["m3", "m1", "m2"]`, confirming the page was using cache order.
- **Validation:** Independently reran `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx -t "C5"` (1 passed, 20 skipped), `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` (1 file / 21 tests), and `npx vitest run src/renderer/pages` (11 files / 72 tests). The full `npm test` passed (135 files / 819 tests); `npm run lint` and `npm run build:web` passed, with existing Browserslist staleness and chunk-size warnings. `git grep -n "filterSlotMeals" -- src/renderer/pages/meal-plan.tsx` printed no matches; `git diff --check` passed. No forbidden MealBankSidecar or out-of-scope plan paths were changed; the CSS retains only the accepted D23 baseline change. Phase 13 is accepted and COMPLETED; final plan verification remains NOT_RUN.
- **Decisions/deviations:** No deviations. The C5 test uses a test-local reversed cache response, leaving the shared fixture order and all existing scenarios unchanged. Only the local `getOrderedSlotMeals` wrapper changed in production code; no undo, server, or other bug area was touched. No D8 deferral applied; no commit.
- **Next-phase context:** Phase 14 fixes where a moved or swapped meal lands in its new slot (server and renderer).

## Phase 14: C1 - cross-slot move and swap assign a defined sortOrder (D3, D4)
- **Status:** COMPLETED
- **Objective:** A single-meal move to another slot lands at the END of the target slot (server-side, D3). A single-meal cross-slot swap exchanges the two meals' `sortOrder` values (D4). Today `patchMeal` sends only date/mealType/mealTypeDefinitionId, so `sortOrder` is left unchanged and may tie.
- **Dependencies:** Phase 13 completed.
- **Exit Deliverable:** `MealService.updateMeal` appends on slot change; the renderer sends exchanged `sortOrder` values on swap and optimistic caches match.

### Tasks
- [x] 1. Write failing server tests first in `src/main/server/services/meal-service.reorder.test.ts` as a new `describe("MealService.updateMeal slot moves")`, reusing that file's mocks (`prismaMock.meal.findUnique`, `update`, `aggregate`). Have `findUnique` return `{ id, photoPath: null, photoDataUrl: null, recipeId: null, date: <Date>, mealType: "DINNER" }`. Read `updateMeal` and the file's existing tests first to learn what other mocks are needed (`mealTypeDefinition.findUnique`, `syncState`). Cases:
  - Date changes to another day, no `sortOrder` in input, `aggregate` returns `_max.sortOrder = 30`: expect `prismaMock.meal.update` data to contain `sortOrder: 40`.
  - Meal type changes on the same day with no `sortOrder`: same append behavior.
  - Date and mealType unchanged, no `sortOrder`: `update` data has NO `sortOrder` key and `aggregate` is not called.
  - An explicit `sortOrder` in input: used as-is and `aggregate` not called.
  - Moving to the bank (`date: null`) with no `sortOrder`: no `sortOrder` key and no `aggregate` call.
  Run them and record that the append cases FAIL.
- [x] 2. In `src/main/server/services/meal-service.ts` `updateMeal`:
  - Extend the `findUnique` `select` with `date: true` and `mealType: true`.
  - After computing `normalizedDate` and `mealTypeFields`, compute `nextDate = normalizedDate !== undefined ? normalizedDate : currentMeal.date`, `nextType = mealTypeFields.mealType ?? currentMeal.mealType`.
  - Compute `slotChanged = nextDate !== null && (currentMeal.date === null || nextDate.getTime() !== currentMeal.date.getTime() || nextType !== currentMeal.mealType)`.
  - When `input.sortOrder === undefined && slotChanged`, set a local `appendedSortOrder = await this.getNextSortOrder(prisma, nextDate, nextType)` and write it into the update data; otherwise keep the existing `input.sortOrder` rule.
  - Existing tests that call `updateMeal` (`meal-service.last-made.test.ts`) may need an `aggregate` mock if they change the date; adjust those mocks minimally if (and only if) `npm test` shows they now fail.
- [x] 3. Write failing renderer tests (update the Phase 2 tests tagged "changes in Phase 14"):
  - Slot-target move: the PATCH body still has NO `sortOrder` key (the server appends) and `recordAction` is `move` (no change here; Phase 15 extends the record).
  - Cross-slot Swap: the two PATCH bodies must contain `sortOrder` values exchanged: `m1` receives `l1`'s `sortOrder`, `l1` receives `m1`'s. Change the fixtures so the two meals have different `sortOrder`s (for example `m1` 20, `l1` 10) so the exchange is observable. Update the tag text to "C1/D4".
  - Add a unit test for the new calendar helper `getNextSlotSortOrder(meals, date, type)` (max `sortOrder` of meals in the slot + 10, or 10 when empty) in `calendar.test.ts`.
  - Record that the Swap test FAILS before the fix.
- [x] 4. Add `getNextSlotSortOrder` to `calendar.ts` (uses `filterSlotMeals`). In `pages/meal-plan.tsx`:
  - Change `patchMeal`'s `changes` type to `Partial<Pick<EditableMeal, "date" | "type">> & { sortOrder?: number }`; include `payload.sortOrder` only when provided; return the parsed response (`CalendarMeal`) instead of nothing.
  - In `onMoveMeal` optimistic cache update, set `sortOrder: getNextSlotSortOrder(current, normalizedTargetDate, targetType)` on the moved meal (the server value replaces it after invalidation). Do not send `sortOrder` in the PATCH.
  - In the cross-slot branch of `onSwapMeals`, send `sortOrder: targetMeal.sortOrder` for the dragged meal and `sortOrder: draggedMeal.sortOrder` for the target meal, and set the same values in the optimistic cache.
- [x] 5. Run all new and updated tests; they must pass. Run the whole suite.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Server append tests failed before the fix | Mandatory | Failing output of `npx vitest run src/main/server/services/meal-service.reorder.test.ts -t "slot moves"` recorded before Task 2 | PASS — reviewed the recorded pre-edit failure: 2 failed, 3 passed, 7 skipped; both slot-change cases lacked expected `sortOrder: 40`. |
| Server: slot change appends; unchanged slot, explicit sortOrder and bank moves do not | Mandatory | `npx vitest run src/main/server/services/meal-service.reorder.test.ts src/main/server/services/meal-service.last-made.test.ts` exits 0 | PASS — independently rerun: 2 files / 14 tests passed. |
| Renderer: swap exchanges sortOrder; move sends no sortOrder | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 (swap test failed before Task 4, recorded) | PASS — independently rerun: 1 file / 21 tests passed. The move PATCH omits `sortOrder`; cross-slot swap sends the two exchanged values. Reviewed the recorded pre-fix red result. |
| Helper unit test | Mandatory | `npx vitest run src/renderer/lib/calendar.test.ts` exits 0 | PASS — independently rerun: 1 file / 21 tests passed; verifies max slot order + 10 and 10 for an empty slot. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently rerun: `npm test` passed (135 files / 825 tests); lint and web build exited 0. Existing stale Browserslist data and >500 kB chunk warnings remain; Vitest also printed its existing “Not implemented: navigation to another Document” message. |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PASS — independently verified no MealBank paths, routes, schema, unrelated plan paths or undo changes for Phase 14. `meal-plan.module.css` remains listed only for the previously accepted D23 baseline rule; no Phase 14 CSS change. `git diff --check` exited 0. |
| **Manual Validation:** user moves a meal into a slot that already holds 2+ meals and swaps two meals across slots; confirms the moved meal appears last and swapped meals keep each other's position | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `meal-service.ts`, `meal-service.reorder.test.ts` (and `meal-service.last-made.test.ts` only if needed), `calendar.ts`, `calendar.test.ts`, `pages/meal-plan.tsx`, `meal-plan.slot-drop.test.tsx`.
- No schema change, no route change, no API shape change. Do not touch undo code here (Phase 15).
- Edit-modal saves that change date or type also append (consequence of D3); do not special-case them.
- Do not edit Meal Bank files or other plans.

### Phase Record
- **Artifacts created/modified:** Updated `src/main/server/services/meal-service.ts`, `src/main/server/services/meal-service.reorder.test.ts`, and `src/main/server/services/meal-service.last-made.test.ts`; updated `src/renderer/lib/calendar.ts` and `src/renderer/lib/calendar.test.ts`; updated `src/renderer/pages/meal-plan.tsx` and `src/renderer/pages/meal-plan.slot-drop.test.tsx`; updated this Phase 14 task/evidence record.
- **Red-before evidence (before Task 2):** `npx vitest run src/main/server/services/meal-service.reorder.test.ts -t "slot moves"` exited 1:
  ```text
  Test Files  1 failed (1)
  Tests  2 failed | 3 passed | 7 skipped (12)
  ```
  The failures were `MealService.updateMeal slot moves > appends to the target slot when the date changes` and `... > appends to the target slot when the meal type changes on the same day`. The received Prisma update data was `{ date: 2026-04-04T12:00:00.000Z }` and `{ mealType: "LUNCH" }`; neither had the expected `sortOrder: 40`. This was captured before modifying `meal-service.ts`.
- **Server validation:** After Task 2, `npx vitest run src/main/server/services/meal-service.reorder.test.ts src/main/server/services/meal-service.last-made.test.ts` passed (2 files / 14 tests). The first attempt failed because the existing last-made update fixture omitted selected `date`/`mealType`; adding those fields resolved the test-only mismatch. The permitted test file was the only extra Phase 14 artifact needed.
- **Renderer red-before evidence (before Task 4):** `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx -t "C1/D4"` exited 1 (1 failed, 20 skipped). `[C1/D4] cross-slot meal swap sends exchanged sortOrder values` expected `sortOrder: 10` and `sortOrder: 20`; the actual PATCH bodies contained `date`, `mealType` and `mealTypeDefinitionId` but no `sortOrder`. This was captured before modifying renderer production code.
- **Helper test-first evidence (before Task 4):** Added the `getNextSlotSortOrder` test in `calendar.test.ts`; `npx vitest run src/renderer/lib/calendar.test.ts -t "next sortOrder"` exited 1 (1 failed, 20 skipped) with `TypeError: getNextSlotSortOrder is not a function`, confirming the helper was not yet implemented.
- **Diff summary:** `updateMeal` now reads the existing date/type and assigns the next target-slot order only when the scheduled slot changes without an explicit order. The calendar helper returns the slot maximum plus 10 (or 10 when empty); move optimism uses that order while the move PATCH omits it; swap PATCHes and optimistic updates exchange the two existing orders.
- **Green validation:** Independently reran `npx vitest run src/main/server/services/meal-service.reorder.test.ts src/main/server/services/meal-service.last-made.test.ts` (2 files / 14 tests), `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` (1 file / 21 tests), and `npx vitest run src/renderer/lib/calendar.test.ts` (1 file / 21 tests). Independent Standard Gate passed: `npm test` (135 files / 825 tests), `npm run lint`, and `npm run build:web`. Build warnings are existing stale Browserslist data and large chunks; Vitest printed “Not implemented: navigation to another Document” while still passing. `git diff --check` passed.
- **Scope review:** Phase 14 changes are limited to the seven source/test files above and this plan. No schema, route, API shape, Meal Bank, CSS, undo, or other-plan changes; the pre-existing D23 CSS rule remains untouched. `git status --short` also retains accepted Phases 1-13 changes; no commit was made. Manual validation remains pending/user-owned. Phase 14 is accepted and COMPLETED; final plan verification remains NOT_RUN.
- **Decisions/deviations:** No implementation deviations. As permitted by Task 2, the existing last-made update test fixture gained only its `date` and `mealType` current-row fields because its first post-change run failed when those newly selected values were absent.
- **Next-phase context:** Phase 15 makes undo/redo restore the full state of moved and swapped meals, using `patchMeal`'s new return value for the server-assigned `sortOrder`.

## Phase 15: C2 - undo/redo of move and swap restores full state (D5)
- **Status:** COMPLETED
- **Objective:** Undo/redo of `move` and `swap` restores date, mealType, mealTypeDefinitionId and sortOrder, not just date/mealType. Existing stack entries and the `bank-transfer` behavior stay valid.
- **Dependencies:** Phase 14 completed.
- **Exit Deliverable:** Exported `undoReversibleAction` and `redoReversibleAction` in `use-meal-undo-redo.ts`; extended `MoveAction`/`SwapAction`.

### Tasks
- [x] 1. Write failing tests first in `use-meal-undo-redo.test.ts`, mocking `@/lib/api` (`vi.mock("@/lib/api", () => ({ fetchJson: mocks.fetchJson }))`, hoisted mock). Test the new exported helpers:
  - `undoReversibleAction` for a `move` with `fromMealTypeDefinitionId: "def-a"`, `fromSortOrder: 20`: the PATCH body includes `date`, `mealType`, `mealTypeDefinitionId: "def-a"`, `sortOrder: 20`. `redoReversibleAction` uses the `to*` values.
  - A `move` in the OLD shape (no new fields) sends only `date` and `mealType` (backward compatible).
  - `swap` undo restores each meal's own pre-action state; `swap` redo gives meal1 meal2's state and vice versa, including `sortOrder` (consistent with D4).
  - Existing `bank-transfer` body unchanged.
  - Record that the new-shape tests FAIL before the implementation (the helpers do not exist yet).
- [x] 2. In `use-meal-undo-redo.ts`:
  - Add optional fields. `MoveAction`: `fromMealTypeDefinitionId?: string | null`, `fromSortOrder?: number`, `toMealTypeDefinitionId?: string | null`, `toSortOrder?: number`. `SwapAction`: `meal1MealTypeDefinitionId?: string | null`, `meal1SortOrder?: number`, `meal2MealTypeDefinitionId?: string | null`, `meal2SortOrder?: number` (each describes that meal's PRE-action state, matching how `meal1Date`/`meal1Type` already work).
  - Create exported `undoReversibleAction(action)` and `redoReversibleAction(action)` that handle the types `move`, `swap`, `reorder`, `bank-transfer` using the existing `patchMealApi` / `reorderSlotMealsApi`. Include `mealTypeDefinitionId` / `sortOrder` in the PATCH body only when the field is not `undefined`.
  - Make the `undo` and `redo` switch cases for those four types call the helpers, then push to the opposite stack exactly as today. Leave the `add` and `delete` cases untouched.
- [x] 3. In `pages/meal-plan.tsx`:
  - `onMoveMeal`: keep the PATCH response (Phase 14's `patchMeal` return) as `updated`. Record `fromMealTypeDefinitionId: meal.mealTypeDefinitionId`, `fromSortOrder: meal.sortOrder`, `toMealTypeDefinitionId: targetDefinition?.id ?? null`, and `toSortOrder: updated.sortOrder` only when `updated.sortOrder` is a number.
  - `onSwapMeals` cross-slot branch: record `meal1MealTypeDefinitionId`/`meal1SortOrder` from `draggedMeal` and `meal2MealTypeDefinitionId`/`meal2SortOrder` from `targetMeal` (their pre-action values).
  - Update the Phase 2 page tests to assert the extended `recordAction` payloads.
- [x] 4. Update `rebindMealId` only if you add a new meal-id reference (none here). Run all tests.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| New-shape tests failed before the fix | Mandatory | Failing output of `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts` recorded before Task 2 | PASS (required red): reviewed recorded pre-implementation output: exit 1, 1 failed file; 8 failed / 1 passed tests. Full-state move and swap tests failed because `undoReversibleAction` was not exported yet (2026-11-11). |
| Undo/redo restore full state; old shape unchanged | Mandatory | `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts` exits 0 | PASS: independently reran the hook and page focused command (2 files / 34 tests passed). Hook coverage includes full-state move, old-shape move/swap, null/zero versus omitted fields, own-state swap undo / crossed-state redo, reorder, and bank-transfer. |
| Page records the extended payloads | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 | PASS: independently reran the page test as part of the focused command; 25 tests passed. Assertions cover the exact move/swap action payloads, numeric returned move orders, omitted non-numeric orders, and original swap definitions. Browserslist warning: caniuse-lite data is 8 months old. |
| `bank-transfer` request bodies unchanged | Mandatory | The `bank-transfer` assertions in `use-meal-undo-redo.test.ts` and `meal-plan.slot-drop.test.tsx` pass | PASS: both focused suites pass; helper tests verify unchanged endpoint fields and null fallbacks for both undo and redo. Existing page bank-transfer assertions unchanged and passing. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS: independently reran all commands. `npm test`: 135 files / 837 tests passed; lint exited 0; web build exited 0, 5,763 modules transformed. Existing warnings: stale Browserslist data, `Not implemented: navigation to another Document`, and the `index` chunk at 525.12 kB. |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PASS: current status contains no Meal Bank sidecar, no out-of-scope plan path, and no Phase 15 CSS change. The CSS path is present from the previously accepted D23 baseline only. `git diff --check` independently passed; Git emits existing line-ending normalization notices, not whitespace errors. |

### Scope & Diff Guardrails
- Allowed edits: `use-meal-undo-redo.ts`, `use-meal-undo-redo.test.ts`, `pages/meal-plan.tsx`, `meal-plan.slot-drop.test.tsx`.
- New fields are optional only. Do not change `bank-transfer` or the `add`/`delete` handling. Do not change `MealSnapshot`.

### Phase Record
- **Artifacts created/modified:** `src/renderer/components/meal-plan/use-meal-undo-redo.ts`, `src/renderer/components/meal-plan/use-meal-undo-redo.test.ts`, `src/renderer/pages/meal-plan.tsx`, `src/renderer/pages/meal-plan.slot-drop.test.tsx`; only Phase 15 tasks/evidence in this plan.
- **Decisions/deviations:** None. Optional move/swap fields are omitted from serialized PATCH bodies when undefined; null definitions and zero order are preserved. Both helpers retain existing reorder and bank-transfer API semantics. Hook routes only the four reversible cases through the helpers and retains opposite-stack/error behavior. `add`/`delete`, `MealSnapshot`, and `rebindMealId` unchanged. Prior dirty changes preserved; no commit, worktree, reset, stash, or Phase 16 work. The orchestrator independently reviewed the changes, reran focused tests and the Standard Gate, and accepted Phase 15. No implementation blockers identified.
- **Next-phase context:** Phase 16 adds the `slot-batch` undo action. It extends `undoReversibleAction`/`redoReversibleAction` and the server response.

## Phase 16: C3 - slot-level move/swap is undoable (D6, D11)
- **Status:** COMPLETED
- **Objective:** Whole-slot move and swap record an undo action that restores the exact pre-action state of every affected meal in both slots. Today `applySlotAction` never calls `recordAction` and the hook has no such type.
- **Dependencies:** Phase 15 completed.
- **Exit Deliverable:** `slot-batch` undo action type; additive `affectedBefore`/`affectedAfter` fields on the slot-batch response.

### Tasks
- [x] 1. Write failing tests first:
  - Server (`meal-service.reorder.test.ts`, in the existing `applySlotBatchAction` describe): the result of a `move` and of a `swap` includes `affectedBefore` and `affectedAfter`, arrays of `{ mealId, date (ISO string or null), mealType, mealTypeDefinitionId (or null), sortOrder }` for ALL meals of both slots. `affectedBefore` is built from the rows fetched before any update (`sourceMeals` then `targetMeals`); `affectedAfter` from `nextSourceMeals` then `nextTargetMeals`. The existing mock `findMany` call sequence must stay valid (no extra `findMany`).
  - Route (`src/main/server/routes/meals.slot-batch.test.ts`): update the existing success `toEqual` to include `affectedBefore` and `affectedAfter` passed through from the mocked service result.
  - Hook (`use-meal-undo-redo.test.ts`): `undoReversibleAction({ type: "slot-batch", before, after, summary })` issues one PATCH per `before` entry, sequentially, each body `{ date, mealType, mealTypeDefinitionId, sortOrder }`; `redoReversibleAction` uses `after`. Also `rebindMealId` remaps `mealId` inside `before` and `after`.
  - Page (`meal-plan.slot-drop.test.tsx`; update the two tests tagged "changes in Phase 16"): `applySlotBatchAction` mock resolves with `affectedBefore`/`affectedAfter`; expect `recordAction` called once with `type: "slot-batch"` and those arrays; the `applySlotBatchAction` mock is called as before.
  - Recorded the pre-fix failure below before any production edits.
- [x] 2. Server: in `applySlotBatchAction`, build and return `affectedBefore` and `affectedAfter` alongside the existing fields (keep `movedCount`, `sourceMeals`, `targetMeals`). In `routes/meals.ts` slot-batch response `data`, add `affectedBefore: data.affectedBefore` and `affectedAfter: data.affectedAfter` (keep the existing four fields). Also return empty arrays from the `sameSlot` early return.
- [x] 3. Renderer API: in `src/renderer/lib/api.ts` extend the `applySlotBatchAction` response type with `affectedBefore: SlotMealState[]` and `affectedAfter: SlotMealState[]`. Define `SlotMealState` once (`{ mealId: string; date: string | null; mealType: string; mealTypeDefinitionId: string | null; sortOrder: number }`) in `use-meal-undo-redo.ts`, export it, and import it from `api.ts` as a type.
- [x] 4. Hook: add `SlotBatchAction = { type: "slot-batch"; before: SlotMealState[]; after: SlotMealState[]; summary: string }` to `MealUndoAction`. Add `slot-batch` to `undoReversibleAction`/`redoReversibleAction` (sequential `patchMealApi` per entry with explicit `sortOrder`, so a retry after a partial failure is idempotent) and to `rebindMealId`. Add the case to the `undo`/`redo` switches that call the helpers.
- [x] 5. Page: in `applySlotAction`, capture the response of `applySlotBatchAction`; if `affectedBefore.length > 0` call `recordAction({ type: "slot-batch", before, after, summary })` with summary `Moved <n> meal(s)` for `move` and `Swapped slots` for `swap`. Keep the invalidate call.
- [x] 6. Run all new and updated tests; they must pass.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| New tests failed before the fix | Mandatory | `npx vitest run src/main/server/services/meal-service.reorder.test.ts src/main/server/routes/meals.slot-batch.test.ts src/renderer/components/meal-plan/use-meal-undo-redo.test.ts src/renderer/pages/meal-plan.slot-drop.test.tsx` | PASS — reviewed recorded pre-fix output: exit 1; 4 files failed, 8 tests failed and 44 passed. All eight slot-batch service, route, hook, and page regressions are named in the Phase 16 record; representative failures included undefined `affectedBefore`, omitted route arrays, missing PATCH/ID rebinding, and no page `recordAction`. Captured before production edits. |
| Server returns before/after state | Mandatory | `npx vitest run src/main/server/services/meal-service.reorder.test.ts src/main/server/routes/meals.slot-batch.test.ts` | PASS — independently reran: exit 0; 2 files / 16 tests. Existing `sourceCount`, `targetCount`, `action`, and `movedCount` assertions remain. |
| Slot-batch undo/redo restores exact state | Mandatory | `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts` | PASS — independently reran: exit 0; 1 file / 11 tests, including sequential PATCHes and rebinding both state arrays. |
| Page records one `slot-batch` action for move and swap | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` | PASS — independently reran: exit 0; 1 file / 25 tests. |
| Existing response fields unchanged | Mandatory | The updated route test asserts `action`, `sourceCount`, `targetCount`, and `movedCount` | PASS — independently verified in the server/route focused run above. |
| Standard Gate | Mandatory | `npm test`; `npm run lint`; `npm run build:web` | PASS — independently reran: `npm test` passed (135 files / 840 tests); lint and web build exited 0. Existing warnings: stale Browserslist data, Vitest’s “Not implemented: navigation to another Document,” and a Vite chunk over 500 kB. |
| Forbidden paths untouched | Mandatory | Compare `git status --short` with the checkout state at task entry and inspect Phase 16 diff | PASS — independently reviewed status and Phase 16 changes: no MealBankSidecar files, no plans outside this plan, and no Phase 16 CSS edits. `meal-plan.module.css` remains the previously accepted D23 baseline change. `git diff --check` exited 0; Git emitted only line-ending normalization notices. |
| **Manual Validation:** user moves a whole slot onto an empty slot and swaps two occupied slots, then presses Undo and Redo and confirms the original and new orders return exactly, including across a week flip | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `meal-service.ts`, `routes/meals.ts`, `meal-service.reorder.test.ts`, `meals.slot-batch.test.ts`, `src/renderer/lib/api.ts`, `use-meal-undo-redo.ts` and its test, `pages/meal-plan.tsx`, `meal-plan.slot-drop.test.tsx`.
- The API change is additive and optional for old clients (D11). No schema change, no new dependency, no new endpoint.

### Phase Record
- **Artifacts created/modified:** `src/main/server/services/meal-service.ts`, `src/main/server/routes/meals.ts`, `src/main/server/services/meal-service.reorder.test.ts`, `src/main/server/routes/meals.slot-batch.test.ts`, `src/renderer/lib/api.ts`, `src/renderer/components/meal-plan/use-meal-undo-redo.ts`, `src/renderer/components/meal-plan/use-meal-undo-redo.test.ts`, `src/renderer/pages/meal-plan.tsx`, `src/renderer/pages/meal-plan.slot-drop.test.tsx`.
- **Decisions/deviations:** D11 applied; additive response fields only, no schema, dependency, endpoint, or findMany sequence changes. Undo/redo for slot-batch and composite actions uses sequential per-meal PATCHes, so a mid-sequence failure can leave partial state; retries are idempotent because each PATCH carries an explicit `sortOrder`. No batch endpoint was added. `meal-plan.module.css` was pre-existing dirty work and was preserved untouched. The orchestrator independently reviewed the implementation and reran all focused checks and the Standard Gate; Phase 16 is accepted. Optional manual validation remains pending.
- **Next-phase context:** Phase 17 makes "Insert here" a single undo step using a `composite` action built from the helpers.

## Phase 17: C4 - "Insert here" is one undo step (D7)
- **Status:** COMPLETED
- **Objective:** `insertMealIntoTargetSlot` moves into the target slot, reorders there, and records ONE composite undo action. Today, inserting into a slot with one existing meal can skip the reorder because the guard reads the captured pre-move `meals`; when reordering proceeds it records two (`move` then `reorder`).
- **Dependencies:** Phase 16 completed.
- **Exit Deliverable:** `composite` undo action; one `recordAction` call for Insert.

### Tasks
- [x] 1. Write failing tests first:
  - Hook (`use-meal-undo-redo.test.ts`): `undoReversibleAction` for `{ type: "composite", actions: [moveAction, reorderAction], summary }` applies the sub-actions in REVERSE order (reorder undone first, then move); `redoReversibleAction` applies them in forward order. `rebindMealId` remaps ids inside composite members.
  - Page: update the Phase 2 test tagged "changes in Phase 17" so that after `Pick Insert` a one-meal target slot gets the PATCH and reorder request, and `recordAction` is called ONCE with `type: "composite"` and `actions` containing a `move` entry then a `reorder` entry. Keep the PATCH and reorder request assertions.
  - Record that they FAIL before implementation.
- [x] 2. Hook: add `CompositeAction = { type: "composite"; actions: ReversibleMemberAction[]; summary: string }` where `ReversibleMemberAction` is `MoveAction | SwapAction | ReorderAction | BankTransferAction | SlotBatchAction` (never `composite`, `add` or `delete`). Add it to `MealUndoAction`, `undoReversibleAction`/`redoReversibleAction` (undo iterates last to first, redo first to last, each awaited) and `rebindMealId` (recurse into members). Add the `composite` case to the `undo`/`redo` switches.
- [x] 3. Page: add an options argument `{ record?: boolean }` (default true) to `onMoveMeal` and `reorderMealsInSlot`. When `record` is false they perform the work and RETURN the action object they would have recorded (or null if nothing happened) instead of calling `recordAction`. `insertMealIntoTargetSlot` calls both with `record: false`, and if both returned actions it calls `recordAction({ type: "composite", actions: [moveAction, reorderAction], summary: `Inserted ${draggedMeal.name}` })`; if only the move happened it records the move action alone. All other callers keep the default (records as today). Ensure the reorder eligibility and ordered ids use the post-move cache state rather than the captured pre-move `meals` array so a target slot with one existing meal is reordered after insertion (D24).
- [x] 4. Run all tests. Run `npm run check:changelog` and report the result (D9); add a changelog entry ONLY if it fails and only in the format the check requires.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| New tests failed before the fix | Mandatory | Failing output recorded before Task 2 | PASS — reviewed recorded pre-fix run: `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts src/renderer/pages/meal-plan.slot-drop.test.tsx` exited 1; 2 files failed, 3 tests failed and 35 passed. Composite undo/redo expected four calls but received none; composite ID rebinding left member IDs unchanged; the one-meal Insert test expected one reorder call but received none. |
| Composite undo/redo order | Mandatory | `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts` exits 0 | PASS — independently reran: 1 file / 13 tests; verifies reverse undo, forward redo, and member ID rebinding. |
| Insert records exactly one action | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 (asserts `recordAction` called once with `type: "composite"`) | PASS — independently reran: 1 file / 25 tests; one-meal target produced the move PATCH, reorder request, and one composite action containing move then reorder. |
| Other drops still record as before (move, swap, reorder, slot-batch, bank-transfer) | Mandatory | The corresponding tests in `meal-plan.slot-drop.test.tsx` pass unchanged | PASS — independently reran the page suite (25 tests), including assertions for move, swap, reorder, slot-batch, and bank-transfer. |
| Changelog check reported (D9) | Mandatory | `npm run check:changelog` output recorded; entry added only if it failed | PASS — independently ran `npm run check:changelog`; `CHANGELOG.md` entry for 1.3.2 passes the release notes format; no entry added. |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PASS — independently reran all commands: `npm test` passed (135 files / 842 tests), lint and web build exited 0. Existing output warnings: stale Browserslist data, Vitest navigation-not-implemented, and a chunk over 500 kB.
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PASS — independently reviewed status and Phase 17 changes: no MealBankSidecar files and no plan path outside this plan. `meal-plan.module.css` remains the previously accepted baseline change and was not edited in Phase 17; `git diff --check` exited 0 with only existing line-ending normalization notices.
| **Manual Validation:** user uses "Insert here" from the drop popover, presses Undo once, and confirms the meal returns to its original slot and position in one step; Redo reapplies it | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `use-meal-undo-redo.ts` and its test, `pages/meal-plan.tsx`, `meal-plan.slot-drop.test.tsx`.
- Composite members exclude `add` and `delete` (they rebind ids and touch both stacks).
- Do not edit Meal Bank files or other plans.

### Phase Record
- **Artifacts created/modified:** `src/renderer/components/meal-plan/use-meal-undo-redo.ts`, `src/renderer/components/meal-plan/use-meal-undo-redo.test.ts`, `src/renderer/pages/meal-plan.tsx`, `src/renderer/pages/meal-plan.slot-drop.test.tsx`.
- **Decisions/deviations:** No scope deviations. Composite members are awaited in the required order, and member IDs are rebound recursively. Insert suppresses individual move/reorder recording and commits a single composite only after both operations succeed; if only the move succeeds or reorder is skipped/fails, the move remains undoable. Reorder eligibility reads the current query cache after the move. The page test updates its mocked meal data on the move PATCH to model the server response observed during invalidation/refetch. No changelog entry was needed. The orchestrator independently reviewed the implementation and reran every Mandatory check; Phase 17 is accepted. No commit, worktree, reset, or stash. Manual validation remains pending/user-owned.

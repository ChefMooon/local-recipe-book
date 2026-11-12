---
name: meal-bank-drawer-redesign
status: COMPLETED
verification_status: AUTOMATED_PASSED_MANUAL_COMPLETED_USER_REPORTED
updated: 2026-11-12
---
# Plan: Meal Bank drawer redesign (icon actions, persistent handle + sliding panel, undo on remove)

## Objective and scope
Improve the look, layout and animation of the Meal Bank drawer (left | right | bottom) on the meal plan page while keeping all functionality.

In scope:
1. Card actions become a compact icon-button row with tooltips.
2. Persistent handle plus an always-mounted, inert-when-collapsed sliding panel, using CSS transitions, with no animation on initial or persisted load, and reduced-motion support.
3. Remove gets an Undo action on the existing toast (page-level, immediate delete plus restore).
4. Drag/drop behaviour is kept, with a drop message and handle grow/glow added.
5. Header becomes a short hint plus a "Scheduling to <date>" chip.
6. Handle polish: chevron, muted/accent count, pulse on count increase, no magic offsets, viewport clamps.

Out of scope: drag-handle reorder, data model/IPC/API changes, a new toast system, calendar drag behaviour, first-meal preview on the handle, persisting placement, error handling of other bank handlers (duplicate/schedule/drop).

Files touched (whole plan):
- src/renderer/components/meal-plan/MealBankSidecar.tsx
- src/renderer/components/meal-plan/meal-plan.module.css
- src/renderer/components/meal-plan/MealBankSidecar.test.tsx
- src/renderer/pages/meal-plan.tsx (Phase 4 only)

## Execution harness (Codex desktop: Terra orchestrator, Luna workers)
Run this plan in the Codex desktop app with the `orch-luna` skill (`~/.codex/skills/orch-luna`).
- **Orchestrator:** the invoking Codex session, started on model `gpt-6.1-terra`. It owns scope, sequencing, decisions with the user, handoff review, and the final report. It does not implement phases itself and does not delegate orchestration, plan acceptance, user decisions or the final status.
- **Workers:** one `gpt-6-luna` subagent per phase, spawned with `collaboration.spawn_agent`, `fork_turns: "none"`, a self-contained brief and a unique task name (`luna_phase_1` ... `luna_phase_5`). Reasoning effort is the phase's `worker:` value (`medium`; `low` for Phase 5). Never select or spawn `gpt-6-astra`. If Luna is unavailable, stop and say so; do not substitute another model.
- **Brief contents per phase:** the "Objective and scope", "Conventions and checks" and "Design decisions" sections verbatim, that phase's full section, and the instruction: preserve unrelated changes, touch only the phase's listed files, do not commit, do not edit this plan file, and report changed files, deviations, each check command with its real output, and blockers.
- **Strictly sequential:** do not spawn a phase worker before the previous phase's handoff has been reviewed and accepted. No parallel workers, no worktrees.
- **Handoff review (`review: handoff`):** after each phase the orchestrator inspects `git diff` against the phase's file list and acceptance bullets, and re-runs the phase's `checks` itself; worker-reported results are not evidence. Fix in-scope gaps by sending the same phase back to a worker with specific corrections before moving on.
- **Deep review (`review: deep`, Phases 2 and 4):** in addition, the orchestrator reads the full changed code of the phase against every acceptance bullet and the cited design decisions (D6-D9 for Phase 2; C1-C3 findings for Phase 4) before accepting.
- **Plan bookkeeping:** only the orchestrator edits this file. After accepting a phase it sets that phase's `status` to `DONE` and fills `result:` with the worker's report plus its own check output.
- **Final review:** after Phase 5, the orchestrator runs `npm test`, `npm run lint` and `npm run build:web` once more, reviews the whole `git diff` against "Files touched (whole plan)", and reports with the manual verification list from "Risks and open questions". Do not commit unless the user asks.

## Conventions and checks
- Test: `npm test` (single file: `npx vitest run src/renderer/components/meal-plan/MealBankSidecar.test.tsx`)
- Lint/type-check: `npm run lint`; best-effort `npx tsc --noEmit -p tsconfig.web.json` (if it fails for reasons unrelated to the touched files, record the pre-existing errors in the phase result and continue)
- Build: `npm run build:web`
- Do not commit. Phases are strictly sequential (shared files). Every phase ends with tests and lint green.
- Icons: named imports from `@phosphor-icons/react`, `aria-hidden="true"`, `weight="regular"`, size 16 unless stated.
- CSS-module rule for every phase: every `styles.X` referenced in TSX or tests MUST have a `.X { ... }` rule in meal-plan.module.css. An undefined class renders the literal string "undefined" and makes `toHaveClass(styles.X)` meaningless. When a class is purely a marker, still define it with at least one declaration.
- Tests: `fireEvent` only, `// @vitest-environment jsdom` stays the first line, `afterEach` cleanup + `vi.useRealTimers()` stays.

## Design decisions
D1. Geometry: the `<aside>` stays the root, the event owner for drag/drop, and `position: fixed`. It becomes a transparent flex layout box containing [handle button][panel]. The WHOLE aside is translated; the handle is attached to the panel's inner edge and travels with it. The handle has one shape per placement and is never swapped. Reason: this is the existing proven off-screen translate approach, the viewport is the clip (no clip wrapper needed, fixed elements do not create scroll overflow), and the handle and panel can never desynchronise.
D2. DOM order is always handle first, then panel (focus order: handle, then panel). Visual order comes from `flex-direction`: right = `row`, left = `row-reverse`, bottom = `column`.
D3. Sizes:
- Handle thickness: `--meal-bank-handle-size: 32px`.
- Side handle: 32px wide x 124px tall (`--meal-bank-handle-length`), top-aligned.
- Bottom handle: 32px tall, `min-width: 9.5rem`, centred on the panel's top edge.
- Side panel width: `--meal-bank-panel-width: 276px` (240px at max-width 1024px).
- Side aside width: `min(calc(panel-width + handle-size), calc(100vw - 1rem))`.
- Side panel height: content-driven, `min-height` = handle length, `max-height: min(74vh, calc(100vh - side-top - 6rem))`.
- Bottom aside: width `min(34rem, calc(100vw - 2.5rem))`, FIXED height `min(52vh, 420px)` including the handle.
D4. Transforms (percent of the aside's own box; for sides the width is fixed, for bottom the height is fixed, so these equal the fixed panel size):
- Open: `translate3d(0,0,0)`.
- Collapsed right: `translate3d(calc(100% - var(--meal-bank-handle-size)), 0, 0)`.
- Collapsed left: `translate3d(calc(-100% + var(--meal-bank-handle-size)), 0, 0)`.
- Collapsed bottom: `translate3d(0, calc(100% - var(--meal-bank-handle-size)), 0)`.
D5. Transitions (only when the aside has class `mealBankAnimated`):
- Aside: `transform 260ms cubic-bezier(0.22, 1, 0.36, 1)`. The easing is defined once as `--meal-bank-ease` on `.mealBank`; the duration as `--meal-bank-slide-duration`.
- Panel: `opacity 180ms ease` (1 open, 0 collapsed) plus `visibility` (visible immediately on open, hidden after a 260ms delay on collapse).
- Transitions, not keyframes, so rapid toggling reverses smoothly.
D6. No initial animation: component-internal state `animate` (initially false) adds `mealBankAnimated`. It is set to true ONLY in (a) the handle click handler and (b) the hover-open timer callback, in the same batch as `onToggleCollapsed`, and never reset. Reason: the persisted collapsed value arrives asynchronously and the component cannot distinguish it from a user toggle; those two paths are the only user-initiated toggles. A placement change remounts and resets the flag. No page change is needed. CSS transitions read the after-change style, so adding the class in the same commit as the transform change still animates.
D7. Inert: the panel gets `inert={collapsed}` AND `aria-hidden={collapsed ? true : undefined}`, both following the logical prop immediately. `aria-hidden` is required because testing-library `getByRole` does not honour `inert`, and the panel's add button label "Add a meal to the Meal Bank" would otherwise collide with `/Meal Bank/i` handle queries in collapsed tests.
D8. Pointer events: `.mealBank { pointer-events: none }`, `.mealBankHandle, .mealBankPanel { pointer-events: auto }`. Reason: the transparent aside box (for example the strip under a side handle) must not block the calendar or accept drops. Events from the handle and panel still bubble to the aside's drag handlers. The collapsed panel additionally gets `pointer-events: none`.
D9. Focus return: `useLayoutEffect` on `collapsed`. If collapsed and `panelRef.current.contains(document.activeElement)`, focus the handle. A layout effect runs before the browser's focus fixup for inert content.
D10. Handle a11y: `aria-label="Toggle Meal Bank drawer"` (unchanged), `aria-expanded={!collapsed}`, `aria-controls={panelId}`, `aria-describedby={countDescriptionId}` pointing at a visually hidden sibling span with text `${n} banked meal` / `${n} banked meals`. Ids come from `useId()`. The aside gets `aria-label="Meal Bank"` and `data-placement={placement}`.
D11. Class renames: `mealBankTab*` becomes `mealBankHandle*` (`mealBankHandle`, `mealBankHandleVertical`, `mealBankHandleHorizontal`, `mealBankHandleLabel`, `mealBankHandleCount`). `mealBankLeft/Right/Bottom/Open/Collapsed/DropActive/HoverOpening` are kept. Tests are updated in the same phase.
D12. Card actions: a module-level helper component `BankCardAction` in MealBankSidecar.tsx wraps the shared Tooltip. Buttons are 30x30px ghost icon buttons. Up/Down use native `disabled` (no tooltip when disabled is accepted). Remove is pushed right with `margin-left: auto` and has a danger hover colour from a local custom property `--meal-bank-danger` (`#b4443a`, dark theme `#e58f84`). Reason: no confirmed danger token exists in the brief; a local variable avoids guessing token formats.
D13. Tooltip suppression: `suppressTooltips = isCalendarMealDragging || isBankCardDragging`, implemented by NOT rendering `<TooltipContent>` when suppressed. This avoids switching Radix between controlled and uncontrolled. `isBankCardDragging` is local state set on card dragstart and cleared on card dragend, plus window `dragend`/`drop` capture listeners while set.
D14. Drop feedback:
- `mealBankDragTarget` on the aside while `isCalendarMealDragging && !dragDisabled`: the handle scales to 1.12 from its outer edge and glows.
- `mealBankDropActive` (existing state): outline on panel and handle.
- `mealBankHoverOpening`: orange ring on the handle.
- The message "Drop to move to Meal Bank" is an overlay inside the panel, rendered only when `dropActive && isCalendarMealDragging`. When collapsed, the handle highlight is the feedback until the 450ms hover-open reveals the panel and its message.
D15. Count pulse: fires when `meals.length` increases versus the previous render AND neither the previous nor the current render has `isLoading` true; never on mount. Implemented by bumping a `pulseKey` used as the React `key` of the count element plus a pulse class. Keyframe: scale 1 to 1.28 to 1 over 420ms.
D16. Chevron: a single icon per placement for the collapsed direction (right: `CaretLeft`, left: `CaretRight`, bottom: `CaretUp`), rotated 180deg by class `mealBankHandleChevronOpen` when open. The rotation transition is gated by `mealBankAnimated`. `CaretDown` is not imported because the rotation covers it.
D17. Remove with undo: immediate delete plus an Undo action on the existing toast, restoring via the existing `createMealFromSnapshot`, mirroring the calendar-meal toast. This DEVIATES from the earlier settled "deferred delete"; see Decisions and deviations.
D18. Reduced motion: one `@media (prefers-reduced-motion: reduce)` block, placed after all mealBank rules, sets `transition: none; animation: none` on every animated mealBank selector.

## Phases

### Phase 1: Icon-button card actions with tooltips
- status: DONE
- depends_on: []
- worker: gpt-6-luna, reasoning medium
- review: handoff
- goal: Replace the five text action buttons on each bank card with a compact icon-button row using the shared Tooltip. Keep aria-labels and handlers, keep schedule pills below, suppress tooltips during drags.
- files:
  - src/renderer/components/meal-plan/MealBankSidecar.tsx
  - src/renderer/components/meal-plan/meal-plan.module.css
  - src/renderer/components/meal-plan/MealBankSidecar.test.tsx
- steps:
  1. TSX imports: add `ArrowUp, ArrowDown, PencilSimple, Copy, Trash` to the existing `@phosphor-icons/react` import (keep `Plus`). Add `import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";`. Add `type ReactNode` to the react import.
  2. Add a module-level component (above `MealBankSidecar`, not exported):
     ```tsx
     type BankCardActionProps = {
       ariaLabel: string;
       danger?: boolean;
       disabled?: boolean;
       icon: ReactNode;
       onClick: () => void;
       suppressTooltip: boolean;
       tooltip: string;
     };
     function BankCardAction({ ariaLabel, danger = false, disabled = false, icon, onClick, suppressTooltip, tooltip }: BankCardActionProps) {
       return (
         <Tooltip>
           <TooltipTrigger asChild>
             <button
               aria-label={ariaLabel}
               className={`${styles.mealBankActionBtn} ${danger ? styles.mealBankActionBtnDanger : ""}`}
               disabled={disabled}
               onClick={onClick}
               type="button"
             >
               {icon}
             </button>
           </TooltipTrigger>
           {suppressTooltip ? null : <TooltipContent>{tooltip}</TooltipContent>}
         </Tooltip>
       );
     }
     ```
  3. In `MealBankSidecar`: add `const [isBankCardDragging, setIsBankCardDragging] = useState(false);` and `const suppressTooltips = Boolean(isCalendarMealDragging) || isBankCardDragging;`.
     - Card main button: in the existing `onDragStart` add `setIsBankCardDragging(true);` after the payload is set. Add `onDragEnd={() => setIsBankCardDragging(false)}`.
     - Add an effect: `useEffect(() => { if (!isBankCardDragging) return; const reset = () => setIsBankCardDragging(false); window.addEventListener("dragend", reset, true); window.addEventListener("drop", reset, true); return () => { window.removeEventListener("dragend", reset, true); window.removeEventListener("drop", reset, true); }; }, [isBankCardDragging]);`
  4. Replace the five text buttons inside `<div className={styles.mealBankActions}>` with, in this order (icons all `aria-hidden="true" size={16} weight="regular"`):
     - Up: `ariaLabel={`Move ${meal.name} up`}`, tooltip "Move up", icon `ArrowUp`, `disabled={index === 0}`, onClick `moveMeal(index, index - 1)` (keep exactly the existing call expression, including any `void`).
     - Down: `ariaLabel={`Move ${meal.name} down`}`, tooltip "Move down", icon `ArrowDown`, `disabled={index === meals.length - 1}`, onClick `moveMeal(index, index + 1)`.
     - Edit: `ariaLabel={`Edit ${meal.name}`}`, tooltip "Edit", icon `PencilSimple`, onClick `onEdit(meal)`.
     - Duplicate: `ariaLabel={`Duplicate ${meal.name}`}`, tooltip "Duplicate", icon `Copy`, onClick `onDuplicate(meal)`.
     - Remove: `ariaLabel={`Remove ${meal.name}`}`, tooltip "Remove", icon `Trash`, `danger`, onClick `onDelete(meal)`.
     - All get `suppressTooltip={suppressTooltips}`. The single-meal case is covered by the two index conditions (both disabled). The schedule row below is unchanged.
  5. CSS (meal-plan.module.css):
     - Add to the existing `.mealBank` rule: `--meal-bank-danger: #b4443a;`. Add a new rule after it: `:root[data-theme="dark"] .mealBank { --meal-bank-danger: #e58f84; }`.
     - Split the combined `.mealBankActions, .mealBankScheduleRow` rule: `.mealBankScheduleRow` keeps the existing declarations (`display:flex; flex-wrap:wrap; gap:0.35rem; margin-top:0.65rem`). New `.mealBankActions { display: flex; flex-wrap: nowrap; align-items: center; gap: 0.15rem; margin-top: 0.5rem; }`.
     - New `.mealBankActionBtn { width: 30px; height: 30px; flex: 0 0 auto; display: grid; place-items: center; padding: 0; border: none; border-radius: 8px; background: none; color: var(--text-muted); cursor: pointer; transition: color 0.15s ease, background-color 0.15s ease; }`
     - `.mealBankActionBtn:hover:not(:disabled) { color: var(--green); background: rgba(59, 94, 69, 0.08); }`
     - `.mealBankActionBtn:focus-visible { outline: 2px solid rgba(59, 94, 69, 0.5); outline-offset: 1px; }`
     - `.mealBankActionBtn:disabled { opacity: 0.3; cursor: default; }`
     - `.mealBankActionBtnDanger { margin-left: auto; }`
     - `.mealBankActionBtnDanger:hover:not(:disabled) { color: var(--meal-bank-danger); background: color-mix(in srgb, var(--meal-bank-danger) 10%, transparent); }`
     - Split `.mealBankIconButton, .mealBankScheduleButton`: move the shared declarations to `.mealBankScheduleButton` alone (keep `background: var(--white)` as the final background). Delete `.mealBankIconButton` and `.mealBankIconButton:disabled`.
  6. Tests (MealBankSidecar.test.tsx):
     - Import `TooltipProvider` from "@/components/ui/tooltip".
     - Add a local `const ui = (p: typeof defaultPropsShape) => <TooltipProvider delayDuration={0}><MealBankSidecar {...p} /></TooltipProvider>;` (type it as the component's props via `React.ComponentProps<typeof MealBankSidecar>`).
     - Change `renderMealBank` to render `ui(props)` and keep its current return value exactly as is.
     - Add a new helper `renderMealBankView(overrides = {})` that builds props the same way as `renderMealBank`, calls `render(ui(props))`, and returns `{ props, rerenderWith: (next: Partial<Props>) => view.rerender(ui({ ...props, ...next })) }`.
     - If a tooltip test errors on a missing browser API (for example ResizeObserver), copy the setup used by an existing tooltip test in the repo (search tests importing `TooltipProvider`).
     - New tests:
       a. "shows tooltips on the icon actions": for the pairs [("Move Freezer Chili down","Move down"), ("Edit Freezer Chili","Edit"), ("Duplicate Freezer Chili","Duplicate"), ("Remove Freezer Chili","Remove")], run `fireEvent.focus(button); expect(await screen.findByRole("tooltip")).toHaveTextContent(text); fireEvent.blur(button);`.
       b. "disables move buttons at the list ends": "Move Freezer Chili up" disabled, "Move Freezer Chili down" enabled, "Move Pesto Pasta down" disabled, "Move Pesto Pasta up" enabled.
       c. "disables both move buttons when there is one meal": `meals: [bankMeals[0]]`; both disabled and both still in the document.
       d. "calls onDelete from the remove action": click "Remove Freezer Chili"; `onDelete` called with `bankMeals[0]`. Add an equivalent Edit test if none exists.
       e. "suppresses tooltips while a calendar meal is dragged": `isCalendarMealDragging: true`; `fireEvent.focus` on "Edit Freezer Chili"; `expect(screen.queryByRole("tooltip")).toBeNull()`.
     - Existing tests 1-15 must pass unmodified apart from the helper change.
- acceptance:
  - Each card renders exactly five action buttons with the exact aria-labels listed. No visible text labels "Up/Down/Edit/Duplicate/Remove" remain in the action row. Schedule pills are unchanged below.
  - Up/Down are rendered always and `disabled` at the ends and with a single meal.
  - `.mealBankActionBtn` is 30x30. Remove has `margin-left: auto` and the danger hover.
  - `TooltipContent` is not rendered when `isCalendarMealDragging` or a bank card drag is in progress.
  - `.mealBankIconButton` no longer exists in CSS or TSX.
  - New tests a-e exist and pass; all existing tests pass.
- checks:
  - `npx vitest run src/renderer/components/meal-plan/MealBankSidecar.test.tsx`
  - `npm test`
  - `npm run lint`
  - `npx tsc --noEmit -p tsconfig.web.json` (best effort)
- result: Icon actions, shared tooltips, drag suppression, and focused coverage implemented in the three listed files. Worker and orchestrator independently ran local Node equivalents: focused Vitest 22/22, full Vitest 125 files/724 tests, ESLint passed. Web Vite build passed outside the sandbox after sandbox access denial. Best-effort TypeScript reported existing test fixture and other repository diagnostics; no new implementation diagnostics identified. npm/npx unavailable in the sandbox. Incidental unrelated CSS formatting was removed during handoff review; diff check passed.

### Phase 2: Persistent handle + always-mounted sliding panel
- status: DONE
- depends_on: [1]
- worker: gpt-6-luna, reasoning medium
- review: deep
- review_reason: Structural rewrite of the drawer root, animation, inert/focus and drag/drop target behaviour; highest regression risk (hover-open, drop on collapsed handle, initial-load animation).
- goal: Restructure the drawer into a persistent handle plus an always-mounted panel that slides by CSS transform. Covers inert-when-collapsed, no initial animation, reduced motion, a11y attributes, focus return, add-menu closing, and pinned header with scrolling body.
- files:
  - src/renderer/components/meal-plan/MealBankSidecar.tsx
  - src/renderer/components/meal-plan/meal-plan.module.css
  - src/renderer/components/meal-plan/MealBankSidecar.test.tsx
- steps:
  1. TSX imports: add `useId, useLayoutEffect` to the react import.
  2. State and refs in `MealBankSidecar`:
     - `const panelId = useId(); const countDescriptionId = useId();`
     - `const [animate, setAnimate] = useState(false);`
     - `const handleRef = useRef<HTMLButtonElement>(null); const panelRef = useRef<HTMLDivElement>(null);`
     - Delete `useVerticalTabLabel`. Add `const isVerticalHandle = placement !== "bottom";`
     - `const countDescription = `${meals.length} banked ${meals.length === 1 ? "meal" : "meals"}`;`
  3. Toggle paths:
     - Handle onClick: `() => { setAnimate(true); onToggleCollapsed(!collapsed); }`.
     - Hover-open timer callback (inside `handleDragOver`): keep the existing body and add `setAnimate(true);` immediately before `onToggleCollapsed(false)`.
     - Do not set `animate` anywhere else and never reset it.
  4. Focus return: `useLayoutEffect(() => { if (!collapsed) return; const panel = panelRef.current; const active = document.activeElement; if (panel && active && panel.contains(active)) { handleRef.current?.focus(); } }, [collapsed]);`
  5. Add menu:
     - Keep the existing "when collapsed close add menu" effect.
     - Change the document-listener effect's guard from `showAddMenu` to `showAddMenu && !collapsed` (add `collapsed` to its deps).
     - Change the menu render condition and the add button's `aria-expanded` to use `showAddMenu && !collapsed`.
  6. Drag handlers: keep `handleDragOver`, `handleDrop`, dragleave, dragend, the unmount timer cleanup and the `!isCalendarMealDragging` reset effect exactly as they are, apart from step 3. Verify by reading that the hover timer is cleared in all of: dragleave (when leaving the aside), dragend, drop, unmount, and when `isCalendarMealDragging` becomes false. If any path is missing, add `window.clearTimeout(hoverOpenTimerRef.current)` plus ref reset plus `setHoverOpening(false)` there.
  7. Render (replace the aside's children; keep every card/list/empty/loading/error JSX and the Phase 1 action row verbatim):
     ```tsx
     <aside
       aria-label="Meal Bank"
       className={[
         styles.mealBank,
         placementClass,
         collapsed ? styles.mealBankCollapsed : styles.mealBankOpen,
         animate ? styles.mealBankAnimated : "",
         dropActive ? styles.mealBankDropActive : "",
         hoverOpening ? styles.mealBankHoverOpening : "",
       ].filter(Boolean).join(" ")}
       data-placement={placement}
       ...existing onDragEnd/onDragLeave/onDragOver/onDrop unchanged
     >
       <button
         aria-controls={panelId}
         aria-describedby={countDescriptionId}
         aria-expanded={!collapsed}
         aria-label="Toggle Meal Bank drawer"
         className={`${styles.mealBankHandle} ${isVerticalHandle ? styles.mealBankHandleVertical : styles.mealBankHandleHorizontal}`}
         onClick={...step 3}
         ref={handleRef}
         type="button"
       >
         <span className={styles.mealBankHandleLabel}>MEALS</span>
         <strong className={styles.mealBankHandleCount}>{meals.length}</strong>
       </button>
       <span className={styles.mealBankVisuallyHidden} id={countDescriptionId}>{countDescription}</span>
       <div
         aria-hidden={collapsed ? true : undefined}
         className={styles.mealBankPanel}
         id={panelId}
         inert={collapsed}
         ref={panelRef}
       >
         <div className={styles.mealBankPanelHeader}>
           {/* the existing <div className={styles.mealBankHeader}> block, unchanged (title, description, add button + menu) */}
         </div>
         <div className={styles.mealBankPanelBody}>
           {/* existing isLoading / error / empty / list conditional, unchanged */}
         </div>
       </div>
     </aside>
     ```
     - `placementClass` keeps mapping to `styles.mealBankLeft|Right|Bottom`.
     - The panel is ALWAYS rendered; remove the `collapsed ? null :` conditional.
  8. CSS: replace everything from the `.mealBank {` rule through the last collapsed tab rule (the block currently at lines 175 to ~368), plus the three `.mealBankPanel` max-height rules, with the block below. Keep `.mealBankHeaderActions`, `.mealBankAdd*`, `.mealBankTitle`, `.mealBankDescription`, `.mealBankEmpty`, `.mealBankList`, `.mealBankCard*`, `.mealBankMeal*`, and the Phase 1 rules as they are, except: change `.mealBankHeader` `margin-bottom` to `0`.
     ```css
     .mealBank {
       --meal-bank-top: calc(var(--app-header-height) + 0.8rem);
       --meal-bank-side-top: calc(var(--meal-bank-top) + 2.7rem);
       --meal-bank-chat-clearance: 6rem;
       --meal-bank-handle-size: 32px;
       --meal-bank-handle-length: 124px;
       --meal-bank-panel-width: 276px;
       --meal-bank-side-max-height: min(74vh, calc(100vh - var(--meal-bank-side-top) - var(--meal-bank-chat-clearance)));
       --meal-bank-bottom-height: min(52vh, 420px);
       --meal-bank-ease: cubic-bezier(0.22, 1, 0.36, 1);
       --meal-bank-slide-duration: 260ms;
       --meal-bank-fade-duration: 180ms;
       --meal-bank-danger: #b4443a;
       position: fixed;
       z-index: 420;
       display: flex;
       min-width: 0;
       pointer-events: none;
       transform: translate3d(0, 0, 0);
     }
     :root[data-theme="dark"] .mealBank { --meal-bank-danger: #e58f84; }
     .mealBankAnimated { transition: transform var(--meal-bank-slide-duration) var(--meal-bank-ease); }
     .mealBankOpen { transform: translate3d(0, 0, 0); }
     .mealBankLeft, .mealBankRight {
       top: var(--meal-bank-side-top);
       align-items: flex-start;
       width: min(calc(var(--meal-bank-panel-width) + var(--meal-bank-handle-size)), calc(100vw - 1rem));
       max-height: var(--meal-bank-side-max-height);
     }
     .mealBankRight { right: 0; flex-direction: row; }
     .mealBankLeft { left: 0; flex-direction: row-reverse; }
     .mealBankBottom {
       left: 0; right: 0; bottom: 0; margin-inline: auto;
       flex-direction: column; align-items: stretch;
       width: min(34rem, calc(100vw - 2.5rem));
       height: var(--meal-bank-bottom-height);
     }
     .mealBankCollapsed.mealBankRight { transform: translate3d(calc(100% - var(--meal-bank-handle-size)), 0, 0); }
     .mealBankCollapsed.mealBankLeft { transform: translate3d(calc(-100% + var(--meal-bank-handle-size)), 0, 0); }
     .mealBankCollapsed.mealBankBottom { transform: translate3d(0, calc(100% - var(--meal-bank-handle-size)), 0); }

     .mealBankHandle {
       pointer-events: auto; position: relative; z-index: 2; flex: 0 0 auto;
       display: flex; align-items: center; justify-content: space-between; gap: 0.35rem;
       box-sizing: border-box; padding: 0;
       border: 1px solid rgba(59, 94, 69, 0.26); background: var(--card); color: var(--green);
       box-shadow: var(--shadow); cursor: pointer;
       font-size: 0.72rem; font-weight: 900; letter-spacing: 0.06em; line-height: 1; text-transform: uppercase;
       touch-action: manipulation;
       transition: transform 160ms ease, box-shadow 160ms ease, background-color 160ms ease, border-color 160ms ease;
     }
     .mealBankHandle:hover { background: color-mix(in srgb, var(--green) 8%, var(--card)); }
     .mealBankHandle:focus-visible { outline: 2px solid rgba(59, 94, 69, 0.5); outline-offset: 2px; }
     .mealBankHandleVertical { flex-direction: column; width: var(--meal-bank-handle-size); height: var(--meal-bank-handle-length); padding: 0.45rem 0; }
     .mealBankRight .mealBankHandle { border-right: none; border-radius: 10px 0 0 10px; margin-right: -1px; transform-origin: right center; }
     .mealBankLeft .mealBankHandle { border-left: none; border-radius: 0 10px 10px 0; margin-left: -1px; transform-origin: left center; }
     .mealBankHandleHorizontal { flex-direction: row; align-self: center; height: var(--meal-bank-handle-size); min-width: 9.5rem; padding: 0 0.7rem; border-bottom: none; border-radius: 10px 10px 0 0; margin-bottom: -1px; transform-origin: center bottom; }
     .mealBankHandleLabel { display: inline-flex; align-items: center; justify-content: center; }
     .mealBankHandleVertical .mealBankHandleLabel { writing-mode: vertical-rl; transform: rotate(180deg); }
     .mealBankHandleCount {
       min-width: 1.35rem; height: 1.35rem; padding: 0 0.3rem; box-sizing: border-box; border-radius: 999px;
       display: inline-flex; align-items: center; justify-content: center;
       background: var(--green); color: #fffdf8; font-size: 0.68rem; letter-spacing: 0;
     }
     .mealBankVisuallyHidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

     .mealBankPanel {
       pointer-events: auto; position: relative; z-index: 1; flex: 1 1 auto; min-width: 0; min-height: 0;
       display: flex; flex-direction: column; box-sizing: border-box;
       border: 1px solid rgba(59, 94, 69, 0.12); background: var(--card); box-shadow: var(--shadow-lg);
       overflow: hidden; opacity: 1; visibility: visible;
     }
     .mealBankLeft .mealBankPanel, .mealBankRight .mealBankPanel { max-height: var(--meal-bank-side-max-height); min-height: var(--meal-bank-handle-length); }
     .mealBankRight .mealBankPanel { border-right: none; border-radius: 0 0 0 12px; }
     .mealBankLeft .mealBankPanel { border-left: none; border-radius: 0 0 12px 0; }
     .mealBankBottom .mealBankPanel { border-bottom: none; border-radius: 12px 12px 0 0; }
     .mealBankCollapsed .mealBankPanel { opacity: 0; visibility: hidden; pointer-events: none; }
     .mealBankAnimated .mealBankPanel { transition: opacity var(--meal-bank-fade-duration) ease, visibility 0s linear 0s; }
     .mealBankAnimated.mealBankCollapsed .mealBankPanel { transition: opacity var(--meal-bank-fade-duration) ease, visibility 0s linear var(--meal-bank-slide-duration); }
     .mealBankPanelHeader { flex: 0 0 auto; padding: 0.8rem 0.9rem 0.6rem; }
     .mealBankPanelBody { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 0.9rem 0.9rem; }

     .mealBankDropActive .mealBankPanel { outline: 3px solid rgba(59, 94, 69, 0.22); outline-offset: -3px; box-shadow: 0 18px 42px rgba(59, 94, 69, 0.2); }
     .mealBankDropActive .mealBankHandle { border-color: var(--green); box-shadow: 0 0 0 3px rgba(59, 94, 69, 0.22), var(--shadow); }
     .mealBankHoverOpening .mealBankHandle { box-shadow: 0 0 0 3px rgba(232, 136, 90, 0.48), var(--shadow); }
     ```
     - Delete: `--meal-bank-side-offset`, `--meal-bank-collapsed-peek`, every `.mealBankTab*` rule including the collapsed left/right tab alignment and label/count offset rules, and the old `.mealBankDropActive` / `.mealBankHoverOpening` rules.
     - Append AFTER the last mealBank rule in the main block (after the Phase 1 action rules):
       ```css
       @media (prefers-reduced-motion: reduce) {
         .mealBankAnimated,
         .mealBankAnimated .mealBankPanel,
         .mealBankAnimated.mealBankCollapsed .mealBankPanel,
         .mealBankHandle,
         .mealBankActionBtn { transition: none; }
       }
       ```
     - Replace the mealBank part of the existing `@media (max-width: 1024px)` block (lines ~1759-1771) with only: `.mealBank { --meal-bank-panel-width: 240px; --meal-bank-side-top: calc(var(--app-header-height) + 0.55rem); }`. Remove the `.mealBankLeft, .mealBankRight {...}` and `.mealBankBottom {...}` rules from that block; leave any non-mealBank rules in the block untouched.
  9. Tests (MealBankSidecar.test.tsx). Use the exact name "Toggle Meal Bank drawer" whenever the drawer is OPEN (the add button also matches /Meal Bank/i); `/Meal Bank/i` remains valid in collapsed tests because the panel is aria-hidden.
     - Rewrite test 2 ("collapses to a clickable handle") with `collapsed: true`:
       - `screen.getByText("Freezer Chili")` is in the document (panel stays mounted).
       - `const handle = screen.getByRole("button", { name: /Meal Bank/i });`
       - `const panel = document.getElementById(handle.getAttribute("aria-controls")!);` then `expect(panel).toHaveAttribute("inert"); expect(panel).toHaveAttribute("aria-hidden", "true");`
       - `expect(screen.queryByRole("button", { name: "Edit Freezer Chili" })).toBeNull();`
       - `expect(handle).toHaveAttribute("aria-expanded", "false");`
       - Click the handle; `onToggleCollapsed` called with `false`.
     - Test 3 stays ("MEALS", `getByText("2")`).
     - Rewrite test 4: collapsed + right: the handle has `styles.mealBankHandleVertical`. Then, via a second render (cleanup, or a separate `it`) with `collapsed: false`, the button named "Toggle Meal Bank drawer" also has `styles.mealBankHandleVertical` (shape never changes).
     - Rewrite test 5: bottom (collapsed true): the handle has `styles.mealBankHandleHorizontal` and not `styles.mealBankHandleVertical`.
     - Test 6 unchanged (`styles.mealBankLeft` on complementary). Also assert `data-placement="left"`.
     - Tests 7-12 and 15 unchanged.
     - Test 13: additionally assert `onToggleCollapsed` was not called.
     - Test 14 unchanged.
     - New tests:
       f. "open drawer exposes the panel": `collapsed: false`; the handle ("Toggle Meal Bank drawer") has `aria-expanded="true"`; the panel (via aria-controls) does NOT have attribute `inert` nor `aria-hidden`.
       g. "describes the count on the handle": the handle's `aria-describedby` element has text content "2 banked meals"; with `meals: [bankMeals[0]]` it is "1 banked meal".
       h. "does not animate until the user toggles": using `renderMealBankView({ collapsed: false })`, the complementary does not have `styles.mealBankAnimated`; `rerenderWith({ collapsed: true })` still does not have it (simulates the persisted load); click the handle; the complementary now has `styles.mealBankAnimated`.
       i. "enables animation on hover-open": fake timers, collapsed + dragging, dragOver on the handle, advance 451ms; the complementary has `styles.mealBankAnimated` and `onToggleCollapsed(false)` was called.
       j. "returns focus to the handle when collapsing with focus inside": render open with `renderMealBankView`, `screen.getByRole("button", { name: "Edit Freezer Chili" }).focus()`, `rerenderWith({ collapsed: true })`, `expect(screen.getByRole("button", { name: /Meal Bank/i })).toHaveFocus()`.
       k. "closes the add menu on collapse": open the menu (click "Add a meal to the Meal Bank"), `rerenderWith({ collapsed: true })`, then `rerenderWith({ collapsed: false })`; `expect(screen.queryByRole("menu")).toBeNull()`.
       l. "cancels hover-open on drag leave": fake timers, collapsed + dragging, `fireEvent.dragOver(handle)`, `fireEvent.dragLeave(screen.getByRole("complementary"))`, advance 500ms; `onToggleCollapsed` not called.
       m. "cancels hover-open on unmount": same setup, call `unmount()` (expose `unmount` from `renderMealBankView`), advance 500ms; `onToggleCollapsed` not called.
       n. "ignores drags when dragDisabled": collapsed + dragging + `dragDisabled: true`, dragOver on the handle, advance 500ms; `onToggleCollapsed` not called.
- acceptance:
  - The aside is the root with `aria-label="Meal Bank"`, `data-placement`, and the drag handlers. The handle button and the panel are always rendered; there is no conditional unmount of the panel.
  - The handle markup is identical in open and collapsed states (same classes except none depend on `collapsed`); it has `aria-expanded`, `aria-controls`, `aria-describedby`.
  - The panel has `inert` and `aria-hidden="true"` exactly when the `collapsed` prop is true.
  - `mealBankAnimated` is only added after a handle click or the hover-open timer. The CSS `transition` on the aside transform and on panel opacity/visibility exists only under `.mealBankAnimated`.
  - The transform values match D4. The single easing variable `--meal-bank-ease` is defined once. There is no keyframe animation for open/close.
  - A reduced-motion media block exists after the mealBank rules.
  - `.mealBank` has `pointer-events: none`; the handle and panel have `pointer-events: auto`.
  - The panel header is outside the scrolling element; only `.mealBankPanelBody` has `overflow-y: auto`.
  - No `.mealBankTab*` class and no `--meal-bank-side-offset` / `--meal-bank-collapsed-peek` / label-offset variables remain in CSS, TSX or tests.
  - The 1024px media block only overrides the two custom properties for mealBank.
  - Rewritten tests 2, 4, 5 and new tests f-n pass; all other tests pass.
- checks:
  - `npx vitest run src/renderer/components/meal-plan/MealBankSidecar.test.tsx`
  - `npm test`
  - `npm run lint`
  - `npx tsc --noEmit -p tsconfig.web.json` (best effort)
  - `npm run build:web`
- result: Persistent handle and mounted sliding panel implemented with inert/aria-hidden, focus return, transition gating, pointer-event handling, and regression coverage. Worker and orchestrator independently verified focused Vitest 31/31, full Vitest 125 files/733 tests, and ESLint. Vite web build passed outside sandbox. Best-effort TypeScript reports existing repository fixture and platform diagnostics; no MealBankSidecar.tsx diagnostics. Deep review checked D6-D9 and phase acceptance; duplicate CSS rule removed and diff check passed. Visual/native checks remain for final manual verification.

### Phase 3: Header hint + date chip, handle polish, drop-zone feedback
- status: DONE
- depends_on: [2]
- worker: gpt-6-luna, reasoning medium
- review: handoff
- goal: Short header with a "Scheduling to <date>" chip; chevron, muted/accent count and count pulse on the handle; handle grow/glow during calendar-meal drags; "Drop to move to Meal Bank" overlay.
- files:
  - src/renderer/components/meal-plan/MealBankSidecar.tsx
  - src/renderer/components/meal-plan/meal-plan.module.css
  - src/renderer/components/meal-plan/MealBankSidecar.test.tsx
- steps:
  1. Imports: add `CalendarBlank, CaretLeft, CaretRight, CaretUp` to the Phosphor import.
  2. Header: inside `.mealBankPanelHeader`, in the existing `.mealBankHeader` block, delete the `<p className={styles.mealBankDescription}>...</p>` element. If the h2 and p were wrapped in a div, keep the wrapper with only the h2. After the `.mealBankHeader` div (still inside `.mealBankPanelHeader`) add:
     ```tsx
     <p className={styles.mealBankHint}>Hold meals off-calendar until you need them.</p>
     <span className={styles.mealBankDateChip}>
       <CalendarBlank aria-hidden="true" size={14} weight="regular" />
       Scheduling to {targetDateLabel}
     </span>
     ```
     - `targetDateLabel` is the existing value from `formatActiveDate(activeDate)`; keep the existing variable. Leave the empty-state text unchanged.
  3. Handle content (order: chevron, label, count):
     ```tsx
     const ChevronIcon = placement === "right" ? CaretLeft : placement === "left" ? CaretRight : CaretUp;
     ...
     <span aria-hidden="true" className={`${styles.mealBankHandleChevron} ${collapsed ? "" : styles.mealBankHandleChevronOpen}`}>
       <ChevronIcon aria-hidden="true" size={16} weight="regular" />
     </span>
     <span className={styles.mealBankHandleLabel}>MEALS</span>
     <strong
       className={[styles.mealBankHandleCount, meals.length === 0 ? styles.mealBankHandleCountEmpty : "", pulseKey > 0 ? styles.mealBankHandleCountPulse : ""].filter(Boolean).join(" ")}
       key={pulseKey}
     >
       {meals.length}
     </strong>
     ```
  4. Pulse logic:
     ```tsx
     const [pulseKey, setPulseKey] = useState(0);
     const previousCountRef = useRef({ count: meals.length, isLoading });
     useEffect(() => {
       const previous = previousCountRef.current;
       if (!isLoading && !previous.isLoading && meals.length > previous.count) {
         setPulseKey((key) => key + 1);
       }
       previousCountRef.current = { count: meals.length, isLoading };
     }, [isLoading, meals.length]);
     ```
     - If eslint rejects the setState-in-effect, follow whatever suppression/pattern the file's existing effects use (the file already sets state in effects); do not restructure.
  5. Drag target class: add to the aside class list `isCalendarMealDragging && !dragDisabled ? styles.mealBankDragTarget : ""`.
  6. Drop message: as the FIRST child of the panel div (before `.mealBankPanelHeader`) add `{dropActive && isCalendarMealDragging ? <div className={styles.mealBankDropHint} role="status">Drop to move to Meal Bank</div> : null}`.
  7. CSS additions (before the reduced-motion block):
     ```css
     .mealBankHeader { align-items: center; }            /* edit existing rule: align-items center, margin-bottom 0 */
     .mealBankTitle { margin-bottom: 0; }                /* edit existing rule */
     .mealBankHint { margin: 0.3rem 0 0; font-size: 0.76rem; line-height: 1.35; color: var(--text-muted); }
     .mealBankDateChip { display: inline-flex; align-items: center; gap: 0.3rem; margin-top: 0.45rem; padding: 0.2rem 0.55rem; border-radius: 999px; background: rgba(59, 94, 69, 0.08); color: var(--green); font-size: 0.72rem; font-weight: 800; white-space: nowrap; }
     .mealBankHandleChevron { display: inline-flex; align-items: center; justify-content: center; }
     .mealBankHandleChevronOpen { transform: rotate(180deg); }
     .mealBankAnimated .mealBankHandleChevron { transition: transform var(--meal-bank-slide-duration) var(--meal-bank-ease); }
     .mealBankHandleCountEmpty { background: rgba(59, 94, 69, 0.1); color: var(--text-muted); }
     .mealBankHandleCountPulse { animation: mealBankCountPulse 420ms ease-out; }
     @keyframes mealBankCountPulse { 0% { transform: scale(1); } 40% { transform: scale(1.28); } 100% { transform: scale(1); } }
     .mealBankDragTarget .mealBankHandle { transform: scale(1.12); border-color: var(--green); box-shadow: 0 0 0 3px rgba(59, 94, 69, 0.18), var(--shadow); }
     .mealBankDropHint { position: absolute; inset: 0.4rem; z-index: 4; display: grid; place-items: center; padding: 0.75rem; text-align: center; border: 2px dashed rgba(59, 94, 69, 0.45); border-radius: 10px; background: color-mix(in srgb, var(--card) 88%, transparent); color: var(--green); font-size: 0.84rem; font-weight: 800; pointer-events: none; animation: fadeIn 0.14s ease; }
     ```
     - Place `.mealBankDragTarget .mealBankHandle` BEFORE the existing `.mealBankDropActive .mealBankHandle` and `.mealBankHoverOpening .mealBankHandle` rules so those override its box-shadow.
     - Delete the `.mealBankDescription` rule.
     - `fadeIn` is the existing keyframe in this module; confirm its name by search and use it as is.
     - Extend the reduced-motion block selector list with `.mealBankAnimated .mealBankHandleChevron` (transition none) and add inside the same media block: `.mealBankHandleCountPulse, .mealBankDropHint { animation: none; }`.
  8. Tests:
     o. "shows the scheduling date chip": `const label = new Date("2026-05-25T12:00:00Z").toLocaleDateString("default", { month: "short", day: "numeric" });` then `expect(screen.getByText(`Scheduling to ${label}`)).toBeInTheDocument()`. Also `expect(screen.queryByText(/Hold meals off-calendar\. Drop planned meals/)).toBeNull()` and `screen.getByText("Hold meals off-calendar until you need them.")`.
     p. "mutes the count when empty": `meals: []`; `screen.getByText("0")` has `styles.mealBankHandleCountEmpty`. With the default meals, `getByText("2")` does not.
     q. "pulses the count only when it increases after load": `renderMealBankView()`; `getByText("2")` does not have `styles.mealBankHandleCountPulse`. `rerenderWith({ meals: [...bankMeals, { ...bankMeals[0], id: "bank-3", name: "Lentil Soup" }] })`; `getByText("3")` has the pulse class. Separate case: `renderMealBankView({ isLoading: true, meals: [] })` then `rerenderWith({ isLoading: false, meals: bankMeals })`; `getByText("2")` does NOT have the pulse class. Separate case: reorder (`rerenderWith({ meals: [bankMeals[1], bankMeals[0]] })`); no pulse class.
     r. "shows the drop message only for calendar meal drags": with `isCalendarMealDragging: true`, `fireEvent.dragOver(screen.getByRole("complementary"))`; `screen.getByText("Drop to move to Meal Bank")` present. Without `isCalendarMealDragging`, same dragOver; `queryByText` null. With `isCalendarMealDragging: true, dragDisabled: true`; null.
     s. "marks the drawer as a drag target while a calendar meal is dragged": the complementary has `styles.mealBankDragTarget` when `isCalendarMealDragging: true`; not when false; not when `dragDisabled: true`.
     t. "flips the chevron when open": query `handle.querySelector(`.${styles.mealBankHandleChevron}`)`; it has `styles.mealBankHandleChevronOpen` when `collapsed: false` and not when `collapsed: true`.
     - Confirm test 3 (`getByText("2")`) is still unambiguous.
- acceptance:
  - The 4-line description is gone; the hint and the chip using `formatActiveDate(activeDate)` are present in the pinned panel header.
  - The handle shows chevron + "MEALS" + count. The chevron icon is per placement (right: CaretLeft, left: CaretRight, bottom: CaretUp) and rotated when open.
  - The count has the empty class only at 0. The pulse class appears only after a count increase with no loading on either side, and never on the first render.
  - `mealBankDragTarget` and the drop hint are gated by `isCalendarMealDragging` (and `dragDisabled`). The hint has `pointer-events: none`.
  - No magic-number label offsets exist; the vertical label is centred by flex only.
  - The reduced-motion block covers the chevron transition, pulse and hint animation.
  - New tests o-t pass; all others pass.
- checks:
  - `npx vitest run src/renderer/components/meal-plan/MealBankSidecar.test.tsx`
  - `npm test`
  - `npm run lint`
  - `npx tsc --noEmit -p tsconfig.web.json` (best effort)
  - `npm run build:web`
- result: Header hint, date chip, handle chevron and count feedback, and calendar-drag drop feedback implemented. Duplicate tests removed during review. Orchestrator focused Vitest: 37 passed; full Vitest: 125 files / 745 tests passed before duplicate removal; lint and web build passed. Best-effort TypeScript reports existing fixture and other repository errors, including pre-existing MealBankSidecar test fixtures. No implementation diagnostics identified. Visual verification remains outstanding.

### Phase 4: Undo action on Meal Bank remove (page level)
- status: DONE
- depends_on: [3]
- worker: gpt-6-luna, reasoning medium
- review: deep
- review_reason: Touches a data-deletion and restore path in meal-plan.tsx with no page-level test coverage; includes a confirmation step whose outcome can stop the phase.
- goal: `deleteBankMeal` shows the existing toast with an Undo action that restores the meal through the existing snapshot/restore path, mirroring the calendar-meal undo toast.
- files:
  - src/renderer/pages/meal-plan.tsx
- steps:
  1. READ-ONLY CONFIRMATION (no edits yet). Read in src/renderer/pages/meal-plan.tsx: `deleteBankMeal` (~L1154-1184), `deleteMealById` (~L1677-1683), `showUndoDeleteToast` (~L1710-1745), the definition of `createMealFromSnapshot`, the definitions/usages of `recordAction` and `discardLast`, and the Ctrl+Z keydown undo handler (~L637) including its `"delete"` branch. Establish:
     - C1: the Ctrl+Z "delete" branch restores via `createMealFromSnapshot(action.snapshot)` (or the same POST), i.e. bank deletes recorded by `deleteBankMeal` are already restorable.
     - C2: `createMealFromSnapshot` works with the bank snapshot as recorded today (`date: null`, `mealType: MEAL_BANK_TYPE`): no non-null assertion or date formatting that would throw or mis-post for a null date.
     - C3: whether the snapshot type and the request body built by `createMealFromSnapshot` contain a sort-position field (search for `sortOrder`, `sort_order`, `position`, `order` in the snapshot type and in that function).
     - Decision rules:
       - C1 and C2 true: continue with step 2.
       - C1 or C2 false: STOP. Make no edits and report in `result` exactly what was found (function signatures and the failing line) so the orchestrator can choose between a minimal extension and the deferred-delete fallback. Do not implement the fallback on your own.
       - C3 true and the `BankMeal` object has that field: make sure the snapshot built in `deleteBankMeal` includes it (add the single property if it is missing).
       - C3 false: add nothing; record "restored meal is placed at the server-default bank position" in `result`.
  2. Edit `deleteBankMeal` only (do not change `showUndoDeleteToast`, `deleteMealById`, the keydown handler, or any sidecar usage):
     - Hoist the existing snapshot object literal passed to `recordAction` into `const mealToRestore = { ...same literal... };` at the top of the function and pass `snapshot: mealToRestore` to `recordAction`.
     - Wrap the delete: `try { await deleteMealById(meal.id); } catch { toast({ title: "Unable to remove meal", description: "Please try again.", variant: "error" }); return; }`.
     - Keep the `recordAction({...})` call (type "delete", mealId, summary) unchanged apart from the hoisted snapshot.
     - Replace the existing toast call with:
       ```ts
       toast({
         title: `Deleted ${meal.name} from Meal Bank`,
         description: "The meal was removed from your Meal Bank.",
         duration: 30_000,
         action: {
           label: "Undo",
           onClick: async () => {
             try {
               await createMealFromSnapshot(mealToRestore);
               discardLast("delete");
               toast({ title: `Restored ${meal.name} to Meal Bank`, duration: 5_000 });
             } catch {
               toast({ title: "Unable to restore meal", description: "Please try adding the meal again.", variant: "error" });
             }
           },
         },
       });
       ```
     - If the existing calendar toast in `showUndoDeleteToast` does anything additional around restore that is visible in the code (for example an explicit `queryClient.invalidateQueries` after `createMealFromSnapshot`), mirror that same statement in the Undo onClick, with the same query key.
     - If `createMealFromSnapshot` or `discardLast` are declared (as `const`) BELOW `deleteBankMeal` in the component, that is fine because they are only called inside async callbacks after render. Do not reorder functions unless eslint (`no-use-before-define`) fails; in that case move `deleteBankMeal` to directly after `showUndoDeleteToast` without other changes.
  3. No new test file. In `result`, list the manual verification steps for the user: remove a bank meal, click Undo, the meal reappears; remove then Ctrl+Z still works; a failed restore shows the error toast.
- acceptance:
  - `deleteBankMeal` deletes immediately, records the action, and shows a toast with an "Undo" action whose onClick calls `createMealFromSnapshot` with the same snapshot object recorded in `recordAction`, then `discardLast("delete")`, then a restore toast; errors show the error toasts.
  - The toast duration is 30_000. The old description "Use undo to restore it." is gone.
  - No timer-based deferred delete; no changes to the toast provider, API calls, IPC, the snapshot type (other than including an already-existing sort field per C3), or other handlers.
  - The step 1 findings (C1, C2, C3 with line references) are written in `result`.
  - Diff is limited to `deleteBankMeal` (plus a possible move per step 2).
- checks:
  - `npm test`
  - `npm run lint`
  - `npx tsc --noEmit -p tsconfig.web.json` (best effort)
  - `npm run build:web`
- result: Initial STOP at read-only gate; no Phase 4 edits. C1: Ctrl+Z delete branch calls createMealApi(action.snapshot), src/renderer/components/meal-plan/use-meal-undo-redo.ts:285-293. C2 fails: bank snapshot has date: null and mealType at meal-plan.tsx:1159-1164, whereas createMealFromSnapshot normalizes snapshot.date and reads snapshot.type at meal-plan.tsx:1685-1692; normalizeMealDate dereferences date at calendar.ts:649-650. C3: sortOrder appears in DeletedMealSnapshot, bank snapshot, and restore body (meal-plan.tsx:185-190, 1159-1166, 1688-1692). User authorized extending the restore helper for bank snapshots. Implemented immediate deletion and Undo toast; restore preserves null date, bank type, sortOrder and meal subtype, while retaining calendar date handling. Orchestrator reviewed the full change and reran npm test (125 files / 739 tests), npm run lint, and npm run build:web successfully. Best-effort TypeScript exits 1 on existing repository diagnostics; no meal-plan.tsx diagnostics. Manual remove/Undo, Ctrl+Z and failed-restore checks remain. Review fixes: delete actions are claimed by identity for toast Undo, Ctrl+Z dismisses the corresponding toast, bank restores use the server-assigned append position, and mounted-state updates are guarded.

### Phase 5: Dead CSS sweep and final verification
- status: DONE
- depends_on: [4]
- worker: gpt-6-luna, reasoning low
- worker_reason: Fully mechanical: list `.mealBank*` selectors, search usages, delete unused rules, run the checks. No logic or UI behaviour decisions.
- review: handoff
- goal: Remove any leftover unused mealBank CSS and confirm the whole suite, lint and build are green.
- files:
  - src/renderer/components/meal-plan/meal-plan.module.css
- steps:
  1. List every class selector starting with `.mealBank` in meal-plan.module.css. For each class name, search `src/renderer` for `styles.<name>` (TSX and test files).
  2. Delete every rule whose class has zero usages. Expected candidates: `mealBankTab`, `mealBankTabLabel`, `mealBankTabCount`, `mealBankTabVertical`, `mealBankIconButton`, `mealBankDescription`, `mealBankAddGlyph` (only if unused). Do not delete a rule whose class is used anywhere, and do not touch non-mealBank rules.
  3. Search the mealBank rules for custom properties that are defined but never read with `var(...)` (expected: none; candidates `--meal-bank-side-offset`, `--meal-bank-collapsed-peek`, `--meal-bank-label-offset-x`, `--meal-bank-label-offset-y`, `--meal-bank-top` only if unreferenced) and delete the unused definitions.
  4. Confirm there is exactly one `@media (prefers-reduced-motion: reduce)` block for mealBank and that it is located after all other mealBank rules of the main block.
  5. Run all checks. Do not change TSX or tests; if a check fails, report it in `result` instead of fixing logic.
- acceptance:
  - Every `.mealBank*` class in the CSS is referenced by at least one `styles.<name>` usage; every `styles.mealBank*` usage has a CSS rule.
  - No unused `--meal-bank-*` custom property definitions.
  - All checks pass.
- checks:
  - `npm test`
  - `npm run lint`
  - `npm run build:web`
- result: Audited Meal Bank CSS classes, usages, custom properties and reduced-motion placement; removed unused styles and consolidated the schedule-button rule. Orchestrator independently confirmed class and variable coverage, reviewed diff scope, and reran npm test (125 files / 739 tests), npm run lint, npm run build:web, and git diff --check successfully. Browser/native visual and undo/error-path checks remain manual.

## Decisions and deviations
- RESOLVED (2026-11-10): user authorized extending createMealFromSnapshot for bank snapshots after Phase 4 C2 failed. Restore includes the existing subtype field for bank and calendar snapshots.
- RESOLVED at Gate 1 (2026-11-10): the user chose "Immediate delete + Undo toast" over the deferred-delete fallback. Plan approved and saved only (implement later via resume).
- DEVIATION (approved by user at Gate 1): Remove-with-undo is planned as "immediate delete + Undo action on the existing toast + restore through `createMealFromSnapshot`", NOT the earlier settled "deferred delete". Reason: the page already has this exact pattern for calendar meals (`showUndoDeleteToast`), `deleteBankMeal` already records an undoable action and tells the user to use undo, and the toast provider has no expiry callback, so a deferred delete would need its own page-level timer, hidden-card state and commit-on-unmount logic.
  - Documented fallback (if the user prefers it or Phase 4 step 1 fails): deferred delete at page level. Keep a `pendingBankDelete` state `{ meal, timeoutId }`; filter that meal out of `bankMeals` passed to the sidecar; show a toast with an Undo action that clears the timer and state; commit `deleteMealById` on timer expiry (own `window.setTimeout` matching the toast duration), on page unmount, and when a second remove starts. No toast-provider changes.
- Restored bank position: preserved only if the existing snapshot/POST already carries a sort field (Phase 4 C3). Otherwise the restored meal lands at the server-default position. No reorder-after-restore logic is added, to avoid stale-closure and extra-request complexity.
- `deleteBankMeal` gains a try/catch with an error toast around the delete. This is the one small error-handling addition; other bank handlers stay untouched as scoped.
- The handle travels with the panel (attached to its inner edge) rather than staying stationary at the screen edge; "persistent" is read as "same element, same shape, never swapped for a header bar".
- The handle adds 32px to the open drawer's footprint on side placements (276+32, or 240+32 under 1024px), because a persistent handle must sit outside the panel. Total width is still clamped to `100vw - 1rem`.
- Side panels keep content-driven height (clamped); only the bottom drawer has a fixed height. Transforms use percentages of the aside box, which equal the fixed dimension on the slide axis.
- Whole-panel opacity goes 1 to 0 over 180ms (plus delayed `visibility: hidden`) rather than fading only inner content; this also hides the panel shadow behind the collapsed handle.
- `aria-hidden` is added alongside `inert` on the collapsed panel (redundant in browsers, required for testing-library role queries).
- Disabled Up/Down buttons show no tooltip (native `disabled`), accepted per brief.
- Tooltip suppression covers calendar-meal drags and bank-card drags, the only drags the component can observe; "slot" drags are not known to it.
- A local `--meal-bank-danger` colour is introduced instead of a global token, since no danger token was confirmed.
- While collapsed, the drop message is not shown as text (the handle grows/glows and gets the hover ring); the text appears in the panel once it opens.
- Class renames `mealBankTab*` to `mealBankHandle*`; tests 2, 4 and 5 are rewritten in Phase 2.
- EXECUTION ROUTE CHANGE (2026-11-10, requested by user): the plan is run in the Codex desktop app by a `gpt-6.1-terra` orchestrator using `orch-luna`, with `gpt-6-luna` phase workers, instead of the Claude `/pace-orchestrate` flow (sonnet/haiku implementers, batched phase-verifier reviews). Phase `model:` and `review:` fields were replaced by `worker:` and `review: handoff|deep`; batch reviews became per-phase orchestrator handoff reviews. Scope, design decisions and phase steps are unchanged. The "Phase 4 STOP" outcome is returned to the Terra orchestrator, which decides with the user.

## Manual validation update

On 2026-11-12, the user confirmed that meal-bank plan validation was completed. This is a user-reported completion; individual manual checks and their results were not supplied in this session. Earlier phase results below preserve their historical evidence and pending-at-the-time notes.

## Risks and open questions
- RESOLVED (Gate 1): undo approach confirmed as immediate delete + Undo toast.
- OPEN: the Undo toast uses 30s to match the calendar toast. Say if a shorter duration is wanted for the bank.
- OPEN: is restoring at the server-default position acceptable when the snapshot has no sort field?
- Phase 4 depends on unseen code (`createMealFromSnapshot`, `discardLast`, the Ctrl+Z branch). If C1 or C2 fails, the phase stops and returns findings.
- Existing-pattern hazards mirrored, not fixed: `discardLast("delete")` discards the most recent delete even if another delete happened in between; pressing Ctrl+Z and then clicking the still-visible Undo toast could restore twice. Both exist today for calendar meals.
- No automated visual verification. The user should check all three placements at 900x600 and at a large window: slide and reverse on rapid toggling, no animation on page load with a persisted-collapsed drawer, hover-open while dragging, drop on the collapsed handle, reduced-motion setting, dark theme, and the add menu not being clipped in a short panel (the panel has `overflow: hidden`, as the aside did before).
- At 900px width the open side drawer covers 272px; at 600px height the side drawer max-height resolves to about 384px and the bottom drawer to 312px, the same envelope as today. Chat-button overlap for the bottom placement is unchanged and unverified.
- Radix Tooltip inside jsdom may need the same environment shims other tooltip tests use; Phase 1 tells the implementer to copy that setup if needed.
- The pulse effect uses setState in an effect. If the repo's eslint config forbids this where the existing effects do not already do it, the implementer must flag it rather than restructure.
- The exact shape of the existing header JSX and of `renderMealBank`'s return value were not visible; the steps instruct minimal wrapping and preserving the return value.
- `var(--shadow)` is assumed to be a complete box-shadow list (it is used as `box-shadow: var(--shadow)` today), so it can be combined after a ring shadow with a comma.

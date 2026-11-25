---
name: event-notes-ui
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: gpt-6.1-terra/medium
implementer: codex gpt-6.1-terra medium
dispatch: ctx_a1399a6b204a
created: 2026-11-25
phases: 2/2
impl_time: ~50m+ (implement 49m30s; fix rounds n/a)
impl_usage: +14% session, +2% weekly (codex, approx)
models: [codex/gpt-6.1-terra, codex/gpt-6-luna (reported, unverified)]
size: M
files: 6
plan_time: 3m13s
plan_usage: +4% session, +1% weekly (codex, approx)
---
# Plan: event-notes-ui

## Plan (approved)

### Summary
Add event-level plain-text notes to the event plan header, saving on blur or dismissal and preserving line breaks. Enforce one shared 2,000-character limit in the PATCH schema and editor. Alignment: not checked (no VISION.md/STRATEGY.md).

### Overview

| ID | Goal | Files | Steps | parallel_safe | Effort | Size |
| --- | --- | ---: | ---: | --- | --- | --- |
| P1 | Enforce shared notes limit | 2 | 2 | no | low | S |
| P2 | Add and verify notes editor | 4 | 4 | no | medium | M |

Size M · 2 phases · 6 files · 0 parallel_safe · longest chain P1 → P2 · risk medium (asynchronous saves, dismissal and keyboard focus must preserve edits)

### Design decisions

- Set `MEAL_EVENT_NOTES_MAX = 2000` alongside `MEAL_EVENT_NAME_MAX` and use Zod `.max()` without trimming; this preserves nonblank text and line breaks exactly. Null and omitted remain accepted. Existing over-limit notes remain readable; the editor must show the full value and explain that it must be shortened before saving, never silently truncate it.
- `graph.event.notes` already reaches the overlay through `MealEvent` and the service mapping; use the existing `useUpdateMealEvent` PATCH mutation, with no payload, database, or calendar-card change.
- Use a small notes-specific popover inside the overlay rather than `PopoverMenu`: its focus selector excludes textarea and its menu semantics and automatic dismissal are designed for menus. Reuse its portal positioning, viewport clamping and capture-phase Escape pattern without changing the shared component or adding a dependency.
- Save nonblank text verbatim; normalize only whitespace-only text to null. Save once per changed draft on blur or close; keep the draft and offer retry on failure. Serialize saves and track the latest draft so an older completion or refetch cannot overwrite newer edits. Avoid duplicate PATCHes when blur and dismissal coincide.

#### UI spec

- **Source:** [docs/DESIGN.md](../../DESIGN.md) and `docs/STYLE-GUIDE.md`; Electron desktop and browser/LAN renderer, CSS Modules and shared React controls. The guide says “do not add one-off colors”, “avoid `transition: all`”, and tooltips should work on keyboard focus. No named theme is applied.
- **Tokens and theme:** use existing `--card-elevated`, `--foreground`, `--border`, `--ring`, `--primary`, `--destructive`, `--shadow-lg` and `--radius` roles, including light, dark and custom themes. Follow nearby typography, spacing and focus styles; no hard-coded color.
- **Components:** reuse `Button`, `Textarea` (`src/renderer/components/ui/textarea.tsx`), existing event CSS and `Tooltip` from `src/renderer/components/ui/tooltip.tsx`; existing icons are Phosphor through `VisualIcon` and `src/renderer/lib/icon-registry.ts`. The Notes trigger is a visible text button because its action is ambiguous; the existing close action remains icon-only with its tooltip. Implement a notes-specific panel in `MealEventPlanOverlay.tsx`; no new icon or tooltip dependency.
- **Layout and sizes:** place Notes beside the event name in the wrapping header; panel anchored to trigger, portaled into `[data-event-plan-root]`, viewport-clamped horizontally and vertically with the existing menu's 8px margin and 272px width, constrained to available width and height. It must remain usable at the guide's 320px browser minimum, Electron 900×600 minimum, and typical desktop size; keep text and actions accessible on wrap and browser zoom. Proposal: use the existing menu dimensions rather than a wider editor, to match nearby controls; alternative is a wider adaptive panel.
- **States:** trigger indicates present non-whitespace notes with a dot plus accessible text such as `Notes, has notes`, not color alone. Default, hover (hover-capable pointers only), focus-visible, open and disabled states follow existing event controls; disable editing while offline but permit opening and reading notes. Show `Saving...` via existing live status; on failure show an associated inline `Couldn't save notes. Close and reopen to retry.` and retain draft within the mounted overlay. Empty editor has a visible `Notes` label. Do not disable the whole trigger merely because writes are disabled. If existing notes exceed the new cap, show `Shorten notes to 2,000 characters before saving.` and preserve them until edited within the limit.
- **Interaction:** tab to Notes, activate with Enter or Space, focus the labeled textarea on open, and expose `aria-expanded` and `aria-controls`. Blur outside the panel or trigger, outside pointer, trigger toggle, resize, and Escape dismiss and save; focus moving within the panel is not a dismissal. Escape is claimed in capture phase with `preventDefault`, closes only the popover and returns focus to the trigger; outside click/Tab must retain the destination focus. Opening the panel does not add a modal, focus trap or background scroll lock; the containing overlay retains its existing focus trap and scroll behavior. Closing the parent while a draft is open starts the save before unmount; pending requests must not silently lose the latest draft. Do not add search or destructive confirmation.
- **Accessibility:** practical WCAG 2.2 AA: 4.5:1 normal text, 3:1 large text and control boundaries/focus; semantic button and labeled textarea, `aria-describedby` for errors, live save/failure feedback, visible focus, no color-only information. Honor reduced motion, forced colors and zoom/reflow. Plain textarea content is never rendered as HTML or Markdown.
- **Content:** `Notes`, `Notes, has notes`, `Saving...`, and actionable error text above; no Save button. Preserve all entered line breaks and nonblank whitespace.

### P1 — Shared length cap

- **Goal:** apply the same maximum to event note writes and the UI.
- **depends_on:** none
- **Owns:** modify `src/shared/schemas/meal-event-schemas.ts` and `src/shared/schemas/meal-event-schemas.test.ts`. Ripple tests: existing schema tests in that file; PATCH route uses this schema (`src/main/server/routes/meal-events.ts`), so inspect and run its existing tests if present.
- **Steps:** (1) export `MEAL_EVENT_NOTES_MAX = 2000` and add `.max(MEAL_EVENT_NOTES_MAX)` before nullable/optional. (2) Test null, omission, exactly 2,000, 2,001, and preserved multiline/leading/trailing whitespace.
- **Acceptance:** schema accepts null, absent and valid text unchanged; rejects strings above the cap without affecting name validation.
- **Checks:** `npx vitest run src/shared/schemas/meal-event-schemas.test.ts` and any existing meal-events route tests found by `rg --files src/main/server/routes | rg meal-events`.
- **parallel_safe:** no; **effort:** low; **docs:** none.

### P2 — Notes popover and verification

- **Goal:** provide accessible viewing and automatic saving in the event header.
- **depends_on:** P1
- **Owns:** modify `src/renderer/components/meal-plan/event/MealEventPlanOverlay.tsx`, `src/renderer/components/meal-plan/event/event-plan.module.css`, `src/renderer/components/meal-plan/event/MealEventPlanOverlay.test.tsx`, and `CHANGELOG.md`. Ripple tests: the existing overlay tests, particularly Escape and focus tests, in the owned test file. Shared `PopoverMenu`, icon registry, calendar and their tests remain unchanged.
- **Steps:**
  1. Implement the Notes trigger and portaled panel per UI spec; use shared `Textarea` and imported cap, manage panel positioning/focus/dismissal, and account for `writesDisabled` without hiding existing notes.
  2. Initialize from `graph.event.notes` and maintain a local draft, last confirmed value, in-flight save and latest queued value. Normalize whitespace-only to null, preserve other text, and use `useUpdateMealEvent` plus existing edit status reporting. Deduplicate concurrent blur/dismissal, serialize writes, preserve newer drafts across refetches, and retain failed input with the actionable inline error. Flush the latest draft on parent close; avoid update-after-unmount issues. Existing over-limit data remains visible and cannot be submitted until shortened.
  3. Extend overlay tests with populated/empty indicator, multiline read and PATCH, whitespace clearing, maxLength, blur, outside click and Escape once only without closing overlay, focus restoration and Tab destination, offline read-only, save failure and retry, parent close, and delayed successive writes/refetch ordering. Assert no PATCH for unchanged content. Retain existing overlay tests.
  4. Add a concise user-facing entry under `CHANGELOG.md` → `Unreleased` → `Added`.
- **UI acceptance:** Notes appears next to the name and indicates nonempty notes in sight and accessible naming; textarea shows line breaks, enforces 2,000 typed characters and has an associated label/error. Tab and Escape behave as specified with visible focus; failure retains input and announces next action. Semantic tokens and shared controls work in light/dark and forced colors, and the layout reflows at 320px and 900×600 without clipping.
- **Checks:** `npx vitest run src/renderer/components/meal-plan/event/MealEventPlanOverlay.test.tsx`. Run `npm run dev:web` and view the event overlay at 320px and a typical desktop viewport in light and dark, including keyboard, hover-capable pointer, offline, failure and reduced-motion/forced-colors states; capture screenshots if available. If not performed, explicitly report `visual check not run` with missing states.
- **parallel_safe:** no; **effort:** medium; **ui:** yes; **docs:** `CHANGELOG.md` Unreleased / Added. `docs/DESIGN.md` and `docs/architecture.md` remain unchanged because this feature introduces no general design rule or architecture change.

### Acceptance criteria

- An event's header exposes Notes and a discernible indicator when notes exist; the calendar card remains unchanged.
- Editing and dismissing with blur or Escape persists plain text and line breaks; Escape closes only the popover. Reopening the event shows the saved value.
- Clearing or entering only whitespace PATCHes null; input and schema enforce the shared 2,000-character maximum.
- Keyboard access, focus, failure recovery, responsive layout and themes satisfy the UI specification.

### Checks

- `npm test` — full Vitest suite passes once after both phases.
- `npm run lint` — ESLint passes.
- `npm run typecheck` — configured TypeScript checks pass.
- `npm run build` — web and Electron builds and configured build checks pass.
- Perform P2's visual and interactive checks; report exact omissions and any environmental failure rather than claiming a pass. These commands and visual checks have not been run while planning.

### Risks and open questions

- Existing notes above the new limit may already exist: preserve display and require shortening before a new write; never truncate persisted content automatically.
- Closing the entire overlay during a pending or failed network save limits visible recovery after unmount; implement and test the flush path, and report any inability to guarantee recovery if the request fails after the overlay closes.
- Open questions: none. Visual behavior, real persistence and test execution are not verified during planning.

### ADR candidates

None (no `docs/decisions/`).

### Out of scope / do not touch

Calendar-view hints and `SlotEventHeader`, Markdown, new modal, schema/API changes beyond the notes limit, new dependencies, and unrelated UI. No design-guide update, worktree, commit or release.

## Run log

### 1. Planned (2026-11-25)
- Planner: gpt-6.1-terra / medium (Codex worker), no scouts; one haiku UI scout run by the coordinator
- plan_time: 3m13s (planner 2m07s + UI scout about 1m06s)
- plan_usage: +4% session, +1% weekly on codex (approx; counts other sessions too)

### 2. Implementer started (2026-11-25)
- Codex gpt-6.1-terra medium (requested = chosen on card), dispatch ctx_a1399a6b204a, pre-start usage codex session 16%, weekly 7%

### 3. Implementer report (2026-11-25)
- STATUS partial (visual and real-persistence checks not run). P1, P2 done via Luna subagents (P2 had one review-fix round). Files: meal-event-schemas.ts/.test.ts, MealEventPlanOverlay.tsx/.test.tsx, event-plan.module.css, CHANGELOG.md.
- Checks: schema 5, route 24, overlay 33 passed; lint, typecheck, build, full npm test (202 files, 1669 tests) passed; git diff --check passed (CRLF warning).
- Deviations: existing overlay focus-wrap assertions updated for the new Notes button.
- Open: visual checks unrun (320px, 900x600, themes, hover/focus, forced colors); after a successful notes write, later graph refetches are ignored for notes while the overlay is mounted.
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=49m30s usage=+14% session, +2% weekly

### 4. Review round 1 (2026-11-25)
- Reviewer: orc-phase-verifier (Claude sonnet, medium). VERDICT: partial. P1 passed; P2 code and tests pass (38 focused tests, typecheck, eslint). Visual checks unverified.
- cost: stage=review harness=claude model=sonnet/medium time=2m17s usage=n/a
- Findings: (1) major: notesLocalWriteRef never resets, so later external refetches are ignored (test at MealEventPlanOverlay.test.tsx:807 locks it in); (2) major: over-limit draft makes close button/Escape silently do nothing; (3) minor: "Saving..." read from a ref in render, so effectively never shown; (4) minor: outside-panel error not announced beyond role=alert; (5) unverified visual checks, popover bottom clamp may overlap trigger at small heights.

### 5. Fixes chosen and sent (2026-11-25)
- User chose fixes 1-3 (refetch flag, over-limit close trap, Saving state); 4 and 5 not applied. Sent to implementer as follow-up dispatch ctx_d2995cc8b077. Pre-send codex usage: session 34%, weekly 10%.

### 6. Fixes 1-3 result (2026-11-25)
- Implementer STATUS done (Luna fix subagent): refetch handling now timestamp-aware with stale-fetch test; over-limit close reopens panel with focused hint; saving state covers serialized writes. Checks: overlay tests 35, lint, typecheck, full npm test (202 files, 1671 tests) passed. Visual checks still unverified.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=n/a

### 7. Follow-up sent (2026-11-25)
- Per user: visual emphasis only for the outside-panel save error (finding 4), no focus movement. Sent as dispatch ctx_ba2252828a91.

### 8. Error emphasis result (2026-11-25)
- Implementer STATUS done: token-based bordered alert with forced-colors treatment in event-plan.module.css, class hook in MealEventPlanOverlay.tsx. Overlay tests 35/35, lint, typecheck, git diff --check passed. Visual rendering not independently checked.

### 9. Review round 2 (2026-11-25)
- Reviewer: orc-phase-verifier (Claude sonnet, low). All four fixes verified; 35/35 overlay tests, typecheck pass. Visual checks unverified.
- Dropped: reword of "Close and reopen to retry." (copy is fixed verbatim by the approved UI spec); duplicate setNotesSaving(false) in .finally (harmless nit).
- cost: stage=review harness=claude model=sonnet/low time=35s usage=n/a

### 10. Completed (2026-11-25)
- Built: shared 2,000-char notes cap (schema + tests) and an event-header Notes popover with auto-save, plus CHANGELOG entry. Files: meal-event-schemas.ts/.test.ts, MealEventPlanOverlay.tsx/.test.tsx, event-plan.module.css, CHANGELOG.md.
- Checks: 35 overlay tests, lint, typecheck, build (before fixes), full npm test 202 files / 1671 tests, all passing.
- Reviews: round 1 (sonnet medium) found 5 items; fixes 1-3 applied, 4 applied as visual emphasis only, 5 (visual checks) not applied. Round 2 (sonnet low) verified; 2 nits dropped.
- Open: visual/interactive browser checks (320px, 900x600, light/dark/forced-colors, hover/focus, offline, reduced motion) not run.
- Cost summary: plan 3m13s (+4% session codex); implement codex terra/medium 49m30s (+14% session, +2% weekly); review 1 claude sonnet/medium 2m17s; fixes codex n/a; review 2 claude sonnet/low 35s. Size M.

<!-- run-log-end -->

---
name: meal-events-canvas-orc-fixes-4
type: orc-fixes
parent: docs/plans/meal-events-canvas/meal-events-canvas-orc-plan.md
status: APPROVED
---
# Plan: dead code and duplication cleanup (behaviour must not change)

## Plan (approved)

Two read-only reviews found dead and duplicated code in the Meal Events feature. This is a pure cleanup: **no behaviour, markup or style change**. Existing test assertions must keep passing unchanged (update a test only where it imported something you removed, and list it under DEVIATIONS). Two phases, in order. Effort medium. Do not touch anything not listed. Do NOT do the larger refactors (no focus-trap hook, no PopoverMenu/ConnectMenu extraction, no splitting `EventCanvas.tsx` or `meal-event-service.ts`, no naming renames, no service-wiring changes, no URL-param refactor).

### Phase A: server and shared (ui: no)
1. **Shared slot module.** `src/main/server/services/meal-event-service.ts:58-83` has `toSlotDate` and `normalizeSlotMealType`, copies of `normalizeMealDateInput` (`meal-service.ts` ~line 401) and `normalizeMealType` (`meal-service.ts` ~line 167). Move the logic into a new `src/main/server/lib/meal-slot.ts` (it must not import from meal-service, which imports meal-event-service), export it, and import it from both services. Behaviour identical; keep every existing meal-service export that other files use (re-export if needed). Add a small test file for the module covering date normalization and meal-type normalization using the cases the two old copies handled.
2. **Reserve helper.** The "reserve one `mealEvent` update change per event id" loop is repeated in `meal-service.ts` (~434-440, private `reserveEventChanges`) and twice in `meal-type-service.ts` (~457-461 and ~858-862). Create one exported helper (in `meal-event-service.ts` or `change-event-bus.ts`, wherever avoids a circular import) and use it in all three places.
3. **Conflict mapping.** `routes/meals.ts` (~268), `routes/meal-types.ts` (~160) and `meal-type-service.ts` (~466) compare `error.name === "MealEventConflictError"`. Replace with `error instanceof MealEventConflictError` where the import is possible; where a circular import prevents it, export a tiny `isMealEventConflict(error)` helper from `meal-event-service.ts` and use it in all three.
4. **Orphan update.** In `meal-event-service.ts` the dish "orphan" update (`mealId: null, formerMealId, orphanedAt`) is written at ~750-753 and ~794-797. Extract `orphanDish(tx, dish, now)` and use it in both.
5. **Unreachable branch.** `meal-event-service.ts` ~792: drop `!dish.mealId ||` from the stale filter (the query selects `mealId in mealIds`, never null); keep types sound.
6. **Stale comment.** `meal-service.ts` ~1225 `FUTURE(meal-event)`: reword to the remaining gap only (events are not exported by menu-export or imported by the archive schema), or delete it.
7. **Date regex.** `routes/meal-events.ts` ~21 `DAY_PATTERN` duplicates the regex in `src/shared/schemas/meal-event-schemas.ts` ~11. Export one from the schemas file and use it in the route.
8. **Unused exports.** In `meal-event-schemas.ts`: remove `AddMealEventDishesInput`, `RelinkMealEventDishInput`, `ReorderMealEventItemsInput` (confirm with grep first). Remove `export` from `EventSlot` (`meal-event-service.ts` ~39). In `meal-event-graph.ts`: un-export `AUTO_LAYOUT_COLUMN_WIDTH` and `AUTO_LAYOUT_ROW_HEIGHT` if unused outside, and remove the hard-coded "340 / 280" from the `autoLayout` doc comment.
9. **Tidy.** Fix the missing space in `services.ts` (`mealSubTypeService =defaultServices...`), align `orphanedAt` in `prisma/schema.prisma`, and fix the stale deep indentation of the `updateData` object in `meal-service.ts` `updateMeal`.
Checks: `npx vitest run src/main/server src/shared`, `npm run lint`, `npm run db:generate` only if schema.prisma changed beyond whitespace.

### Phase B: renderer (ui: no visual change)
1. **Dead hook.** Remove `useRelinkMealEventDish` (`src/renderer/lib/meal-events-api.ts` ~192-195; confirm no usage).
2. **Dead ref.** Remove `firstItemRef` end to end: `useSlotActionMenu` return value, `SlotActionMenu` props (`_firstItemRef`), the `WeekView.tsx` pass-through, and the test that references it.
3. **Unreachable phone branches** in `event/MealEventPlanOverlay.tsx` ~570-581: the Add-dish popover is inside `phone ? null : (...)`, so hard-code `text="Add dish"` and the non-phone trigger class.
4. **Dead prop.** `CreateMealEventModal` always gets `open` true (`meal-plan.tsx` ~2644-2658): drop the `open` prop and the wrapper at `CreateMealEventModal.tsx` ~25-29 (keep conditional rendering in the page), updating its test.
5. **Date helpers.** Use `toDateInputValue(new Date())` from `lib/calendar.ts` instead of `localTodayKey()` in `EventNowList.tsx`; merge `formatDay` (`EventNowList.tsx` ~36-44) and `formatEyebrowDate` (`MealEventPlanOverlay.tsx` ~65-73) into one exported helper (place it in `meal-events-api.ts` or `calendar.ts`); add one `toDayKey(date: Date | string)` helper and use it in `CreateMealEventModal.tsx` ~68 and `findEventForSlot` in `meal-events-api.ts` ~278.
6. **Name limit.** Export `MEAL_EVENT_NAME_MAX` from `meal-event-schemas.ts` and use it in `CreateMealEventModal.tsx` ~12 and `MealEventPlanOverlay.tsx` ~450.
7. **Reminder row.** `DayView.tsx` ~116-134 and `WeekView.tsx` ~789-814 build the same `EventReminderMarker variant="button"` row. Add `EventReminderRow` to `SlotEventHeader.tsx` and use it in both (identical DOM and classes). Export one `OpenMealEventHandler` type for the repeated `(eventId, view?, dayKey?)` handler type (`DayView.tsx` ~44, `WeekView.tsx` ~76, `meal-plan.tsx` ~398).
8. **Reduced motion.** `event/use-canvas-viewport.ts` ~22-36 hand-rolls `usePrefersReducedMotion`; use `useMediaQuery("(prefers-reduced-motion: reduce)")` from `lib/use-media-query.ts`. Define `FIT_PADDING` once (currently in `use-canvas-viewport.ts` ~15 and `EventCanvas.tsx` ~54).
9. **Dish helpers.** Add `isLiveDish(dish)` and `itemsForDish(graph/items, dishId)` (filter by dish, sorted by `sortOrder`) to `src/shared/meal-event-graph.ts` and use them in `ConnectMenu.tsx` (~81, ~85-92), `EventCanvas.tsx` (~197, ~705-707) and `MealEventPlanOverlay.tsx` (~716-718). Add `getDishFacts(dish)` (servings, prep, cook rows and the minutes formatting) and use it in `DishNode.tsx` (~78-80, ~106-112) and `DishSheet.tsx` (~87-90) with identical rendered text.
10. **Unused exports and options.** Remove `export { formatDayOffset }` in `DishNode.tsx` ~34 if unused elsewhere; drop the unused `initial` option of `useCanvasViewport`; drop `export` from symbols only used in their own file (`getArrowEndpoints`, `ItemRowOffsets`, `MIN_SCALE`, `MAX_SCALE`, `clampScale`, `LOOP_REASON`, `DUPLICATE_REASON`, `CANVAS_INTERACTIVE_SELECTOR`, `DishNodeConnectState`, `mealEventsRangeKey`) after confirming with grep. For `worldToScreen` (`canvas-geometry.ts` ~34, used only by its test): keep it. 
11. **Tidy.** `EventArrows.tsx` imports: use the `@shared/` alias instead of `../../../../shared/...`; merge the duplicate `.renameInput` rules in `event-plan.module.css` (~473 and ~481); move the inline `display: "block"` of `.progressFill` (`MealEventPlanOverlay.tsx` ~481-485) into the stylesheet at ~91; fix the `EventArrows.tsx` ~19-23 comment ("keyed by item id").
Checks: `npx vitest run src/renderer`, `npm run lint`, `npm run typecheck 2>&1 | grep -c "error TS"` stays at the baseline 66 with no meal-event matches, `npm run build`.

### Acceptance criteria
- No behaviour change: all existing test assertions pass unchanged (only imports of removed symbols may change).
- Every removed export, hook, ref and prop has zero remaining references (grep evidence in the report).
- The duplicated blocks named above each exist once.

### Out of scope
Everything not listed, including the refactors named in the first paragraph, and visual or style changes.

import { fetchMealsInRange, fetchUnscheduledMeals, mealsRangeKey } from "@/lib/offline/snapshot-queries";
import type { DeleteScope } from "@/components/meal-plan/DeleteConfirmationModal";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type LazyExoticComponent,
  type ReactNode,
} from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Plus } from "@phosphor-icons/react";

import { DropIntentPopover } from "@/components/meal-plan/DropIntentPopover";
import {
  MealBankSidecar,
  type MealBankPlacement,
} from "@/components/meal-plan/MealBankSidecar";
import { CreateMealEventModal } from "@/components/meal-plan/CreateMealEventModal";
import { MEAL_EVENT_PARAMS, parseMealEventSearchParams } from "@/lib/meal-event-search-params";
import type { OpenMealEventHandler } from "@/lib/meal-events-api";
import { MealEventPlanOverlay } from "@/components/meal-plan/event/MealEventPlanOverlay";
import { TrashDropZone } from "@/components/meal-plan/TrashDropZone";
import { WeekView } from "@/components/meal-plan/WeekView";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PageHeader } from "@/components/ui/PageHeader";
import styles from "@/components/meal-plan/meal-plan.module.css";

import {
  applySlotOrder,
  createEmptyMeal,
  eachDayInRange,
  formatMealTypeProfileRange,
  fromCalendarMealType,
  getDefaultMealTypeProfile,
  getNextSlotSortOrder,
  getMealTypeProfileContext,
  getMealTypeProfileContexts,
  getMealTypeDefinitionsForDate,
  getSortedSlotMeals,
  getTypeConfig,
  insertMealIdRelative,
  isSameSlot,
  type MealPlanDropAnchor,
  type MealPlanDropTarget,
  type MealPlanDragPayload,
  resolveDropTargetSlot,
  MONTHS,
  normalizeMealDate,
  toDateInputValue,
  toRangeByView,
  type CalendarMealType,
  type CalendarMeal,
  type BankMeal,
  type EditableMeal,
} from "@/lib/calendar";

import {
  applySlotBatchAction,
  createRecipe,
  createMeal,
  createMealBatch,
  removeRunMeals,
  type RunDeleteScope,
  fetchJson,
  fetchBlob,
  reorderUnscheduledMeals,
  reorderSlotMeals as reorderSlotMealsApi,
} from "@/lib/api";
import { isServerConfigReady } from "@/lib/config";
import { buildMealEventDishIndex, useMealEventsInRange } from "@/lib/meal-events-api";
import { addDaysToKey } from "@shared/meal-event-graph";
import type { MealEventSummary } from "@shared/meal-event-types";
import { useServerConfig } from "@/lib/use-server-config";
import { useToast } from "@/components/providers/toast-provider";
import { useMealUndoRedo, withEventDishRefs, type MealUndoAction } from "@/components/meal-plan/use-meal-undo-redo";
import { pickMealContentFields, toMealSnapshot } from "@/lib/meal-payload";
import { buildRunItems, snapshotsFromMeals } from "@/lib/meal-run";
import { mealToRecipePayload } from "@/lib/meal-to-recipe";
import { useMealTypeProfiles } from "@/lib/use-meal-types";
import { useMealSubTypeDefinitions } from "@/lib/use-meal-types";
import { useOfflineLock } from "@/lib/offline/use-offline";
import { getPlatform } from "@/lib/platform";
import {
  importMealPlanDayView,
  importMealPlanDeleteConfirmationModal,
  importMealPlanEditModal,
  importMealPlanMonthView,
  importMealPlanRecipeSearchModal,
  getMealPlanAlternatePreloadOrder,
  resolveInitialMealPlanView,
  scheduleMealPlanPreload,
  type MealPlanView,
} from "@/lib/meal-plan-deferred";
import type { CreateRecipeInput, RecipeConflict, RecipePayload } from "@shared/types";
import { LIST_REFETCH_INTERVAL_MS } from "@/lib/query-intervals";

type CalView = MealPlanView;

type SlotManagerState = {
  date: Date;
  type: CalendarMealType;
};

type DropIntentAction = "insert" | "swap";

type PendingDropIntent = {
  payload: MealPlanDragPayload;
  target: MealPlanDropTarget;
  anchor: MealPlanDropAnchor;
  draggedMeal?: EditableMeal;
};

const MEAL_BANK_TYPE = "bank";
const MEAL_BANK_PLACEMENT_KEY = "meal_bank_sidecar_placement";
const MEAL_BANK_COLLAPSED_KEY = "meal_bank_collapsed";

type DeferredComponentMap = {
  DayView: LazyExoticComponent<typeof import("@/components/meal-plan/DayView").DayView>;
  MonthView: LazyExoticComponent<typeof import("@/components/meal-plan/MonthView").MonthView>;
  DeleteConfirmationModal: LazyExoticComponent<typeof import("@/components/meal-plan/DeleteConfirmationModal").DeleteConfirmationModal>;
  EditModal: LazyExoticComponent<typeof import("@/components/meal-plan/EditModal").EditModal>;
  DuplicateMealModal: LazyExoticComponent<typeof import("@/components/meal-plan/DuplicateMealModal").DuplicateMealModal>;
  MenuPrintExportModal: LazyExoticComponent<typeof import("@/components/meal-plan/MenuPrintExportModal").MenuPrintExportModal>;
  SlotManagerModal: LazyExoticComponent<typeof import("@/components/meal-plan/SlotManagerModal").SlotManagerModal>;
  RecipeSearchModal: LazyExoticComponent<typeof import("@/components/meal-plan/RecipeSearchModal").RecipeSearchModal>;
  AddRecipeModal: LazyExoticComponent<typeof import("@/components/recipes/AddRecipeModal").AddRecipeModal>;
};

function createDeferredComponents(): DeferredComponentMap {
  return {
    DayView: lazy(() => importMealPlanDayView().then((module) => ({ default: module.DayView }))),
    MonthView: lazy(() => importMealPlanMonthView().then((module) => ({ default: module.MonthView }))),
    DeleteConfirmationModal: lazy(() => importMealPlanDeleteConfirmationModal().then((module) => ({ default: module.DeleteConfirmationModal }))),
    EditModal: lazy(() => importMealPlanEditModal().then((module) => ({ default: module.EditModal }))),
    DuplicateMealModal: lazy(() => import("@/components/meal-plan/DuplicateMealModal").then((module) => ({ default: module.DuplicateMealModal }))),
    MenuPrintExportModal: lazy(() => import("@/components/meal-plan/MenuPrintExportModal").then((module) => ({ default: module.MenuPrintExportModal }))),
    SlotManagerModal: lazy(() => import("@/components/meal-plan/SlotManagerModal").then((module) => ({ default: module.SlotManagerModal }))),
    RecipeSearchModal: lazy(() => importMealPlanRecipeSearchModal().then((module) => ({ default: module.RecipeSearchModal }))),
    AddRecipeModal: lazy(() => import("@/components/recipes/AddRecipeModal").then((module) => ({ default: module.AddRecipeModal }))),
  };
}

type DeferredContentBoundaryProps = {
  children: ReactNode;
  onDismiss: () => void;
  onRetry: () => void;
};

type DeferredContentBoundaryState = {
  error: Error | null;
};

class DeferredContentErrorBoundary extends Component<
  DeferredContentBoundaryProps,
  DeferredContentBoundaryState
> {
  state: DeferredContentBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): DeferredContentBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div role="alert" className="rounded-lg border border-border bg-card p-4 text-sm">
          <p>Unable to load this Meal Plan feature.</p>
          <div className="mt-3 flex gap-2">
            <button onClick={this.props.onRetry} type="button">
              Retry
            </button>
            <button onClick={this.props.onDismiss} type="button">
              Dismiss
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

function DeferredContentFallback() {
  return <div className="p-4 text-sm text-text-muted">Loading...</div>;
}

type DeletedMealSnapshot = Pick<
  EditableMeal,
  | "name"
  | "date"
  | "type"
  | "sortOrder"
  | "mealTypeDefinitionId"
    | "mealSubTypeDefinitionId"
  | "recurrenceRunId"
  | "notes"
  | "ingredients"
  | "description"
  | "cuisine"
  | "instructions"
  | "servings"
  | "prepTime"
  | "cookTime"
  | "servingsOverride"
  | "recipeId"
  | "photoUrl"
  | "photoDataUrl"
  | "photoFileName"
>;

type BankMealRestoreSnapshot = Omit<
  DeletedMealSnapshot,
  "date" | "type" | "notes" | "description"
> & {
  date: null;
  mealType: typeof MEAL_BANK_TYPE;
  notes: string | null;
  description: string | null;
};

function toDeletedMealSnapshot(meal: EditableMeal): DeletedMealSnapshot {
  return {
    name: meal.name,
    date: meal.date,
    type: meal.type,
    sortOrder: meal.sortOrder,
    mealTypeDefinitionId: meal.mealTypeDefinitionId,
      mealSubTypeDefinitionId: meal.mealSubTypeDefinitionId ?? null,
    recurrenceRunId: meal.recurrenceRunId ?? null,
    notes: meal.notes,
    ingredients: [...meal.ingredients],
    description: meal.description,
    cuisine: meal.cuisine,
    instructions: [...meal.instructions],
    servings: meal.servings,
    prepTime: meal.prepTime,
    cookTime: meal.cookTime,
    servingsOverride: meal.servingsOverride,
    recipeId: meal.recipeId,
    photoDataUrl: meal.photoDataUrl ?? null,
    photoFileName: meal.photoFileName ?? null,
    photoUrl: meal.photoUrl ?? null,
  };
}

async function captureMealPhoto(meal: Pick<EditableMeal, "photoUrl" | "photoDataUrl" | "photoFileName">) {
  const photoDataUrl = meal.photoDataUrl?.startsWith("data:")
    ? meal.photoDataUrl
    : meal.photoUrl?.startsWith("data:")
      ? meal.photoUrl
      : meal.photoUrl
        ? await fetchBlob(meal.photoUrl).then((blob) => new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(reader.error ?? new Error("Unable to read meal photo."));
            reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Unable to read meal photo."));
            reader.readAsDataURL(blob);
          }))
        : null;
  return { photoDataUrl, photoFileName: meal.photoFileName ?? null };
}

const NO_MEAL_EVENTS: MealEventSummary[] = [];

export default function MealPlanPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [createEventSlot, setCreateEventSlot] = useState<{
    date: Date;
    type: CalendarMealType;
    meals: { id: string; name: string }[];
  } | null>(null);
  const platform = useMemo(() => getPlatform(), []);
  const config = useServerConfig();
  const { writesLocked, offline } = useOfflineLock();
  const apiReady = isServerConfigReady(config);
  const [view, setView] = useState<CalView>(resolveInitialMealPlanView);
  const [highlightedProfileId, setHighlightedProfileId] = useState<
    string | null
  >(null);
  const [deferredRevision, setDeferredRevision] = useState(0);
  const mealPlanPreloadScheduledRef = useRef(false);
  const deferredComponents = useMemo(
    createDeferredComponents,
    [deferredRevision]
  );
  const retryDeferredContent = () => {
    setDeferredRevision((current) => current + 1);
  };
  const {
    AddRecipeModal,
    DayView,
    DeleteConfirmationModal,
    DuplicateMealModal,
    EditModal,
    MenuPrintExportModal,
    MonthView,
    RecipeSearchModal,
    SlotManagerModal,
  } = deferredComponents;

  const [date, setDate] = useState(() => new Date());
  const [editMeal, setEditMeal] = useState<EditableMeal | null>(null);
  const [editMealContext, setEditMealContext] = useState<
    "global" | "calendar-slot"
  >("global");
  const [slotManagerState, setSlotManagerState] =
    useState<SlotManagerState | null>(null);
  const [pendingDropIntent, setPendingDropIntent] =
    useState<PendingDropIntent | null>(null);
  const [isApplyingPendingDrop, setIsApplyingPendingDrop] = useState(false);
  const [isDraggingMeal, setIsDraggingMeal] = useState(false);
  const draggedMealRef = useRef<EditableMeal | null>(null);
  const [trashPendingMeal, setTrashPendingMeal] = useState<EditableMeal | null>(
    null
  );
  const [isTrashDeleting, setIsTrashDeleting] = useState(false);
  const [trashDeleteError, setTrashDeleteError] = useState<
    string | undefined
  >();
  const queryClient = useQueryClient();
  const { toast, setDragging } = useToast();
  const { recordAction, restoreDelete, restoreBatchDelete, undo, redo, canUndo, canRedo } =
    useMealUndoRedo(writesLocked);
  const [saveAsRecipeMeal, setSaveAsRecipeMeal] = useState<EditableMeal | null>(
    null
  );
  const [duplicateMeal, setDuplicateMeal] = useState<EditableMeal | null>(null);
  const [isDuplicatingMeal, setIsDuplicatingMeal] = useState(false);
  const [duplicateMealError, setDuplicateMealError] = useState<string | null>(
    null
  );
  const [isMenuExportOpen, setIsMenuExportOpen] = useState(false);
  const [saveAsRecipeConflict, setSaveAsRecipeConflict] =
    useState<RecipeConflict | null>(null);
  const [isLinkingExistingRecipe, setIsLinkingExistingRecipe] = useState(false);
  const [recipeTitleFocusRequestKey, setRecipeTitleFocusRequestKey] =
    useState(0);
  const [bankEditMeal, setBankEditMeal] = useState<BankMeal | null>(null);
  const [isBankRecipeSearchOpen, setIsBankRecipeSearchOpen] = useState(false);
  const [bankRecipeSearchError, setBankRecipeSearchError] = useState<string | null>(null);
  const [mealBankPlacement, setMealBankPlacement] =
    useState<MealBankPlacement>("right");
  const [isMealBankCollapsed, setIsMealBankCollapsed] = useState(false);
  const viewRef = useRef(view);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const createRecipeMutation = useMutation({
    mutationFn: createRecipe,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["recipes"] });
    },
  });

  const dateRange = useMemo(() => toRangeByView(view, date), [view, date]);
  const mealsQueryKey = useMemo(() => mealsRangeKey(view, date), [view, date]);

  const mealsQuery = useQuery({
    queryKey: mealsQueryKey,
    placeholderData: keepPreviousData,
    enabled: apiReady,
    refetchInterval: LIST_REFETCH_INTERVAL_MS,
    queryFn: () => fetchMealsInRange(mealsQueryKey[2], mealsQueryKey[3]),
  });

  // `to` runs a week past the view so reminders for upcoming events show up.
  const mealEventsQuery = useMealEventsInRange(
    toDateInputValue(dateRange.from),
    addDaysToKey(toDateInputValue(dateRange.to), 7)
  );
  const mealEvents = mealEventsQuery.data ?? NO_MEAL_EVENTS;
  const withEventLink = <T extends object>(mealId: string, snapshot: T): T => {
    const ref = buildMealEventDishIndex(mealEvents).get(mealId);
    return ref ? { ...snapshot, eventDishId: ref.dishId, eventName: ref.eventName } : snapshot;
  };

  // The event plan overlay reads `?event=<id>[&view=list]`; here we only set it.
  const openEventPlan: OpenMealEventHandler = (eventId, eventView, dayKey) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set(MEAL_EVENT_PARAMS.event, eventId);
      if (eventView) next.set(MEAL_EVENT_PARAMS.view, eventView);
      else next.delete(MEAL_EVENT_PARAMS.view);
      if (dayKey) next.set(MEAL_EVENT_PARAMS.day, dayKey);
      else next.delete(MEAL_EVENT_PARAMS.day);
      return next;
    });
  };

  const openEventId = parseMealEventSearchParams(searchParams).eventId;
  const closeEventPlan = () => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(MEAL_EVENT_PARAMS.event);
        next.delete(MEAL_EVENT_PARAMS.view);
        next.delete(MEAL_EVENT_PARAMS.day);
        return next;
      },
      { replace: true }
    );
  };

  const unscheduledMealsQuery = useQuery({
    queryKey: ["meals", "unscheduled"] as const,
    enabled: apiReady,
    refetchInterval: LIST_REFETCH_INTERVAL_MS,
    queryFn: fetchUnscheduledMeals,
  });

  const meals = mealsQuery.data ?? [];
  const showOfflineRangeMessage =
    offline && (!mealsQuery.data || mealsQuery.isPlaceholderData);
  const bankMeals = unscheduledMealsQuery.data ?? [];
  const mealTypeProfilesQuery = useMealTypeProfiles();
    const mealSubTypesQuery = useMealSubTypeDefinitions();
    const mealSubTypes = mealSubTypesQuery.data ?? [];
  const mealTypeProfiles = mealTypeProfilesQuery.data?.length
    ? mealTypeProfilesQuery.data
    : [getDefaultMealTypeProfile()];
  const mealTypeDefinitions = getMealTypeDefinitionsForDate(
    date,
    mealTypeProfiles
  );
  const mealPlanReadyForPreload =
    apiReady &&
    !mealsQuery.isLoading &&
    mealsQuery.data !== undefined &&
    !unscheduledMealsQuery.isLoading &&
    unscheduledMealsQuery.data !== undefined &&
    !mealTypeProfilesQuery.isLoading &&
    mealTypeProfilesQuery.data !== undefined &&
    !mealSubTypesQuery.isLoading &&
    mealSubTypesQuery.data !== undefined;

  useEffect(() => {
    if (
      !mealPlanReadyForPreload ||
      mealPlanPreloadScheduledRef.current
    ) {
      return;
    }

    mealPlanPreloadScheduledRef.current = true;
    let cancelled = false;
    let cancelSecondaryPreload = () => {};
    const alternateViews = getMealPlanAlternatePreloadOrder(view);
    const initialAlternateView = view === "week" ? null : alternateViews[0];
    const remainingAlternateViews = initialAlternateView
      ? alternateViews.slice(1)
      : alternateViews;
    const alternateImporters = {
      day: importMealPlanDayView,
      month: importMealPlanMonthView,
    } as const;
    const cancelInitialPreload = scheduleMealPlanPreload(() => {
      const initialImports = [
        ...(initialAlternateView
          ? [alternateImporters[initialAlternateView]()]
          : []),
        importMealPlanEditModal(),
        importMealPlanDeleteConfirmationModal(),
        importMealPlanRecipeSearchModal(),
      ];

      void Promise.allSettled(initialImports).then(() => {
        if (cancelled || remainingAlternateViews.length === 0) {
          return;
        }

        cancelSecondaryPreload = scheduleMealPlanPreload(async () => {
          for (const alternateView of remainingAlternateViews) {
            await alternateImporters[alternateView]().catch(() => undefined);
          }
        });
      });
    });

    return () => {
      cancelled = true;
      cancelInitialPreload();
      cancelSecondaryPreload();
    };
  }, [mealPlanReadyForPreload, view]);

  useEffect(() => {
    let cancelled = false;

    void Promise.all([
      platform.getSetting(MEAL_BANK_PLACEMENT_KEY),
      platform.getSetting(MEAL_BANK_COLLAPSED_KEY),
    ]).then(([placement, collapsed]) => {
      if (cancelled) {
        return;
      }

      if (placement === "left" || placement === "right" || placement === "bottom") {
        setMealBankPlacement(placement);
      }

      if (typeof collapsed === "boolean") {
        setIsMealBankCollapsed(collapsed);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [platform]);
  const currentProfileContext = useMemo(
    () => getMealTypeProfileContext(date, mealTypeProfiles),
    [date, mealTypeProfiles]
  );
  const visibleDates = useMemo(
    () => eachDayInRange(dateRange.from, dateRange.to),
    [dateRange.from, dateRange.to]
  );
  const visibleProfileContexts = useMemo(
    () => getMealTypeProfileContexts(visibleDates, mealTypeProfiles),
    [visibleDates, mealTypeProfiles]
  );
  const visibleProfiles = useMemo(() => {
    const profileMap = new Map<
      string,
      {
        id: string;
        name: string;
        accentColor: string;
        rangeLabel: string | null;
        occurrenceCount: number;
        startsInRange: boolean;
        isCurrent: boolean;
      }
    >();

    for (const context of visibleProfileContexts) {
      const existing = profileMap.get(context.profile.id);

      if (existing) {
        existing.occurrenceCount += 1;
        existing.startsInRange =
          existing.startsInRange || context.isProfileStart;
        existing.isCurrent =
          existing.isCurrent ||
          context.profile.id === currentProfileContext.profile.id;
        continue;
      }

      profileMap.set(context.profile.id, {
        id: context.profile.id,
        name: context.profile.name,
        accentColor: context.accentColor,
        rangeLabel: formatMealTypeProfileRange(context.profile),
        occurrenceCount: 1,
        startsInRange: context.isProfileStart,
        isCurrent: context.profile.id === currentProfileContext.profile.id,
      });
    }

    return Array.from(profileMap.values()).sort((left, right) => {
      if (left.isCurrent !== right.isCurrent) {
        return left.isCurrent ? -1 : 1;
      }

      return (
        right.occurrenceCount - left.occurrenceCount ||
        left.name.localeCompare(right.name)
      );
    });
  }, [currentProfileContext.profile.id, visibleProfileContexts]);
  const highlightedProfile =
    visibleProfiles.find((profile) => profile.id === highlightedProfileId) ??
    null;
  const legendProfiles = useMemo(
    () =>
      visibleProfiles.map((visibleProfile) => {
        const sourceProfile =
          mealTypeProfiles.find(
            (profile) => profile.id === visibleProfile.id
          ) ?? currentProfileContext.profile;

        return {
          id: visibleProfile.id,
          name: visibleProfile.name,
          rangeLabel: visibleProfile.rangeLabel,
          mealTypes: sourceProfile.mealTypes,
        };
      }),
    [currentProfileContext.profile, mealTypeProfiles, visibleProfiles]
  );

  useEffect(() => {
    if (
      highlightedProfileId &&
      !visibleProfiles.some((profile) => profile.id === highlightedProfileId)
    ) {
      setHighlightedProfileId(null);
    }
  }, [highlightedProfileId, visibleProfiles]);

  const getMealTypesForDate = (value: Date) =>
    getMealTypeDefinitionsForDate(value, mealTypeProfiles);

  const findMealTypeDefinition = (mealType: string, value: Date) =>
    getMealTypesForDate(value).find(
      (definition) => definition.slug === mealType
    ) ?? null;

  const toEditableBankMeal = (meal: BankMeal): EditableMeal => {
    const fallbackDefinition =
      mealTypeDefinitions.find((definition) => definition.enabled) ??
      mealTypeDefinitions[0] ??
      null;

    return {
      ...meal,
      date: normalizeMealDate(date),
      type: fallbackDefinition?.slug ?? meal.type,
      mealTypeDefinitionId: fallbackDefinition?.id ?? null,
      mealTypeDefinition: fallbackDefinition,
    };
  };

  const setMealBankCollapsedPreference = (collapsed: boolean) => {
    setIsMealBankCollapsed(collapsed);
    void platform.setSetting(MEAL_BANK_COLLAPSED_KEY, collapsed);
  };

  useEffect(() => {
    if (view !== "month") {
      return;
    }

    setIsDraggingMeal(false);
    setDragging(false);
  }, [view, setDragging]);

  useEffect(() => {
    const isCalendarMealDragSource = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) {
        return false;
      }

      return target.closest('[data-meal-plan-drag-source="calendar-meal"]') !== null;
    };

    const handleDragStart = (event: DragEvent) => {
      if (viewRef.current === "month") {
        return;
      }

      if (!isCalendarMealDragSource(event.target)) {
        return;
      }

      const source = (event.target as HTMLElement).closest<HTMLElement>(
        '[data-meal-plan-drag-source="calendar-meal"]'
      );
      const mealId = source?.dataset.mealId;
      draggedMealRef.current =
        meals.find((meal) => meal.id === mealId) ?? null;
      setIsDraggingMeal(true);
      setDragging(true);
    };

    const handleDragFinish = () => {
      draggedMealRef.current = null;
      setIsDraggingMeal(false);
      setDragging(false);
    };

    window.addEventListener("dragstart", handleDragStart);
    window.addEventListener("dragend", handleDragFinish);
    window.addEventListener("drop", handleDragFinish);

    return () => {
      window.removeEventListener("dragstart", handleDragStart);
      window.removeEventListener("dragend", handleDragFinish);
      window.removeEventListener("drop", handleDragFinish);
    };
  }, [meals, setDragging]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (writesLocked || editMeal || trashPendingMeal || slotManagerState) return;

      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.isContentEditable)
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const isUndo = mod && e.key.toLowerCase() === "z" && !e.shiftKey;
      const isRedo =
        mod &&
        (e.key.toLowerCase() === "y" ||
          (e.key.toLowerCase() === "z" && e.shiftKey));

      if (isUndo) {
        e.preventDefault();
        undo();
      } else if (isRedo) {
        e.preventDefault();
        redo();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editMeal, slotManagerState, trashPendingMeal, undo, redo, writesLocked]);

  const switchView = (nextView: CalView) => {
    setView(nextView);
    try {
      localStorage.setItem("cal_view", nextView);
    } catch {
      // ignore persistence failures
    }
  };

  const updateMealsCache = (
    updater: (current: EditableMeal[]) => EditableMeal[]
  ) => {
    const previousMeals =
      queryClient.getQueryData<EditableMeal[]>(mealsQueryKey) ?? [];

    queryClient.setQueryData<EditableMeal[]>(mealsQueryKey, (current) =>
      updater(current ?? [])
    );
    return previousMeals;
  };

  const getOrderedSlotMeals = (
    sourceMeals: EditableMeal[],
    slotDate: Date,
    slotType: CalendarMealType
  ) => getSortedSlotMeals(sourceMeals, slotDate, slotType);

  const reorderMealsInSlot = async (
    slotDate: Date,
    slotType: CalendarMealType,
    orderedIds: string[],
    summary: string,
    options: { record?: boolean } = {}
  ) => {
    if (writesLocked) return null;
    const currentMeals =
      queryClient.getQueryData<EditableMeal[]>(mealsQueryKey) ?? meals;
    const currentSlotMeals = getOrderedSlotMeals(
      currentMeals,
      slotDate,
      slotType
    );
    const previousOrderedIds = currentSlotMeals
      .map((meal) => meal.id)
      .filter((mealId): mealId is string => Boolean(mealId));

    if (
      previousOrderedIds.length < 2 ||
      previousOrderedIds.length !== orderedIds.length ||
      previousOrderedIds.every((mealId, index) => mealId === orderedIds[index])
    ) {
      return null;
    }

    const previousMeals = updateMealsCache((current) =>
      applySlotOrder(current, slotDate, slotType, orderedIds)
    );

    try {
      await reorderSlotMealsApi(
        normalizeMealDate(slotDate).toISOString(),
        fromCalendarMealType(slotType),
        orderedIds
      );
      const action = {
        type: "reorder",
        slotDate: normalizeMealDate(slotDate).toISOString(),
        slotMealType: fromCalendarMealType(slotType),
        previousOrderedIds,
        nextOrderedIds: orderedIds,
        summary,
      } as const;
      if (options.record === false) {
        return action;
      }
      recordAction(action);
      return null;
    } catch (error) {
      queryClient.setQueryData(mealsQueryKey, previousMeals);
      throw error;
    } finally {
      await queryClient.invalidateQueries({
        queryKey: ["meals"],
        exact: false,
      });
    }
  };

  const patchMeal = async (
    mealId: string,
    changes: Partial<Pick<EditableMeal, "date" | "type">> & {
      sortOrder?: number;
    }
  ) => {
    if (writesLocked) return null;
    const payload: {
      date?: string;
      mealType?: ReturnType<typeof fromCalendarMealType>;
      mealTypeDefinitionId?: string | null;
      mealSubTypeDefinitionId?: string | null;
      sortOrder?: number;
    } = {};

    if (changes.date) {
      payload.date = normalizeMealDate(changes.date).toISOString();
    }

    if (changes.type) {
      const effectiveDate =
        changes.date ?? meals.find((meal) => meal.id === mealId)?.date ?? date;
      payload.mealType = fromCalendarMealType(changes.type);
      payload.mealTypeDefinitionId =
        findMealTypeDefinition(changes.type, effectiveDate)?.id ?? null;
    }

    if (changes.sortOrder !== undefined) {
      payload.sortOrder = changes.sortOrder;
    }

    const response = await fetchJson<{ data: CalendarMeal }>(
      `/api/meals/${mealId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    );
    return response.data;
  };

  const moveMealToBank = async (mealId: string) => {
    if (writesLocked) return;
    const meal = meals.find((entry) => entry.id === mealId);
    if (!meal) {
      return;
    }

    await fetchJson<{ data: CalendarMeal }>(`/api/meals/${mealId}`, {
      method: "PATCH",
      body: JSON.stringify({
        date: null,
        mealType: MEAL_BANK_TYPE,
        mealTypeDefinitionId: null,
        mealSubTypeDefinitionId: null,
        sortOrder: (bankMeals.length + 1) * 10,
      }),
    });

    await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
    recordAction({
      type: "bank-transfer",
      mealId,
      from: {
        date: normalizeMealDate(meal.date).toISOString(),
        mealType: fromCalendarMealType(meal.type),
        mealTypeDefinitionId: meal.mealTypeDefinitionId,
        mealSubTypeDefinitionId: meal.mealSubTypeDefinitionId ?? null,
      },
      to: {
        date: null,
        mealType: MEAL_BANK_TYPE,
        mealTypeDefinitionId: null,
        mealSubTypeDefinitionId: null,
      },
      summary: `Moved ${meal.name} to Meal Bank`,
    });
    toast({
      title: `Moved ${meal.name} to Meal Bank`,
      duration: 4000,
    });
  };

  const handleDropMealToBank = async (mealId: string) => {
    if (writesLocked) return;
    try {
      await moveMealToBank(mealId);
    } finally {
      setIsDraggingMeal(false);
      setDragging(false);
    }
  };

  const scheduleBankMeal = async (
    meal: BankMeal,
    targetDate: Date,
    targetType: CalendarMealType
  ) => {
    if (writesLocked) return;
    const normalizedTargetDate = normalizeMealDate(targetDate);
    const targetDefinition = findMealTypeDefinition(targetType, normalizedTargetDate);

    await fetchJson<{ data: CalendarMeal }>(`/api/meals/${meal.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        date: normalizedTargetDate.toISOString(),
        mealType: fromCalendarMealType(targetType),
        mealTypeDefinitionId: targetDefinition?.id ?? null,
        mealSubTypeDefinitionId: null,
      }),
    });

    await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
    recordAction({
      type: "bank-transfer",
      mealId: meal.id,
      from: {
        date: null,
        mealType: MEAL_BANK_TYPE,
        mealTypeDefinitionId: null,
        mealSubTypeDefinitionId: meal.mealSubTypeDefinitionId ?? null,
      },
      to: {
        date: normalizedTargetDate.toISOString(),
        mealType: fromCalendarMealType(targetType),
        mealTypeDefinitionId: targetDefinition?.id ?? null,
        mealSubTypeDefinitionId: null,
      },
      summary: `Scheduled ${meal.name}`,
    });
    toast({
      title: `Scheduled ${meal.name}`,
      description: `Added to ${targetDate.toLocaleDateString()}.`,
      duration: 4000,
    });
  };

  const saveBankMeal = async (updatedMeal: EditableMeal) => {
    if (writesLocked) return;
    if (!bankEditMeal) {
      return;
    }

    const photoMutationFields = {
      photoDataUrl: updatedMeal.photoDataUrl,
      photoFileName:
        updatedMeal.photoDataUrl === undefined
          ? undefined
          : (updatedMeal.photoFileName ?? null),
    };

    const content = pickMealContentFields(updatedMeal);

    if (!bankEditMeal.id) {
      const draft = {
        name: content.name,
        date: null,
        mealType: MEAL_BANK_TYPE,
        sortOrder: (bankMeals.length + 1) * 10,
        mealTypeDefinitionId: null,
        mealSubTypeDefinitionId: content.mealSubTypeDefinitionId,
        notes: updatedMeal.notes || null,
        ingredients: content.ingredients,
        description: updatedMeal.description || null,
        cuisine: content.cuisine,
        instructions: content.instructions,
        servings: content.servings,
        prepTime: content.prepTime,
        cookTime: content.cookTime,
        servingsOverride: content.servingsOverride,
        recipeId: content.recipeId,
      };
      const created = await createMeal({ ...draft, ...photoMutationFields });

      recordAction({
        type: "add",
        mealId: created.id,
        snapshot: toMealSnapshot(draft),
        summary: `Added ${content.name} to Meal Bank`,
      });

      setBankEditMeal(null);
      await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
      return;
    }

    const draft = {
      name: content.name,
      date: null,
      mealType: MEAL_BANK_TYPE,
      mealTypeDefinitionId: null,
      mealSubTypeDefinitionId: content.mealSubTypeDefinitionId,
      notes: updatedMeal.notes,
      ingredients: content.ingredients,
      description: updatedMeal.description || null,
      cuisine: content.cuisine,
      instructions: content.instructions,
      servings: content.servings,
      prepTime: content.prepTime,
      cookTime: content.cookTime,
      servingsOverride: content.servingsOverride,
      recipeId: content.recipeId,
    };

    await fetchJson<{ data: CalendarMeal }>(`/api/meals/${bankEditMeal.id}`, {
      method: "PATCH",
      body: JSON.stringify({ ...draft, ...photoMutationFields }),
    });

    setBankEditMeal(null);
    await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
  };

  const buildBankMealDraftFromRecipe = (
    recipe: RecipePayload,
    servings: number,
    personalNote: string
  ) => {
    const metadataLines = personalNote.trim() ? [personalNote.trim()] : [];

    return {
      name: recipe.title,
      date: null,
      mealType: MEAL_BANK_TYPE,
      sortOrder: (bankMeals.length + 1) * 10,
      mealTypeDefinitionId: null,
      mealSubTypeDefinitionId: null,
      notes: metadataLines.length > 0 ? metadataLines.join("\n") : null,
      ingredients: recipe.ingredients.map((ingredient, index) => ({
        name: ingredient.name,
        quantity:
          ingredient.quantity === null || ingredient.quantity === undefined
            ? null
            : `${ingredient.quantity}`,
        unit: ingredient.unit,
        group: ingredient.group ?? null,
        notes: ingredient.notes,
        order: ingredient.order ?? index,
      })),
      description: recipe.description,
      cuisine: recipe.cuisine,
      instructions: recipe.instructions,
      servings: recipe.servings,
      prepTime: recipe.prepTime,
      cookTime: recipe.cookTime,
      servingsOverride: servings !== recipe.servings ? servings : null,
      recipeId: recipe.id,
    };
  };

  const addBankMealFromRecipe = async (
    recipe: RecipePayload,
    servings: number,
    personalNote: string
  ) => {
    if (writesLocked) return;
    const payload = buildBankMealDraftFromRecipe(recipe, servings, personalNote);
    const created = await createMeal(payload);

    recordAction({
      type: "add",
      mealId: created.id,
      snapshot: toMealSnapshot(payload),
      summary: `Added ${payload.name} to Meal Bank`,
    });

    await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
  };

  const duplicateBankMeal = async (meal: BankMeal) => {
    if (writesLocked) return;
    const content = pickMealContentFields(meal);
    const draft = {
      name: content.name,
      date: null,
      mealType: MEAL_BANK_TYPE,
      sortOrder: (bankMeals.length + 1) * 10,
      mealTypeDefinitionId: null,
      mealSubTypeDefinitionId: content.mealSubTypeDefinitionId,
      notes: meal.notes || null,
      ingredients: content.ingredients,
      description: meal.description || null,
      cuisine: content.cuisine,
      instructions: content.instructions,
      servings: content.servings,
      prepTime: content.prepTime,
      cookTime: content.cookTime,
      servingsOverride: content.servingsOverride,
      recipeId: content.recipeId,
    };
    const created = await createMeal(draft);

    recordAction({
      type: "add",
      mealId: created.id,
      snapshot: toMealSnapshot(draft),
      summary: `Duplicated ${content.name} in Meal Bank`,
    });

    await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
  };

  const deleteBankMeal = async (meal: BankMeal) => {
    if (writesLocked) return;
    const content = pickMealContentFields(meal);
    let photo: { photoDataUrl: string | null; photoFileName: string | null };
    try {
      photo = await captureMealPhoto(meal);
    } catch {
      toast({ title: "Unable to remove meal", description: "The meal photo could not be saved for undo.", variant: "error" });
      return;
    }
    const draft = {
      name: content.name,
      date: null,
      mealType: MEAL_BANK_TYPE,
      mealTypeDefinitionId: null,
      mealSubTypeDefinitionId: content.mealSubTypeDefinitionId,
      sortOrder: meal.sortOrder,
      notes: meal.notes || null,
      ingredients: [...content.ingredients],
      description: meal.description || null,
      cuisine: content.cuisine,
      instructions: [...content.instructions],
      servings: content.servings,
      prepTime: content.prepTime,
      cookTime: content.cookTime,
      servingsOverride: content.servingsOverride,
      recipeId: content.recipeId,
    };
    const mealToRestore: BankMealRestoreSnapshot = {
      ...draft,
      mealType: MEAL_BANK_TYPE,
      sortOrder: meal.sortOrder,
      ...photo,
    };

    try {
      await deleteMealById(meal.id);
    } catch {
      toast({
        title: "Unable to remove meal",
        description: "Please try again.",
        variant: "error",
      });
      return;
    }

    const action = recordAction({
      type: "delete",
      mealId: meal.id,
      snapshot: mealToRestore,
      summary: `Deleted ${meal.name} from Meal Bank`,
    });
    const dismissDeleteToast = toast({
      title: `Deleted ${meal.name} from Meal Bank`,
      description: "The meal was removed from your Meal Bank.",
      duration: 30_000,
      action: {
        label: "Undo",
        onClick: async () => {
          try {
            if (!(await restoreDelete(action as Extract<MealUndoAction, { type: "delete" }>, () => createMealFromSnapshot(mealToRestore)))) return;
            await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
            toast({ title: `Restored ${meal.name} to Meal Bank`, duration: 5_000 });
          } catch {
            toast({
              title: "Unable to restore meal",
              description: "Please try adding the meal again.",
              variant: "error",
            });
          }
        },
      },
    });
    (action as Extract<MealUndoAction, { type: "delete" }>).onRestored = dismissDeleteToast;
  };

  const onCreateMealRun = async (meal: EditableMeal, dates: Date[]) => {
    if (writesLocked) return;
    const result = await createMealBatch({ meals: buildRunItems(meal, dates) });
    const snapshots = snapshotsFromMeals(result.meals);
    recordAction({
      type: "batch-add",
      mealIds: result.meals.map((entry) => entry.id),
      snapshots,
      runId: result.runId,
      summary: `Repeated ${meal.name.trim()} (${result.meals.length} meals)`,
    });
    await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
  };

  const onDeleteMealRun = async (meal: EditableMeal, scope: RunDeleteScope) => {
    if (writesLocked || !meal.id || !meal.recurrenceRunId) return;
    const runId = meal.recurrenceRunId;
    const result = await removeRunMeals(runId, meal.id, scope);
    if (!result.deleted) {
      toast({ title: "No other meals in this run." });
      return;
    }
    // Server refs cover meals outside the fetched event range; the visible index is only a fallback.
    const snapshots = withEventDishRefs(
      result.meals.map((entry) => entry.id),
      snapshotsFromMeals(result.meals).map((snap, i) => withEventLink(result.meals[i].id, snap)),
      result.eventDishes,
    );
    const label = `Removed ${result.deleted} ${result.deleted === 1 ? "meal" : "meals"} from this run`;
    const action = recordAction({
      type: "batch-delete",
      mealIds: result.ids,
      snapshots,
      runId,
      summary: label,
    });
    await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
    toast({
      title: label,
      duration: 30_000,
      action: { label: "Undo", onClick: async () => {
        try {
          if (!(await restoreBatchDelete(action as Extract<MealUndoAction, { type: "batch-delete" }>))) return;
          await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
          toast({ title: "Restored removed meals", duration: 5_000 });
        } catch {
          toast({ title: "Unable to restore meals", description: "Please try again.", variant: "error" });
        }
      } },
    });
  };

  const onSaveMeal = async (updatedMeal: EditableMeal) => {
    if (writesLocked) return;
    const normalizedDate = normalizeMealDate(updatedMeal.date);
    const photoMutationFields = {
      photoDataUrl: updatedMeal.photoDataUrl,
      photoFileName:
        updatedMeal.photoDataUrl === undefined
          ? undefined
          : (updatedMeal.photoFileName ?? null),
    };
    const content = pickMealContentFields(updatedMeal);
    const draft = {
      name: content.name,
      date: normalizedDate.toISOString(),
      mealType: fromCalendarMealType(updatedMeal.type),
      mealTypeDefinitionId:
        updatedMeal.mealTypeDefinitionId ??
        findMealTypeDefinition(updatedMeal.type, normalizedDate)?.id ??
        null,
      mealSubTypeDefinitionId: content.mealSubTypeDefinitionId,
      notes: updatedMeal.notes,
      ingredients: content.ingredients,
      description: updatedMeal.description || null,
      cuisine: content.cuisine,
      instructions: content.instructions,
      servings: content.servings,
      prepTime: content.prepTime,
      cookTime: content.cookTime,
      servingsOverride: content.servingsOverride,
      recipeId: content.recipeId,
    };

    if (updatedMeal.id) {
      await fetchJson<{ data: CalendarMeal }>(`/api/meals/${updatedMeal.id}`, {
        method: "PATCH",
        body: JSON.stringify({ ...draft, ...photoMutationFields }),
      });
    } else {
      const response = await fetchJson<{ data: CalendarMeal }>("/api/meals", {
        method: "POST",
        body: JSON.stringify({ ...draft, ...photoMutationFields }),
      });
      const { mealTypeDefinitionId: _mealTypeDefinitionId, ...snapshotDraft } =
        draft;
      recordAction({
        type: "add",
        mealId: response.data.id,
        snapshot: toMealSnapshot({
          ...snapshotDraft,
          sortOrder: response.data.sortOrder,
          notes: draft.notes || null,
        }),
        summary: `Added ${draft.name}`,
      });
    }

    await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
  };

  const onMoveMeal = async (
    meal: EditableMeal,
    targetDate: Date,
    targetType: CalendarMealType,
    options: { record?: boolean } = {}
  ) => {
    if (writesLocked) return null;
    if (!meal.id) {
      return null;
    }

    const normalizedTargetDate = normalizeMealDate(targetDate);
    const sameSlot = isSameSlot(
      meal.date,
      meal.type,
      normalizedTargetDate,
      targetType
    );

    if (sameSlot) {
      return null;
    }

    const targetDefinition = findMealTypeDefinition(
      targetType,
      normalizedTargetDate
    );

    const previousMeals = updateMealsCache((current) => {
      const sortOrder = getNextSlotSortOrder(
        current,
        normalizedTargetDate,
        targetType
      );
      return current.map((currentMeal) =>
        currentMeal.id === meal.id
          ? {
              ...currentMeal,
              date: normalizedTargetDate,
              type: targetType,
              sortOrder,
              mealTypeDefinitionId: targetDefinition?.id ?? null,
              mealTypeDefinition: targetDefinition,
            }
          : currentMeal
      );
    });

    try {
      const updated = await patchMeal(meal.id, {
        date: normalizedTargetDate,
        type: targetType,
      });
      const action = {
        type: "move",
        mealId: meal.id,
        fromDate: normalizeMealDate(meal.date).toISOString(),
        fromType: fromCalendarMealType(meal.type),
        fromMealTypeDefinitionId: meal.mealTypeDefinitionId,
        fromSortOrder: meal.sortOrder,
        toDate: normalizedTargetDate.toISOString(),
        toType: fromCalendarMealType(targetType),
        toMealTypeDefinitionId: targetDefinition?.id ?? null,
        ...(typeof updated?.sortOrder === "number"
          ? { toSortOrder: updated.sortOrder }
          : {}),
        summary: `Moved ${meal.name}`,
      } as const;
      if (options.record === false) {
        return action;
      }
      recordAction(action);
      return null;
    } catch (error) {
      queryClient.setQueryData(mealsQueryKey, previousMeals);
      throw error;
    } finally {
      await queryClient.invalidateQueries({
        queryKey: ["meals"],
        exact: false,
      });
    }
  };

  // Despite the name: for two meals in the SAME slot this reorders (drops the dragged meal before/after the target); for meals in DIFFERENT slots it exchanges their slots.
  const onSwapMeals = async (
    draggedMeal: EditableMeal,
    targetMeal: EditableMeal,
    insertAfter: boolean
  ) => {
    if (writesLocked) return;
    if (!draggedMeal.id || !targetMeal.id || draggedMeal.id === targetMeal.id) {
      return;
    }

    const draggedSourceDate = normalizeMealDate(draggedMeal.date);
    const targetSourceDate = normalizeMealDate(targetMeal.date);
    const sameSlot = isSameSlot(
      draggedSourceDate,
      draggedMeal.type,
      targetSourceDate,
      targetMeal.type
    );

    if (sameSlot) {
      const slotMeals = getOrderedSlotMeals(meals, draggedSourceDate, draggedMeal.type);
      const orderedIds = slotMeals
        .map((meal) => meal.id)
        .filter((mealId): mealId is string => Boolean(mealId));
      const draggedIndex = orderedIds.indexOf(draggedMeal.id);
      const targetIndex = orderedIds.indexOf(targetMeal.id);

      if (draggedIndex < 0 || targetIndex < 0) {
        return;
      }

      const nextOrderedIds = insertMealIdRelative(
        orderedIds,
        draggedMeal.id,
        targetMeal.id,
        insertAfter
      );

      if (!nextOrderedIds) {
        return;
      }

      await reorderMealsInSlot(
        draggedSourceDate,
        draggedMeal.type,
        nextOrderedIds,
        `Reordered ${draggedMeal.name}`
      );
      return;
    }

    const previousMeals = updateMealsCache((current) =>
      current.map((currentMeal) => {
        if (currentMeal.id === draggedMeal.id) {
          const nextDefinition = findMealTypeDefinition(
            targetMeal.type,
            targetSourceDate
          );
          return {
            ...currentMeal,
            date: targetSourceDate,
            type: targetMeal.type,
            sortOrder: targetMeal.sortOrder,
            mealTypeDefinitionId: nextDefinition?.id ?? null,
            mealTypeDefinition: nextDefinition,
          };
        }

        if (currentMeal.id === targetMeal.id) {
          const nextDefinition = findMealTypeDefinition(
            draggedMeal.type,
            draggedSourceDate
          );
          return {
            ...currentMeal,
            date: draggedSourceDate,
            type: draggedMeal.type,
            sortOrder: draggedMeal.sortOrder,
            mealTypeDefinitionId: nextDefinition?.id ?? null,
            mealTypeDefinition: nextDefinition,
          };
        }

        return currentMeal;
      })
    );

    try {
      await Promise.all([
        patchMeal(draggedMeal.id, {
          date: targetSourceDate,
          type: targetMeal.type,
          sortOrder: targetMeal.sortOrder,
        }),
        patchMeal(targetMeal.id, {
          date: draggedSourceDate,
          type: draggedMeal.type,
          sortOrder: draggedMeal.sortOrder,
        }),
      ]);
      recordAction({
        type: "swap",
        meal1Id: draggedMeal.id,
        meal1Date: draggedSourceDate.toISOString(),
        meal1Type: fromCalendarMealType(draggedMeal.type),
        meal1MealTypeDefinitionId: draggedMeal.mealTypeDefinitionId,
        meal1SortOrder: draggedMeal.sortOrder,
        meal2Id: targetMeal.id,
        meal2Date: targetSourceDate.toISOString(),
        meal2Type: fromCalendarMealType(targetMeal.type),
        meal2MealTypeDefinitionId: targetMeal.mealTypeDefinitionId,
        meal2SortOrder: targetMeal.sortOrder,
        summary: `Swapped ${draggedMeal.name} and ${targetMeal.name}`,
      });
    } catch (error) {
      queryClient.setQueryData(mealsQueryKey, previousMeals);
      throw error;
    } finally {
      await queryClient.invalidateQueries({
        queryKey: ["meals"],
        exact: false,
      });
    }
  };

  const applySlotAction = async (
    action: "move" | "swap",
    sourceSlot: { date: Date; type: CalendarMealType },
    targetSlot: { date: Date; type: CalendarMealType }
  ) => {
    if (writesLocked) return;
    if (
      isSameSlot(
        sourceSlot.date,
        sourceSlot.type,
        targetSlot.date,
        targetSlot.type
      )
    ) {
      return;
    }

    const result = await applySlotBatchAction({
      action,
      source: {
        date: normalizeMealDate(sourceSlot.date).toISOString(),
        mealType: fromCalendarMealType(sourceSlot.type),
        mealTypeDefinitionId:
          findMealTypeDefinition(sourceSlot.type, sourceSlot.date)?.id ?? null,
      },
      target: {
        date: normalizeMealDate(targetSlot.date).toISOString(),
        mealType: fromCalendarMealType(targetSlot.type),
        mealTypeDefinitionId:
          findMealTypeDefinition(targetSlot.type, targetSlot.date)?.id ?? null,
      },
    });

    if (result.affectedBefore.length > 0) {
      recordAction({
        type: "slot-batch",
        before: result.affectedBefore,
        after: result.affectedAfter,
        summary:
          action === "move"
            ? `Moved ${result.movedCount} meal${result.movedCount === 1 ? "" : "s"}`
            : "Swapped slots",
      });
    }

    await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
  };

  const insertMealIntoTargetSlot = async (
    draggedMeal: EditableMeal,
    targetMeal: EditableMeal,
    insertAfter: boolean
  ) => {
    if (writesLocked) return;
    if (!draggedMeal.id || !targetMeal.id) {
      return;
    }

    const targetSlotDate = normalizeMealDate(targetMeal.date);
    const targetSlotType = targetMeal.type;

    const moveAction = await onMoveMeal(draggedMeal, targetSlotDate, targetSlotType, {
      record: false,
    });

    const latestMeals =
      queryClient.getQueryData<EditableMeal[]>(mealsQueryKey) ?? meals;
    const slotMeals = getOrderedSlotMeals(latestMeals, targetSlotDate, targetSlotType);
    const orderedIds = slotMeals
      .map((meal) => meal.id)
      .filter((mealId): mealId is string => Boolean(mealId));

    const nextOrderedIds = insertMealIdRelative(
      orderedIds,
      draggedMeal.id,
      targetMeal.id,
      insertAfter
    );

    if (!nextOrderedIds) {
      if (moveAction) {
        recordAction(moveAction);
      }
      return;
    }

    let reorderAction;
    try {
      reorderAction = await reorderMealsInSlot(
        targetSlotDate,
        targetSlotType,
        nextOrderedIds,
        `Inserted ${draggedMeal.name}`,
        { record: false }
      );
    } catch (error) {
      if (moveAction) {
        recordAction(moveAction);
      }
      throw error;
    }

    if (moveAction && reorderAction) {
      recordAction({
        type: "composite",
        actions: [moveAction, reorderAction],
        summary: `Inserted ${draggedMeal.name}`,
      });
    } else if (moveAction) {
      recordAction(moveAction);
    } else if (reorderAction) {
      recordAction(reorderAction);
    }
  };

  const dropBankMeal = async (
    payload: Extract<MealPlanDragPayload, { kind: "bank-meal" }>,
    target: MealPlanDropTarget
  ) => {
    if (writesLocked) return;
    const draggedMeal = bankMeals.find((meal) => meal.id === payload.mealId);
    if (!draggedMeal) {
      return;
    }

    const targetSlot = resolveDropTargetSlot(target, meals);
    if (!targetSlot) {
      return;
    }

    await scheduleBankMeal(draggedMeal, targetSlot.date, targetSlot.type);
  };

  const resolveDraggedMeal = (mealId: string, retained?: EditableMeal) =>
    retained ?? draggedMealRef.current ?? meals.find((meal) => meal.id === mealId);

  const resolveSlotDrop = (
    payload: Extract<MealPlanDragPayload, { kind: "slot" }>,
    target: MealPlanDropTarget
  ) => {
    const sourceSlot = {
      date: normalizeMealDate(new Date(payload.slotDate)),
      type: payload.slotType,
    };
    const targetSlot = resolveDropTargetSlot(target, meals);

    return targetSlot ? { sourceSlot, targetSlot } : null;
  };

  const applyDropIntentAction = async (
    payload: MealPlanDragPayload,
    target: MealPlanDropTarget,
    action: DropIntentAction,
    retainedDraggedMeal?: EditableMeal
  ) => {
    if (writesLocked) return;
    if (payload.kind === "bank-meal") {
      await dropBankMeal(payload, target);
      return;
    }

    if (payload.kind === "meal") {
      const draggedMeal = resolveDraggedMeal(payload.mealId, retainedDraggedMeal);
      if (!draggedMeal) {
        return;
      }

      if (target.kind === "slot") {
        const targetDate = normalizeMealDate(new Date(target.slotDate));
        await onMoveMeal(draggedMeal, targetDate, target.slotType);
        return;
      }

      const targetMeal = meals.find((meal) => meal.id === target.mealId);
      if (!targetMeal) {
        return;
      }

      if (action === "swap") {
        await onSwapMeals(draggedMeal, targetMeal, target.insertAfter);
        return;
      }

      await insertMealIntoTargetSlot(draggedMeal, targetMeal, target.insertAfter);
      return;
    }

    const slotDrop = resolveSlotDrop(payload, target);
    if (!slotDrop) {
      return;
    }

    await applySlotAction(
      action === "swap" ? "swap" : "move",
      slotDrop.sourceSlot,
      slotDrop.targetSlot
    );
  };

  const onDropPayload = async (
    payload: MealPlanDragPayload,
    target: MealPlanDropTarget,
    anchor: MealPlanDropAnchor
  ) => {
    if (writesLocked) return;
    if (payload.kind === "bank-meal") {
      await dropBankMeal(payload, target);
      return;
    }

    if (payload.kind === "meal") {
      const draggedMeal = resolveDraggedMeal(payload.mealId);
      if (!draggedMeal) {
        return;
      }

      if (target.kind === "slot") {
        const targetDate = normalizeMealDate(new Date(target.slotDate));

        if (isSameSlot(draggedMeal.date, draggedMeal.type, targetDate, target.slotType)) {
          return;
        }

        await onMoveMeal(draggedMeal, targetDate, target.slotType);
        return;
      }

      const targetMeal = meals.find((meal) => meal.id === target.mealId);
      if (!targetMeal) {
        return;
      }

      const sameSlot = isSameSlot(
        draggedMeal.date,
        draggedMeal.type,
        targetMeal.date,
        targetMeal.type
      );

      if (sameSlot) {
        await onSwapMeals(draggedMeal, targetMeal, target.insertAfter);
        return;
      }

      setPendingDropIntent({ payload, target, anchor, draggedMeal });
      return;
    }

    const slotDrop = resolveSlotDrop(payload, target);
    if (!slotDrop) {
      return;
    }

    if (
      isSameSlot(
        slotDrop.sourceSlot.date,
        slotDrop.sourceSlot.type,
        slotDrop.targetSlot.date,
        slotDrop.targetSlot.type
      )
    ) {
      return;
    }

    const targetSlotMeals = getOrderedSlotMeals(
      meals,
      slotDrop.targetSlot.date,
      slotDrop.targetSlot.type
    );

    if (targetSlotMeals.length === 0) {
      await applySlotAction("move", slotDrop.sourceSlot, slotDrop.targetSlot);
      return;
    }

    setPendingDropIntent({ payload, target, anchor });
  };

  const onApplyPendingDropIntent = async (action: DropIntentAction) => {
    if (writesLocked) return;
    const nextIntent = pendingDropIntent;

    if (!nextIntent || isApplyingPendingDrop) {
      return;
    }

    setIsApplyingPendingDrop(true);

    try {
      await applyDropIntentAction(
        nextIntent.payload,
        nextIntent.target,
        action,
        nextIntent.draggedMeal
      );
      setPendingDropIntent(null);
    } finally {
      setIsApplyingPendingDrop(false);
    }
  };

  const deleteMealById = async (mealId: string) => {
    if (writesLocked) return;
    await fetchJson<{ data: { id: string } }>(`/api/meals/${mealId}`, {
      method: "DELETE",
    });

    await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
  };

  const createMealFromSnapshot = async (
    snapshot: DeletedMealSnapshot | BankMealRestoreSnapshot
  ) => {
    if (writesLocked) return "";
    const isBankMeal = snapshot.date === null;
    const content = pickMealContentFields(snapshot);
    const draft = {
      name: snapshot.name,
      date: isBankMeal ? null : normalizeMealDate(snapshot.date).toISOString(),
      mealType: isBankMeal
        ? snapshot.mealType
        : fromCalendarMealType(snapshot.type),
      // The server assigns the next bank position based on its current contents.
      sortOrder: isBankMeal ? undefined : snapshot.sortOrder,
      mealTypeDefinitionId: snapshot.mealTypeDefinitionId,
      mealSubTypeDefinitionId: content.mealSubTypeDefinitionId,
      recurrenceRunId: snapshot.recurrenceRunId ?? null,
      notes: snapshot.notes ? snapshot.notes : null,
      ingredients: content.ingredients,
      description: snapshot.description || null,
      cuisine: content.cuisine,
      instructions: content.instructions,
      servings: content.servings,
      prepTime: content.prepTime,
      cookTime: content.cookTime,
      servingsOverride: content.servingsOverride,
      recipeId: content.recipeId,
      photoDataUrl: snapshot.photoDataUrl,
      photoFileName: snapshot.photoFileName,
    };
    const response = await fetchJson<{ data: CalendarMeal }>("/api/meals", {
      method: "POST",
      body: JSON.stringify(draft),
    });

    return response.data.id;
  };

  const showUndoDeleteToast = (snapshot: DeletedMealSnapshot, action: Extract<MealUndoAction, { type: "delete" }>) => {
    const dismissDeleteToast = toast({
      title: `Deleted ${snapshot.name}`,
      description: "The meal was removed from your plan.",
      duration: 30_000,
      action: {
        label: "Undo",
        onClick: async () => {
          try {
            if (!(await restoreDelete(action, () => createMealFromSnapshot(snapshot)))) return;
            await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
            toast({ title: `Restored ${snapshot.name}`, duration: 5_000 });
          } catch {
            toast({ title: "Unable to restore meal", description: "Please try adding the meal again.", variant: "error" });
          }
        },
      },
    });
    action.onRestored = dismissDeleteToast;
  };

  const onDeleteMeal = async (mealId: string) => {
    if (writesLocked) return;
    const mealToDelete = meals.find((entry) => entry.id === mealId);
    let photo: { photoDataUrl: string | null; photoFileName: string | null } = { photoDataUrl: null, photoFileName: null };
    if (mealToDelete) {
      try {
        photo = await captureMealPhoto(mealToDelete);
      } catch {
        toast({ title: "Unable to remove meal", description: "The meal photo could not be saved for undo.", variant: "error" });
        return;
      }
    }
    await deleteMealById(mealId);

    if (mealToDelete) {
      const content = pickMealContentFields(mealToDelete);
      const draft = {
        name: content.name,
        date: normalizeMealDate(mealToDelete.date).toISOString(),
        mealType: fromCalendarMealType(mealToDelete.type),
        sortOrder: mealToDelete.sortOrder,
        notes: mealToDelete.notes || null,
        ingredients: [...content.ingredients],
        description: mealToDelete.description || null,
        cuisine: content.cuisine,
        instructions: [...content.instructions],
        servings: content.servings,
        prepTime: content.prepTime,
        cookTime: content.cookTime,
        servingsOverride: content.servingsOverride,
        recipeId: content.recipeId,
      };
      const action = recordAction({
        type: "delete",
        mealId,
        snapshot: withEventLink(mealId, { ...toMealSnapshot(draft), ...photo }),
        summary: `Deleted ${content.name}`,
      });
      showUndoDeleteToast({ ...toDeletedMealSnapshot(mealToDelete), ...photo }, action as Extract<MealUndoAction, { type: "delete" }>);
    }
  };

  const onTrashDropMeal = (mealId: string) => {
    if (writesLocked) return;
    const meal = meals.find((entry) => entry.id === mealId);
    if (!meal) {
      return;
    }

    setTrashDeleteError(undefined);
    setTrashPendingMeal(meal);
    setIsDraggingMeal(false);
  };

  const onConfirmTrashDelete = async (scope: DeleteScope = "this") => {
    if (writesLocked) return;
    if (!trashPendingMeal?.id) {
      return;
    }

    if (scope !== "this") {
      setIsTrashDeleting(true);
      setTrashDeleteError(undefined);
      try {
        await onDeleteMealRun(trashPendingMeal, scope);
        setTrashPendingMeal(null);
      } catch (error) {
        setTrashDeleteError(error instanceof Error ? error.message : "Unable to delete meals. Please try again.");
      } finally {
        setIsTrashDeleting(false);
      }
      return;
    }

    setIsTrashDeleting(true);
    setTrashDeleteError(undefined);

    let snapshot: DeletedMealSnapshot;
    try {
      snapshot = { ...toDeletedMealSnapshot(trashPendingMeal), ...(await captureMealPhoto(trashPendingMeal)) };
    } catch {
      setTrashDeleteError("The meal photo could not be saved for undo.");
      setIsTrashDeleting(false);
      return;
    }

    try {
      await deleteMealById(trashPendingMeal.id);
      const content = pickMealContentFields(snapshot);
      const draft = {
        name: content.name,
        date: normalizeMealDate(snapshot.date).toISOString(),
        mealType: fromCalendarMealType(snapshot.type),
        sortOrder: snapshot.sortOrder,
        notes: snapshot.notes || null,
        ingredients: [...content.ingredients],
        description: snapshot.description || null,
        cuisine: content.cuisine,
        instructions: [...content.instructions],
        servings: content.servings,
        prepTime: content.prepTime,
        cookTime: content.cookTime,
        servingsOverride: content.servingsOverride,
        recipeId: content.recipeId,
      };
      const action = recordAction({
        type: "delete",
        mealId: trashPendingMeal.id,
        snapshot: withEventLink(trashPendingMeal.id, {
          ...toMealSnapshot(draft),
          photoDataUrl: snapshot.photoDataUrl,
          photoFileName: snapshot.photoFileName,
        }),
        summary: `Deleted ${snapshot.name}`,
      });
      setTrashPendingMeal(null);
      showUndoDeleteToast(snapshot, action as Extract<MealUndoAction, { type: "delete" }>);
    } catch (error) {
      setTrashDeleteError(
        error instanceof Error
          ? error.message
          : "Unable to delete meal. Please try again."
      );
    } finally {
      setIsTrashDeleting(false);
    }
  };

  const handleSaveAsRecipe = async (meal: EditableMeal) => {
    if (writesLocked) return;
    setSaveAsRecipeConflict(null);
    setSaveAsRecipeMeal(meal);
    setEditMeal(null);
  };

  const handleSaveRecipeConflict = (conflict: RecipeConflict) => {
    if (writesLocked) return;
    setSaveAsRecipeConflict(conflict);
    toast({
      title: "Recipe name already exists",
      description:
        conflict.code === "RECIPE_DUPLICATE_SOURCE_URL"
          ? "This source URL is already in your Recipe Book. Link the existing recipe or rename the draft."
          : `"${conflict.existing.title}" already exists. Rename the draft or link the existing recipe.`,
      duration: 6000,
    });
  };

  const closeSaveAsRecipeFlow = () => {
    setIsLinkingExistingRecipe(false);
    setSaveAsRecipeConflict(null);
    setSaveAsRecipeMeal(null);
  };

  const openSlotManager = (slotDate: Date, slotType: CalendarMealType) => {
    setSlotManagerState({
      date: normalizeMealDate(slotDate),
      type: slotType,
    });
  };

  const closeSlotManager = (didMutate: boolean) => {
    setSlotManagerState(null);

    if (didMutate) {
      void queryClient.invalidateQueries({
        queryKey: ["meals"],
        exact: false,
      });
    }
  };

  const slotManagerMeals = slotManagerState
    ? getOrderedSlotMeals(meals, slotManagerState.date, slotManagerState.type)
    : [];
  const slotManagerMealTypeDefinition = slotManagerState
    ? findMealTypeDefinition(slotManagerState.type, slotManagerState.date)
    : null;

  const handleSaveRecipeFromMeal = async (input: CreateRecipeInput) => {
    if (writesLocked) return;
    if (!saveAsRecipeMeal) return;
    const mealToLink = saveAsRecipeMeal;
    const recipe = await createRecipeMutation.mutateAsync(input);

    if (mealToLink.id) {
      try {
        await fetchJson<{ data: CalendarMeal }>(
          `/api/meals/${mealToLink.id}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              recipeId: recipe.id,
              cuisine: recipe.cuisine,
            }),
          }
        );
        await queryClient.invalidateQueries({
          queryKey: ["meals"],
          exact: false,
        });
      } catch (error) {
        closeSaveAsRecipeFlow();
        console.error("[meal-plan] Recipe saved but meal linking failed", error);
        toast({
          title: `Saved "${recipe.title}" to Recipe Book`,
          description:
            "The recipe was saved, but we could not link this meal right now. Open the meal and use Link Recipe to reconnect.",
          duration: 6500,
        });
        return;
      }
    }

    closeSaveAsRecipeFlow();
    toast({
      title: `Saved "${recipe.title}" to Recipe Book`,
      description: mealToLink.id
        ? "This meal is now linked to the recipe."
        : undefined,
      duration: 5000,
    });
  };

  const handleLinkExistingRecipe = async () => {
    if (writesLocked) return;
    if (!saveAsRecipeMeal?.id || !saveAsRecipeConflict || isLinkingExistingRecipe) {
      return;
    }

    setIsLinkingExistingRecipe(true);

    try {
      await fetchJson<{ data: CalendarMeal }>(
        `/api/meals/${saveAsRecipeMeal.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            recipeId: saveAsRecipeConflict.existing.id,
            cuisine: saveAsRecipeConflict.existing.cuisine ?? null,
          }),
        }
      );
      await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });

      const existingTitle = saveAsRecipeConflict.existing.title;
      closeSaveAsRecipeFlow();
      toast({
        title: `Linked to "${existingTitle}"`,
        description: "This meal now points to the existing recipe.",
        duration: 5000,
      });
    } catch (error) {
      console.error("[meal-plan] Failed to link existing recipe", error);
      toast({
        title: "Could not link the existing recipe.",
        description: "Please try again in a moment.",
        variant: "error",
      });
    } finally {
      setIsLinkingExistingRecipe(false);
    }
  };

  const handleUnlinkRecipe = async (meal: EditableMeal) => {
    if (writesLocked) return;
    if (!meal.id || !meal.linkedRecipe) return;

    try {
      await fetchJson<{ data: CalendarMeal }>(`/api/meals/${meal.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          recipeId: null,
          description: meal.linkedRecipe.description || null,
          cuisine: meal.linkedRecipe.cuisine,
          instructions: meal.linkedRecipe.instructions,
          ingredients: meal.linkedRecipe.ingredients,
          servings: meal.servingsOverride ?? meal.linkedRecipe.servings,
          prepTime: meal.linkedRecipe.prepTime,
          cookTime: meal.linkedRecipe.cookTime,
          servingsOverride: null,
        }),
      });

      await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
      setEditMeal(null);
      toast({
        title: "Recipe unlinked",
        description: "This meal is now standalone and can be linked again at any time.",
        duration: 5000,
      });
    } catch (error) {
      toast({
        title: "Could not unlink recipe",
        description:
          error instanceof Error
            ? error.message
            : "Please try again in a moment.",
        variant: "error",
      });
    }
  };
  const handleViewLinkedRecipe = (recipeId: string) => {
    setEditMeal(null);
    navigate(`/recipes/${recipeId}`);
  };

  // FUTURE(repeat-for-duration): repeating a meal for N days would call createMeal once per date; it must record ONE undo step (use a composite action in use-meal-undo-redo.ts) and invalidate ["meals"] once.
  // FUTURE(recurring-meals): occurrences created from a rule must not be duplicated by this handler as independent series.
  const handleDuplicateMeal = async ({
    date,
    mealType,
    mealTypeDefinitionId,
  }: {
    date: Date;
    mealType: string;
    mealTypeDefinitionId: string | null;
  }) => {
    if (writesLocked) return;
    if (!duplicateMeal) {
      return;
    }

    setIsDuplicatingMeal(true);
    setDuplicateMealError(null);

    try {
      const content = pickMealContentFields(duplicateMeal);
      const draft = {
        name: content.name,
        date: date.toISOString(),
        mealType,
        mealTypeDefinitionId,
        mealSubTypeDefinitionId: content.mealSubTypeDefinitionId,
        notes: duplicateMeal.notes || null,
        ingredients: content.ingredients,
        description: duplicateMeal.description,
        cuisine: content.cuisine,
        instructions: content.instructions,
        servings: content.servings,
        prepTime: content.prepTime,
        cookTime: content.cookTime,
        servingsOverride: content.servingsOverride,
        recipeId: content.recipeId,
      };
      const created = await createMeal(draft);
      const { mealTypeDefinitionId: _mealTypeDefinitionId, ...snapshotDraft } =
        draft;

      recordAction({
        type: "add",
        mealId: created.id,
        snapshot: toMealSnapshot(snapshotDraft),
        summary: `Duplicated ${content.name}`,
      });

      setDuplicateMeal(null);
      await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
    } catch (error) {
      setDuplicateMealError(
        error instanceof Error ? error.message : "Unable to duplicate meal"
      );
    } finally {
      setIsDuplicatingMeal(false);
    }
  };

  const handleDuplicateMealRepeat = async (
    target: { date: Date; mealType: string; mealTypeDefinitionId: string | null },
    dates: Date[]
  ) => {
    if (writesLocked || !duplicateMeal) return;
    setIsDuplicatingMeal(true);
    setDuplicateMealError(null);
    try {
      const meals = buildRunItems(duplicateMeal, dates).map((item) => ({
        ...item,
        mealType: target.mealType,
        mealTypeDefinitionId: target.mealTypeDefinitionId,
      }));
      const result = await createMealBatch({ meals, tagMealId: duplicateMeal.id });
      recordAction({
        type: "batch-add",
        mealIds: result.meals.map((entry) => entry.id),
        snapshots: snapshotsFromMeals(result.meals),
        runId: result.runId,
        untagMealId: result.sourceTagChanged ? duplicateMeal.id : null,
        summary: `Repeated ${duplicateMeal.name.trim()} (${result.meals.length} copies)`,
      });
      setDuplicateMeal(null);
      await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
    } catch (error) {
      setDuplicateMealError(error instanceof Error ? error.message : "Unable to repeat meal");
    } finally {
      setIsDuplicatingMeal(false);
    }
  };

  const bankEditProxy = bankEditMeal ? toEditableBankMeal(bankEditMeal) : null;

  const pageTitle =
    view === "day"
      ? "Daily Meal Plan"
      : view === "week"
        ? "Weekly Meal Plan"
        : "Monthly Meal Plan";
  const pageDateLabel =
    view === "day"
      ? date.toLocaleDateString("default", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        })
      : view === "week"
        ? "Plan and review your meals week by week."
        : `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;

  const openEditMeal = (
    meal: EditableMeal,
    context: "global" | "calendar-slot" = "global"
  ) => {
    setEditMealContext(context);
    setEditMeal(meal);
  };

  return (
    <div className={styles.calendarPage}>
      <PageHeader
        actions={
          <div className={styles.pageHeaderRight}>
          <button
            className={styles.btnAddMeal}
            disabled={writesLocked}
            onClick={() => openEditMeal(createEmptyMeal(new Date(date), ""))}
            type="button"
          >
            <Plus aria-hidden="true" size={18} weight="regular" />
            <span>Add Meal</span>
          </button>
          <button
            className={styles.btnToday}
            onClick={() => setIsMenuExportOpen(true)}
            type="button"
          >
            Print / Export
          </button>
          <button
            className={styles.btnToday}
            onClick={() => setDate(new Date())}
            type="button"
          >
            Today
          </button>
          <div className={styles.headerViewControls}>
            <div className={styles.viewToggle}>
              {(["day", "week", "month"] as const).map((option) => (
                <button
                  className={`${styles.viewBtn} ${view === option ? styles.viewBtnActive : ""}`}
                  key={option}
                  onClick={() => switchView(option)}
                  type="button"
                >
                  {option.charAt(0).toUpperCase() + option.slice(1)}
                </button>
              ))}
            </div>
            <div className={styles.undoRedoToggle}>
              <button
                aria-label="Undo last meal plan action"
                className={styles.undoRedoBtn}
                disabled={!canUndo || writesLocked}
                onClick={() => {
                  void undo();
                }}
                title="Undo (Ctrl/Cmd+Z)"
                type="button"
              >
                Undo
              </button>
              <button
                aria-label="Redo last meal plan action"
                className={styles.undoRedoBtn}
                disabled={!canRedo || writesLocked}
                onClick={() => {
                  void redo();
                }}
                title="Redo (Ctrl/Cmd+Y or Shift+Ctrl/Cmd+Z)"
                type="button"
              >
                Redo
              </button>
            </div>
          </div>
          </div>
        }
        className={styles.calendarHeader}
        eyebrow="Meal Plan"
        subtitle={pageDateLabel}
        title={pageTitle}
      />

      {highlightedProfile ? (
        <div className={styles.cardFocusBar}>
          <div className={styles.cardFocusCopy}>
            <span
              className={styles.cardFocusSwatch}
              style={{ background: highlightedProfile.accentColor }}
            />
            <span className={styles.cardFocusText}>
              Focused on {highlightedProfile.name}
            </span>
          </div>
          <button
            className={styles.cardFocusClear}
            onClick={() => setHighlightedProfileId(null)}
            type="button"
          >
            Clear focus
          </button>
        </div>
      ) : null}

      <div
        className={`${styles.mealPlanWorkspace} ${
          mealBankPlacement === "left"
            ? styles.mealPlanWorkspaceLeft
            : mealBankPlacement === "bottom"
              ? styles.mealPlanWorkspaceBottom
              : styles.mealPlanWorkspaceRight
        }`}
      >
        {mealBankPlacement === "left" ? (
          <MealBankSidecar
            activeDate={date}
            collapsed={isMealBankCollapsed}
            dragDisabled={writesLocked}
            error={unscheduledMealsQuery.error}
            isCalendarMealDragging={isDraggingMeal}
            isLoading={unscheduledMealsQuery.isLoading}
            mealTypes={mealTypeDefinitions}
            meals={bankMeals}
            placement={mealBankPlacement}
            writesDisabled={writesLocked}
            onAddCustomMeal={() => {
              setBankRecipeSearchError(null);
              setBankEditMeal({
                id: "",
                name: "",
                date: null,
                type: MEAL_BANK_TYPE,
                sortOrder: (bankMeals.length + 1) * 10,
                mealTypeDefinitionId: null,
                mealTypeDefinition: null,
                mealSubTypeDefinitionId: null,
                mealSubTypeDefinition: null,
                notes: "",
                ingredients: [],
                description: "",
                cuisine: null,
                instructions: [],
                servings: 2,
                prepTime: null,
                cookTime: null,
                servingsOverride: null,
                recipeId: null,
                linkedRecipe: null,
              });
            }}
            onAddFromRecipe={() => {
              setBankRecipeSearchError(null);
              setIsBankRecipeSearchOpen(true);
            }}
            onDelete={(meal) => {
              void deleteBankMeal(meal);
            }}
            onDuplicate={(meal) => {
              void duplicateBankMeal(meal);
            }}
            onDropMealToBank={handleDropMealToBank}
            onEdit={setBankEditMeal}
            onReorder={async (orderedIds) => {
              if (writesLocked) return;
              await reorderUnscheduledMeals(orderedIds);
              await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
            }}
            onSchedule={(meal, mealType) => scheduleBankMeal(meal, date, mealType)}
            onToggleCollapsed={setMealBankCollapsedPreference}
          />
        ) : null}
        <div className={styles.calCard}>
          {showOfflineRangeMessage ? (
            <div className="p-6 text-center text-sm text-text-muted" role="status">
              This period isn’t saved for offline use.
            </div>
          ) : null}
          {!showOfflineRangeMessage && !mealsQuery.isLoading && view === "day" ? (
            <DeferredContentErrorBoundary
              key={`day-${deferredRevision}`}
              onDismiss={() => switchView("week")}
              onRetry={retryDeferredContent}
            >
              <Suspense fallback={<DeferredContentFallback />}>
                <DayView
                  date={date}
                  meals={meals}
                  mealTypeProfiles={mealTypeProfiles}
                  highlightedProfileId={highlightedProfileId}
                  dragDisabled={writesLocked}
                  writesDisabled={writesLocked}
                  onEdit={(meal) => openEditMeal(meal)}
                  onAddMeal={(meal) => openEditMeal(meal, "calendar-slot")}
                  onOpenSlotManager={openSlotManager}
                  events={mealEvents}
                  onOpenEvent={openEventPlan}
                  onDropPayload={onDropPayload}
                  setDate={setDate}
                />
              </Suspense>
            </DeferredContentErrorBoundary>
          ) : null}
          {!showOfflineRangeMessage && view === "week" ? (
            <WeekView
              date={date}
              isDuplicateMealOpen={duplicateMeal !== null}
              meals={meals}
              mealTypeProfiles={mealTypeProfiles}
              highlightedProfileId={highlightedProfileId}
              dragDisabled={writesLocked}
              writesDisabled={writesLocked}
              onEdit={(meal) => openEditMeal(meal)}
              onAddMeal={(meal) => openEditMeal(meal, "calendar-slot")}
              onDuplicateMeal={setDuplicateMeal}
              onOpenSlotManager={openSlotManager}
              events={mealEvents}
              onOpenEvent={openEventPlan}
              onPlanEvent={(slotDate, slotType, slotMeals) =>
                setCreateEventSlot({
                  date: slotDate,
                  type: slotType,
                  meals: slotMeals.map((meal) => ({
                    id: meal.id,
                    name: meal.name,
                  })),
                })
              }
              onDropPayload={onDropPayload}
              setDate={setDate}
            />
          ) : null}
          {!showOfflineRangeMessage && !mealsQuery.isLoading && view === "month" ? (
            <DeferredContentErrorBoundary
              key={`month-${deferredRevision}`}
              onDismiss={() => switchView("week")}
              onRetry={retryDeferredContent}
            >
              <Suspense fallback={<DeferredContentFallback />}>
                <MonthView
                  date={date}
                  meals={meals}
                  mealTypeProfiles={mealTypeProfiles}
                  highlightedProfileId={highlightedProfileId}
                  writesDisabled={writesLocked}
                  onEdit={(meal) => openEditMeal(meal)}
                  onAddMeal={(meal) => openEditMeal(meal, "calendar-slot")}
                  onRequestDayView={() => switchView("day")}
                  onRequestWeekView={() => switchView("week")}
                  events={mealEvents}
                  setDate={setDate}
                />
              </Suspense>
            </DeferredContentErrorBoundary>
          ) : null}
        </div>
        {mealBankPlacement !== "left" ? (
          <MealBankSidecar
            activeDate={date}
            collapsed={isMealBankCollapsed}
            dragDisabled={writesLocked}
            error={unscheduledMealsQuery.error}
            isCalendarMealDragging={isDraggingMeal}
            isLoading={unscheduledMealsQuery.isLoading}
            mealTypes={mealTypeDefinitions}
            meals={bankMeals}
            placement={mealBankPlacement}
            writesDisabled={writesLocked}
            onAddCustomMeal={() => {
              setBankRecipeSearchError(null);
              setBankEditMeal({
                id: "",
                name: "",
                date: null,
                type: MEAL_BANK_TYPE,
                sortOrder: (bankMeals.length + 1) * 10,
                mealTypeDefinitionId: null,
                mealTypeDefinition: null,
                mealSubTypeDefinitionId: null,
                mealSubTypeDefinition: null,
                notes: "",
                ingredients: [],
                description: "",
                cuisine: null,
                instructions: [],
                servings: 2,
                prepTime: null,
                cookTime: null,
                servingsOverride: null,
                recipeId: null,
                linkedRecipe: null,
              });
            }}
            onAddFromRecipe={() => {
              setBankRecipeSearchError(null);
              setIsBankRecipeSearchOpen(true);
            }}
            onDelete={(meal) => {
              void deleteBankMeal(meal);
            }}
            onDuplicate={(meal) => {
              void duplicateBankMeal(meal);
            }}
            onDropMealToBank={handleDropMealToBank}
            onEdit={setBankEditMeal}
            onReorder={async (orderedIds) => {
              if (writesLocked) return;
              await reorderUnscheduledMeals(orderedIds);
              await queryClient.invalidateQueries({ queryKey: ["meals"], exact: false });
            }}
            onSchedule={(meal, mealType) => scheduleBankMeal(meal, date, mealType)}
            onToggleCollapsed={setMealBankCollapsedPreference}
          />
        ) : null}
      </div>

      {/* DropIntentPopover "swap" means: meal->meal exchanges the two meals' slots; slot->slot exchanges the two whole slots. "insert" means: move the dragged meal into the target slot at the drop position. */}
      <DropIntentPopover
        anchor={pendingDropIntent?.anchor ?? null}
        isApplying={isApplyingPendingDrop}
        isOpen={Boolean(pendingDropIntent)}
        writesDisabled={writesLocked}
        onCancel={() => setPendingDropIntent(null)}
        onSelect={(action) => onApplyPendingDropIntent(action)}
      />

      {openEventId ? (
        <MealEventPlanOverlay
          eventId={openEventId}
          key={openEventId}
          onClose={closeEventPlan}
          writesDisabled={writesLocked}
        />
      ) : null}
      {createEventSlot ? (
        <CreateMealEventModal
          date={createEventSlot.date}
          mealType={createEventSlot.type}
          onClose={() => setCreateEventSlot(null)}
          onCreated={(eventId) => {
            setCreateEventSlot(null);
            openEventPlan(eventId);
          }}
          slotMeals={createEventSlot.meals}
        />
      ) : null}

      <TrashDropZone visible={isDraggingMeal} writesDisabled={writesLocked} onDropMeal={onTrashDropMeal} />

      {isMenuExportOpen ? (
        <DeferredContentErrorBoundary
          key={`menu-export-${deferredRevision}`}
          onDismiss={() => setIsMenuExportOpen(false)}
          onRetry={retryDeferredContent}
        >
          <Suspense fallback={<DeferredContentFallback />}>
            <MenuPrintExportModal
              initialFrom={dateRange.from}
              initialTo={dateRange.to}
              onClose={() => setIsMenuExportOpen(false)}
            />
          </Suspense>
        </DeferredContentErrorBoundary>
      ) : null}

      <div className={styles.legendStack}>
        <div className={styles.legendSection}>
          <div className={styles.legendHeadingRow}>
            <h2 className={styles.legendTitle}>Profile accents</h2>
            <p className={styles.legendHint}>
              {highlightedProfile
                ? `Focusing ${highlightedProfile.name}. Other profile days stay visible but subdued.`
                : visibleProfiles.length > 1
                  ? "Profile accents indicate which meal type profile applies to each day in view."
                  : `All visible days use the ${currentProfileContext.profile.name} profile.`}
            </p>
          </div>
          <div className={styles.legend}>
            {visibleProfiles.map((profile) => (
              <div className={styles.legendItem} key={profile.id}>
                <span
                  className={styles.legendDot}
                  style={{ background: profile.accentColor }}
                />
                <span className={styles.legendText}>{profile.name}</span>
              </div>
            ))}
          </div>
        </div>

        {legendProfiles.map((profile) => (
          <div className={styles.legendSection} key={profile.id}>
            <div className={styles.legendHeadingRow}>
              <h2
                className={styles.legendTitle}
              >{`Meal types for ${profile.name}`}</h2>
              <p className={styles.legendHint}>
                {profile.rangeLabel ?? "Shown for the selected date range."}
              </p>
            </div>
            <div className={styles.legend}>
              {profile.mealTypes
                .filter((definition) => definition.enabled)
                .sort((left, right) => left.sortOrder - right.sortOrder)
                .map((definition) => {
                  const config = getTypeConfig(
                    definition.slug,
                    profile.mealTypes
                  );

                  return (
                    <div className={styles.legendItem} key={definition.id}>
                      <span
                        className={styles.legendDot}
                        style={{ background: config.dot }}
                      />
                      <span className={styles.legendText}>{config.label}</span>
                    </div>
                  );
                })}
            </div>
          </div>
        ))}
      </div>

      {editMeal ? (
        <DeferredContentErrorBoundary
          key={`edit-${deferredRevision}`}
          onDismiss={() => setEditMeal(null)}
          onRetry={retryDeferredContent}
        >
          <Suspense fallback={<DeferredContentFallback />}>
            <EditModal
              addContext={editMealContext}
              key={`${editMeal.id || "new"}-${editMealContext}`}
              meal={editMeal}
              mealSubTypes={mealSubTypes}
              mealTypeProfiles={mealTypeProfiles}
              readOnly={writesLocked}
              onClose={() => setEditMeal(null)}
              onDelete={onDeleteMeal}
              onSave={onSaveMeal}
              onCreateRun={onCreateMealRun}
              onDeleteRun={onDeleteMealRun}
              onSaveAsRecipe={handleSaveAsRecipe}
              onUnlinkRecipe={handleUnlinkRecipe}
              onViewLinkedRecipe={handleViewLinkedRecipe}
            />
          </Suspense>
        </DeferredContentErrorBoundary>
      ) : null}

      {bankEditProxy ? (
        <DeferredContentErrorBoundary
          key={`bank-edit-${deferredRevision}`}
          onDismiss={() => setBankEditMeal(null)}
          onRetry={retryDeferredContent}
        >
          <Suspense fallback={<DeferredContentFallback />}>
            <EditModal
              meal={bankEditProxy}
              mealSubTypes={mealSubTypes}
              mealTypeProfiles={mealTypeProfiles}
              readOnly={writesLocked}
              onClose={() => setBankEditMeal(null)}
              onDelete={async (mealId) => {
                await deleteMealById(mealId);
                setBankEditMeal(null);
              }}
              onSave={saveBankMeal}
              onSaveAsRecipe={handleSaveAsRecipe}
              onUnlinkRecipe={handleUnlinkRecipe}
              onViewLinkedRecipe={handleViewLinkedRecipe}
            />
          </Suspense>
        </DeferredContentErrorBoundary>
      ) : null}

      {duplicateMeal ? (
        <DeferredContentErrorBoundary
          key={`duplicate-${deferredRevision}`}
          onDismiss={() => setDuplicateMeal(null)}
          onRetry={retryDeferredContent}
        >
          <Suspense fallback={<DeferredContentFallback />}>
            <DuplicateMealModal
              error={duplicateMealError}
              isDuplicating={isDuplicatingMeal}
              writesDisabled={writesLocked}
              isOpen
              meal={duplicateMeal}
              mealTypeProfiles={mealTypeProfiles}
              onClose={() => {
                if (isDuplicatingMeal) {
                  return;
                }

                setDuplicateMealError(null);
                setDuplicateMeal(null);
              }}
              onDuplicate={(target) => {
                void handleDuplicateMeal(target);
              }}
              onDuplicateRepeat={(target, dates) => {
                void handleDuplicateMealRepeat(target, dates);
              }}
              referenceDate={date}
            />
          </Suspense>
        </DeferredContentErrorBoundary>
      ) : null}

      {slotManagerState ? (
        <DeferredContentErrorBoundary
          key={`slot-manager-${deferredRevision}`}
          onDismiss={() => setSlotManagerState(null)}
          onRetry={retryDeferredContent}
        >
          <Suspense fallback={<DeferredContentFallback />}>
            <SlotManagerModal
              mealTypeDefinition={slotManagerMealTypeDefinition}
              onAddMeal={() => {
                if (writesLocked) return;
                const slot = slotManagerState;
                closeSlotManager(false);
                openEditMeal(
                  createEmptyMeal(
                    new Date(slot.date),
                    slot.type,
                    findMealTypeDefinition(slot.type, slot.date)
                  ),
                  "calendar-slot"
                );
              }}
              onClose={closeSlotManager}
              onDelete={onDeleteMeal}
              onEdit={(meal) => {
                closeSlotManager(false);
                setEditMeal(meal);
              }}
              onReorder={async (orderedIds) => {
                await reorderMealsInSlot(
                  slotManagerState.date,
                  slotManagerState.type,
                  orderedIds,
                  `Reordered ${getTypeConfig(slotManagerState.type, mealTypeDefinitions).label.toLowerCase()} slot`
                );
              }}
              slotDate={slotManagerState.date}
              slotMeals={slotManagerMeals}
              slotType={slotManagerState.type}
              writesDisabled={writesLocked}
            />
          </Suspense>
        </DeferredContentErrorBoundary>
      ) : null}

      {saveAsRecipeMeal ? (
        <DeferredContentErrorBoundary
          key={`add-recipe-${deferredRevision}`}
          onDismiss={closeSaveAsRecipeFlow}
          onRetry={retryDeferredContent}
        >
          <Suspense fallback={<DeferredContentFallback />}>
            <AddRecipeModal
              open
              writesLocked={writesLocked}
              focusTitleRequestKey={recipeTitleFocusRequestKey}
              initialRecipe={mealToRecipePayload(saveAsRecipeMeal)}
              isSaving={createRecipeMutation.isPending}
              onClose={closeSaveAsRecipeFlow}
              onConflict={handleSaveRecipeConflict}
              onSave={handleSaveRecipeFromMeal}
            />
          </Suspense>
        </DeferredContentErrorBoundary>
      ) : null}

      {isBankRecipeSearchOpen ? (
        <DeferredContentErrorBoundary
          key={`recipe-search-${deferredRevision}`}
          onDismiss={() => setIsBankRecipeSearchOpen(false)}
          onRetry={retryDeferredContent}
        >
          <Suspense fallback={<DeferredContentFallback />}>
            <RecipeSearchModal
              currentMealName=""
              errorMessage={bankRecipeSearchError}
              onClose={() => {
                setIsBankRecipeSearchOpen(false);
                setBankRecipeSearchError(null);
              }}
              onSelectRecipe={async (recipe, servings, personalNote) => {
                setBankRecipeSearchError(null);
                try {
                  await addBankMealFromRecipe(recipe, servings, personalNote);
                  setIsBankRecipeSearchOpen(false);
                } catch (error) {
                  setBankRecipeSearchError(
                    error instanceof Error
                      ? error.message
                      : "Unable to add this recipe to the Meal Bank right now."
                  );
                }
              }}
              open
              writesDisabled={writesLocked}
            />
          </Suspense>
        </DeferredContentErrorBoundary>
      ) : null}

      <AlertDialog
        open={Boolean(saveAsRecipeConflict)}
        onOpenChange={(open) => {
          if (isLinkingExistingRecipe) {
            return;
          }

          if (!open) {
            setSaveAsRecipeConflict(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Recipe already exists</AlertDialogTitle>
            <AlertDialogDescription>
              {saveAsRecipeConflict?.code === "RECIPE_DUPLICATE_SOURCE_URL"
                ? `The source URL for "${saveAsRecipeConflict?.existing.title ?? "this recipe"}" is already in your Recipe Book.`
                : `A recipe named "${saveAsRecipeConflict?.existing.title ?? "this recipe"}" already exists in your Recipe Book.`}{" "}
              Duplicate recipe names are not allowed. Link this meal to the
              existing recipe, or rename the draft and try again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <button
              className={styles.btnGhost}
              disabled={isLinkingExistingRecipe}
              onClick={() => setSaveAsRecipeConflict(null)}
              type="button"
            >
              Cancel
            </button>
            <button
              className={styles.btnLinkRecipe}
              disabled={isLinkingExistingRecipe}
              onClick={() => {
                setSaveAsRecipeConflict(null);
                setRecipeTitleFocusRequestKey((current) => current + 1);
              }}
              type="button"
            >
              Continue Editing
            </button>
            <button
              className={styles.btnSave}
              disabled={writesLocked || !saveAsRecipeMeal?.id || isLinkingExistingRecipe}
              onClick={() => {
                void handleLinkExistingRecipe();
              }}
              type="button"
            >
              {isLinkingExistingRecipe ? "Linking..." : "Link Existing"}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {trashPendingMeal ? (
        <DeferredContentErrorBoundary
          key={`delete-${deferredRevision}`}
          onDismiss={() => setTrashPendingMeal(null)}
          onRetry={retryDeferredContent}
        >
          <Suspense fallback={<DeferredContentFallback />}>
            <DeleteConfirmationModal
              mealName={trashPendingMeal.name}
              isOpen
              isLoading={isTrashDeleting}
              error={trashDeleteError}
              onConfirm={(scope) => void onConfirmTrashDelete(scope)}
              run={trashPendingMeal.id && trashPendingMeal.recurrenceRunId ? { runId: trashPendingMeal.recurrenceRunId, mealId: trashPendingMeal.id } : undefined}
              onCancel={() => {
                if (isTrashDeleting) {
                  return;
                }

                setTrashDeleteError(undefined);
                setTrashPendingMeal(null);
              }}
            />
          </Suspense>
        </DeferredContentErrorBoundary>
      ) : null}


      {mealsQuery.error && !showOfflineRangeMessage ? (
        <p
          className={styles.pageSub}
          style={{ marginTop: "0.85rem", color: "#A0441A" }}
        >
          Unable to load meals. Please try again.
        </p>
      ) : null}
    </div>
  );
}

import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowsInLineVertical,
  ArrowsOutLineVertical,
  Bell,
  CalendarBlank,
  CalendarDots,
  CaretDown,
  CaretUp,
  CheckCircle,
  Clock,
  CookingPot,
  DotsSixVertical,
  DotsThreeVertical,
  Eye,
  EyeSlash,
  LinkSimple,
  Lock,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  PencilSimple,
  Plus,
  Receipt,
  Star,
  Trash,
  TreeStructure,
  ArrowsInSimple,
  X,
  type Icon as PhosphorIconComponent,
} from "@phosphor-icons/react";

export const QUICK_FILTER_ICON_KEYS = [
  "calendar",
  "calendar-range",
  "receipt",
  "star",
  "clock",
] as const;

export type QuickFilterIconKey = (typeof QUICK_FILTER_ICON_KEYS)[number];

export const QUICK_FILTER_ICON_REGISTRY = {
  calendar: CalendarBlank,
  "calendar-range": CalendarDots,
  receipt: Receipt,
  star: Star,
  clock: Clock,
} satisfies Record<QuickFilterIconKey, PhosphorIconComponent>;

export const MEAL_EVENT_ICON_KEYS = [
  "event",
  "event-day",
  "reminder",
  "open",
] as const;

export type MealEventIconKey = (typeof MEAL_EVENT_ICON_KEYS)[number];

export const MEAL_EVENT_ICON_REGISTRY = {
  event: CookingPot,
  "event-day": Star,
  reminder: Bell,
  open: ArrowRight,
} satisfies Record<MealEventIconKey, PhosphorIconComponent>;
export const MEAL_EVENT_PLAN_ICON_KEYS = [
  "lock",
  "done",
  "close",
  "zoom-in",
  "zoom-out",
  "fit",
  "tidy",
  "more",
  "eye",
  "eye-off",
  "add",
  "delete",
  "edit",
  "up",
  "down",
  "move",
  "connect",
  "collapse",
  "expand",
  "collapse-all",
  "expand-all",
] as const;

export type MealEventPlanIconKey = (typeof MEAL_EVENT_PLAN_ICON_KEYS)[number];

export const MEAL_EVENT_PLAN_ICON_REGISTRY = {
  lock: Lock,
  done: CheckCircle,
  close: X,
  "zoom-in": MagnifyingGlassPlus,
  "zoom-out": MagnifyingGlassMinus,
  fit: ArrowsInSimple,
  tidy: TreeStructure,
  more: DotsThreeVertical,
  eye: Eye,
  "eye-off": EyeSlash,
  add: Plus,
  delete: Trash,
  edit: PencilSimple,
  up: ArrowUp,
  down: ArrowDown,
  move: DotsSixVertical,
  connect: LinkSimple,
  collapse: CaretUp,
  expand: CaretDown,
  "collapse-all": ArrowsInLineVertical,
  "expand-all": ArrowsOutLineVertical,
} satisfies Record<MealEventPlanIconKey, PhosphorIconComponent>;

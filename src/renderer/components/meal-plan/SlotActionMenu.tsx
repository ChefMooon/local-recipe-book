import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { MouseEvent, RefObject } from "react";
import { createPortal } from "react-dom";
import { CalendarStar, PencilSimple, Plus } from "@phosphor-icons/react";

import type { CalendarMealType } from "@/lib/calendar";
import styles from "./meal-plan.module.css";

type SlotActionMenuState = {
  slotKey: string;
  day: Date;
  type: CalendarMealType;
  anchor: DOMRect;
};

type SlotActionMenuPosition = {
  left: number;
  top: number;
};

type SlotActionMenuProps = {
  menu: SlotActionMenuState | null;
  position: SlotActionMenuPosition | null;
  menuRef: RefObject<HTMLDivElement | null>;
  isApplyingDrop: boolean;
  onAddMeal: (day: Date, type: CalendarMealType) => void;
  onManage: (day: Date, type: CalendarMealType) => void;
  /** The event pinned to the open slot, when there is one. */
  event?: { id: string; name: string } | null;
  onPlanEvent?: (day: Date, type: CalendarMealType) => void;
  onOpenEvent?: (eventId: string) => void;
};

export function useSlotActionMenu() {
  const [menu, setMenu] = useState<SlotActionMenuState | null>(null);
  const [position, setPosition] = useState<SlotActionMenuPosition | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const restoreTriggerFocus = useCallback(() => {
    const trigger = triggerRef.current;
    if (trigger && trigger.isConnected) {
      trigger.focus();
    }
  }, []);

  const close = useCallback(() => {
    const active = document.activeElement;
    const shouldRestoreFocus =
      active instanceof Node && Boolean(menuRef.current?.contains(active));
    setMenu(null);
    if (shouldRestoreFocus) {
      restoreTriggerFocus();
    }
  }, [restoreTriggerFocus]);

  const toggle = useCallback(
    (
      event: MouseEvent<HTMLButtonElement>,
      day: Date,
      type: CalendarMealType
    ) => {
      const trigger = event.currentTarget;
      triggerRef.current = trigger;
      const slotKey = `week-slot-${day.toISOString()}-${type}`;
      const anchor = trigger.getBoundingClientRect();
      setMenu((current) => {
        if (current?.slotKey === slotKey) {
          restoreTriggerFocus();
          return null;
        }
        return {
          slotKey,
          day,
          type,
          anchor,
        };
      });
    },
    [restoreTriggerFocus]
  );

  useLayoutEffect(() => {
    if (!menu) {
      setPosition(null);
      return;
    }

    const reposition = () => {
      const menuRect = menuRef.current?.getBoundingClientRect();
      const menuWidth =
        menuRect?.width && menuRect.width > 0 ? menuRect.width : 176;
      const menuHeight =
        menuRect?.height && menuRect.height > 0 ? menuRect.height : 104;
      const padding = 12;
      const rootStyle = window.getComputedStyle(document.documentElement);
      const safeTop = parseFloat(rootStyle.getPropertyValue("--app-safe-area-top")) || 0;
      const minTop = Math.max(padding, safeTop + padding);
      const left = Math.min(
        Math.max(menu.anchor.right - menuWidth, padding),
        Math.max(padding, window.innerWidth - menuWidth - padding)
      );
      const preferredTop = menu.anchor.bottom + 6;
      const top = Math.min(
        Math.max(preferredTop, minTop),
        Math.max(minTop, window.innerHeight - menuHeight - padding)
      );

      setPosition({ left, top });
    };

    reposition();
    window.addEventListener("resize", reposition);

    return () => window.removeEventListener("resize", reposition);
  }, [menu]);

  useLayoutEffect(() => {
    if (menu && position) {
      const firstVisibleItem = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>(
          '[role="menuitem"]'
        ) ?? []
      ).find((item) => {
        const style = window.getComputedStyle(item);
        return (
          !item.disabled &&
          style.display !== "none" &&
          style.visibility !== "hidden"
        );
      });
      firstVisibleItem?.focus();
    }
  }, [menu, position]);

  useEffect(() => {
    if (!menu) {
      return;
    }

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) {
        return;
      }

      setMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(null);
        restoreTriggerFocus();
      }
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menu, restoreTriggerFocus]);

  return { menu, position, menuRef, toggle, close };
}

export function SlotActionMenu({
  menu,
  position,
  menuRef,
  isApplyingDrop,
  onAddMeal,
  onManage,
  event = null,
  onPlanEvent,
  onOpenEvent,
}: SlotActionMenuProps) {
  if (!menu || !position || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      aria-label={`${menu.type} meal actions`}
      className={styles.slotActionMenu}
      ref={menuRef}
      role="menu"
      style={{ left: position.left, top: position.top }}
    >
      <button
        className={`${styles.slotActionMenuItem} ${styles.slotActionMenuAddItem}`}
        disabled={isApplyingDrop}
        onClick={() => onAddMeal(menu.day, menu.type)}
        role="menuitem"
        type="button"
      >
        <Plus aria-hidden="true" size={17} weight="regular" />
        Add meal
      </button>
      <button
        className={styles.slotActionMenuItem}
        disabled={isApplyingDrop}
        onClick={() => onManage(menu.day, menu.type)}
        role="menuitem"
        type="button"
      >
        <PencilSimple aria-hidden="true" size={17} weight="regular" />
        Manage meals
      </button>
      {event && onOpenEvent ? (
        <button
          className={styles.slotActionMenuItem}
          onClick={() => onOpenEvent(event.id)}
          role="menuitem"
          type="button"
        >
          <CalendarStar aria-hidden="true" size={17} weight="regular" />
          Open event plan
        </button>
      ) : null}
      {!event && onPlanEvent ? (
        <button
          className={styles.slotActionMenuItem}
          disabled={isApplyingDrop}
          onClick={() => onPlanEvent(menu.day, menu.type)}
          role="menuitem"
          type="button"
        >
          <CalendarStar aria-hidden="true" size={17} weight="regular" />
          Plan as event
        </button>
      ) : null}
    </div>,
    document.body
  );
}

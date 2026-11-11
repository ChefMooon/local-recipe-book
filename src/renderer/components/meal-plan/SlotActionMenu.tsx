import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { MouseEvent, RefObject } from "react";
import { createPortal } from "react-dom";
import { PencilSimple, Plus } from "@phosphor-icons/react";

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
  firstItemRef: RefObject<HTMLButtonElement | null>;
  isApplyingDrop: boolean;
  onAddMeal: (day: Date, type: CalendarMealType) => void;
  onManage: (day: Date, type: CalendarMealType) => void;
};

export function useSlotActionMenu() {
  const [menu, setMenu] = useState<SlotActionMenuState | null>(null);
  const [position, setPosition] = useState<SlotActionMenuPosition | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setMenu(null);
  }, []);

  const toggle = useCallback(
    (
      event: MouseEvent<HTMLButtonElement>,
      day: Date,
      type: CalendarMealType
    ) => {
      const slotKey = `week-slot-${day.toISOString()}-${type}`;
      const anchor = event.currentTarget.getBoundingClientRect();
      setMenu((current) =>
        current?.slotKey === slotKey
          ? null
          : {
              slotKey,
              day,
              type,
              anchor,
            }
      );
    },
    []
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
      const left = Math.min(
        Math.max(menu.anchor.right - menuWidth, padding),
        Math.max(padding, window.innerWidth - menuWidth - padding)
      );
      const preferredTop = menu.anchor.bottom + 6;
      const top = Math.min(
        Math.max(preferredTop, padding),
        Math.max(padding, window.innerHeight - menuHeight - padding)
      );

      setPosition({ left, top });
    };

    reposition();
    window.addEventListener("resize", reposition);

    return () => window.removeEventListener("resize", reposition);
  }, [menu]);

  useLayoutEffect(() => {
    if (menu && position) {
      firstItemRef.current?.focus();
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

      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
      }
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [close, menu]);

  return { menu, position, menuRef, firstItemRef, toggle, close };
}

export function SlotActionMenu({
  menu,
  position,
  menuRef,
  firstItemRef,
  isApplyingDrop,
  onAddMeal,
  onManage,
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
        className={styles.slotActionMenuItem}
        disabled={isApplyingDrop}
        onClick={() => onAddMeal(menu.day, menu.type)}
        ref={firstItemRef}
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
    </div>,
    document.body
  );
}

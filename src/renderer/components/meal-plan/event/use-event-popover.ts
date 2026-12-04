import {
  useEffect,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";

const PANEL_FOCUSABLE =
  "button:not([disabled]), select:not([disabled]), input:not([disabled])";

type Position = { top: number; left: number };
interface Options<T extends Position> {
  shown: boolean;
  active: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  panelRef: RefObject<HTMLDivElement | null>;
  onClose: (restore?: boolean) => void;
  setPosition: Dispatch<SetStateAction<T | null>>;
}

export function useEventPopover<T extends Position>({
  shown,
  active,
  triggerRef,
  panelRef,
  onClose,
  setPosition,
}: Options<T>) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useLayoutEffect(() => {
    if (!shown) return;
    const panel = panelRef.current;
    if (!panel) return;
    const trigger = triggerRef.current;
    if (trigger) {
      const { height } = panel.getBoundingClientRect();
      if (height > 0) {
        const rect = trigger.getBoundingClientRect();
        const maxBottom = window.innerHeight - 8;
        setPosition((current) => {
          if (!current) return current;
          let nextTop = current.top;
          if (nextTop + height > maxBottom) {
            const aboveTop = rect.top - height - 4;
            const clamped = Math.max(8, maxBottom - height);
            nextTop = aboveTop >= 8 ? Math.min(aboveTop, clamped) : clamped;
          }
          if (nextTop < 8) nextTop = 8;
          return nextTop === current.top
            ? current
            : { ...current, top: nextTop };
        });
      }
    }
    panel
      .querySelector<HTMLElement>(PANEL_FOCUSABLE)
      ?.focus({ preventScroll: true });
  }, [shown, panelRef, triggerRef, setPosition]);

  useEffect(() => {
    if (!active) return;
    // Capture phase so Escape closes only the menu, not the plan overlay behind it.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeRef.current();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        panelRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      )
        return;
      closeRef.current(false);
    };
    const onResize = () => closeRef.current(false);
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onResize);
    };
  }, [active, panelRef, triggerRef]);
}

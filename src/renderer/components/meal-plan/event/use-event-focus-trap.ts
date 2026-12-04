import { useEffect, useRef, type RefObject } from "react";

export const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface Options {
  rootRef: RefObject<HTMLElement | null>;
  initialFocusRef: RefObject<HTMLElement | null>;
  selector: string;
  onClose: () => void;
  capture?: boolean;
  lockScroll?: boolean;
  focusRootWhenEmpty?: boolean;
  rootIsFirst?: boolean;
  respectDefaultPrevented?: boolean;
}

export function useEventFocusTrap({
  rootRef,
  initialFocusRef,
  selector,
  onClose,
  capture = false,
  lockScroll = false,
  focusRootWhenEmpty = false,
  rootIsFirst = false,
  respectDefaultPrevented = false,
}: Options) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const overflow = document.body.style.overflow;
    if (lockScroll) document.body.style.overflow = "hidden";
    initialFocusRef.current?.focus();
    return () => {
      if (lockScroll) document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [initialFocusRef, lockScroll]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (respectDefaultPrevented && event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = rootRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(selector)
      );
      if (focusable.length === 0) {
        event.preventDefault();
        if (focusRootWhenEmpty) root.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!root.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (
        event.shiftKey &&
        (active === first || (rootIsFirst && active === root))
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, capture);
    return () => window.removeEventListener("keydown", onKeyDown, capture);
  }, [
    rootRef,
    selector,
    capture,
    focusRootWhenEmpty,
    rootIsFirst,
    respectDefaultPrevented,
  ]);
}

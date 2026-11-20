import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";

import planStyles from "./event-plan.module.css";

const FOCUSABLE_SELECTOR = "button:not([disabled])";

export interface EventConfirmPanelProps {
  title: string;
  message: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Confirmation drawn inside the plan overlay. AlertDialog and ModalShell sit beneath the
 * overlay's z-index, so they cannot be used here.
 */
export function EventConfirmPanel({
  title,
  message,
  confirmLabel,
  busy = false,
  onConfirm,
  onCancel,
}: EventConfirmPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    cancelRef.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  // Capture phase so Escape is claimed before the overlay's own listener closes the plan.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancelRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!panel.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  return (
    <div className={planStyles.confirmBackdrop}>
      <div
        aria-describedby="event-confirm-message"
        aria-labelledby="event-confirm-title"
        className={planStyles.confirmPanel}
        ref={panelRef}
        role="alertdialog"
      >
        <h3 className={planStyles.confirmTitle} id="event-confirm-title">
          {title}
        </h3>
        <p className={planStyles.confirmMessage} id="event-confirm-message">
          {message}
        </p>
        <div className={planStyles.confirmActions}>
          <Button
            className={planStyles.controlButton}
            disabled={busy}
            onClick={onCancel}
            ref={cancelRef}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className={planStyles.controlButton}
            disabled={busy}
            onClick={onConfirm}
            type="button"
            variant="danger"
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

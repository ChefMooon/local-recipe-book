import { useRef } from "react";

import { Button } from "@/components/ui/button";

import planStyles from "./event-plan.module.css";
import { useEventFocusTrap } from "./use-event-focus-trap";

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
  useEventFocusTrap({ rootRef: panelRef, initialFocusRef: cancelRef, selector: FOCUSABLE_SELECTOR, onClose: onCancel, capture: true });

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

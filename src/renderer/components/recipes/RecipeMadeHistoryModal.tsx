import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowsOut, Minus, Plus } from "@phosphor-icons/react";

import type { RecipeMadeHistoryPayload } from "@shared/types";
import { AuthenticatedImage } from "@/components/ui/AuthenticatedImage";
import { Button } from "@/components/ui/button";
import { VisualIcon } from "@/components/ui/icon";
import { ModalShell } from "@/components/ui/ModalShell";
import { useOfflineLock } from "@/lib/offline/use-offline";

const PHOTO_ZOOM_MIN = 0.5;
const PHOTO_ZOOM_MAX = 3;
const PHOTO_ZOOM_STEP = 0.25;
const PHOTO_ZOOM_DOUBLE_CLICK = 2;
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function clampPhotoZoom(nextZoom: number) {
  if (Number.isNaN(nextZoom)) {
    return 1;
  }

  return Math.min(
    PHOTO_ZOOM_MAX,
    Math.max(PHOTO_ZOOM_MIN, Number(nextZoom.toFixed(2)))
  );
}

type RecipeMadeHistoryModalProps = {
  open: boolean;
  recipeTitle: string;
  history: RecipeMadeHistoryPayload | null;
  isLoading?: boolean;
  onClose: () => void;
  writesLocked?: boolean;
};

function normalizeMealType(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(" ");
}

export function RecipeMadeHistoryModal({
  open,
  recipeTitle,
  history,
  isLoading = false,
  onClose,
  writesLocked: writesLockedProp,
}: RecipeMadeHistoryModalProps) {
  const offline = useOfflineLock();
  const writesLocked = writesLockedProp ?? offline.writesLocked;
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [activePhoto, setActivePhoto] = useState<{
    src: string;
    alt: string;
  } | null>(null);
  const [photoZoom, setPhotoZoom] = useState<number>(1);
  const photoViewerRef = useRef<HTMLDivElement | null>(null);

  const resetPhotoViewer = () => {
    setActivePhoto(null);
    setPhotoZoom(1);
  };

  const updatePhotoZoom = (nextZoom: number) => {
    setPhotoZoom(clampPhotoZoom(nextZoom));
  };

  useEffect(() => {
    setPortalRoot(document.body);
  }, []);

  useEffect(() => {
    if (writesLocked) {
      setActivePhoto(null);
      setPhotoZoom(1);
    }
  }, [writesLocked]);

  useEffect(() => {
    if (!open) {
      resetPhotoViewer();
      return;
    }

    if (!activePhoto) {
      return;
    }

    const viewer = photoViewerRef.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const getFocusable = () =>
      viewer
        ? Array.from(viewer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        : [];
    const initialTarget = getFocusable()[0] ?? viewer;
    initialTarget?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        resetPhotoViewer();
        return;
      }

      if (event.key === "Tab" && viewer) {
        const focusable = getFocusable();
        if (!focusable.length) {
          event.preventDefault();
          viewer.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === viewer)
        ) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setPhotoZoom((current) => clampPhotoZoom(current + PHOTO_ZOOM_STEP));
      }

      if (event.key === "-") {
        event.preventDefault();
        setPhotoZoom((current) => clampPhotoZoom(current - PHOTO_ZOOM_STEP));
      }

      if (event.key === "0") {
        event.preventDefault();
        setPhotoZoom(1);
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [activePhoto, open]);

  useEffect(() => {
    if (!open || !history) {
      return;
    }

    setFromDate("");
    setToDate("");
    setSortOrder("desc");
  }, [history, open]);

  const photoZoomPercent = Math.round(photoZoom * 100);

  const filteredEntries = useMemo(() => {
    const entries = history?.entries ?? [];

    const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const to = toDate ? new Date(`${toDate}T23:59:59.999`) : null;

    return entries
      .filter((entry) => {
        const entryDate = new Date(entry.date);
        if (Number.isNaN(entryDate.getTime())) {
          return false;
        }

        if (from && entryDate < from) {
          return false;
        }

        if (to && entryDate > to) {
          return false;
        }

        return true;
      })
      .sort((left, right) => {
        const leftTime = new Date(left.date).getTime();
        const rightTime = new Date(right.date).getTime();

        return sortOrder === "desc"
          ? rightTime - leftTime
          : leftTime - rightTime;
      });
  }, [fromDate, history?.entries, sortOrder, toDate]);

  const handleClose = () => {
    if (activePhoto) {
      resetPhotoViewer();
      return;
    }

    onClose();
  };

  if (!open) {
    return null;
  }

  return (
    <>
      <ModalShell
        ariaLabel="Recipe made history"
        bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
        className="w-full max-w-3xl"
        closeLabel="Close recipe made history dialog"
        footerRight={
          <Button onClick={handleClose} type="button" variant="outline">
            Close
          </Button>
        }
        onClose={handleClose}
        open
        suspended={Boolean(activePhoto)}
        eyebrow="Cooking History"
        subtitle={`${history?.madeCount ?? 0} time${(history?.madeCount ?? 0) === 1 ? "" : "s"} made${history?.lastMadeAt ? ` · Last made ${new Date(history.lastMadeAt).toLocaleDateString()}` : ""}`}
        title={recipeTitle}
      >
        <div className="border-b border-cream-dark bg-cream/45 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-bold uppercase tracking-[0.08em] text-text-muted">
              From
              <input
                className="mt-1 min-h-[var(--touch-target-min)] w-full rounded-md border border-cream-dark bg-white px-2 py-1.5 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                onChange={(event) => setFromDate(event.target.value)}
                type="date"
                value={fromDate}
              />
            </label>
            <label className="text-sm font-bold uppercase tracking-[0.08em] text-text-muted">
              To
              <input
                className="mt-1 min-h-[var(--touch-target-min)] w-full rounded-md border border-cream-dark bg-white px-2 py-1.5 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                onChange={(event) => setToDate(event.target.value)}
                type="date"
                value={toDate}
              />
            </label>
            <label className="text-sm font-bold uppercase tracking-[0.08em] text-text-muted">
              Sort
              <select
                className="mt-1 min-h-[var(--touch-target-min)] w-full rounded-md border border-cream-dark bg-white px-2 py-1.5 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                onChange={(event) =>
                  setSortOrder(event.target.value === "asc" ? "asc" : "desc")
                }
                value={sortOrder}
              >
                <option value="desc">Newest first</option>
                <option value="asc">Oldest first</option>
              </select>
            </label>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {isLoading ? (
            <p className="text-sm text-text-muted">Loading made history...</p>
          ) : filteredEntries.length === 0 ? (
            <p className="text-sm text-text-muted">
              No made entries in this date range.
            </p>
          ) : (
            <ul className="space-y-3">
              {filteredEntries.map((entry) => (
                <li
                  className="rounded-[14px] border border-cream-dark bg-white p-3 shadow-sm"
                  key={entry.mealId}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-text">
                        {new Date(entry.date).toLocaleDateString()}
                      </p>
                      <p className="text-sm text-text-muted">
                        {normalizeMealType(entry.mealType)} · {entry.mealName}
                      </p>
                    </div>
                    <span className="rounded-chip border border-green/15 bg-green-pale px-2 py-0.5 text-sm font-bold uppercase tracking-[0.06em] text-green">
                      {normalizeMealType(entry.mealType)}
                    </span>
                  </div>
                  {entry.photoUrl || entry.photoDataUrl ? (
                    <div className="relative mt-2">
                      <button
                        aria-label="Open full photo"
                        disabled={writesLocked}
                        className="absolute right-2 top-2 z-10 inline-flex h-8 min-h-[var(--touch-target-compact)] w-8 min-w-[var(--touch-target-compact)] items-center justify-center rounded-full border border-cream-dark bg-white/95 text-text-muted shadow-sm transition-colors hover:border-green-light hover:text-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                        onClick={() => {
                          setActivePhoto({
                            src: entry.photoUrl ?? entry.photoDataUrl ?? "",
                            alt:
                              entry.photoFileName ?? `${entry.mealName} photo`,
                          });
                          setPhotoZoom(1);
                        }}
                        type="button"
                      >
                        <VisualIcon
                          aria-hidden="true"
                          icon={ArrowsOut}
                          size={14}
                        />
                      </button>
                      <AuthenticatedImage
                        alt={entry.photoFileName ?? `${entry.mealName} photo`}
                        className="h-40 w-full rounded-md border border-cream-dark bg-cream object-contain p-1 sm:h-48"
                        src={entry.photoUrl ?? entry.photoDataUrl ?? ""}
                      />
                    </div>
                  ) : null}
                  {entry.notes ? (
                    <p className="mt-2 whitespace-pre-wrap text-sm text-text-muted">
                      {entry.notes}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </ModalShell>

      {portalRoot && activePhoto
        ? createPortal(
            <div
              aria-label="Cooking history photo viewer backdrop"
              className="fixed inset-0 z-[1060] flex items-center justify-center bg-[var(--overlay)] backdrop-blur-[2px]"
              style={{
                ["-webkit-app-region" as string]: "no-drag",
                paddingTop: "max(1rem, env(safe-area-inset-top))",
                paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
                paddingLeft: "max(0.75rem, env(safe-area-inset-left))",
                paddingRight: "max(0.75rem, env(safe-area-inset-right))",
              }}
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  resetPhotoViewer();
                }
              }}
            >
              <div
                aria-label="Cooking history photo viewer"
                aria-modal="true"
                className="relative z-10 flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-[18px] border border-cream-dark bg-white shadow-2xl"
                style={{ ["-webkit-app-region" as string]: "no-drag" }}
                onMouseDown={(event) => event.stopPropagation()}
                ref={photoViewerRef}
                role="dialog"
                tabIndex={-1}
              >
                <div
                  className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-cream-dark bg-cream/70 px-3 py-3 sm:px-4"
                  style={{ ["-webkit-app-region" as string]: "no-drag" }}
                >
                  <div>
                    <p className="text-sm font-extrabold uppercase tracking-[0.12em] text-text-muted">
                      Meal Photo
                    </p>
                    <p className="mt-0.5 text-sm text-text-muted">
                      Use zoom controls or scroll to inspect details.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <button
                      aria-label="Zoom out"
                      className="flex h-8 min-h-[var(--touch-target-compact)] min-w-[var(--touch-target-compact)] items-center justify-center rounded-md border border-cream-dark bg-white px-2 text-sm font-semibold text-text-muted transition-colors hover:border-green-light hover:text-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={photoZoom <= PHOTO_ZOOM_MIN}
                      onClick={() =>
                        updatePhotoZoom(photoZoom - PHOTO_ZOOM_STEP)
                      }
                      type="button"
                    >
                      <VisualIcon aria-hidden="true" icon={Minus} size={14} />
                    </button>
                    <button
                      aria-label="Reset zoom"
                      className="flex min-h-[var(--touch-target-min)] w-16 shrink-0 items-center justify-center rounded-md border border-cream-dark bg-cream px-3 py-1 text-sm font-bold uppercase tracking-[0.06em] tabular-nums text-text transition-colors hover:border-green-light hover:text-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                      onClick={() => updatePhotoZoom(1)}
                      type="button"
                    >
                      {photoZoomPercent}%
                    </button>
                    <button
                      aria-label="Zoom in"
                      className="flex h-8 min-h-[var(--touch-target-compact)] min-w-[var(--touch-target-compact)] items-center justify-center rounded-md border border-cream-dark bg-white px-2 text-sm font-semibold text-text-muted transition-colors hover:border-green-light hover:text-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={photoZoom >= PHOTO_ZOOM_MAX}
                      onClick={() =>
                        updatePhotoZoom(photoZoom + PHOTO_ZOOM_STEP)
                      }
                      type="button"
                    >
                      <VisualIcon aria-hidden="true" icon={Plus} size={14} />
                    </button>
                    <Button
                      aria-label="Close viewer"
                      className="min-h-[var(--touch-target-min)] px-3 text-sm"
                      onClick={resetPhotoViewer}
                      type="button"
                      variant="outline"
                    >
                      Close
                    </Button>
                  </div>
                </div>

                <div
                  aria-label="Cooking history photo canvas"
                  className="relative z-0 flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[linear-gradient(180deg,rgb(var(--cream-rgb)/0.72),rgb(var(--cream-rgb)/0.28))] p-3 sm:p-6"
                  style={{ ["-webkit-app-region" as string]: "no-drag" }}
                  onDoubleClick={() => {
                    if (photoZoom > 1) {
                      updatePhotoZoom(1);
                      return;
                    }

                    updatePhotoZoom(PHOTO_ZOOM_DOUBLE_CLICK);
                  }}
                  onWheel={(event) => {
                    event.preventDefault();
                    updatePhotoZoom(
                      photoZoom +
                        (event.deltaY < 0 ? PHOTO_ZOOM_STEP : -PHOTO_ZOOM_STEP)
                    );
                  }}
                >
                  <div
                    className="rounded-[16px] border border-cream-dark bg-white p-2 shadow-lg transition-transform duration-150 ease-out"
                    style={{ transform: `scale(${photoZoom})` }}
                  >
                    <AuthenticatedImage
                      alt={activePhoto.alt}
                      className="max-h-[82vh] max-w-[88vw] rounded-[10px] bg-cream object-contain"
                      src={activePhoto.src}
                    />
                  </div>
                </div>
              </div>
            </div>,
            portalRoot
          )
        : null}
    </>
  );
}

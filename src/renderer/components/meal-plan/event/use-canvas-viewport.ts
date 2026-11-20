import { useCallback, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { useMediaQuery } from "@/lib/use-media-query";
import {
  fitToBounds,
  FIT_PADDING,
  panToReveal,
  zoomAt,
  type Point,
  type Rect,
  type Size,
  type Viewport,
} from "./canvas-geometry";

const BUTTON_ZOOM_FACTOR = 1.25;
const WHEEL_ZOOM_SENSITIVITY = 0.002;
const TRANSITION = "transform 200ms ease";

/** Elements matching this selector never start a background pan. */
const CANVAS_INTERACTIVE_SELECTOR =
  "[data-canvas-interactive], button, a, input, textarea, select, [role='button']";

function localPoint(clientX: number, clientY: number, element: Element): Point {
  const box = element.getBoundingClientRect();
  return { x: clientX - box.left, y: clientY - box.top };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

interface UseCanvasViewportOptions {
  /** Size of the canvas container, measured by the caller. */
  size: Size;
}

/**
 * Pan/zoom state for the event canvas. Spread `surfaceProps` on the element
 * that receives pointer input and apply `worldStyle` to the layer holding
 * nodes and arrows.
 */
export function useCanvasViewport({ size }: UseCanvasViewportOptions) {
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, scale: 1 });
  // Only programmatic moves (buttons, fit, reveal) animate; direct manipulation never does.
  const [animate, setAnimate] = useState(false);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const sizeRef = useRef(size);
  sizeRef.current = size;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; center: Point } | null>(null);
  const panning = useRef(false);
  const surfaceElement = useRef<HTMLElement | null>(null);

  const applyProgrammatic = useCallback((next: Viewport) => {
    setAnimate(true);
    setViewport(next);
  }, []);

  const zoomIn = useCallback(() => {
    const { width, height } = sizeRef.current;
    applyProgrammatic(zoomAt(viewportRef.current, { x: width / 2, y: height / 2 }, BUTTON_ZOOM_FACTOR));
  }, [applyProgrammatic]);

  const zoomOut = useCallback(() => {
    const { width, height } = sizeRef.current;
    applyProgrammatic(zoomAt(viewportRef.current, { x: width / 2, y: height / 2 }, 1 / BUTTON_ZOOM_FACTOR));
  }, [applyProgrammatic]);

  const fit = useCallback(
    (rects: readonly Rect[]) => {
      applyProgrammatic(fitToBounds(rects, sizeRef.current, FIT_PADDING));
    },
    [applyProgrammatic],
  );

  const reveal = useCallback(
    (rect: Rect) => {
      const next = panToReveal(viewportRef.current, rect, sizeRef.current);
      if (next !== viewportRef.current) applyProgrammatic(next);
    },
    [applyProgrammatic],
  );

  // Wheel must be a non-passive native listener for preventDefault to work.
  const surfaceRef = useCallback((element: HTMLElement | null) => {
    const previous = surfaceElement.current;
    if (previous) previous.removeEventListener("wheel", handleWheel);
    surfaceElement.current = element;
    if (element) element.addEventListener("wheel", handleWheel, { passive: false });
  }, []);

  function handleWheel(event: WheelEvent) {
    event.preventDefault();
    const element = surfaceElement.current;
    if (!element) return;
    const point = localPoint(event.clientX, event.clientY, element);
    const factor = Math.exp(-event.deltaY * WHEEL_ZOOM_SENSITIVITY);
    setAnimate(false);
    setViewport((current) => zoomAt(current, point, factor));
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    const target = event.target as Element;
    const isSecondPointer = pointers.current.size > 0;
    if (!isSecondPointer && target.closest(CANVAS_INTERACTIVE_SELECTOR)) return;
    const point = localPoint(event.clientX, event.clientY, event.currentTarget);
    pointers.current.set(event.pointerId, point);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setAnimate(false);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { distance: distance(a, b), center: midpoint(a, b) };
      panning.current = false;
    } else if (pointers.current.size === 1) {
      panning.current = true;
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const point = localPoint(event.clientX, event.clientY, event.currentTarget);
    pointers.current.set(event.pointerId, point);

    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const nextDistance = distance(a, b);
      const center = midpoint(a, b);
      const last = pinch.current;
      pinch.current = { distance: nextDistance, center };
      if (last.distance > 0 && nextDistance > 0) {
        const factor = nextDistance / last.distance;
        setViewport((current) => {
          const zoomed = zoomAt(current, last.center, factor);
          return {
            ...zoomed,
            x: zoomed.x + (center.x - last.center.x),
            y: zoomed.y + (center.y - last.center.y),
          };
        });
      }
    } else if (panning.current) {
      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      setViewport((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
    }
  };

  const endPointer = (event: ReactPointerEvent<HTMLElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    pinch.current = null;
    // A remaining finger carries on as a pan from its current position.
    panning.current = pointers.current.size === 1;
  };

  const surfaceProps = {
    ref: surfaceRef,
    onPointerDown,
    onPointerMove,
    onPointerUp: endPointer,
    onPointerCancel: endPointer,
    style: { touchAction: "none" } as CSSProperties,
  };

  const worldStyle: CSSProperties = {
    transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
    transformOrigin: "0 0",
    transition: animate && !reducedMotion ? TRANSITION : undefined,
  };

  return { viewport, setViewport, surfaceProps, worldStyle, zoomIn, zoomOut, fit, reveal };
}

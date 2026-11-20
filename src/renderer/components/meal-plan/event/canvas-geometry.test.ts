import { describe, expect, it } from "vitest";
import {
  arrowMidpoint,
  arrowPath,
  fitToBounds,
  panToReveal,
  portPoint,
  screenToWorld,
  worldToScreen,
  zoomAt,
} from "./canvas-geometry";

describe("screen/world conversion", () => {
  it("round-trips", () => {
    const vp = { x: 30, y: -20, scale: 1.5 };
    const p = { x: 100, y: 60 };
    const back = screenToWorld(vp, worldToScreen(vp, p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });
});

describe("zoomAt", () => {
  it("keeps the world point under the cursor fixed", () => {
    const vp = { x: 10, y: 20, scale: 1 };
    const cursor = { x: 200, y: 150 };
    const before = screenToWorld(vp, cursor);
    const next = zoomAt(vp, cursor, 1.5);
    const after = screenToWorld(next, cursor);
    expect(next.scale).toBeCloseTo(1.5);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("clamps the scale to 0.4-2", () => {
    expect(zoomAt({ x: 0, y: 0, scale: 1 }, { x: 0, y: 0 }, 100).scale).toBe(2);
    expect(zoomAt({ x: 0, y: 0, scale: 1 }, { x: 0, y: 0 }, 0.001).scale).toBe(0.4);
  });

  it("keeps the point fixed when clamped", () => {
    const vp = { x: 5, y: 5, scale: 1.8 };
    const cursor = { x: 80, y: 40 };
    const before = screenToWorld(vp, cursor);
    const after = screenToWorld(zoomAt(vp, cursor, 3), cursor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });
});

describe("fitToBounds", () => {
  it("returns identity for no rects", () => {
    expect(fitToBounds([], { width: 500, height: 400 }, 20)).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it("centres a small rect without zooming in", () => {
    const vp = fitToBounds([{ x: 0, y: 0, width: 100, height: 100 }], { width: 500, height: 300 }, 20);
    expect(vp.scale).toBe(1);
    expect(vp.x).toBeCloseTo(200);
    expect(vp.y).toBeCloseTo(100);
  });

  it("zooms out to fit a large area inside the padding", () => {
    const size = { width: 500, height: 400 };
    const rects = [
      { x: 0, y: 0, width: 1000, height: 200 },
      { x: 1000, y: 0, width: 1000, height: 200 },
    ];
    const vp = fitToBounds(rects, size, 50);
    expect(vp.scale).toBeCloseTo(0.4);
    const left = worldToScreen(vp, { x: 0, y: 0 });
    const right = worldToScreen(vp, { x: 2000, y: 0 });
    expect(left.x).toBeCloseTo(size.width - right.x);
  });
});

describe("portPoint", () => {
  const rect = { x: 100, y: 50, width: 200, height: 80 };
  it("defaults to the right edge, vertically centred", () => {
    expect(portPoint(rect)).toEqual({ x: 300, y: 90 });
  });
  it("uses a row offset from the top", () => {
    expect(portPoint(rect, 25)).toEqual({ x: 300, y: 75 });
  });
  it("supports the left edge", () => {
    expect(portPoint(rect, undefined, "left")).toEqual({ x: 100, y: 90 });
  });
});

describe("arrowPath", () => {
  it("is a cubic bezier from start to end", () => {
    const d = arrowPath({ x: 0, y: 0 }, { x: 200, y: 100 });
    expect(d).toBe("M 0 0 C 100 0, 100 100, 200 100");
  });

  it("keeps a minimum curve when the target is behind the source", () => {
    const d = arrowPath({ x: 200, y: 0 }, { x: 0, y: 0 });
    expect(d).toMatch(/^M 200 0 C 300 0, -100 0, 0 0$/);
  });

  it("midpoint lies halfway on a symmetric curve", () => {
    expect(arrowMidpoint({ x: 0, y: 0 }, { x: 200, y: 100 })).toEqual({ x: 100, y: 50 });
  });
});

describe("panToReveal", () => {
  const size = { width: 500, height: 400 };
  const vp = { x: 0, y: 0, scale: 1 };

  it("returns the same viewport when visible", () => {
    expect(panToReveal(vp, { x: 100, y: 100, width: 50, height: 50 }, size)).toBe(vp);
  });

  it("pans right/down to reveal a rect off the top-left", () => {
    const next = panToReveal({ x: -300, y: -300, scale: 1 }, { x: 100, y: 100, width: 50, height: 50 }, size);
    expect(next.x).toBe(-76);
    expect(next.y).toBe(-76);
  });

  it("pans left/up to reveal a rect off the bottom-right", () => {
    const next = panToReveal(vp, { x: 600, y: 500, width: 100, height: 100 }, size);
    expect(next.x).toBe(-224);
    expect(next.y).toBe(-224);
    expect(next.scale).toBe(1);
  });
});

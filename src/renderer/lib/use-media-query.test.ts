// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PHONE_MEDIA_QUERY, useIsPhone, useMediaQuery } from "./use-media-query";

function mockMatchMedia(initial: boolean) {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const queries: string[] = [];
  const list = {
    matches: initial,
    addEventListener: (_: string, fn: (event: { matches: boolean }) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (event: { matches: boolean }) => void) =>
      listeners.delete(fn),
  };
  window.matchMedia = vi.fn((query: string) => {
    queries.push(query);
    return list;
  }) as unknown as typeof window.matchMedia;
  return {
    queries,
    listeners,
    set(matches: boolean) {
      list.matches = matches;
      listeners.forEach((fn) => fn({ matches }));
    },
  };
}

afterEach(() => {
  // @ts-expect-error restore the jsdom default of no matchMedia
  delete window.matchMedia;
});

describe("useMediaQuery", () => {
  it("defaults to false when matchMedia is unavailable", () => {
    const { result } = renderHook(() => useMediaQuery("(max-width: 1px)"));
    expect(result.current).toBe(false);
  });

  it("reads the initial match and follows change events", () => {
    const media = mockMatchMedia(true);
    const { result, unmount } = renderHook(() => useMediaQuery("(max-width: 1px)"));
    expect(result.current).toBe(true);

    act(() => media.set(false));
    expect(result.current).toBe(false);

    unmount();
    expect(media.listeners.size).toBe(0);
  });

  it("useIsPhone uses the phone query", () => {
    const media = mockMatchMedia(false);
    const { result } = renderHook(() => useIsPhone());
    expect(media.queries).toContain(PHONE_MEDIA_QUERY);
    expect(result.current).toBe(false);

    act(() => media.set(true));
    expect(result.current).toBe(true);
  });
});

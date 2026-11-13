// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ServerUnreachableError } from "@/lib/offline/errors";
import { getPlatform } from "@/lib/platform";
import { QueryProvider } from "./query-provider";

vi.mock("@/lib/platform", () => ({ getPlatform: vi.fn() }));

describe("QueryProvider", () => {
  afterEach(() => vi.resetAllMocks());

  it.each(["browser", "electron"] as const)("configures %s queries and mutations", (runtime) => {
    vi.mocked(getPlatform).mockReturnValue({ runtime } as ReturnType<typeof getPlatform>);
    const { result, unmount } = renderHook(() => useQueryClient(), { wrapper: QueryProvider });
    const options = result.current.getDefaultOptions();

    expect(options.queries?.gcTime).toBe(runtime === "browser" ? 24 * 60 * 60 * 1000 : undefined);
    expect(options.queries?.networkMode).toBe(runtime === "browser" ? "always" : undefined);
    expect(options.mutations?.networkMode).toBe(runtime === "browser" ? "always" : undefined);
    expect(options.queries?.staleTime).toBe(30_000);
    expect(options.queries?.refetchOnWindowFocus).toBe(true);
    const retry = options.queries?.retry;
    expect(typeof retry).toBe("function");
    if (typeof retry !== "function") throw new Error("Expected retry callback");
    expect(retry(0, new ServerUnreachableError())).toBe(false);
    expect(retry(0, new Error("other"))).toBe(true);
    expect(retry(2, new Error("other"))).toBe(false);
    unmount();
    result.current.clear();
  });
});

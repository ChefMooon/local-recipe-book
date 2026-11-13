import { describe, expect, it } from "vitest";

import { hostMatchesPublicBaseUrl, normalizePublicBaseUrl } from "../public-base-url";

describe("normalizePublicBaseUrl", () => {
  it("accepts empty values and normalizes HTTPS origins", () => {
    expect(normalizePublicBaseUrl(" ")).toEqual({ ok: true, value: "" });
    expect(normalizePublicBaseUrl(" https://Example.com:8443/ ")).toEqual({
      ok: true,
      value: "https://example.com:8443",
    });
    expect(normalizePublicBaseUrl("https://[::1]:8443")).toEqual({
      ok: true,
      value: "https://[::1]:8443",
    });
  });

  it.each([
    "example.com",
    "http://example.com",
    "https://user:pass@example.com",
    "https://example.com/path",
    "https://example.com?x=1",
    "https://example.com#fragment",
  ])("rejects %s", (input) => {
    expect(normalizePublicBaseUrl(input).ok).toBe(false);
  });
});

describe("hostMatchesPublicBaseUrl", () => {
  it("matches hostname independent of case and port, including IPv6", () => {
    expect(hostMatchesPublicBaseUrl("PUBLIC.example:443", "https://public.example:8443")).toBe(true);
    expect(hostMatchesPublicBaseUrl("[2001:db8::1]:443", "https://[2001:DB8::1]")).toBe(true);
  });

  it("rejects mismatches and malformed or injected host values", () => {
    for (const host of ["other.example", "public.example.evil", "public.example,evil", "evil@public.example", "bad host"]) {
      expect(hostMatchesPublicBaseUrl(host, "https://public.example")).toBe(false);
    }
  });
});

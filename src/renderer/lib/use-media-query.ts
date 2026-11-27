import { useEffect, useState } from "react";

export const PHONE_MEDIA_QUERY = "(max-width: 600px)";
export const APP_SHELL_MOBILE_MEDIA_QUERY = "(max-width: 768px)";
export const APP_SHELL_HEADER_MEDIA_QUERY = "(max-width: 1024px)";

function getMatch(query: string): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia(query).matches;
}

/** Tracks a CSS media query. Defaults to false where matchMedia is unavailable. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => getMatch(query));

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const list = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(list.matches);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}

export function useIsPhone(): boolean {
  return useMediaQuery(PHONE_MEDIA_QUERY);
}

export const HTTPS_SETUP_ENABLED: boolean = false;

export type PublicBaseUrlResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

export function normalizePublicBaseUrl(input: unknown): PublicBaseUrlResult {
  if (typeof input !== "string") {
    return { ok: false, error: "Enter an HTTPS origin." };
  }

  const value = input.trim();
  if (!value) return { ok: true, value: "" };

  // URL normalizes empty query/fragment delimiters away, and treats backslashes
  // as slashes for special schemes. Reject those raw forms before parsing.
  if (/[?#\\]/.test(value)) {
    return { ok: false, error: "Enter an origin without a path, query, or fragment." };
  }

  const authority = value.match(/^https:\/\/([^/]*)/i)?.[1];
  if (authority?.includes("@")) {
    return { ok: false, error: "Credentials are not allowed in the public base URL." };
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: "Enter a valid HTTPS origin." };
  }

  if (url.protocol !== "https:") {
    return { ok: false, error: "The public base URL must use HTTPS." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Credentials are not allowed in the public base URL." };
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    return { ok: false, error: "Enter an origin without a path, query, or fragment." };
  }

  return { ok: true, value: url.origin };
}

export function hostMatchesPublicBaseUrl(hostHeader: string | undefined, publicBaseUrl: string): boolean {
  if (!hostHeader) return false;

  try {
    const configured = new URL(publicBaseUrl);
    const request = new URL(`https://${hostHeader}`);
    return !request.username && !request.password && request.pathname === "/" &&
      !request.search && !request.hash &&
      request.hostname.toLowerCase() === configured.hostname.toLowerCase();
  } catch {
    return false;
  }
}

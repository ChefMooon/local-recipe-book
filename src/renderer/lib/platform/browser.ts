import type {
  MenuPdfExportPayload,
  MenuPdfExportResult,
  DataArchiveSavePayload,
  DataArchiveOpenResult,
  DataArchiveSaveResult,
  RendererPlatform,
  ServerConfig,
  BrowserConnection,
  PairingCodeResult,
} from "./types";

const API_URL_KEY = "local-recipe-book.browser.api-url";
const API_TOKEN_KEY = "local-recipe-book.browser.api-token";
const CONNECTION_METADATA_KEY = "local-recipe-book.browser.connection-metadata";
const SETTING_PREFIX = "local-recipe-book.browser.setting.";
const RUNTIME_CONFIG_TIMEOUT_MS = 3000;

export type BrowserConnectionMetadata = {
  connectedAt: string | null;
  lastImportedAt: string | null;
  staleReason: string | null;
};

type BrowserRuntimeConfig = {
  apiUrl: string | null;
  webUrl: string | null;
  version?: string;
};

function isLocalOnlyApiHost(apiUrl: string): boolean {
  try {
    const { hostname } = new URL(apiUrl);
    const normalized = hostname.toLowerCase();
    return (
      normalized === "localhost" ||
      normalized === "127.0.0.1" ||
      normalized === "0.0.0.0" ||
      normalized === "::1" ||
      normalized === "[::1]"
    );
  } catch {
    return false;
  }
}

function shouldAdoptRuntimeApiUrl(
  savedApiUrl: string,
  runtimeApiUrl: string
): boolean {
  if (!runtimeApiUrl) {
    return false;
  }

  if (!savedApiUrl) {
    return true;
  }

  if (savedApiUrl === runtimeApiUrl) {
    return false;
  }

  return isLocalOnlyApiHost(savedApiUrl) && !isLocalOnlyApiHost(runtimeApiUrl);
}

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function normalizeApiUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function getConnectionParamsFromFragment(fragment: string): URLSearchParams {
  const normalized = fragment.replace(/^#/, "");
  if (normalized.startsWith("/") && normalized.includes("?")) {
    return new URLSearchParams(normalized.slice(normalized.indexOf("?") + 1));
  }

  return new URLSearchParams(normalized);
}

function getDefaultConnectionMetadata(): BrowserConnectionMetadata {
  return {
    connectedAt: null,
    lastImportedAt: null,
    staleReason: null,
  };
}

export function getBrowserConnectionMetadata(): BrowserConnectionMetadata {
  const storage = getStorage();
  if (!storage) return getDefaultConnectionMetadata();

  const raw = storage.getItem(CONNECTION_METADATA_KEY);
  if (!raw) return getDefaultConnectionMetadata();

  try {
    const parsed = JSON.parse(raw) as Partial<BrowserConnectionMetadata>;
    return {
      connectedAt:
        typeof parsed.connectedAt === "string" ? parsed.connectedAt : null,
      lastImportedAt:
        typeof parsed.lastImportedAt === "string"
          ? parsed.lastImportedAt
          : null,
      staleReason:
        typeof parsed.staleReason === "string" ? parsed.staleReason : null,
    };
  } catch {
    return getDefaultConnectionMetadata();
  }
}

function saveBrowserConnectionMetadata(
  metadata: BrowserConnectionMetadata
): void {
  const storage = getStorage();
  if (!storage) return;

  storage.setItem(CONNECTION_METADATA_KEY, JSON.stringify(metadata));
}

export function getBrowserConnection(): BrowserConnection | null {
  const storage = getStorage();
  if (!storage) return null;

  const apiUrl = normalizeApiUrl(storage.getItem(API_URL_KEY) ?? "");
  const token = storage.getItem(API_TOKEN_KEY) ?? "";

  if (!apiUrl || !token) return null;
  return { apiUrl, token };
}

export function saveBrowserConnection(connection: BrowserConnection): void {
  const storage = getStorage();
  if (!storage) return;

  const now = new Date().toISOString();
  const existing = getBrowserConnectionMetadata();

  storage.setItem(API_URL_KEY, normalizeApiUrl(connection.apiUrl));
  storage.setItem(API_TOKEN_KEY, connection.token.trim());
  saveBrowserConnectionMetadata({
    connectedAt: existing.connectedAt ?? now,
    lastImportedAt: existing.lastImportedAt,
    staleReason: null,
  });
}

export function clearBrowserConnection(): void {
  const storage = getStorage();
  if (!storage) return;

  storage.removeItem(API_URL_KEY);
  storage.removeItem(API_TOKEN_KEY);
  storage.removeItem(CONNECTION_METADATA_KEY);
}

export function markBrowserConnectionStale(reason: string): void {
  const storage = getStorage();
  if (!storage) return;

  saveBrowserConnectionMetadata({
    ...getBrowserConnectionMetadata(),
    staleReason: reason,
  });
}

export function importBrowserConnectionFromLocation(): BrowserConnection | null {
  // With createBrowserRouter, path is in window.location.pathname (/connect)
  // and the token payload is in the URL fragment: /connect#api=...&token=...
  const fragment = window.location.hash.replace(/^#/, "");
  if (!fragment) return null;

  const params = getConnectionParamsFromFragment(fragment);
  const apiUrl = normalizeApiUrl(params.get("api") ?? "");
  const token = params.get("token")?.trim() ?? "";
  if (!apiUrl || !token) return null;

  const connection = { apiUrl, token };
  saveBrowserConnection(connection);
  saveBrowserConnectionMetadata({
    ...getBrowserConnectionMetadata(),
    lastImportedAt: new Date().toISOString(),
    staleReason: null,
  });
  // Strip the fragment so the token is no longer visible in the address bar
  window.history.replaceState(null, "", window.location.pathname);
  return connection;
}

async function getBrowserRuntimeConfig(): Promise<BrowserRuntimeConfig | null> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      fetch("/runtime-config.json", {
        cache: "no-store",
        signal: controller.signal,
      }),
      new Promise<null>((resolve) => {
        timeout = setTimeout(() => {
          controller.abort();
          resolve(null);
        }, RUNTIME_CONFIG_TIMEOUT_MS);
      }),
    ]);

    if (!response || !response.ok) {
      return null;
    }

    const payload = (await response.json()) as Partial<BrowserRuntimeConfig>;
    const runtimeApiUrl =
      typeof payload.apiUrl === "string" && payload.apiUrl.trim()
        ? normalizeApiUrl(payload.apiUrl)
        : null;
    // Same-origin is the only supported HTTPS topology.
    const apiUrl =
      window.location.protocol === "https:"
        ? window.location.origin
        : runtimeApiUrl;
    const webUrl =
      typeof payload.webUrl === "string" && payload.webUrl.trim()
        ? payload.webUrl.trim()
        : null;

    return {
      apiUrl,
      webUrl,
      version: typeof payload.version === "string" ? payload.version : undefined,
    };
  } catch {
    return null;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function createBrowserPairingCode(): Promise<PairingCodeResult | null> {
  const connection = getBrowserConnection();
  if (!connection) return null;

  const response = await fetch(`${connection.apiUrl}/api/pairing/code`, {
    method: "POST",
    cache: "no-store",
    headers: { Authorization: `Bearer ${connection.token}` },
  });
  if (!response.ok) throw new Error("Could not create a pairing code.");
  return (await response.json()) as PairingCodeResult;
}

async function redeemBrowserPairingCode(
  apiUrl: string,
  code: string
): Promise<BrowserConnection> {
  const normalizedApiUrl = normalizeApiUrl(apiUrl);
  const response = await fetch(`${normalizedApiUrl}/api/pairing/redeem`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: code.trim() }),
  });
  if (!response.ok) throw new Error("Invalid or expired pairing code.");

  const payload = (await response.json()) as { token?: unknown };
  if (typeof payload.token !== "string" || !payload.token.trim()) {
    throw new Error("The pairing response was invalid.");
  }
  return { apiUrl: normalizedApiUrl, token: payload.token };
}

async function resolveBrowserServerConfig(): Promise<ServerConfig> {
  const imported = importBrowserConnectionFromLocation();
  if (imported) {
    return {
      url: imported.apiUrl,
      token: imported.token,
      mode: "local",
    };
  }

  const [runtimeConfig, savedConnection] = await Promise.all([
    getBrowserRuntimeConfig(),
    Promise.resolve(getBrowserConnection()),
  ]);

  const savedApiUrl = savedConnection?.apiUrl ?? "";
  const runtimeApiUrl = runtimeConfig?.apiUrl ?? "";
  const shouldUseRuntimeApiUrl = shouldAdoptRuntimeApiUrl(
    savedApiUrl,
    runtimeApiUrl
  );
  const resolvedApiUrl = shouldUseRuntimeApiUrl ? runtimeApiUrl : savedApiUrl;
  const url = resolvedApiUrl || runtimeApiUrl;
  const token = savedConnection?.token ?? "";

  if (runtimeApiUrl && token && shouldUseRuntimeApiUrl) {
    saveBrowserConnection({
      apiUrl: runtimeApiUrl,
      token,
    });
  }

  return {
    url,
    token,
    mode: "local",
  };
}

function getSettingStorageKey(key: string): string {
  return `${SETTING_PREFIX}${key}`;
}

export function createBrowserPlatform(): RendererPlatform {
  return {
    runtime: "browser",
    capabilities: {
      pdfExport: false,
      dataManagement: false,
      updates: false,
      lanManagement: false,
      lifecycle: false,
    },
    getServerConfig: resolveBrowserServerConfig,
    getServerStatus: async () => ({
      running: false,
      port: null,
      bindHost: null,
      advertisedHost: null,
      url: null,
      lanEnabled: false,
    }),
    getAppVersion: async () => {
      const runtimeConfig = await getBrowserRuntimeConfig();
      return runtimeConfig?.version ?? "Browser runtime";
    },
    getSetting: async (key) => {
      const storage = getStorage();
      if (!storage) return undefined;

      const raw = storage.getItem(getSettingStorageKey(key));
      if (raw === null) return undefined;

      try {
        return JSON.parse(raw) as unknown;
      } catch {
        return raw;
      }
    },
    setSetting: async (key, value) => {
      const storage = getStorage();
      if (!storage) return;

      storage.setItem(getSettingStorageKey(key), JSON.stringify(value));
    },
    getAllSettings: async () => {
      const storage = getStorage();
      const all: Record<string, unknown> = {};
      if (!storage) return all;

      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (!key?.startsWith(SETTING_PREFIX)) continue;
        const settingKey = key.slice(SETTING_PREFIX.length);
        const raw = storage.getItem(key);
        if (raw === null) continue;
        try {
          all[settingKey] = JSON.parse(raw) as unknown;
        } catch {
          all[settingKey] = raw;
        }
      }
      return all;
    },
    subscribeUpdates: () => () => {},
    getUpdatesSupported: async () => false,
    getWhatsNew: async () => null,
    acknowledgeWhatsNew: async () => {},
    checkForUpdates: async () => null,
    downloadUpdate: async () => ({ status: "idle" }),
    getUpdateState: async () => ({ status: "idle" }),
    installUpdate: async () => null,
    getLifecycleStatus: async () => ({
      supported: false,
      launchAtLogin: false,
      launchMinimized: false,
      reason: "Desktop lifecycle settings are unavailable in browser mode.",
    }),
    setLaunchAtLogin: async () => ({
      supported: false,
      launchAtLogin: false,
      launchMinimized: false,
      reason: "Desktop lifecycle settings are unavailable in browser mode.",
    }),
    exportMenuPdf: async (_payload: MenuPdfExportPayload): Promise<MenuPdfExportResult> => {
      return {
        status: "error",
        message: "PDF export is available in the desktop app.",
      };
    },
    openDataArchive: async (): Promise<DataArchiveOpenResult> => ({
      status: "error",
      message: "Data backup and restore is available in the desktop app.",
    }),
    saveDataArchive: async (
      _payload: DataArchiveSavePayload
    ): Promise<DataArchiveSaveResult> => ({
      status: "error",
      message: "Data backup and restore is available in the desktop app.",
    }),
    subscribeShutdown: () => () => {},
    getLanStatus: async () => null,
    restartLanServices: async () => null,
    createLanPairingCode: async () => null,
    createBrowserPairingCode,
    redeemBrowserPairingCode,
    revealMachineToken: async () => null,
    generateMachineToken: async () => {
      throw new Error("Machine token management is available in the desktop app.");
    },
    rotateMachineToken: async () => {
      throw new Error("Machine token management is available in the desktop app.");
    },
    clearMachineToken: async () => null,
    minimizeWindow: async () => {},
    toggleMaximizeWindow: async () => {},
    isWindowMaximized: async () => false,
    closeWindow: async () => {},
  };
}

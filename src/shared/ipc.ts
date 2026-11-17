import type { ReleaseNotesSection } from "./release-notes-markdown.mjs";

export const IPC_CHANNELS = [
  "server:getConfig",
  "server:getStatus",
  "lan:getStatus",
  "lan:restart",
  "lan:pairing-code",
  "app:getVersion",
  "lifecycle:getStatus",
  "lifecycle:setLaunchAtLogin",
  "window:minimize",
  "window:toggleMaximize",
  "window:isMaximized",
  "window:resetLayout",
  "window:close",
  "app:settings:get",
  "app:settings:set",
  "app:settings:getAll",
  "machine-token:metadata",
  "machine-token:reveal",
  "machine-token:generate",
  "machine-token:rotate",
  "machine-token:clear",
  "menu:exportPdf",
  "data-management:openArchive",
  "data-management:saveArchive",
  "updates:check",
  "updates:download",
  "updates:is-supported",
  "updates:get-whats-new",
  "updates:acknowledge-whats-new",
  "updates:get-state",
  "updates:install",
] as const;

export const IPC_EVENT_CHANNELS = [
  "app:shutdown",
  "updates:available",
  "updates:not-available",
  "updates:progress",
  "updates:downloaded",
  "updates:error",
] as const;

export type IpcChannel = (typeof IPC_CHANNELS)[number];
export type IpcEventChannel = (typeof IPC_EVENT_CHANNELS)[number];

export type DataArchiveOpenResult =
  | { status: "selected"; filePath: string; data: Uint8Array }
  | { status: "canceled" }
  | { status: "error"; message: string };

export type DataArchiveSavePayload = {
  data: Uint8Array;
  suggestedFileName: string;
};

export type DataArchiveSaveResult =
  | { status: "saved"; filePath: string }
  | { status: "canceled" }
  | { status: "error"; message: string };

export type WhatsNewPayload = {
  version: string;
  releaseDate: string | null;
  sections: ReleaseNotesSection[];
  fallbackText?: string;
};

export type IpcInvokeMap = {
  "server:getConfig": () => Promise<{
    url: string;
    token: string;
    mode: "local" | "remote";
  }>;
  "server:getStatus": () => Promise<{
    running: boolean;
    port: number | null;
    bindHost: string | null;
    advertisedHost: string | null;
    url: string | null;
    lanEnabled: boolean;
  }>;
  "lan:getStatus": () => Promise<unknown>;
  "lan:restart": () => Promise<{ api: unknown; web: unknown }>;
  "lan:pairing-code": () => Promise<{ code: string; expiresAt: string; apiUrl: string | null } | null>;
  "app:getVersion": () => Promise<string>;
  "lifecycle:getStatus": () => Promise<{
    supported: boolean;
    launchAtLogin: boolean;
    launchMinimized: boolean;
    reason?: string;
  }>;
  "lifecycle:setLaunchAtLogin": (enabled: boolean) => Promise<{
    supported: boolean;
    launchAtLogin: boolean;
    launchMinimized: boolean;
    reason?: string;
  }>;
  "window:minimize": () => Promise<void>;
  "window:toggleMaximize": () => Promise<void>;
  "window:isMaximized": () => Promise<boolean>;
  "window:resetLayout": () => Promise<void>;
  "window:close": () => Promise<void>;
  "app:settings:get": (key: string) => Promise<unknown>;
  "app:settings:set": (payload: { key: string; value: unknown }) => Promise<void>;
  "app:settings:getAll": () => Promise<Record<string, unknown>>;
  "machine-token:metadata": () => Promise<unknown>;
  "machine-token:reveal": () => Promise<string | null>;
  "machine-token:generate": () => Promise<unknown>;
  "machine-token:rotate": () => Promise<unknown>;
  "machine-token:clear": () => Promise<unknown>;
  "menu:exportPdf": (payload: {
    htmlContent: string;
    suggestedFileName: string;
  }) => Promise<
    | { status: "saved"; filePath: string }
    | { status: "canceled" }
    | { status: "error"; message: string }
  >;
  "data-management:openArchive": () => Promise<DataArchiveOpenResult>;
  "data-management:saveArchive": (
    payload: DataArchiveSavePayload
  ) => Promise<DataArchiveSaveResult>;
  "updates:check": (origin?: UpdateCheckOrigin) => Promise<UpdateCheckResult | null>;
  "updates:download": () => Promise<UpdateState>;
  "updates:is-supported": () => Promise<boolean>;
  "updates:get-whats-new": () => Promise<WhatsNewPayload | null>;
  "updates:acknowledge-whats-new": (version: string) => Promise<void>;
  "updates:get-state": () => Promise<UpdateState>;
  "updates:install": () => Promise<unknown>;
};

export type UpdateInfo = {
  version?: string;
  releaseDate?: string;
  releaseNotes?: string | Array<{ version?: string; note?: string }> | null;
};

export type UpdateCheckOrigin = "startup" | "manual";

export type UpdateCheckResult = {
  updateInfo?: UpdateInfo;
};

export type UpdateProgress = {
  percent?: number;
  bytesPerSecond?: number;
  transferred?: number;
  total?: number;
};

export type UpdateState =
  | { status: "idle" | "checking" | "not-available"; info?: undefined; progress?: undefined; error?: undefined }
  | { status: "deferred"; info: UpdateInfo; progress?: undefined; error?: undefined }
  | { status: "available" | "downloading" | "downloaded"; info: UpdateInfo; progress?: UpdateProgress; error?: undefined }
  | { status: "error"; info?: UpdateInfo; progress?: UpdateProgress; error: string };

export type IpcEventMap = {
  "app:shutdown": () => void;
  "updates:available": (info: UpdateInfo) => void;
  "updates:not-available": (...args: unknown[]) => void;
  "updates:progress": (progress: UpdateProgress) => void;
  "updates:downloaded": (info: UpdateInfo) => void;
  "updates:error": (message: string) => void;
};

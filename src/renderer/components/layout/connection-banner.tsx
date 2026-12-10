import { HTTPS_SETUP_ENABLED } from "@shared/config/public-base-url";
import { type ConnectionStatus } from "@/lib/connection";
import { type SyncStreamStatus } from "@/lib/sync-stream";
import { formatLastSynced } from "@/lib/offline/format-last-synced";

import styles from "./connection-banner.module.css";

interface ConnectionBannerProps {
  status: ConnectionStatus;
  onRetry: () => void;
  syncStatus?: SyncStreamStatus;
  offline?: boolean;
  offlineTier?: "none" | "readonly" | "full";
  lastSyncedAt?: number | null;
  pendingCount?: number;
  replaying?: boolean;
}

const SYNC_STATUS_LABELS: Record<SyncStreamStatus, string> = {
  connecting: "Live sync connecting…",
  live: "",
  retrying: "Live sync reconnecting…",
  polling: "Live sync in compatibility mode (polling)…",
};

export function ConnectionBanner({
  status,
  onRetry,
  syncStatus,
  offline = false,
  offlineTier = "none",
  lastSyncedAt = null,
  pendingCount = 0,
  replaying = false,
}: ConnectionBannerProps) {
  const syncMessage = syncStatus ? SYNC_STATUS_LABELS[syncStatus] : "";

  if (offline && offlineTier !== "none" && status === "disconnected") {
    const synced = formatLastSynced(lastSyncedAt);
    const message =
      offlineTier === "readonly"
        ? `Server connection lost. Showing data from ${synced}, read-only.${HTTPS_SETUP_ENABLED ? " Offline shopping needs the HTTPS setup." : ""}`
        : `Offline. Showing data from ${synced}. Grocery lists can still be edited; other changes need a connection.`;
    return (
      <div className={styles.banner} role="alert">
        <span className={styles.dot} data-status={status} />
        <span className={styles.message}>
          {message}
          {offlineTier === "full" && pendingCount > 0 && (
            <span className={styles.detail}>
              {pendingCount} grocery {pendingCount === 1 ? "change" : "changes"}{" "}
              waiting to sync.
            </span>
          )}
        </span>
        <button className={styles.retryBtn} onClick={onRetry} type="button">
          Retry now
        </button>
      </div>
    );
  }

  if (
    offline &&
    status === "connected" &&
    offlineTier === "full" &&
    (replaying || pendingCount > 0)
  ) {
    const count = pendingCount;
    return (
      <div className={styles.banner} role="status">
        Syncing {count} grocery {count === 1 ? "change" : "changes"}…
      </div>
    );
  }

  if (status === "connected" && !syncMessage) return null;

  return (
    <div className={styles.banner} role="alert">
      <span className={styles.dot} data-status={status} />
      <span className={styles.message}>
        {status === "connected"
          ? syncMessage
          : status === "connecting"
            ? "Connecting to server…"
            : "Server connection lost. Retrying…"}
      </span>
      {status === "disconnected" && (
        <button className={styles.retryBtn} onClick={onRetry} type="button">
          Retry now
        </button>
      )}
    </div>
  );
}

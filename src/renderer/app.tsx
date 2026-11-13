import { Outlet } from "react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { fetchMealSubTypes, fetchMealTypeProfiles } from "@/lib/offline/snapshot-queries";

import { QueryProvider } from "@/components/providers/query-provider";
import { ToastProvider } from "@/components/providers/toast-provider";
import { UpdateProvider } from "@/components/providers/update-provider";
import { AppShell } from "@/components/layout/app-shell";
import { ConnectionBanner } from "@/components/layout/connection-banner";
import { useServerConnection } from "@/lib/connection";
import { useLiveSync } from "@/lib/use-live-sync";
import { useOfflineRuntime } from "@/lib/offline/use-offline-runtime";
import { useOfflineState } from "@/lib/offline/use-offline";
import { ReplayNotice } from "@/components/offline/ReplayNotice";
import {
  ConfigNotReadyError,
  isServerConfigReady,
  loadServerConfig,
  subscribeConfigUpdates,
} from "@/lib/config";
import { getBrowserConnection, getPlatform } from "@/lib/platform";

type ServerConfig = {
  url: string;
  token: string;
  mode: "local" | "remote";
};

function AppContent({ config }: { config: ServerConfig }) {
  const { status, retry } = useServerConnection(config.url);
  const syncStatus = useLiveSync(isServerConfigReady(config));
  const { snapshotReady } = useOfflineRuntime(config, status, retry);
  const offlineState = useOfflineState();
  const queryClient = useQueryClient();

  useEffect(() => {
    void queryClient.prefetchQuery({
      queryKey: ["meal-types", "profiles"],
      staleTime: 5 * 60 * 1000,
      queryFn: fetchMealTypeProfiles,
    });
    void queryClient.prefetchQuery({
      queryKey: ["meal-sub-types"],
      staleTime: 5 * 60 * 1000,
      queryFn: fetchMealSubTypes,
    });
  }, []);

  return (
    <>
      <ConnectionBanner
        status={status}
        onRetry={retry}
        syncStatus={syncStatus}
        offline={offlineState.tier !== "none"}
        offlineTier={offlineState.tier}
        lastSyncedAt={offlineState.lastSyncedAt}
        pendingCount={offlineState.pendingCount}
        replaying={offlineState.replaying}
      />
      <ReplayNotice changes={offlineState.skipped} />
      <AppShell>{snapshotReady ? <Outlet /> : null}</AppShell>
    </>
  );
}

export function PublicBrowserLayout() {
  return (
    <QueryProvider>
      <ToastProvider>
        <Outlet />
      </ToastProvider>
    </QueryProvider>
  );
}

export function AuthenticatedAppLayout() {
  const [config, setConfig] = useState<ServerConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const shouldRedirectToConnect =
    getPlatform().runtime === "browser" &&
    !getBrowserConnection() &&
    !window.location.pathname.startsWith("/connect");

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;

    const areConfigsEqual = (a: ServerConfig | null, b: ServerConfig) => {
      if (!a) {
        return false;
      }

      return a.url === b.url && a.token === b.token && a.mode === b.mode;
    };

    const loadConfig = async (attempt = 0) => {
      try {
        const cfg = await loadServerConfig();
        if (cancelled) {
          return;
        }
        setLoadError(null);
        setConfig((previous) =>
          areConfigsEqual(previous, cfg) ? previous : cfg
        );
      } catch (error) {
        if (cancelled) {
          return;
        }

        const isBrowser = getPlatform().runtime === "browser";

        if (isBrowser && !getBrowserConnection()) {
          window.location.replace("/connect");
          return;
        }

        const shouldRetry =
          attempt < 5 && !(error instanceof ConfigNotReadyError);

        if (shouldRetry) {
          retryTimer = window.setTimeout(() => {
            void loadConfig(attempt + 1);
          }, 750);
          return;
        }

        setLoadError(
          error instanceof Error
            ? error.message
            : "Unable to load app configuration."
        );
      }
    };

    if (shouldRedirectToConnect) {
      window.location.replace("/connect");
      return;
    }

    void loadConfig();

    const unsubscribe = subscribeConfigUpdates(() => {
      void loadConfig();
    });

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      unsubscribe();
    };
  }, [shouldRedirectToConnect]);

  if (shouldRedirectToConnect) {
    return null;
  }

  if (!isServerConfigReady(config)) {
    return (
      <QueryProvider>
        <ToastProvider>
          <AppShell>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: "40vh",
                fontFamily: "system-ui, sans-serif",
                color: "var(--text-muted)",
              }}
            >
              {loadError ?? "Loading..."}
            </div>
          </AppShell>
        </ToastProvider>
      </QueryProvider>
    );
  }

  if (!config) {
    return null;
  }

  return (
    <QueryProvider>
      <ToastProvider>
        <UpdateProvider>
          <AppContent config={config} />
        </UpdateProvider>
      </ToastProvider>
    </QueryProvider>
  );
}

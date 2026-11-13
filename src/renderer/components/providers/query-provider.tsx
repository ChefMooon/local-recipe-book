import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type PropsWithChildren, useState } from "react";

import { ApiError } from "@/lib/api";
import { ConfigNotReadyError } from "@/lib/config";
import { ServerUnreachableError } from "@/lib/offline/errors";
import { getPlatform } from "@/lib/platform";

function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ConfigNotReadyError) {
    return false;
  }

  if (error instanceof ServerUnreachableError) return false;

  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
    return false;
  }

  return failureCount < 2;
}

export function QueryProvider({ children }: PropsWithChildren) {
  const browserRuntime = getPlatform().runtime === "browser";
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: true,
            retry: shouldRetryQuery,
            ...(browserRuntime
              ? { gcTime: 24 * 60 * 60 * 1000, networkMode: "always" as const }
              : {}),
          },
          ...(browserRuntime ? { mutations: { networkMode: "always" as const } } : {}),
        },
      })
  );

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

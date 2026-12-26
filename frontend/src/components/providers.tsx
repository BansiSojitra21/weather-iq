"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api";

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status === 429) {
    return error.retryAfterMs != null && error.retryAfterMs > 0 && failureCount < 1;
  }
  return failureCount < 1;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 5 * 60_000,
            gcTime: 30 * 60_000,
            refetchOnWindowFocus: false,
            retry: shouldRetryQuery,
            retryDelay: (attemptIndex, error) => {
              if (error instanceof ApiError && error.retryAfterMs !== null) {
                return error.retryAfterMs;
              }
              return Math.min(1_000 * 2 ** attemptIndex, 30_000);
            },
          },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

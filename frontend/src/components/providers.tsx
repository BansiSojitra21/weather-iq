"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api";

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 5 * 60_000,
            gcTime: 30 * 60_000,
            refetchOnWindowFocus: false,
            retry: (failureCount, error) =>
              error instanceof ApiError && error.status === 429 ? failureCount < 2 : failureCount < 1,
            retryDelay: (attemptIndex, error) => {
              if (error instanceof ApiError && error.retryAfterMs !== null) {
                return error.retryAfterMs;
              }
              if (error instanceof ApiError && error.status === 429) {
                return 25_000 + attemptIndex * 5_000;
              }
              return Math.min(1_000 * 2 ** attemptIndex, 30_000);
            },
          },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

/**
 * TanStack Query provider — wraps the app to enable data fetching hooks.
 * Per PRD: staleTime is set high for product catalogue data,
 * with manual invalidation on Supabase Realtime events.
 */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Stale-while-revalidate: data is served from cache while refetching
            staleTime: 5 * 60 * 1000, // 5 minutes default
            gcTime: 30 * 60 * 1000, // 30 minutes garbage collection
            retry: 2,
            refetchOnWindowFocus: false,
          },
          mutations: {
            retry: 1,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
  );
}

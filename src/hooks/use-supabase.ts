import { useMemo } from "react";
import { createBrowserClient } from "@supabase/ssr";

/**
 * Returns a stable Supabase browser client for use in client components.
 * Memoized so TanStack Query hooks don't create a new client on every render.
 */
export function useSupabase() {
  return useMemo(
    () =>
      createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      ),
    []
  );
}

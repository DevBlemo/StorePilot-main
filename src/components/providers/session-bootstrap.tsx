"use client";

import { useEffect } from "react";
import { useRoles } from "@/hooks/use-roles";
import { useBranches } from "@/hooks/use-branches";
import { useStaff } from "@/hooks/use-staff";
import { useCategories } from "@/hooks/use-categories";

/**
 * Eagerly loads session-wide reference data the moment the dashboard mounts.
 *
 * Why: profile + organisation + branch are already hydrated server-side, but
 * a few collections power UI everywhere — custom_roles drives the entire
 * permission system, branches power the header switcher, staff backs the
 * cashier-name lookups in receipts/orders, and categories appears in product
 * forms across the app. Firing them at boot warms the TanStack Query cache
 * so subsequent screens render instantly, and surfaces the requests in the
 * Network tab as a single visible "session bootstrap" burst right after login.
 *
 * Each hook is a useQuery — TanStack Query dedupes, caches, and respects
 * its own staleTime. Mounting this once at the layout level is enough.
 */
export function SessionBootstrap() {
  const roles = useRoles();
  const branches = useBranches();
  const staff = useStaff();
  const categories = useCategories();

  // Depend on the *summary strings*, not the query objects — TanStack Query
  // returns a new result object every render, so the original deps fired this
  // effect on every parent re-render and spammed the dev console.
  const rolesStatus = summarize(roles);
  const branchesStatus = summarize(branches);
  const staffStatus = summarize(staff);
  const categoriesStatus = summarize(categories);

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    console.log("[Session bootstrap]", {
      roles: rolesStatus,
      branches: branchesStatus,
      staff: staffStatus,
      categories: categoriesStatus,
    });
  }, [rolesStatus, branchesStatus, staffStatus, categoriesStatus]);

  return null;
}

type QueryLike = { isLoading: boolean; isError: boolean; data?: unknown };

function summarize(q: QueryLike): string {
  if (q.isLoading) return "loading";
  if (q.isError) return "error";
  return `${Array.isArray(q.data) ? q.data.length : 0} rows`;
}

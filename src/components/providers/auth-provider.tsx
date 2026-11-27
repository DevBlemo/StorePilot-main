"use client";

import { useEffect } from "react";
import { useAuthStore } from "@/stores/auth-store";
import { ORG_ADMIN_ROLES } from "@/lib/auth/permissions";
import type { Profile, Organisation, Branch } from "@/types/database";

interface AuthProviderProps {
  initialUser: Profile | null;
  initialOrganisation: Organisation | null;
  initialBranch: Branch | null;
  children: React.ReactNode;
}

/**
 * Hydrates the Zustand auth store with server-fetched session data.
 *
 * `currentBranch` handling:
 *   - Non-admin role → always lock to their home branch (initialBranch from
 *     the profile). Their persisted preference is overwritten so a
 *     temporarily-promoted user can't keep "All Branches" after demotion.
 *   - Admin role, no preference ever set → default to their home branch
 *     (initialBranch). New sign-ups and first-time-on-this-device admins
 *     land on Main Branch instead of All Branches. They can switch any
 *     time; the switcher marks `branchPreferenceSet = true` so refreshes
 *     stop stomping on the choice (including "All Branches").
 *   - Admin role, preference already set → keep whatever zustand-persist
 *     restored from localStorage.
 *   - Stale org → if the persisted branch belongs to a different org_id
 *     (e.g. the user signed into a new tenant on this device), clear the
 *     preference and re-seed with the new profile's home branch.
 */
export function AuthProvider({
  initialUser,
  initialOrganisation,
  initialBranch,
  children,
}: AuthProviderProps) {
  const setUser = useAuthStore((s) => s.setUser);
  const setOrganisation = useAuthStore((s) => s.setOrganisation);
  const seedDefaultBranch = useAuthStore((s) => s.seedDefaultBranch);
  const setLoading = useAuthStore((s) => s.setLoading);

  useEffect(() => {
    setUser(initialUser);
    setOrganisation(initialOrganisation);

    const role = initialUser?.role?.toLowerCase() ?? "";
    const isAdmin = ORG_ADMIN_ROLES.has(role);
    const { currentBranch: persisted, branchPreferenceSet } =
      useAuthStore.getState();
    const persistedFromAnotherOrg =
      persisted &&
      initialUser &&
      persisted.org_id !== initialUser.org_id;

    if (!isAdmin) {
      // Non-admins are pinned to their home branch — no switcher access.
      seedDefaultBranch(initialBranch);
    } else if (persistedFromAnotherOrg) {
      // Stale value from a different tenant. Wipe preference and seed
      // the fresh profile's home branch — user starts on Main Branch in
      // their new org, same as a fresh sign-up.
      useAuthStore.setState({ branchPreferenceSet: false });
      seedDefaultBranch(initialBranch);
    } else if (!branchPreferenceSet) {
      // Fresh admin — no explicit preference yet. Default to home branch.
      seedDefaultBranch(initialBranch);
    }
    // Else: admin with a real preference set → leave it alone.

    setLoading(false);
  }, [
    initialUser,
    initialOrganisation,
    initialBranch,
    setUser,
    setOrganisation,
    seedDefaultBranch,
    setLoading,
  ]);

  return <>{children}</>;
}

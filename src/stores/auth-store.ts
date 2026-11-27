import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Profile, Organisation, Branch } from "@/types/database";

/**
 * Auth store — holds the current user session context.
 * This is ephemeral UI state (Zustand), not server state (TanStack Query).
 *
 * Multi-tenant: the store always knows which org the user is operating in
 * and which branch they're scoped to.
 *
 * `currentBranch` semantics:
 *   - `null`        → "All Branches" view (org-wide). Available to org admins
 *                     only; non-admins are forced to their home branch by
 *                     AuthProvider on hydration.
 *   - Branch object → that branch is selected.
 *
 * Persistence: `currentBranch` and `impersonatedRole` survive reloads via
 * localStorage. Other fields (user, organisation) are re-hydrated by the
 * dashboard layout's server-rendered context on every page load.
 */
interface AuthState {
  user: Profile | null;
  organisation: Organisation | null;
  currentBranch: Branch | null;
  /**
   * True once the user has explicitly picked a branch (via the switcher).
   * Distinguishes "user chose All Branches" (`currentBranch = null` AND
   * this flag = true) from "we haven't set a default yet"
   * (`currentBranch = null` AND this flag = false). AuthProvider uses it
   * to seed new sign-ins to the home branch without stomping on later
   * user choices.
   */
  branchPreferenceSet: boolean;
  isAuthenticated: boolean;
  isLoading: boolean;
  /**
   * Owner/Admin-only "View as" preview. When set, usePermissions resolves
   * permissions as if the user had this role. Does NOT change the auth
   * session or any server-side authorisation — purely a UI preview to
   * sanity-check what employees see. Cleared on sign-out.
   */
  impersonatedRole: string | null;

  setUser: (user: Profile | null) => void;
  setOrganisation: (org: Organisation | null) => void;
  setCurrentBranch: (branch: Branch | null) => void;
  /** Internal setter used by AuthProvider to seed a default without
   *  marking the choice as user-driven. */
  seedDefaultBranch: (branch: Branch | null) => void;
  setLoading: (loading: boolean) => void;
  setImpersonatedRole: (role: string | null) => void;
  reset: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      organisation: null,
      currentBranch: null,
      branchPreferenceSet: false,
      isAuthenticated: false,
      isLoading: true,
      impersonatedRole: null,

      setUser: (user) => set({ user, isAuthenticated: !!user }),
      setOrganisation: (organisation) => set({ organisation }),
      // Any user-driven change flips the preference-set flag. From that
      // point on, refreshes respect the choice — including "All Branches".
      setCurrentBranch: (currentBranch) =>
        set({ currentBranch, branchPreferenceSet: true }),
      seedDefaultBranch: (currentBranch) => set({ currentBranch }),
      setLoading: (isLoading) => set({ isLoading }),
      setImpersonatedRole: (impersonatedRole) => set({ impersonatedRole }),

      reset: () =>
        set({
          user: null,
          organisation: null,
          currentBranch: null,
          branchPreferenceSet: false,
          isAuthenticated: false,
          isLoading: false,
          impersonatedRole: null,
        }),
    }),
    {
      name: "pos-auth",
      storage: createJSONStorage(() => localStorage),
      // Only the ephemeral *user choice* is persisted. User/org/profile
      // are re-fetched server-side on every page load — persisting them
      // would risk showing stale data after a role change or org switch.
      partialize: (state) => ({
        currentBranch: state.currentBranch,
        branchPreferenceSet: state.branchPreferenceSet,
        impersonatedRole: state.impersonatedRole,
      }),
    }
  )
);

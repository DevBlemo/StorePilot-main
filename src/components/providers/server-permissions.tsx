"use client";

import { createContext, useContext } from "react";
import type { RolePermissions } from "@/lib/auth/permissions";

/**
 * The permissions the server worked out for the person at the keyboard when
 * the back office loaded (lib/auth/guard.ts loadGuardedSession): the PIN
 * cashier punched in on a shared till, if there is one, else the signed-in
 * account. The client otherwise only knows the signed-in account, so a
 * cashier let into Expenses on a manager's tablet would see the manager's
 * menu. usePermissions narrows to this when it is a grant-only session.
 */
const ServerPermissionsContext = createContext<RolePermissions | null>(null);

export function ServerPermissionsProvider({
  value,
  children,
}: {
  value: RolePermissions;
  children: React.ReactNode;
}) {
  return <ServerPermissionsContext.Provider value={value}>{children}</ServerPermissionsContext.Provider>;
}

export function useServerPermissions(): RolePermissions | null {
  return useContext(ServerPermissionsContext);
}

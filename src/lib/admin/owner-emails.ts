import "server-only";
import { createServiceRoleClient } from "./service-client";

/**
 * Resolve the account-owner contact for a set of orgs — used across the admin
 * console to show *who* an organisation belongs to next to its name.
 *
 * Uses the service-role client: platform-admin pages are already gated, and a
 * tenant's profiles are otherwise hidden from the admin's own (RLS-scoped)
 * client unless a support session is open. This narrow read (org → owner
 * email) is a legitimate admin capability, so we bypass RLS deliberately.
 *
 * Prefers the org's `Owner` profile; falls back to the earliest-created
 * profile when no explicit Owner row exists.
 */
export type OwnerContact = { email: string | null; name: string | null };

export async function getOwnerContacts(
  orgIds: string[]
): Promise<Map<string, OwnerContact>> {
  const map = new Map<string, OwnerContact>();
  const ids = [...new Set(orgIds.filter(Boolean))];
  if (ids.length === 0) return map;

  const service = createServiceRoleClient();
  const { data } = await service
    .from("profiles")
    .select("org_id, email, first_name, last_name, role, created_at")
    .in("org_id", ids)
    .order("created_at", { ascending: true });

  const rows = (data ?? []) as Array<{
    org_id: string;
    email: string | null;
    first_name: string | null;
    last_name: string | null;
    role: string | null;
  }>;

  const ownerSet = new Set<string>();
  for (const r of rows) {
    const name = [r.first_name, r.last_name].filter(Boolean).join(" ") || null;
    // First profile seen (earliest) is the fallback; an Owner row wins and
    // locks the slot so a later non-owner can't overwrite it.
    if (!map.has(r.org_id)) map.set(r.org_id, { email: r.email, name });
    if (r.role === "Owner" && !ownerSet.has(r.org_id)) {
      map.set(r.org_id, { email: r.email, name });
      ownerSet.add(r.org_id);
    }
  }
  return map;
}

/** Convenience for a single org. */
export async function getOwnerContact(
  orgId: string
): Promise<OwnerContact | null> {
  return (await getOwnerContacts([orgId])).get(orgId) ?? null;
}

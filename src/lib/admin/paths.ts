/**
 * Where the platform-admin console lives.
 * ─────────────────────────────────────────────────────────────────────────────
 * Not /admin: that is the first path every scanner and curious visitor tries.
 * The console sits under a random, unlisted segment instead, and /admin is
 * an ordinary 404.
 *
 * This is DEFENCE IN DEPTH, not the defence. Knowing this path gets nobody
 * anything: every page and server action still requires a signed-in platform
 * admin with MFA verified in the last 4 hours (lib/admin/guard.ts), the
 * database enforces the same rule again (migration 00089), and production can
 * additionally restrict the console to its own hostname (proxy.ts,
 * STOREPILOT_ADMIN_HOST). The obscure path only removes the console from
 * casual discovery and automated /admin probing.
 *
 * To move it, rename the two route folders — src/app/<segment> and
 * src/app/(admin-auth)/<segment> — and change ADMIN_SEGMENT to match. Every
 * link, redirect and revalidation is built from here.
 *
 * Pure module (no server-only, no React) so the proxy, server code and client
 * components can all share it.
 */

export const ADMIN_SEGMENT = "ops-66qt1zcntlbizv";

/** "/ops-…" — the console's root. */
export const ADMIN_BASE = `/${ADMIN_SEGMENT}`;

/** A path inside the console: adminPath("/plans") → "/ops-…/plans". */
export function adminPath(sub = ""): string {
  if (!sub || sub === "/") return ADMIN_BASE;
  return `${ADMIN_BASE}${sub.startsWith("/") ? sub : `/${sub}`}`;
}

/** True for the console root and everything under it. */
export function isAdminPath(pathname: string): boolean {
  return pathname === ADMIN_BASE || pathname.startsWith(`${ADMIN_BASE}/`);
}

/** The pre-MFA pages — reachable before the full admin gate is cleared. */
export const ADMIN_AUTH_PATHS = [
  adminPath("/login"),
  adminPath("/setup-mfa"),
  adminPath("/verify-mfa"),
] as const;

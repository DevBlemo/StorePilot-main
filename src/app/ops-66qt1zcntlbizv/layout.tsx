import type { Metadata } from "next";
import { requireAdminMFA } from "@/lib/admin/guard";
import { loadActiveSupportSession } from "@/lib/admin/support-sessions";
import { AdminShell } from "@/components/admin/admin-shell";

export const metadata: Metadata = {
  title: { default: "Platform Admin", template: "%s · Platform Admin" },
  // Never indexed or followed (proxy.ts also sends X-Robots-Tag).
  robots: { index: false, follow: false, nocache: true },
};

/**
 * Platform-admin layout — server component gate.
 *
 * Auth + support-session data is fetched here (server); everything visual
 * lives in the client-side `AdminShell` so it can own the responsive
 * mobile-sidebar state and animation.
 *
 * The layout gate is the only place we redirect non-admins; individual
 * pages don't repeat the check (cheap, but adds noise). They DO call
 * requirePlatformAdmin() / requireAdminRole inside server actions for
 * defense-in-depth + tier checks.
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Full chain: signed in + platform admin + verified TOTP + fresh MFA.
  // Anything missing redirects to the appropriate step in /(admin-auth)/.
  const { admin, supabase } = await requireAdminMFA();

  // If a support session is open, fetch the target org's name so the
  // banner can show it. One extra cheap read per render; only fires
  // when a session is live.
  const supportSession = await loadActiveSupportSession();
  let supportTargetName: string | null = null;
  if (supportSession) {
    const { data } = await supabase
      .from("organisations")
      .select("name")
      .eq("id", supportSession.target_org_id)
      .maybeSingle();
    supportTargetName = (data as { name: string } | null)?.name ?? null;
  }

  // Unread enquiries drive the sidebar badge. Counted with head:true so the
  // rows never travel — the layout renders on every admin page and only the
  // number is needed.
  const { count: unreadCount } = await supabase
    .from("contact_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "new");

  return (
    <AdminShell
      admin={{ email: admin.email, role: admin.role }}
      supportSession={supportSession}
      supportTargetName={supportTargetName}
      unreadCount={unreadCount ?? 0}
    >
      {children}
    </AdminShell>
  );
}

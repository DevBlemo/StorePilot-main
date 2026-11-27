import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";

/**
 * Layout for /admin/login, /admin/setup-mfa, /admin/verify-mfa.
 *
 * Lives under the `(admin-auth)` route group so it does NOT inherit
 * the protected `app/admin/layout.tsx`. That's the whole point — these
 * pages have to be reachable BEFORE the admin has cleared the MFA gate.
 *
 * Visual: the customer sign-in frame, with its own headline and the amber
 * "Platform admin access" wording so an admin always knows which surface
 * they're about to operate on.
 */
export const metadata: Metadata = {
  title: { default: "Platform Admin", template: "%s · Platform Admin" },
  // Never indexed or followed (proxy.ts also sends X-Robots-Tag).
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminAuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthShell headline={["Platform", "admin", "access"]}>
      <div className="mb-6 flex items-center justify-center gap-2 text-warning">
        <ShieldAlert className="h-5 w-5" />
        <span className="type-label">
          Platform admin access
        </span>
      </div>
      {children}
      <p className="mt-6 text-center text-xs text-muted-foreground">
        This area is restricted to StorePilot platform operators. Every
        action is logged.
      </p>
    </AuthShell>
  );
}

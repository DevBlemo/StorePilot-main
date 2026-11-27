import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdminPreMfa } from "@/lib/admin/guard";
import { AdminVerifyMfaClient } from "@/components/admin/admin-verify-mfa-client";
import { adminPath } from "@/lib/admin/paths";

export const metadata: Metadata = { title: "Verify authenticator" };

/**
 * TOTP challenge page. Reached:
 *   - From /admin/login when the user has an existing verified factor.
 *   - From any protected /admin/* page when the 4-hour MFA window has
 *     elapsed (layout redirect).
 *
 * If the admin has NO verified factor, route them to setup-mfa instead.
 */
export default async function AdminVerifyMfaPage() {
  const { supabase } = await requirePlatformAdminPreMfa();

  const { data: factors } = await supabase.auth.mfa.listFactors();
  // `data.totp` is already verified-only. Empty → no factor → enrol.
  const verified = factors?.totp ?? [];
  if (verified.length === 0) {
    redirect(adminPath("/setup-mfa"));
  }

  // Use the most recently created verified factor. In practice admins
  // have exactly one TOTP factor; the array handles edge cases (e.g.
  // re-enrolment leaving a residue).
  const factor = verified[verified.length - 1];

  // Surface how many recovery codes the user has left, so they know if
  // they're running low.
  const { count: codesLeft } = await supabase
    .from("platform_admin_recovery_codes")
    .select("id", { count: "exact", head: true })
    .is("used_at", null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Enter your authenticator code</CardTitle>
        <p className="text-sm text-muted-foreground">
          Open your authenticator app and type the 6-digit code for
          StorePilot Admin.
        </p>
      </CardHeader>
      <CardContent>
        <AdminVerifyMfaClient factorId={factor.id} recoveryCodesLeft={codesLeft ?? 0} />
      </CardContent>
    </Card>
  );
}

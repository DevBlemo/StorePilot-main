import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdminPreMfa } from "@/lib/admin/guard";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { AdminSetupMfaClient } from "@/components/admin/admin-setup-mfa-client";
import { adminPath } from "@/lib/admin/paths";

export const metadata: Metadata = { title: "Set up authenticator" };

/**
 * TOTP enrolment page.
 *
 * Flow on every load:
 *   1. requirePlatformAdminPreMfa — must be signed in as a platform admin
 *      (no MFA required yet; this is the page that establishes MFA).
 *   2. If a verified TOTP factor already exists, redirect to verify-mfa.
 *      The user shouldn't be here.
 *   3. Otherwise: unenrol any stale unverified factor (a left-over
 *      from a previous abandoned setup), then enrol a fresh one.
 *   4. Hand the QR + secret to the client component which drives the
 *      verify step.
 */
export default async function AdminSetupMfaPage() {
  const { supabase } = await requirePlatformAdminPreMfa();

  // Inspect current factor state. `data.totp` is narrowed by Supabase
  // to verified TOTP factors only; abandoned (unverified) factors live
  // under `data.all` with status === 'unverified'.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const verifiedTotp = factors?.totp ?? [];
  if (verifiedTotp.length > 0) {
    redirect(adminPath("/verify-mfa"));
  }

  // Clean up any abandoned unverified factor before issuing a fresh one.
  const unverifiedTotp = (factors?.all ?? []).filter(
    (f) => f.factor_type === "totp" && f.status === "unverified"
  );
  for (const factor of unverifiedTotp) {
    await supabase.auth.mfa.unenroll({ factorId: factor.id });
  }

  const { data: enrol, error: enrolError } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `StorePilot Admin · ${new Date().toISOString().slice(0, 10)}`,
  });

  if (enrolError || !enrol) {
    if (enrolError) console.error("[setup-mfa] enroll failed:", enrolError);
    return (
      <Card>
        <CardHeader>
          <CardTitle>Could not start MFA enrolment</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            {friendlyErrorMessage(
              enrolError,
              "We couldn't start authenticator setup. Please refresh and try again."
            )}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <AdminSetupMfaClient
      factorId={enrol.id}
      qrCodeDataUrl={enrol.totp.qr_code}
      secret={enrol.totp.secret}
    />
  );
}

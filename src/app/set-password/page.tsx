import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSessionContext } from "@/lib/auth/session";
import { AuthShell } from "@/components/auth/auth-shell";
import { SetPasswordForm } from "@/components/auth/set-password-form";
import { BrandLockup } from "@/components/brand/logo";

export const metadata: Metadata = { title: "Set your password" };

export default async function SetPasswordPage() {
  // Must be authenticated to be here. If they're already past the
  // forced-change gate, send them home — no point making them set a
  // new password when they didn't ask to.
  const session = await getSessionContext();
  if (!session.user) redirect("/login");
  if (!session.user.must_change_password) redirect("/overview");

  return (
    <AuthShell>
      <div className="space-y-6">
        <div className="flex items-center gap-2 lg:hidden">
          <BrandLockup size={34} textClassName="text-xl" />
        </div>

        <div>
          <h1 className="text-2xl font-bold text-foreground">
            Welcome, {session.user.first_name}
          </h1>
          <p className="text-sm text-muted-foreground">
            Set a password you&apos;ll remember. You won&apos;t need the temporary one again.
          </p>
        </div>

        <SetPasswordForm />
      </div>
    </AuthShell>
  );
}

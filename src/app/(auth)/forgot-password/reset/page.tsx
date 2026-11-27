import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PasswordResetNewForm } from "@/components/auth/password-reset-new-form";
import { BrandLockup } from "@/components/brand/logo";
import { guardResetStep } from "@/lib/auth/password-reset";

export const metadata: Metadata = {
  title: "Choose a new password",
};

export default async function ResetPasswordPage() {
  const bounceTo = await guardResetStep();
  if (bounceTo) redirect(bounceTo);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 lg:hidden">
        <BrandLockup size={34} textClassName="text-xl" />
      </div>

      <div>
        <h1 className="text-2xl font-bold text-foreground">Choose a new password</h1>
        <p className="text-sm text-muted-foreground">
          Pick something at least 8 characters. You&apos;ll use this to sign
          in from now on.
        </p>
      </div>

      <PasswordResetNewForm />
    </div>
  );
}

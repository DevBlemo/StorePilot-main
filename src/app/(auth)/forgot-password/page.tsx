import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { BrandLockup } from "@/components/brand/logo";

export const metadata: Metadata = {
  title: "Forgot Password",
};

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 lg:hidden">
        <BrandLockup size={34} textClassName="text-xl" />
      </div>

      <div>
        <h1 className="text-2xl font-bold text-foreground">Forgot password</h1>
        <p className="text-sm text-muted-foreground">
          Enter the email tied to your account. If we find it, we&apos;ll send
          a 6-digit code so you can choose a new password.
        </p>
      </div>

      {error === "expired" && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>
            That reset code expired before you finished. Request a new one
            below.
          </span>
        </div>
      )}

      <ForgotPasswordForm />

      <p className="text-center text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link
          href="/login"
          className="font-medium text-primary hover:underline"
        >
          Back to sign in
        </Link>
      </p>
    </div>
  );
}

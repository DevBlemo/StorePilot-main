import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { PasswordResetOtpForm } from "@/components/auth/password-reset-otp-form";
import { BrandLockup } from "@/components/brand/logo";
import {
  guardVerifyStep,
  getCurrentResetEmail,
} from "@/lib/auth/password-reset";

export const metadata: Metadata = {
  title: "Verify your code",
};

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"*".repeat(Math.max(0, local.length - visible.length))}@${domain}`;
}

export default async function VerifyOtpPage() {
  const bounceTo = await guardVerifyStep();
  if (bounceTo) redirect(bounceTo);

  const email = await getCurrentResetEmail();
  const maskedEmail = email ? maskEmail(email) : "your inbox";

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 lg:hidden">
        <BrandLockup size={34} textClassName="text-xl" />
      </div>

      <div>
        <h1 className="text-2xl font-bold text-foreground">Enter your code</h1>
        <p className="text-sm text-muted-foreground">
          Check your email for a 6-digit verification code.
        </p>
      </div>

      <PasswordResetOtpForm
        maskedEmail={maskedEmail}
        senderAddress={process.env.RESEND_FROM_EMAIL ?? "your StorePilot sender"}
      />

      <p className="text-center text-sm text-muted-foreground">
        Wrong email?{" "}
        <Link
          href="/forgot-password"
          className="font-medium text-primary hover:underline"
        >
          Start over
        </Link>
      </p>
    </div>
  );
}

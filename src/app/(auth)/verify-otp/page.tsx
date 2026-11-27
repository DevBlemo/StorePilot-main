import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { SignupOtpForm } from "@/components/auth/signup-otp-form";
import { BrandLockup } from "@/components/brand/logo";
import {
  guardSignupVerifyStep,
  getCurrentSignupEmail,
} from "@/lib/auth/signup-otp";

export const metadata: Metadata = {
  title: "Verify your email",
};

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"*".repeat(Math.max(0, local.length - visible.length))}@${domain}`;
}

export default async function VerifyOtpPage() {
  const bounceTo = await guardSignupVerifyStep();
  if (bounceTo) redirect(bounceTo);

  const email = await getCurrentSignupEmail();
  const maskedEmail = email ? maskEmail(email) : "your inbox";

  return (
    <div className="space-y-6">
      {/* Mobile logo */}
      <div className="flex items-center gap-2 lg:hidden">
        <BrandLockup size={34} textClassName="text-xl" />
      </div>

      <div>
        <h1 className="text-2xl font-bold text-foreground">Enter your code</h1>
        <p className="text-sm text-muted-foreground">
          Check your email for a 6-digit verification code.
        </p>
      </div>

      <SignupOtpForm
        maskedEmail={maskedEmail}
        senderAddress={process.env.RESEND_FROM_EMAIL ?? "your StorePilot sender"}
      />

      <Link
        href="/register"
        className="flex items-center justify-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="h-3 w-3" />
        Back to sign up
      </Link>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "@/components/auth/register-form";
import { BrandLockup } from "@/components/brand/logo";
import { findPublicPlanByCode } from "@/lib/billing/public-plans";
import type { BillingCycle } from "@/types/database";

export const metadata: Metadata = {
  title: "Create account",
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; cycle?: string }>;
}) {
  const sp = await searchParams;
  const cycle: BillingCycle = sp.cycle === "yearly" ? "yearly" : "monthly";
  const plan = sp.plan ? await findPublicPlanByCode(sp.plan) : null;

  return (
    <div className="space-y-6">
      {/* Mobile logo */}
      <div className="flex items-center gap-2 lg:hidden">
        <BrandLockup size={34} textClassName="text-xl" />
      </div>

      <div>
        <h1 className="text-2xl font-bold text-foreground">
          Create your account
        </h1>
        <p className="text-sm text-muted-foreground">
          {plan
            ? `You're starting on the ${plan.label} plan. Set up your business to continue.`
            : "Set up your business on StorePilot"}
        </p>
      </div>

      <RegisterForm
        selectedPlanCode={plan?.code ?? null}
        selectedCycle={cycle}
      />

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-primary hover:underline"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}

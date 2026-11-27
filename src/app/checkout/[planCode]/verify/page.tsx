import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { findPublicPlanByCode } from "@/lib/billing/public-plans";
import { getPaymentAttemptStatus } from "@/lib/billing/subscription-checkout";
import { CheckoutVerifyPoller } from "@/components/billing/checkout-verify-poller";

/**
 * Return URL the gateway sends the user back to after a payment attempt.
 * The redirect here is browser-only — the actual subscription is provisioned
 * by the webhook (see /api/webhooks/payments/[provider]). This page polls
 * the payment_attempts row until it flips to succeeded/failed.
 */
export default async function CheckoutVerifyPage({
  params,
  searchParams,
}: {
  params: Promise<{ planCode: string }>;
  searchParams: Promise<{ ref?: string; reference?: string }>;
}) {
  const { planCode } = await params;
  const sp = await searchParams;
  // Our merchant reference arrives as `ref`; `reference` (the HPN code) is
  // what Harpoon appends. Prefer ours, fall back for older links.
  const reference = sp.ref ?? sp.reference;

  if (!reference) {
    redirect(`/checkout/${planCode}`);
  }

  const plan = await findPublicPlanByCode(planCode);
  const initial = await getPaymentAttemptStatus(reference);

  // No matching attempt — most likely a stale return URL or someone visiting
  // directly. Send them back to the checkout page so they can retry.
  if (!initial) {
    return (
      <Shell title="We couldn't find that payment">
        <p className="text-sm text-muted-foreground">
          That payment reference doesn&apos;t match any attempt on our end.
          Start over and we&apos;ll get you sorted.
        </p>
        <Button asChild className="mt-4" variant="outline">
          <Link href={`/checkout/${planCode}`}>Back to checkout</Link>
        </Button>
      </Shell>
    );
  }

  if (initial.status === "succeeded") {
    redirect("/overview");
  }

  return (
    <Shell title={plan ? `Activating ${plan.label}` : "Verifying your payment"}>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Hang tight…</CardTitle>
        </CardHeader>
        <CardContent>
          <CheckoutVerifyPoller reference={reference} planCode={planCode} />
        </CardContent>
      </Card>
    </Shell>
  );
}

function Shell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-muted/30 py-8 sm:py-12">
      <div className="mx-auto max-w-xl space-y-6 px-4">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        {children}
      </div>
    </div>
  );
}

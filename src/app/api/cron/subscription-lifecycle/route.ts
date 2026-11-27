import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceRoleClient } from "@/lib/admin/service-client";
import { siteUrl } from "@/lib/billing/gateway";
import { sendEmail } from "@/lib/email/send";
import { SubscriptionExpiryReminderEmail } from "@/lib/email/templates/subscription-expiry-reminder";

export const dynamic = "force-dynamic";

/**
 * Daily subscription lifecycle cron.
 *
 *   1. sweep_subscription_lifecycle() — moves active→past_due(+3d grace),
 *      past_due(after grace)→expired, lapsed trialing/canceled→expired.
 *   2. Sends the "expires in 7 days" reminder to orgs whose active period
 *      ends 6–7 days out (once per period, idempotent via
 *      record_subscription_reminder).
 *
 * Protected by CRON_SECRET. Vercel Cron sends it as `Authorization: Bearer
 * <CRON_SECRET>`; `?secret=` is accepted for manual runs.
 *
 * Schedule: see vercel.json (daily). Uses the service role — cross-tenant.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured" },
      { status: 503 }
    );
  }
  const auth = request.headers.get("authorization");
  const qsSecret = request.nextUrl.searchParams.get("secret");
  if (auth !== `Bearer ${secret}` && qsSecret !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const service = createServiceRoleClient();

  // 1. Advance the lifecycle state machine.
  const { data: sweep, error: sweepError } = await service.rpc(
    "sweep_subscription_lifecycle"
  );
  if (sweepError) {
    console.error("[cron] sweep_subscription_lifecycle failed", sweepError);
  }

  // 2. Seven-day-out reminders. Window: (now+6d, now+7d].
  const now = Date.now();
  const from = new Date(now + 6 * 86_400_000).toISOString();
  const to = new Date(now + 7 * 86_400_000).toISOString();

  const { data: dueSubs, error: dueError } = await service
    .from("subscriptions")
    .select("org_id, current_period_end, plan:plans(code, label)")
    .eq("status", "active")
    .gt("current_period_end", from)
    .lte("current_period_end", to);

  if (dueError) {
    console.error("[cron] reminder query failed", dueError);
  }

  let reminded = 0;
  for (const sub of dueSubs ?? []) {
    const periodEnd = sub.current_period_end as string;
    const orgId = sub.org_id as string;

    // Idempotent — only true the first time for this period.
    const { data: fresh } = await service.rpc("record_subscription_reminder", {
      p_org_id: orgId,
      p_kind: "expiry7d",
      p_period_end: periodEnd,
    });
    if (fresh !== true) continue;

    const owner = await loadOrgOwner(service, orgId);
    const org = await loadOrgName(service, orgId);
    if (!owner?.email) continue;

    const plan = (sub as { plan?: { code?: string; label?: string } }).plan;
    const planCode = plan?.code ?? "";
    const expiryDate = new Date(periodEnd).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    const result = await sendEmail({
      to: owner.email,
      subject: `Your StorePilot subscription renews on ${expiryDate}`,
      template: SubscriptionExpiryReminderEmail({
        firstName: owner.firstName || "there",
        businessName: org || "your business",
        planLabel: plan?.label || "current",
        expiryDate,
        renewUrl: planCode
          ? `${siteUrl()}/checkout/${planCode}`
          : `${siteUrl()}/settings/billing`,
      }),
      tags: [
        { name: "category", value: "billing" },
        { name: "type", value: "expiry_reminder" },
      ],
    });
    if (result.ok) reminded += 1;
  }

  return NextResponse.json({
    ok: true,
    swept: (sweep as { counts?: unknown } | null)?.counts ?? null,
    reminded,
  });
}

async function loadOrgOwner(
  service: ReturnType<typeof createServiceRoleClient>,
  orgId: string
): Promise<{ email: string; firstName: string } | null> {
  const { data } = await service
    .from("profiles")
    .select("email, first_name, role")
    .eq("org_id", orgId)
    .eq("is_active", true)
    .order("role", { ascending: true })
    .limit(50);

  const rows = (data ?? []) as Array<{
    email: string | null;
    first_name: string | null;
    role: string | null;
  }>;
  const owner =
    rows.find((r) => r.role === "Owner") ??
    rows.find((r) => r.role === "Administrator") ??
    rows[0];
  if (!owner?.email) return null;
  return { email: owner.email, firstName: owner.first_name ?? "" };
}

async function loadOrgName(
  service: ReturnType<typeof createServiceRoleClient>,
  orgId: string
): Promise<string | null> {
  const { data } = await service
    .from("organisations")
    .select("name")
    .eq("id", orgId)
    .maybeSingle();
  return (data?.name as string | undefined) ?? null;
}

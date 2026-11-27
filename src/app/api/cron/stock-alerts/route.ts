import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { dispatchStockAlerts } from "@/lib/notifications/stock-dispatch";

export const dynamic = "force-dynamic";

/**
 * Stock alert drain.
 *
 * Detection happens in the database — the `stock_alert_trigger` on
 * `inventory` writes an outbox row the moment a product crosses its reorder
 * point or hits zero, from whichever of the fifteen stock-writing code paths
 * caused it. This endpoint is the other half: it claims those rows, groups
 * them into one email per organisation / branch / level, sends, and records
 * the outcome.
 *
 * Runs every 15 minutes (see vercel.json). Nothing about correctness depends
 * on that interval — events accumulate safely in the queue, and a run that
 * fails simply leaves them for the next one, up to five attempts. A longer
 * interval only makes alerts less prompt.
 *
 * Protected by CRON_SECRET, sent as `Authorization: Bearer <CRON_SECRET>`;
 * `?secret=` is accepted for manual runs, matching
 * /api/cron/subscription-lifecycle.
 *
 * Scheduled by pg_cron in Supabase (migration 00086), not by vercel.json.
 * Vercel's Hobby plan permits only once-daily crons and rejects the whole
 * DEPLOYMENT over a shorter one, so a quarter-hourly entry there stopped
 * every commit shipping. Postgres holds the clock instead; this endpoint is
 * unchanged.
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

  try {
    const summary = await dispatchStockAlerts();
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[cron] stock-alerts failed", message);
    // Claimed-but-unfinished events stay in 'processing' and are returned to
    // the queue by the next run's reclaim window, so a crash here loses
    // nothing — it only delays.
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

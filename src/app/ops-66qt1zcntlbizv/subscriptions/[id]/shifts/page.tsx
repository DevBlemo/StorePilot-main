import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { loadTenantViewerContext } from "@/lib/admin/tenant-viewer";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { SessionRequired } from "@/components/admin/session-required";
import { adminPath } from "@/lib/admin/paths";

export const metadata = { title: "Shifts · Tenant" };

/**
 * Tenant till-and-attendance viewer: shifts, cash drawer movements and the
 * time clock. None of these had an admin surface, and they are the three
 * places a cash discrepancy actually shows up — a variance on close, a
 * pay-out nobody recorded, or hours that don't match the shift.
 *
 * Read-only. Cash variance is the headline because it is the number support
 * gets called about.
 */

const VIEWS = ["shifts", "cash", "timeclock"] as const;
type View = (typeof VIEWS)[number];

const VIEW_LABEL: Record<View, string> = {
  shifts: "Shifts",
  cash: "Cash movements",
  timeclock: "Time clock",
};

const ROW_LIMIT = 100;

function money(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return `GH₵ ${Number(n).toLocaleString("en-GH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function stamp(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("en-GH") : "—";
}

function person(p: { first_name: string; last_name: string } | null): string {
  if (!p) return "—";
  return `${p.first_name} ${p.last_name}`.trim() || "—";
}

function duration(minutes: number | null): string {
  if (minutes === null || minutes === undefined) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

type Named = { name: string } | null;
type Person = { first_name: string; last_name: string } | null;

const MOVEMENT_TONE: Record<string, "success" | "warning" | "destructive" | "secondary"> = {
  pay_in: "success",
  pay_out: "warning",
  drop: "secondary",
  refund: "destructive",
};

export default async function OrgShiftsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await loadTenantViewerContext(id);

  const view: View = VIEWS.includes(sp.view as View) ? (sp.view as View) : "shifts";

  type ShiftRow = {
    id: string; opened_at: string; closed_at: string | null;
    opening_cash: number | null; closing_cash: number | null;
    expected_cash: number | null; variance: number | null; notes: string | null;
    branch: Named; cashier: Person;
  };
  type CashRow = {
    id: string; type: string; amount: number; reason: string | null;
    notes: string | null; created_at: string; branch: Named; recorder: Person;
  };
  type ClockRow = {
    id: string; clocked_in_at: string; clocked_out_at: string | null;
    total_minutes: number | null; is_manual: boolean; notes: string | null;
    branch: Named; employee: Person; manual_by: Person;
  };

  let shifts: ShiftRow[] = [];
  let cash: CashRow[] = [];
  let clock: ClockRow[] = [];
  let loadError: string | null = null;

  if (ctx.sessionActive) {
    if (view === "shifts") {
      const { data, error } = await ctx.supabase
        .from("shifts")
        .select(
          `id, opened_at, closed_at, opening_cash, closing_cash, expected_cash,
           variance, notes, branch:branch_id(name),
           cashier:profiles!shifts_cashier_id_fkey(first_name, last_name)`
        )
        .eq("org_id", ctx.orgId)
        .order("opened_at", { ascending: false })
        .limit(ROW_LIMIT);
      if (error) loadError = error.message;
      shifts = (data as unknown as ShiftRow[] | null) ?? [];
    }

    if (view === "cash") {
      const { data, error } = await ctx.supabase
        .from("cash_movements")
        .select(
          `id, type, amount, reason, notes, created_at, branch:branch_id(name),
           recorder:profiles!cash_movements_recorded_by_fkey(first_name, last_name)`
        )
        .eq("org_id", ctx.orgId)
        .order("created_at", { ascending: false })
        .limit(ROW_LIMIT);
      if (error) loadError = error.message;
      cash = (data as unknown as CashRow[] | null) ?? [];
    }

    if (view === "timeclock") {
      const { data, error } = await ctx.supabase
        .from("time_clock_entries")
        .select(
          `id, clocked_in_at, clocked_out_at, total_minutes, is_manual, notes,
           branch:branch_id(name),
           employee:profiles!time_clock_entries_employee_id_fkey(first_name, last_name),
           manual_by:profiles!time_clock_entries_manual_by_fkey(first_name, last_name)`
        )
        .eq("org_id", ctx.orgId)
        .order("clocked_in_at", { ascending: false })
        .limit(ROW_LIMIT);
      if (error) loadError = error.message;
      clock = (data as unknown as ClockRow[] | null) ?? [];
    }
  }

  // Variance is what support is usually chasing, so surface the shape of it
  // rather than making them scan the column.
  const closedShifts = shifts.filter((s) => s.closed_at !== null);
  const shortShifts = closedShifts.filter((s) => (s.variance ?? 0) < 0);
  const totalVariance = closedShifts.reduce((sum, s) => sum + (s.variance ?? 0), 0);

  const base = adminPath(`/subscriptions/${ctx.subscriptionId}/shifts`);

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={ctx.subscriptionId}
        orgName={ctx.orgName}
        orgSlug={ctx.orgSlug}
        active="shifts"
        sessionActive={ctx.sessionActive}
      />

      {!ctx.sessionActive ? (
        <SessionRequired
          subscriptionId={ctx.subscriptionId}
          subject="till and attendance records"
        />
      ) : (
        <>
          {view === "shifts" && closedShifts.length > 0 && (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
              <Card>
                <CardContent className="p-4">
                  <p className="type-label text-muted-foreground">
                    Closed shifts in view
                  </p>
                  <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{closedShifts.length}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="type-label text-muted-foreground">
                    Net cash variance
                  </p>
                  <p
                    className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${
                      totalVariance < 0 ? "text-destructive" : "text-success"
                    }`}
                  >
                    {money(totalVariance)}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="type-label text-muted-foreground">
                    Shifts closing short
                  </p>
                  <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{shortShifts.length}</p>
                </CardContent>
              </Card>
            </div>
          )}

          <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden">
            {VIEWS.map((v) => (
              <Link
                key={v}
                href={v === "shifts" ? base : `${base}?view=${v}`}
                className={`relative -mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                  view === v
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {VIEW_LABEL[v]}
              </Link>
            ))}
          </nav>

          {loadError && (
            <Card className="border-destructive/30 bg-danger-subtle">
              <CardContent className="p-4 text-sm">
                Couldn&apos;t load these records: {loadError}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="p-0">
              <div className="sp-table-scroll">
                {view === "shifts" && (
                  <table className="w-full min-w-4xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Opened</th>
                        <th className="px-4 py-2">Closed</th>
                        <th className="px-4 py-2">Cashier</th>
                        <th className="px-4 py-2">Branch</th>
                        <th className="px-4 py-2 text-right">Float</th>
                        <th className="px-4 py-2 text-right">Expected</th>
                        <th className="px-4 py-2 text-right">Counted</th>
                        <th className="px-4 py-2 text-right">Variance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {shifts.map((s) => {
                        const open = s.closed_at === null;
                        const v = s.variance;
                        return (
                          <tr key={s.id}>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {stamp(s.opened_at)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {open ? (
                                <Badge variant="warning">Open</Badge>
                              ) : (
                                stamp(s.closed_at)
                              )}
                            </td>
                            <td className="px-4 py-2.5">{person(s.cashier)}</td>
                            <td className="px-4 py-2.5">{s.branch?.name ?? "—"}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {money(s.opening_cash)}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {money(s.expected_cash)}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {money(s.closing_cash)}
                            </td>
                            <td
                              className={`px-4 py-2.5 text-right font-medium tabular-nums ${
                                v === null || v === undefined
                                  ? ""
                                  : v < 0
                                    ? "text-destructive"
                                    : v > 0
                                      ? "text-success"
                                      : ""
                              }`}
                            >
                              {money(v)}
                            </td>
                          </tr>
                        );
                      })}
                      {shifts.length === 0 && <EmptyRow colSpan={8} what="shifts" />}
                    </tbody>
                  </table>
                )}

                {view === "cash" && (
                  <table className="w-full min-w-3xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">When</th>
                        <th className="px-4 py-2">Type</th>
                        <th className="px-4 py-2">Reason</th>
                        <th className="px-4 py-2">Branch</th>
                        <th className="px-4 py-2">Recorded by</th>
                        <th className="px-4 py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {cash.map((c) => (
                        <tr key={c.id}>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            {stamp(c.created_at)}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge variant={MOVEMENT_TONE[c.type] ?? "secondary"}>
                              {c.type.replace(/_/g, " ")}
                            </Badge>
                          </td>
                          <td className="max-w-64 px-4 py-2.5">
                            <p>{c.reason ?? "—"}</p>
                            {c.notes && (
                              <p className="text-xs text-muted-foreground">{c.notes}</p>
                            )}
                          </td>
                          <td className="px-4 py-2.5">{c.branch?.name ?? "—"}</td>
                          <td className="px-4 py-2.5">{person(c.recorder)}</td>
                          <td className="px-4 py-2.5 text-right font-medium tabular-nums">
                            {money(c.amount)}
                          </td>
                        </tr>
                      ))}
                      {cash.length === 0 && (
                        <EmptyRow colSpan={6} what="cash drawer movements" />
                      )}
                    </tbody>
                  </table>
                )}

                {view === "timeclock" && (
                  <table className="w-full min-w-3xl text-sm">
                    <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">Employee</th>
                        <th className="px-4 py-2">Branch</th>
                        <th className="px-4 py-2">Clocked in</th>
                        <th className="px-4 py-2">Clocked out</th>
                        <th className="px-4 py-2">Entry</th>
                        <th className="px-4 py-2 text-right">Hours</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {clock.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-2.5 font-medium text-foreground">
                            {person(c.employee)}
                          </td>
                          <td className="px-4 py-2.5">{c.branch?.name ?? "—"}</td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            {stamp(c.clocked_in_at)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            {c.clocked_out_at ? (
                              stamp(c.clocked_out_at)
                            ) : (
                              <Badge variant="warning">Still clocked in</Badge>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            {c.is_manual ? (
                              <>
                                <Badge variant="secondary">Manual</Badge>
                                {c.manual_by && (
                                  <p className="mt-0.5 text-xs text-muted-foreground">
                                    by {person(c.manual_by)}
                                  </p>
                                )}
                              </>
                            ) : (
                              <span className="text-muted-foreground">Clocked</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            {duration(c.total_minutes)}
                          </td>
                        </tr>
                      ))}
                      {clock.length === 0 && (
                        <EmptyRow colSpan={6} what="time clock entries" />
                      )}
                    </tbody>
                  </table>
                )}
              </div>
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                Showing up to the {ROW_LIMIT} most recent records.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function EmptyRow({ colSpan, what }: { colSpan: number; what: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-12 text-center text-muted-foreground">
        This organisation has no {what}.
      </td>
    </tr>
  );
}

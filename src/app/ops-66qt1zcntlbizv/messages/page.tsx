import Link from "next/link";
import { Inbox, Mail } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { ContactRowActions } from "@/components/admin/contact-row-actions";
import { parseTableParams, buildSearchClause, pageCountFor } from "@/lib/admin/table-query";
import { AdminTableSearch, AdminPagination } from "@/components/admin/admin-table-controls";
import { adminPath } from "@/lib/admin/paths";

export const metadata = { title: "Enquiries" };

/**
 * Inbox for enquiries submitted through the marketing contact form.
 *
 * Threaded as a list of expandable cards rather than a table: a message is
 * the point of the record, and a message does not fit in a table cell. The
 * columns that would matter — who, when, status — are the card header.
 */

type Request = {
  id: string;
  name: string;
  email: string;
  business_name: string | null;
  phone: string | null;
  message: string;
  topic: string | null;
  plan_code: string | null;
  status: string;
  admin_notes: string | null;
  created_at: string;
  read_at: string | null;
  responded_at: string | null;
  resolved_at: string | null;
};

const FILTERS = [
  { key: "inbox", label: "Inbox", statuses: ["new", "read"] },
  { key: "new", label: "Unread", statuses: ["new"] },
  { key: "responded", label: "Responded", statuses: ["responded"] },
  { key: "resolved", label: "Resolved", statuses: ["resolved"] },
  { key: "spam", label: "Spam", statuses: ["spam"] },
  { key: "all", label: "All", statuses: [] },
] as const;

const STATUS_STYLE: Record<string, string> = {
  new: "border-primary/60 bg-primary/10 text-foreground",
  read: "border-transparent bg-warning-subtle text-warning",
  responded: "border-transparent bg-info-subtle text-info",
  resolved: "border-transparent bg-success-subtle text-success",
  spam: "text-muted-foreground",
};

export default async function AdminMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; filter?: string }>;
}) {
  const { supabase } = await requirePlatformAdmin();
  const sp = await searchParams;
  const table = parseTableParams(sp);
  const filter = FILTERS.find((f) => f.key === sp.filter) ?? FILTERS[0];

  let query = supabase
    .from("contact_requests")
    .select(
      "id, name, email, business_name, phone, message, topic, plan_code, status, admin_notes, created_at, read_at, responded_at, resolved_at",
      { count: "exact" }
    );

  if (filter.statuses.length) query = query.in("status", filter.statuses);

  const clause = buildSearchClause(table.q, {
    text: ["name", "email", "business_name", "phone", "message", "topic", "plan_code"],
    uuid: ["id"],
  });
  if (clause) query = query.or(clause);

  const [{ data, count }, counts] = await Promise.all([
    query.order("created_at", { ascending: false }).range(table.from, table.to),
    // Per-status tallies for the filter chips, independent of the current
    // filter — a chip that only counts what is already on screen is useless.
    supabase.from("contact_requests").select("status"),
  ]);

  const requests = (data as Request[] | null) ?? [];
  const total = count ?? 0;

  const tally = new Map<string, number>();
  for (const row of (counts.data as { status: string }[] | null) ?? []) {
    tally.set(row.status, (tally.get(row.status) ?? 0) + 1);
  }
  const countFor = (statuses: readonly string[]) =>
    statuses.length === 0
      ? [...tally.values()].reduce((a, b) => a + b, 0)
      : statuses.reduce((sum, s) => sum + (tally.get(s) ?? 0), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Mail className="h-5 w-5" />
          Enquiries
        </h1>
        <p className="text-sm text-muted-foreground">
          Messages sent through the contact form on the marketing site.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => {
          const n = countFor(f.statuses);
          const active = f.key === filter.key;
          return (
            <Link
              key={f.key}
              href={adminPath(`/messages${f.key === "inbox" ? "" : `?filter=${f.key}`}`)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs transition-colors sm:py-1.5 ${
                active
                  ? "border-primary bg-primary/10 font-medium text-foreground"
                  : "text-muted-foreground hover:bg-accent/40"
              }`}
            >
              {f.label}
              {n > 0 && (
                <span
                  className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                    f.key === "new"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {n}
                </span>
              )}
            </Link>
          );
        })}
      </div>

      <div className="max-w-md">
        <AdminTableSearch
          placeholder="Search name, email, business, message…"
          hint="Searches the sender's details and the message body."
        />
      </div>

      {requests.length === 0 ? (
        <EmptyState
          icon={<Inbox />}
          title={table.q ? "No enquiries found" : "Nothing waiting"}
          description={
            table.q
              ? `No enquiries match “${table.q}”.`
              : filter.key === "inbox"
                ? "New enquiries will appear here."
                : `No ${filter.label.toLowerCase()} enquiries.`
          }
        />
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <Card key={r.id} className={r.status === "new" ? "border-primary/40" : undefined}>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {r.name}
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${STATUS_STYLE[r.status] ?? ""}`}
                      >
                        {r.status}
                      </Badge>
                      {r.topic && (
                        <Badge variant="outline" className="text-[10px]">
                          {r.topic}
                        </Badge>
                      )}
                      {r.plan_code && (
                        <Badge variant="outline" className="text-[10px]">
                          {r.plan_code}
                        </Badge>
                      )}
                    </p>
                    <p className="break-words text-xs text-muted-foreground">
                      <a href={`mailto:${r.email}`} className="break-all hover:underline">
                        {r.email}
                      </a>
                      {r.phone && ` · ${r.phone}`}
                      {r.business_name && ` · ${r.business_name}`}
                    </p>
                  </div>
                  <div className="shrink-0 text-[11px] text-muted-foreground sm:text-right">
                    <div>{new Date(r.created_at).toLocaleString()}</div>
                    {/* How long it waited, which is the number a queue is
                        judged on — not merely when it arrived. */}
                    {r.read_at && <div>read {new Date(r.read_at).toLocaleDateString()}</div>}
                    {r.responded_at && (
                      <div>replied {new Date(r.responded_at).toLocaleDateString()}</div>
                    )}
                  </div>
                </div>

                <p className="whitespace-pre-wrap break-words rounded-md bg-muted/40 p-3 text-sm">
                  {r.message}
                </p>

                {r.admin_notes && (
                  <p className="break-words rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Internal note: </span>
                    {r.admin_notes}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`mailto:${r.email}?subject=Re: your StorePilot enquiry`}
                    className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                  >
                    Reply by email →
                  </a>
                </div>

                <ContactRowActions id={r.id} status={r.status} notes={r.admin_notes} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <AdminPagination
        page={table.page}
        pageCount={pageCountFor(total, table.pageSize)}
        total={total}
        pageSize={table.pageSize}
        label="enquiries"
      />
    </div>
  );
}

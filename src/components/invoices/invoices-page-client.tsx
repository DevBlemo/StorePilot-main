"use client";

import { useDeferredValue, useState } from "react";
import Link from "next/link";
import {
  Plus,
  FileText,
  Loader2,
  Search,
  Download,
  ChevronRight,
  AlertCircle,
  Clock,
  CheckCircle2,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useInvoices,
  useInvoiceStats,
  type InvoiceFilters,
} from "@/hooks/use-invoices";
import { downloadCsv, toCsv } from "@/lib/utils/csv";
import type { InvoiceStatus } from "@/types/database";

const STATUS_VARIANT: Record<
  InvoiceStatus,
  "default" | "success" | "warning" | "destructive" | "secondary"
> = {
  draft: "secondary",
  quotation: "default",
  sent: "default",
  partial: "warning",
  paid: "success",
  overdue: "destructive",
  cancelled: "destructive",
};

const STATUS_LABEL: Record<InvoiceStatus, string> = {
  draft: "Draft",
  quotation: "Quotation",
  sent: "Sent",
  partial: "Partial",
  paid: "Paid",
  overdue: "Overdue",
  cancelled: "Cancelled",
};

export function InvoicesPageClient() {
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | "all">(
    "all"
  );
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const filters: InvoiceFilters = {};
  if (statusFilter !== "all") filters.status = statusFilter;
  // Instant in the browser; older matches join from the server (useInvoices).
  if (deferredSearch) filters.search = deferredSearch;
  if (from) filters.date_from = from;
  if (to) filters.date_to = to;

  const { data: invoices, isLoading } = useInvoices(filters);
  const { data: stats } = useInvoiceStats();

  function fmt(n: number) {
    return `GH₵ ${n.toFixed(2)}`;
  }

  function formatDate(d: string) {
    return new Date(d).toLocaleDateString("en-GH", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  function handleExport() {
    if (!invoices?.length) return;
    const csv = toCsv(
      invoices.map((i) => ({
        number: i.invoice_number,
        status: STATUS_LABEL[i.status],
        customer: i.customer_name ?? i.customers?.name ?? "",
        issue_date: i.issue_date,
        due_date: i.due_date ?? "",
        currency: i.currency,
        subtotal: i.subtotal.toFixed(2),
        discount: i.discount_amount.toFixed(2),
        tax: i.tax_amount.toFixed(2),
        total: i.total_amount.toFixed(2),
        paid: i.paid_amount.toFixed(2),
        balance: i.balance_amount.toFixed(2),
      })),
      [
        { key: "number", header: "Invoice #" },
        { key: "status", header: "Status" },
        { key: "customer", header: "Customer" },
        { key: "issue_date", header: "Issued" },
        { key: "due_date", header: "Due" },
        { key: "currency", header: "Currency" },
        { key: "subtotal", header: "Subtotal" },
        { key: "discount", header: "Discount" },
        { key: "tax", header: "Tax" },
        { key: "total", header: "Total" },
        { key: "paid", header: "Paid" },
        { key: "balance", header: "Balance" },
      ]
    );
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(`invoices-${today}.csv`, csv);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Invoices</h1>
          <p className="text-sm text-muted-foreground">
            Track receivables, send quotations, and manage recurring billing.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={!invoices?.length}
          >
            <Download className="mr-2 h-4 w-4" />
            Export
          </Button>
          <Button size="sm" asChild>
            <Link href="/invoices/new">
              <Plus className="mr-2 h-4 w-4" />
              New invoice
            </Link>
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          icon={<Clock className="h-5 w-5 text-muted-foreground" />}
          label="Outstanding"
          value={fmt(stats?.outstanding ?? 0)}
          hint={`${stats?.open_count ?? 0} open invoices`}
        />
        <StatCard
          icon={<AlertCircle className="h-5 w-5 text-destructive" />}
          label="Overdue"
          value={fmt(stats?.overdue ?? 0)}
          hint={`${stats?.overdue_count ?? 0} overdue`}
          tone="destructive"
        />
        <StatCard
          icon={<CheckCircle2 className="h-5 w-5 text-success" />}
          label="Paid this month"
          value={fmt(stats?.paid_this_month ?? 0)}
        />
        <StatCard
          icon={<FileText className="h-5 w-5 text-muted-foreground" />}
          label="Total invoices"
          value={(invoices?.length ?? 0).toLocaleString()}
        />
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by invoice # or customer name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as InvoiceStatus | "all")}
        >
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {(Object.keys(STATUS_LABEL) as InvoiceStatus[]).map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="w-full sm:w-40"
        />
        <Input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="w-full sm:w-40"
        />
      </div>

      {/* List */}
      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !invoices || invoices.length === 0 ? (
        search || statusFilter !== "all" || from || to ? (
          <EmptyState
            icon={<Search />}
            title="No invoices found"
            description="No invoices match your filters."
          />
        ) : (
          <EmptyState
            icon={<FileText />}
            title="No invoices yet"
            description="You haven't created any invoices yet."
            actions={
              <Button asChild>
                <Link href="/invoices/new">
                  <Plus className="mr-2 h-4 w-4" />
                  Create your first invoice
                </Link>
              </Button>
            }
          />
        )
      ) : (
        <div className="space-y-2">
          {invoices.map((inv) => {
            const customer =
              inv.customer_name ?? inv.customers?.name ?? "Walk-in customer";
            return (
              <Link key={inv.id} href={`/invoices/${inv.id}`}>
                <Card className="transition-colors hover:bg-accent/40">
                  <CardContent className="flex items-center gap-3 p-3 sm:gap-4 sm:p-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary text-muted-foreground shrink-0">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold tabular-nums">
                          {inv.invoice_number}
                        </p>
                        <Badge variant={STATUS_VARIANT[inv.status]}>
                          {STATUS_LABEL[inv.status]}
                        </Badge>
                        {inv.is_recurring && (
                          <Badge variant="outline" className="text-[10px]">
                            Recurring
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        {customer} · {formatDate(inv.issue_date)}
                        {inv.due_date && ` · Due ${formatDate(inv.due_date)}`}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-bold tabular-nums">
                        {fmt(inv.total_amount)}
                      </p>
                      {inv.balance_amount > 0 && inv.status !== "draft" ? (
                        <p className="text-xs text-warning tabular-nums">
                          {fmt(inv.balance_amount)} due
                        </p>
                      ) : inv.status === "paid" ? (
                        <p className="text-xs text-success">Paid in full</p>
                      ) : null}
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  tone?: "destructive";
}) {
  return (
    <Card>
      <CardContent className="p-4 sm:p-6 sm:pt-5">
        <div className="flex items-center justify-between gap-2 mb-2">
          <p className="type-label min-w-0 text-muted-foreground">{label}</p>
          {icon}
        </div>
        <p
          className={`break-words text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${
            tone === "destructive" ? "text-destructive" : ""
          }`}
        >
          {value}
        </p>
        {hint && (
          <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>
        )}
      </CardContent>
    </Card>
  );
}

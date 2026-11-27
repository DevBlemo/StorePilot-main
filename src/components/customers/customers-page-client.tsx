"use client";

import { LOYALTY_ENABLED } from "@/lib/loyalty/status";
import { useDeferredValue, useState } from "react";
import Link from "next/link";
import {
  Plus, Search, Users, Loader2, ChevronRight, Phone, CreditCard, Star, AlertTriangle, UserPlus,
  Building2, Layers,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { useCustomers, type CustomerWithSegment } from "@/hooks/use-customers";
import { useSupabase } from "@/hooks/use-supabase";
import { ExportReportButton } from "@/components/reports/export-report-button";
import { customersReportDocument, fetchCustomerOrders } from "@/lib/customers/report";
import { rangeLabel } from "@/lib/reports/export/types";
import { useAuthStore } from "@/stores/auth-store";
import { CustomerFormDialog } from "@/components/customers/customer-form-dialog";

const segmentConfig: Record<string, { label: string; variant: "default" | "success" | "warning" | "destructive" | "secondary" }> = {
  new: { label: "New", variant: "secondary" },
  regular: { label: "Regular", variant: "default" },
  vip: { label: "VIP", variant: "success" },
  whale: { label: "Whale", variant: "success" },
  at_risk: { label: "At Risk", variant: "warning" },
};

const filterTabs = [
  { key: "all", label: "All" },
  { key: "vip", label: "VIP" },
  { key: "whale", label: "Whale" },
  { key: "at_risk", label: "At Risk" },
  { key: "new", label: "New" },
  { key: "regular", label: "Regular" },
  { key: "with_debt", label: "With Debt" },
] as const;

export function CustomersPageClient() {
  const [search, setSearch] = useState("");
  // Search is local and instant (useCustomers ranks in the browser).
  // Deferring only keeps typing smooth on a long list. The 300ms "debounce"
  // that was here ran in useMemo, so its cleanup never fired: every
  // keystroke queued a timer and results landed in whatever order they did.
  const deferredSearch = useDeferredValue(search);
  const [segmentFilter, setSegmentFilter] = useState<string>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerWithSegment | null>(null);

  const currentBranch = useAuthStore((s) => s.currentBranch);

  // useCustomers reads currentBranch automatically — passing it explicitly
  // would just duplicate that work.
  const { data: customers, isLoading } = useCustomers(deferredSearch || undefined);
  const supabase = useSupabase();

  // Segment counts
  const segments = {
    all: customers?.length ?? 0,
    new: customers?.filter((c) => c.segment === "new").length ?? 0,
    regular: customers?.filter((c) => c.segment === "regular").length ?? 0,
    vip: customers?.filter((c) => c.segment === "vip").length ?? 0,
    whale: customers?.filter((c) => c.segment === "whale").length ?? 0,
    at_risk: customers?.filter((c) => c.segment === "at_risk").length ?? 0,
    with_debt: customers?.filter((c) => c.outstanding_balance > 0).length ?? 0,
  };

  // Apply segment filter
  const filteredCustomers = customers?.filter((c) => {
    if (segmentFilter === "all") return true;
    if (segmentFilter === "with_debt") return c.outstanding_balance > 0;
    return c.segment === segmentFilter;
  });

  function handleEdit(customer: CustomerWithSegment) {
    setEditingCustomer(customer);
    setDialogOpen(true);
  }

  function handleAdd() {
    setEditingCustomer(null);
    setDialogOpen(true);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Customers</h1>
          <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-1.5">
            {currentBranch
              ? `Customers who have shopped at ${currentBranch.name}`
              : "Every customer across the organisation"}
            <span className="inline-flex items-center gap-1 rounded-sm bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground">
              {currentBranch ? (
                <Building2 className="h-3 w-3" />
              ) : (
                <Layers className="h-3 w-3" />
              )}
              {currentBranch?.name ?? "All Branches"}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportReportButton
            what="customers"
            periodHint="Purchases and spending cover"
            disabled={!filteredCustomers?.length}
            build={async (period) => {
              if (!filteredCustomers?.length) return null;
              const { orders, truncated } = await fetchCustomerOrders(supabase, {
                branchId: currentBranch?.id ?? null,
                from: period?.from,
                to: period?.to,
              });
              const label = period?.label ?? "All time";
              return {
                doc: customersReportDocument(filteredCustomers, orders, { periodLabel: label, from: period?.from }),
                period: period?.from ? rangeLabel(period.from, period.to) : "All time",
                filters: [
                  segmentFilter !== "all" ? `Group: ${segmentFilter === "with_debt" ? "With debt" : segmentConfig[segmentFilter]?.label ?? segmentFilter}` : null,
                  deferredSearch ? `Search: "${deferredSearch}"` : null,
                ].filter((x): x is string => Boolean(x)),
                from: period?.from,
                to: period?.to,
                summary: `${filteredCustomers.length.toLocaleString()} customers included.`,
                warning: truncated
                  ? "There were more purchases than one report can hold, so some history is missing. Pick a shorter period."
                  : undefined,
              };
            }}
          />
          <Button size="sm" onClick={handleAdd}>
            <Plus className="mr-2 h-4 w-4" /> Add Customer
          </Button>
        </div>
      </div>

      {/* Summary cards */}
      {customers && customers.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="type-label text-muted-foreground">Total customers</p>
                  <p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{segments.all}</p>
                </div>
                <Users className="h-5 w-5 shrink-0 text-muted-foreground" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="type-label text-muted-foreground">VIP customers</p>
                  <p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{segments.vip}</p>
                </div>
                <Star className="h-5 w-5 shrink-0 text-muted-foreground" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="type-label text-muted-foreground">At risk</p>
                  <p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{segments.at_risk}</p>
                </div>
                <AlertTriangle className="h-5 w-5 shrink-0 text-warning" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="type-label text-muted-foreground">With outstanding debt</p>
                  <p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{segments.with_debt}</p>
                </div>
                <CreditCard className="h-5 w-5 shrink-0 text-destructive" />
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search by name, phone, or email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      {/* Segment filter tabs */}
      {customers && customers.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {filterTabs.map((tab) => {
            const count = segments[tab.key as keyof typeof segments] ?? 0;
            const isActive = segmentFilter === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setSegmentFilter(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
                }`}
              >
                {tab.label}
                <span className={`rounded-sm px-1.5 py-0.5 text-[10px] ${
                  isActive ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-foreground"
                }`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Customer list */}
      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !customers || customers.length === 0 ? (
        search ? (
          <EmptyState
            icon={<Search />}
            title="No customers found"
            description="Try a name, phone number or email."
          />
        ) : (
          <EmptyState
            illustration="clients-empty.png"
            title="No customers yet"
            description="Customers are added when you attach someone to a sale, or add them here."
            actions={
              <Button onClick={handleAdd}>
                <UserPlus className="h-4 w-4" /> Add a customer
              </Button>
            }
          />
        )
      ) : filteredCustomers && filteredCustomers.length === 0 ? (
        <EmptyState
          icon={<Search />}
          title={`No ${filterTabs.find(t => t.key === segmentFilter)?.label ?? ""} customers`}
          description="No customers match this filter."
          actions={
            <Button size="sm" variant="outline" onClick={() => setSegmentFilter("all")}>
              Show all customers
            </Button>
          }
        />
      ) : (
        <div className="space-y-2">
          {filteredCustomers?.map((customer) => (
            <Link key={customer.id} href={`/customers/${customer.id}`}>
              <Card className="transition-colors hover:bg-accent/40 cursor-pointer">
                <CardContent className="flex items-center justify-between p-3 sm:p-4">
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-accent text-brand-text text-sm font-bold">
                      {customer.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-foreground truncate">{customer.name}</p>
                        <Badge variant={segmentConfig[customer.segment]?.variant ?? "secondary"} className="shrink-0 text-[10px] py-0">
                          {segmentConfig[customer.segment]?.label ?? customer.segment}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                        {customer.phone && (
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Phone className="h-3 w-3" /> {customer.phone}
                          </span>
                        )}
                        {LOYALTY_ENABLED && customer.loyalty_points > 0 && (
                          <span className="text-xs text-primary font-medium">
                            {customer.loyalty_points} pts
                          </span>
                        )}
                        {/* Phones: the stats column is hidden, so the debt
                            (the figure people act on) moves into this line. */}
                        {customer.outstanding_balance > 0 && (
                          <span className="text-xs font-semibold text-destructive sm:hidden">
                            Owes GH₵ {customer.outstanding_balance.toFixed(2)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Stats */}
                    <div className="hidden sm:flex items-center gap-6 shrink-0">
                      {customer.outstanding_balance > 0 && (
                        <div className="text-right">
                          <p className="text-sm font-semibold text-destructive">
                            GH₵ {customer.outstanding_balance.toFixed(2)}
                          </p>
                          <p className="text-[10px] text-muted-foreground">owes</p>
                        </div>
                      )}
                      {customer.last_purchase_at && (
                        <div className="text-right">
                          <p className="text-xs text-muted-foreground">
                            Last: {new Date(customer.last_purchase_at).toLocaleDateString("en-GH", { month: "short", day: "numeric" })}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 ml-2" />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <CustomerFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        customer={editingCustomer}
      />
    </div>
  );
}

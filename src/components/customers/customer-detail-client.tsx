"use client";

import { LOYALTY_ENABLED } from "@/lib/loyalty/status";
import { customerSourceLabel } from "@/constants/customer-sources";
import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, Pencil, Phone, Mail, MapPin, Building2, CreditCard,
  ShoppingCart, Star, Calendar, Loader2, TrendingUp, Hash, Merge,
  AlertCircle,
} from "lucide-react";
import { CediSign } from "@/components/ui/cedi-sign";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  useCustomer,
  useCustomerOrders,
  usePossibleDuplicates,
} from "@/hooks/use-customers";
import { usePermissions } from "@/hooks/use-permissions";
import { CustomerFormDialog } from "@/components/customers/customer-form-dialog";
import { RecordPaymentDialog } from "@/components/customers/record-payment-dialog";
import { MergeCustomerDialog } from "@/components/customers/merge-customer-dialog";
import { LoyaltyPanel } from "@/components/customers/loyalty-panel";

const segmentConfig: Record<string, { label: string; variant: "default" | "success" | "warning" | "destructive" | "secondary"; description: string }> = {
  new: { label: "New", variant: "secondary", description: "Customer for less than 30 days" },
  regular: { label: "Regular", variant: "default", description: "Active returning customer" },
  vip: { label: "VIP", variant: "success", description: "High-value loyal customer" },
  at_risk: { label: "At Risk", variant: "warning", description: "No purchase in 60+ days" },
};

export function CustomerDetailClient({ customerId }: { customerId: string }) {
  const { data: customer, isLoading, error } = useCustomer(customerId);
  const { data: orders } = useCustomerOrders(customerId);
  const { data: duplicates } = usePossibleDuplicates(customerId);
  const { hasBo } = usePermissions();
  const canMerge = hasBo("manage_customers");
  const [editOpen, setEditOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [presetLoserId, setPresetLoserId] = useState<string | undefined>();
  // `Date.now()` is impure at render time — read once at mount via this
  // small hook so the value stays stable across re-renders. Called before
  // any conditional return to satisfy rules-of-hooks.
  const daysSinceLastPurchase = useDaysSince(customer?.last_purchase_at ?? null);

  if (isLoading) {
    return <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  if (error || !customer) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/customers"><ArrowLeft className="mr-2 h-4 w-4" />Back</Link>
        </Button>
        <p className="text-center text-sm text-muted-foreground py-8">{error ? error.message : "Customer not found"}</p>
      </div>
    );
  }

  // Computed stats from orders
  const totalOrders = orders?.length ?? 0;
  const totalSpent = orders?.reduce((sum, o) => sum + o.total_amount, 0) ?? 0;
  const avgOrderValue = totalOrders > 0 ? totalSpent / totalOrders : 0;

  const seg = segmentConfig[customer.segment];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back to customers" asChild>
            <Link href="/customers"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-accent text-brand-text text-lg font-bold sm:h-12 sm:w-12">
            {customer.name.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 break-words text-xl font-bold text-foreground sm:text-2xl">{customer.name}</h1>
              <Badge variant={seg?.variant ?? "secondary"}>{seg?.label ?? customer.segment}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">{seg?.description}</p>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {customer.outstanding_balance > 0 && (
            <Button variant="outline" size="sm" onClick={() => setPaymentOpen(true)}>
              <CreditCard className="mr-2 h-4 w-4" /> Record Payment
            </Button>
          )}
          {canMerge && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setPresetLoserId(undefined);
                setMergeOpen(true);
              }}
            >
              <Merge className="mr-2 h-4 w-4" /> Merge
            </Button>
          )}
          <Button size="sm" onClick={() => setEditOpen(true)}>
            <Pencil className="mr-2 h-4 w-4" /> Edit
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
        {/* Left: Stats + Orders */}
        <div className="lg:col-span-2 space-y-4 sm:space-y-6">
          {/* Stats */}
          <div
            className={`grid grid-cols-2 gap-3 sm:gap-4 ${LOYALTY_ENABLED ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}
          >
            <Card>
              <CardContent className="p-4 sm:p-6">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="type-label text-muted-foreground">Lifetime value</p>
                  <CediSign className="h-5 w-5 shrink-0 text-muted-foreground" />
                </div>
                <p className="break-words text-lg font-semibold tracking-tight sm:text-2xl">GH₵ {totalSpent.toFixed(2)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 sm:p-6">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="type-label text-muted-foreground">Total orders</p>
                  <ShoppingCart className="h-5 w-5 shrink-0 text-muted-foreground" />
                </div>
                <p className="break-words text-lg font-semibold tracking-tight sm:text-2xl">{totalOrders}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 sm:p-6">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="type-label text-muted-foreground">Avg order value</p>
                  <TrendingUp className="h-5 w-5 shrink-0 text-muted-foreground" />
                </div>
                <p className="break-words text-lg font-semibold tracking-tight sm:text-2xl">GH₵ {avgOrderValue.toFixed(2)}</p>
              </CardContent>
            </Card>
            {LOYALTY_ENABLED && (
              <Card>
                <CardContent className="p-4 sm:p-6">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="type-label text-muted-foreground">Loyalty points</p>
                    <Star className="h-5 w-5 shrink-0 text-muted-foreground" />
                  </div>
                  <p className="break-words text-lg font-semibold tracking-tight sm:text-2xl">{customer.loyalty_points}</p>
                </CardContent>
              </Card>
            )}
          </div>

          {/* Order History */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Purchase History</CardTitle>
            </CardHeader>
            <CardContent>
              {!orders || orders.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">No purchases yet</p>
              ) : (
                <div className="space-y-2">
                  {orders.map((order) => (
                    <Link key={order.id} href={`/orders/${order.id}`}>
                      <div className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted/30 transition-colors">
                        <div>
                          <p className="text-sm font-medium">GH₵ {order.total_amount.toFixed(2)}</p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(order.created_at).toLocaleDateString("en-GH", { month: "short", day: "numeric", year: "numeric" })}
                          </p>
                        </div>
                        <Badge variant={order.status === "completed" ? "success" : "secondary"}>
                          {order.status}
                        </Badge>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Contact + Credit */}
        <div className="space-y-4 sm:space-y-6">
          {/* Contact Info */}
          <Card>
            <CardHeader><CardTitle className="text-base">Contact Information</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {customer.phone && (
                <div className="flex items-center gap-3 text-sm">
                  <Phone className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 break-words">{customer.phone}</span>
                </div>
              )}
              {customer.email && (
                <div className="flex items-center gap-3 text-sm">
                  <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 break-words">{customer.email}</span>
                </div>
              )}
              {customer.address && (
                <div className="flex items-center gap-3 text-sm">
                  <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 break-words">{customer.address}</span>
                </div>
              )}
              {customer.business_name && (
                <div className="flex items-center gap-3 text-sm">
                  <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 break-words">{customer.business_name}</span>
                </div>
              )}
              {customer.tax_id && (
                <div className="flex items-center gap-3 text-sm">
                  <Hash className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 break-words">TIN: {customer.tax_id}</span>
                </div>
              )}
              {!customer.phone && !customer.email && !customer.address && (
                <p className="text-sm text-muted-foreground">No contact details added</p>
              )}
            </CardContent>
          </Card>

          {/* Credit / Debt */}
          <Card>
            <CardHeader><CardTitle className="text-base">Credit & Balance</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Credit Limit</span>
                <span className="font-medium">GH₵ {customer.credit_limit.toFixed(2)}</span>
              </div>
              <Separator />
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Outstanding Balance</span>
                <span className={`font-bold ${customer.outstanding_balance > 0 ? "text-destructive" : "text-foreground"}`}>
                  GH₵ {customer.outstanding_balance.toFixed(2)}
                </span>
              </div>
              {customer.outstanding_balance > 0 && (
                <Button variant="outline" size="sm" className="w-full" onClick={() => setPaymentOpen(true)}>
                  <CreditCard className="mr-2 h-4 w-4" /> Record Payment
                </Button>
              )}
              <Separator />
              {LOYALTY_ENABLED && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Loyalty Tier</span>
                  <Badge variant="outline">{customer.loyalty_tier}</Badge>
                </div>
              )}
              <div className="flex justify-between gap-3 text-sm">
                <span className="shrink-0 text-muted-foreground">Found via</span>
                <span className="min-w-0 text-right font-medium">
                  {customerSourceLabel(customer.acquisition_source) ?? "Not recorded"}
                </span>
              </div>
              {daysSinceLastPurchase !== null && (
                <div className="flex justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">Last purchase</span>
                  <span>{daysSinceLastPurchase === 0 ? "Today" : `${daysSinceLastPurchase} days ago`}</span>
                </div>
              )}
              {customer.notes && (
                <>
                  <Separator />
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">Notes</p>
                    <p className="break-words text-sm">{customer.notes}</p>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Loyalty ledger */}
          {LOYALTY_ENABLED && (
            <LoyaltyPanel
              customerId={customer.id}
              customerName={customer.name}
              currentBalance={customer.loyalty_points}
            />
          )}

          {/* Tags */}
          {customer.tags.length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Tags</CardTitle></CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-1">
                  {customer.tags.map((tag) => (
                    <Badge key={tag} variant="outline">{tag}</Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Possible duplicates — exact phone or email match. Cheap heuristic;
              admins can confirm/merge from here without leaving the page. */}
          {canMerge && duplicates && duplicates.length > 0 && (
            <Card className="border-warning/40 bg-warning-subtle">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 text-warning" />
                  Possible duplicates
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  These customers share a phone or email with this one. Merge if they&apos;re the same person.
                </p>
                {duplicates.map((dup) => (
                  <div
                    key={dup.id}
                    className="flex items-center justify-between gap-2 rounded-md border bg-background p-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{dup.name}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {dup.phone ?? dup.email ?? ""}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setPresetLoserId(dup.id);
                        setMergeOpen(true);
                      }}
                    >
                      <Merge className="mr-1.5 h-3.5 w-3.5" />
                      Merge
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Dialogs */}
      <CustomerFormDialog open={editOpen} onOpenChange={setEditOpen} customer={customer} />
      {customer.outstanding_balance > 0 && (
        <RecordPaymentDialog
          open={paymentOpen}
          onOpenChange={setPaymentOpen}
          customerId={customer.id}
          customerName={customer.name}
          outstandingBalance={customer.outstanding_balance}
        />
      )}
      {canMerge && (
        <MergeCustomerDialog
          open={mergeOpen}
          onOpenChange={setMergeOpen}
          current={customer}
          preselectedLoserId={presetLoserId}
        />
      )}
    </div>
  );
}

/** Days between `dateStr` and now, computed once at mount. */
function useDaysSince(dateStr: string | null): number | null {
  const [days] = useState<number | null>(() => {
    if (!dateStr) return null;
    return Math.floor(
      (Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24)
    );
  });
  return days;
}

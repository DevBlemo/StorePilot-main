"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, ShoppingCart, CreditCard, User, Calendar,
  Loader2, Printer, XCircle, RotateCcw, FileText, Send, MoreHorizontal, Wallet, Pencil, History,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { orderKeys, useOrder } from "@/hooks/use-orders";
import { customerKeys } from "@/hooks/use-customers";
import { PaymentDialog } from "@/components/pos/payment-dialog";
import { recordBalancePayment } from "@/lib/orders/balance-actions";
import { useAuthStore } from "@/stores/auth-store";
import { usePermissions } from "@/hooks/use-permissions";
import { CancelOrderDialog } from "@/components/orders/cancel-order-dialog";
import { RefundDialog } from "@/components/orders/refund-dialog";
import { EditSaleDialog } from "@/components/orders/edit-sale-dialog";
import { useSaleEdits } from "@/hooks/use-audit-log";
import { describeSaleChange, saleChangesOf } from "@/lib/orders/sale-edits";
import { ReceiptView } from "@/components/orders/receipt-view";
import { PriceAdjustmentNote } from "@/components/orders/price-adjustment-note";
import { SendReceiptDialog } from "@/components/receipts/send-receipt-dialog";
import { receiptFromOrder } from "@/lib/receipts/from-order";
import { convertOrderToInvoiceAction } from "@/lib/invoices/actions";
import { toast } from "@/lib/toast";
import { useRouter } from "next/navigation";

const statusColors: Record<string, "default" | "success" | "warning" | "destructive" | "secondary"> = {
  draft: "secondary",
  confirmed: "warning",
  completed: "success",
  refunded: "destructive",
  voided: "destructive",
};

export function OrderDetailClient({ orderId }: { orderId: string }) {
  const { data: order, isLoading, error } = useOrder(orderId);
  const orgName = useAuthStore((s) => s.organisation?.name ?? "StorePilot");
  const orgSettings = useAuthStore((s) => s.organisation?.settings);
  const branchName = useAuthStore((s) => s.currentBranch?.name ?? null);

  const { roleName, hasPos, hasBo } = usePermissions();
  // Mirrors canRoleRefund / assertCanRefund; the server is the real gate.
  const roleCanRefund =
    roleName.toLowerCase() !== "cashier" &&
    (hasPos("perform_refunds") || hasBo("cancel_receipts"));

  const [cancelOpen, setCancelOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const { data: edits } = useSaleEdits(orderId);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [invoicing, setInvoicing] = useState(false);
  const [collectOpen, setCollectOpen] = useState(false);
  const me = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  const router = useRouter();

  async function handleConvertToInvoice() {
    setInvoicing(true);
    const result = await convertOrderToInvoiceAction(orderId);
    setInvoicing(false);
    if (!result.ok) {
      toast.error("Couldn't create the invoice", { description: result.error });
      return;
    }
    toast.success("Invoice created", { description: result.invoice_number });
    router.push(`/invoices/${result.invoice_id}`);
  }

  if (isLoading) {
    return <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  if (error || !order) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/orders"><ArrowLeft className="mr-2 h-4 w-4" />Back to Orders</Link>
        </Button>
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">{error ? error.message : "Order not found"}</CardContent></Card>
      </div>
    );
  }

  const canCancel = order.status === "draft" || order.status === "confirmed" || order.status === "completed";
  const wasCompleted = order.status === "completed";
  // Part-paid sale (migration 00094): collect the rest before any refund.
  const owing = wasCompleted ? Number(order.balance_due ?? 0) : 0;
  const isOwing = owing > 0.005;
  const canRefund = roleCanRefund && wasCompleted && !isOwing;

  // Total paid (positive payments only)
  const totalPaid = order.payments
    .filter((p) => p.amount > 0 && p.status === "completed")
    .reduce((sum, p) => sum + p.amount, 0);
  // Total refunded
  const totalRefunded = order.payments
    .filter((p) => p.amount < 0 || p.status === "refunded")
    .reduce((sum, p) => sum + Math.abs(p.amount), 0);

  // Owners only; the database function is the real gate. A refund was worked
  // out from the old lines, so a refunded sale can't be corrected this way.
  const canEdit = roleName.toLowerCase() === "owner" && wasCompleted && totalRefunded === 0;

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString("en-GH", {
      year: "numeric", month: "short", day: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0" asChild>
            <Link href="/orders" aria-label="Back to sales"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="text-2xl font-bold text-foreground">
                Order #{order.id.slice(0, 8).toUpperCase()}
              </h1>
              <Badge variant={statusColors[order.status] ?? "secondary"}>
                {order.status}
              </Badge>
              {(edits?.length ?? 0) > 0 && <Badge variant="warning">edited</Badge>}
            </div>
            <p className="text-sm text-muted-foreground">{formatDate(order.created_at)}</p>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {/* Primary of the two receipt actions: resending to the customer is
              what someone opening an old sale is nearly always here to do. */}
          <Button size="sm" onClick={() => setSendOpen(true)}>
            <Send className="mr-2 h-4 w-4" /> Send receipt
          </Button>
          <Button variant="outline" size="sm" onClick={() => setReceiptOpen(true)}>
            <Printer className="mr-2 h-4 w-4" /> Receipt
          </Button>
          {wasCompleted && (
            <Button
              variant="outline"
              size="sm"
              className="hidden md:inline-flex"
              onClick={handleConvertToInvoice}
              disabled={invoicing}
            >
              {invoicing ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <FileText className="mr-2 h-4 w-4" />
              )}
              Invoice this sale
            </Button>
          )}
          {canEdit && (
            <Button variant="outline" size="sm" className="hidden md:inline-flex" onClick={() => setEditOpen(true)}>
              <Pencil className="mr-2 h-4 w-4" /> Edit sale
            </Button>
          )}
          {canRefund && (
            <Button variant="outline" size="sm" className="hidden md:inline-flex" onClick={() => setRefundOpen(true)}>
              <RotateCcw className="mr-2 h-4 w-4" /> Refund
            </Button>
          )}
          {canCancel && (
            <Button variant="destructive" size="sm" className="hidden md:inline-flex" onClick={() => setCancelOpen(true)}>
              <XCircle className="mr-2 h-4 w-4" /> Cancel
            </Button>
          )}
          {/* Phones: the less frequent actions fold into one menu. */}
          {(wasCompleted || canRefund || canCancel) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="md:hidden" aria-label="More actions">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {wasCompleted && (
                  <DropdownMenuItem onSelect={handleConvertToInvoice} disabled={invoicing}>
                    <FileText /> Invoice this sale
                  </DropdownMenuItem>
                )}
                {canEdit && (
                  <DropdownMenuItem onSelect={() => setEditOpen(true)}>
                    <Pencil /> Edit sale
                  </DropdownMenuItem>
                )}
                {canRefund && (
                  <DropdownMenuItem onSelect={() => setRefundOpen(true)}>
                    <RotateCcw /> Refund
                  </DropdownMenuItem>
                )}
                {canCancel && (
                  <DropdownMenuItem className="text-destructive" onSelect={() => setCancelOpen(true)}>
                    <XCircle /> Cancel
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Line Items */}
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <ShoppingCart className="h-4 w-4" />
                Items ({order.order_items.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {order.order_items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground break-words sm:truncate">{item.product_name}</p>
                      <p className="text-xs text-muted-foreground">
                        GH₵ {item.unit_price.toFixed(2)} x {item.quantity}
                        {/* unit_name is stamped at sale time, so a receipt
                            still reads "x 2 Box" years later even if the
                            product's pack setup has since changed. */}
                        {item.unit_name && ` ${item.unit_name}`}
                        {item.discount_amount > 0 && ` (discount: -${item.discount_amount.toFixed(2)})`}
                      </p>
                      <PriceAdjustmentNote metadata={item.metadata} />
                    </div>
                    <p className="text-sm font-semibold shrink-0 ml-4">GH₵ {item.total_amount.toFixed(2)}</p>
                  </div>
                ))}
                <Separator />
                <div className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span>GH₵ {order.subtotal.toFixed(2)}</span>
                  </div>
                  {order.discount_amount > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Discount</span>
                      <span className="text-destructive">-GH₵ {order.discount_amount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Tax</span>
                    <span>GH₵ {order.tax_amount.toFixed(2)}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between text-lg font-bold">
                    <span>Total</span>
                    <span>GH₵ {order.total_amount.toFixed(2)}</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Payment */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <CreditCard className="h-4 w-4" /> Payment
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {order.payments.map((payment) => (
                <div key={payment.id} className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium capitalize">
                      {payment.method.replace("_", " ")}
                    </p>
                    {(() => {
                      // Why money went back: the refund or cancel note.
                      const pd = payment.provider_data as
                        | { reason?: string | null; void_reason?: string | null }
                        | null;
                      const why = pd?.reason || pd?.void_reason;
                      return why ? (
                        <p className="text-xs text-muted-foreground break-words">
                          Reason: {why}
                        </p>
                      ) : null;
                    })()}
                    {(payment.provider_data as { kind?: string } | null)?.kind === "balance" && (
                      <p className="text-xs text-muted-foreground">
                        Balance paid {formatDate(payment.created_at)}
                      </p>
                    )}
                    {(payment.provider_data as { voided_at?: string } | null)?.voided_at ? (
                      // Cancelled with the sale (cancelOrder): stored as
                      // 'failed' so it counts nowhere, but it didn't fail.
                      <Badge variant="destructive" className="mt-0.5">
                        cancelled
                      </Badge>
                    ) : (
                      <Badge
                        variant={
                          payment.status === "completed" ? "success"
                            : payment.status === "refunded" ? "destructive"
                            : "warning"
                        }
                        className="mt-0.5"
                      >
                        {payment.status}
                      </Badge>
                    )}
                  </div>
                  <p className={`text-sm font-semibold ${payment.amount < 0 ? "text-destructive" : ""}`}>
                    {payment.amount < 0 ? "-" : ""}GH₵ {Math.abs(payment.amount).toFixed(2)}
                  </p>
                </div>
              ))}
              {order.payments.length === 0 && (
                <p className="text-sm text-muted-foreground">No payments</p>
              )}
              {isOwing && (
                <>
                  <Separator />
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Paid so far</span>
                    <span className="font-medium">GH₵ {totalPaid.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-semibold">
                    <span>Still owing</span>
                    <span className="text-warning">GH₵ {owing.toFixed(2)}</span>
                  </div>
                  <Button className="w-full" onClick={() => setCollectOpen(true)}>
                    <Wallet className="mr-2 h-4 w-4" /> Collect payment
                  </Button>
                </>
              )}
              {totalRefunded > 0 && (
                <>
                  <Separator />
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Total Paid</span>
                    <span className="font-medium">GH₵ {totalPaid.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Total Refunded</span>
                    <span className="font-medium text-destructive">GH₵ {totalRefunded.toFixed(2)}</span>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Details */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <User className="h-4 w-4" /> Details
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between gap-4">
                <span className="shrink-0 text-muted-foreground">Cashier</span>
                <span className="min-w-0 break-words text-right font-medium">
                  {order.profiles ? `${order.profiles.first_name} ${order.profiles.last_name}` : "Unknown"}
                </span>
              </div>
              {order.customers?.name && (
                <div className="flex justify-between gap-4">
                  <span className="shrink-0 text-muted-foreground">Customer</span>
                  <Link href={`/customers/${order.customer_id}`} className="min-w-0 break-words text-right font-medium text-primary hover:underline">
                    {order.customers.name}
                  </Link>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Source</span>
                <Badge variant="outline">{order.source}</Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Currency</span>
                <span>{order.currency}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Order ID</span>
                <span className="font-mono text-xs">{order.id.slice(0, 12)}</span>
              </div>
              {order.notes && (
                <>
                  <Separator />
                  <div>
                    <p className="text-muted-foreground mb-1">Notes</p>
                    <p className="break-words">{order.notes}</p>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Who corrected this sale, when, why and what changed. */}
          {(edits?.length ?? 0) > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <History className="h-4 w-4" /> Edit history
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                {edits!.map((entry) => {
                  const after = entry.new_values as { reason?: string; total_amount?: number } | null;
                  const before = entry.old_values as { total_amount?: number } | null;
                  const was = Number(before?.total_amount ?? 0);
                  const now = Number(after?.total_amount ?? 0);
                  return (
                    <div key={entry.id} className="space-y-1">
                      <p className="font-medium">
                        {entry.profiles
                          ? `${entry.profiles.first_name} ${entry.profiles.last_name}`
                          : "Unknown"}
                      </p>
                      <p className="text-xs text-muted-foreground">{formatDate(entry.created_at)}</p>
                      {after?.reason && <p className="break-words">Reason: {after.reason}</p>}
                      <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                        {saleChangesOf(after).map((c, i) => (
                          <li key={i} className="break-words">{describeSaleChange(c)}</li>
                        ))}
                      </ul>
                      {was !== now && (
                        <p className="text-xs font-medium">
                          Total from GH₵ {was.toFixed(2)} to GH₵ {now.toFixed(2)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Dialogs */}
      {canEdit && (
        <EditSaleDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          order={order}
          enabledMethods={orgSettings?.payment_methods_enabled ?? ["cash"]}
        />
      )}
      {isOwing && me && (
        <PaymentDialog
          open={collectOpen}
          onOpenChange={setCollectOpen}
          purpose="balance"
          balance="allowed"
          totalAmount={owing}
          currency="GH₵"
          enabledMethods={orgSettings?.payment_methods_enabled ?? ["cash"]}
          customerName={order.customers?.name ?? null}
          requireCustomerForCredit={orgSettings?.require_customer_for_credit ?? true}
          onConfirm={async (payments) => {
            const res = await recordBalancePayment({
              order_id: order.id,
              cashier_id: me.id,
              payments,
            });
            if (!res.ok) throw new Error(res.error);
            void queryClient.invalidateQueries({ queryKey: orderKeys.all });
            void queryClient.invalidateQueries({ queryKey: customerKeys.all });
            return null;
          }}
        />
      )}
      {canCancel && (
        <CancelOrderDialog
          open={cancelOpen}
          onOpenChange={setCancelOpen}
          orderId={order.id}
          orderTotal={order.total_amount}
          wasCompleted={wasCompleted}
          payments={order.payments}
        />
      )}
      {canRefund && (
        <RefundDialog
          open={refundOpen}
          onOpenChange={setRefundOpen}
          orderId={order.id}
          items={order.order_items}
        />
      )}
      <ReceiptView
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        order={order}
        businessName={orgName}
      />
      <SendReceiptDialog
        open={sendOpen}
        onOpenChange={setSendOpen}
        payload={receiptFromOrder(order, {
          businessName: orgName,
          branchName,
          header: orgSettings?.receipt_header,
          footer: orgSettings?.receipt_footer,
        })}
      />
    </div>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  Printer,
  Pencil,
  CreditCard,
  Copy,
  Send,
  FileX,
  RotateCcw,
  Repeat,
  CheckCircle2,
  History,
  ReceiptText,
  Receipt,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useInvoice } from "@/hooks/use-invoices";
import { useAuthStore } from "@/stores/auth-store";
import { InvoicePreview } from "@/components/invoices/invoice-preview";
import { RecordPaymentDialog } from "@/components/invoices/record-payment-dialog";
import { InvoiceShareMenu } from "@/components/invoices/invoice-share-menu";
import {
  duplicateInvoiceAction,
  setInvoiceStatusAction,
  convertQuotationAction,
  generateRecurringChildAction,
} from "@/lib/invoices/actions";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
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
  partial: "Partially paid",
  paid: "Paid",
  overdue: "Overdue",
  cancelled: "Cancelled",
};

export function InvoiceDetailClient({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const organisation = useAuthStore((s) => s.organisation);
  const { data: invoice, isLoading } = useInvoice(invoiceId);

  const [layout, setLayout] = useState<"a4" | "thermal">("a4");
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [actionPending, setActionPending] = useState<string | null>(null);

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["invoices"] });
  }

  async function handleStatus(status: InvoiceStatus) {
    setActionPending("status");
    const r = await setInvoiceStatusAction(invoiceId, status);
    setActionPending(null);
    if (!r.ok) {
      toast.error("Couldn't update the status", { description: r.error });
    } else {
      toast.success(`Marked as ${STATUS_LABEL[status].toLowerCase()}`);
      invalidate();
    }
  }

  async function handleDuplicate() {
    setActionPending("duplicate");
    const r = await duplicateInvoiceAction(invoiceId);
    setActionPending(null);
    if (!r.ok) {
      toast.error("Couldn't duplicate", { description: r.error });
      return;
    }
    toast.success("Duplicated", { description: "You're now viewing the copy." });
    invalidate();
    router.push(`/invoices/${r.invoice_id}`);
  }

  async function handleConvertQuotation() {
    setActionPending("convert");
    const r = await convertQuotationAction(invoiceId);
    setActionPending(null);
    if (!r.ok) {
      toast.error("Couldn't convert the quotation", { description: r.error });
    } else {
      toast.success("Quotation converted to an invoice");
      invalidate();
    }
  }

  async function handleGenerateNext() {
    setActionPending("recurring");
    const r = await generateRecurringChildAction(invoiceId);
    setActionPending(null);
    if (!r.ok) {
      toast.error("Couldn't generate the next invoice", { description: r.error });
      return;
    }
    toast.success("Next invoice generated");
    invalidate();
    router.push(`/invoices/${r.invoice_id}`);
  }

  if (isLoading || !invoice) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const isCancelled = invoice.status === "cancelled";
  const isPaid = invoice.status === "paid";
  const canEdit = !isPaid && !isCancelled;
  const canRecordPayment =
    !isPaid && !isCancelled && invoice.status !== "draft";

  return (
    <div className="space-y-6 print:space-y-0">
      {/* Toolbar — hidden in print */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="icon" className="shrink-0" asChild>
            <Link href="/invoices" aria-label="Back to invoices">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="break-all text-2xl font-bold tabular-nums">
                {invoice.invoice_number}
              </h1>
              <Badge variant={STATUS_VARIANT[invoice.status]}>
                {STATUS_LABEL[invoice.status]}
              </Badge>
              {invoice.is_recurring && (
                <Badge variant="outline" className="gap-1">
                  <Repeat className="h-3 w-3" />
                  Recurring
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {invoice.customer_name ?? "Walk-in customer"} · GH₵{" "}
              {invoice.total_amount.toFixed(2)}
              {invoice.balance_amount > 0 && (
                <> · {invoice.balance_amount.toFixed(2)} outstanding</>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            className="hidden md:inline-flex"
            onClick={() =>
              setLayout((l) => (l === "a4" ? "thermal" : "a4"))
            }
          >
            {layout === "a4" ? (
              <>
                <Receipt className="mr-2 h-4 w-4" />
                Thermal view
              </>
            ) : (
              <>
                <ReceiptText className="mr-2 h-4 w-4" />
                A4 view
              </>
            )}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="hidden md:inline-flex"
            onClick={() => window.print()}
          >
            <Printer className="mr-2 h-4 w-4" />
            Print / Save PDF
          </Button>
          <InvoiceShareMenu invoice={invoice} />
          {canRecordPayment && (
            <Button size="sm" onClick={() => setPaymentOpen(true)}>
              <CreditCard className="mr-2 h-4 w-4" />
              Record payment
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                More
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {/* Phones: view and print live here instead of the toolbar. */}
              <DropdownMenuItem
                className="md:hidden"
                onSelect={() => setLayout((l) => (l === "a4" ? "thermal" : "a4"))}
              >
                {layout === "a4" ? (
                  <Receipt className="mr-2 h-4 w-4" />
                ) : (
                  <ReceiptText className="mr-2 h-4 w-4" />
                )}
                {layout === "a4" ? "Thermal view" : "A4 view"}
              </DropdownMenuItem>
              <DropdownMenuItem className="md:hidden" onSelect={() => window.print()}>
                <Printer className="mr-2 h-4 w-4" />
                Print / Save PDF
              </DropdownMenuItem>
              <DropdownMenuSeparator className="md:hidden" />
              {canEdit && (
                <DropdownMenuItem
                  onSelect={() => router.push(`/invoices/${invoiceId}/edit`)}
                >
                  <Pencil className="mr-2 h-4 w-4" />
                  Edit
                </DropdownMenuItem>
              )}
              {invoice.status === "quotation" && (
                <DropdownMenuItem onSelect={handleConvertQuotation}>
                  <Send className="mr-2 h-4 w-4" />
                  Convert to invoice
                </DropdownMenuItem>
              )}
              {invoice.status === "draft" && (
                <DropdownMenuItem onSelect={() => handleStatus("sent")}>
                  <Send className="mr-2 h-4 w-4" />
                  Mark as sent
                </DropdownMenuItem>
              )}
              {!isPaid && !isCancelled && (
                <DropdownMenuItem onSelect={() => handleStatus("paid")}>
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                  Mark as paid
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={handleDuplicate}>
                <Copy className="mr-2 h-4 w-4" />
                Duplicate
              </DropdownMenuItem>
              {invoice.is_recurring && (
                <DropdownMenuItem onSelect={handleGenerateNext}>
                  <Repeat className="mr-2 h-4 w-4" />
                  Generate next copy
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              {isCancelled ? (
                <DropdownMenuItem onSelect={() => handleStatus("draft")}>
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Reopen as draft
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onSelect={() => handleStatus("cancelled")}
                  className="text-destructive focus:text-destructive"
                >
                  <FileX className="mr-2 h-4 w-4" />
                  Cancel invoice
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {actionPending && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground print:hidden">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Working…
        </div>
      )}

      {/* Two-column layout: preview + sidebar (sidebar hidden in print) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 print:grid-cols-1 print:gap-0">
        <div className="lg:col-span-2 print:col-span-3">
          <div className="overflow-x-auto rounded-lg border bg-muted/40 p-2 sm:p-4 print:overflow-visible print:p-0 print:border-0 print:bg-white">
            <div className="invoice-print-area">
              <InvoicePreview
                invoice={invoice}
                items={invoice.items}
                payments={invoice.payments}
                organisation={organisation}
                layout={layout}
                className={
                  layout === "a4"
                    ? "min-w-[560px] shadow-sm sm:min-w-0 print:min-w-0 print:shadow-none"
                    : "shadow-sm print:shadow-none"
                }
              />
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-6 print:hidden">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <CreditCard className="h-4 w-4" /> Payments
              </CardTitle>
            </CardHeader>
            <CardContent>
              {invoice.payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No payments recorded yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {invoice.payments.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-md border p-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium tabular-nums">
                          GH₵ {p.amount.toFixed(2)}
                        </p>
                        <p className="break-words text-xs text-muted-foreground capitalize">
                          {p.method.replace("_", " ")}
                          {p.reference ? ` · ${p.reference}` : ""}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {new Date(p.paid_at).toLocaleString("en-GH", {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <History className="h-4 w-4" /> Activity
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <ActivityRow
                label="Created"
                value={new Date(invoice.created_at).toLocaleString("en-GH", {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              />
              {invoice.sent_at && (
                <ActivityRow
                  label="Sent"
                  value={new Date(invoice.sent_at).toLocaleString("en-GH", {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                />
              )}
              {invoice.cancelled_at && (
                <ActivityRow
                  label="Cancelled"
                  value={new Date(invoice.cancelled_at).toLocaleString(
                    "en-GH",
                    {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    }
                  )}
                />
              )}
              {invoice.is_recurring && invoice.next_run_at && (
                <ActivityRow
                  label="Next copy"
                  value={new Date(invoice.next_run_at).toLocaleDateString(
                    "en-GH"
                  )}
                />
              )}
              {invoice.source_order_id && (
                <ActivityRow
                  label="Source"
                  value={
                    <Link
                      href={`/orders/${invoice.source_order_id}`}
                      className="text-primary hover:underline"
                    >
                      POS sale
                    </Link>
                  }
                />
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <RecordPaymentDialog
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        invoice={invoice}
      />
    </div>
  );
}

function ActivityRow({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right text-foreground">{value}</span>
    </div>
  );
}

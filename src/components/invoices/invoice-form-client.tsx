"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  Plus,
  Save,
  Send,
  Trash2,
  User,
  Calendar,
  FileText,
  Repeat,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProducts } from "@/hooks/use-products";
import { useCustomers } from "@/hooks/use-customers";
import { useInvoice } from "@/hooks/use-invoices";
import { upsertInvoiceAction } from "@/lib/invoices/actions";
import { useAuthStore } from "@/stores/auth-store";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import type {
  InvoiceRecurringInterval,
  InvoiceStatus,
} from "@/types/database";

interface InvoiceFormClientProps {
  /** Pass an id to edit; omit to create. */
  invoiceId?: string;
}

type LineDraft = {
  product_id: string | null;
  variant_id: string | null;
  name: string;
  description: string;
  quantity: string;
  unit_price: string;
  discount_amount: string;
  tax_rate: string;
};

const STATUS_OPTIONS: { value: InvoiceStatus; label: string }[] = [
  { value: "draft", label: "Draft" },
  { value: "quotation", label: "Quotation" },
  { value: "sent", label: "Sent (awaiting payment)" },
];

const RECURRING_OPTIONS: {
  value: InvoiceRecurringInterval;
  label: string;
}[] = [
  { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "yearly", label: "Yearly" },
];

export function InvoiceFormClient({ invoiceId }: InvoiceFormClientProps) {
  const isEditing = !!invoiceId;
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: products } = useProducts();
  const { data: customers } = useCustomers();
  const { data: existing } = useInvoice(invoiceId);
  const orgSettings = useAuthStore((s) => s.organisation?.settings);
  const defaultTaxRate = orgSettings?.default_tax_rate ?? 0;
  const defaultTerms =
    orgSettings?.invoice_template?.terms ?? "";

  // Form state
  const [customerId, setCustomerId] = useState<string>("");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [issueDate, setIssueDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [dueDate, setDueDate] = useState("");
  const [status, setStatus] = useState<InvoiceStatus>("draft");
  const [discount, setDiscount] = useState("0");
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState(defaultTerms);
  const [footer, setFooter] = useState("");
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurringInterval, setRecurringInterval] =
    useState<InvoiceRecurringInterval>("monthly");
  const [lines, setLines] = useState<LineDraft[]>([newLine(defaultTaxRate)]);
  const [pending, setPending] = useState(false);

  // Hydrate when editing. Previous-prop tracker keyed on the invoice id
  // (existing is async-loaded once) — fires exactly once per real change,
  // no useEffect setState round-trip.
  const existingKey = existing
    ? `${existing.id}:${existing.updated_at ?? ""}`
    : null;
  const [prevExistingKey, setPrevExistingKey] = useState<string | null>(existingKey);
  if (existing && existingKey !== prevExistingKey) {
    setPrevExistingKey(existingKey);
    setCustomerId(existing.customer_id ?? "");
    setCustomerName(existing.customer_name ?? "");
    setCustomerEmail(existing.customer_email ?? "");
    setCustomerPhone(existing.customer_phone ?? "");
    setCustomerAddress(existing.customer_address ?? "");
    setIssueDate(existing.issue_date);
    setDueDate(existing.due_date ?? "");
    setStatus(
      existing.status === "paid" ||
        existing.status === "partial" ||
        existing.status === "overdue" ||
        existing.status === "cancelled"
        ? "sent"
        : (existing.status as InvoiceStatus)
    );
    setDiscount(existing.discount_amount.toString());
    setNotes(existing.notes ?? "");
    setTerms(existing.terms ?? "");
    setFooter(existing.footer ?? "");
    setIsRecurring(existing.is_recurring);
    setRecurringInterval(
      (existing.recurring_interval as InvoiceRecurringInterval | null) ??
        "monthly"
    );
    setLines(
      existing.items.length === 0
        ? [newLine(defaultTaxRate)]
        : existing.items.map((it) => ({
            product_id: it.product_id ?? null,
            variant_id: it.variant_id ?? null,
            name: it.name,
            description: it.description ?? "",
            quantity: it.quantity.toString(),
            unit_price: it.unit_price.toString(),
            discount_amount: it.discount_amount.toString(),
            tax_rate: (it.tax_rate * 100).toString(),
          }))
    );
  }

  // Customer picker auto-fills the contact snapshot.
  function handleSelectCustomer(id: string) {
    setCustomerId(id);
    const c = customers?.find((c) => c.id === id);
    if (c) {
      setCustomerName(c.name);
      setCustomerEmail(c.email ?? "");
      setCustomerPhone(c.phone ?? "");
      setCustomerAddress(c.address ?? "");
    }
  }

  function patchLine(idx: number, patch: Partial<LineDraft>) {
    setLines(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  function addLine() {
    setLines([...lines, newLine(defaultTaxRate)]);
  }

  function removeLine(idx: number) {
    setLines(lines.length === 1 ? lines : lines.filter((_, i) => i !== idx));
  }

  function pickProduct(idx: number, productId: string) {
    const p = products?.find((p) => p.id === productId);
    if (!p) return;
    patchLine(idx, {
      product_id: p.id,
      name: p.name,
      unit_price: p.base_price.toString(),
      tax_rate: (p.tax_rate * 100).toString(),
    });
  }

  // Live totals — same maths as the server, kept in sync so the preview
  // and the saved row never disagree on numbers.
  const totals = useMemo(() => {
    let subtotal = 0;
    let totalTax = 0;
    for (const l of lines) {
      const qty = parseFloat(l.quantity) || 0;
      const price = parseFloat(l.unit_price) || 0;
      const disc = parseFloat(l.discount_amount) || 0;
      const taxRate = (parseFloat(l.tax_rate) || 0) / 100;
      const lineSubtotal = qty * price;
      const taxable = Math.max(0, lineSubtotal - disc);
      subtotal += lineSubtotal;
      totalTax += taxable * taxRate;
    }
    const inv = parseFloat(discount) || 0;
    const grandTotal = Math.max(0, subtotal - inv + totalTax);
    return { subtotal, totalTax, grandTotal, invDiscount: inv };
  }, [lines, discount]);

  async function handleSubmit(saveAs: "draft" | "send" | "current") {
    if (!lines.some((l) => l.name.trim())) {
      toast.error("Add at least one line item");
      return;
    }
    setPending(true);
    const nextStatus: InvoiceStatus =
      saveAs === "current"
        ? status
        : saveAs === "send"
          ? status === "quotation"
            ? "quotation"
            : "sent"
          : "draft";

    const result = await upsertInvoiceAction({
      id: invoiceId,
      customer_id: customerId || null,
      customer_name: customerName,
      customer_email: customerEmail,
      customer_phone: customerPhone,
      customer_address: customerAddress,
      issue_date: issueDate,
      due_date: dueDate || null,
      status: nextStatus,
      discount_amount: parseFloat(discount) || 0,
      notes,
      terms,
      footer,
      is_recurring: isRecurring,
      recurring_interval: isRecurring ? recurringInterval : null,
      next_run_at:
        isRecurring && !invoiceId
          ? new Date(issueDate).toISOString()
          : undefined,
      items: lines
        .filter((l) => l.name.trim())
        .map((l) => ({
          product_id: l.product_id,
          variant_id: l.variant_id,
          name: l.name,
          description: l.description || undefined,
          quantity: parseFloat(l.quantity) || 0,
          unit_price: parseFloat(l.unit_price) || 0,
          discount_amount: parseFloat(l.discount_amount) || 0,
          tax_rate: (parseFloat(l.tax_rate) || 0) / 100,
        })),
    });

    setPending(false);
    if (!result.ok) {
      toast.error(
        nextStatus === "quotation" ? "Couldn't save the quotation" : "Couldn't save the invoice",
        { description: result.error }
      );
      return;
    }
    toast.success(
      nextStatus === "draft"
        ? "Draft saved"
        : nextStatus === "quotation"
          ? "Quotation saved"
          : "Invoice saved"
    );
    queryClient.invalidateQueries({ queryKey: ["invoices"] });
    router.push(`/invoices/${result.invoice_id}`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0" asChild>
            <Link href="/invoices" aria-label="Back to invoices">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl font-bold">
              {isEditing ? `Edit ${existing?.invoice_number ?? "invoice"}` : "New invoice"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {isEditing
                ? "Adjust the lines below and re-save."
                : "Compose a new invoice or quotation. Numbers are allocated on save."}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleSubmit("draft")}
            disabled={pending}
          >
            {pending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-2 h-4 w-4" />
            )}
            Save draft
          </Button>
          <Button
            size="sm"
            onClick={() => handleSubmit("send")}
            disabled={pending}
          >
            {pending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-2 h-4 w-4" />
            )}
            Save &amp; finalise
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left column — line items + dates */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Calendar className="h-4 w-4" /> Dates &amp; status
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Issue date</Label>
                <Input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Due date (optional)</Label>
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Document type</Label>
                <Select
                  value={status}
                  onValueChange={(v) => setStatus(v as InvoiceStatus)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-4 w-4" /> Line items
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className="space-y-2 rounded-md border p-3"
                >
                  <div className="flex items-end gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Product (optional)
                      </Label>
                      <Select
                        value={line.product_id ?? ""}
                        onValueChange={(v) => pickProduct(idx, v)}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Pick a product to autofill" />
                        </SelectTrigger>
                        <SelectContent>
                          {products?.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name}
                              
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeLine(idx)}
                      disabled={lines.length === 1}
                      aria-label="Remove line"
                      className="h-10 w-10 text-destructive shrink-0 sm:h-9 sm:w-9"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Item name
                      </Label>
                      <Input
                        value={line.name}
                        onChange={(e) =>
                          patchLine(idx, { name: e.target.value })
                        }
                        placeholder="e.g. Consulting hours"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Description (optional)
                      </Label>
                      <Input
                        value={line.description}
                        onChange={(e) =>
                          patchLine(idx, { description: e.target.value })
                        }
                        placeholder="Shown under the item name"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Qty</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.quantity}
                        onChange={(e) =>
                          patchLine(idx, { quantity: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Unit price
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.unit_price}
                        onChange={(e) =>
                          patchLine(idx, { unit_price: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Discount
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.discount_amount}
                        onChange={(e) =>
                          patchLine(idx, { discount_amount: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Tax %
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={line.tax_rate}
                        onChange={(e) =>
                          patchLine(idx, { tax_rate: e.target.value })
                        }
                      />
                    </div>
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addLine}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Add line
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Notes &amp; terms</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="invNotes">Notes</Label>
                <Textarea
                  id="invNotes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Internal-facing notes printed on the invoice"
                  rows={2}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invTerms">Terms &amp; conditions</Label>
                <Textarea
                  id="invTerms"
                  value={terms}
                  onChange={(e) => setTerms(e.target.value)}
                  placeholder="Payment terms, late fees, warranty"
                  rows={3}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invFooter">Footer (optional)</Label>
                <Input
                  id="invFooter"
                  value={footer}
                  onChange={(e) => setFooter(e.target.value)}
                  placeholder="Thank you for your business!"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right column — customer + totals + recurring */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <User className="h-4 w-4" /> Customer
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label>Pick a customer</Label>
                <Select
                  value={customerId}
                  onValueChange={handleSelectCustomer}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Walk-in / one-off" />
                  </SelectTrigger>
                  <SelectContent>
                    {customers?.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                        {c.phone ? ` · ${c.phone}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Name</Label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Email</Label>
                  <Input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Phone</Label>
                  <Input
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Address</Label>
                <Textarea
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  rows={2}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="tabular-nums">
                  GH₵ {totals.subtotal.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="invDiscount" className="text-muted-foreground text-sm">
                  Invoice discount
                </Label>
                <Input
                  id="invDiscount"
                  type="number"
                  step="0.01"
                  min="0"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  className="w-28 h-8 text-right tabular-nums"
                />
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Tax</span>
                <span className="tabular-nums">
                  GH₵ {totals.totalTax.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between font-bold border-t pt-2">
                <span>Total</span>
                <span className="tabular-nums">
                  GH₵ {totals.grandTotal.toFixed(2)}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Repeat className="h-4 w-4" /> Recurring
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="mt-0.5"
                />
                <div>
                  <span className="font-medium">
                    Issue this invoice on a schedule
                  </span>
                  <p className="text-xs text-muted-foreground">
                    Future copies inherit these line items, amounts, and
                    customer details. Generate the next one manually from the
                    invoice detail page.
                  </p>
                </div>
              </label>
              {isRecurring && (
                <Select
                  value={recurringInterval}
                  onValueChange={(v) =>
                    setRecurringInterval(v as InvoiceRecurringInterval)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RECURRING_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function newLine(defaultTaxRate: number): LineDraft {
  return {
    product_id: null,
    variant_id: null,
    name: "",
    description: "",
    quantity: "1",
    unit_price: "",
    discount_amount: "0",
    tax_rate: ((defaultTaxRate ?? 0) * 100).toString(),
  };
}

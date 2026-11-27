"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  Building2,
  Loader2,
  Receipt,
  Percent,
  CreditCard,
  ShieldCheck,
  Package,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  updateOrganisationAction,
  updateOrgSettingsAction,
  type OrgActionResult,
} from "@/lib/organisation/actions";
import { SUPPORTED_CURRENCIES } from "@/constants/defaults";
import { useAuthStore } from "@/stores/auth-store";
import { StaffAccessCard } from "@/components/organisation/staff-access-card";
import { toast } from "@/lib/toast";
import type { IndustryType, PaymentMethod } from "@/types/database";

const INDUSTRY_OPTIONS: { value: IndustryType; label: string }[] = [
  { value: "retail", label: "Retail Shop" },
  { value: "supermarket", label: "Supermarket / Grocery" },
  { value: "pharmacy", label: "Pharmacy / Clinic" },
  { value: "restaurant", label: "Restaurant / Cafe" },
  { value: "wholesale", label: "Wholesale / B2B" },
  { value: "custom", label: "Other" },
];

const TIMEZONE_OPTIONS = [
  "Africa/Accra",
  "Africa/Lagos",
  "Africa/Nairobi",
  "Africa/Johannesburg",
  "Africa/Cairo",
  "Europe/London",
  "America/New_York",
  "UTC",
];

const LOCALE_OPTIONS = [
  { value: "en-GH", label: "English (Ghana)" },
  { value: "en-NG", label: "English (Nigeria)" },
  { value: "en-KE", label: "English (Kenya)" },
  { value: "en-ZA", label: "English (South Africa)" },
  { value: "en-GB", label: "English (UK)" },
  { value: "en-US", label: "English (US)" },
  { value: "fr-FR", label: "French" },
];

const PAYMENT_METHOD_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "mobile_money", label: "Mobile Money" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "store_credit", label: "Store Credit" },
];

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {label}
    </Button>
  );
}

export function OrganisationPageClient() {
  const organisation = useAuthStore((s) => s.organisation);
  const setOrganisation = useAuthStore((s) => s.setOrganisation);

  const [generalState, generalAction] = useActionState<
    OrgActionResult | null,
    FormData
  >(updateOrganisationAction, null);
  const [settingsState, settingsAction] = useActionState<
    OrgActionResult | null,
    FormData
  >(updateOrgSettingsAction, null);

  // Controlled state for the General form
  const [name, setName] = useState(organisation?.name ?? "");
  const [industry, setIndustry] = useState<IndustryType>(
    organisation?.industry ?? "retail"
  );

  // Controlled state for the Settings form
  const s = organisation?.settings;
  const [currency, setCurrency] = useState(s?.currency ?? "GHS");
  const [locale, setLocale] = useState(s?.locale ?? "en-GH");
  const [timezone, setTimezone] = useState(s?.timezone ?? "Africa/Accra");
  const [taxLabel, setTaxLabel] = useState(s?.tax_label ?? "VAT");
  const [taxRate, setTaxRate] = useState(String(s?.default_tax_rate ?? 0.15));
  const [taxInclusive, setTaxInclusive] = useState(
    s?.tax_inclusive_pricing ?? false
  );
  const [receiptHeader, setReceiptHeader] = useState(s?.receipt_header ?? "");
  const [receiptFooter, setReceiptFooter] = useState(
    s?.receipt_footer ?? "Thank you for your purchase!"
  );
  const [invoicePrefix, setInvoicePrefix] = useState(s?.invoice_prefix ?? "INV");
  const [lowStockThreshold, setLowStockThreshold] = useState(
    String(s?.low_stock_threshold ?? 10)
  );
  const [cashierMaxDiscount, setCashierMaxDiscount] = useState(
    String(s?.cashier_max_discount_percent ?? 5)
  );
  const [requireCustomerForCredit, setRequireCustomerForCredit] = useState(
    s?.require_customer_for_credit ?? true
  );
  const [refundRequiresManagerPin, setRefundRequiresManagerPin] = useState(
    s?.refund_requires_manager_pin ?? true
  );
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(
    s?.auto_print_receipt ?? true
  );
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>(
    s?.payment_methods_enabled ?? ["cash"]
  );

  // Re-seed when the org arrives/changes. Previous-prop tracker rather than
  // useEffect — fires exactly once per real org change, no async round-trip.
  const orgIdentity = organisation
    ? `${organisation.id}:${organisation.updated_at ?? organisation.created_at ?? ""}`
    : null;
  const [prevOrgIdentity, setPrevOrgIdentity] = useState<string | null>(orgIdentity);
  if (organisation && orgIdentity !== prevOrgIdentity) {
    setPrevOrgIdentity(orgIdentity);
    setName(organisation.name);
    setIndustry(organisation.industry);
    const st = organisation.settings;
    setCurrency(st?.currency ?? "GHS");
    setLocale(st?.locale ?? "en-GH");
    setTimezone(st?.timezone ?? "Africa/Accra");
    setTaxLabel(st?.tax_label ?? "VAT");
    setTaxRate(String(st?.default_tax_rate ?? 0.15));
    setTaxInclusive(st?.tax_inclusive_pricing ?? false);
    setReceiptHeader(st?.receipt_header ?? "");
    setReceiptFooter(st?.receipt_footer ?? "Thank you for your purchase!");
    setInvoicePrefix(st?.invoice_prefix ?? "INV");
    setLowStockThreshold(String(st?.low_stock_threshold ?? 10));
    setCashierMaxDiscount(String(st?.cashier_max_discount_percent ?? 5));
    setRequireCustomerForCredit(st?.require_customer_for_credit ?? true);
    setRefundRequiresManagerPin(st?.refund_requires_manager_pin ?? true);
    setAutoPrintReceipt(st?.auto_print_receipt ?? true);
    setPaymentMethods(st?.payment_methods_enabled ?? ["cash"]);
  }

  // Mirror successful General update into the Zustand store
  useEffect(() => {
    if (!generalState) return;
    if (!generalState.ok) {
      toast.error("Couldn't update the organisation", {
        description: generalState.error,
      });
      return;
    }
    toast.success(generalState.message ?? "Organisation updated");
    if (organisation) {
      setOrganisation({ ...organisation, name, industry });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generalState]);

  useEffect(() => {
    if (!settingsState) return;
    if (!settingsState.ok) {
      toast.error("Couldn't save settings", {
        description: settingsState.error,
      });
      return;
    }
    toast.success(settingsState.message ?? "Settings saved");
    if (organisation) {
      setOrganisation({
        ...organisation,
        settings: {
          ...organisation.settings,
          currency,
          locale,
          timezone,
          tax_label: taxLabel,
          default_tax_rate: Number(taxRate) || 0,
          tax_inclusive_pricing: taxInclusive,
          receipt_header: receiptHeader,
          receipt_footer: receiptFooter,
          invoice_prefix: invoicePrefix,
          low_stock_threshold: Math.floor(Number(lowStockThreshold) || 0),
          cashier_max_discount_percent: Number(cashierMaxDiscount) || 0,
          require_customer_for_credit: requireCustomerForCredit,
          refund_requires_manager_pin: refundRequiresManagerPin,
          auto_print_receipt: autoPrintReceipt,
          payment_methods_enabled: paymentMethods,
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsState]);

  if (!organisation) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  function togglePaymentMethod(method: PaymentMethod) {
    setPaymentMethods((prev) =>
      prev.includes(method) ? prev.filter((m) => m !== method) : [...prev, method]
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-foreground sm:text-2xl">Organisation</h1>
        <p className="text-sm text-muted-foreground">
          Business details, regional settings, tax, receipts, and policies
        </p>
      </div>

      {/* Plan / status summary */}
      <Card>
        <CardContent className="py-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="flex w-full min-w-0 items-center gap-3 sm:w-auto">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                <Building2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold break-words">{organisation.name}</p>
                <p className="text-xs text-muted-foreground break-all">
                  {organisation.slug}
                </p>
              </div>
            </div>
            <Separator orientation="vertical" className="hidden h-10 sm:block" />
            <div>
              <p className="text-xs text-muted-foreground">Plan</p>
              <Badge className="capitalize">{organisation.plan}</Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Industry</p>
              <Badge variant="secondary" className="capitalize">
                {organisation.industry}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Status</p>
              <Badge
                variant={organisation.is_active ? "success" : "destructive"}
              >
                {organisation.is_active ? "Active" : "Inactive"}
              </Badge>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="general" className="space-y-4">
        <TabsList className="grid w-full grid-cols-3 sm:w-auto sm:inline-flex">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="settings">Operations</TabsTrigger>
          <TabsTrigger value="access">Staff access</TabsTrigger>
        </TabsList>

        {/* ─── STAFF ACCESS ────────────────────────────────────────────── */}
        <TabsContent value="access">
          <StaffAccessCard />
        </TabsContent>

        {/* ─── GENERAL ─────────────────────────────────────────────────── */}
        <TabsContent value="general">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Business Details</CardTitle>
              <CardDescription>
                Your business name and industry. These appear on receipts and
                inform default feature settings.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form action={generalAction} className="space-y-4">

                <div className="space-y-1.5">
                  <Label htmlFor="name">Business Name</Label>
                  <Input
                    id="name"
                    name="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="industry">Industry</Label>
                  <input type="hidden" name="industry" value={industry} />
                  <Select
                    value={industry}
                    onValueChange={(v) => setIndustry(v as IndustryType)}
                  >
                    <SelectTrigger id="industry">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {INDUSTRY_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <Separator />

                <div className="flex justify-end">
                  <SubmitButton label="Save Changes" />
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ─── OPERATIONS (settings jsonb) ─────────────────────────────── */}
        <TabsContent value="settings">
          <form action={settingsAction} className="space-y-4">

            {/* Regional */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Building2 className="h-4 w-4 text-primary" />
                  Regional
                </CardTitle>
                <CardDescription>
                  Currency, language, and timezone defaults for reports and receipts.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Currency</Label>
                  <input type="hidden" name="currency" value={currency} />
                  <Select value={currency} onValueChange={setCurrency}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.symbol} {c.code} ({c.name})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Locale</Label>
                  <input type="hidden" name="locale" value={locale} />
                  <Select value={locale} onValueChange={setLocale}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LOCALE_OPTIONS.map((l) => (
                        <SelectItem key={l.value} value={l.value}>
                          {l.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Timezone</Label>
                  <input type="hidden" name="timezone" value={timezone} />
                  <Select value={timezone} onValueChange={setTimezone}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIMEZONE_OPTIONS.map((tz) => (
                        <SelectItem key={tz} value={tz}>
                          {tz}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>

            {/* Tax */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Percent className="h-4 w-4 text-primary" />
                  Tax
                </CardTitle>
                <CardDescription>
                  Default tax rate and label applied to new products.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="tax_label">Tax Label</Label>
                    <Input
                      id="tax_label"
                      name="tax_label"
                      value={taxLabel}
                      onChange={(e) => setTaxLabel(e.target.value)}
                      placeholder="VAT"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="default_tax_rate">
                      Default Rate (0 to 1){" "}
                      <span className="text-muted-foreground text-xs">
                        e.g. 0.15 = 15%
                      </span>
                    </Label>
                    <Input
                      id="default_tax_rate"
                      name="default_tax_rate"
                      type="number"
                      step="0.01"
                      min="0"
                      max="1"
                      value={taxRate}
                      onChange={(e) => setTaxRate(e.target.value)}
                    />
                  </div>
                </div>

                <SwitchRow
                  label="Tax-Inclusive Pricing"
                  description="Prices shown to customers already include tax."
                  name="tax_inclusive_pricing"
                  checked={taxInclusive}
                  onCheckedChange={setTaxInclusive}
                />
              </CardContent>
            </Card>

            {/* Receipts & invoices */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Receipt className="h-4 w-4 text-primary" />
                  Receipts & Invoices
                </CardTitle>
                <CardDescription>
                  What appears at the top and bottom of printed receipts.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="receipt_header">Receipt Header</Label>
                  <Textarea
                    id="receipt_header"
                    name="receipt_header"
                    value={receiptHeader}
                    onChange={(e) => setReceiptHeader(e.target.value)}
                    placeholder="Your Business Name&#10;123 Main Street, Accra&#10;+233 24 000 0000"
                    rows={3}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="receipt_footer">Receipt Footer</Label>
                  <Textarea
                    id="receipt_footer"
                    name="receipt_footer"
                    value={receiptFooter}
                    onChange={(e) => setReceiptFooter(e.target.value)}
                    placeholder="Thank you for your purchase!"
                    rows={2}
                  />
                </div>

                <div className="space-y-1.5 max-w-xs">
                  <Label htmlFor="invoice_prefix">Invoice Prefix</Label>
                  <Input
                    id="invoice_prefix"
                    name="invoice_prefix"
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value)}
                    placeholder="INV"
                  />
                </div>

                <SwitchRow
                  label="Auto-Print Receipt"
                  description="Automatically print a receipt after every completed sale."
                  name="auto_print_receipt"
                  checked={autoPrintReceipt}
                  onCheckedChange={setAutoPrintReceipt}
                />
              </CardContent>
            </Card>

            {/* Payments */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CreditCard className="h-4 w-4 text-primary" />
                  Accepted Payment Methods
                </CardTitle>
                <CardDescription>
                  Which payment options appear in checkout. Cash is always recommended.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-2">
                  {PAYMENT_METHOD_OPTIONS.map((opt) => {
                    const checked = paymentMethods.includes(opt.value);
                    return (
                      <label
                        key={opt.value}
                        className="flex items-center justify-between gap-3 rounded-md border border-input px-3 py-2.5 cursor-pointer hover:bg-accent/40 transition-colors"
                      >
                        <span className="text-sm font-medium">{opt.label}</span>
                        <Switch
                          checked={checked}
                          onCheckedChange={() => togglePaymentMethod(opt.value)}
                        />
                      </label>
                    );
                  })}
                </div>
                {paymentMethods.map((m) => (
                  <input
                    key={m}
                    type="hidden"
                    name="payment_methods"
                    value={m}
                  />
                ))}
              </CardContent>
            </Card>

            {/* Inventory */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Package className="h-4 w-4 text-primary" />
                  Inventory
                </CardTitle>
                <CardDescription>
                  Controls for stock thresholds and negative stock handling.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5 max-w-xs">
                  <Label htmlFor="low_stock_threshold">
                    Low-Stock Threshold
                  </Label>
                  <Input
                    id="low_stock_threshold"
                    name="low_stock_threshold"
                    type="number"
                    min="0"
                    step="1"
                    value={lowStockThreshold}
                    onChange={(e) => setLowStockThreshold(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Products with quantity at or below this are flagged as low.
                  </p>
                </div>

              </CardContent>
            </Card>

            {/* Policies */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  Policies
                </CardTitle>
                <CardDescription>
                  Guardrails for cashiers and refunds.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5 max-w-xs">
                  <Label htmlFor="cashier_max_discount_percent">
                    Cashier Max Discount (%)
                  </Label>
                  <Input
                    id="cashier_max_discount_percent"
                    name="cashier_max_discount_percent"
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={cashierMaxDiscount}
                    onChange={(e) => setCashierMaxDiscount(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Larger discounts require a manager override.
                  </p>
                </div>

                <SwitchRow
                  label="Require Customer for Credit Sales"
                  description="Don't allow on-account sales without a customer attached."
                  name="require_customer_for_credit"
                  checked={requireCustomerForCredit}
                  onCheckedChange={setRequireCustomerForCredit}
                />

                <SwitchRow
                  label="Refunds Require Manager PIN"
                  description="A manager PIN is required to approve any refund."
                  name="refund_requires_manager_pin"
                  checked={refundRequiresManagerPin}
                  onCheckedChange={setRefundRequiresManagerPin}
                />
              </CardContent>
            </Card>

            <div className="flex justify-end pb-4">
              <SubmitButton label="Save All Settings" />
            </div>
          </form>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SwitchRow({
  label,
  description,
  name,
  checked,
  onCheckedChange,
}: {
  label: string;
  description: string;
  name: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-md border border-input p-3">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {/* Hidden input ensures the value shows up in FormData whether checked or not.
          Radix Switch doesn't emit a value when unchecked. */}
      {checked && <input type="hidden" name={name} value="on" />}
      <Switch checked={checked} onCheckedChange={onCheckedChange} className="shrink-0" />
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import {
  Loader2,
  Banknote,
  Smartphone,
  CreditCard,
  Building2,
  Wallet,
  CheckCircle2,
  Plus,
  X,
  ArrowLeft,
  Send,
  Split,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { toast } from "@/lib/toast";
import { SendReceiptDialog } from "@/components/receipts/send-receipt-dialog";
import type { ReceiptPayload } from "@/lib/receipts/share";
import type { PaymentMethod } from "@/types/database";
import type { CheckoutPayment } from "@/lib/checkout/actions";

/**
 * POS payment capture.
 *
 * Single mode is the fast path — for cash-only orgs it renders exactly the
 * classic tender/change flow (same tap count). Multi-method orgs get a
 * method row; non-cash methods charge the full total with an optional
 * reference. Split mode records multiple tenders until the total is
 * covered; only cash may overpay (change comes from cash alone).
 *
 * Part payment: when `balance` allows it, the cashier can take less than
 * the total and leave the rest owing (cash short in single mode, or any
 * mix of tenders in split mode). The same dialog collects that balance
 * later, with `purpose="balance"`.
 *
 * Money convention: every CheckoutPayment.amount is the amount APPLIED to
 * the sale. Cash tendered/change ride in provider_data {tendered,
 * change_due} — see CheckoutPayment in src/lib/checkout/actions.ts.
 */

const EPS = 0.005;
const round2 = (n: number) => Math.round(n * 100) / 100;

type MomoNetwork = "mtn" | "telecel" | "at";

const METHOD_ORDER: PaymentMethod[] = [
  "cash",
  "mobile_money",
  "card",
  "bank_transfer",
  "store_credit",
];

const METHOD_META: Record<
  PaymentMethod,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    refPlaceholder?: string;
  }
> = {
  cash: { label: "Cash", icon: Banknote },
  mobile_money: {
    label: "Mobile money",
    icon: Smartphone,
    refPlaceholder: "MoMo transaction ID (optional)",
  },
  card: {
    label: "Card",
    icon: CreditCard,
    refPlaceholder: "Auth code / last 4 (optional)",
  },
  bank_transfer: {
    label: "Bank transfer",
    icon: Building2,
    refPlaceholder: "Transfer reference (optional)",
  },
  store_credit: { label: "Store credit", icon: Wallet },
  // Expense-side tender types (00078). Never offered at the POS — orgs can't
  // enable them in payment_methods_enabled — but the record must stay total
  // over the PaymentMethod union.
  cheque: {
    label: "Cheque",
    icon: Banknote,
    refPlaceholder: "Cheque number (optional)",
  },
  other: { label: "Other", icon: Wallet },
};

const MOMO_NETWORKS: { value: MomoNetwork; label: string }[] = [
  { value: "mtn", label: "MTN" },
  { value: "telecel", label: "Telecel" },
  { value: "at", label: "AT" },
];

type SplitRow = {
  id: number;
  method: PaymentMethod;
  amount: number;
  provider_ref?: string;
  momo_network?: MomoNetwork;
  momo_phone?: string;
};

interface PaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  totalAmount: number;
  currency: string;
  /** Org's payment_methods_enabled — falls back to cash-only when empty. */
  enabledMethods: PaymentMethod[];
  /** Attached customer, if any — gates store credit. */
  customerName: string | null;
  requireCustomerForCredit: boolean;
  /**
   * Completes the sale. Returns the receipt for what was just sold, so the
   * success screen can offer to send it — the cart is cleared by then, so
   * the caller has to hand it back rather than the dialog reading it.
   * Returning null simply hides the send option.
   */
  onConfirm: (
    payments: CheckoutPayment[],
    opts: { owing: number }
  ) => Promise<ReceiptPayload | null>;
  /**
   * Whether the customer may pay part now and owe the rest.
   * "allowed": offered. "needs_customer": explained, not offered (nobody to
   * collect from). Absent or "off": the full amount is required.
   */
  balance?: "allowed" | "needs_customer" | "off";
  /** "balance" when collecting money still owed on an earlier sale. */
  purpose?: "sale" | "balance";
}

export function PaymentDialog({
  open,
  onOpenChange,
  totalAmount,
  currency,
  enabledMethods,
  customerName,
  requireCustomerForCredit,
  onConfirm,
  balance = "off",
  purpose = "sale",
}: PaymentDialogProps) {
  const collecting = purpose === "balance";
  const ordered = METHOD_ORDER.filter((m) => enabledMethods.includes(m));
  const methods: PaymentMethod[] = ordered.length > 0 ? ordered : ["cash"];
  const storeCreditBlocked = requireCustomerForCredit && !customerName;

  const [mode, setMode] = useState<"single" | "split">("single");
  const [method, setMethod] = useState<PaymentMethod>(methods[0]);
  const [cashTendered, setCashTendered] = useState("");
  const [providerRef, setProviderRef] = useState("");
  // Session-sticky: pre-selects on the next MoMo sale (not reset on close).
  const [momoNetwork, setMomoNetwork] = useState<MomoNetwork | null>(null);
  // Per-sale (reset on close): the payer's number, for statement matching.
  const [momoPhone, setMomoPhone] = useState("");

  const [rows, setRows] = useState<SplitRow[]>([]);
  const [composerMethod, setComposerMethod] = useState<PaymentMethod>(
    methods[0]
  );
  const [composerAmount, setComposerAmount] = useState("");
  const [composerRef, setComposerRef] = useState("");
  const [composerPhone, setComposerPhone] = useState("");
  const [splitError, setSplitError] = useState("");
  const rowId = useRef(0);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [successChange, setSuccessChange] = useState(0);
  const [successOwing, setSuccessOwing] = useState(0);
  /** The sale just completed, for the "Send receipt" step. */
  const [receipt, setReceipt] = useState<ReceiptPayload | null>(null);
  const [sendOpen, setSendOpen] = useState(false);

  // Settings can shrink the enabled set mid-session — never render an
  // invalid selection.
  const activeMethod = methods.includes(method) ? method : methods[0];
  const activeComposer = methods.includes(composerMethod)
    ? composerMethod
    : methods[0];

  // ── Single-mode cash math (identical to the classic dialog) ──
  const tenderedAmount = parseFloat(cashTendered) || 0;
  const changeDue = Math.max(0, round2(tenderedAmount - totalAmount));
  const isEnough = tenderedAmount >= totalAmount - EPS;

  const quickAmounts = [
    Math.ceil(totalAmount),
    Math.ceil(totalAmount / 5) * 5,
    Math.ceil(totalAmount / 10) * 10,
    Math.ceil(totalAmount / 20) * 20,
    Math.ceil(totalAmount / 50) * 50,
    Math.ceil(totalAmount / 100) * 100,
  ];
  const uniqueQuickAmounts = [...new Set(quickAmounts)]
    .filter((a) => a >= totalAmount)
    .sort((a, b) => a - b)
    .slice(0, 4);

  // ── Split math ──
  const paidTotal = round2(rows.reduce((s, r) => s + r.amount, 0));
  const remaining = Math.max(0, round2(totalAmount - paidTotal));
  const splitReady = paidTotal >= totalAmount - EPS;
  const splitChange = Math.max(0, round2(paidTotal - totalAmount));
  const composerEffective =
    composerAmount === "" ? remaining : parseFloat(composerAmount) || 0;

  function nextRowId() {
    rowId.current += 1;
    return rowId.current;
  }

  function handleAddRow() {
    const amt = round2(composerEffective);
    if (amt <= 0 || !Number.isFinite(amt)) return;
    if (activeComposer !== "cash" && amt > remaining + EPS) {
      setSplitError("Only cash can exceed the remaining balance");
      return;
    }
    setSplitError("");

    if (activeComposer === "cash") {
      // A second cash tender merges — separate cash rows are meaningless
      // and complicate change math.
      setRows((prev) => {
        const existing = prev.find((r) => r.method === "cash");
        if (existing) {
          return prev.map((r) =>
            r.method === "cash" ? { ...r, amount: round2(r.amount + amt) } : r
          );
        }
        return [...prev, { id: nextRowId(), method: "cash", amount: amt }];
      });
    } else {
      setRows((prev) => [
        ...prev,
        {
          id: nextRowId(),
          method: activeComposer,
          amount: amt,
          provider_ref: composerRef.trim() || undefined,
          momo_network:
            activeComposer === "mobile_money"
              ? momoNetwork ?? undefined
              : undefined,
          momo_phone:
            activeComposer === "mobile_money"
              ? composerPhone.trim() || undefined
              : undefined,
        },
      ]);
    }
    setComposerAmount("");
    setComposerRef("");
    setComposerPhone("");
  }

  function buildPayments(): CheckoutPayment[] {
    if (mode === "single") {
      if (activeMethod === "cash") {
        return [
          {
            method: "cash",
            // Short of the total only on a part payment, where every cedi
            // tendered goes against the sale.
            amount: round2(Math.min(totalAmount, tenderedAmount)),
            provider_data: {
              tendered: round2(tenderedAmount),
              change_due: changeDue,
            },
          },
        ];
      }
      const payment: CheckoutPayment = {
        method: activeMethod,
        amount: round2(totalAmount),
      };
      const ref = providerRef.trim();
      if (ref) payment.provider_ref = ref;
      if (activeMethod === "mobile_money") {
        const pd: Record<string, unknown> = {};
        if (momoNetwork) pd.momo_network = momoNetwork;
        if (momoPhone.trim()) pd.momo_phone = momoPhone.trim();
        if (Object.keys(pd).length > 0) payment.provider_data = pd;
      }
      return [payment];
    }

    // Split: non-cash rows pass through; the cash row absorbs the change.
    const out: CheckoutPayment[] = [];
    for (const r of rows) {
      if (r.method === "cash") continue;
      const payment: CheckoutPayment = { method: r.method, amount: r.amount };
      if (r.provider_ref) payment.provider_ref = r.provider_ref;
      if (r.momo_network || r.momo_phone) {
        const pd: Record<string, unknown> = {};
        if (r.momo_network) pd.momo_network = r.momo_network;
        if (r.momo_phone) pd.momo_phone = r.momo_phone;
        payment.provider_data = pd;
      }
      out.push(payment);
    }
    const cashRow = rows.find((r) => r.method === "cash");
    if (cashRow) {
      out.push({
        method: "cash",
        amount: round2(cashRow.amount - splitChange),
        provider_data: {
          tendered: round2(cashRow.amount),
          change_due: splitChange,
        },
      });
    }
    return out;
  }

  async function handleConfirm(partial = false) {
    if (!partial) {
      if (mode === "single" && activeMethod === "cash" && !isEnough) return;
      if (mode === "split" && !splitReady) return;
    } else if (balance !== "allowed") {
      return;
    }

    setIsProcessing(true);
    try {
      const payments = buildPayments();
      const paid = round2(payments.reduce((s, p) => s + p.amount, 0));
      const owing = Math.max(0, round2(totalAmount - paid));
      setReceipt(await onConfirm(payments, { owing }));
      setSuccessOwing(owing);
      setSuccessChange(
        mode === "split"
          ? splitChange
          : activeMethod === "cash"
            ? changeDue
            : 0
      );
      setIsComplete(true);
      toast.success(
        collecting
          ? "Payment recorded"
          : owing > 0
            ? "Sale saved with a balance owing"
            : "Payment complete"
      );
    } catch (err) {
      toast.error("Couldn't complete the payment", {
        description: friendlyErrorMessage(
          err,
          "Payment couldn't be completed. Please try again."
        ),
      });
    } finally {
      setIsProcessing(false);
    }
  }

  function handleClose() {
    // Reset everything except the sticky MoMo network.
    setMode("single");
    setMethod(methods[0]);
    setCashTendered("");
    setProviderRef("");
    setMomoPhone("");
    setRows([]);
    setComposerMethod(methods[0]);
    setComposerAmount("");
    setComposerRef("");
    setComposerPhone("");
    setSplitError("");
    setIsProcessing(false);
    setIsComplete(false);
    setSuccessChange(0);
    setSuccessOwing(0);
    setReceipt(null);
    setSendOpen(false);
    onOpenChange(false);
  }

  // ── Success screen ──
  if (isComplete) {
    return (
      <>
        <Dialog open={open} onOpenChange={handleClose}>
          <DialogContent className="sm:max-w-md">
            <div className="flex flex-col items-center py-6 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-success-subtle mb-4">
                <CheckCircle2 className="h-8 w-8 text-success" />
              </div>
              <h2 className="type-title text-foreground">
                {collecting ? "Payment recorded" : "Payment complete"}
              </h2>
              {successOwing > 0 && (
                <div className="mt-3">
                  <p className="text-sm text-muted-foreground">Still owing</p>
                  <p className="text-2xl font-bold tabular-nums text-warning">
                    {currency} {successOwing.toFixed(2)}
                  </p>
                  {!collecting && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Collect it later from Recent transactions.
                    </p>
                  )}
                </div>
              )}
              {successChange > 0 && (
                <div className="mt-3">
                  <p className="text-sm text-muted-foreground">Change due</p>
                  <p className="text-3xl font-bold tabular-nums text-success">
                    {currency} {successChange.toFixed(2)}
                  </p>
                </div>
              )}

              {/* Offered, never forced: the queue behind the customer is the
                  reason "New Transaction" stays one tap away and nothing here
                  has to be dismissed first. */}
              {receipt && (
                <Button
                  variant="outline"
                  className="mt-6 w-full"
                  onClick={() => setSendOpen(true)}
                >
                  <Send className="mr-2 h-4 w-4" />
                  Send receipt
                </Button>
              )}

              <Button
                className={receipt ? "mt-2 w-full" : "mt-6 w-full"}
                onClick={handleClose}
              >
                {collecting ? "Done" : "New transaction"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {receipt && (
          <SendReceiptDialog
            open={sendOpen}
            onOpenChange={setSendOpen}
            payload={receipt}
          />
        )}
      </>
    );
  }

  const showMethodRow = methods.length > 1;
  const meta = METHOD_META[activeMethod];

  function methodButton(
    m: PaymentMethod,
    selected: boolean,
    onSelect: () => void,
    compact = false
  ) {
    const Icon = METHOD_META[m].icon;
    const blocked = m === "store_credit" && storeCreditBlocked;
    return (
      <Button
        key={m}
        type="button"
        variant={selected ? "default" : "outline"}
        size="sm"
        className={
          compact
            ? "h-9 gap-1 px-2.5 text-xs"
            : "h-auto min-w-0 flex-col gap-1 whitespace-normal px-1 py-2"
        }
        disabled={blocked || isProcessing}
        onClick={onSelect}
      >
        <Icon className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
        <span className={compact ? undefined : "text-center text-[11px] leading-tight"}>
          {METHOD_META[m].label}
        </span>
      </Button>
    );
  }

  const momoChips = (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">Network</span>
      {MOMO_NETWORKS.map((n) => (
        <Button
          key={n.value}
          type="button"
          variant={momoNetwork === n.value ? "default" : "outline"}
          size="sm"
          className="h-8 px-2.5 text-xs"
          disabled={isProcessing}
          onClick={() =>
            setMomoNetwork((prev) => (prev === n.value ? null : n.value))
          }
        >
          {n.label}
        </Button>
      ))}
    </div>
  );

  /** "Take this much now, leave the rest owing", or why it isn't offered. */
  function partPayment(paying: number) {
    if (balance === "off" || paying <= 0) return null;
    const owing = round2(totalAmount - paying);
    if (balance === "needs_customer") {
      return (
        <p className="rounded-md bg-muted px-3 py-2 text-center text-xs text-muted-foreground">
          To leave {currency} {owing.toFixed(2)} owing, add the customer to the sale first.
        </p>
      );
    }
    return (
      <Button
        variant="outline"
        className="h-auto w-full flex-col gap-0.5 whitespace-normal border-warning/40 py-2.5"
        disabled={isProcessing}
        onClick={() => handleConfirm(true)}
      >
        <span className="font-semibold">
          {collecting ? "Record" : "Take"} {currency} {paying.toFixed(2)} now
        </span>
        <span className="text-xs font-normal text-muted-foreground">
          {currency} {owing.toFixed(2)} stays owing{collecting ? "" : ", to collect later"}
        </span>
      </Button>
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {collecting
              ? "Collect balance"
              : mode === "split"
                ? "Split payment"
                : `${meta.label} payment`}
          </DialogTitle>
          <DialogDescription>
            {mode === "split"
              ? "Add each amount the customer pays, e.g. part cash, part MoMo"
              : activeMethod === "cash"
                ? "Enter the amount the customer is paying"
                : `Record a ${meta.label.toLowerCase()} payment for this sale`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {mode === "single" ? (
            <>
              {/* Amount due */}
              <div className="rounded-lg bg-muted p-4 text-center">
                <p className="text-sm text-muted-foreground">
                  {collecting ? "Still owing" : "Amount due"}
                </p>
                <p className="text-3xl font-bold text-foreground">
                  {currency} {totalAmount.toFixed(2)}
                </p>
              </div>

              {/* Method selector — hidden for single-method orgs */}
              {showMethodRow && (
                <div
                  // Up to 3 across on a phone — five methods in one row left
                  // each button ~50px wide with its label cut off — and the
                  // whole row from sm up.
                  className="grid grid-cols-[repeat(var(--cols-sm),minmax(0,1fr))] gap-2 sm:grid-cols-[repeat(var(--cols),minmax(0,1fr))]"
                  style={
                    {
                      "--cols-sm": Math.min(methods.length, 3),
                      "--cols": Math.min(methods.length, 5),
                    } as React.CSSProperties
                  }
                >
                  {methods.map((m) =>
                    methodButton(m, m === activeMethod, () => setMethod(m))
                  )}
                </div>
              )}
              {showMethodRow &&
                methods.includes("store_credit") &&
                storeCreditBlocked && (
                  <p className="text-xs text-muted-foreground">
                    Attach a customer to use store credit.
                  </p>
                )}

              {activeMethod === "cash" ? (
                <>
                  {/* Quick cash buttons */}
                  <div className="grid grid-cols-4 gap-2">
                    {uniqueQuickAmounts.map((amount) => (
                      <Button
                        key={amount}
                        variant={tenderedAmount === amount ? "default" : "outline"}
                        size="sm"
                        className="h-10 px-1 tabular-nums"
                        onClick={() => setCashTendered(amount.toString())}
                        disabled={isProcessing}
                      >
                        {amount.toFixed(0)}
                      </Button>
                    ))}
                  </div>

                  {/* Cash tendered input */}
                  <div className="space-y-1.5">
                    <Label htmlFor="cashTendered">Cash Paid</Label>
                    <div className="relative">
                      <Banknote className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="cashTendered"
                        type="number"
                        step="0.01"
                        min="0"
                        value={cashTendered}
                        onChange={(e) => setCashTendered(e.target.value)}
                        placeholder="0.00"
                        className="pl-10 text-lg h-12"
                        autoFocus
                        disabled={isProcessing}
                      />
                    </div>
                  </div>

                  {/* Change calculation */}
                  {tenderedAmount > 0 && (
                    <>
                      <Separator />
                      <div className="flex items-center justify-between">
                        <span className="text-sm text-muted-foreground">
                          Change Due
                        </span>
                        <span
                          className={`text-lg font-bold ${isEnough ? "text-success" : "text-destructive"}`}
                        >
                          {isEnough
                            ? `${currency} ${changeDue.toFixed(2)}`
                            : `Short ${currency} ${(totalAmount - tenderedAmount).toFixed(2)}`}
                        </span>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    Charging{" "}
                    <span className="font-semibold text-foreground">
                      {currency} {totalAmount.toFixed(2)}
                    </span>{" "}
                    to {meta.label}
                    {activeMethod === "store_credit" && customerName
                      ? ` for ${customerName}`
                      : ""}
                    .
                  </p>

                  {activeMethod === "mobile_money" && momoChips}

                  {activeMethod === "mobile_money" && (
                    <div className="space-y-1.5">
                      <Label htmlFor="momoPhone">Customer phone</Label>
                      <Input
                        id="momoPhone"
                        type="tel"
                        inputMode="tel"
                        value={momoPhone}
                        onChange={(e) => setMomoPhone(e.target.value)}
                        placeholder="Number paying the MoMo (optional)"
                        disabled={isProcessing}
                      />
                    </div>
                  )}

                  {meta.refPlaceholder && (
                    <div className="space-y-1.5">
                      <Label htmlFor="providerRef">Reference</Label>
                      <Input
                        id="providerRef"
                        value={providerRef}
                        onChange={(e) => setProviderRef(e.target.value)}
                        placeholder={meta.refPlaceholder}
                        disabled={isProcessing}
                      />
                    </div>
                  )}

                  {activeMethod === "store_credit" && (
                    <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                      Records a store-credit tender against this sale. Customer
                      balances are not debited automatically yet.
                    </p>
                  )}
                </>
              )}

              {/* Confirm */}
              <Button
                className="w-full h-12 text-base"
                onClick={() => handleConfirm()}
                disabled={
                  isProcessing || (activeMethod === "cash" && !isEnough)
                }
              >
                {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {activeMethod === "cash" && !isEnough
                  ? "Insufficient amount"
                  : `Confirm payment: ${currency} ${totalAmount.toFixed(2)}`}
              </Button>

              {activeMethod === "cash" &&
                tenderedAmount > 0 &&
                !isEnough &&
                partPayment(round2(tenderedAmount))}

              {showMethodRow && (
                <Button
                  variant="outline"
                  className="h-11 w-full gap-2"
                  disabled={isProcessing}
                  onClick={() => {
                    setMode("split");
                    setComposerMethod(methods[0]);
                    setComposerAmount("");
                    setSplitError("");
                  }}
                >
                  <Split className="h-4 w-4" />
                  {methods.includes("cash") && methods.includes("mobile_money")
                    ? "Split payment: cash + MoMo"
                    : "Split between payment methods"}
                </Button>
              )}
            </>
          ) : (
            <>
              {/* Split summary */}
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted p-3 text-center">
                <div>
                  <p className="text-[11px] text-muted-foreground">
                    {collecting ? "Owing" : "Amount due"}
                  </p>
                  <p className="text-sm font-semibold">
                    {currency} {totalAmount.toFixed(2)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">Paid</p>
                  <p className="text-sm font-semibold">
                    {currency} {paidTotal.toFixed(2)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">Remaining</p>
                  <p
                    className={`text-sm font-bold ${remaining <= EPS ? "text-success" : "text-foreground"}`}
                  >
                    {currency} {remaining.toFixed(2)}
                  </p>
                </div>
              </div>

              {/* Tender list */}
              {rows.length > 0 && (
                <div className="space-y-1.5">
                  {rows.map((r) => {
                    const RowIcon = METHOD_META[r.method].icon;
                    return (
                      <div
                        key={r.id}
                        className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                      >
                        <RowIcon className="h-4 w-4 text-muted-foreground" />
                        <span className="min-w-0 flex-1 break-words">
                          {METHOD_META[r.method].label}
                          {r.momo_network && (
                            <span className="ml-1 text-xs uppercase text-muted-foreground">
                              · {r.momo_network}
                            </span>
                          )}
                          {r.momo_phone && (
                            <span className="ml-1 text-xs text-muted-foreground">
                              · {r.momo_phone}
                            </span>
                          )}
                          {r.provider_ref && (
                            <span className="ml-1 text-xs text-muted-foreground">
                              · {r.provider_ref}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-medium tabular-nums">
                          {currency} {r.amount.toFixed(2)}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 shrink-0 p-0"
                          aria-label="Remove tender"
                          disabled={isProcessing}
                          onClick={() =>
                            setRows((prev) => prev.filter((x) => x.id !== r.id))
                          }
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Composer */}
              {!splitReady && (
                <div className="space-y-3 rounded-lg border p-3">
                  <div className="flex flex-wrap gap-1.5">
                    {methods.map((m) =>
                      methodButton(
                        m,
                        m === activeComposer,
                        () => setComposerMethod(m),
                        true
                      )
                    )}
                  </div>

                  <div className="flex gap-2">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={composerAmount}
                      onChange={(e) => setComposerAmount(e.target.value)}
                      placeholder={remaining.toFixed(2)}
                      className="h-9"
                      disabled={isProcessing}
                    />
                    <Button
                      size="sm"
                      className="h-9 shrink-0"
                      disabled={
                        isProcessing ||
                        composerEffective <= 0 ||
                        !Number.isFinite(composerEffective)
                      }
                      onClick={handleAddRow}
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      Add
                    </Button>
                  </div>

                  {activeComposer === "mobile_money" && momoChips}
                  {activeComposer === "mobile_money" && (
                    <Input
                      type="tel"
                      inputMode="tel"
                      value={composerPhone}
                      onChange={(e) => setComposerPhone(e.target.value)}
                      placeholder="Number paying the MoMo (optional)"
                      className="h-9"
                      disabled={isProcessing}
                    />
                  )}
                  {METHOD_META[activeComposer].refPlaceholder && (
                    <Input
                      value={composerRef}
                      onChange={(e) => setComposerRef(e.target.value)}
                      placeholder={METHOD_META[activeComposer].refPlaceholder}
                      className="h-9"
                      disabled={isProcessing}
                    />
                  )}
                  {splitError && (
                    <p className="text-xs text-destructive">{splitError}</p>
                  )}
                </div>
              )}

              {/* Charge */}
              <Button
                className="w-full h-12 text-base"
                onClick={() => handleConfirm()}
                disabled={!splitReady || isProcessing}
              >
                {isProcessing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {splitReady
                  ? splitChange > 0
                    ? `Charge (change ${currency} ${splitChange.toFixed(2)})`
                    : `Charge ${currency} ${totalAmount.toFixed(2)}`
                  : `Remaining ${currency} ${remaining.toFixed(2)}`}
              </Button>

              {!splitReady && rows.length > 0 && partPayment(paidTotal)}

              <Button
                variant="ghost"
                size="sm"
                className="w-full text-muted-foreground"
                disabled={isProcessing}
                onClick={() => {
                  setMode("single");
                  setRows([]);
                  setSplitError("");
                }}
              >
                <ArrowLeft className="mr-1 h-3.5 w-3.5" />
                Back to single payment
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

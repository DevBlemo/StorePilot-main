"use client";

import { useState } from "react";
import { Loader2, RotateCcw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { refundOrder, type RefundOrderInput } from "@/lib/orders/actions";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";
import type { OrderItem, PaymentMethod } from "@/types/database";

interface RefundDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  orderId: string;
  items: (OrderItem & { products?: { name: string } | null })[];
  /** When true, the dialog will require a manager PIN regardless of org policy. */
  forceManagerPin?: boolean;
  /** Default refund method displayed in the picker. */
  defaultMethod?: PaymentMethod;
}

const REFUND_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "mobile_money", label: "Mobile Money" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "store_credit", label: "Store Credit" },
];

/** Long enough to be a real note ("damaged"), short enough not to nag. */
const MIN_REASON = 3;

export function RefundDialog({
  open,
  onOpenChange,
  orderId,
  items,
  forceManagerPin,
  defaultMethod,
}: RefundDialogProps) {
  const [isPending, setIsPending] = useState(false);
  const queryClient = useQueryClient();

  const orgRefundPolicy = useAuthStore(
    (s) => s.organisation?.settings?.refund_requires_manager_pin ?? false
  );
  const userRole = useAuthStore((s) => s.user?.role ?? "cashier");
  const isManager = ["owner", "admin", "manager", "super_admin"].includes(
    userRole.toLowerCase()
  );
  const needsManagerPin = forceManagerPin ?? (orgRefundPolicy && !isManager);

  const [refundQtys, setRefundQtys] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    items.forEach((item) => { initial[item.id] = item.quantity.toString(); });
    return initial;
  });
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState<PaymentMethod>(defaultMethod ?? "cash");
  const [managerPin, setManagerPin] = useState("");

  const refundTotal = items.reduce((sum, item) => {
    const qty = parseFloat(refundQtys[item.id] ?? "0") || 0;
    if (qty <= 0) return sum;
    const unitTotal = item.total_amount / item.quantity;
    return sum + unitTotal * Math.min(qty, item.quantity);
  }, 0);

  // Every refund says why: it is the note the owner reads later.
  const reasonOk = reason.trim().length >= MIN_REASON;

  const hasSelection = items.some((item) => {
    const qty = parseFloat(refundQtys[item.id] ?? "0") || 0;
    return qty > 0;
  });

  async function handleRefund() {
    if (!reasonOk) {
      toast.error("Add a reason for this refund");
      return;
    }
    if (needsManagerPin && !/^\d{4}$/.test(managerPin)) {
      toast.error("Enter a manager's 4-digit PIN");
      return;
    }
    setIsPending(true);

    const itemsToRefund = items
      .map((item) => ({
        order_item_id: item.id,
        quantity: Math.min(
          parseFloat(refundQtys[item.id] ?? "0") || 0,
          item.quantity
        ),
      }))
      .filter((i) => i.quantity > 0);

    const payload: RefundOrderInput = {
      order_id: orderId,
      items: itemsToRefund,
      refund_method: method,
      manager_pin: needsManagerPin ? managerPin : undefined,
      reason: reason.trim(),
    };

    const result = await refundOrder(payload);
    setIsPending(false);

    if (!result.ok) {
      toast.error("Couldn't process the refund", { description: result.error });
      return;
    }

    queryClient.invalidateQueries({ queryKey: ["orders"] });
    queryClient.invalidateQueries({ queryKey: ["inventory"] });
    queryClient.invalidateQueries({ queryKey: ["customers"] });
    queryClient.invalidateQueries({ queryKey: ["shifts"] });
    queryClient.invalidateQueries({ queryKey: ["cash_movements"] });
    queryClient.invalidateQueries({ queryKey: ["loyalty"] });
    setManagerPin("");
    toast.success("Refund processed", {
      description: `GH₵ ${refundTotal.toFixed(2)} refunded.`,
    });
    onOpenChange(false);
  }

  function selectAll() {
    const next: Record<string, string> = {};
    items.forEach((i) => { next[i.id] = i.quantity.toString(); });
    setRefundQtys(next);
  }
  function deselectAll() {
    const next: Record<string, string> = {};
    items.forEach((i) => { next[i.id] = "0"; });
    setRefundQtys(next);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RotateCcw className="h-5 w-5" />
            Process Refund
          </DialogTitle>
          <DialogDescription>
            Select items and quantities to refund. Stock is restored automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={selectAll} disabled={isPending}>
              Full Refund
            </Button>
            <Button variant="outline" size="sm" onClick={deselectAll} disabled={isPending}>
              Clear
            </Button>
          </div>

          <div className="space-y-3">
            {items.map((item) => {
              const qty = parseFloat(refundQtys[item.id] ?? "0") || 0;
              const unitTotal = item.total_amount / item.quantity;
              const lineRefund = unitTotal * Math.min(qty, item.quantity);

              return (
                <div key={item.id} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium break-words sm:truncate">{item.product_name}</p>
                    <p className="text-xs text-muted-foreground">
                      GH₵ {item.unit_price.toFixed(2)} x {item.quantity} ordered
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">Refund qty</p>
                      <Input
                        type="number"
                        min="0"
                        max={item.quantity}
                        step="1"
                        value={refundQtys[item.id] ?? "0"}
                        onChange={(e) =>
                          setRefundQtys({ ...refundQtys, [item.id]: e.target.value })
                        }
                        className="w-16 h-10 text-sm text-center sm:h-8"
                        disabled={isPending}
                      />
                    </div>
                    {qty > 0 && (
                      <Badge variant="destructive" className="text-xs shrink-0">
                        -GH₵ {lineRefund.toFixed(2)}
                      </Badge>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <Separator />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="refundMethod" className="text-xs">Refund as</Label>
              <Select
                value={method}
                onValueChange={(v) => setMethod(v as PaymentMethod)}
              >
                <SelectTrigger id="refundMethod">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REFUND_METHODS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="refundReason" className="text-xs">
                Reason <span className="text-destructive">*</span>
              </Label>
              <Input
                id="refundReason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Damaged item"
                maxLength={300}
                required
                aria-required="true"
                disabled={isPending}
              />
            </div>
          </div>

          {needsManagerPin && (
            <div className="rounded-md border border-warning/30 bg-warning-subtle p-3">
              <div className="flex items-start gap-2 mb-2">
                <ShieldAlert className="h-4 w-4 text-warning mt-0.5 shrink-0" />
                <p className="text-xs text-foreground">
                  This refund needs manager approval. Enter a manager&apos;s 4-digit PIN.
                </p>
              </div>
              <Input
                inputMode="numeric"
                pattern="\d*"
                maxLength={4}
                value={managerPin}
                onChange={(e) => setManagerPin(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="••••"
                className="font-mono tracking-[0.5em] text-center"
                autoFocus
                disabled={isPending}
              />
            </div>
          )}

          <Separator />

          <div className="flex justify-between items-center">
            <span className="text-sm font-medium">Refund Total</span>
            <span className="text-lg font-bold text-destructive">
              GH₵ {refundTotal.toFixed(2)}
            </span>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleRefund}
            disabled={isPending || !hasSelection || !reasonOk}
          >
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Refund GH₵ {refundTotal.toFixed(2)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

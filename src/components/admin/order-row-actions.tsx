"use client";

import { useState } from "react";
import { Ban, MoreHorizontal, Receipt, StickyNote } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DestructiveConfirmDialog } from "@/components/admin/destructive-confirm-dialog";
import { OrderNoteDialog } from "@/components/admin/order-note-dialog";
import {
  adminRefundOrderAction,
  adminVoidOrderAction,
} from "@/lib/admin/orders-actions";

interface Props {
  order: {
    id: string;
    status: string;
    total_amount: number;
    currency: string;
  };
  orgId: string;
  subscriptionId: string;
}

export function OrderRowActions({ order, orgId, subscriptionId }: Props) {
  const [voidOpen, setVoidOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);

  const shortId = order.id.slice(0, 8);
  const isTerminal = order.status === "voided" || order.status === "refunded";
  const canRefund = order.status === "completed";
  const canVoid = !isTerminal;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-9 w-9 sm:h-7 sm:w-7">
            <MoreHorizontal className="h-4 w-4" />
            <span className="sr-only">Open actions</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onSelect={() => setNoteOpen(true)}>
            <StickyNote className="mr-2 h-3.5 w-3.5" />
            Add note
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={!canRefund}
            onSelect={() => setRefundOpen(true)}
          >
            <Receipt className="mr-2 h-3.5 w-3.5" />
            Refund (full)
          </DropdownMenuItem>
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            disabled={!canVoid}
            onSelect={() => setVoidOpen(true)}
          >
            <Ban className="mr-2 h-3.5 w-3.5" />
            Void
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <OrderNoteDialog
        open={noteOpen}
        onOpenChange={setNoteOpen}
        orderId={order.id}
        orderShortId={shortId}
        orgId={orgId}
        subscriptionId={subscriptionId}
      />

      <DestructiveConfirmDialog
        open={voidOpen}
        onOpenChange={setVoidOpen}
        title={`Void order ${shortId}…`}
        description={
          <>
            <p>
              Voiding flips status to <code>voided</code>, restores any
              inventory that was decremented, and reverses loyalty points
              awarded for this order.
            </p>
            <p>
              Use refund instead if a payment actually changed hands. Void
              is for orders that should not have been recorded at all.
            </p>
          </>
        }
        confirmationText={shortId}
        confirmationLabel="Type the order short-id to confirm"
        confirmLabel="Void"
        successTitle="Order voided"
        errorTitle="Couldn't void the order"
        onConfirm={async ({ reason }) => {
          const res = await adminVoidOrderAction(
            order.id,
            orgId,
            subscriptionId,
            reason
          );
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }}
      />

      <DestructiveConfirmDialog
        open={refundOpen}
        onOpenChange={setRefundOpen}
        title={`Full refund · ${shortId}…`}
        description={
          <>
            <p>
              Records a negative payment of{" "}
              <strong>
                {order.currency}{" "}
                {Number(order.total_amount).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </strong>
              , restores stock, reverses loyalty, and flips order status to{" "}
              <code>refunded</code>.
            </p>
            <p>
              Partial refunds still go through the tenant POS. The admin path
              is full-refund only.
            </p>
          </>
        }
        confirmationText={shortId}
        confirmationLabel="Type the order short-id to confirm"
        confirmLabel="Refund"
        successTitle="Order refunded"
        errorTitle="Couldn't refund the order"
        onConfirm={async ({ reason }) => {
          const res = await adminRefundOrderAction(
            order.id,
            orgId,
            subscriptionId,
            reason
          );
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }}
      />
    </>
  );
}

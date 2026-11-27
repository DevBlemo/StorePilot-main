"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Loader2, Truck, X, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useTransfer } from "@/hooks/use-transfers";
import {
  shipTransferAction,
  receiveTransferAction,
  cancelTransferAction,
} from "@/lib/transfers/actions";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import type { TransferStatus } from "@/types/database";

const STATUS_VARIANT: Record<TransferStatus, "default" | "success" | "warning" | "destructive" | "secondary"> = {
  draft: "secondary",
  in_transit: "warning",
  received: "success",
  cancelled: "destructive",
};

export function TransferDetailClient({ transferId }: { transferId: string }) {
  const { data: transfer, isLoading } = useTransfer(transferId);
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<"ship" | "receive" | "cancel" | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, string>>({});

  if (isLoading || !transfer) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["transfers"] });
    queryClient.invalidateQueries({ queryKey: ["inventory"] });
  }

  async function handleShip() {
    setPending("ship");
    const result = await shipTransferAction(transferId);
    setPending(null);
    if (!result.ok) {
      toast.error("Couldn't ship the transfer", {
        description: `${result.error} Adjust the quantity, top up source stock, or cancel this draft and start over.`,
      });
    } else {
      toast.success("Transfer shipped", {
        description: "Stock has left the source branch and is in transit.",
      });
      invalidate();
    }
  }

  async function handleReceive() {
    if (!transfer) return;
    setPending("receive");
    const items = transfer.items.map((it) => ({
      item_id: it.id,
      received_qty:
        receiveQtys[it.id] !== undefined && receiveQtys[it.id] !== ""
          ? parseFloat(receiveQtys[it.id])
          : it.quantity,
    }));
    const result = await receiveTransferAction(transferId, items);
    setPending(null);
    if (!result.ok) {
      toast.error("Couldn't receive the transfer", { description: result.error });
    } else {
      toast.success("Transfer received", {
        description: "Stock has been added to the destination branch.",
      });
      invalidate();
    }
  }

  async function handleCancel() {
    if (!confirm("Cancel this transfer? In-transit transfers will return stock to the source.")) return;
    setPending("cancel");
    const result = await cancelTransferAction(transferId);
    setPending(null);
    if (!result.ok) {
      toast.error("Couldn't cancel the transfer", { description: result.error });
    } else {
      toast.success("Transfer cancelled");
      invalidate();
    }
  }

  const isDraft = transfer.status === "draft";
  const isInTransit = transfer.status === "in_transit";
  const isCancellable = isDraft || isInTransit;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back to transfers" asChild>
          <Link href="/inventory/transfers">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold">
              Transfer #{transfer.id.slice(0, 8).toUpperCase()}
            </h1>
            <Badge variant={STATUS_VARIANT[transfer.status]}>
              {transfer.status.replace("_", " ")}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-1.5">
            {transfer.source_branch?.name}
            <ArrowRight className="h-3 w-3 shrink-0" />
            {transfer.destination_branch?.name}
          </p>
        </div>
        {/* Phones: actions take their own full-width row under the title. */}
        <div className="flex w-full gap-2 flex-wrap sm:w-auto">
          {isDraft && (
            <Button
              size="sm"
              onClick={handleShip}
              disabled={pending !== null}
            >
              {pending === "ship" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Truck className="mr-2 h-4 w-4" />
              )}
              Ship
            </Button>
          )}
          {isInTransit && (
            <Button
              size="sm"
              onClick={handleReceive}
              disabled={pending !== null}
            >
              {pending === "receive" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CheckCheck className="mr-2 h-4 w-4" />
              )}
              Receive
            </Button>
          )}
          {isCancellable && (
            <Button
              size="sm"
              variant="destructive"
              onClick={handleCancel}
              disabled={pending !== null}
            >
              <X className="mr-2 h-4 w-4" />
              Cancel
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Items</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {transfer.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 rounded-md border p-3"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">
                    {item.products?.name ?? "Unknown"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    
                    Qty {item.quantity} {item.products?.unit ?? ""}
                  </p>
                </div>
                {isInTransit ? (
                  <Input
                    type="number"
                    min="0"
                    max={item.quantity}
                    step="0.001"
                    placeholder={item.quantity.toString()}
                    value={receiveQtys[item.id] ?? ""}
                    onChange={(e) =>
                      setReceiveQtys({
                        ...receiveQtys,
                        [item.id]: e.target.value,
                      })
                    }
                    className="w-24 h-10 shrink-0 text-sm text-right sm:h-8"
                  />
                ) : item.received_qty !== null && item.received_qty !== undefined ? (
                  <Badge variant="success" className="shrink-0">
                    Received {item.received_qty}
                  </Badge>
                ) : null}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {transfer.notes && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Notes</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="break-words text-sm">{transfer.notes}</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

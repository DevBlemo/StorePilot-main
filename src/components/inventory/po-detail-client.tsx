"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, ClipboardList, Loader2, CheckCircle2, Package,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { usePurchaseOrder } from "@/hooks/use-purchase-orders";
import { receiveGoods } from "@/lib/inventory/actions";
import { useQueryClient } from "@tanstack/react-query";

const statusColors: Record<string, "default" | "success" | "warning" | "destructive" | "secondary"> = {
  draft: "secondary",
  submitted: "warning",
  approved: "default",
  received: "success",
  cancelled: "destructive",
};

export function PODetailClient({ poId }: { poId: string }) {
  const { data: po, isLoading, error } = usePurchaseOrder(poId);
  const queryClient = useQueryClient();
  const [receiving, setReceiving] = useState(false);
  const [receiveError, setReceiveError] = useState("");
  const [receivedQtys, setReceivedQtys] = useState<Record<string, string>>({});

  if (isLoading) {
    return <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  if (error || !po) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/inventory/purchase-orders"><ArrowLeft className="mr-2 h-4 w-4" />Back</Link>
        </Button>
        <p className="text-sm text-muted-foreground text-center py-8">
          {error ? error.message : "Purchase order not found"}
        </p>
      </div>
    );
  }

  const canReceive = po.status === "submitted" || po.status === "approved";

  async function handleReceive() {
    setReceiving(true);
    setReceiveError("");

    const items = po!.purchase_order_items.map((item) => ({
      po_item_id: item.id,
      product_id: item.product_id,
      received_qty: parseFloat(receivedQtys[item.id] ?? "") || item.quantity,
    }));

    const result = await receiveGoods({ po_id: poId, items });
    setReceiving(false);

    if (!result.ok) {
      setReceiveError(result.error);
    } else {
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back to purchase orders" asChild>
          <Link href="/inventory/purchase-orders"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-foreground">Purchase order</h1>
            <Badge variant={statusColors[po.status] ?? "secondary"}>{po.status}</Badge>
          </div>
          <p className="break-words text-sm text-muted-foreground">
            {po.suppliers?.name} &middot; {new Date(po.created_at).toLocaleDateString("en-GH", { year: "numeric", month: "short", day: "numeric" })}
          </p>
        </div>
        {canReceive && (
          <Button className="w-full sm:w-auto" onClick={handleReceive} disabled={receiving}>
            {receiving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
            Receive Goods
          </Button>
        )}
        {po.status === "received" && (
          <Badge variant="success" className="text-sm py-1 px-3">Received</Badge>
        )}
      </div>

      {receiveError && (
        <div className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-destructive">{receiveError}</div>
      )}

      {/* Line items */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Items ({po.purchase_order_items.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {/* Header. Phones get a stacked card per item instead of the
                12-column grid, which can't fit five columns at 375px. */}
            <div className="hidden grid-cols-12 gap-2 text-xs text-muted-foreground font-medium md:grid">
              <div className="col-span-5">Product</div>
              <div className="col-span-2 text-right">Ordered</div>
              <div className="col-span-2 text-right">Unit Cost</div>
              <div className="col-span-2 text-right">{canReceive ? "Receive Qty" : "Received"}</div>
              <div className="col-span-1 text-right">Total</div>
            </div>
            <Separator className="hidden md:block" />

            {po.purchase_order_items.map((item) => (
              <div key={item.id}>
              <div className="space-y-2 rounded-md border border-border p-3 md:hidden">
                <div className="flex items-start gap-2 min-w-0">
                  <Package className="mt-0.5 h-4 w-4 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{item.products?.name ?? "Unknown"}</p>
                                      </div>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">
                    {item.quantity} ordered &times; GH₵ {item.unit_cost.toFixed(2)}
                  </span>
                  <span className="shrink-0 font-medium">
                    GH₵ {(item.quantity * item.unit_cost).toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">{canReceive ? "Receive qty" : "Received"}</span>
                  {canReceive ? (
                    <Input
                      type="number" min="0" step="1"
                      aria-label={`Receive quantity for ${item.products?.name ?? "item"}`}
                      className="h-10 w-24 text-sm text-right"
                      value={receivedQtys[item.id] ?? item.quantity.toString()}
                      onChange={(e) =>
                        setReceivedQtys({ ...receivedQtys, [item.id]: e.target.value })
                      }
                    />
                  ) : (
                    <span>{item.received_qty}</span>
                  )}
                </div>
              </div>
              <div className="hidden grid-cols-12 gap-2 items-center md:grid">
                <div className="col-span-5 flex items-center gap-2 min-w-0">
                  <Package className="h-4 w-4 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{item.products?.name ?? "Unknown"}</p>
                                      </div>
                </div>
                <div className="col-span-2 text-right text-sm">{item.quantity}</div>
                <div className="col-span-2 text-right text-sm">GH₵ {item.unit_cost.toFixed(2)}</div>
                <div className="col-span-2 text-right">
                  {canReceive ? (
                    <Input
                      type="number" min="0" step="1"
                      className="h-8 text-sm text-right w-20 ml-auto"
                      value={receivedQtys[item.id] ?? item.quantity.toString()}
                      onChange={(e) =>
                        setReceivedQtys({ ...receivedQtys, [item.id]: e.target.value })
                      }
                    />
                  ) : (
                    <span className="text-sm">{item.received_qty}</span>
                  )}
                </div>
                <div className="col-span-1 text-right text-sm font-medium">
                  GH₵ {(item.quantity * item.unit_cost).toFixed(2)}
                </div>
              </div>
              </div>
            ))}

            <Separator />
            <div className="flex justify-between">
              <span className="text-sm font-semibold">Total</span>
              <span className="text-sm font-semibold">GH₵ {po.total_amount.toFixed(2)}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Info */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card>
          <CardContent className="pt-6 text-sm space-y-2">
            <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">Created by</span><span className="min-w-0 break-words text-right">{po.profiles ? `${po.profiles.first_name} ${po.profiles.last_name}` : "Unknown"}</span></div>
            <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">Supplier</span><span className="min-w-0 break-words text-right">{po.suppliers?.name}</span></div>
            {po.expected_at && <div className="flex justify-between"><span className="text-muted-foreground">Expected</span><span>{new Date(po.expected_at).toLocaleDateString("en-GH")}</span></div>}
            {po.received_at && <div className="flex justify-between"><span className="text-muted-foreground">Received</span><span>{new Date(po.received_at).toLocaleDateString("en-GH")}</span></div>}
          </CardContent>
        </Card>
        {po.notes && (
          <Card>
            <CardContent className="pt-6">
              <p className="text-xs text-muted-foreground mb-1">Notes</p>
              <p className="break-words text-sm">{po.notes}</p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

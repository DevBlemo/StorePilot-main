"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Plus,
  Loader2,
  ClipboardList,
  ChevronRight,
  Calendar,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { usePurchaseOrders } from "@/hooks/use-purchase-orders";
import { POCreateDialog } from "@/components/inventory/po-create-dialog";

const statusColors: Record<string, "default" | "success" | "warning" | "destructive" | "secondary"> = {
  draft: "secondary",
  submitted: "warning",
  approved: "default",
  received: "success",
  cancelled: "destructive",
};

export function PurchaseOrdersPageClient() {
  const { data: orders, isLoading } = usePurchaseOrders();
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back to stock" asChild>
          <Link href="/inventory"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-foreground">Purchase orders</h1>
          <p className="text-sm text-muted-foreground">Order stock from your suppliers</p>
        </div>
        <Button size="sm" className="w-full sm:w-auto" onClick={() => setCreateOpen(true)}>
          <Plus className="mr-2 h-4 w-4" /> Create Purchase Order
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !orders || orders.length === 0 ? (
        <EmptyState
          icon={<ClipboardList />}
          title="No purchase orders yet"
          description="Create a purchase order to order stock from your suppliers."
          actions={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" /> Create purchase order
            </Button>
          }
        />
      ) : (
        <div className="space-y-2">
          {orders.map((po) => (
            <Link key={po.id} href={`/inventory/purchase-orders/${po.id}`}>
              <Card className="transition-colors hover:bg-accent/40 cursor-pointer">
                <CardContent className="flex items-center justify-between gap-2 p-3 sm:gap-0 sm:p-4">
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                      <ClipboardList className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold">
                          GH₵ {po.total_amount.toFixed(2)}
                        </p>
                        <Badge variant={statusColors[po.status] ?? "secondary"}>
                          {po.status}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="min-w-0 truncate text-xs text-muted-foreground">
                          {po.suppliers?.name ?? "Unknown supplier"}
                        </span>
                        <Calendar className="h-3 w-3 shrink-0 text-muted-foreground" />
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {new Date(po.created_at).toLocaleDateString("en-GH", { month: "short", day: "numeric" })}
                        </span>
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <POCreateDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

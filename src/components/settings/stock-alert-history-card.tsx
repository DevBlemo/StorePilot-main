"use client";

import { AlertTriangle, CheckCircle2, History, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useStockNotificationHistory } from "@/hooks/use-stock-notifications";
import { STOCK_ALERT_HEADLINES } from "@/lib/notifications/stock-alerts";

/**
 * Delivery log for stock alerts.
 *
 * Deliberately shows failures as loudly as successes. A shop that has quietly
 * stopped receiving alerts because its address bounces needs to find that out
 * here, not by running out of stock and wondering why nobody said anything.
 */
export function StockAlertHistoryCard() {
  const { data: history, isLoading } = useStockNotificationHistory(15);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="h-4 w-4 text-primary" />
          Recent Stock Alerts
        </CardTitle>
        <CardDescription>
          The last 15 stock alert emails sent for your business, and whether
          they were accepted for delivery.
        </CardDescription>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading history…
          </div>
        ) : history && history.length > 0 ? (
          <div className="space-y-2">
            {history.map((n) => {
              const failed = n.status === "failed";
              return (
                <div
                  key={n.id}
                  className="flex items-start justify-between gap-3 rounded-md border border-input p-3"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={
                        failed
                          ? "flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-danger-subtle text-destructive"
                          : "flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-success-subtle text-success"
                      }
                    >
                      {failed ? (
                        <AlertTriangle className="h-4 w-4" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {STOCK_ALERT_HEADLINES[n.level]} ·{" "}
                        {n.product_count}{" "}
                        {n.product_count === 1 ? "product" : "products"}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground break-words">
                        {n.branches?.name ? `${n.branches.name} · ` : ""}
                        {n.recipients.join(", ")}
                      </p>
                      {failed && n.error && (
                        <p className="mt-1 text-xs text-destructive break-words">
                          {n.error}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Badge variant={failed ? "destructive" : "success"}>
                      {failed ? "Failed" : "Sent"}
                    </Badge>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {new Date(n.created_at).toLocaleString("en-GB", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-input p-4">
            <p className="text-sm font-medium">No alerts sent yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Alerts appear here once a product crosses its reorder point or
              runs out. Reorder points are set per branch on the Inventory
              page.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

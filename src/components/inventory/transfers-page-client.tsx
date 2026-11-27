"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Plus, Truck, ChevronRight, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { useTransfers } from "@/hooks/use-transfers";
import { TransferCreateDialog } from "@/components/inventory/transfer-create-dialog";
import type { TransferStatus } from "@/types/database";

const STATUS_VARIANT: Record<TransferStatus, "default" | "success" | "warning" | "destructive" | "secondary"> = {
  draft: "secondary",
  in_transit: "warning",
  received: "success",
  cancelled: "destructive",
};

export function TransfersPageClient() {
  const [createOpen, setCreateOpen] = useState(false);
  const { data: transfers, isLoading } = useTransfers();

  function formatDate(date: string) {
    return new Date(date).toLocaleString("en-GH", {
      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back to stock" asChild>
            <Link href="/inventory">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">Transfers</h1>
            <p className="text-sm text-muted-foreground">
              Move stock between branches with a documented audit trail.
            </p>
          </div>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />
          New transfer
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !transfers || transfers.length === 0 ? (
        <EmptyState
          icon={<Truck />}
          title="No transfers yet"
          description="Create one to move stock between branches."
        />
      ) : (
        <div className="space-y-2">
          {transfers.map((t) => (
            <Link key={t.id} href={`/inventory/transfers/${t.id}`}>
              <Card className="transition-colors hover:bg-accent/40">
                <CardContent className="flex items-center justify-between gap-2 p-3 sm:gap-0 sm:p-4">
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                      <Truck className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold">
                          {t.source_branch?.name ?? "N/A"}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="text-sm font-semibold">
                          {t.destination_branch?.name ?? "N/A"}
                        </span>
                        <Badge variant={STATUS_VARIANT[t.status]}>
                          {t.status.replace("_", " ")}
                        </Badge>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          #{t.id.slice(0, 8).toUpperCase()}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Created {formatDate(t.created_at)}
                        {t.created_by_profile &&
                          ` by ${t.created_by_profile.first_name}`}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <TransferCreateDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Building2,
  Download,
  Loader2,
  Search,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatQtyWithUnit } from "@/lib/units";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useStockMovements,
  type StockMovementFilters,
} from "@/hooks/use-stock-movements";
import { useAuthStore } from "@/stores/auth-store";
import { useBranches } from "@/hooks/use-branches";
import type { AdjustmentReason } from "@/types/database";
import { downloadCsv, toCsv } from "@/lib/utils/csv";
import { isEntryMistake, isStockLoss } from "@/lib/inventory/stock-loss";
import { markAdjustmentAsEntryMistake } from "@/lib/inventory/actions";
import { toast } from "@/lib/toast";
import { recordedLaterOn } from "@/lib/inventory/backdate";

const REASON_LABELS: Record<AdjustmentReason, string> = {
  received: "Received",
  damage: "Damage",
  theft: "Theft",
  count_correction: "Count correction",
  return: "Customer return",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
  production_in: "Production output",
  production_out: "Production input",
  other: "Other",
};

export function InventoryHistoryClient() {
  const branch = useAuthStore((s) => s.currentBranch);
  const { data: branches } = useBranches();
  // "losses": only reductions that profit counts as lost stock. Reached
  // from the Profit page's Stock losses line (?losses=1).
  const searchParams = useSearchParams();
  const [reason, setReason] = useState<string>(searchParams.get("losses") ? "losses" : "all");
  const user = useAuthStore((s) => s.user);
  const canRelabel = ["owner", "admin", "manager", "super_admin"].includes((user?.role ?? "").toLowerCase());
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [relabelling, setRelabelling] = useState<string | null>(null);

  async function relabel(id: string) {
    setRelabelling(id);
    const res = await markAdjustmentAsEntryMistake(id);
    setRelabelling(null);
    setConfirming(null);
    if (!res.ok) {
      toast.error("Couldn't change it", { description: res.error });
      return;
    }
    toast.success("Marked as an entry mistake", {
      description: "It's no longer counted as a stock loss in your profit.",
    });
    void queryClient.invalidateQueries({ queryKey: ["stock_movements"] });
    void queryClient.invalidateQueries({ queryKey: ["financials"] });
  }
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const filters: StockMovementFilters = {};
  if (branch) filters.branch_id = branch.id;
  if (reason !== "all" && reason !== "losses") filters.reason = reason as AdjustmentReason;
  if (from) filters.date_from = from;
  if (to) filters.date_to = to;

  const { data: allMovements, isLoading } = useStockMovements(filters);
  const movements = reason === "losses" ? allMovements?.filter(isStockLoss) : allMovements;
  const labelOf = (m: { reason: AdjustmentReason; notes?: string | null }) =>
    isEntryMistake(m) ? "Entry mistake" : REASON_LABELS[m.reason] ?? m.reason;

  function handleExport() {
    if (!movements?.length) return;
    const csv = toCsv(
      movements.map((m) => ({
        date: m.created_at,
        entered: m.recorded_at ?? m.created_at,
        product: m.products?.name ?? "",
        branch: m.branches?.name ?? "",
        reason: labelOf(m),
        stock_loss: isStockLoss(m) ? "Yes" : "",
        change: m.quantity_change,
        unit: m.products?.unit ?? "",
        adjusted_by: m.profiles
          ? `${m.profiles.first_name} ${m.profiles.last_name}`
          : "System",
        notes: m.notes ?? "",
      })),
      [
        { key: "date", header: "Date" },
        { key: "entered", header: "Entered on" },
        { key: "product", header: "Product" },
        { key: "branch", header: "Branch" },
        { key: "reason", header: "Reason" },
        { key: "stock_loss", header: "Counted as stock loss" },
        { key: "change", header: "Quantity change" },
        { key: "unit", header: "Unit" },
        { key: "adjusted_by", header: "Adjusted by" },
        { key: "notes", header: "Notes" },
      ]
    );
    downloadCsv(`inventory-history-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  function formatDate(date: string) {
    return new Date(date).toLocaleString("en-GH", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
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
            <h1 className="text-2xl font-bold">Stock history</h1>
            <p className="text-sm text-muted-foreground">
              Every stock movement across {branch ? branch.name : "all branches"}.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleExport}
          disabled={!movements?.length}
        >
          <Download className="mr-2 h-4 w-4" />
          Export CSV
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger>
              <SelectValue placeholder="All reasons" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All reasons</SelectItem>
              <SelectItem value="losses">Stock losses only</SelectItem>
              {(Object.keys(REASON_LABELS) as AdjustmentReason[]).map((r) => (
                <SelectItem key={r} value={r}>
                  {REASON_LABELS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="w-full sm:w-44"
        />
        <Input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="w-full sm:w-44"
        />
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !movements || movements.length === 0 ? (
        <EmptyState
          icon={<Search />}
          title="No stock movements"
          description="No stock movements match these filters."
        />
      ) : (
        <Card>
          <CardContent className="p-0 overflow-hidden">
            <div className="divide-y">
              {movements.map((m) => (
                <div key={m.id} className="flex items-center gap-3 p-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-sm ${
                      m.quantity_change >= 0
                        ? "bg-success-subtle text-success"
                        : "bg-danger-subtle text-destructive"
                    }`}
                  >
                    {m.quantity_change >= 0 ? (
                      <ArrowUp className="h-4 w-4" />
                    ) : (
                      <ArrowDown className="h-4 w-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold">
                        {m.quantity_change >= 0 ? "+" : ""}
                        {m.quantity_change} {m.products?.unit ?? ""}
                      </span>
                      {/* The figure above is always base units. When the
                          movement was entered by the box, show that too so
                          the ledger matches what someone remembers doing. */}
                      {m.unit_name && Number(m.unit_factor ?? 1) > 1 && (
                        <span className="text-xs text-muted-foreground">
                          (
                          {formatQtyWithUnit(
                            Math.abs(Number(m.quantity_change)) /
                              Number(m.unit_factor),
                            m.unit_name,
                            m.unit_name
                          )}
                          )
                        </span>
                      )}
                      <span className="min-w-0 max-w-full text-sm font-medium truncate">
                        {m.products?.name ?? "Unknown"}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {labelOf(m)}
                      </Badge>
                      {isStockLoss(m) && (
                        <Badge variant="destructive" className="text-[10px]">
                          Stock loss
                        </Badge>
                      )}
                      {!branch && m.branches && (
                        <Badge variant="secondary" className="text-[10px] gap-1">
                          <Building2 className="h-3 w-3" />
                          {m.branches.name}
                        </Badge>
                      )}
                    </div>
                    {m.notes && (
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        {m.notes}
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      {formatDate(m.created_at)}
                      {recordedLaterOn(m) &&
                        ` · entered ${formatDate(recordedLaterOn(m)!)}`}
                      {m.profiles &&
                        ` · ${m.profiles.first_name} ${m.profiles.last_name}`}
                    </p>
                  </div>
                  {/* A loss that was really a typo: owners and managers can
                      say so, and profit stops counting it. */}
                  {canRelabel && isStockLoss(m) && (
                    <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
                      {confirming === m.id ? (
                        <>
                          <Button size="sm" disabled={relabelling === m.id} onClick={() => void relabel(m.id)}>
                            {relabelling === m.id && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                            Yes, not a loss
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => setConfirming(m.id)}>
                          Was an entry mistake
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {!branch && (
        <p className="text-xs text-muted-foreground">
          Switch to a specific branch from the header to scope these results.
          Branches available:{" "}
          {(branches ?? []).map((b) => b.name).join(", ")}
        </p>
      )}
    </div>
  );
}

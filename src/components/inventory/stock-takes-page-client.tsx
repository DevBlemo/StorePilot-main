"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronRight,
  ClipboardList,
  Loader2,
  Plus,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useStockTakes } from "@/hooks/use-stocktakes";
import { useCategories } from "@/hooks/use-categories";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";
import { startStockTakeAction } from "@/lib/stocktakes/actions";
import { useQueryClient } from "@tanstack/react-query";
import type { StockTakeStatus } from "@/types/database";

const STATUS_VARIANT: Record<StockTakeStatus, "default" | "success" | "secondary" | "destructive"> = {
  draft: "secondary",
  submitted: "success",
  cancelled: "destructive",
};

export function StockTakesPageClient() {
  const branch = useAuthStore((s) => s.currentBranch);
  const { data: takes, isLoading } = useStockTakes();
  const [createOpen, setCreateOpen] = useState(false);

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
            <h1 className="text-2xl font-bold">Stock counts</h1>
            <p className="text-sm text-muted-foreground">
              Physical inventory counts. Variance posts as count corrections.
            </p>
          </div>
        </div>
        {branch && (
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            New stocktake
          </Button>
        )}
      </div>

      {!branch && (
        <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          Switch to a specific branch to start a stocktake.
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !takes || takes.length === 0 ? (
        <EmptyState
          icon={<ClipboardList />}
          title="No stock takes yet"
        />
      ) : (
        <div className="space-y-2">
          {takes.map((t) => (
            <Link key={t.id} href={`/inventory/stock-takes/${t.id}`}>
              <Card className="transition-colors hover:bg-accent/40">
                <CardContent className="flex items-center justify-between gap-2 p-3 sm:gap-0 sm:p-4">
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                      <ClipboardList className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold">
                          {t.branches?.name ?? "Stocktake"}
                        </span>
                        <Badge variant={STATUS_VARIANT[t.status]}>
                          {t.status}
                        </Badge>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          #{t.id.slice(0, 8).toUpperCase()}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Started {formatDate(t.created_at)}
                        {t.created_by_profile &&
                          ` by ${t.created_by_profile.first_name}`}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {branch && (
        <CreateStockTakeDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          branchId={branch.id}
        />
      )}
    </div>
  );
}

function CreateStockTakeDialog({
  open,
  onOpenChange,
  branchId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  branchId: string;
}) {
  const { data: categories } = useCategories();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [categoryId, setCategoryId] = useState("__all__");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const scoped =
      categoryId !== "__all__" && categoryId !== "__uncategorised__";
    const result = await startStockTakeAction({
      branch_id: branchId,
      category_id: scoped ? categoryId : null,
      uncategorised: categoryId === "__uncategorised__",
      notes: notes.trim() || null,
    });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't start the stocktake", { description: result.error });
      return;
    }
    if (!result.stock_take_id) {
      // Nothing matched the scope — the server already discarded the empty
      // draft, so just explain and let the user pick a wider scope.
      toast.warning("Nothing to count", {
        description:
          categoryId === "__all__"
          ? "Nothing to count yet — no tracked products have stock records at this branch. Enable stock tracking on your products first."
          : categoryId === "__uncategorised__"
            ? "No uncategorised products at this branch — every tracked product already has a category."
            : "No tracked products in that category at this branch. Products without a category only appear under “Full branch” or “Uncategorised products only”.",
      });
      return;
    }
    toast.success("Stocktake started");
    queryClient.invalidateQueries({ queryKey: ["stock_takes"] });
    onOpenChange(false);
    router.push(`/inventory/stock-takes/${result.stock_take_id}`);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Start a stocktake</DialogTitle>
          <DialogDescription>
            We&apos;ll snapshot expected stock for every active product so you can
            count the floor against it.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleStart} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Scope</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Full branch (all categories)</SelectItem>
                <SelectItem value="__uncategorised__">
                  Uncategorised products only
                </SelectItem>
                {categories?.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    Category: {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="stNotes">Notes (optional)</Label>
            <Input
              id="stNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Monthly count"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Start counting
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

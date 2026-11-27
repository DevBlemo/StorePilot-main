"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { ArrowRight, Loader2, Search, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useCustomers,
  useMergeCustomers,
  type CustomerWithSegment,
} from "@/hooks/use-customers";
import { toast } from "@/lib/toast";

interface MergeCustomerDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** The customer whose page we're on. They become the *winner* of the merge. */
  current: CustomerWithSegment;
  /** Optional: pre-fill with a known duplicate so the user just confirms. */
  preselectedLoserId?: string;
}

/**
 * Pick another customer to merge INTO the current one. The picked customer
 * becomes the *loser* — their orders move to the current record, totals are
 * summed, and the loser is deleted.
 *
 * Two-step UX: pick a customer → confirm merge with summary.
 */
export function MergeCustomerDialog({
  open,
  onOpenChange,
  current,
  preselectedLoserId,
}: MergeCustomerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open ? (
          <MergeBody
            key={`${current.id}:${preselectedLoserId ?? ""}`}
            current={current}
            preselectedLoserId={preselectedLoserId}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function MergeBody({
  current,
  preselectedLoserId,
  onDone,
}: {
  current: CustomerWithSegment;
  preselectedLoserId?: string;
  onDone: () => void;
}) {
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [selected, setSelected] = useState<CustomerWithSegment | null>(null);
  const [confirming, setConfirming] = useState(false);

  const merge = useMergeCustomers();
  const { data: customers, isLoading } = useCustomers(
    deferredSearch || undefined
  );

  // No debounce: useCustomers searches in the browser, not the database.

  // When a preselected loser is provided, jump straight to the confirm step
  // as soon as the candidate list has loaded. The body is keyed by
  // preselectedLoserId in the parent, so this body mounts fresh whenever it
  // changes — meaning hasJumped resets to false on each new preselection
  // and the auto-jump only fires once per mount. setState-during-render
  // here is the React-blessed pattern for "adjust state when an async
  // dependency arrives" (https://react.dev/reference/react/useState).
  const preselectedLoser = useMemo(() => {
    if (!preselectedLoserId || !customers) return null;
    return customers.find((c) => c.id === preselectedLoserId) ?? null;
  }, [preselectedLoserId, customers]);
  const [hasJumped, setHasJumped] = useState(false);
  if (!hasJumped && preselectedLoser) {
    setHasJumped(true);
    setSelected(preselectedLoser);
    setConfirming(true);
  }

  const candidates = (customers ?? []).filter((c) => c.id !== current.id);

  async function handleConfirm() {
    if (!selected) return;
    try {
      await merge.mutateAsync({
        winnerId: current.id,
        loserId: selected.id,
      });
      toast.success("Customers merged", {
        description: `${selected.name} was merged into ${current.name}.`,
      });
      onDone();
    } catch (e) {
      toast.error("Couldn't merge the customers", {
        description: e instanceof Error ? e.message : undefined,
      });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {confirming ? "Confirm merge" : "Pick the duplicate to merge"}
        </DialogTitle>
        <DialogDescription>
          {confirming
            ? "This combines the two records. The duplicate will be deleted."
            : `Search for a duplicate of ${current.name}. Their orders will move to this record.`}
        </DialogDescription>
      </DialogHeader>

      {confirming && selected ? (
        <div className="space-y-4">
          {/* Visual: loser → winner */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            <div className="rounded-md border border-border bg-muted/40 p-3 text-center">
              <p className="text-xs text-muted-foreground mb-1">Will be deleted</p>
              <p className="text-sm font-semibold truncate">{selected.name}</p>
              {selected.phone && (
                <p className="text-xs text-muted-foreground truncate">{selected.phone}</p>
              )}
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
            <div className="rounded-md border-2 border-primary bg-accent p-3 text-center">
              <p className="text-xs text-muted-foreground mb-1">Kept</p>
              <p className="text-sm font-semibold truncate">{current.name}</p>
              {current.phone && (
                <p className="text-xs text-muted-foreground truncate">{current.phone}</p>
              )}
            </div>
          </div>

          {/* What moves */}
          <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1 text-xs">
            <p className="font-medium text-foreground mb-1">What this does:</p>
            <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
              <li>
                All purchase history from <span className="font-medium text-foreground">{selected.name}</span> moves to <span className="font-medium text-foreground">{current.name}</span>
              </li>
              <li>
                Loyalty points add up: {current.loyalty_points} + {selected.loyalty_points} = {current.loyalty_points + selected.loyalty_points}
              </li>
              {selected.outstanding_balance > 0 && (
                <li>
                  Outstanding balance combines: GH₵{" "}
                  {(current.outstanding_balance + selected.outstanding_balance).toFixed(2)}
                </li>
              )}
              <li className="text-destructive">
                {selected.name} is permanently deleted, and this can&apos;t be undone
              </li>
            </ul>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirming(false);
                setSelected(null);
              }}
              disabled={merge.isPending}
            >
              Back
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirm}
              disabled={merge.isPending}
            >
              {merge.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Merge &amp; Delete Duplicate
            </Button>
          </DialogFooter>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search name, phone, or email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
            />
          </div>

          <div className="max-h-72 overflow-y-auto rounded-md border border-border">
            {isLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : candidates.length === 0 ? (
              <p className="px-3 py-8 text-center text-xs text-muted-foreground">
                {search
                  ? "No matching customers found."
                  : "Type to search for a duplicate."}
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {candidates.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(c);
                        setConfirming(true);
                      }}
                      className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/40"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-secondary text-muted-foreground">
                        <User className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{c.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {c.phone || c.email || "no contact info"}
                        </p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
          </DialogFooter>
        </div>
      )}
    </>
  );
}

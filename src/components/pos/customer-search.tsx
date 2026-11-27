"use client";

import { LOYALTY_ENABLED } from "@/lib/loyalty/status";
import { useDeferredValue, useMemo, useState } from "react";
import { Search, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useCustomers, useCreateCustomer } from "@/hooks/use-customers";
import { useCartStore } from "@/stores/cart-store";
import { CustomerSourcePicker } from "@/components/customers/customer-source-picker";
import { toast } from "@/lib/toast";

interface CustomerSearchProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CustomerSearchDialog({ open, onOpenChange }: CustomerSearchProps) {
  const [search, setSearch] = useState("");
  const [quickName, setQuickName] = useState("");
  const [quickPhone, setQuickPhone] = useState("");
  const [quickSource, setQuickSource] = useState<string | null>(null);
  const [showQuickAdd, setShowQuickAdd] = useState(false);

  // Searched in the browser, ranked, from the first character — no request
  // per keystroke. Deferred so typing never waits on the list re-rendering.
  const deferredSearch = useDeferredValue(search);
  const { data: customers, isLoading } = useCustomers(deferredSearch || undefined);
  // The whole list (same cached query, unfiltered) — for the channels this
  // shop has typed under "Other" before, offered back as chips.
  const { data: allCustomers } = useCustomers();
  const customSources = useMemo(
    () =>
      (allCustomers ?? [])
        .map((c) => c.acquisition_source)
        .filter((s): s is string => !!s),
    [allCustomers]
  );
  const createCustomer = useCreateCustomer();
  const setCustomer = useCartStore((s) => s.setCustomer);

  function selectCustomer(id: string, name: string, loyaltyPoints = 0) {
    setCustomer(id, name, loyaltyPoints);
    onOpenChange(false);
    setSearch("");
  }

  function removeCustomer() {
    setCustomer(null, null);
    onOpenChange(false);
  }

  async function handleQuickAdd() {
    if (!quickName.trim()) return;
    try {
      const customer = await createCustomer.mutateAsync({
        name: quickName.trim(),
        phone: quickPhone.trim() || undefined,
        acquisition_source: quickSource,
      });
      toast.success("Customer added", { description: customer.name });
      selectCustomer(customer.id, customer.name);
      setQuickName("");
      setQuickPhone("");
      setQuickSource(null);
      setShowQuickAdd(false);
    } catch (err) {
      toast.error("Couldn't add the customer", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Select customer</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by name or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
              autoFocus
            />
          </div>

          {/* Results — hidden while adding, so the form has the room. */}
          <div className={showQuickAdd ? "hidden" : "max-h-60 overflow-y-auto space-y-1"}>
            {/* Remove customer option */}
            <button
              onClick={removeCustomer}
              className="flex items-center gap-3 w-full rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent transition-colors"
            >
              <X className="h-4 w-4" />
              Walk-in customer (no customer)
            </button>

            {isLoading ? (
              <p className="text-sm text-muted-foreground text-center py-4">Searching...</p>
            ) : customers && customers.length > 0 ? (
              customers.slice(0, 10).map((c) => (
                <button
                  key={c.id}
                  onClick={() => selectCustomer(c.id, c.name, c.loyalty_points)}
                  className="flex items-center gap-3 w-full rounded-lg px-3 py-2 text-left hover:bg-accent transition-colors"
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-brand-text text-xs font-bold shrink-0">
                    {c.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{c.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {LOYALTY_ENABLED
                        ? `${c.phone ? `${c.phone} · ` : ""}${c.loyalty_points.toLocaleString()} pts`
                        : c.phone ?? ""}
                    </p>
                  </div>
                  {c.outstanding_balance > 0 && (
                    <span className="text-xs text-destructive font-medium shrink-0">
                      Owes GH₵ {c.outstanding_balance.toFixed(2)}
                    </span>
                  )}
                </button>
              ))
            ) : search ? (
              <p className="text-sm text-muted-foreground text-center py-4">No customers found</p>
            ) : null}
          </div>

          {/* Quick add */}
          {!showQuickAdd ? (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => {
                // Searched, not found, adding them: carry the search over —
                // as the phone if it's digits, else as the name.
                const typed = search.trim();
                if (typed) {
                  if (/^[+\d\s-]{6,}$/.test(typed)) setQuickPhone(typed);
                  else setQuickName(typed);
                }
                setShowQuickAdd(true);
              }}
            >
              <UserPlus className="mr-2 h-4 w-4" /> Quick Add New Customer
            </Button>
          ) : (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-medium text-muted-foreground">Quick add</p>
              <Input
                placeholder="Customer name"
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                className="h-9"
              />
              <Input
                placeholder="Phone (optional)"
                type="tel"
                inputMode="tel"
                value={quickPhone}
                onChange={(e) => setQuickPhone(e.target.value)}
                className="h-9"
              />
              <div className="space-y-1.5 pt-1">
                <p className="text-xs font-medium text-muted-foreground">
                  How did they find you? <span className="font-normal">(optional)</span>
                </p>
                <CustomerSourcePicker
                  value={quickSource}
                  onChange={setQuickSource}
                  customSources={customSources}
                  disabled={createCustomer.isPending}
                />
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={handleQuickAdd} disabled={createCustomer.isPending || !quickName.trim()}>
                  Add & Select
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setShowQuickAdd(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

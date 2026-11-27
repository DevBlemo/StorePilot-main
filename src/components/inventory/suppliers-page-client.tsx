"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  Truck,
  Phone,
  Mail,
  Building2,
  Layers,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  useSuppliers,
  useCreateSupplier,
  useUpdateSupplier,
  useDeleteSupplier,
  type SupplierInsert,
  type SupplierWithBranch,
} from "@/hooks/use-suppliers";
import { useBranches } from "@/hooks/use-branches";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";

export function SuppliersPageClient() {
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const isAllBranches = currentBranch === null;
  const { data: suppliers, isLoading } = useSuppliers();
  const { data: branches } = useBranches();
  const createSupplier = useCreateSupplier();
  const updateSupplier = useUpdateSupplier();
  const deleteSupplier = useDeleteSupplier();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierWithBranch | null>(null);

  // Form state
  const [name, setName] = useState("");
  const [contactName, setContactName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("");
  const [branchId, setBranchId] = useState<string>("");

  const activeBranches = (branches ?? []).filter(
    (b) => b.is_active || b.id === branchId
  );

  // In All Branches mode, group rows by supplier name (case-insensitive,
  // trimmed) so a vendor that exists at three locations renders as one
  // card with a branch breakdown — keeps the list scannable.
  type SupplierGroup = {
    key: string;
    display_name: string;
    rows: SupplierWithBranch[];
  };
  const groupedSuppliers: SupplierGroup[] = useMemo(() => {
    if (!isAllBranches || !suppliers) return [];
    const map = new Map<string, SupplierGroup>();
    for (const s of suppliers) {
      const key = s.name.trim().toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.rows.push(s);
      } else {
        map.set(key, { key, display_name: s.name, rows: [s] });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.display_name.localeCompare(b.display_name)
    );
  }, [isAllBranches, suppliers]);

  // Default branch when the dialog opens — same pattern as the invite dialog.
  // Uses the React-blessed previous-prop tracker instead of useEffect so the
  // seed runs exactly once per open/edit-target transition.
  const [prevOpenKey, setPrevOpenKey] = useState<string | null>(null);
  const openKey = dialogOpen ? `${editing?.id ?? "new"}` : null;
  if (openKey !== prevOpenKey) {
    setPrevOpenKey(openKey);
    if (openKey !== null) {
      if (editing) {
        setBranchId(editing.branch_id);
      } else if (currentBranch?.id) {
        setBranchId(currentBranch.id);
      } else if (branches && branches.length === 1) {
        setBranchId(branches[0].id);
      } else {
        setBranchId("");
      }
    }
  }

  function openCreate() {
    setEditing(null);
    resetForm();
    setDialogOpen(true);
  }

  function openEdit(supplier: SupplierWithBranch) {
    setEditing(supplier);
    setName(supplier.name);
    setContactName(supplier.contact_name ?? "");
    setEmail(supplier.email ?? "");
    setPhone(supplier.phone ?? "");
    setAddress(supplier.address ?? "");
    setPaymentTerms(supplier.payment_terms ?? "");
    setDialogOpen(true);
  }

  function resetForm() {
    setName("");
    setContactName("");
    setEmail("");
    setPhone("");
    setAddress("");
    setPaymentTerms("");
  }

  function removeSupplier(supplier: SupplierWithBranch) {
    deleteSupplier.mutate(supplier.id, {
      onSuccess: () =>
        toast.success("Supplier deleted", { description: supplier.name }),
      onError: (err) =>
        toast.error("Couldn't delete the supplier", { description: err.message }),
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { toast.error("Supplier name is required"); return; }
    if (!branchId) { toast.error("Pick a branch for this supplier"); return; }

    const input: SupplierInsert = {
      name: name.trim(),
      contact_name: contactName.trim() || undefined,
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      address: address.trim() || undefined,
      payment_terms: paymentTerms.trim() || undefined,
      branch_id: branchId,
    };

    try {
      if (editing) {
        // branch_id isn't editable on update — moving a supplier to another
        // branch would orphan POs that reference it. Use "Copy to branch"
        // when that workflow lands.
        const { branch_id: _ignored, ...updates } = input;
        void _ignored;
        await updateSupplier.mutateAsync({ id: editing.id, ...updates });
        toast.success("Supplier updated", { description: input.name });
      } else {
        await createSupplier.mutateAsync(input);
        toast.success("Supplier added", { description: input.name });
      }
      setDialogOpen(false);
      resetForm();
    } catch (err) {
      toast.error("Couldn't save the supplier", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  const isPending = createSupplier.isPending || updateSupplier.isPending;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back to stock" asChild>
          <Link href="/inventory"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-foreground">Suppliers</h1>
          <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-1.5">
            {isAllBranches
              ? "Suppliers across every branch"
              : `Suppliers at ${currentBranch?.name ?? "the current branch"}`}
            <span className="inline-flex items-center gap-1 rounded-sm bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground">
              {isAllBranches ? <Layers className="h-3 w-3" /> : <Building2 className="h-3 w-3" />}
              {currentBranch?.name ?? "All Branches"}
            </span>
          </p>
        </div>
        <Button size="sm" className="w-full sm:w-auto" onClick={openCreate}>
          <Plus className="mr-2 h-4 w-4" /> Add Supplier
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !suppliers || suppliers.length === 0 ? (
        <EmptyState
          icon={<Truck />}
          title="No suppliers yet"
          description="Add your first supplier to start creating purchase orders."
          actions={
            <Button onClick={openCreate}>
              <Plus className="mr-2 h-4 w-4" /> Add supplier
            </Button>
          }
        />
      ) : isAllBranches ? (
        // Grouped view: one card per supplier name with per-branch rows.
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {groupedSuppliers.map((group) => (
            <Card key={group.key} className="transition-colors hover:bg-accent/40">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                      <Truck className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-sm">{group.display_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {group.rows.length} branch
                        {group.rows.length === 1 ? "" : "es"}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  {group.rows.map((row) => (
                    <div
                      key={row.id}
                      className="flex items-start justify-between gap-2 rounded-md border bg-muted/20 p-2.5"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <Badge variant="secondary" className="text-[10px] py-0 gap-1">
                          <Building2 className="h-2.5 w-2.5" />
                          {row.branches?.name ?? "Unknown branch"}
                        </Badge>
                        <div className="text-xs text-muted-foreground space-y-0.5">
                          {row.contact_name && <p>{row.contact_name}</p>}
                          {row.phone && <p className="flex items-center gap-1"><Phone className="h-3 w-3" />{row.phone}</p>}
                          {row.email && <p className="flex items-center gap-1"><Mail className="h-3 w-3 shrink-0" /><span className="min-w-0 truncate">{row.email}</span></p>}
                          {row.payment_terms && <p>Terms: {row.payment_terms}</p>}
                        </div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button variant="ghost" size="icon" aria-label="Edit supplier" className="h-10 w-10 sm:h-7 sm:w-7" onClick={() => openEdit(row)}>
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost" size="icon"
                          aria-label="Delete supplier"
                          className="h-10 w-10 sm:h-7 sm:w-7 text-destructive hover:text-destructive"
                          onClick={() => removeSupplier(row)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {suppliers.map((s) => (
            <Card key={s.id} className="transition-colors hover:bg-accent/40">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                      <Truck className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-sm">{s.name}</p>
                      {s.contact_name && (
                        <p className="text-xs text-muted-foreground">{s.contact_name}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" size="icon" aria-label="Edit supplier" className="h-10 w-10 sm:h-7 sm:w-7" onClick={() => openEdit(s)}>
                      <Pencil className="h-3 w-3" />
                    </Button>
                    <Button
                      variant="ghost" size="icon"
                      aria-label="Delete supplier"
                      className="h-10 w-10 sm:h-7 sm:w-7 text-destructive hover:text-destructive"
                      onClick={() => removeSupplier(s)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-1 text-xs text-muted-foreground">
                  {s.phone && <div className="flex items-center gap-1.5"><Phone className="h-3 w-3" />{s.phone}</div>}
                  {s.email && <div className="flex items-center gap-1.5"><Mail className="h-3 w-3 shrink-0" /><span className="min-w-0 truncate">{s.email}</span></div>}
                  {s.payment_terms && <p>Terms: {s.payment_terms}</p>}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Supplier Form Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Supplier" : "Add Supplier"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Company Name *</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Supplier Ltd" required disabled={isPending} />
            </div>
            <div className="space-y-1.5">
              <Label>Contact Person</Label>
              <Input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Big Blemo" disabled={isPending} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Phone</Label>
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0XX XXX XXXX" disabled={isPending} />
              </div>
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="supplier@email.com" disabled={isPending} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Address</Label>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street address" disabled={isPending} />
            </div>
            <div className="space-y-1.5">
              <Label>Payment Terms</Label>
              <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="e.g. Net 30, COD" disabled={isPending} />
            </div>

            {/* Branch — required on create, frozen on edit. Defaults to whichever
                branch the admin has scoped to via the header switcher. */}
            <div className="space-y-1.5">
              <Label>
                Branch <span className="text-destructive">*</span>
              </Label>
              <Select
                value={branchId}
                onValueChange={setBranchId}
                disabled={isPending || !!editing}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Pick a branch" />
                </SelectTrigger>
                <SelectContent>
                  {activeBranches.length === 0 ? (
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                      No branches available
                    </div>
                  ) : (
                    activeBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        <div className="flex items-center gap-2">
                          <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                          <span>{b.name}</span>
                        </div>
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              {editing && (
                <p className="text-xs text-muted-foreground">
                  Branch can&apos;t be changed once a supplier is created. Moving
                  it would orphan any purchase orders that reference it.
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editing ? "Save Changes" : "Add Supplier"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

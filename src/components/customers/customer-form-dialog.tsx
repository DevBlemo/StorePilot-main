"use client";

import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  useCreateCustomer, useUpdateCustomer, useCustomers, type CustomerInsert,
} from "@/hooks/use-customers";
import { CustomerSourcePicker } from "@/components/customers/customer-source-picker";
import { toast } from "@/lib/toast";
import type { Customer } from "@/types/database";

interface CustomerFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer?: Customer | null;
}

export function CustomerFormDialog({ open, onOpenChange, customer }: CustomerFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Mount the form only while open, and key it on the customer so
            switching from "edit A" → "edit B" gives a fresh form with B's
            data — no useEffect needed to sync prop → state. */}
        {open ? (
          <CustomerForm
            key={customer?.id ?? "new"}
            customer={customer ?? null}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CustomerForm({
  customer,
  onDone,
}: {
  customer: Customer | null;
  onDone: () => void;
}) {
  const isEditing = !!customer;
  const createCustomer = useCreateCustomer();
  const updateCustomer = useUpdateCustomer();
  const isPending = createCustomer.isPending || updateCustomer.isPending;

  const [name, setName] = useState(customer?.name ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [email, setEmail] = useState(customer?.email ?? "");
  const [address, setAddress] = useState(customer?.address ?? "");
  const [businessName, setBusinessName] = useState(customer?.business_name ?? "");
  const [taxId, setTaxId] = useState(customer?.tax_id ?? "");
  const [creditLimit, setCreditLimit] = useState(customer?.credit_limit?.toString() ?? "");
  const [notes, setNotes] = useState(customer?.notes ?? "");
  const [source, setSource] = useState<string | null>(
    customer?.acquisition_source ?? null
  );
  // Channels this shop has typed under "Other" before, offered as chips.
  const { data: allCustomers } = useCustomers();
  const customSources = useMemo(
    () =>
      (allCustomers ?? [])
        .map((c) => c.acquisition_source)
        .filter((s): s is string => !!s),
    [allCustomers]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { toast.error("Customer name is required"); return; }

    const input: CustomerInsert = {
      name: name.trim(),
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      address: address.trim() || undefined,
      business_name: businessName.trim() || undefined,
      tax_id: taxId.trim() || undefined,
      credit_limit: creditLimit ? parseFloat(creditLimit) : 0,
      notes: notes.trim() || undefined,
      acquisition_source: source,
    };

    try {
      if (isEditing && customer) {
        await updateCustomer.mutateAsync({ id: customer.id, ...input });
        toast.success("Customer updated", { description: input.name });
      } else {
        await createCustomer.mutateAsync(input);
        toast.success("Customer added", { description: input.name });
      }
      onDone();
    } catch (err) {
      toast.error("Couldn't save the customer", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isEditing ? "Edit Customer" : "Add Customer"}</DialogTitle>
        <DialogDescription>
          {isEditing ? "Update customer details" : "Add a new customer to your directory"}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label>Name <span className="text-destructive">*</span></Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Customer name" required disabled={isPending} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Phone</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0XX XXX XXXX" disabled={isPending} />
          </div>
          <div className="space-y-1.5">
            <Label>Email</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="customer@email.com" disabled={isPending} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Address</Label>
          <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street address" disabled={isPending} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Business Name</Label>
            <Input value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="For B2B customers" disabled={isPending} />
          </div>
          <div className="space-y-1.5">
            <Label>Tax / VAT ID</Label>
            <Input value={taxId} onChange={(e) => setTaxId(e.target.value)} placeholder="TIN number" disabled={isPending} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Credit Limit (GHS)</Label>
          <Input type="number" step="0.01" min="0" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} placeholder="0.00" disabled={isPending} />
        </div>

        <div className="space-y-1.5">
          <Label>How did they find you?</Label>
          <CustomerSourcePicker
            value={source}
            onChange={setSource}
            customSources={customSources}
            disabled={isPending}
          />
        </div>
        <div className="space-y-1.5">
          <Label>Notes</Label>
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Internal notes" disabled={isPending} />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
          <Button type="submit" disabled={isPending}>
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isEditing ? "Save Changes" : "Add Customer"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

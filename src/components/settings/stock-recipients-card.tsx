"use client";

import { useState } from "react";
import { Loader2, Mail, Plus, Trash2, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useBranches } from "@/hooks/use-branches";
import {
  useAddStockRecipient,
  useDeleteStockRecipient,
  useStockRecipients,
  useUpdateStockRecipient,
} from "@/hooks/use-stock-notifications";
import { EMAIL_RE } from "@/lib/notifications/stock-alerts";
import { toast } from "@/lib/toast";
import type { StockNotificationRecipient } from "@/types/database";

/** Sentinel for the branch <Select>, which cannot hold an empty value. */
const ALL_BRANCHES = "__all__";

const ROLE_SUGGESTIONS = [
  "Account Owner",
  "Inventory Manager",
  "Store Manager",
  "Procurement Officer",
  "Supplier",
];

/**
 * Stock alert distribution list.
 *
 * Lives outside the preferences <form> on purpose: each row saves itself
 * through React Query, so nothing here depends on the user remembering to
 * press "Save Preferences", and a half-filled add-recipient field can't be
 * swept into the settings submission.
 */
export function StockRecipientsCard() {
  const { data: recipients, isLoading } = useStockRecipients();
  const { data: branches } = useBranches();
  const addRecipient = useAddStockRecipient();

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [roleLabel, setRoleLabel] = useState("");
  const [branchId, setBranchId] = useState(ALL_BRANCHES);

  const activeBranches = (branches ?? []).filter((b) => b.is_active);
  const multiBranch = activeBranches.length > 1;

  async function handleAdd() {
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      toast.error("Enter a valid email address.");
      return;
    }
    try {
      await addRecipient.mutateAsync({
        email: trimmed,
        name: name || null,
        role_label: roleLabel || null,
        branch_id: branchId === ALL_BRANCHES ? null : branchId,
        notify_low_stock: true,
        notify_out_of_stock: true,
      });
      setEmail("");
      setName("");
      setRoleLabel("");
      setBranchId(ALL_BRANCHES);
      toast.success("Recipient added", { description: trimmed });
    } catch (err) {
      toast.error("Couldn't add the recipient", {
        description:
          err instanceof Error ? err.message : "Couldn't add that address.",
      });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4 text-primary" />
          Stock Alert Recipients
        </CardTitle>
        <CardDescription>
          Everyone who should hear when a product hits its reorder point or
          runs out. Add your stock manager, procurement officer, a branch
          manager, even a supplier — each one can be limited to a single
          branch and to the alerts they care about.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Existing list */}
        {isLoading ? (
          <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading recipients…
          </div>
        ) : recipients && recipients.length > 0 ? (
          <div className="space-y-2">
            {recipients.map((r) => (
              <RecipientRow
                key={r.id}
                recipient={r}
                branchName={
                  r.branch_id
                    ? activeBranches.find((b) => b.id === r.branch_id)?.name ??
                      "Removed branch"
                    : null
                }
              />
            ))}
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-input p-4">
            <p className="text-sm font-medium">No recipients yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Until you add someone, stock alerts go to the notification email
              below — or to the account owner if that is empty. Nothing is
              lost, but nobody else is told.
            </p>
          </div>
        )}

        {/* Add form */}
        <div className="rounded-md border border-input p-3 space-y-3">
          <p className="text-sm font-medium">Add a recipient</p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="recipient_email">Email address</Label>
              <Input
                id="recipient_email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="stock@yourbusiness.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recipient_name">Name (optional)</Label>
              <Input
                id="recipient_name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ama Mensah"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="recipient_role">Role (optional)</Label>
              <Input
                id="recipient_role"
                value={roleLabel}
                onChange={(e) => setRoleLabel(e.target.value)}
                placeholder="Inventory Manager"
                list="stock-recipient-roles"
              />
              <datalist id="stock-recipient-roles">
                {ROLE_SUGGESTIONS.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>

            {multiBranch && (
              <div className="space-y-1.5">
                <Label>Branch scope</Label>
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_BRANCHES}>All branches</SelectItem>
                    {activeBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <Button
            type="button"
            size="sm"
            onClick={handleAdd}
            disabled={addRecipient.isPending}
          >
            {addRecipient.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Plus className="mr-2 h-4 w-4" />
            )}
            Add recipient
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Toggles save on change, so the switch moving is the success signal; only a
 * failure — where the switch snaps back — needs saying out loud.
 */
const UPDATE_FAILED = {
  onError: (err: unknown) =>
    toast.error("Couldn't update the recipient", {
      description: err instanceof Error ? err.message : undefined,
    }),
};

function RecipientRow({
  recipient,
  branchName,
}: {
  recipient: StockNotificationRecipient;
  branchName: string | null;
}) {
  const updateRecipient = useUpdateStockRecipient();
  const deleteRecipient = useDeleteStockRecipient();
  const [confirming, setConfirming] = useState(false);

  const busy = updateRecipient.isPending || deleteRecipient.isPending;

  return (
    <div className="rounded-md border border-input p-3 hover:bg-accent/30 transition-colors">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
            <Mail className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">
              {recipient.name || recipient.email}
            </p>
            {recipient.name && (
              <p className="text-xs text-muted-foreground truncate">
                {recipient.email}
              </p>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {recipient.role_label && (
                <Badge variant="secondary">{recipient.role_label}</Badge>
              )}
              <Badge variant="outline">
                {branchName ? branchName : "All branches"}
              </Badge>
              {!recipient.is_active && <Badge variant="warning">Paused</Badge>}
            </div>
          </div>
        </div>

        {confirming ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() =>
                deleteRecipient.mutate(recipient.id, {
                  onSuccess: () =>
                    toast.success("Recipient removed", {
                      description: recipient.email,
                    }),
                  onError: (err) =>
                    toast.error("Couldn't remove the recipient", {
                      description:
                        err instanceof Error ? err.message : undefined,
                    }),
                })
              }
            >
              {deleteRecipient.isPending && (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              )}
              Remove
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="shrink-0 text-muted-foreground hover:text-destructive"
            aria-label={`Remove ${recipient.email}`}
            onClick={() => setConfirming(true)}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 pl-12">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch
            checked={recipient.notify_low_stock}
            disabled={busy}
            onCheckedChange={(v) =>
              updateRecipient.mutate(
                { id: recipient.id, notify_low_stock: v },
                UPDATE_FAILED
              )
            }
          />
          Low stock
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch
            checked={recipient.notify_out_of_stock}
            disabled={busy}
            onCheckedChange={(v) =>
              updateRecipient.mutate(
                { id: recipient.id, notify_out_of_stock: v },
                UPDATE_FAILED
              )
            }
          />
          Out of stock
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch
            checked={recipient.is_active}
            disabled={busy}
            onCheckedChange={(v) =>
              updateRecipient.mutate(
                { id: recipient.id, is_active: v },
                UPDATE_FAILED
              )
            }
          />
          Active
        </label>
      </div>
    </div>
  );
}

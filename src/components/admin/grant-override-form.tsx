"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { adminGrantOverrideAction } from "@/lib/admin/actions";
import { toast } from "@/lib/toast";
import type { Branch, Capability } from "@/types/database";

const ORG_SCOPE = "__org__";

export function GrantOverrideForm({
  orgId,
  branches,
  capabilities,
}: {
  orgId: string;
  branches: Branch[];
  capabilities: Capability[];
}) {
  const [scopeValue, setScopeValue] = useState<string>(ORG_SCOPE);
  const [capKey, setCapKey] = useState<string>(capabilities[0]?.key ?? "");
  const [valueJson, setValueJson] = useState<string>("");
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [pending, startTransition] = useTransition();

  const selectedCap = capabilities.find((c) => c.key === capKey);

  const onSubmit = () => {
    startTransition(async () => {
      const res = await adminGrantOverrideAction({
        orgId,
        branchId: scopeValue === ORG_SCOPE ? null : scopeValue,
        capabilityKey: capKey,
        valueJson,
        reason,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      });
      if (!res.ok) {
        toast.error("Couldn't grant the override", { description: res.error });
        return;
      }
      toast.success("Override granted", {
        description: res.message ?? selectedCap?.label,
      });
      setValueJson("");
      setReason("");
      setExpiresAt("");
    });
  };

  return (
    <div className="grid grid-cols-1 gap-3 rounded-md border border-dashed border-border bg-muted/20 p-3 md:grid-cols-2">
      <div className="space-y-1">
        <Label>Scope</Label>
        <Select value={scopeValue} onValueChange={setScopeValue}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ORG_SCOPE}>Whole organisation</SelectItem>
            {branches.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                Branch: {b.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label>Capability</Label>
        <Select value={capKey} onValueChange={setCapKey}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {capabilities.map((c) => (
              <SelectItem key={c.key} value={c.key}>
                {c.label}{" "}
                <span className="text-muted-foreground">({c.type})</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="value">Value (JSON)</Label>
        <Input
          id="value"
          value={valueJson}
          onChange={(e) => setValueJson(e.target.value)}
          placeholder={
            selectedCap?.type === "boolean"
              ? "true"
              : selectedCap?.type === "quota"
                ? "100 or -1"
                : '"phone"'
          }
          spellCheck={false}
          className="font-mono"
        />
        <p className="text-[11px] text-muted-foreground">
          {selectedCap?.type === "boolean" &&
            "Use true to grant, false to explicitly deny."}
          {selectedCap?.type === "quota" && "-1 = unlimited."}
          {selectedCap?.type === "enum" && "Quoted string, e.g. \"phone\"."}
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor="expires">Expires (optional)</Label>
        <Input
          id="expires"
          type="datetime-local"
          value={expiresAt}
          onChange={(e) => setExpiresAt(e.target.value)}
        />
      </div>
      <div className="space-y-1 md:col-span-2">
        <Label htmlFor="reason">Reason (required)</Label>
        <Textarea
          id="reason"
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Why is this override being granted?"
        />
      </div>
      <div className="md:col-span-2">
        <Button
          onClick={onSubmit}
          disabled={pending || !capKey || !valueJson || !reason.trim()}
        >
          {pending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
          Grant override
        </Button>
      </div>
    </div>
  );
}

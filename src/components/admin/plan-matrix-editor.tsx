"use client";

import { useState, useMemo } from "react";
import { Pencil, Trash2, Loader2, Check } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  adminUpsertPlanCapabilityAction,
  adminDeletePlanCapabilityAction,
} from "@/lib/admin/actions";
import { toast } from "@/lib/toast";
import type { Plan, Capability, PlanCapability } from "@/types/database";

/**
 * Matrix editor for plan ↔ capability values.
 *
 * Layout: capabilities on the rows (grouped by category), plans on the
 * columns. Each cell shows the current value (or "—" for "not set") and
 * opens a popover with a JSON input + Save button when clicked.
 *
 * Saving calls the upsert server action, which the page revalidates so
 * the next render shows the new value. We optimistically reflect the
 * change in local state to avoid a server round-trip flicker.
 */
export function PlanMatrixEditor({
  plans,
  capabilities,
  planCapabilities,
}: {
  plans: Plan[];
  capabilities: Capability[];
  planCapabilities: PlanCapability[];
}) {
  // (planId|capabilityKey) → value. Local state mirrors the server-rendered
  // matrix and gets updated optimistically on save/delete.
  const initial = useMemo(() => {
    const map = new Map<string, unknown>();
    for (const pc of planCapabilities) {
      map.set(`${pc.plan_id}|${pc.capability_key}`, pc.value);
    }
    return map;
  }, [planCapabilities]);

  const [values, setValues] = useState<Map<string, unknown>>(initial);

  // Group capabilities by category for visual segmentation.
  const grouped = useMemo(() => {
    const out: Record<string, Capability[]> = {};
    for (const c of capabilities) {
      const cat = c.category ?? "general";
      (out[cat] ??= []).push(c);
    }
    return out;
  }, [capabilities]);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] text-sm">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="border-b">
            <th className="sticky left-0 z-10 w-[280px] bg-card px-4 py-3 text-left type-label text-muted-foreground">
              Capability
            </th>
            {plans.map((p) => (
              <th
                key={p.id}
                className="px-3 py-3 text-left type-label text-muted-foreground"
              >
                <div>{p.label}</div>
                <div className="font-mono text-[10px] normal-case text-muted-foreground/70">
                  {p.code}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Object.entries(grouped).map(([cat, caps]) => (
            <CategoryGroup key={cat} category={cat} caps={caps} plans={plans} values={values} setValues={setValues} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CategoryGroup({
  category,
  caps,
  plans,
  values,
  setValues,
}: {
  category: string;
  caps: Capability[];
  plans: Plan[];
  values: Map<string, unknown>;
  setValues: (next: Map<string, unknown>) => void;
}) {
  return (
    <>
      <tr className="bg-muted/30">
        <td
          colSpan={plans.length + 1}
          className="px-4 py-1.5 type-label text-muted-foreground"
        >
          {category}
        </td>
      </tr>
      {caps.map((cap) => (
        <tr key={cap.key} className="border-b hover:bg-accent/20">
          <th
            scope="row"
            className="sticky left-0 z-[1] bg-card px-4 py-2 text-left align-top font-normal"
          >
            <div className="flex items-center gap-2">
              <span className="font-medium">{cap.label}</span>
              <Badge variant="outline" className="text-[10px]">
                {cap.type}
              </Badge>
              {cap.is_beta && (
                <Badge variant="secondary" className="text-[10px]">
                  beta
                </Badge>
              )}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
              {cap.key}
            </div>
          </th>
          {plans.map((p) => {
            const k = `${p.id}|${cap.key}`;
            const value = values.get(k);
            return (
              <td key={p.id} className="px-3 py-2 align-top">
                <CellEditor
                  planId={p.id}
                  capability={cap}
                  value={value}
                  onSaved={(next) => {
                    const m = new Map(values);
                    if (next === undefined) m.delete(k);
                    else m.set(k, next);
                    setValues(m);
                  }}
                />
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

function CellEditor({
  planId,
  capability,
  value,
  onSaved,
}: {
  planId: string;
  capability: Capability;
  value: unknown;
  onSaved: (next: unknown | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => formatJsonForEdit(value));
  const [pending, setPending] = useState(false);

  const onSave = async () => {
    setPending(true);
    try {
      const res = await adminUpsertPlanCapabilityAction(
        planId,
        capability.key,
        draft
      );
      if (!res.ok) {
        toast.error("Couldn't save the plan value", {
          description: res.error,
        });
      } else {
        try {
          onSaved(JSON.parse(draft));
        } catch {
          /* ignore — server validates */
        }
        toast.success("Plan value saved", { description: capability.label });
        setOpen(false);
      }
    } finally {
      setPending(false);
    }
  };

  const onClear = async () => {
    setPending(true);
    try {
      const res = await adminDeletePlanCapabilityAction(planId, capability.key);
      if (!res.ok) {
        toast.error("Couldn't clear the plan value", {
          description: res.error,
        });
      } else {
        onSaved(undefined);
        toast.success("Plan value cleared", { description: capability.label });
        setOpen(false);
      }
    } finally {
      setPending(false);
    }
  };

  const display = formatValueDisplay(value, capability);

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setDraft(formatJsonForEdit(value));
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="group inline-flex min-w-[3rem] items-center gap-1 rounded-md border border-transparent px-2 py-1 text-left font-mono text-xs hover:border-border hover:bg-accent"
        >
          <span className={display.muted ? "text-muted-foreground" : ""}>
            {display.text}
          </span>
          <Pencil className="h-3 w-3 opacity-60 transition-opacity lg:opacity-0 lg:group-hover:opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-3" align="start">
        <div>
          <div className="text-xs font-medium">{capability.label}</div>
          <div className="font-mono text-[10px] text-muted-foreground">
            {capability.type} · {capability.scope}
          </div>
        </div>
        <Input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={hintForType(capability.type)}
          spellCheck={false}
          className="font-mono text-xs"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onSave();
            }
          }}
        />
        <p className="text-[11px] text-muted-foreground">
          Value is JSON. {hintForType(capability.type)}
        </p>
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClear}
            disabled={pending || value === undefined}
            className="text-destructive hover:text-destructive"
          >
            <Trash2 className="mr-1 h-3 w-3" />
            Clear
          </Button>
          <Button type="button" size="sm" onClick={onSave} disabled={pending}>
            {pending ? (
              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
            ) : (
              <Check className="mr-1 h-3 w-3" />
            )}
            Save
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function formatJsonForEdit(value: unknown): string {
  if (value === undefined || value === null) return "";
  return JSON.stringify(value);
}

function formatValueDisplay(
  value: unknown,
  cap: Capability
): { text: string; muted: boolean } {
  if (value === undefined || value === null) {
    return { text: "Not set", muted: true };
  }
  if (cap.type === "quota") {
    if (value === -1) return { text: "∞", muted: false };
    return { text: String(value), muted: false };
  }
  if (cap.type === "boolean") {
    return { text: value ? "true" : "false", muted: !value };
  }
  if (cap.type === "enum") {
    return { text: String(value), muted: false };
  }
  return { text: JSON.stringify(value), muted: false };
}

function hintForType(type: Capability["type"]): string {
  switch (type) {
    case "boolean":
      return "Use true or false.";
    case "quota":
      return "Use a number; -1 = unlimited.";
    case "enum":
      return 'Use a quoted string e.g. "phone".';
  }
}

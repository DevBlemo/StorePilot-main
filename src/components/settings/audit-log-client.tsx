"use client";

import { createSearcher } from "@/lib/utils/ranked-search";
import { useMemo, useState } from "react";
import {
  History,
  Loader2,
  Search,
  User as UserIcon,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { useAuditLog, type AuditLogEntry } from "@/hooks/use-audit-log";
import { EmptyState } from "@/components/ui/empty-state";
import { describeSaleChange, saleChangesOf } from "@/lib/orders/sale-edits";

// Values match TG_TABLE_NAME / normalised TG_OP exactly so filters can
// just `.eq()` against the column without fuzzy mapping. Triggers in
// migration 00018 write `entity_type` = the literal table name.
const ACTION_OPTIONS = [
  { value: "all", label: "All actions" },
  { value: "create", label: "Create" },
  { value: "update", label: "Update" },
  { value: "delete", label: "Delete" },
  { value: "sale_edited", label: "Sale edited" },
];

const ENTITY_OPTIONS = [
  { value: "all", label: "All entities" },
  { value: "products", label: "Products" },
  { value: "categories", label: "Categories" },
  { value: "customers", label: "Customers" },
  { value: "orders", label: "Orders" },
  { value: "order_items", label: "Order items" },
  { value: "payments", label: "Payments" },
  { value: "inventory", label: "Inventory" },
  { value: "stock_adjustments", label: "Stock adjustments" },
  { value: "profiles", label: "Employees" },
  { value: "profile_branches", label: "Branch assignments" },
  { value: "custom_roles", label: "Roles" },
  { value: "branches", label: "Branches" },
  { value: "suppliers", label: "Suppliers" },
  { value: "purchase_orders", label: "Purchase orders" },
  { value: "promotions", label: "Promotions" },
  { value: "shifts", label: "Shifts" },
  { value: "expenses", label: "Expenses" },
  { value: "expense_categories", label: "Expense categories" },
  { value: "expense_budgets", label: "Expense budgets" },
  { value: "recurring_expenses", label: "Recurring expenses" },
  { value: "organisations", label: "Organisation" },
];

function actionBadgeVariant(
  action: string
): "default" | "success" | "warning" | "destructive" | "secondary" {
  const a = action.toLowerCase();
  if (a.includes("create") || a.includes("insert")) return "success";
  if (a.includes("delete") || a.includes("remove")) return "destructive";
  if (a.includes("update") || a.includes("edit")) return "warning";
  return "secondary";
}

const auditSearcher = createSearcher<AuditLogEntry>((e) => [
  { value: e.action, weight: 2 },
  { value: e.entity_type, weight: 2 },
  { value: e.entity_id, weight: 1, code: true },
  {
    value: [e.profiles?.first_name, e.profiles?.last_name].filter(Boolean).join(" "),
    weight: 2,
  },
  { value: e.profiles?.email, weight: 1.5 },
  { value: e.ip_address, weight: 1 },
]);

export function AuditLogClient() {
  const [search, setSearch] = useState("");
  const [entityType, setEntityType] = useState<string>("all");
  const [actionFilter, setActionFilter] = useState<string>("all");

  const { data, isLoading } = useAuditLog({
    entityType: entityType === "all" ? undefined : entityType,
    action: actionFilter === "all" ? undefined : actionFilter,
    limit: 200,
  });

  // Every word must match somewhere (user, action, entity, IP…), in any
  // order, newest first. It used to need the whole query as one substring.
  const filtered = useMemo(
    () => (data ? auditSearcher.search(data, search, { keepOrder: true }) : []),
    [data, search]
  );

  return (
    <div>
      <SettingsPageHeader
        title="Audit Log"
        description="Every create, update, and delete across your organisation. Filter or search to investigate specific changes."
      />

      <div className="space-y-4">
        {/* Filters */}
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by user, entity, action, IP…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
            />
          </div>
          <Select value={entityType} onValueChange={setEntityType}>
            <SelectTrigger className="sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ENTITY_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={actionFilter} onValueChange={setActionFilter}>
            <SelectTrigger className="sm:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ACTION_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Results */}
        {isLoading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={search || entityType !== "all" || actionFilter !== "all" ? <Search /> : <History />}
            title="No audit entries"
            description={
              search || entityType !== "all" || actionFilter !== "all"
                ? "Try relaxing your filters."
                : "Activity will appear here as people work in the system."
            }
          />
        ) : (
          <div className="space-y-1.5">
            {filtered.map((entry) => (
              <AuditEntry key={entry.id} entry={entry} />
            ))}
            <p className="pt-2 text-xs text-muted-foreground text-center">
              Showing {filtered.length.toLocaleString()}{" "}
              {filtered.length === 1 ? "entry" : "entries"}
              {data && filtered.length < data.length && ` of ${data.length.toLocaleString()}`}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function AuditEntry({ entry }: { entry: AuditLogEntry }) {
  const [open, setOpen] = useState(false);
  const hasDetails = entry.old_values || entry.new_values;
  const who = entry.profiles
    ? `${entry.profiles.first_name} ${entry.profiles.last_name}`
    : "System";

  const when = new Date(entry.created_at);

  return (
    <Card>
      <CardContent className="p-3">
        <button
          type="button"
          className="flex w-full items-start gap-3 text-left"
          onClick={() => hasDetails && setOpen((v) => !v)}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground">
            <UserIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{who}</span>
              <Badge
                variant={actionBadgeVariant(entry.action)}
                className="text-[10px] capitalize"
              >
                {entry.action.replace(/_/g, " ")}
              </Badge>
              <Badge variant="secondary" className="text-[10px] capitalize">
                {entry.entity_type}
              </Badge>
              {entry.entity_id && (
                <code className="text-[10px] text-muted-foreground font-mono">
                  {entry.entity_id.slice(0, 8)}
                </code>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-muted-foreground">
              <span>
                {when.toLocaleString("en-GH", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
              {entry.ip_address && (
                <>
                  <span>·</span>
                  <code className="font-mono">{String(entry.ip_address)}</code>
                </>
              )}
            </div>
          </div>
          {hasDetails && (
            <div className="shrink-0 text-muted-foreground">
              {open ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </div>
          )}
        </button>

        {open && entry.action === "sale_edited" && (
          <div className="mt-3 space-y-1 rounded-md border border-input bg-muted/30 p-3 text-xs">
            <p className="font-medium">
              Reason: {(entry.new_values as { reason?: string } | null)?.reason ?? "Not given"}
            </p>
            <ul className="list-disc space-y-0.5 pl-4">
              {saleChangesOf(entry.new_values).map((c, i) => (
                <li key={i}>{describeSaleChange(c)}</li>
              ))}
            </ul>
          </div>
        )}
        {open && hasDetails && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 text-xs">
            <ValuesBlock label="Before" values={entry.old_values} />
            <ValuesBlock label="After" values={entry.new_values} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ValuesBlock({
  label,
  values,
}: {
  label: string;
  values: Record<string, unknown> | null | undefined;
}) {
  return (
    <div className="rounded-md border border-input bg-muted/30 p-3">
      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      {values ? (
        <pre className="overflow-x-auto text-xs font-mono whitespace-pre-wrap break-all">
          {JSON.stringify(values, null, 2)}
        </pre>
      ) : (
        <p className="text-xs text-muted-foreground italic">None</p>
      )}
    </div>
  );
}

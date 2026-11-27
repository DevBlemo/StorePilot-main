"use client";

import { useState } from "react";
import {
  Download,
  Loader2,
  Package,
  Users,
  ShoppingCart,
  Warehouse,
  Truck,
  Tags,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { createClient } from "@/lib/supabase/client";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { toast } from "@/lib/toast";
import { useAuthStore } from "@/stores/auth-store";
import { toCsv, downloadCsv } from "@/lib/utils/csv";

type ExportKind =
  | "products"
  | "categories"
  | "customers"
  | "orders"
  | "inventory"
  | "suppliers";

type Exporter = {
  key: ExportKind;
  title: string;
  description: string;
  icon: LucideIcon;
};

const EXPORTERS: Exporter[] = [
  {
    key: "products",
    title: "Products",
    description: "Name, prices, unit, category, and status.",
    icon: Package,
  },
  {
    key: "categories",
    title: "Categories",
    description: "All active and archived product categories.",
    icon: Tags,
  },
  {
    key: "customers",
    title: "Customers",
    description: "Name, contact, credit/outstanding balance, loyalty.",
    icon: Users,
  },
  {
    key: "orders",
    title: "Orders",
    description:
      "Every order with totals, tax, status, and cashier. Includes refunds.",
    icon: ShoppingCart,
  },
  {
    key: "inventory",
    title: "Inventory",
    description: "Current stock levels per product and branch.",
    icon: Warehouse,
  },
  {
    key: "suppliers",
    title: "Suppliers",
    description: "Vendor directory with contact details.",
    icon: Truck,
  },
];

type Feedback =
  | { ok: true; message: string }
  | { ok: false; error: string }
  | null;

async function runExport(
  kind: ExportKind,
  branchId: string | null
): Promise<Feedback> {
  const supabase = createClient();

  const today = new Date().toISOString().slice(0, 10);

  try {
    switch (kind) {
      case "products": {
        // Branch-scoped since 00041. Without a branch filter the export
        // would include every branch's duplicated catalog (5x rows for a
        // 5-branch org). Scope to the active branch — admins can switch
        // and re-export per branch.
        if (!branchId) {
          return { ok: false, error: "Select an active branch first." };
        }
        const { data, error } = await supabase
          .from("products")
          .select(
            "id, name, base_price, cost_price, tax_rate, unit, track_inventory, is_active, created_at"
          )
          .eq("branch_id", branchId);
        if (error) throw error;
        // Pack sizes flattened onto each row. An export that lists a base
        // price per "each" without saying the shop also sells it by the box
        // of four is missing the half of the catalogue a pharmacy runs on.
        const { data: packRows } = await supabase
          .from("product_units")
          .select("product_id, name, factor, price, is_sellable")
          .eq("is_active", true)
          .in("product_id", (data ?? []).map((p) => p.id));

        const packsByProduct = new Map<string, string[]>();
        for (const u of (packRows ?? []) as {
          product_id: string;
          name: string;
          factor: number;
          price: number | null;
          is_sellable: boolean;
        }[]) {
          const parts = [`${u.name}=${Number(u.factor)}`];
          if (u.price !== null) parts.push(`@${Number(u.price)}`);
          if (!u.is_sellable) parts.push("(stock only)");
          const list = packsByProduct.get(u.product_id) ?? [];
          list.push(parts.join(" "));
          packsByProduct.set(u.product_id, list);
        }

        const productRows = (data ?? []).map((p) => ({
          ...p,
          pack_sizes: (packsByProduct.get(p.id) ?? []).join("; "),
        }));

        const csv = toCsv(productRows, [
          { key: "id", header: "id" },
          { key: "name", header: "name" },
          { key: "base_price", header: "base_price" },
          { key: "cost_price", header: "cost_price" },
          { key: "tax_rate", header: "tax_rate" },
          { key: "unit", header: "unit" },
          { key: "pack_sizes", header: "pack_sizes" },
          { key: "track_inventory", header: "track_inventory" },
          { key: "is_active", header: "is_active" },
          { key: "created_at", header: "created_at" },
        ]);
        downloadCsv(`products-${today}.csv`, csv);
        return {
          ok: true,
          message: `Exported ${(data?.length ?? 0).toLocaleString()} products`,
        };
      }
      case "categories": {
        // Branch-scoped since 00041. Same reasoning as products.
        if (!branchId) {
          return { ok: false, error: "Select an active branch first." };
        }
        const { data, error } = await supabase
          .from("categories")
          .select("id, name, description, parent_id, sort_order, is_active, created_at")
          .eq("branch_id", branchId);
        if (error) throw error;
        const csv = toCsv(data ?? [], [
          { key: "id", header: "id" },
          { key: "name", header: "name" },
          { key: "description", header: "description" },
          { key: "parent_id", header: "parent_id" },
          { key: "sort_order", header: "sort_order" },
          { key: "is_active", header: "is_active" },
          { key: "created_at", header: "created_at" },
        ]);
        downloadCsv(`categories-${today}.csv`, csv);
        return {
          ok: true,
          message: `Exported ${(data?.length ?? 0).toLocaleString()} categories`,
        };
      }
      case "customers": {
        const { data, error } = await supabase
          .from("customers")
          .select(
            "id, name, email, phone, address, business_name, tax_id, credit_limit, outstanding_balance, loyalty_points, loyalty_tier, last_purchase_at, created_at"
          );
        if (error) throw error;
        const csv = toCsv(data ?? [], [
          { key: "id", header: "id" },
          { key: "name", header: "name" },
          { key: "email", header: "email" },
          { key: "phone", header: "phone" },
          { key: "address", header: "address" },
          { key: "business_name", header: "business_name" },
          { key: "tax_id", header: "tax_id" },
          { key: "credit_limit", header: "credit_limit" },
          { key: "outstanding_balance", header: "outstanding_balance" },
          { key: "loyalty_points", header: "loyalty_points" },
          { key: "loyalty_tier", header: "loyalty_tier" },
          { key: "last_purchase_at", header: "last_purchase_at" },
          { key: "created_at", header: "created_at" },
        ]);
        downloadCsv(`customers-${today}.csv`, csv);
        return {
          ok: true,
          message: `Exported ${(data?.length ?? 0).toLocaleString()} customers`,
        };
      }
      case "orders": {
        const { data, error } = await supabase
          .from("orders")
          .select(
            "id, status, source, subtotal, discount_amount, tax_amount, total_amount, currency, customer_id, cashier_id, branch_id, created_at"
          )
          .order("created_at", { ascending: false })
          .limit(10000);
        if (error) throw error;
        const csv = toCsv(data ?? [], [
          { key: "id", header: "id" },
          { key: "status", header: "status" },
          { key: "source", header: "source" },
          { key: "subtotal", header: "subtotal" },
          { key: "discount_amount", header: "discount_amount" },
          { key: "tax_amount", header: "tax_amount" },
          { key: "total_amount", header: "total_amount" },
          { key: "currency", header: "currency" },
          { key: "customer_id", header: "customer_id" },
          { key: "cashier_id", header: "cashier_id" },
          { key: "branch_id", header: "branch_id" },
          { key: "created_at", header: "created_at" },
        ]);
        downloadCsv(`orders-${today}.csv`, csv);
        return {
          ok: true,
          message: `Exported ${(data?.length ?? 0).toLocaleString()} orders`,
        };
      }
      case "inventory": {
        const { data, error } = await supabase
          .from("inventory")
          .select(
            "id, product_id, variant_id, branch_id, quantity, reorder_point, reorder_qty, updated_at"
          );
        if (error) throw error;
        const csv = toCsv(data ?? [], [
          { key: "id", header: "id" },
          { key: "product_id", header: "product_id" },
          { key: "variant_id", header: "variant_id" },
          { key: "branch_id", header: "branch_id" },
          { key: "quantity", header: "quantity" },
          { key: "reorder_point", header: "reorder_point" },
          { key: "reorder_qty", header: "reorder_qty" },
          { key: "updated_at", header: "updated_at" },
        ]);
        downloadCsv(`inventory-${today}.csv`, csv);
        return {
          ok: true,
          message: `Exported ${(data?.length ?? 0).toLocaleString()} stock rows`,
        };
      }
      case "suppliers": {
        const { data, error } = await supabase
          .from("suppliers")
          .select(
            "id, name, contact_name, email, phone, address, payment_terms, is_active, created_at"
          );
        if (error) throw error;
        const csv = toCsv(data ?? [], [
          { key: "id", header: "id" },
          { key: "name", header: "name" },
          { key: "contact_name", header: "contact_name" },
          { key: "email", header: "email" },
          { key: "phone", header: "phone" },
          { key: "address", header: "address" },
          { key: "payment_terms", header: "payment_terms" },
          { key: "is_active", header: "is_active" },
          { key: "created_at", header: "created_at" },
        ]);
        downloadCsv(`suppliers-${today}.csv`, csv);
        return {
          ok: true,
          message: `Exported ${(data?.length ?? 0).toLocaleString()} suppliers`,
        };
      }
    }
  } catch (err) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        err,
        "We couldn't export your data. Please try again."
      ),
    };
  }
}

export function DataExportClient() {
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const branchId = useAuthStore((s) => s.currentBranch?.id ?? null);

  async function handleExport(kind: ExportKind) {
    setBusy(kind);
    const result = await runExport(kind, branchId);
    const title =
      EXPORTERS.find((e) => e.key === kind)?.title.toLowerCase() ?? "data";
    if (result?.ok) {
      toast.success("Export downloaded", { description: result.message });
    } else if (result) {
      toast.error(`Couldn't export ${title}`, { description: result.error });
    }
    setBusy(null);
  }

  return (
    <div>
      <SettingsPageHeader
        title="Data Export"
        description="Download your operational data as CSV. Each file contains only your organisation's records and is generated in your browser."
      />

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {EXPORTERS.map((e) => {
            const isBusy = busy === e.key;
            return (
              <Card key={e.key}>
                <CardHeader className="pb-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                      <e.icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-base">{e.title}</CardTitle>
                      <CardDescription className="mt-0.5">
                        {e.description}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleExport(e.key)}
                    disabled={busy !== null}
                    className="w-full"
                  >
                    {isBusy ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="mr-2 h-4 w-4" />
                    )}
                    {isBusy ? "Exporting…" : "Download CSV"}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <p className="pt-2 text-xs text-muted-foreground">
          Exports are capped at 10,000 rows per request. Contact support for
          full-archive or scheduled exports.
        </p>
      </div>
    </div>
  );
}

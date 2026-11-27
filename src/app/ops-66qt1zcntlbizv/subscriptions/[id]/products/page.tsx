import Link from "next/link";
import { Package } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { notFound } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePlatformAdmin } from "@/lib/admin/guard";
import { loadActiveSupportSession } from "@/lib/admin/support-sessions";
import { TenantViewerHeader } from "@/components/admin/tenant-viewer-header";
import { ProductRowActions } from "@/components/admin/product-row-actions";
import { NewProductButton } from "@/components/admin/new-product-button";
import type {
  BranchOption,
  CategoryOption,
} from "@/components/admin/product-form-dialog";
import { adminPath } from "@/lib/admin/paths";

interface ProductRow {
  id: string;
  branch_id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  base_price: number;
  cost_price: number;
  tax_rate: number;
  unit: string;
  is_active: boolean;
  track_inventory: boolean;
  track_expiry: boolean;
  created_at: string;
  branches: { name: string } | null;
  categories: { name: string } | null;
}

/** A larger unit the product is stocked or sold in. */
type PackRow = {
  product_id: string;
  name: string;
  factor: number;
  price: number | null;
  is_sellable: boolean;
};

const PAGE_SIZE = 100;

export default async function OrgProductsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase } = await requirePlatformAdmin();

  const { data: sub } = await supabase
    .from("subscriptions")
    .select("id, org_id, organisations:org_id (name, slug)")
    .eq("id", id)
    .maybeSingle();
  if (!sub) notFound();

  const subscription = sub as unknown as {
    id: string;
    org_id: string;
    organisations: { name: string; slug: string } | null;
  };
  const orgName = subscription.organisations?.name ?? "(unnamed org)";
  const orgSlug = subscription.organisations?.slug ?? "";

  const session = await loadActiveSupportSession();
  const sessionActive = session?.target_org_id === subscription.org_id;

  // Pull products (including archived so admin can restore), branches,
  // and categories in parallel. Branches and categories drive the form
  // dialogs' selectors; passing them server-side avoids client fetches.
  const [productsRes, branchesRes, categoriesRes, packUnitsRes] = sessionActive
    ? await Promise.all([
        supabase
          .from("products")
          .select(
            "id, branch_id, category_id, name, description, base_price, cost_price, tax_rate, unit, is_active, track_inventory, track_expiry, created_at, branches:branch_id (name), categories:category_id (name)"
          )
          .eq("org_id", subscription.org_id)
          .order("is_active", { ascending: false })
          .order("name", { ascending: true })
          .limit(PAGE_SIZE),
        supabase
          .from("branches")
          .select("id, name")
          .eq("org_id", subscription.org_id)
          .order("name", { ascending: true }),
        supabase
          .from("categories")
          .select("id, name, branch_id")
          .eq("org_id", subscription.org_id)
          .order("name", { ascending: true }),
        // Pack sizes, so the catalogue reads the same here as it does in the
        // shop. Base price alone is misleading for a product that mostly
        // leaves the shelf by the box at a different price.
        supabase
          .from("product_units")
          .select("product_id, name, factor, price, is_sellable")
          .eq("org_id", subscription.org_id)
          .eq("is_active", true)
          .order("factor", { ascending: true }),
      ])
    : [{ data: null }, { data: null }, { data: null }, { data: null }];

  const products: ProductRow[] = (productsRes.data as ProductRow[] | null) ?? [];
  const branches: BranchOption[] =
    (branchesRes.data as BranchOption[] | null) ?? [];
  const categories: CategoryOption[] =
    (categoriesRes.data as CategoryOption[] | null) ?? [];

  const packsByProduct = new Map<string, PackRow[]>();
  for (const u of ((packUnitsRes.data as PackRow[] | null) ?? [])) {
    const list = packsByProduct.get(u.product_id);
    if (list) list.push(u);
    else packsByProduct.set(u.product_id, [u]);
  }

  return (
    <div className="space-y-6">
      <TenantViewerHeader
        subscriptionId={subscription.id}
        orgName={orgName}
        orgSlug={orgSlug}
        active="products"
        sessionActive={sessionActive}
      />

      {!sessionActive ? (
        <SessionRequired subscriptionId={subscription.id} />
      ) : (
        <>
          <div className="flex items-center justify-end">
            <NewProductButton
              orgId={subscription.org_id}
              orgLabel={orgName}
              subscriptionId={subscription.id}
              branches={branches}
              categories={categories}
            />
          </div>
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto"><table className="w-full min-w-3xl text-sm">
                <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                  <tr>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Product</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Branch</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Category</th>
                    <th className="px-4 py-2 text-right font-medium">Price</th>
                    <th className="px-4 py-2 text-right font-medium">Cost</th>
                    <th className="whitespace-nowrap px-4 py-2 font-medium">Tracking</th>
                    <th className="w-8 px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {products.map((p) => {
                    const archived = !p.is_active;
                    return (
                      <tr
                        key={p.id}
                        className={`hover:bg-accent/20 ${
                          archived ? "opacity-50" : ""
                        }`}
                      >
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{p.name}</span>
                            {archived && (
                              <Badge
                                variant="outline"
                                className="text-[10px] text-muted-foreground"
                              >
                                archived
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2 text-xs">
                          {p.branches?.name ?? (
                            <span className="text-muted-foreground">None</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-xs">
                          {p.categories?.name ?? (
                            <span className="text-muted-foreground">None</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right font-medium tabular-nums">
                          {Number(p.base_price).toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                          <span className="ml-1 text-[10px] text-muted-foreground">
                            /{p.unit}
                          </span>
                          {/* Every other way this product can be sold, with
                              the price actually charged — derived from the
                              base price unless the shop overrode it. */}
                          {(packsByProduct.get(p.id) ?? []).map((u) => (
                            <div
                              key={u.name}
                              className="text-[10px] font-normal text-muted-foreground"
                            >
                              {Number(
                                u.price ?? Number(p.base_price) * Number(u.factor)
                              ).toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                              {" /"}
                              {u.name} ({Number(u.factor)} {p.unit})
                              {!u.is_sellable && " · stock only"}
                            </div>
                          ))}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">
                          {Number(p.cost_price).toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="px-4 py-2">
                          {p.track_inventory ? (
                            <Badge variant="secondary" className="text-[10px]">
                              tracked
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-[10px] text-muted-foreground"
                            >
                              untracked
                            </Badge>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right">
                          <ProductRowActions
                            product={{
                              id: p.id,
                              branch_id: p.branch_id,
                              category_id: p.category_id,
                              name: p.name,
                              description: p.description,
                              base_price: p.base_price,
                              cost_price: p.cost_price,
                              tax_rate: p.tax_rate,
                              unit: p.unit,
                              track_inventory: p.track_inventory,
                              track_expiry: p.track_expiry,
                              is_active: p.is_active,
                            }}
                            orgId={subscription.org_id}
                            orgLabel={orgName}
                            subscriptionId={subscription.id}
                            branches={branches}
                            categories={categories}
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {products.length === 0 && (
                    <tr>
                      <td colSpan={7}>
                        <EmptyState
                          icon={<Package />}
                          title="No products yet"
                          description="This organisation has no products yet."
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table></div>
              {products.length >= PAGE_SIZE && (
                <div className="border-t border-border px-4 py-2 text-center text-xs text-muted-foreground">
                  Showing the first {PAGE_SIZE} products. Pagination /
                  search arrives when scale demands it.
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function SessionRequired({ subscriptionId }: { subscriptionId: string }) {
  return (
    <Card className="border-warning/30 bg-warning-subtle">
      <CardContent className="space-y-3 p-6 text-sm">
        <p>
          Tenant product catalogue is private business data. Start a support
          session for this organisation to view it.
        </p>
        <Link
          href={adminPath(`/subscriptions/${subscriptionId}?support=required`)}
          className="inline-flex text-sm font-medium text-primary underline-offset-2 hover:underline"
        >
          Open support session →
        </Link>
      </CardContent>
    </Card>
  );
}

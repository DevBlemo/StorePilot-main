"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Loader2, Warehouse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DuplicateProductError,
  useCreateProduct,
  useRestoreProduct,
  useUpdateProduct,
  useProductVariants,
  useReplaceProductVariants,
  type ProductInsert,
  type ProductWithCategory,
  type VariantDraft,
} from "@/hooks/use-products";
import { useCategories } from "@/hooks/use-categories";
import { DuplicateProductPanel } from "@/components/products/duplicate-product-panel";
import { ProductNameSuggestions } from "@/components/products/product-name-suggestions";
import { StockAdjustmentDialog } from "@/components/inventory/stock-adjustment-dialog";
import type { DuplicateCheck } from "@/lib/products/actions";
import { toast } from "@/lib/toast";
import {
  RepresentationPicker,
  PRODUCT_COLORS,
  type RepresentationValue,
} from "@/components/products/representation-picker";
import { VariantsEditor } from "@/components/products/variants-editor";
import {
  UnitsEditor,
  validateUnitDrafts,
} from "@/components/products/units-editor";
import {
  useProductUnits,
  useReplaceProductUnits,
  type ProductUnitDraft,
} from "@/hooks/use-product-units";
import { formatBaseUnitName, formatQty, pluralise, roundQty } from "@/lib/units";
import { hasCritical, productIssues } from "@/lib/products/completeness";
import { cn } from "@/lib/utils/cn";

interface ProductFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product?: ProductWithCategory | null;
}

function defaultRepresentation(
  product: ProductWithCategory | null
): RepresentationValue {
  if (product?.image_url) {
    return {
      mode: "image",
      display_color: product.display_color ?? null,
      display_shape: product.display_shape ?? null,
      image_url: product.image_url,
    };
  }
  return {
    mode: "shape",
    display_color: product?.display_color ?? PRODUCT_COLORS[0],
    display_shape: product?.display_shape ?? "square",
    image_url: product?.image_url ?? null,
  };
}

export function ProductFormDialog({
  open,
  onOpenChange,
  product,
}: ProductFormDialogProps) {
  const isEditing = !!product;
  // Fetch variants and pack sizes up here in the wrapper so we can defer
  // mounting the form until they've arrived — no useEffect needed inside the
  // form itself.
  const { data: existingVariants } = useProductVariants(
    isEditing ? product?.id : undefined
  );
  const { data: existingUnits } = useProductUnits(
    isEditing ? product?.id : undefined
  );
  const variantsReady = !isEditing || existingVariants !== undefined;
  const unitsReady = !isEditing || existingUnits !== undefined;
  // "Add stock to this" closes the form and opens the stock dialog on the
  // existing product, so the delivery lands on the product that has it.
  const [stockFor, setStockFor] = useState<string | null>(null);

  return (
    <>
    {stockFor && (
      <StockAdjustmentDialog
        key={stockFor}
        open
        onOpenChange={(o) => !o && setStockFor(null)}
        preselectedProductId={stockFor}
      />
    )}
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto">
        {open && variantsReady && unitsReady ? (
          <ProductForm
            key={product?.id ?? "new"}
            product={product ?? null}
            initialVariants={
              isEditing
                ? (existingVariants ?? []).map((v) => ({
                  id: v.id,
                  name: v.name,
                  price_adjustment: v.price_adjustment,
                  is_active: v.is_active,
                }))
                : []
            }
            hadExistingVariants={(existingVariants?.length ?? 0) > 0}
            initialUnits={
              isEditing
                ? (existingUnits ?? [])
                  .filter((u) => u.is_active)
                  .map((u) => ({
                    id: u.id,
                    name: u.name,
                    factor: Number(u.factor),
                    price: u.price === null || u.price === undefined
                      ? null
                      : Number(u.price),
                    is_stock_unit: u.is_stock_unit,
                    is_default_sale_unit: u.is_default_sale_unit,
                    is_sellable: u.is_sellable,
                  }))
                : []
            }
            hadExistingUnits={(existingUnits?.length ?? 0) > 0}
            onDone={() => onOpenChange(false)}
            onAddStock={(id) => {
              onOpenChange(false);
              setStockFor(id);
            }}
          />
        ) : open ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
    </>
  );
}

function ProductForm({
  product,
  initialVariants,
  hadExistingVariants,
  initialUnits,
  hadExistingUnits,
  onDone,
  onAddStock,
}: {
  product: ProductWithCategory | null;
  initialVariants: VariantDraft[];
  hadExistingVariants: boolean;
  initialUnits: ProductUnitDraft[];
  hadExistingUnits: boolean;
  onDone: () => void;
  onAddStock: (productId: string) => void;
}) {
  const isEditing = !!product;
  const { data: categories } = useCategories();
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct();
  const replaceVariants = useReplaceProductVariants();
  const replaceUnits = useReplaceProductUnits();
  const restoreProduct = useRestoreProduct();
  const isPending =
    restoreProduct.isPending ||
    createProduct.isPending ||
    updateProduct.isPending ||
    replaceVariants.isPending ||
    replaceUnits.isPending;

  // Form state — all seeded from props once at mount.
  const [name, setName] = useState(product?.name ?? "");
  // Set when Save found this name already in use. Cleared when the name
  // changes, and so is any "it's a different product" confirmation.
  const [duplicate, setDuplicate] = useState<DuplicateCheck | null>(null);
  const [confirmedDifferent, setConfirmedDifferent] = useState<string[]>([]);
  const [basePrice, setBasePrice] = useState(product?.base_price?.toString() ?? "");
  const [costPrice, setCostPrice] = useState(product?.cost_price?.toString() ?? "");
  const [taxRate, setTaxRate] = useState(
    product?.tax_rate ? (product.tax_rate * 100).toString() : "0"
  );
  const [categoryId, setCategoryId] = useState<string>(product?.category_id ?? "");
  const [unit, setUnit] = useState(product?.unit ?? "each");
  const [description, setDescription] = useState(product?.description ?? "");
  const [trackInventory, setTrackInventory] = useState(product?.track_inventory ?? true);
  // Create-mode only: opening stock + low-stock threshold. Edits happen on
  // the Inventory page (Low-stock alerts / Stock Adjustment) where they're
  // audited per branch.
  const [initialQuantity, setInitialQuantity] = useState("");
  const [reorderPoint, setReorderPoint] = useState("");
  // Set once Save has shown what's missing; the next Save goes ahead.
  const [warned, setWarned] = useState(false);
  const [representation, setRepresentation] = useState<RepresentationValue>(() =>
    defaultRepresentation(product)
  );
  const [variants, setVariants] = useState<VariantDraft[]>(initialVariants);
  const [units, setUnits] = useState<ProductUnitDraft[]>(initialUnits);
  // Which unit the opening-stock figure is typed in. null = the base unit.
  const [initialQtyUnitCode, setInitialQtyUnitCode] = useState<string | null>(
    null
  );

  // Opening stock may be entered in a pack ("5 boxes") but is stored in base
  // units, so resolve the multiplier the same way the server will.
  const openingUnit = units.find(
    (u) => u.name.trim() && u.name.trim() === initialQtyUnitCode
  );
  const openingFactor = openingUnit ? Number(openingUnit.factor) || 1 : 1;
  /** Label for whichever unit the opening figures are being typed in. */
  const openingUnitName =
    openingUnit?.name.trim() || formatBaseUnitName(unit);
  /** Any usable pack on the draft — gates every pack-only control. */
  const hasPacks = units.some(
    (u) => u.name.trim() && Number(u.factor) > 1
  );
  /**
   * True when a pack is marked "Show stock in <unit>" and therefore owns the
   * opening-stock field on its own row. Mirrors the same condition inside
   * UnitsEditor so exactly one of the two places renders that input.
   */
  const packHoldsOpening = units.some(
    (u) => u.is_stock_unit && u.name.trim() && Number(u.factor) > 1
  );

  const draftIssues = productIssues({
    base_price: basePrice,
    cost_price: costPrice,
    category_id: categoryId,
    track_inventory: trackInventory,
  });

  function restore(match: { id: string; name: string }) {
    restoreProduct.mutate(match.id, {
      onSuccess: () => {
        toast.success("Product restored", {
          description: `${match.name} is back, with its history.`,
        });
        onDone();
      },
      onError: (err) =>
        toast.error("Couldn't restore the product", {
          description: err.message,
        }),
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void save(confirmedDifferent);
  }

  async function save(confirmed: string[]) {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error("Product name is required");
      return;
    }

    const price = parseFloat(basePrice);
    if (isNaN(price) || price < 0) {
      toast.error("Please enter a valid selling price");
      return;
    }

    const cost = costPrice ? parseFloat(costPrice) : 0;
    if (isNaN(cost) || cost < 0) {
      toast.error("Please enter a valid cost price");
      return;
    }

    // Missing details don't block saving (a shop may not know a cost yet),
    // but they are never saved silently: the first Save lists them.
    if (draftIssues.length > 0 && !warned) {
      setWarned(true);
      return;
    }
    const tax = taxRate ? parseFloat(taxRate) / 100 : 0;

    // Validate variants — every drafted row needs a name; sale price can't go
    // negative once the adjustment is applied.
    const cleanedVariants = variants.filter((v) => v.name.trim().length > 0);
    for (const v of cleanedVariants) {
      if (price + v.price_adjustment < 0) {
        toast.error(`Variant "${v.name}" would price below zero`);
        return;
      }
    }

    // Pack sizes — caught here rather than at the DB so the user gets the
    // sentence they were filling in back, not a constraint name.
    const unitError = validateUnitDrafts(units, unit);
    if (unitError) {
      toast.error(unitError);
      return;
    }

    // Persist exactly the chosen representation: shape mode keeps color +
    // shape and clears the image; image mode keeps the URL and clears the
    // colour/shape so the POS knows to render the photo.
    const repPayload: Partial<ProductInsert> =
      representation.mode === "image"
        ? {
          image_url: representation.image_url ?? null,
          display_color: null,
          display_shape: null,
        }
        : {
          image_url: null,
          display_color:
            representation.display_color ?? PRODUCT_COLORS[0],
          display_shape: representation.display_shape ?? "square",
        };

    const input: ProductInsert = {
      name: trimmedName,
      description: description.trim() || undefined,
      base_price: price,
      cost_price: cost,
      tax_rate: tax,
      category_id: categoryId || null,
      unit,
      track_inventory: trackInventory,
      ...repPayload,
    };

    try {
      let savedId: string;
      if (isEditing && product) {
        const saved = await updateProduct.mutateAsync({
          id: product.id,
          ...input,
        });
        savedId = saved.id;
      } else {
        const saved = await createProduct.mutateAsync({
          ...input,
          confirmed_distinct_from: confirmed,
          // Opening stock is typed in whichever unit the user picked but
          // stored — like all stock — in base units.
          initial_quantity:
            Math.max(0, parseFloat(initialQuantity) || 0) * openingFactor,
          reorder_point:
            reorderPoint.trim() === ""
              ? undefined
              : Math.max(0, parseFloat(reorderPoint) || 0) * openingFactor,
        });
        savedId = saved.id;
      }

      // Replace the variant set in a follow-up call. Skip when nothing has
      // changed AND there were no existing variants to clean up.
      if (cleanedVariants.length > 0 || hadExistingVariants) {
        await replaceVariants.mutateAsync({
          productId: savedId,
          drafts: cleanedVariants,
        });
      }

      // Same pattern for pack sizes.
      if (units.length > 0 || hadExistingUnits) {
        await replaceUnits.mutateAsync({ productId: savedId, drafts: units });
      }

      toast.success(isEditing ? "Product updated" : "Product added", {
        description: trimmedName,
      });
      onDone();
    } catch (err) {
      if (err instanceof DuplicateProductError) {
        setDuplicate(err.check);
        return;
      }
      toast.error("Couldn't save the product", {
        description:
          err instanceof Error ? err.message : "Failed to save product",
      });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {isEditing ? "Edit Product" : "Add New Product"}
        </DialogTitle>
        <DialogDescription>
          {isEditing
            ? "Update the product details below"
            : "Fill in the details to add a new product to your catalogue"}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Name */}
        <div className="space-y-1.5">
          <Label htmlFor="productName">
            Product name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="productName"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setDuplicate(null);
              setConfirmedDifferent([]);
            }}
            placeholder="e.g. Coca-Cola 500ml"
            required
            disabled={isPending}
          />
          {/* Existing products with names like this one, as it's typed. Hidden
              once Save has answered: the panel below says the same, louder. */}
          {!isEditing && !duplicate && (
            <ProductNameSuggestions
              query={name}
              pending={isPending}
              onAddStock={(p) => onAddStock(p.id)}
              onRestore={restore}
            />
          )}
        </div>

        {/* Category */}
        <div className="space-y-1.5">
          <Label>
            Category <span className="font-normal text-muted-foreground">(recommended)</span>
          </Label>
          <Select value={categoryId} onValueChange={setCategoryId}>
            <SelectTrigger>
              <SelectValue placeholder="Select a category" />
            </SelectTrigger>
            <SelectContent>
              {categories?.map((cat) => (
                <SelectItem key={cat.id} value={cat.id}>
                  {cat.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Price + Cost + Tax row */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">

          <div className="space-y-1.5">
            {/* The unit belongs IN the label. It used to live in a hint below
                the Unit of Measure select — several fields further down the
                form — so the question "price of what?" was being asked before
                anything on screen had answered it. */}
            <Label htmlFor="productCost">
              Cost Price <span className="text-warning" title="Needed for profit and stock value">*</span>
              <span className="ml-1 font-normal text-muted-foreground">
                (per {formatBaseUnitName(unit).toLowerCase()})
              </span>
            </Label>
            <Input
              id="productCost"
              type="number"
              step="0.01"
              min="0"
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              placeholder="0.00"
              disabled={isPending}
              aria-invalid={warned && !(parseFloat(costPrice) > 0)}
              className={cn(warned && !(parseFloat(costPrice) > 0) && "border-warning")}
            />
            {!(parseFloat(costPrice) > 0) && (
              <p className="text-xs text-muted-foreground">
                Needed to work out profit and stock value.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="productPrice">
              Selling Price <span className="text-destructive">*</span>
              <span className="ml-1 font-normal text-muted-foreground">
                (per {formatBaseUnitName(unit).toLowerCase()})
              </span>
            </Label>
            <Input
              id="productPrice"
              type="number"
              step="0.01"
              min="0"
              value={basePrice}
              onChange={(e) => setBasePrice(e.target.value)}
              placeholder="0.00"
              required
              disabled={isPending}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="productTax">
              Tax Rate (%) <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="productTax"
              type="number"
              step="0.01"
              min="0"
              max="100"
              value={taxRate}
              onChange={(e) => setTaxRate(e.target.value)}
              placeholder="0"
              disabled={isPending}
            />
          </div>
        </div>

        {/* Points at where the OTHER price lives. Only shown once a pack
            exists, so a normal single-unit product keeps the simpler form. */}
        {hasPacks && (
          <p className="-mt-2 text-xs text-muted-foreground">
            These are the prices for one{" "}
            {formatBaseUnitName(unit).toLowerCase()}. Prices for a whole{" "}
            {units.find((u) => u.name.trim())?.name.trim().toLowerCase() ??
              "pack"}{" "}
            are set under Pack sizes below.
          </p>
        )}

        {/* Unit */}
        <div className="space-y-1.5">
          <Label>Unit of Measure</Label>
          <Select value={unit} onValueChange={setUnit}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="each">Each</SelectItem>
              <SelectItem value="piece">Piece</SelectItem>
              <SelectItem value="kg">Kilogram (kg)</SelectItem>
              <SelectItem value="g">Gram (g)</SelectItem>
              <SelectItem value="litre">Litre</SelectItem>
              <SelectItem value="ml">Millilitre (ml)</SelectItem>
              <SelectItem value="packet">Packet</SelectItem>
              <SelectItem value="strip">Strip</SelectItem>
              <SelectItem value="tablet">Tablet</SelectItem>
              <SelectItem value="sachet">Sachet</SelectItem>
              <SelectItem value="bottle">Bottle</SelectItem>
              <SelectItem value="pack">Pack</SelectItem>
              <SelectItem value="box">Box</SelectItem>
              <SelectItem value="dozen">Dozen</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            The smallest unit you sell this in. Selling price above is the
            price for one {formatBaseUnitName(unit).toLowerCase()}.
          </p>
        </div>

        {/* Pack sizes — Box → Packet and friends. Collapsed until needed. */}
        <UnitsEditor
          units={units}
          onChange={(next) => {
            setUnits(next);

            // Keep the opening-stock figure pointing at a unit that still
            // exists — and, when the unit underneath it changes, restate the
            // figure so it still describes the SAME amount of goods.
            //
            // Without this, flipping "Show stock in boxes" would move the
            // input from one part of the form to the other and quietly
            // reinterpret a "20" typed as loose items into 20 boxes. Nothing
            // on screen would look wrong; the stock would just be 5× out.
            //
            // Note this keys off the unit CHANGING, not its factor changing.
            // Correcting a box from 4 to 5 doesn't alter how many boxes are
            // on the shelf, so that must leave the figure alone.
            const nextStockRow = next.find(
              (u) => u.is_stock_unit && u.name.trim() && Number(u.factor) > 1
            );
            const nextCode = nextStockRow
              ? nextStockRow.name.trim()
              : initialQtyUnitCode &&
                next.some((u) => u.name.trim() === initialQtyUnitCode)
                ? initialQtyUnitCode
                : null;

            if (nextCode !== initialQtyUnitCode) {
              const newFactor = nextStockRow
                ? Number(nextStockRow.factor) || 1
                : Number(
                  next.find((u) => u.name.trim() === nextCode)?.factor
                ) || 1;
              const restate = (value: string) => {
                const parsed = parseFloat(value);
                if (!Number.isFinite(parsed)) return value;
                return String(roundQty((parsed * openingFactor) / newFactor));
              };
              setInitialQuantity(restate(initialQuantity));
              setReorderPoint(restate(reorderPoint));
              setInitialQtyUnitCode(nextCode);
            }
          }}
          baseUnit={unit}
          basePrice={parseFloat(basePrice) || 0}
          // Pack rows can drive the Cost/Selling Price fields above as well
          // as read them, so a wholesaler can type "GH₵ 400 a box" and have
          // the per-unit figure worked out rather than doing the division.
          pricing={{
            baseCost: parseFloat(costPrice) || 0,
            onBaseCost: setCostPrice,
            onBasePrice: setBasePrice,
          }}
          // Create mode only — once the product exists, stock moves through
          // Inventory where every change is audited per branch.
          opening={
            trackInventory && !isEditing
              ? {
                quantity: initialQuantity,
                onChange: (quantity, unitName) => {
                  // Figure and unit set together, so the multiplier can
                  // never lag behind the number it applies to.
                  setInitialQuantity(quantity);
                  setInitialQtyUnitCode(unitName);
                },
              }
              : undefined
          }
          disabled={isPending}
        />

        {/* Description */}
        <div className="space-y-1.5">
          <Label htmlFor="productDesc">Description (optional)</Label>
          <Input
            id="productDesc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief product description"
            disabled={isPending}
          />
        </div>

        {/* Track Stock toggle */}
        <div className="flex items-start gap-3 rounded-lg border bg-card p-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
            <Warehouse className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <Label htmlFor="trackStock" className="text-sm font-medium">
              Track stock
            </Label>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Keep an inventory count for this item. Stock decrements on
              each sale and the item shows up in stocktakes, transfers, and
              low-stock alerts. Leave off for services or untracked items.
            </p>
          </div>
          <Switch
            id="trackStock"
            checked={trackInventory}
            onCheckedChange={setTrackInventory}
            disabled={isPending}
          />
        </div>

        {/* Opening stock — create mode only; later changes are audited on
            the Inventory page. */}
        {trackInventory && !isEditing && (
          <div className="space-y-2 rounded-lg border bg-card p-4">
            <Label className="text-sm font-medium">Opening stock</Label>
            <p className="text-xs text-muted-foreground">
              {packHoldsOpening
                ? `You've entered this above, under Pack sizes. Set the low-stock alert here.`
                : hasPacks
                  ? `How much you have on the shelf right now. Count it whichever way is easiest — the figure is converted for you.`
                  : "How much you have on the shelf right now. You can change this any time from Inventory."}
            </p>

            {/*
              The quantity input lives in exactly one place. When a pack is
              marked "Show stock in <unit>", that pack's row owns it and this
              section drops to the reorder threshold alone — two boxes on one
              screen both claiming to hold the opening count is how a shop
              ends up entering it twice.
            */}
            <div
              className={
                packHoldsOpening
                  ? "grid grid-cols-1 gap-3 sm:grid-cols-2"
                  : hasPacks
                    ? "grid grid-cols-1 gap-3 sm:grid-cols-3"
                    : "grid grid-cols-2 gap-3"
              }
            >
              {!packHoldsOpening && hasPacks && (
                <div className="space-y-1.5">
                  <Label>Count in</Label>
                  <Select
                    value={initialQtyUnitCode ?? "__base__"}
                    onValueChange={(v) =>
                      setInitialQtyUnitCode(v === "__base__" ? null : v)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__base__">
                        {pluralise(formatBaseUnitName(unit), 2)}
                      </SelectItem>
                      {units
                        .filter((u) => u.name.trim() && Number(u.factor) > 1)
                        .map((u) => (
                          <SelectItem key={u.name} value={u.name.trim()}>
                            {pluralise(u.name.trim(), 2)}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {!packHoldsOpening && (
                <div className="space-y-1.5">
                  <Label htmlFor="initialQty">
                    How many {pluralise(openingUnitName, 2).toLowerCase()}?
                  </Label>
                  <Input
                    id="initialQty"
                    type="number"
                    min="0"
                    step="any"
                    value={initialQuantity}
                    onChange={(e) => setInitialQuantity(e.target.value)}
                    placeholder="0"
                    disabled={isPending}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="reorderAt">
                  Warn me when stock drops to
                </Label>
                <Input
                  id="reorderAt"
                  type="number"
                  min="0"
                  step="any"
                  value={reorderPoint}
                  onChange={(e) => setReorderPoint(e.target.value)}
                  placeholder="10"
                  disabled={isPending}
                />
                <p className="text-xs text-muted-foreground">
                  In {pluralise(openingUnitName, 2).toLowerCase()}
                  {openingFactor > 1 &&
                    (parseFloat(reorderPoint) || 0) > 0 &&
                    ` — that's ${formatQty(
                      (parseFloat(reorderPoint) || 0) * openingFactor
                    )} ${pluralise(
                      formatBaseUnitName(unit),
                      (parseFloat(reorderPoint) || 0) * openingFactor
                    ).toLowerCase()}`}
                </p>
              </div>
            </div>

            {/* Only for the no-pack-designated path; when a pack owns the
                figure the full sum is already shown under Pack sizes. */}
            {!packHoldsOpening &&
              openingFactor > 1 &&
              (parseFloat(initialQuantity) || 0) > 0 && (
                <p className="text-xs text-muted-foreground">
                  Recorded as{" "}
                  <span className="font-medium text-foreground">
                    {formatQty(
                      (parseFloat(initialQuantity) || 0) * openingFactor
                    )}{" "}
                    {pluralise(
                      formatBaseUnitName(unit),
                      (parseFloat(initialQuantity) || 0) * openingFactor
                    ).toLowerCase()}
                  </span>
                  .
                </p>
              )}
          </div>
        )}

        {/* Variants */}
        <VariantsEditor
          variants={variants}
          onChange={setVariants}
          basePrice={parseFloat(basePrice) || 0}
          disabled={isPending}
        />

        {/* Representation */}
        <RepresentationPicker
          value={representation}
          onChange={setRepresentation}
          productId={product?.id}
          disabled={isPending}
        />

        {warned && draftIssues.length > 0 && (
          <div role="alert" className="space-y-2 rounded-lg border border-warning/40 bg-warning-subtle p-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="h-4 w-4 text-warning" />
              {hasCritical(draftIssues) ? "Some important details are missing" : "A few details are missing"}
            </p>
            <ul className="space-y-1 text-xs">
              {draftIssues.map((i) => (
                <li key={i.key} className="flex gap-2">
                  <span
                    className={cn(
                      "mt-1 h-1.5 w-1.5 shrink-0 rounded-full",
                      i.severity === "critical" ? "bg-warning" : "bg-muted-foreground/50"
                    )}
                  />
                  <span>
                    <span className="font-medium">{i.label}.</span>{" "}
                    <span className="text-muted-foreground">{i.impact}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              Fill them in now, or save anyway and finish later. The product will be flagged until then.
            </p>
          </div>
        )}

        {duplicate && !isEditing && (
          <DuplicateProductPanel
            check={duplicate}
            pending={isPending}
            onAddStock={(m) => onAddStock(m.id)}
            onRestore={restore}
            onConfirmDifferent={() => {
              const ids = duplicate.matches.map((m) => m.id);
              setConfirmedDifferent(ids);
              void save(ids);
            }}
            onChangeName={() => {
              setDuplicate(null);
              const input = document.getElementById("productName") as HTMLInputElement | null;
              input?.focus();
              input?.select();
            }}
          />
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onDone}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            {warned && draftIssues.length > 0
              ? "Save anyway"
              : isEditing
                ? "Save Changes"
                : "Add Product"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Beaker,
  Loader2,
  Package,
  Plus,
  Trash2,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { useRecipes, useProductionBatches } from "@/hooks/use-production";
import { RecipeFormDialog } from "@/components/inventory/recipe-form-dialog";
import { ProduceBatchDialog } from "@/components/inventory/produce-batch-dialog";
import { deleteRecipeAction } from "@/lib/production/actions";
import { toast } from "@/lib/toast";
import { useQueryClient } from "@tanstack/react-query";
import type { RecipeWithProduct } from "@/hooks/use-production";

export function ProductionPageClient() {
  const { data: recipes, isLoading } = useRecipes();
  const { data: batches } = useProductionBatches();
  const queryClient = useQueryClient();
  const [recipeFormOpen, setRecipeFormOpen] = useState(false);
  const [editing, setEditing] = useState<RecipeWithProduct | null>(null);
  const [produceOpen, setProduceOpen] = useState(false);
  const [produceRecipeId, setProduceRecipeId] = useState<string | null>(null);

  function formatDate(date: string) {
    return new Date(date).toLocaleString("en-GH", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Delete recipe for "${name}"? This won't affect existing inventory.`)) return;
    const result = await deleteRecipeAction(id);
    if (!result.ok) {
      toast.error("Couldn't delete the recipe", { description: result.error });
      return;
    }
    toast.success("Recipe deleted", { description: name });
    queryClient.invalidateQueries({ queryKey: ["production"] });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back to stock" asChild>
            <Link href="/inventory">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">Production</h1>
            <p className="text-sm text-muted-foreground">
              Build composite products from ingredient recipes (BOM).
            </p>
          </div>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setEditing(null);
            setRecipeFormOpen(true);
          }}
        >
          <Plus className="mr-2 h-4 w-4" />
          New recipe
        </Button>
      </div>

      <Tabs defaultValue="recipes">
        <TabsList>
          <TabsTrigger value="recipes">Recipes</TabsTrigger>
          <TabsTrigger value="history">Batch history</TabsTrigger>
        </TabsList>

        <TabsContent value="recipes" className="mt-4">
          {isLoading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : !recipes || recipes.length === 0 ? (
            <EmptyState
              icon={<Beaker />}
              title="No recipes yet"
              description="Create one to start producing batches."
            />
          ) : (
            <div className="space-y-2">
              {recipes.map((r) => (
                <Card key={r.id} className="transition-colors hover:bg-accent/40">
                  <CardContent className="flex flex-col items-stretch gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-0 sm:p-4">
                    <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                        <Beaker className="h-4 w-4 text-muted-foreground" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="min-w-0 break-words text-sm font-semibold">
                            {r.products?.name ?? "Recipe"}
                          </p>
                          <Badge variant="outline" className="text-[10px]">
                            yield {r.yield_quantity}
                          </Badge>
                          <Badge variant="secondary" className="text-[10px]">
                            {r.ingredient_count} ingredient
                            {r.ingredient_count === 1 ? "" : "s"}
                          </Badge>
                        </div>
                        {r.notes && (
                          <p className="text-xs text-muted-foreground mt-0.5 truncate">
                            {r.notes}
                          </p>
                        )}
                      </div>
                    </div>
                    {/* Phones: actions drop to their own row under the name. */}
                    <div className="flex justify-end gap-1.5 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setProduceRecipeId(r.id);
                          setProduceOpen(true);
                        }}
                      >
                        <Wand2 className="mr-1.5 h-3.5 w-3.5" />
                        Produce
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditing(r);
                          setRecipeFormOpen(true);
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Delete recipe"
                        className="h-9 w-9 text-destructive sm:h-8 sm:w-8"
                        onClick={() =>
                          handleDelete(r.id, r.products?.name ?? "recipe")
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="history" className="mt-4">
          {!batches || batches.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                No batches produced yet.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {batches.map((b) => (
                <Card key={b.id}>
                  <CardContent className="flex items-center gap-3 p-3 sm:gap-4 sm:p-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-success-subtle text-success">
                      <Package className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="break-words text-sm font-semibold">
                        {b.recipes?.products?.name ?? "Recipe"},{" "}
                        {b.output_quantity} {b.recipes?.products?.unit ?? ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {b.batches} batch · {formatDate(b.created_at)}
                        {b.profiles && ` · ${b.profiles.first_name}`}
                        {b.branches && ` · ${b.branches.name}`}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <RecipeFormDialog
        open={recipeFormOpen}
        onOpenChange={(o) => {
          setRecipeFormOpen(o);
          if (!o) setEditing(null);
        }}
        recipe={editing}
      />

      {produceRecipeId && (
        <ProduceBatchDialog
          open={produceOpen}
          onOpenChange={(o) => {
            setProduceOpen(o);
            if (!o) setProduceRecipeId(null);
          }}
          recipeId={produceRecipeId}
        />
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DateRangePicker, getDateRange, type DateRange } from "@/components/reports/date-range-picker";
import { useProductPerformance } from "@/hooks/use-reports";
import { TableShell, TableHead, TableBody, TableEmpty } from "@/components/ui/data-table";
import { Pagination } from "@/components/ui/pagination";
import { TableSearch } from "@/components/ui/table-search";
import { usePagination } from "@/hooks/use-pagination";
import { useTableSearch } from "@/hooks/use-table-search";

const COLUMNS = 6;

export function ProductReportClient() {
  const [range, setRange] = useState<DateRange>(getDateRange(30));
  const { data: products, isLoading } = useProductPerformance(range.from, range.to);

  // Search first, then page: the page count has to describe what the user is
  // looking at, not the unfiltered list behind it. A busy catalogue over 30
  // days runs to thousands of rows; the table used to render every one.
  const search = useTableSearch(products ?? []);
  const paged = usePagination(search.results, 25);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/reports"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold sm:text-2xl">Items sold</h1>
          <p className="text-sm text-muted-foreground">Revenue, profit, and margin per product</p>
        </div>
      </div>

      <DateRangePicker value={range} onChange={setRange} />

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : !products || products.length === 0 ? (
        <Card><CardContent className="py-16 text-center text-sm text-muted-foreground">No product sales in this period</CardContent></Card>
      ) : (
        <>
          {/* Revenue bar chart — top 10 */}
          <Card>
            <CardHeader><CardTitle className="text-base">Revenue by Product (Top 10)</CardTitle></CardHeader>
            <CardContent>
              <div className="h-64 sm:h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={products.slice(0, 10)} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={(v) => `${v.toFixed(0)}`} />
                  <YAxis type="category" dataKey="product_name" tick={{ fontSize: 11 }} width={120} />
                  <Tooltip formatter={(v) => [`GH₵ ${Number(v).toFixed(2)}`, "Revenue"]} />
                  <Bar dataKey="totalRevenue" fill="var(--chart-1)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Product table */}
          <Card>
            <CardHeader className="gap-3">
              <CardTitle className="text-base">All Products</CardTitle>
              <TableSearch
                value={search.query}
                onChange={search.setQuery}
                placeholder="Search products, revenue, margin…"
                resultCount={search.results.length}
                isStale={search.isStale}
              />
            </CardHeader>
            <CardContent className="p-0">
              <TableShell bare minWidth="44rem">
                <TableHead>
                  <tr>
                    <th className="px-4 py-2 font-medium">Product</th>
                    <th className="px-4 py-2 text-right font-medium">Qty Sold</th>
                    <th className="px-4 py-2 text-right font-medium">Revenue</th>
                    <th className="px-4 py-2 text-right font-medium">Cost</th>
                    <th className="px-4 py-2 text-right font-medium">Profit</th>
                    <th className="px-4 py-2 text-right font-medium">Margin</th>
                  </tr>
                </TableHead>
                <TableBody>
                  {paged.pageRows.length === 0 ? (
                    <TableEmpty colSpan={COLUMNS}>
                      {/* An empty table means two different things, and
                          conflating them sends the user looking for a
                          problem that isn't there. */}
                      {search.isSearching
                        ? `No products match “${search.query}”.`
                        : "No products sold in this period."}
                    </TableEmpty>
                  ) : (
                    paged.pageRows.map((p) => (
                      <tr key={p.product_id} className="hover:bg-accent/20">
                        <td className="px-4 py-2 font-medium">{p.product_name}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{p.totalQty}</td>
                        <td className="px-4 py-2 text-right tabular-nums">GH₵ {p.totalRevenue.toFixed(2)}</td>
                        <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">GH₵ {p.costPrice.toFixed(2)}</td>
                        <td className={`px-4 py-2 text-right font-medium tabular-nums ${p.profit >= 0 ? "text-success" : "text-destructive"}`}>
                          GH₵ {p.profit.toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Badge variant={p.margin >= 30 ? "success" : p.margin >= 10 ? "warning" : "destructive"}>
                            {p.margin.toFixed(1)}%
                          </Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </TableBody>
              </TableShell>
              <Pagination
                page={paged.page}
                pageCount={paged.pageCount}
                total={paged.total}
                pageSize={paged.pageSize}
                onPageChange={paged.setPage}
                label="products"
              />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

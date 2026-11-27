import * as React from "react";
import { cn } from "@/lib/utils/cn";
import { Card, CardContent } from "@/components/ui/card";

/**
 * Shell primitives for tabular data.
 *
 * Deliberately not a generic `<DataTable columns={…} />`: nearly every table
 * in this app renders bespoke cells — badges, currency, row action menus,
 * inline editors — and a column-config API would mean rewriting all of them
 * to fit a shape none of them wants. These wrap the markup that already
 * exists instead, so adopting them is a small diff per table and the cells
 * stay exactly as they were.
 *
 * What they standardise is the part that was inconsistent: the scroll
 * container, the minimum width that stops columns collapsing into each
 * other, and what an empty or loading table looks like.
 */

/**
 * Scrollable, card-wrapped container for a `<table>`.
 *
 * `minWidth` is what keeps a table readable rather than merely visible: below
 * it the table scrolls sideways instead of letting the browser crush every
 * column to fit, which is what puts data under the wrong header on a phone.
 */
export function TableShell({
  children,
  minWidth = "48rem",
  className,
  bare = false,
}: {
  children: React.ReactNode;
  /** Width below which the table scrolls instead of compressing. */
  minWidth?: string;
  className?: string;
  /** Skip the Card wrapper, for tables already inside one. */
  bare?: boolean;
}) {
  const scroller = (
    <div className={cn("sp-table-scroll", className)}>
      <table className="w-full text-sm" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );

  if (bare) return scroller;
  return (
    <Card>
      <CardContent className="p-0">{scroller}</CardContent>
    </Card>
  );
}

/** Header row styling shared by every table. */
export function TableHead({ children }: { children: React.ReactNode }) {
  return (
    <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
      {children}
    </thead>
  );
}

export function TableBody({ children }: { children: React.ReactNode }) {
  return <tbody className="divide-y">{children}</tbody>;
}

/**
 * A table with nothing in it.
 *
 * Spans the full width so the message sits under the table rather than in
 * the first column, which is what makes an empty table read as empty instead
 * of as broken.
 */
export function TableEmpty({
  colSpan,
  children = "Nothing to show yet.",
}: {
  colSpan: number;
  children?: React.ReactNode;
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-muted-foreground">
        {children}
      </td>
    </tr>
  );
}

/**
 * Placeholder rows while data loads.
 *
 * Rendered at the table's real row height so the layout does not jump when
 * the data replaces it.
 */
export function TableLoadingRows({
  colSpan,
  rows = 5,
}: {
  colSpan: number;
  rows?: number;
}) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={i} aria-hidden>
          <td colSpan={colSpan} className="px-4 py-2.5">
            <div className="h-4 w-full animate-pulse rounded bg-muted" />
          </td>
        </tr>
      ))}
    </>
  );
}

import type { AdjustmentReason } from "@/types/database";

/**
 * Which stock movements the profit report counts as a loss.
 * ─────────────────────────────────────────────────────────────────────────────
 * report_financial_summary (00092) values every REDUCTION with one of these
 * reasons at cost and takes it off net profit: goods the shop lost.
 *
 * A typing mistake corrected afterwards is not a loss. It is recorded as
 * reason "other" (never counted) with notes starting ENTRY_MISTAKE, so it
 * stays in the history and reads as what it was. No schema change: "other"
 * already exists and the report already ignores it.
 */

export const LOSS_REASONS: ReadonlySet<AdjustmentReason> = new Set<AdjustmentReason>([
  "damage",
  "theft",
  "count_correction",
]);

export const ENTRY_MISTAKE = "Entry mistake";

export function isEntryMistake(m: { reason: string; notes?: string | null }): boolean {
  return m.reason === "other" && (m.notes ?? "").startsWith(ENTRY_MISTAKE);
}

export function isStockLoss(m: { reason: string; quantity_change: number }): boolean {
  return Number(m.quantity_change) < 0 && LOSS_REASONS.has(m.reason as AdjustmentReason);
}

/** Notes for a movement recorded as an entry mistake. */
export function entryMistakeNotes(extra?: string | null): string {
  const more = extra?.trim();
  return more ? `${ENTRY_MISTAKE}: ${more}` : ENTRY_MISTAKE;
}

/**
 * Recording a stock change for an earlier day (a delivery entered the next
 * morning, say).
 *
 * created_at is when it happened and is what reports go by; recorded_at is
 * when it was typed in, set by the database (migration 00099), so a
 * backdated change always shows that it was.
 */

/** How far back the Adjust Stock form lets a change be dated. */
export const MAX_BACKDATE_DAYS = 7;

/** A date as the "YYYY-MM-DD" a date input uses, in the device's time zone. */
export function toDateInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The earliest and latest day the form offers, as date input values. */
export function backdateRange(now = new Date()): { min: string; max: string } {
  const min = new Date(now);
  min.setDate(min.getDate() - MAX_BACKDATE_DAYS);
  return { min: toDateInput(min), max: toDateInput(now) };
}

/**
 * The timestamp to save for a chosen day, or undefined for today (the
 * database stamps it with now). An earlier day keeps the current time of
 * day, so several changes entered late stay in the order they were made.
 * Throws if the day is outside the allowed range.
 */
export function occurredAtFor(day: string, now = new Date()): string | undefined {
  const { min, max } = backdateRange(now);
  if (day === max) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < min || day > max) {
    throw new Error(
      `Pick a date from the last ${MAX_BACKDATE_DAYS} days. Stock can't be recorded for a future date.`
    );
  }
  const [y, m, d] = day.split("-").map(Number);
  const at = new Date(now);
  at.setFullYear(y, m - 1, d);
  return at.toISOString();
}

/**
 * When a change was entered on a later day than the one it is dated, the
 * day it was entered; otherwise null. Rows from before 00099 have no
 * recorded_at and were never backdated.
 */
export function recordedLaterOn(m: {
  created_at: string;
  recorded_at?: string | null;
}): string | null {
  if (!m.recorded_at) return null;
  const happened = toDateInput(new Date(m.created_at));
  const recorded = toDateInput(new Date(m.recorded_at));
  return recorded > happened ? m.recorded_at : null;
}

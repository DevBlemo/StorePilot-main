/** Money and percentage formatting shared by the financial reports. */

export function money(n: number | null | undefined, opts?: { signed?: boolean }): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const abs = Math.abs(n).toLocaleString("en-GH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (n < 0) return `−GH₵ ${abs}`;
  return `${opts?.signed && n > 0 ? "+" : ""}GH₵ ${abs}`;
}

/** Short axis labels: GH₵ 12.4k, GH₵ 1.2M. */
export function compactMoney(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}${abs.toFixed(0)}`;
}

export function pct(ratio: number | null | undefined, digits = 1): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return "–";
  return `${(ratio * 100).toFixed(digits)}%`;
}

/** Relative change between two values, or null when there's no base. */
export function change(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || Math.abs(previous) < 0.005) return null;
  return (current - previous) / Math.abs(previous);
}

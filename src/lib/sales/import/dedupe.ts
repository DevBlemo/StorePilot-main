/**
 * Making an imported sale identifiable, so importing it twice can be refused.
 *
 * `orders.offline_id` has carried a UNIQUE constraint since 00001. It exists
 * so the offline till can replay a queued sale without creating it twice — an
 * import is the same problem wearing a different hat, so it reuses the same
 * mechanism rather than inventing one. Derive the id from the sale's content
 * and the database refuses the second write on its own, whatever the app layer
 * does or fails to do.
 *
 * Kept out of `actions.ts` because that file is `"use server"`: everything it
 * exports crosses the network boundary, which is the wrong shape for a pure
 * function and stops it being unit-tested without a request context.
 */

/**
 * A stable UUID for one imported sale.
 *
 * Namespaced by org and branch, so two tenants whose sheets happen to describe
 * the same sale on the same day cannot collide with each other.
 *
 * Emitted in v5 shape — version and variant bits set — because `offline_id` is
 * a `uuid` column and Postgres rejects anything that isn't a well-formed one.
 */
export async function deterministicOfflineId(
  orgId: string,
  branchId: string,
  dedupeKey: string
): Promise<string> {
  const input = `storepilot:sales-import:${orgId}:${branchId}:${dedupeKey}`;
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input))
  );
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

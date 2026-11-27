/**
 * Capability resolver — public surface.
 *
 * Server-side entry points (resolve, enforce, consume) live in modules
 * tagged with "server-only" — importing them from a client component
 * raises a build error.
 *
 * Client-side hooks live in ./hooks and are tagged "use client".
 *
 * Types and the key registry are isomorphic — safe to import from either.
 */

export * from "./types";
export * from "./keys";

// Re-exports kept narrow so the public surface is stable. New helpers
// should be exported here explicitly rather than via `export *`.
export {
  resolveCapability,
  resolveCapabilities,
  resolveCapabilityForBranch,
  resolveCapabilitiesForBranch,
  isCapabilityAllowed,
  pickResolutionBranch,
} from "./resolver";

export {
  requireCapability,
  assertCapability,
  ensureCapability,
  consumeQuota,
  checkLifetimeQuota,
} from "./enforce";

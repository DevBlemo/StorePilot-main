#!/usr/bin/env node
/**
 * Every value exported from a "use server" file must be an async function.
 * ─────────────────────────────────────────────────────────────────────────────
 * Next enforces this at MODULE EVALUATION — the first time the route is
 * actually requested. That means neither `tsc --noEmit` nor `next build`
 * catches a violation: both report success, and the page then dies with
 *
 *   A "use server" file can only export async functions, found object.
 *
 * which surfaces in production or on a colleague's first page load rather
 * than in CI. It has bitten this repo twice, both times on a const that
 * belonged in a plain module next door.
 *
 * The rule is simple enough to check by reading the file, so this does.
 * Run it wherever the other checks run:  node scripts/check-server-actions.mjs
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SRC = join(ROOT, "src");

/** Exports that are legal in a "use server" module. */
const ALLOWED = [
  /^export\s+async\s+function\s/,
  /^export\s+default\s+async\s+function\b/,
  // Types and interfaces are erased before the rule ever applies.
  /^export\s+type\s/,
  /^export\s+interface\s/,
];

/**
 * Exports that are definitely values and definitely not async functions.
 *
 * Re-export forms (`export { a }`, `export * from`) are deliberately not
 * flagged: they are legal when the things they name are async functions, and
 * deciding that needs to follow the binding. Direct declarations are where
 * the mistake actually happens.
 */
const VIOLATIONS = [
  { pattern: /^export\s+(const|let|var)\s/, what: "a value" },
  { pattern: /^export\s+function\s/, what: "a non-async function" },
  { pattern: /^export\s+default\s+(?!async\s+function\b)/, what: "a default export that isn't an async function" },
  { pattern: /^export\s+class\s/, what: "a class" },
  { pattern: /^export\s+enum\s/, what: "an enum" },
];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

/** True when the file opens with the "use server" directive. */
function isServerModule(source) {
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("//") || line.startsWith("/*") || line.startsWith("*")) {
      continue;
    }
    return /^["']use server["'];?$/.test(line);
  }
  return false;
}

const problems = [];

for (const file of walk(SRC)) {
  const source = readFileSync(file, "utf8");
  if (!isServerModule(source)) continue;

  source.split("\n").forEach((raw, index) => {
    // Top-level only: an `export` nested inside a block is not a module export,
    // and indentation is a good enough proxy without parsing the file.
    if (!raw.startsWith("export")) return;
    if (ALLOWED.some((re) => re.test(raw))) return;

    const hit = VIOLATIONS.find(({ pattern }) => pattern.test(raw));
    if (hit) {
      problems.push({
        file: relative(ROOT, file),
        line: index + 1,
        what: hit.what,
        text: raw.trim().slice(0, 80),
      });
    }
  });
}

if (problems.length === 0) {
  console.log('✓ every "use server" export is an async function');
  process.exit(0);
}

console.error('✗ illegal exports in "use server" files\n');
for (const p of problems) {
  console.error(`  ${p.file}:${p.line}  exports ${p.what}`);
  console.error(`    ${p.text}\n`);
}
console.error(
  "A \"use server\" module may only export async functions. Move constants and\n" +
  "types to a plain module beside it and import them from there.\n"
);
process.exit(1);

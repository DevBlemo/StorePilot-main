#!/usr/bin/env node
/**
 * Add (or remove) a user as a platform admin.
 *
 * Platform admins are the developer + any future ops staff with
 * cross-tenant access to the /admin surface. They are *decoupled*
 * from any tenant role — a customer cannot grant this status, no
 * matter how many "Owner" / "Super Admin" roles they hand out
 * inside their own org.
 *
 * Usage
 * ─────
 *   node scripts/add-platform-admin.mjs <email> [--remove] [--note "..."]
 *
 * Examples
 *   node scripts/add-platform-admin.mjs you@example.com
 *   node scripts/add-platform-admin.mjs jane@example.com --note "ops"
 *   node scripts/add-platform-admin.mjs jane@example.com --remove
 *
 * Environment
 *   NEXT_PUBLIC_SUPABASE_URL       — required
 *   SUPABASE_SERVICE_ROLE_KEY      — required (this script bypasses RLS)
 *
 * Auto-loads .env.local if present so you don't have to export the keys
 * into your shell.
 *
 * Pre-req
 *   The user must already exist in Supabase auth (i.e. signed up to the
 *   app at least once). The script aborts with a clear message if the
 *   email isn't found.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ─── Tiny .env.local loader (keeps the script dep-free) ─────────────────────
function loadEnvLocal() {
  const envPath = path.join(__dirname, "..", ".env.local");
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, "utf8");
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
loadEnvLocal();

// ─── Argv ───────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flags = {
  remove: args.includes("--remove"),
  note: undefined,
};
const noteIdx = args.indexOf("--note");
if (noteIdx >= 0) flags.note = args[noteIdx + 1];

const positional = args.filter(
  (a, i) =>
    !a.startsWith("--") &&
    args[i - 1] !== "--note"
);
const email = positional[0]?.toLowerCase().trim();

if (!email) {
  console.error("usage: node scripts/add-platform-admin.mjs <email> [--remove] [--note \"text\"]");
  process.exit(1);
}

// ─── Env validation ─────────────────────────────────────────────────────────
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl) {
  console.error("✗ NEXT_PUBLIC_SUPABASE_URL is not set (.env.local or shell env).");
  process.exit(1);
}
if (!serviceKey) {
  console.error("✗ SUPABASE_SERVICE_ROLE_KEY is not set. The anon key can't write platform_admins.");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// ─── Main ───────────────────────────────────────────────────────────────────
async function main() {
  // Locate the auth user. We can't query auth.users via supabase-js public
  // client, so use the admin API.
  const { data, error } = await supabase.auth.admin.listUsers({
    perPage: 200,
  });
  if (error) {
    console.error("✗ Failed to list users:", error.message);
    process.exit(1);
  }

  // listUsers paginates. For most launches the first page is enough; if
  // you grow past 200 users, ping by email through additional pages.
  let user = data.users.find(
    (u) => (u.email ?? "").toLowerCase() === email
  );
  if (!user) {
    let page = 2;
    while (data.users.length === 200 && !user) {
      const next = await supabase.auth.admin.listUsers({ page, perPage: 200 });
      if (next.error) break;
      user = next.data.users.find(
        (u) => (u.email ?? "").toLowerCase() === email
      );
      if (next.data.users.length < 200) break;
      page += 1;
    }
  }

  if (!user) {
    console.error(
      `✗ No auth.users row found for ${email}. The user must sign up to the app at least once before being added as a platform admin.`
    );
    process.exit(1);
  }

  if (flags.remove) {
    const { error: delErr } = await supabase
      .from("platform_admins")
      .delete()
      .eq("user_id", user.id);
    if (delErr) {
      console.error("✗ Remove failed:", delErr.message);
      process.exit(1);
    }
    console.log(`✓ Removed ${email} from platform_admins.`);
    return;
  }

  // Idempotent insert: do-nothing if already present.
  const { error: upErr } = await supabase.from("platform_admins").upsert(
    {
      user_id: user.id,
      email: user.email,
      notes: flags.note ?? "added via scripts/add-platform-admin.mjs",
    },
    { onConflict: "user_id", ignoreDuplicates: false }
  );
  if (upErr) {
    console.error("✗ Insert failed:", upErr.message);
    process.exit(1);
  }

  console.log(`✓ ${email} is now a platform admin (user_id=${user.id}).`);
  console.log("  Visit /admin while signed in as that account to confirm.");
}

main().catch((err) => {
  console.error("✗ Unexpected failure:", err);
  process.exit(1);
});

# StorePilot — Comprehensive User Story Document

A complete reference for every user journey, feature, workflow, and interaction in
the StorePilot application. Designed to support UAT, QA test-case creation, training
materials, product documentation, and onboarding.

**Last updated:** 2026-06-14
**Application:** StorePilot — multi-tenant offline-first Point of Sale + back office.
**Audience:** small and medium retail / wholesale / supermarket / pharmacy /
restaurant businesses, primarily in Ghana / Africa.

---

## Table of contents

1. [Concepts and vocabulary](#1-concepts-and-vocabulary)
2. [User roles](#2-user-roles)
3. [Marketing site (public)](#3-marketing-site-public)
4. [Authentication flows](#4-authentication-flows)
5. [Onboarding and first run](#5-onboarding-and-first-run)
6. [Dashboard shell](#6-dashboard-shell)
7. [Overview / home dashboard](#7-overview--home-dashboard)
8. [Products and catalog](#8-products-and-catalog)
9. [Inventory module](#9-inventory-module)
10. [Suppliers and purchase orders](#10-suppliers-and-purchase-orders)
11. [Branch transfers](#11-branch-transfers)
12. [Stock takes](#12-stock-takes)
13. [Production (recipes and batches)](#13-production-recipes-and-batches)
14. [Customers and loyalty](#14-customers-and-loyalty)
15. [POS terminal](#15-pos-terminal)
16. [Orders (receipts, refunds, cancellations)](#16-orders-receipts-refunds-cancellations)
17. [Shifts and cash management](#17-shifts-and-cash-management)
18. [Invoicing (B2B)](#18-invoicing-b2b)
19. [Reports](#19-reports)
20. [Employees and access](#20-employees-and-access)
21. [Time clock](#21-time-clock)
22. [Settings](#22-settings)
23. [Billing and subscriptions (tenant-side)](#23-billing-and-subscriptions-tenant-side)
24. [Profile and account](#24-profile-and-account)
25. [Platform admin (internal)](#25-platform-admin-internal)
26. [Notifications, alerts, and confirmations](#26-notifications-alerts-and-confirmations)
27. [Offline mode](#27-offline-mode)
28. [Webhooks and external integrations](#28-webhooks-and-external-integrations)
29. [Cross-cutting error scenarios](#29-cross-cutting-error-scenarios)
30. [Glossary](#30-glossary)

---

## 1. Concepts and vocabulary

| Term | What it is |
|---|---|
| **Tenant / Organisation** | One business signed up to StorePilot. Owns its branches, staff, products, customers, and data. Tenants are fully isolated from each other via row-level security on `org_id`. |
| **Branch** | A physical location belonging to a tenant. A tenant has at least one ("Main Branch"). Inventory, orders, shifts, customers (optionally), and reports can be scoped per branch. |
| **Profile** | A staff member of a tenant. 1:1 with an `auth.users` login identity (same UUID). Has a role and a primary branch. May be granted access to additional branches via the join table. |
| **Auth user** | The login identity (email + password hash). Lives in Supabase Auth. One per profile. |
| **POS device session** | The currently-active cashier on a physical till device. The Owner or Manager signs the device in via email + password; cashiers punch in/out via 4-digit PIN. |
| **Subscription** | The tenant's plan + billing state. One per org. Has a trial period and a renewal cycle. |
| **Plan** | A tier (Basic / Grow / Advanced / Plus). Each tier maps to a set of capability values. |
| **Capability** | A platform-defined feature, limit, or flag — e.g. `branches.count` (quota), `loyalty.program` (boolean), `support.tier` (enum). |
| **Override** | A platform-admin grant on top of plan resolution — e.g. bump a tenant's `branches.count` to 10 without changing their plan. |
| **Platform admin** | Internal StorePilot staff. Manage tenants, plans, capabilities, overrides, audit, and provide support. Separate auth identity from tenant users. |
| **Soft delete** | A tenant marked `deleted_at = now()`. Hidden from the tenant's UI but recoverable for 30 days; then permanently purged. |
| **Hard delete** | Immediate, irreversible removal — used by platform admins for dev cleanup, GDPR erasure, or stuck signups. |

### Tenant vs end-customer terminology

This is the single most common point of confusion:

- **Customers** in your StorePilot back office means the end-shoppers your tenant
  serves at their till (people buying soap, bread, prescriptions, etc.).
- **Tenants / your customers** (lowercase) means the businesses paying you to use
  StorePilot.

Throughout this document, the word "customer" refers to the **end-shoppers** unless
explicitly preceded by "tenant".

---

## 2. User roles

### Tenant-side roles

| Role | Built-in? | POS access | Back-office access | Typical capabilities |
|---|---|---|---|---|
| **Owner** | Yes | ✅ All | ✅ All (incl. billing, manage employees, transfer ownership) | Founder — the only role that can change billing or transfer ownership. Exactly one per tenant. |
| **Administrator** | Yes | ✅ All | ✅ Almost all (no billing transfer) | Day-to-day manager. Can manage employees, features, payment types. |
| **Manager** | Yes | ✅ All | ✅ Limited (manage items / view sales reports / manage employees) | Operations leader for a branch or branches. |
| **Cashier** | Yes | ✅ Accept payments only | ❌ | Pure till operator. Must have a PIN to punch in. |
| **Accountant** | No (custom built-in) | Configurable | Financial reports + invoicing | Often added as a custom role rather than the default set. |
| **Custom roles** | No | Per-permission JSON | Per-permission JSON | Each org can define its own role names with bundled permissions. |

### Platform-side roles

| Role | Where they live | Powers |
|---|---|---|
| **Platform admin (super admin)** | `platform_admins.tier = 'super'` | Full control of tenants, plans, capabilities, overrides, audit, impersonation. MFA required. |
| **Platform admin (standard)** | `platform_admins.tier != 'super'` | Read-only or restricted write access to admin tools, depending on tier. |

---

## 3. Marketing site (public)

The marketing site is accessible to **anyone** (anonymous + signed-in). It lives
under route group `(marketing)` and renders on every hostname.

### 3.1 Landing page (`/`)

**Entry**: typing the root URL, clicking the logo from anywhere, returning from the app.

**What the user sees**
- Hero section with headline and "Start free" + "See demo" CTAs.
- Industries strip ("retail, supermarket, pharmacy, restaurant, wholesale").
- Module grid teaser (POS, Inventory, Loyalty, Invoicing, etc.).
- Analytics showcase (AI insights mock card).
- Pricing teaser with the configured plans pulled from the database.
- Testimonials / customer quotes.
- Footer with links to all marketing pages, legal, and social.

**Actions**
- Click **Start free** → `/register` (no plan preselected).
- Click any pricing card → `/register?plan=<code>&cycle=<monthly|yearly>`.
- Click **Sign in** in the header → `/login`.
- Click a navigation item → corresponding marketing page.

**Success scenario**: Visitor lands on `/`, browses, clicks Start free, lands at `/register`.

**Error scenarios**: If the `plans` table is unreachable, the pricing teaser shows
its empty state ("Capability matrix coming soon"). The landing page itself still
loads.

### 3.2 Other marketing pages

| Page | Purpose |
|---|---|
| `/features` | Long-form feature tour grouped by module. |
| `/pricing` | Full plan comparison matrix. Reads `plans` + `plan_capabilities` from DB. Includes monthly/yearly toggle. |
| `/industries` and `/industries/[slug]` | Industry-tailored copy and screenshots for retail, supermarket, pharmacy, restaurant, wholesale. |
| `/modules` | Module-by-module deep dives. |
| `/about`, `/case-studies`, `/blog`, `/careers`, `/changelog` | Brand / content surfaces. |
| `/docs`, `/docs/api`, `/help`, `/faq` | Documentation. |
| `/contact` | Contact form. Submits a `contact_requests` row server-side. |
| `/demo` | Demo request / scheduling page. |
| `/get-started` | Step-by-step onboarding tour for prospective customers. |
| `/legal`, `/legal/dpa`, `/privacy`, `/terms`, `/security`, `/status` | Legal and ops disclosures. |
| `/resources`, `/integrations` | Supporting content. |

### 3.3 Marketing page validation rules

- Contact form: name, email, and message all required. Email regex-validated.
- Pricing page: filters out `is_public = false` plans server-side.
- Industry pages: route 404s if `slug` doesn't match a known industry.

### 3.4 Permissions

- Anyone, signed-in or not, can view any marketing page.
- A signed-in user's session header (top right) shows "Open dashboard" instead
  of "Sign in".
- Middleware-level allowlist in `src/lib/supabase/middleware.ts` lists every
  marketing path; any new marketing route must be added there.

---

## 4. Authentication flows

StorePilot uses Supabase Auth for the underlying identity layer, but **signup and
forgot-password are custom 6-digit OTP flows** managed by our own tables
(`signup_email_otps`, `password_reset_otps`) and emailed via Resend.

### 4.1 Sign up — entry point and form

**Entry**: clicking "Start free" / "Create one" / a pricing card CTA. Direct URL:
`/register`. With pricing context: `/register?plan=<code>&cycle=<monthly|yearly>`.

**Form fields**
| Field | Validation |
|---|---|
| Business Name | Required, non-empty after trim. |
| Industry | Required. Must match one of the six options (retail, supermarket, pharmacy, restaurant, wholesale, custom). |
| First Name | Required. |
| Last Name | Required. |
| Email | Required. Standard `email@domain.tld` regex. |
| Password | Required. Min 8 chars. |
| Confirm Password | Required. Must match Password. |

Hidden fields (when arriving from pricing): `planCode`, `billingCycle`.

**System responses**

| User action | What happens |
|---|---|
| Submit valid form | Server action `requestSignupOtp` runs: validates, looks up auth user by email, creates an unconfirmed Supabase user via admin API, inserts a `signup_email_otps` row, sends a branded 6-digit OTP email via Resend, sets an HttpOnly `sp_signup_otp_id` cookie, returns `{ok: true}`. Client redirects to `/verify-otp`. |
| Email already exists and was confirmed | Server returns `"An account with this email already exists. Try signing in, or reset your password."` |
| Email already exists but was unconfirmed (previous incomplete attempt) | Server silently updates the existing auth user's password + metadata and issues a fresh OTP — same flow as new signup. |
| Passwords don't match | Form error: "Passwords do not match". |
| Password under 8 chars | Form error: "Password must be at least 8 characters". |
| Missing field | Form error: "All fields are required". |
| Email-rate-limit hit (5+ requests for the same email in the past hour) | Form error: "Too many signup attempts for this email. Wait an hour and try again." |
| Email send fails (e.g. Resend domain unverified) | The OTP row + auth user are rolled back; form error: "We couldn't send the code right now. Try again in a moment." |

**Success scenario**: Form submits → user redirected to `/verify-otp` → branded
email lands within ~10 seconds.

**Error scenarios**:
- Resend domain unverified → first email lands in spam (resolved by completing DNS
  setup; documented in spam-folder hint UI).
- DB migrations not applied → admin API fails; form error.

### 4.2 OTP verification — `/verify-otp`

**Entry**: server-side redirect after submitting signup. Direct visit without the
`sp_signup_otp_id` cookie redirects to `/register`.

**What the user sees**
- "Enter your code" header with subhead "Check your email for a 6-digit verification code".
- Masked email line ("We sent a 6-digit code to ab***@gmail.com. It expires in 10 minutes").
- Hint box: "Don't see it within a minute? **Check your spam folder.**" with the
  sender address (read from `RESEND_FROM_EMAIL`).
- Six single-character input boxes with arrow-key navigation, paste-to-fill,
  autocomplete `one-time-code`.
- "Verify code" button — disabled until all six digits are filled.
- "Didn't get it? Resend code" with a 60-second cooldown timer.
- "Back to sign up" link.

**Actions**

| User action | What happens |
|---|---|
| Type the correct code | Server action `verifySignupOtp` runs: hashes input with `SHA-256(code\|\|row_id)`, compares via `timingSafeEqual`, marks `verified_at`, confirms the auth user via admin API, issues a session via `generateLink` → `verifyOtp`, runs `complete_signup` RPC to provision the tenant, sends the welcome email, marks the OTP `consumed_at`, clears the cookie, server-redirects to `/overview` (or `/checkout/<plan>?cycle=<cycle>` if a plan was preselected). |
| Type a wrong code | OTP row's `attempts` counter increments. 1–4 wrong: form error "That code didn't match. Try again." 5 wrong: row is locked with `consumed_at = now()`; form error "Too many wrong attempts. Request a new code." |
| Code expired (>10 minutes old) | Form error "This code has expired. Request a new one." |
| Click Resend | Calls `resendSignupOtp`: generates new code, updates row (`code_hash`, `expires_at`, increments `resend_count`, resets `attempts`), sends email, returns ok. "New code sent" confirmation appears. Cooldown starts. |
| Click Resend within 60 seconds | Server returns "Please wait Ns before requesting another code." |
| Click Resend after 3 successful resends | Server returns "You've reached the resend limit. Start over from the beginning." |
| Cookie expires / corrupted / wrong | Form error "Your session has expired. Start over." |

**Success scenario**: User pastes the 6-digit code → form auto-fills all boxes →
clicks Verify → lands on `/overview` (or `/checkout/<plan>`) with a session and a
fully provisioned tenant (org + branch + profile + categories + trial subscription).

**Edge cases**
- User opens two tabs of `/verify-otp` and verifies in tab 1: tab 2's next attempt
  returns "This signup session is closed. Start over."
- User refreshes the page mid-flow: cookie persists, OTP state persists, no loss.

### 4.3 Login — `/login`

**Entry**: clicking "Sign in" anywhere in the marketing site or arriving from a
session-expired redirect.

**What the user sees**
- "Welcome back" header.
- Email + Password fields.
- "Forgot password?" link in the password label row.
- "Sign in" button.
- "Don't have an account? Create one" link to `/register`.
- Green success banner if URL has `?reset=success` (after password recovery).

**Actions**

| User action | What happens |
|---|---|
| Submit valid credentials | Server action `signInAction` calls `signInWithPassword`, refreshes session so JWT carries `tenant_id`, revalidates layout, server-redirects to `/overview`. |
| Wrong password | Form error returned by Supabase ("Invalid login credentials"). |
| Email not confirmed (shouldn't happen after our custom OTP, but possible if a user was created out-of-band) | Form error: same Supabase error. |
| Empty fields | Form error: "Email and password are required". |
| Click "Forgot password?" | Navigate to `/forgot-password`. |
| Click "Create one" | Navigate to `/register`. |

**Authenticated user visiting `/login`**: middleware redirects them to `/overview`.

### 4.4 Forgot password — three-step state machine

#### Step 1: `/forgot-password`

**Entry**: clicking "Forgot password?" from `/login`.

**What the user sees**
- "Forgot password" header.
- Subhead explaining we'll send a 6-digit code if the email matches.
- Email input + "Send code" button.
- "Remembered it? Back to sign in" link.
- Error banner ("That reset code expired") if redirected here with `?error=expired`.

**Actions**

| User action | What happens |
|---|---|
| Submit a real registered email | Server action `requestPasswordResetOtp` generates a 6-digit code, hashes it, stores it, emails via Resend, sets `sp_pwreset_otp_id` cookie, redirects to `/forgot-password/verify`. |
| Submit a nonexistent email | Returns `{ok: true}` after a ~250ms artificial delay (no cookie set). User redirects to `/forgot-password/verify` and will eventually see "Your session has expired. Start over." — this is intentional anti-enumeration. |
| Hit per-email rate limit (5+ requests/hour) | Same generic ok response — no error reveals which emails are rate-limited. |
| Email send fails | Rolls back the OTP row, form error: "We couldn't send the code right now. Try again in a moment." |

#### Step 2: `/forgot-password/verify`

**Entry**: redirected from step 1. Direct visit without cookie redirects to `/forgot-password`.

**What the user sees**
Same 6-box UI as signup OTP, masked email, spam-folder hint with sender address,
"Resend code" with cooldown, "Wrong email? Start over" link.

**Actions**

| User action | What happens |
|---|---|
| Correct code | Marks `verified_at = now()`. Client navigates to `/forgot-password/reset`. |
| Wrong code (1–4 times) | Increment attempts. Form error. |
| Wrong code (5th time) | Row locked. Form error. Request a new code. |
| Expired code | Form error. Request a new code. |
| Resend | Same logic + limits as signup. |

#### Step 3: `/forgot-password/reset`

**Entry**: server-side guard verifies cookie + `verified_at` set + within 10 min
of verification. Otherwise redirects to `/forgot-password` (expired) or
`/forgot-password/verify` (not yet verified).

**What the user sees**
- "Choose a new password" header.
- New password + Confirm new password fields.
- "Update password" button.

**Actions**

| User action | What happens |
|---|---|
| Valid matching passwords (≥8 chars) | Server action `setNewPasswordAction`: updates the auth user's password via admin API, marks OTP `consumed_at`, signs the user out, clears the cookie, server-redirects to `/login?reset=success`. |
| Passwords don't match | Form error. |
| Under 8 chars | Form error. |
| Verification window expired (>10 min since verifying the OTP) | Form error: "Your verification window has expired. Start over." |
| Cookie expired | "Your reset link has expired. Please request a new one." |

**Success scenario**: User lands on `/login` with a green success banner, signs in with the new password.

### 4.5 Logout

**Entry**: clicking "Sign out" in the dashboard user menu (or session expiring).

**System response**
- `signOutAction` runs.
- Best-effort: clears the active cashier on the device's POS session row (so the
  next person to sign in doesn't inherit a stale cashier).
- Calls `supabase.auth.signOut()`.
- Revalidates layout, server-redirects to `/login`.

### 4.6 Set password (forced first-login change)

**Entry**: any signed-in user whose `profiles.must_change_password = true` (true
for newly-invited employees) is redirected to `/set-password` by the layout
guard before they can access any other dashboard page.

**Actions**

| User action | What happens |
|---|---|
| Valid matching new password | `setOwnPasswordAction` updates the password via Supabase, clears `must_change_password`, redirects to `/overview`. |
| Mismatch / under 8 chars | Form error. |
| Skipping via direct URL to other pages | Middleware / layout guard redirects them back to `/set-password`. |

### 4.7 Admin authentication

Platform admins (StorePilot internal staff) use a separate auth surface:

| Route | Purpose |
|---|---|
| `/admin/login` | Email + password login, gated to `platform_admins.user_id`. |
| `/admin/setup-mfa` | First-time TOTP enrolment (Google Authenticator / 1Password). Required before they can access `/admin/*` routes. |
| `/admin/verify-mfa` | Re-verify TOTP if more than 4 hours since last verification. |

Failures route back to the appropriate step in the gate (`/admin/login` if not
authenticated, `/admin/setup-mfa` if no TOTP factor, `/admin/verify-mfa` if stale).

---

## 5. Onboarding and first run

### 5.1 What `complete_signup` provisions

The first time a tenant verifies their OTP, the `complete_signup` RPC creates:
- 1 `organisations` row with their business name, slug, industry, default
  settings (currency GHS, locale en-GH, timezone Africa/Accra).
- 4 `custom_roles` rows (Owner, Administrator, Manager, Cashier) with built-in
  permission bundles.
- 1 `branches` row named "Main Branch".
- 1 `profiles` row for the founder with `role = 'Owner'`.
- N `categories` rows seeded based on industry (e.g., pharmacy gets "Prescription
  Drugs", "OTC", "Vitamins", etc.).
- 1 `subscriptions` row on the Basic plan with `status = 'trialing'`,
  14-day trial window.

### 5.2 Post-signup landing

- If the user came from `/register` (no plan): redirected to `/overview`.
- If the user came via `/register?plan=<code>&cycle=<cycle>`: redirected to
  `/checkout/<code>?cycle=<cycle>`.

### 5.3 First-time dashboard nudges

On `/overview` the user sees a personalised greeting plus quick-action cards if
the org has no products, no employees yet, etc. (subject to specific dashboard
configuration).

---

## 6. Dashboard shell

The dashboard ("back office") lives under route group `(dashboard)`. The
`dashboard/layout.tsx` mounts:

| Element | Role |
|---|---|
| Top bar | Logo + branch switcher + notifications bell + user menu. |
| Sidebar | Module navigation (Overview, POS, Inventory, Customers, Employees, Reports, Invoices, Settings, etc.) — items hidden based on role permissions. |
| Branch switcher | Dropdown showing all branches the current user has access to via `profile_branches`. Selecting one persists in the auth store and scopes inventory/reports/etc. The "All branches" option is available to Owners/Admins/Managers; cashiers are pinned to their assigned branch. |
| Notifications bell | Reads from the notifications system (subscription alerts, low-stock alerts, etc.). |
| User menu | Profile name + role badge + Sign out. |
| Session bootstrap | Eagerly hydrates roles, branches, staff, and categories into the TanStack Query cache on dashboard mount. |

### 6.1 Routing guards

- Unauthenticated user hitting any dashboard page → redirected to `/login`.
- Authenticated user without a `tenant_id` JWT claim (mid-provisioning) → forced
  through `complete_signup` or session refresh.
- `must_change_password = true` → redirected to `/set-password` regardless of
  intended destination.
- POS device session has an active cashier → server-side guards apply that
  cashier's permissions, not the device owner's. (Prevents an Owner-signed-in
  device from giving a punched-in Cashier full access to `/overview`.)

---

## 7. Overview / home dashboard

**Entry**: `/overview` — the default landing for any signed-in dashboard user.

**What's displayed**
- Greeting ("Good morning, {firstName}").
- KPI cards: today's sales, transactions today, average ticket, top-selling
  product. Filterable by branch (uses the header branch switcher).
- Quick-action buttons: New sale, Add product, New customer, Open shift.
- Recent orders table.
- Sales trend chart (configurable: today, this week, this month).
- Low-stock alerts (if any).

**Permissions**
- Cashier role: see only "Today's sales" attributed to them; quick actions limited
  to "New sale".
- Manager / Admin / Owner: see all KPIs; all quick actions.

---

## 8. Products and catalog

### 8.1 Products list — `/products`

**What the user sees**
- Search box (by name or SKU).
- Filter pills: Category, Active/Inactive, Out of stock.
- Sort: Name, Price, Stock, Last updated.
- Table columns: image, name, SKU, category, price, stock-on-hand, branch (when
  in "All branches" mode), status.
- "New Product" button (top right).

**Actions**

| User action | What happens |
|---|---|
| Click "New Product" | Opens product form dialog (or navigates to `/products/new` depending on UI). |
| Click a row | Navigates to `/products/[id]`. |
| Bulk select + Delete | Soft-deletes (sets `is_active = false`). Hard delete is platform-admin only. |
| Search "coca cola" | Filters table by ILIKE on name. |
| Click "Out of stock" filter | Shows only products where `inventory.quantity = 0`. |

**Permissions**: requires `bo_manage_items` capability (Owner, Admin, Manager).

### 8.2 Product detail — `/products/[id]`

**Sections**
- Basic info (name, SKU, barcode, category, image).
- Pricing (cost, sell price, tax rate, currency).
- Inventory tracking (track_inventory toggle, low-stock threshold).
- Variants (size, color, etc.) — managed via separate sub-table.
- Branch-scoped inventory rows.
- Sales history (last N orders containing this product).

**Actions**: Edit each section inline. Save submits to update server action. Cancel
restores the original.

**Validation**: name required, SKU unique per org, price ≥ 0, cost ≥ 0.

### 8.3 Categories — `/products/categories`

**What the user sees**: tree-style list of categories. Seeded on signup; admins
can add, rename, reorder via drag-and-drop, soft-delete.

**Actions**

| User action | What happens |
|---|---|
| Click "New category" | Inline editor. Submit creates a `categories` row scoped to current branch (or to all branches if Owner). |
| Drag a category | Updates `sort_order`. |
| Delete a category | Confirms in a dialog. Reassigns products to "Uncategorised" before delete. |

---

## 9. Inventory module

### 9.1 Inventory list — `/inventory`

**What the user sees**
- Stock-on-hand per (branch, product, variant).
- Search, branch filter, low-stock filter.
- Columns: product, variant, branch, quantity, unit cost, total value, last
  movement.
- "Adjust stock" action per row.

**Actions**

| User action | What happens |
|---|---|
| Adjust stock | Opens a small dialog: new quantity OR delta, reason (Damage, Theft, Recount, Restock, Other), notes. Submits `stock_adjustments` row + updates `inventory.quantity` + writes `audit_logs` via trigger. |
| Click row | Shows the product's full movement history (link to history page). |

### 9.2 Inventory history — `/inventory/history`

A chronological log of every quantity-changing event: sales (-), adjustments
(+/-), transfers (+/-), purchase-order receipts (+), production batches (+),
returns (+). Filterable by branch / product / date range / reason.

### 9.3 Branch-scoped inventory in "All Branches" mode

The header branch switcher can be set to "All branches" — Inventory then groups
by product across branches and shows per-branch totals plus a grand total.

---

## 10. Suppliers and purchase orders

### 10.1 Suppliers — `/inventory/suppliers`

CRUD list of vendor records.
- Columns: name, contact, phone, email, payment terms, outstanding balance.
- Actions: New, Edit, Soft-delete.

### 10.2 Purchase orders — `/inventory/purchase-orders`

List of POs with status badges (Draft, Sent, Received, Cancelled).

### 10.3 Purchase order detail — `/inventory/purchase-orders/[id]`

**Sections**: header (supplier, branch, currency, dates), line items table,
totals, notes.

**Actions**

| User action | What happens |
|---|---|
| Add line | Picks product, qty, unit cost. Recomputes totals. |
| Save draft | Persists PO without changing inventory. |
| Mark Sent | Status → `sent`, sets `sent_at`. |
| Receive (full or partial) | Opens a dialog with each line item's expected vs received qty. On submit: increments `inventory.quantity`, writes `inventory_batches` rows for traceability, writes `stock_adjustments` audit rows, status → `received` (full) or stays `partial` if any line under-received. |
| Cancel | Status → `cancelled`. Cannot be received afterwards. |
| Print | Downloads / opens a print-ready receipt view. |

**Validation**: supplier required, branch required, at least one line, qty > 0.

**Quota enforcement**: `purchase_orders.monthly` quota — blocked if quota exceeded
for the current billing period.

---

## 11. Branch transfers

### 11.1 Transfers list — `/inventory/transfers`

Multi-branch tenants only. Single-branch tenants see an upsell page pointing to
`/inventory/suppliers` instead.

### 11.2 Transfer detail — `/inventory/transfers/[id]`

**Lifecycle**
1. **Created** — source branch, destination branch, line items.
2. **Shipped** — source branch confirms shipment. Source inventory decremented.
3. **Received** — destination branch confirms receipt with actual quantities
   (handle in-transit losses). Destination inventory incremented.

**Permissions**: configurable via `inventory.branch_transfers` capability.

---

## 12. Stock takes

### 12.1 Stock takes list — `/inventory/stock-takes`

List of past + in-progress counting sessions. Status badges: Draft, In Progress,
Submitted, Approved, Cancelled.

### 12.2 Stock take detail — `/inventory/stock-takes/[id]`

**Flow**
1. Manager creates session, picks branch, optionally limits to category.
2. System snapshots expected quantities.
3. Counter walks the floor and enters actual quantities per product.
4. Submit → variance report.
5. Approver reviews variance → Approve adjusts inventory + writes adjustments
   audit rows.

**Permissions**: `inventory.stocktake` capability gate.

---

## 13. Production (recipes and batches)

For restaurants, manufacturers, and supermarkets with prepared foods.

### 13.1 Recipes — `/inventory/production`

CRUD for production recipes (a BOM — bill of materials).
- Each recipe: name, output product, output quantity per batch.
- Each recipe has 1..N ingredients (input product + qty consumed).

### 13.2 Batches

A production run:
- Pick recipe, batch size multiplier, operator.
- Submit → consumes ingredient inventory + creates output inventory + writes
  audit rows.

**Permissions**: `production.bom` capability gate. Disabled on Basic plan.

---

## 14. Customers and loyalty

### 14.1 Customers list — `/customers`

**What the user sees**
- Search by name / phone / email.
- Filter: New (last 30 days), Top spenders, Has loyalty balance.
- Columns: name, phone, email, total spend, loyalty balance, last purchase.
- "New customer" button.

### 14.2 Customer detail — `/customers/[id]`

**Sections**
- Basic info (name, phone, email, address).
- Purchase history (linked to orders).
- Loyalty ledger (earned / redeemed events).
- Credit / debit balance (if `require_customer_for_credit`).
- Notes.

**Actions**
- Edit info.
- Manually adjust loyalty balance (Admin only).
- Add note.

### 14.3 Loyalty configuration — `/settings/loyalty`

Settings for the loyalty program:
- Enable / disable program.
- Earn rate (points per currency unit spent). Default 1.
- Redeem rate (points → currency value).
- Tier definitions (optional).
- Communication preferences (SMS, WhatsApp).

**Test tool**: a "Simulate earn" form to verify settings before going live.

---

## 15. POS terminal

The shop-floor till interface, route group `(pos)/terminal`. Optimised for tablet
+ external receipt printer, designed to work offline.

### 15.1 Entering the POS

**Entry**: clicking "POS" in the sidebar (if the role permits) or navigating
directly to `/terminal`. The device's auth session is the Owner / Manager /
Admin who signed it in.

### 15.2 Cashier punch-in flow

Before the first transaction of the day:
1. The Manager opens the till device.
2. The Cashier walks up. They cannot click "Open shift" until they're the active
   cashier.
3. **"Switch cashier" button** (top right) → prompts for 4-digit PIN.
4. `verifyCashierPinAction` validates the PIN against `verify_employee_pin` RPC
   (scoped to current branch).
5. On success: `set_active_cashier` RPC writes the active cashier ID to
   `pos_device_sessions`. UI updates to show the cashier's name.
6. From that point, all sales, refunds, and shift actions are attributed to this
   cashier; server-side guards apply the cashier's permissions, not the device
   owner's.

**Edge cases**
- PIN doesn't match → generic "Invalid PIN" (never enumerates).
- PIN matches but cashier is `is_active = false` → "Account deactivated. Ask your
  manager."
- Network drop during `set_active_cashier` → the action fails closed; cashier
  isn't marked active. Retry.

### 15.3 Shift open / close

A cashier must open a shift before ringing up sales.

**Open shift**:
- Cashier clicks "Open shift".
- Dialog: opening cash float amount.
- Submit → creates `shifts` row with `opened_at = now()`, `opening_cash`,
  `cashier_id`, `branch_id`.

**Close shift**:
- At end of day, cashier clicks "Close shift".
- Dialog summary: expected_cash (calculated from sales + opening_cash − refunds
  − manual cash movements), counted_cash input, variance.
- Submit → updates `shifts.closed_at`, `closing_cash`, `expected_cash`,
  `variance`. Writes `audit_logs`.

**Quota enforcement**: `tills.count` capability — number of concurrently-open
shifts per plan.

### 15.4 Building a cart

**What the cashier sees**
- Product grid (categorised, search box).
- Barcode scanner input (auto-focused; reads UPC/EAN and adds the product).
- Cart panel on the right with line items.

**Actions**

| Action | What happens |
|---|---|
| Click a product tile | Adds 1 to cart. Repeating clicks adds quantity. |
| Scan a barcode | Same as clicking. |
| Click a line item's qty | Inline editor — increment/decrement. |
| Apply discount (line or cart) | If role has `apply_discounts`, allows percent or amount discount. If `cashier_max_discount_percent` is set in org settings, exceeding that requires manager-PIN approval. |
| Apply tax override | If role has `change_taxes` capability. |
| Attach customer | Search + select. Customer's loyalty balance shown. |
| Add notes per line | Free-form text. |

### 15.5 Checkout

**Trigger**: click "Pay" with at least one line item.

**Payment dialog**
- Lists enabled payment methods (Cash, Card, Mobile Money, Bank Transfer, etc.) —
  configurable in `/settings`.
- Split-payment supported: e.g. ₵50 cash + ₵100 card on a ₵150 sale.
- For each method: enter amount.
- "Tender" button enabled when the total tender ≥ cart total.

**Server response**
- `processCheckout` server action runs:
  1. Validates stock levels (rejects if any line would go negative for products
     with `track_inventory = true`).
  2. Inserts `orders` row.
  3. Inserts `order_items` rows.
  4. Inserts `payments` rows.
  5. Decrements `inventory.quantity` per line and writes `stock_adjustments` audit
     rows.
  6. Updates the attached customer's `loyalty_points` + writes a `loyalty_ledger`
     row (if loyalty is enabled and points earned).
  7. Backfills the order_id on any previously-debited redemption row.
  8. If customer has email on file: queues an order-receipt email via Resend
     (non-blocking).
- Returns `{ok: true, order_id}`.

**UI response**
- Success animation, receipt preview, "Print receipt" + "Email receipt" + "New
  sale" buttons.

**Error scenarios**
- Insufficient stock: error message, sale not committed.
- Customer email send fails: order is still completed; failure logged
  server-side, no user-visible error.
- Network drop: offline queue saves the order locally (see §27).

### 15.6 Cart-level actions

- **Hold cart** — saves the cart for later retrieval (does not commit).
- **Recall cart** — list of held carts, pick one to resume.
- **Void cart** — clear without saving.
- **Recent orders** — quick-view list to print a duplicate receipt or refund.

### 15.7 PIN-protected actions

Some actions require a separate PIN check even if the cashier is punched in:
- Refunds (if `refund_requires_manager_pin = true`).
- Cash drops / pickups.
- Cancelling a completed order.

These prompt for a Manager PIN; on miss, action is denied.

---

## 16. Orders (receipts, refunds, cancellations)

### 16.1 Orders list — `/orders`

**What the user sees**
- Filter by date range, branch, cashier, customer, status, payment method.
- Columns: order ref, cashier, customer, total, status, payment method, time.
- Click a row → `/orders/[id]`.

### 16.2 Order detail — `/orders/[id]`

**Sections**: header (ref, cashier, branch, customer), line items table, payment
breakdown, refunded amount (if any), audit timeline.

**Actions**

| Action | Permission | What happens |
|---|---|---|
| Print receipt | Anyone with `view_receipts` | Opens the print view. |
| Email receipt | Same | Sends a Resend email to the customer's address if on file. |
| **Refund** | `perform_refunds` (+ Manager PIN if configured) | Opens dialog: pick line items to refund (qty per line), reason, refund method. Submits: writes a negative `payments` row for the refund amount, increments inventory back, writes `stock_adjustments`, decrements loyalty points if earned, sets `orders.status = 'refunded'` (or `partial_refunded`). Tracked in audit log. |
| **Cancel** | `cancel_receipts` (admin-only) | Marks order cancelled, reverses inventory, voids payments. |
| Add note | Anyone with `view_receipts` | Free-form note appended to order. |

**Edge cases**
- Refunding an order whose customer no longer exists: refund proceeds; just no
  loyalty adjustment.
- Refund qty > original qty: rejected by server.
- Order on a closed shift: refund prompts for confirmation and reuses the
  shift's totals; configurable.

---

## 17. Shifts and cash management

### 17.1 Shifts list — `/shifts`

List of all shifts (current + historical), filterable by date and cashier.

### 17.2 Shift detail — `/shifts/[id]`

**Sections**
- Header (cashier, branch, opened_at, closed_at if closed, opening cash).
- Sales summary (count, gross, net, tax, discounts).
- Payment breakdown by method.
- Cash movements (drops + pickups).
- Variance (if closed): expected vs counted.

**Actions on an open shift**
- **Cash drop** (deposit cash into safe): records `cash_movements` row, requires
  manager approval if configured.
- **Cash pickup / change order**: same with opposite sign.
- **Close shift**: see §15.3.

---

## 18. Invoicing (B2B)

### 18.1 Invoices list — `/invoices`

Filterable by status (Draft, Sent, Paid, Overdue, Cancelled), customer, date.

### 18.2 Create invoice — `/invoices/new`

**Form**
- Customer (select existing or create inline).
- Issue date, due date.
- Currency (defaults to org currency).
- Line items: name, description, qty, unit price, discount, tax rate.
- Notes, terms, footer.
- Recurring? (template + interval).

**Actions**
- **Save draft** — persists invoice with `status = 'draft'`. No notification.
- **Send invoice** — same as save + sets `status = 'sent'`, `sent_at = now()`,
  fires a Resend email to the customer's `customer_email`.

### 18.3 Invoice detail — `/invoices/[id]`

**Sections**: header (number, status, dates), customer info, line items, totals,
payments received, audit timeline.

**Actions**

| Action | What happens |
|---|---|
| **Edit** (`/invoices/[id]/edit`) | Re-opens the form (only on Draft status). |
| **Send** | Same as creating a sent invoice: emails customer, updates status. |
| **Record payment** | Dialog: amount, method, reference, paid_at. Submits `record_invoice_payment` RPC which writes `invoice_payments` row + updates `paid_amount`. If paid_amount ≥ total_amount, status → `paid`. |
| **Mark cancelled** | Status → `cancelled` with `cancelled_at`, `cancelled_by`. |
| **Duplicate** | Creates a fresh draft invoice with the same line items. |
| **Convert quotation → invoice** | If the source was a quotation. |
| **Convert order → invoice** | Pulls a completed POS order into a draft invoice for an end-customer that's actually a B2B account. |
| **Download PDF** | Renders an A4 print view. |

**Recurring invoices**
- On the template, set `is_recurring = true` + `recurring_interval` (weekly, monthly, etc.) + `next_run_at`.
- A scheduled job (`generate_recurring_child`) creates child invoices on schedule.

**Overdue tracking**
- A scheduled job (`mark_overdue_invoices`) flips `sent` invoices past their due
  date to `overdue` status and counts toward the org admin's notifications.

**Quota enforcement**: `invoices.monthly` capability.

---

## 19. Reports

Five report views, each with date-range and branch filters:

| Route | Reports |
|---|---|
| `/reports` | Hub overview with KPI tiles + links. |
| `/reports/financial` | Profit & loss, sales tax, gross margin by product. |
| `/reports/inventory-valuation` | Stock value per branch (qty × cost). Snapshotted historical view. |
| `/reports/products` | Top sellers, slow movers, product margin. |
| `/reports/staff` | Sales by cashier, refunds by cashier, hours worked × sales. |
| `/reports/workload` | Hour-of-day heatmap, transactions per minute. |

**Common capabilities**
- Export: CSV, Excel, PDF.
- Schedule: email this report weekly/monthly (uses Resend).
- Save: pin a report config for quick recall.

**Permissions**: `view_sales_reports` capability gate. Cashiers can't access.

---

## 20. Employees and access

### 20.1 Employees list — `/employees`

Columns: name, role, primary branch, additional branches, last login, status.

**Actions**

| Action | What happens |
|---|---|
| **Invite Employee** | Opens dialog (see §20.2). |
| Edit role | Inline select (subject to permission rules — can't demote last Owner). |
| Deactivate | Toggles `is_active`. Cashier loses POS access; web login still works (unless deactivated). |
| Reset PIN | Generates a new 4-digit PIN, shown to admin. |
| Reset password | Sends a recovery email via Resend (`sendPasswordResetEmail`). |

### 20.2 Invite Employee dialog

**Fields**
| Field | Required | Notes |
|---|---|---|
| Full name | ✅ | Split into first + last on submit. |
| Email | ✅ | Will receive the welcome email. |
| Phone | – | Optional. |
| Role | ✅ | Owner is reserved for founders + transfer flow; not assignable here. |
| Primary branch | ✅ | Defaults to admin's current view. |
| Additional branches | – | Multi-select for multi-branch tenants. |
| POS PIN | ✅ if role is Cashier, else optional | 4 digits. Cashiers need it to punch in at the till. |

**Submit**
- `inviteEmployee` server action runs:
  1. Quota gate: checks `staff.active` lifetime quota.
  2. Validates cashier-requires-PIN rule.
  3. Generates a readable temp password (e.g. `7af9c2deAx1!`).
  4. Calls `invite_employee` RPC which creates auth user + profile + branch
     assignments + sets `must_change_password = true` + stores hashed PIN.
  5. Fires a Resend email with the temp password + login link.
- Success: shows credentials dialog (email + masked temp password + Copy +
  "Send Set Password Email").

**Error scenarios**
- Email already exists → server error.
- Quota exceeded → "Your plan allows up to N active staff. Deactivate one or
  upgrade."
- Email send fails → invite still succeeds; admin shares the temp password
  manually.

### 20.3 Employee detail — `/employees/[id]`

Sections: profile info, role + permissions, branch assignments, schedule,
recent sales (if cashier), audit trail.

### 20.4 Roles and permissions — `/employees/access-rights`

Visual editor for custom roles.
- Two columns: POS permissions (left), Back-office permissions (right).
- Toggle each permission. Saves to `custom_roles.permissions` JSON.
- Cannot edit built-in roles (Owner, Admin, Manager, Cashier) — clone to create
  a custom variant.

### 20.5 Transfer ownership (Owner only)

A separate flow accessed from `/settings` or `/employees`. Allows the founder
to hand off the Owner role to another Admin. Requires the new Owner to be on
the team + accept the transfer via a confirmation step.

---

## 21. Time clock — `/employees/time-clock`

**What the user sees**
- Per-employee weekly grid: clock-in / clock-out per day.
- Total hours worked.
- Manual entry button for managers (corrections).

**Actions**

| Action | What happens |
|---|---|
| Employee clicks "Clock in" (via PIN) | Records `time_clock_entries` row with `start_at = now()`. |
| Employee clicks "Clock out" | Sets `end_at = now()`. |
| Manager edits an entry | Adds a corrected row with `manual_by = managerId`. Original kept for audit. |

---

## 22. Settings

The `/settings` index shows tiles linking to sub-sections.

### 22.1 Organisation — `/organisation` (top-level, not under settings)

Display + edit org-level info: name, slug, logo, address, contact info, theme
colors, default currency, locale, timezone, tax label, default tax rate, tax
inclusive pricing, receipt header/footer, invoice prefix.

### 22.2 Branches — `/settings/branches`

CRUD for branches.
- Plan-gated by `branches.count` quota.
- Each branch can override default org settings (e.g. different till-receipt
  footer, different timezone).

### 22.3 Features — `/settings/features`

Per-org feature toggles, plan-gated. Each toggle shows current state + plan
requirement.

### 22.4 Loyalty — `/settings/loyalty`

See §14.3.

### 22.5 Invoice template — `/settings/invoice-template`

WYSIWYG editor for the invoice PDF template — header, logo, footer, color
scheme.

### 22.6 Notifications — `/settings/notifications`

Channel preferences (email, SMS, WhatsApp, push) per event type:
- Low stock alerts.
- Daily sales summary.
- Subscription billing.
- Invoice overdue.
- Cash variance > threshold.

### 22.7 Audit log — `/settings/audit-log`

Read-only feed of every audited mutation on tenant-scoped tables. Filterable by
actor, action verb, entity type, date.

### 22.8 Data export — `/settings/data-export`

GDPR-compliant data dump. One-click export of: orders, customers, products,
employees, audit log.

### 22.9 Billing — `/settings/billing` (see §23)

### 22.10 Appearance — `/settings/appearance`

Theme (light / dark / system), accent color, density.

---

## 23. Billing and subscriptions (tenant-side)

### 23.1 Billing dashboard — `/settings/billing`

**What the user sees**
- Current plan + status badge (Trialing / Active / Past due / Cancelled).
- Trial end date / next renewal date.
- Usage grid: each capability with current usage / limit.
- Branch plans list (each branch's plan if branch_subscriptions overrides exist).
- "Change plan" button.
- "Cancel subscription" button (Owner only).
- Active overrides section (bonus capabilities granted by platform admin).

### 23.2 Change plan flow

- Click "Change plan" → opens `ChangePlanDialog` with the 4 plan cards.
- Pick a plan + cycle (monthly/yearly).
- Confirm → calls `tenant_change_org_plan` RPC.
- Successful change is recorded in `billing_events` and triggers a redirect to
  `/checkout/<plan>?cycle=<cycle>` if upgrading.

### 23.3 Checkout — `/checkout/[planCode]`

**Flow**
1. Select payment provider (Paystack, Flutterwave, Stripe, MTN Mobile Money).
2. Provider's checkout opens in a popup or redirect.
3. On success: provider redirects to `/checkout/[planCode]/verify`.
4. Verify page polls until the payment webhook confirms.
5. On confirm: `tenant_change_org_plan` RPC sets the new plan + status → `active`.
6. Redirect to `/settings/billing`.

### 23.4 Webhook — `/api/webhooks/payments/[provider]`

Receives provider webhooks (Paystack/Flutterwave/Stripe/MTN MoMo). Verifies
signature, updates `payment_attempts.status`, and on success triggers the plan
change.

### 23.5 Subscription lifecycle

| Status | Trigger | UI behaviour |
|---|---|---|
| `trialing` | Set on signup. Lasts `trial_days` (14 by default). | Normal access. Banner: "X days left in your trial." |
| `active` | Successful payment. | Normal access. No banner. |
| `past_due` | Payment failed; in `grace_until` window (configurable). | Normal access. Banner: "Payment failed. Update billing." |
| `paused` | Explicitly paused. | Read-only access. |
| `canceled` | User clicked cancel; access remains until period_end. | Banner: "Subscription ends MMM DD." |
| `expired` | Past grace, fully restricted. | Most features hidden. POS read-only. |

---

## 24. Profile and account — `/profile`

Personal-info editor for the signed-in user (not org-level).

**Sections**
- Name, phone, profile picture.
- Email (separate flow — requires confirmation via OTP).
- Password change.
- Notification preferences (per-user, overriding org-level).
- Active sessions list (with "Sign out everywhere" button).

**Edge cases**
- Email change: triggers an email-confirmation OTP flow similar to signup.
- Password change requires current password (or recent MFA).

---

## 25. Platform admin (internal)

Lives under `/admin/*` — entirely separate from tenant routes.

### 25.1 Admin auth

- `/admin/login` → email + password.
- First-time: `/admin/setup-mfa` (QR + recovery codes).
- Subsequent: `/admin/verify-mfa` if last verification was > 4 hours ago.

### 25.2 Admin layout

Sidebar items:

| Route | Module |
|---|---|
| `/admin` | Overview dashboard |
| `/admin/organisations` | Tenants browser |
| `/admin/users` | Auth users browser |
| `/admin/subscriptions` | Subscriptions browser |
| `/admin/subscriptions/[id]` | Tenant detail (the de-facto org detail page) |
| `/admin/subscriptions/[id]/branches` | Per-branch view |
| `/admin/subscriptions/[id]/customers` | Tenant's customers |
| `/admin/subscriptions/[id]/orders` | Tenant's orders |
| `/admin/subscriptions/[id]/products` | Tenant's products |
| `/admin/subscriptions/[id]/staff` | Tenant's staff |
| `/admin/plans` | Plan editor |
| `/admin/capabilities` | Capability catalog editor |
| `/admin/overrides` | Capability overrides browser |
| `/admin/audit` | Platform audit log |

### 25.3 `/admin` overview

Aggregate KPIs: total tenants, MRR, active subscriptions, signups this week,
trial conversions, failed payments, recent overrides.

### 25.4 `/admin/organisations`

- Search by name / slug.
- Filter pills: Live / All / Soft-deleted, plus industry filter (retail,
  supermarket, etc.).
- Columns: org name, industry, plan, sub status, state (live / inactive /
  soft-deleted), created.
- Clicking a row drills into `/admin/subscriptions/[sub_id]` (the detail surface).
  If an org has no subscription, row is rendered as muted, non-clickable with a
  tooltip explaining.

### 25.5 `/admin/users`

- Search by email / name / org.
- Filter pills: All / Tenant owners / Orphans / Platform admins.
- Columns: user (name + email + UID), organisation, role, confirmed (email), created.
- **Delete** button per row:
  - Disabled with "Protected" label for platform admins.
  - For tenant owners: opens a confirmation dialog with a live **dry-run preview**
    (counts of orgs, profiles, products, customers, orders, payments, invoices,
    shifts, etc. that will cascade-delete). Requires typing the user's email +
    a reason. On confirm: cascade-removes the org and the auth row.
  - For orphan auth users (no profile): same dialog, simpler — just removes the
    auth row.

### 25.6 `/admin/subscriptions/[id]` — tenant detail

The hub for managing a single tenant.

**Sections**
- Header: org name, slug, plan badge, status badge, period dates.
- Owner profile + contact info.
- Quick links: Branches / Staff / Customers / Orders / Products tabs.
- Usage grid: every capability with current usage / limit.
- Change plan dialog.
- Pause / resume subscription.
- **Danger zone**:
  - **Soft-delete organisation** — sets `deleted_at`, pauses billing, deactivates
    profiles. 30-day grace period before purge. Requires typing org name + reason.
  - **Hard delete now** — irreversible cascade. Same dialog with dry-run preview
    showing every table count. Cascade-deletes the entire tenant + cleans up
    `auth.users` rows (skipping any platform admins).
  - For already-soft-deleted orgs: shows a "Restore organisation" button +
    countdown to purge.

### 25.7 `/admin/plans`

- List of all plans (Basic / Grow / Advanced / Plus + any custom).
- Per row: code, label, monthly + yearly price (in cents), trial days, currency,
  is_active, is_public.
- Click row → edit dialog: change pricing, description, trial days.
- "New plan" button → create dialog.

### 25.8 `/admin/capabilities`

- Capability catalog browser. Each capability shows:
  - Key (e.g. `branches.count`)
  - Type (boolean / quota / enum)
  - Allowed values (for enum)
  - Default value
  - Category (organisation / billing / pos / inventory / etc.)
- Inline edit + "New capability" button.

### 25.9 Plan matrix editor

Embedded in plan detail or capability detail: a tabular editor for
`plan_capabilities` — for each (plan × capability) cell, set the value. Quotas
accept `-1` for unlimited.

### 25.10 `/admin/overrides`

- List of all `capability_overrides`.
- Filterable by org, capability, status (active / revoked).
- Each row: org, capability, value, reason, granted by, granted at, revoked at.
- Click a row → revoke / edit.
- "Grant override" form: pick org, pick capability, set value, reason.

### 25.11 `/admin/audit`

Read-only feed of every platform-admin action (override grants, plan changes,
org soft-deletes, etc.). Filterable.

### 25.12 Impersonation

From a tenant's detail page, a platform admin can click **Impersonate user** to
launch a support session that logs them into the tenant's dashboard as that
user. The session is tracked in `support_sessions` + `impersonation_sessions`.
Audit log captures every action. Auto-expires after configurable duration.

---

## 26. Notifications, alerts, and confirmations

### 26.1 Notification bell

- Top-right of the dashboard shell.
- Number badge on unread count.
- Drawer lists: subscription events, low stock, invoice overdue, system messages.
- Click a notification → navigates to the relevant page.

### 26.2 Toast / inline messaging conventions

| Pattern | When used |
|---|---|
| Green success banner | After a successful action (saved, sent, deleted). Auto-dismisses in 5s. |
| Red destructive banner | After a server-side validation failure. Stays until dismissed. |
| Yellow warning banner | Trial countdown, payment past-due, low-stock alert. |
| Blue info banner | Onboarding tips, "new feature" announcements. |
| Confirmation dialog | All destructive actions (delete, refund, cancel). |
| Destructive confirm with typed-name gate | Org / user hard delete. Email or org name must be typed exactly. |

### 26.3 Email notifications (via Resend)

| Event | Recipient | Template |
|---|---|---|
| Signup OTP | New user | `signup-otp.tsx` |
| Welcome email (post-signup) | New user | `welcome.tsx` |
| Password-reset OTP | User | `password-reset-otp.tsx` |
| Employee invite | New employee | `employee-invite.tsx` |
| Order receipt | End-customer (if email on file) | `order-receipt.tsx` |
| Invoice sent | Business customer | `invoice.tsx` |

All emails use Resend SDK directly. From-address read from `RESEND_FROM_EMAIL`.

---

## 27. Offline mode

The POS terminal works without internet using IndexedDB (Dexie) + Zustand.

**What happens offline**
- Cart and shifts persist locally.
- Completing a sale stores it in a local queue.
- Inventory deltas are tracked locally.

**Online re-sync**
- When network returns, the offline bridge replays queued orders to the server
  via `processCheckout`.
- On conflict (e.g. another device sold the same item, breaking stock validation):
  flagged for manual resolution.

**Edge cases**
- Long offline periods: cart state may grow large; UI shows a "sync pending"
  badge.
- Switching device while offline: queued orders stick to the original device
  until synced.

---

## 28. Webhooks and external integrations

### 28.1 Payment webhooks

| Provider | Route | Action |
|---|---|---|
| Paystack | `/api/webhooks/payments/paystack` | Validates HMAC, updates `payment_attempts`, triggers plan provisioning on success. |
| Flutterwave | `/api/webhooks/payments/flutterwave` | Same. |
| Stripe | `/api/webhooks/payments/stripe` | Same, plus subscription lifecycle events. |
| MTN MoMo | `/api/webhooks/payments/mtn_momo` | Same. |

Failure modes: signature invalid → 400. Idempotency via `payment_attempts.idempotency_key`.

---

## 29. Cross-cutting error scenarios

### 29.1 Network failure

- POS: enters offline mode, queues actions.
- Dashboard: shows a top banner "Connection lost — some features may be unavailable."

### 29.2 Quota exceeded

- Action button shows a tooltip "Upgrade your plan to do this."
- On submit: server returns 403 with the specific capability key. UI surfaces:
  "Your plan allows up to N {X}. Deactivate one or upgrade."

### 29.3 Permission denied

- Routes the user lacks access to are hidden from the sidebar.
- Direct URL access redirects to `/overview` with a toast.

### 29.4 Session expired

- Server actions return 401 → client signs out, redirects to `/login?expired=1`.

### 29.5 Subscription expired

- Most features hidden. POS read-only.
- Banner: "Renew your subscription to continue selling."
- All write-actions return 403 with the subscription-expired key.

### 29.6 Concurrent edit

- TanStack Query refetches stale data on focus.
- On stale mutation (HTTP 409 if implemented): user is shown "This was updated by
  someone else. Refresh to see the latest."

### 29.7 RLS misconfiguration

- Empty list state with a generic "No items" message — RLS silently returning
  empty rows looks like "no data" to the user. Reported as a config error in the
  platform admin audit.

---

## 30. Glossary

| Term | Definition |
|---|---|
| **BOM** | Bill of materials. A production recipe's ingredient list. |
| **CASCADE** | Database FK behaviour where deleting the referenced row also deletes referring rows. |
| **DKIM** | DomainKeys Identified Mail. Signs outgoing email so receivers can verify. |
| **DMARC** | Email policy that tells receivers what to do with messages that fail SPF/DKIM. |
| **HMAC** | Hash-based message authentication code. Used to sign webhook payloads. |
| **IDP** | Identity provider (Supabase Auth in our case). |
| **JWT** | JSON Web Token. Encodes the authenticated user's identity + claims. |
| **KDS** | Kitchen Display System. Restaurant module showing pending orders to cooks. |
| **MFA / TOTP** | Multi-factor authentication via time-based one-time passwords (Google Authenticator etc.). |
| **MRR** | Monthly recurring revenue. |
| **OTP** | One-time password. Our 6-digit codes for signup / forgot-password. |
| **PKCE** | Proof Key for Code Exchange. Supabase Auth's recommended OAuth flow. |
| **PO** | Purchase order. |
| **POS** | Point of sale. |
| **PWA** | Progressive web app. |
| **RLS** | Row-level security. PostgreSQL feature that filters rows per-user based on policies. |
| **RPC** | Remote procedure call. Our SECURITY DEFINER PostgreSQL functions. |
| **SLA** | Service level agreement. |
| **SPF** | Sender Policy Framework. DNS-published list of authorised mail senders for a domain. |
| **SSR** | Server-side rendering. |
| **UAT** | User acceptance testing. |

---

## Appendix A — Permission matrix (key roles)

| Permission | Owner | Admin | Manager | Cashier | Accountant |
|---|---|---|---|---|---|
| `pos_enabled` | ✅ | ✅ | ✅ | ✅ | – |
| `back_office_enabled` | ✅ | ✅ | ✅ | – | ✅ |
| `accept_payments` | ✅ | ✅ | ✅ | ✅ | – |
| `apply_discounts` | ✅ | ✅ | ✅ | – | – |
| `perform_refunds` | ✅ | ✅ | ✅ | – | – |
| `change_taxes` | ✅ | ✅ | ✅ | – | – |
| `manage_items` | ✅ | ✅ | ✅ | – | – |
| `view_cost` | ✅ | ✅ | ✅ | – | ✅ |
| `change_settings` | ✅ | ✅ | ✅ | – | – |
| `view_sales_reports` | ✅ | ✅ | ✅ | – | ✅ |
| `cancel_receipts` | ✅ | ✅ | – | – | – |
| `bo_manage_items` | ✅ | ✅ | ✅ | – | – |
| `bo_view_cost` | ✅ | ✅ | ✅ | – | ✅ |
| `manage_employees` | ✅ | ✅ | ✅ | – | – |
| `manage_customers` | ✅ | ✅ | – | – | – |
| `manage_features` | ✅ | ✅ | – | – | – |
| `manage_billing` | ✅ | – | – | – | – |
| `manage_payment_types` | ✅ | ✅ | – | – | – |
| `manage_loyalty` | ✅ | ✅ | – | – | – |
| `manage_taxes` | ✅ | ✅ | – | – | – |
| `manage_pos_devices` | ✅ | ✅ | – | – | – |

---

## Appendix B — Test-case starter checklist

A non-exhaustive list of behaviours that should each have at least one test case:

### Auth
- ✅ Signup → OTP → tenant provisioned
- ✅ Signup with existing confirmed email → blocked
- ✅ Signup with existing unconfirmed email → row reused
- ✅ Wrong OTP 5 times → row locked
- ✅ OTP expired (>10 min) → blocked
- ✅ Resend cooldown (60s) enforced
- ✅ Resend limit (3) enforced
- ✅ Forgot password → OTP → reset → sign in with new
- ✅ Forgot password for nonexistent email → silent fake success
- ✅ Login with wrong password → friendly error
- ✅ Logout clears active cashier on device

### POS
- ✅ Cashier punch-in with correct PIN
- ✅ Cashier punch-in with wrong PIN
- ✅ Opening shift creates shifts row
- ✅ Single payment method checkout
- ✅ Split payment (cash + card)
- ✅ Out-of-stock for tracked product blocks sale
- ✅ Out-of-stock for non-tracked product allows sale
- ✅ Loyalty earn on customer-attached sale
- ✅ Loyalty redemption deducts on next sale
- ✅ Refund full order, partial, denied without permission

### Inventory
- ✅ New product
- ✅ Stock adjust with reason
- ✅ Receive PO updates inventory + writes audit
- ✅ Transfer ships → receives → arrivable variance
- ✅ Stock take Submit → Approve → adjustments

### Invoicing
- ✅ Draft → Send → email fires
- ✅ Record partial payment → status remains sent
- ✅ Record full payment → status flips to paid
- ✅ Overdue cron flips status
- ✅ Recurring template spawns child on next_run_at

### Billing
- ✅ New tenant has trialing Basic subscription
- ✅ Trial countdown shown on dashboard
- ✅ Change plan triggers checkout
- ✅ Successful payment → plan active
- ✅ Quota exceeded blocks the relevant action

### Admin
- ✅ Platform admin must complete MFA
- ✅ Soft delete org has 30-day grace
- ✅ Hard delete cascades through all tenant tables
- ✅ Hard delete preserves platform admins
- ✅ Override grant changes effective entitlements
- ✅ Audit log captures every admin action

---

**End of document.**

> If a feature, screen, or behaviour exists in the codebase but is missing from
> this document, treat that as a documentation bug and update this file. The
> source of truth for behaviour is the code; the source of truth for
> *expectations of behaviour* is this document.

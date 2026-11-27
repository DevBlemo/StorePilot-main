# StorePilot — Enterprise Point of Sale Platform

A cloud-native, offline-first, multi-tenant Point of Sale platform built for multi-industry deployment across Africa and beyond.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 (App Router) |
| Language | TypeScript 5 |
| Database | Supabase (PostgreSQL 15) |
| Auth | Supabase Auth + JWT + RLS |
| Styling | Tailwind CSS 4 + shadcn/ui-style components |
| State (UI) | Zustand |
| State (Server) | TanStack Query v5 |
| Forms | TanStack Form |
| Tables | TanStack Table v8 |
| Offline DB | Dexie.js (IndexedDB) |
| Charts | Recharts |
| Icons | Lucide React |

## Color Palette

| Role | Hex | Usage |
|------|-----|-------|
| Primary | `#96ca2d` | Buttons, sidebar active state, branding |
| Secondary | `#b5e655` | Hover states, chart colors, dark mode primary |
| Accent | `#bdf271` | Highlights, accent badges, notifications |

## Project Structure

```
src/
├── app/                          # Next.js App Router
│   ├── (auth)/                   # Auth pages (login, register)
│   │   ├── login/page.tsx
│   │   ├── register/page.tsx
│   │   └── layout.tsx            # Split-screen auth layout
│   ├── (dashboard)/              # Authenticated back-office
│   │   ├── overview/page.tsx     # Sales dashboard with metric cards
│   │   ├── products/             # Product catalogue (Phase 1 next)
│   │   ├── inventory/            # Stock management
│   │   ├── customers/            # Customer CRM
│   │   ├── orders/               # Order history
│   │   ├── reports/              # Analytics
│   │   ├── settings/             # Org settings
│   │   └── layout.tsx            # Sidebar + Header layout
│   ├── (pos)/                    # Full-screen POS terminal
│   │   ├── terminal/page.tsx     # Checkout interface
│   │   └── layout.tsx
│   ├── layout.tsx                # Root layout + providers
│   ├── page.tsx                  # Landing page
│   └── globals.css               # Design system (CSS variables)
├── components/
│   ├── ui/                       # shadcn/ui-style base components
│   │   ├── button.tsx
│   │   ├── input.tsx
│   │   ├── card.tsx
│   │   ├── badge.tsx
│   │   ├── dialog.tsx
│   │   ├── dropdown-menu.tsx
│   │   ├── sheet.tsx
│   │   ├── select.tsx
│   │   ├── label.tsx
│   │   ├── separator.tsx
│   │   ├── avatar.tsx
│   │   └── tooltip.tsx
│   ├── auth/                     # Auth form components
│   │   ├── login-form.tsx
│   │   └── register-form.tsx
│   ├── layout/                   # App shell components
│   │   ├── sidebar.tsx           # Collapsible sidebar with nav
│   │   └── header.tsx            # Top bar with branch selector
│   └── providers/
│       └── query-provider.tsx    # TanStack Query provider
├── lib/
│   ├── supabase/                 # Supabase clients
│   │   ├── client.ts             # Browser client
│   │   ├── server.ts             # Server client
│   │   └── middleware.ts         # Auth session refresh
│   ├── offline/
│   │   ├── db.ts                 # Dexie.js IndexedDB schema
│   │   └── sync-engine.ts        # Offline sync queue processor
│   └── utils/
│       └── cn.ts                 # Tailwind class merge utility
├── stores/
│   ├── auth-store.ts             # Zustand auth state
│   └── cart-store.ts             # Zustand POS cart state
├── types/
│   ├── database.ts               # All DB entity TypeScript types
│   └── index.ts
├── constants/
│   └── defaults.ts               # Industry defaults, plan limits
└── middleware.ts                 # Next.js auth middleware
```

## Implementation Progress

### Phase 1 — Foundation (In Progress)

#### Batch 1: UI Foundation + Database Schema (CURRENT)

| Step | Status | Description |
|------|--------|-------------|
| Design System | Done | globals.css with full color palette, CSS variables, Tailwind 4 theme |
| UI Components | Done | 12 shadcn/ui-style components (Button, Card, Dialog, Sheet, etc.) |
| Dashboard Layout | Done | Collapsible sidebar, header with sync indicator + user menu |
| Auth Layout | Done | Split-screen layout, login form, register form with industry selector |
| POS Terminal | Done | Full checkout shell: search, categories, product grid, cart, payment |
| Landing Page | Done | Branded landing with feature grid |
| Database Migration | Done | 19 tables, RLS policies, indexes, JWT hook, full-text search |

#### Batch 2A: Auth + Onboarding (DONE)

| Step | Status | Description |
|------|--------|-------------|
| Type alignment | Done | TypeScript types match SQL schema exactly |
| Sign-in action | Done | Email/password via Supabase Auth |
| Sign-up + OTP flow | Done | signUp → email OTP via Resend SMTP → verifyOtp → complete_signup RPC → refreshSession |
| Onboarding RPC | Done | `complete_signup()` provisions org + branch + profile atomically (SECURITY DEFINER) |
| Sign-out action | Done | Clears session, redirects to /login |
| AuthProvider | Done | Hydrates Zustand store from server-fetched session (one round trip) |
| Header user menu | Done | Real user data, sign-out wired |
| Incomplete profile guard | Done | Layout signs out users with no profile to prevent middleware loop |

#### Batch 2B: Products (NEXT)

| Step | Status | Description |
|------|--------|-------------|
| Product service layer | Pending | TanStack Query hooks for CRUD |
| Categories CRUD | Pending | Hierarchical category management |
| Products list page | Pending | TanStack Table with search, filter, pagination |
| Product create/edit | Pending | Modal form with TanStack Form + Zod |
| Inventory tracking | Pending | Stock levels per branch, adjustments |

#### Batch 2C: POS Checkout (PLANNED)

| Step | Status | Description |
|------|--------|-------------|
| POS product loader | Pending | Wire terminal to real product data |
| Cart → order persistence | Pending | Submit cart as order to Supabase |
| Cash payment flow | Pending | Complete checkout, receipt preview |
| Basic sales report | Pending | Daily summary, EOD reconciliation |

### Phase 2 — Growth (Planned)
- Batch/expiry tracking, loyalty, promotions, Purchase Order management, invoicing, restaurant module, WhatsApp/SMS

### Phase 3 — Intelligence (Planned)
- AI forecasting, accounting GL, online store sync, enterprise SSO, mobile app

## Getting Started

### Prerequisites
- Node.js 18+
- A Supabase project (free tier works for development)

### Setup

```bash
# Install dependencies
npm install

# Copy environment template
cp .env.local.example .env.local

# Edit .env.local with your Supabase credentials:
# NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
# NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key

# Start development server
npm run dev
```

### Supabase Database Setup

1. Go to your Supabase project dashboard
2. Navigate to **SQL Editor**
3. Copy the contents of `supabase/migrations/00001_foundation.sql`
4. Run the SQL — this creates all 19 tables, RLS policies, indexes, and functions
5. Go to **Authentication > Hooks** and configure the custom access token hook to use `public.custom_access_token_hook`

See [Supabase Setup Guide](#supabase-setup-guide) below for detailed steps.

## Supabase Setup Guide

### Step 1: Run the Foundation Migration

The file `supabase/migrations/00001_foundation.sql` creates:

**19 Tables:**
- `organisations` — tenant root (business)
- `branches` — physical locations
- `profiles` — user profiles (extends auth.users)
- `categories` — product categories (hierarchical)
- `products` — product catalogue with full-text search
- `product_variants` — size/color/flavor variants
- `inventory` — stock levels per branch per product
- `inventory_batches` — batch/expiry tracking
- `stock_adjustments` — audit trail for stock changes
- `customers` — CRM with loyalty and credit
- `orders` — sales transactions
- `order_items` — line items per order
- `payments` — payment records (multi-method per order)
- `suppliers` — vendor directory
- `purchase_orders` + `purchase_order_items` — Purchase Order management
- `promotions` — discounts and campaigns
- `audit_logs` — immutable financial audit trail
- `shifts` — cashier shift management

**Security:**
- RLS enabled on all 19 tables
- Tenant isolation via `org_id` + JWT claims
- Helper functions: `get_tenant_id()`, `get_user_role()`

**Performance:**
- 30+ targeted indexes on foreign keys and frequent filters
- Partial indexes for pending sync and active promotions
- Full-text search vector on products (name + SKU + barcode)

**Automation:**
- `updated_at` trigger on all mutable tables
- Custom JWT hook adds `tenant_id` and `role` to access tokens

### Step 2: Configure Auth Hook

1. In Supabase Dashboard, go to **Authentication > Hooks**
2. Enable **Custom Access Token Hook**
3. Select the function `public.custom_access_token_hook`
4. Save

This ensures every JWT issued contains `tenant_id` and `role` claims, which RLS policies use for data isolation.

### Step 3: Run the Signup RPC Migration

Run the contents of `supabase/migrations/00002_signup_rpc.sql` in the SQL Editor. This creates the `complete_signup()` function that provisions a new tenant atomically (org + branch + profile) when a user signs up.

### Step 4: Run the Auth Hook Permissions Migration

Run the contents of `supabase/migrations/00003_auth_hook_permissions.sql` in the SQL Editor. This grants `supabase_auth_admin` (the role Supabase Auth uses internally) the permissions needed to execute the JWT hook and read the `profiles` table. **Without this, JWT issuance will fail with "Error running hook URI" after sign-in.**

### Step 5: Run the JWT Helpers Fix Migration

Run the contents of `supabase/migrations/00004_fix_jwt_helpers.sql` in the SQL Editor. This corrects the `get_tenant_id()` and `get_user_role()` helper functions to read the JWT claims from the right path. **Without this, RLS policies will silently return 0 rows for every query, and the dashboard will redirect-loop between /login and /overview.**

### Step 6: Configure Resend SMTP for Email OTP

StorePilot uses **email OTP** for sign-up verification (sign-in is password-only). OTP delivery uses **Resend** as the SMTP provider.

#### A. Set up Resend
1. Create an account at [resend.com](https://resend.com)
2. Verify a sending domain (or use the Resend test domain for development)
3. Create an API key — copy it

#### B. Configure Supabase SMTP
In Supabase Dashboard → **Project Settings** → **Authentication** → **SMTP Settings**:

| Field | Value |
|-------|-------|
| Enable Custom SMTP | ON |
| Sender email | `noreply@yourdomain.com` (must be verified in Resend) |
| Sender name | `StorePilot` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | *(your Resend API key)* |
| Minimum interval between emails | `60` seconds (or your preference) |

Save.

#### C. Customize the OTP Email Template
In Supabase Dashboard → **Authentication** → **Email Templates** → **Confirm signup**:

Replace the message body with:
```html
<h2>Confirm your StorePilot account</h2>
<p>Hi there,</p>
<p>Your verification code is:</p>
<h1 style="font-size:32px;letter-spacing:8px;color:#96ca2d;font-family:monospace;">{{ .Token }}</h1>
<p>Enter this code on the verification page to complete your sign-up.</p>
<p>This code expires in 1 hour. If you didn't request this, you can safely ignore this email.</p>
<p>— The StorePilot team</p>
```

The `{{ .Token }}` variable is what makes Supabase send a 6-digit code instead of a magic link URL.

#### D. Enable Email Confirmation
In Supabase Dashboard → **Authentication** → **Sign In / Providers** → **Email**:
- Toggle **Confirm email** to **ON**

This is what triggers the OTP email on sign-up.

### Step 7: Verify

Run a quick check in the SQL Editor:
```sql
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;
```

You should see all 19 tables listed.

## Architecture Decisions

| Decision | Rationale |
|----------|-----------|
| Modular Monolith | Faster time-to-market; extract to Edge Functions as needed |
| Supabase BaaS | Eliminates 80% backend boilerplate; RLS for security |
| Offline-First (Dexie.js) | POS must never be blocked by connectivity |
| Tailwind 4 + CSS variables | shadcn/ui pattern with full theme customization |
| Zustand (UI) + TanStack Query (server) | Clean separation of ephemeral and server state |
| Multi-tenant via RLS | Zero-trust: database enforces isolation, not app code |

## Multi-Tenant Design

Every business onboarded gets:
- Its own `organisation` record with plan, industry, and feature flags
- Data isolation at the database level (RLS — not application-level filtering)
- Configurable settings (currency, tax, receipt templates, theme)
- Industry-specific features shown/hidden via progressive disclosure
- Independent branches, users, products, and reporting

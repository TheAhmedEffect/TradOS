# TradOS — Database

PostgreSQL schema for TradOS, hosted on Supabase.

## Migrations

| File | Description | Applied |
|---|---|---|
| `migrations/0001_initial_schema.sql` | Initial schema — tables, enums, indexes, RLS, triggers, functions, grants | ✅ |

## Applying the schema

To provision a **new** Supabase project from scratch:

1. Open your Supabase project → **SQL Editor** → **New Query**
2. Paste the entire contents of `migrations/0001_initial_schema.sql`
3. Click **Run**

The file is idempotent — it uses `CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, and exception-guarded `CREATE TYPE` blocks. Re-running it against an existing database is safe and will not drop data.

**Execution order within the file:**

```
0. Extensions          uuid-ossp, pgcrypto, moddatetime
1. Custom enum types   7 types
2. Tables              5 tables
3. Deferred FKs        cross-table references
4. Indexes             19 indexes
5. Row Level Security  15 policies
6. Trigger functions   3 functions, 5 triggers
7. Utility functions   4 RPC functions
8. Grants              anon + authenticated roles
```

## Schema overview

### Tables

| Table | Purpose | Owner column |
|---|---|---|
| `profiles` | Extends `auth.users`. Trading limits, account sizing, prop-firm rules, Stripe billing state | `id` → `auth.users(id)` |
| `trades` | Every trade — instrument, direction, sizing, price levels, execution, P&L | `user_id` |
| `session_states` | Trading session tracking. One `ACTIVE` session enforced per user | `user_id` |
| `risk_evaluations` | Pre-trade risk scores with the feature snapshot that produced them | `user_id` |
| `behavioral_logs` | Detected behavioural pattern events for post-session reporting | `user_id` |

### Enum types

`trade_direction` · `trade_status` · `risk_badge` · `session_status` · `subscription_tier` · `leverage_ratio` · (see file for the 7th)

### Row Level Security

RLS is **enabled on all 5 tables**. Every policy scopes access to the authenticated user:

```sql
USING (auth.uid() = user_id)   -- or auth.uid() = id on profiles
```

15 policies total. No table is readable without an authenticated session, and no user can read another user's rows.

> **Known limitation:** the current model is single-user-per-row. There is no organisation/firm concept, so a firm-level risk manager cannot view their traders. Adding multi-tenancy is tracked as **Phase 2, Step 2.2** and will require a new `organizations` table plus revised RLS across all 5 tables.

### Trigger functions

| Function | Attached to | Purpose |
|---|---|---|
| `handle_updated_at()` | `profiles`, `trades`, `session_states` (BEFORE UPDATE) | Maintains `updated_at` timestamps |
| `handle_new_user()` | `auth.users` (AFTER INSERT) | Auto-creates a `profiles` row on signup |
| `enforce_single_active_session()` | `session_states` (BEFORE INSERT) | Guarantees one `ACTIVE` session per user |

### Utility functions (RPC)

Called from the application layer via `supabase.rpc()`:

| Function | Signature | Returns |
|---|---|---|
| `get_active_session` | `(p_user_id UUID)` | Current active session row |
| `record_risk_response` | `(UUID, BOOLEAN, TEXT)` | Logs the trader's response to a risk flag |
| `end_session` | `(p_session_id UUID)` | Closes session, computes summary |
| `get_trading_stats` | `(p_user_id UUID)` | Aggregate performance metrics |

All four are granted to `authenticated` only.

## Type safety

The TypeScript contract in `src/types/index.ts` mirrors this schema 1:1. **If you change the schema, update the types in the same commit** — they can otherwise drift silently, and the application will fail at runtime rather than compile time.

## Making schema changes

Do not edit `0001_initial_schema.sql`. Create a new numbered migration instead:

```
supabase/migrations/0002_add_organizations.sql
```

Add a row to the migrations table at the top of this file when you do.

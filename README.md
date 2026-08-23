# TradOS

**The pre-trade behavioural layer for proprietary trading firms.**

TradOS flags when a trader is about to repeat a loss-making pattern — revenge trading, overleveraging, breaking their own rules — **before the trade is placed**, not after in a journal.

[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?logo=supabase)](https://supabase.com/)
[![Python](https://img.shields.io/badge/Python-ML%20Engine-3776AB?logo=python)](https://www.python.org/)

---

## The Problem

Proprietary trading firms fund traders and take a share of the profits. Their business only works if funded traders survive — but most don't, and it's rarely because of bad strategy.

Published industry data shows roughly **14% of challenge traders pass**, and around **71% of Phase-1 failures are daily-drawdown breaches** — the signature of revenge trading and overleveraging. Between **40–50% of funded accounts are lost within 90 days**.

Every existing tool in this space — journals, analytics dashboards, post-session coaching — operates *after* the capital is gone. Nothing intervenes in the seconds before the destructive trade is placed.

**TradOS is that intervention layer.**

---

## What It Does

TradOS learns each trader's behavioural fingerprint from their own trade history, then scores every new trade *before execution* against the patterns that have historically preceded their losses.

| For Traders | For Risk Managers |
|---|---|
| Pre-trade risk score with OK / WARNING / CRITICAL badge | Live desk view of every funded trader's behavioural risk |
| Flags the setup — doesn't block it. The trader stays in control | Ranked at-risk traders with the pattern behind each score |
| Session monitor tracking cumulative loss vs daily limits | Identifies pre-breach signals before a challenge fails |
| Post-session behavioural report | Explainable scores — see *why* a trade was flagged |

---

## Proven Results

The behavioural risk model was trained on **282 real trades across 80 trading days** from an anonymised prop firm trader.

```
Mean AUC (5-fold TimeSeriesSplit CV) : 0.692
Winning trades — avg risk score      : 0.057
Losing trades  — avg risk score      : 0.938
Separation gap                       : 0.882
```

### The June 4th Demonstration

The worst day in the dataset: **7 trades, −£12,706.27**, a textbook behavioural spiral of escalating position sizes and shrinking re-entry gaps.

**TradOS scored every single trade above the CRITICAL threshold (0.963) before it was placed.**

| Trade | Time | Symbol | Lots | Actual P&L | TradOS Score | Flag |
|---|---|---|---|---|---|---|
| 1 | 08:38 | GBPUSD | 1.84 | −£750 | 0.980 | 🔴 CRITICAL |
| 2 | 08:47 | XAUUSD | 2.58 | −£2,175 | 0.984 | 🔴 CRITICAL |
| 3 | 09:01 | GBPUSD | 3.32 | −£5,285 | 0.989 | 🔴 CRITICAL |
| 4 | 09:12 | NAS100 | 4.00 | −£190 | 0.975 | 🔴 CRITICAL |
| 5 | 09:17 | EURUSD | 2.73 | −£3,571 | 0.981 | 🔴 CRITICAL |
| 6 | 09:29 | NAS100 | 3.57 | −£362 | 0.974 | 🔴 CRITICAL |
| 7 | 09:54 | NAS100 | 3.78 | −£373 | 0.975 | 🔴 CRITICAL |

---

## Architecture

TradOS runs a **dual-layer engine**: a machine learning risk model plus an LLM coaching layer that translates the score into human guidance.

```
┌─────────────────────────────────────────────────────────────┐
│                      NEXT.JS 15 FRONTEND                     │
│   Terminal UI · Risk Gauge · Session Monitor · AI Coach      │
└──────────────────────────┬──────────────────────────────────┘
                           │
        ┌──────────────────┼──────────────────┐
        │                  │                  │
┌───────▼────────┐ ┌───────▼────────┐ ┌──────▼──────────┐
│   SUPABASE     │ │  ML MICRO-     │ │   OPENAI API    │
│   PostgreSQL   │ │  SERVICE       │ │   GPT-4o        │
│   + Auth + RLS │ │  FastAPI       │ │   + Vision      │
└────────────────┘ └────────────────┘ └─────────────────┘
   5 tables            30-feature          Coaching +
   RLS on all          GBDT model          chart analysis
```

### Layer 1 — ML Risk Engine

A `GradientBoostingClassifier` predicting `P(severe_loss | pre_trade_context)`.

**Feature contract: every feature is computed from data available *before* the trade is placed. No outcome leakage.**

Feature categories:

- **Sizing behaviour** — `lot_vs_avg`, `lot_vs_median`, `size_vs_plan_max`
- **Streak state** — `consecutive_losses`, `consecutive_wins`, `prev_trade_was_loss`
- **Timing** — `minutes_since_last`, `gap_vs_avg`, `intensity_vs_avg`, `avg_hold_ratio`
- **Account health** — `account_daily_loss_pct_of_limit`, `account_max_drawdown_pct_of_limit`, `drawdown_from_peak`
- **Market context** — `instrument_volatility_zscore`, `news_window_flag`, `spread_vs_avg`
- **Composite proxies** — `is_revenge_candidate`, `is_tilt_candidate`, `is_fomo_candidate`
- **Cognitive load** — `session_hours`, `late_night_flag`, `is_off_hours`, `is_friday`

Validation uses `GroupKFold` grouped by trader, so the model is never validated on a trader it trained on.

### Layer 2 — LLM Coaching

The ML score feeds a structured prompt generator that names the specific pattern detected and matches tone to severity — a supportive check-in at OK, a firm intervention at CRITICAL. The coach never gives trading advice or predicts market direction; it surfaces behavioural awareness only.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), React, TypeScript (strict) |
| Styling | Tailwind CSS |
| Charts | TradingView Lightweight Charts v5 |
| State | Zustand |
| Database | Supabase (PostgreSQL) with Row Level Security |
| Auth | Supabase Auth + SSR middleware session refresh |
| ML Service | Python, scikit-learn, FastAPI |
| AI | OpenAI GPT-4o + Vision API (Vercel AI SDK) |
| Billing | Stripe (subscriptions + customer portal) |
| Deployment | Vercel (frontend), Railway (ML service) |

---

## Database Schema

Five tables, Row Level Security enabled on every one — users can only ever read their own rows.

| Table | Purpose |
|---|---|
| `profiles` | Extends `auth.users`. Trading limits, account sizing, prop firm rules, Stripe billing state |
| `trades` | Every trade: instrument, direction, sizing, price levels, execution, P&L, risk reference |
| `session_states` | Trading session tracking — one active session enforced per user via trigger |
| `risk_evaluations` | Every pre-trade risk score with the feature snapshot that produced it |
| `behavioral_logs` | Detected pattern events for post-session reporting |

**Custom enums:** `trade_direction`, `trade_status`, `risk_badge`, `session_status`, `subscription_tier`, `leverage_ratio`

**Database functions:**

```sql
handle_new_user()                -- auto-creates profile row on signup
enforce_single_active_session()  -- guarantees one ACTIVE session per user
get_active_session(user_id)      -- fetch current session
record_risk_response(...)        -- log trader's response to a risk flag
end_session(session_id)          -- close session, compute summary
get_trading_stats(user_id)       -- aggregate performance metrics
```

---

## Getting Started

### Prerequisites

- Node.js 20+
- Python 3.11+
- A Supabase project
- An OpenAI API key

### 1. Clone and install

```bash
git clone https://github.com/TheAhmedEffect/TradOS.git
cd TradOS
npm install
```

### 2. Set up the database

Open your Supabase project → **SQL Editor** → **New Query**, paste the contents of `schema.sql`, and run it.

The file executes in order: extensions → enums → tables → indexes → RLS policies → triggers → utility functions → grants.

### 3. Configure environment

```bash
cp .env.local.example .env.local
```

Fill in:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
OPENAI_API_KEY=your_openai_key
STRIPE_SECRET_KEY=your_stripe_key
```

### 4. Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 5. Train the risk model

```bash
cd ml
pip install -r requirements.txt
python global_model.py
```

Outputs `trados_model_v2.pkl`, `config_v2.json`, and `feature_importance_v2.csv`.

---

## Project Structure

```
TradOS/
├── app/                      # Next.js App Router
│   ├── (auth)/               # Login, signup
│   ├── (dashboard)/          # Terminal, journal, insights, settings
│   └── api/                  # Route handlers (coach, risk, stripe)
├── components/
│   ├── ui/                   # shadcn/ui primitives
│   └── trados/               # Risk gauge, session monitor, AI coach
├── lib/
│   └── supabase/
│       ├── client.ts         # Browser (singleton) + server + middleware clients
│       └── queries.ts        # Typed query helpers over Supabase
├── types/
│   └── index.ts              # Strict 1:1 mapping to DB schema + API contracts
├── ml/
│   └── global_model.py       # Dual-layer risk engine (ML + LLM prompt gen)
├── supabase/
│   └── schema.sql            # Full PostgreSQL schema with RLS
└── middleware.ts             # Auth session refresh on every request
```

---

## Accessibility

TradOS is built **accessibility-first for neurodiverse traders** — a design principle drawn directly from the founder's own experience trading with ADHD-pattern cognitive load.

- **Focus mode** — reduced visual noise, one decision surfaced at a time
- **Guided mode** — step-by-step prompts with plain-language explanations
- **Cooldown timers** — enforced pause before submitting after a flagged trade
- **Reduce motion** and **high contrast** toggles
- WCAG-compliant components via Radix primitives

Better for every trader. Essential for some.

---

## Roadmap

- [x] PostgreSQL schema with RLS and triggers
- [x] Typed Supabase client layer (browser / server / middleware)
- [x] Behavioural feature engineering pipeline
- [x] ML risk model trained and validated
- [x] LLM coaching prompt generator
- [x] Terminal UI with live risk gauge
- [ ] Multi-trader Global + Adapter architecture (needs 5+ datasets)
- [ ] MT4/MT5 live socket integration (removes manual CSV export)
- [ ] Firm-level risk manager dashboard
- [ ] Automated nightly model retraining

---

## Status

**Pre-MVP · Active build · Seeking prop firm design partners.**

Built during the European Innovation Academy, London 2026.

---

## Author

**Redhwan Ahmed Zisan** — Founder & CPO
BSc (Hons) Applied Computing and Artificial Intelligence, University of Hertfordshire

[LinkedIn](https://linkedin.com/in/zisan-ahmed-1ba058199) · [GitHub](https://github.com/TheAhmedEffect)

---

## License

Proprietary. All rights reserved.

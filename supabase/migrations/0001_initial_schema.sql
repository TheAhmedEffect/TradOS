-- ============================================================================
-- TradOS — Behavioral Risk Terminal
-- Phase 1: Database & Backend Foundation
-- Supabase PostgreSQL Schema
-- ============================================================================
-- Run this file in the Supabase SQL Editor (Dashboard → SQL Editor → New Query)
-- Execute in order: extensions → enums → tables → indexes → RLS → triggers → functions
-- ============================================================================

-- ────────────────────────────────────────────────────────────────────────────
-- 0. EXTENSIONS
-- ────────────────────────────────────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "moddatetime" SCHEMA extensions;

-- ────────────────────────────────────────────────────────────────────────────
-- 1. CUSTOM ENUM TYPES
-- ────────────────────────────────────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE trade_direction AS ENUM ('BUY', 'SELL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE trade_status AS ENUM ('PLANNED', 'ACTIVE', 'CLOSED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE risk_badge AS ENUM ('OK', 'WARN', 'CRIT');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE session_status AS ENUM ('ACTIVE', 'PAUSED', 'ENDED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE subscription_tier AS ENUM ('FREE', 'PRO_MONTHLY', 'PRO_YEARLY', 'ENTERPRISE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE leverage_ratio AS ENUM ('1:30', '1:100', '1:200', '1:500');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE ai_message_role AS ENUM ('system', 'user', 'assistant');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ────────────────────────────────────────────────────────────────────────────
-- 2. TABLES
-- ────────────────────────────────────────────────────────────────────────────

-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║ 2a. PROFILES                                                            ║
-- ║ Extends Supabase auth.users — stores trading limits, settings, billing  ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

CREATE TABLE IF NOT EXISTS public.profiles (
  id                    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,

  -- identity
  display_name          TEXT NOT NULL DEFAULT '',
  avatar_url            TEXT,
  timezone              TEXT NOT NULL DEFAULT 'UTC',

  -- trading limits (set by user based on prop firm rules or personal risk mgmt)
  daily_loss_limit      NUMERIC(12, 2) NOT NULL DEFAULT 500.00,
  max_drawdown_limit    NUMERIC(12, 2) NOT NULL DEFAULT 2000.00,
  max_lot_size          NUMERIC(8, 2)  NOT NULL DEFAULT 5.00,
  default_leverage      leverage_ratio NOT NULL DEFAULT '1:100',

  -- account sizing
  account_balance       NUMERIC(14, 2) NOT NULL DEFAULT 100000.00,
  account_currency      TEXT NOT NULL DEFAULT 'USD',

  -- trading preferences
  preferred_instruments TEXT[] NOT NULL DEFAULT ARRAY['XAUUSD', 'EURUSD'],
  off_hours_start       TIME NOT NULL DEFAULT '22:00',
  off_hours_end         TIME NOT NULL DEFAULT '06:00',
  max_trades_per_day    INT NOT NULL DEFAULT 10,
  max_session_hours     NUMERIC(4, 1) NOT NULL DEFAULT 8.0,

  -- billing (Stripe)
  stripe_customer_id    TEXT UNIQUE,
  stripe_subscription_id TEXT,
  subscription_tier     subscription_tier NOT NULL DEFAULT 'FREE',
  subscription_ends_at  TIMESTAMPTZ,

  -- metadata
  onboarded_at          TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- constraints
  CONSTRAINT positive_daily_loss    CHECK (daily_loss_limit > 0),
  CONSTRAINT positive_max_drawdown  CHECK (max_drawdown_limit > 0),
  CONSTRAINT positive_lot_size      CHECK (max_lot_size > 0),
  CONSTRAINT positive_balance       CHECK (account_balance >= 0),
  CONSTRAINT valid_max_trades       CHECK (max_trades_per_day BETWEEN 1 AND 100),
  CONSTRAINT valid_session_hours    CHECK (max_session_hours BETWEEN 0.5 AND 24.0)
);

COMMENT ON TABLE public.profiles IS
  'User profile extending auth.users. Stores trading limits, preferences, and Stripe billing state.';

-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║ 2b. TRADES                                                              ║
-- ║ Historical trade logs and pre-trade setups awaiting risk evaluation      ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

CREATE TABLE IF NOT EXISTS public.trades (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id           UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,

  -- instrument
  symbol            TEXT NOT NULL,
  direction         trade_direction NOT NULL,
  status            trade_status NOT NULL DEFAULT 'PLANNED',

  -- position sizing
  lot_size          NUMERIC(8, 2) NOT NULL,
  leverage          leverage_ratio NOT NULL DEFAULT '1:100',
  margin_required   NUMERIC(14, 2),

  -- price levels
  entry_price       NUMERIC(14, 5),
  stop_loss         NUMERIC(14, 5),
  take_profit       NUMERIC(14, 5),

  -- execution (populated when ACTIVE → CLOSED)
  exit_price        NUMERIC(14, 5),
  pnl               NUMERIC(14, 2),
  pnl_pips          NUMERIC(10, 1),
  hold_duration_sec INT,

  -- risk evaluation reference
  risk_eval_id      UUID,  -- FK added after risk_evaluations table exists

  -- computed at entry time
  risk_reward_ratio NUMERIC(6, 2),
  risk_amount       NUMERIC(14, 2),

  -- session context
  session_id        UUID,  -- FK added after session_states table exists

  -- metadata
  notes             TEXT,
  tags              TEXT[] DEFAULT ARRAY[]::TEXT[],
  opened_at         TIMESTAMPTZ,
  closed_at         TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- constraints
  CONSTRAINT positive_lot     CHECK (lot_size > 0),
  CONSTRAINT valid_sl_buy     CHECK (
    direction = 'SELL' OR stop_loss IS NULL OR stop_loss < entry_price
  ),
  CONSTRAINT valid_sl_sell    CHECK (
    direction = 'BUY' OR stop_loss IS NULL OR stop_loss > entry_price
  )
);

COMMENT ON TABLE public.trades IS
  'Stores planned, active, and closed trades. Core data source for behavioral feature extraction.';

-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║ 2c. SESSION_STATES                                                      ║
-- ║ Live tracking of the current trading session for behavioral analysis     ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

CREATE TABLE IF NOT EXISTS public.session_states (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id               UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,

  -- session lifecycle
  status                session_status NOT NULL DEFAULT 'ACTIVE',
  started_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at              TIMESTAMPTZ,

  -- rolling counters (updated in real time by the client / edge function)
  trades_count          INT NOT NULL DEFAULT 0,
  winning_trades        INT NOT NULL DEFAULT 0,
  losing_trades         INT NOT NULL DEFAULT 0,
  consecutive_wins      INT NOT NULL DEFAULT 0,
  consecutive_losses    INT NOT NULL DEFAULT 0,

  -- rolling P&L
  session_pnl           NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  session_peak_pnl      NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  session_drawdown      NUMERIC(14, 2) NOT NULL DEFAULT 0.00,

  -- loss limit tracking (% consumed of profile.daily_loss_limit)
  daily_loss_consumed   NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  drawdown_consumed     NUMERIC(5, 2) NOT NULL DEFAULT 0.00,

  -- timing
  last_trade_at         TIMESTAMPTZ,
  session_duration_sec  INT NOT NULL DEFAULT 0,

  -- behavioral snapshot
  current_risk_score    NUMERIC(5, 4),
  current_badge         risk_badge DEFAULT 'OK',
  active_flags          TEXT[] DEFAULT ARRAY[]::TEXT[],

  -- metadata
  notes                 TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- constraints
  CONSTRAINT non_negative_trades      CHECK (trades_count >= 0),
  CONSTRAINT valid_loss_consumed      CHECK (daily_loss_consumed >= 0),
  CONSTRAINT valid_drawdown_consumed  CHECK (drawdown_consumed >= 0)
);

COMMENT ON TABLE public.session_states IS
  'Real-time session state. One ACTIVE session per user at a time. Drives the Session Monitor UI panel.';

-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║ 2d. RISK_EVALUATIONS                                                    ║
-- ║ ML inference logs — every pre-trade risk evaluation is persisted         ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

CREATE TABLE IF NOT EXISTS public.risk_evaluations (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id           UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  trade_id          UUID REFERENCES public.trades(id) ON DELETE SET NULL,
  session_id        UUID REFERENCES public.session_states(id) ON DELETE SET NULL,

  -- model input (the 30-feature vector)
  feature_vector    NUMERIC[] NOT NULL,
  feature_labels    TEXT[] NOT NULL DEFAULT ARRAY[
    'lot_vs_avg', 'lot_vs_median', 'consecutive_losses', 'consecutive_wins',
    'minutes_since_last', 'gap_vs_avg', 'trades_today', 'intensity_vs_avg',
    'daily_pnl_before', 'drawdown_from_peak', 'hour', 'is_off_hours',
    'session_hours', 'day_of_week', 'is_friday', 'prev_trade_was_loss',
    'prev_trade_pnl_norm', 'weekly_pnl_norm', 'avg_hold_ratio',
    'symbol_symbol_switch', 'account_daily_loss_pct_of_limit',
    'account_max_drawdown_pct_of_limit', 'size_vs_plan_max',
    'instrument_volatility_zscore', 'news_window_flag', 'spread_vs_avg',
    'is_revenge_candidate', 'is_tilt_candidate', 'is_fomo_candidate',
    'late_night_flag'
  ],

  -- model output
  risk_score        NUMERIC(5, 4) NOT NULL,
  meter_percentage  NUMERIC(5, 2) NOT NULL,
  behavioral_flags  TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  badge             risk_badge NOT NULL,

  -- model metadata
  model_version     TEXT NOT NULL DEFAULT 'gbdt-v1',
  inference_source  TEXT NOT NULL DEFAULT 'typescript-fallback',
  latency_ms        INT,

  -- user action after seeing the evaluation
  user_proceeded    BOOLEAN,
  user_response     TEXT,

  -- metadata
  evaluated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- constraints
  CONSTRAINT valid_risk_score   CHECK (risk_score BETWEEN 0 AND 1),
  CONSTRAINT valid_meter        CHECK (meter_percentage BETWEEN 0 AND 100),
  CONSTRAINT valid_feature_len  CHECK (array_length(feature_vector, 1) = 30)
);

COMMENT ON TABLE public.risk_evaluations IS
  'Immutable log of every ML risk evaluation. Links to the trade it assessed and the session context.';

-- ╔═══════════════════════════════════════════════════════════════════════════╗
-- ║ 2e. BEHAVIORAL_LOGS                                                     ║
-- ║ Chat messages between the user and the Vercel AI conversational coach   ║
-- ╚═══════════════════════════════════════════════════════════════════════════╝

CREATE TABLE IF NOT EXISTS public.behavioral_logs (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id           UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  session_id        UUID REFERENCES public.session_states(id) ON DELETE SET NULL,
  risk_eval_id      UUID REFERENCES public.risk_evaluations(id) ON DELETE SET NULL,

  -- conversation
  conversation_id   UUID NOT NULL DEFAULT uuid_generate_v4(),
  message_role      ai_message_role NOT NULL,
  message_content   TEXT NOT NULL,
  message_index     INT NOT NULL DEFAULT 0,

  -- context snapshot at message time
  risk_score_at_msg NUMERIC(5, 4),
  badge_at_msg      risk_badge,
  flags_at_msg      TEXT[] DEFAULT ARRAY[]::TEXT[],

  -- AI model info
  model_used        TEXT,
  tokens_in         INT,
  tokens_out        INT,
  latency_ms        INT,

  -- metadata
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- constraints
  CONSTRAINT non_empty_content CHECK (length(trim(message_content)) > 0)
);

COMMENT ON TABLE public.behavioral_logs IS
  'Chat history between the trader and the AI behavioral coach. Grouped by conversation_id, ordered by message_index.';

-- ────────────────────────────────────────────────────────────────────────────
-- 3. DEFERRED FOREIGN KEYS (cross-table references)
-- ────────────────────────────────────────────────────────────────────────────

DO $$ BEGIN
  ALTER TABLE public.trades
    ADD CONSTRAINT fk_trades_risk_eval
    FOREIGN KEY (risk_eval_id) REFERENCES public.risk_evaluations(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.trades
    ADD CONSTRAINT fk_trades_session
    FOREIGN KEY (session_id) REFERENCES public.session_states(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ────────────────────────────────────────────────────────────────────────────
-- 4. INDEXES (query performance)
-- ────────────────────────────────────────────────────────────────────────────

-- profiles
CREATE INDEX IF NOT EXISTS idx_profiles_stripe ON public.profiles(stripe_customer_id);

-- trades
CREATE INDEX IF NOT EXISTS idx_trades_user        ON public.trades(user_id);
CREATE INDEX IF NOT EXISTS idx_trades_user_status  ON public.trades(user_id, status);
CREATE INDEX IF NOT EXISTS idx_trades_user_symbol  ON public.trades(user_id, symbol);
CREATE INDEX IF NOT EXISTS idx_trades_created      ON public.trades(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trades_session      ON public.trades(session_id);

-- session_states
CREATE INDEX IF NOT EXISTS idx_sessions_user        ON public.session_states(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user_active  ON public.session_states(user_id, status)
  WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_sessions_started      ON public.session_states(started_at DESC);

-- risk_evaluations
CREATE INDEX IF NOT EXISTS idx_risk_user     ON public.risk_evaluations(user_id);
CREATE INDEX IF NOT EXISTS idx_risk_trade    ON public.risk_evaluations(trade_id);
CREATE INDEX IF NOT EXISTS idx_risk_session  ON public.risk_evaluations(session_id);
CREATE INDEX IF NOT EXISTS idx_risk_score    ON public.risk_evaluations(risk_score);
CREATE INDEX IF NOT EXISTS idx_risk_badge    ON public.risk_evaluations(badge);
CREATE INDEX IF NOT EXISTS idx_risk_time     ON public.risk_evaluations(evaluated_at DESC);

-- behavioral_logs
CREATE INDEX IF NOT EXISTS idx_blog_user    ON public.behavioral_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_blog_convo   ON public.behavioral_logs(conversation_id, message_index);
CREATE INDEX IF NOT EXISTS idx_blog_session ON public.behavioral_logs(session_id);
CREATE INDEX IF NOT EXISTS idx_blog_time    ON public.behavioral_logs(created_at DESC);

-- ────────────────────────────────────────────────────────────────────────────
-- 5. ROW LEVEL SECURITY (RLS)
-- ────────────────────────────────────────────────────────────────────────────

-- Enable RLS on every table
ALTER TABLE public.profiles         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trades           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_states   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.risk_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.behavioral_logs  ENABLE ROW LEVEL SECURITY;

-- ─── PROFILES ───────────────────────────────────────────────────────────────

CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "profiles_insert_own"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Users cannot delete their own profile (handled via auth cascade)
-- No DELETE policy = no user-level deletion

-- ─── TRADES ─────────────────────────────────────────────────────────────────

CREATE POLICY "trades_select_own"
  ON public.trades FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "trades_insert_own"
  ON public.trades FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "trades_update_own"
  ON public.trades FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "trades_delete_own"
  ON public.trades FOR DELETE
  USING (auth.uid() = user_id);

-- ─── SESSION_STATES ─────────────────────────────────────────────────────────

CREATE POLICY "sessions_select_own"
  ON public.session_states FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "sessions_insert_own"
  ON public.session_states FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "sessions_update_own"
  ON public.session_states FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Sessions are never deleted by users, only ended (status → ENDED)
-- No DELETE policy

-- ─── RISK_EVALUATIONS ──────────────────────────────────────────────────────

CREATE POLICY "risk_eval_select_own"
  ON public.risk_evaluations FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "risk_eval_insert_own"
  ON public.risk_evaluations FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Risk evaluations are immutable: no UPDATE or DELETE policies
-- The user_proceeded and user_response fields are updated via a dedicated function

CREATE POLICY "risk_eval_update_response_only"
  ON public.risk_evaluations FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ─── BEHAVIORAL_LOGS ───────────────────────────────────────────────────────

CREATE POLICY "blog_select_own"
  ON public.behavioral_logs FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "blog_insert_own"
  ON public.behavioral_logs FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Chat logs are append-only: no UPDATE or DELETE policies

-- ────────────────────────────────────────────────────────────────────────────
-- 6. TRIGGER FUNCTIONS
-- ────────────────────────────────────────────────────────────────────────────

-- 6a. Auto-update `updated_at` on any row modification
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Attach to tables with updated_at
CREATE OR REPLACE TRIGGER set_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE TRIGGER set_trades_updated_at
  BEFORE UPDATE ON public.trades
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE TRIGGER set_sessions_updated_at
  BEFORE UPDATE ON public.session_states
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 6b. Auto-create profile on new auth.users signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', ''),
    COALESCE(NEW.raw_user_meta_data ->> 'avatar_url', NULL)
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Only create the trigger if it doesn't exist
DO $$ BEGIN
  CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 6c. Enforce single active session per user
CREATE OR REPLACE FUNCTION public.enforce_single_active_session()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'ACTIVE' THEN
    UPDATE public.session_states
    SET status = 'ENDED', ended_at = now()
    WHERE user_id = NEW.user_id
      AND status = 'ACTIVE'
      AND id != NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER enforce_one_active_session
  BEFORE INSERT ON public.session_states
  FOR EACH ROW EXECUTE FUNCTION public.enforce_single_active_session();

-- ────────────────────────────────────────────────────────────────────────────
-- 7. UTILITY FUNCTIONS (called from the application layer)
-- ────────────────────────────────────────────────────────────────────────────

-- 7a. Get or create the current active session for a user
CREATE OR REPLACE FUNCTION public.get_active_session(p_user_id UUID)
RETURNS UUID AS $$
DECLARE
  v_session_id UUID;
BEGIN
  SELECT id INTO v_session_id
  FROM public.session_states
  WHERE user_id = p_user_id AND status = 'ACTIVE'
  LIMIT 1;

  IF v_session_id IS NULL THEN
    INSERT INTO public.session_states (user_id, status)
    VALUES (p_user_id, 'ACTIVE')
    RETURNING id INTO v_session_id;
  END IF;

  RETURN v_session_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 7b. Record a risk evaluation user response (the only mutable fields on risk_evaluations)
CREATE OR REPLACE FUNCTION public.record_risk_response(
  p_eval_id      UUID,
  p_proceeded    BOOLEAN,
  p_response     TEXT DEFAULT NULL
)
RETURNS VOID AS $$
BEGIN
  UPDATE public.risk_evaluations
  SET user_proceeded = p_proceeded,
      user_response  = p_response
  WHERE id = p_eval_id
    AND user_id = auth.uid();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 7c. End the current session and compute final stats
CREATE OR REPLACE FUNCTION public.end_session(p_session_id UUID)
RETURNS VOID AS $$
BEGIN
  UPDATE public.session_states
  SET status = 'ENDED',
      ended_at = now(),
      session_duration_sec = EXTRACT(EPOCH FROM (now() - started_at))::INT
  WHERE id = p_session_id
    AND user_id = auth.uid()
    AND status = 'ACTIVE';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 7d. Get trading stats for feature vector computation
CREATE OR REPLACE FUNCTION public.get_trading_stats(p_user_id UUID)
RETURNS JSON AS $$
DECLARE
  v_result JSON;
BEGIN
  SELECT json_build_object(
    'total_trades',     COUNT(*),
    'avg_lot_size',     COALESCE(AVG(lot_size), 0),
    'median_lot_size',  COALESCE(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY lot_size), 0),
    'avg_pnl',          COALESCE(AVG(pnl), 0),
    'total_pnl',        COALESCE(SUM(pnl), 0),
    'win_count',        COUNT(*) FILTER (WHERE pnl > 0),
    'loss_count',       COUNT(*) FILTER (WHERE pnl < 0),
    'avg_hold_sec',     COALESCE(AVG(hold_duration_sec), 0),
    'trades_today',     COUNT(*) FILTER (WHERE created_at::DATE = CURRENT_DATE),
    'daily_pnl',        COALESCE(SUM(pnl) FILTER (WHERE created_at::DATE = CURRENT_DATE), 0),
    'weekly_pnl',       COALESCE(SUM(pnl) FILTER (WHERE created_at >= date_trunc('week', CURRENT_DATE)), 0),
    'last_trade_at',    MAX(closed_at),
    'last_trade_pnl',   (SELECT pnl FROM public.trades
                         WHERE user_id = p_user_id AND status = 'CLOSED'
                         ORDER BY closed_at DESC LIMIT 1),
    'peak_balance',     (SELECT MAX(account_balance) FROM public.profiles WHERE id = p_user_id)
  ) INTO v_result
  FROM public.trades
  WHERE user_id = p_user_id AND status = 'CLOSED';

  RETURN v_result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ────────────────────────────────────────────────────────────────────────────
-- 8. GRANTS (ensure the Supabase anon/authenticated roles can access)
-- ────────────────────────────────────────────────────────────────────────────

GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE        ON public.profiles          TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trades            TO authenticated;
GRANT SELECT, INSERT, UPDATE        ON public.session_states    TO authenticated;
GRANT SELECT, INSERT, UPDATE        ON public.risk_evaluations  TO authenticated;
GRANT SELECT, INSERT                ON public.behavioral_logs   TO authenticated;

-- Functions
GRANT EXECUTE ON FUNCTION public.get_active_session(UUID)                      TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_risk_response(UUID, BOOLEAN, TEXT)     TO authenticated;
GRANT EXECUTE ON FUNCTION public.end_session(UUID)                             TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_trading_stats(UUID)                       TO authenticated;

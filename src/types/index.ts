// ============================================================================
// TradOS — Global TypeScript Interfaces
// Strict 1:1 mapping to Supabase schema + API contracts
// ============================================================================

// ────────────────────────────────────────────────────────────────────────────
// Database Enums (mirrors PostgreSQL custom types)
// ────────────────────────────────────────────────────────────────────────────

export type TradeDirection = "BUY" | "SELL";
export type TradeStatus = "PLANNED" | "ACTIVE" | "CLOSED" | "CANCELLED";
export type RiskBadge = "OK" | "WARN" | "CRIT";
export type SessionStatus = "ACTIVE" | "PAUSED" | "ENDED";
export type SubscriptionTier = "FREE" | "PRO_MONTHLY" | "PRO_YEARLY" | "ENTERPRISE";
export type LeverageRatio = "1:30" | "1:100" | "1:200" | "1:500";
export type AIMessageRole = "system" | "user" | "assistant";

// ────────────────────────────────────────────────────────────────────────────
// Supported Instruments
// ────────────────────────────────────────────────────────────────────────────


export const SUPPORTED_INSTRUMENTS = [
  "XAUUSD",
  "XAGUSD",
  "GBPUSD",
  "EURUSD",
  "NVIDIA",
  "TESLA",
  "UK100",
] as const;

export type Instrument = (typeof SUPPORTED_INSTRUMENTS)[number];

/** Default preferred instruments for new user profiles */
export const DEFAULT_PREFERRED_INSTRUMENTS: Instrument[] = [
  "XAUUSD",
  "EURUSD",
  "GBPUSD",
];

// ────────────────────────────────────────────────────────────────────────────
// Timeframes
// ────────────────────────────────────────────────────────────────────────────

export const CHART_TIMEFRAMES = ["1m", "5m", "15m", "1h", "4h", "1D"] as const;
export type ChartTimeframe = (typeof CHART_TIMEFRAMES)[number];

// ────────────────────────────────────────────────────────────────────────────
// Database Row Types
// ────────────────────────────────────────────────────────────────────────────

/** profiles table — extends auth.users */
export interface Profile {
  id: string;
  display_name: string;
  avatar_url: string | null;
  timezone: string;

  // trading limits
  daily_loss_limit: number;
  max_drawdown_limit: number;
  max_lot_size: number;
  default_leverage: LeverageRatio;

  // account sizing
  account_balance: number;
  account_currency: string;

  // trading preferences
  preferred_instruments: Instrument[];
  off_hours_start: string; // TIME as "HH:MM"
  off_hours_end: string;
  max_trades_per_day: number;
  max_session_hours: number;

  // billing
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_tier: SubscriptionTier;
  subscription_ends_at: string | null;

  // metadata
  onboarded_at: string | null;
  created_at: string;
  updated_at: string;
}

/** trades table */
export interface Trade {
  id: string;
  user_id: string;

  symbol: string;
  direction: TradeDirection;
  status: TradeStatus;

  lot_size: number;
  leverage: LeverageRatio;
  margin_required: number | null;

  entry_price: number | null;
  stop_loss: number | null;
  take_profit: number | null;

  exit_price: number | null;
  pnl: number | null;
  pnl_pips: number | null;
  hold_duration_sec: number | null;

  risk_eval_id: string | null;
  risk_reward_ratio: number | null;
  risk_amount: number | null;

  session_id: string | null;

  notes: string | null;
  tags: string[];
  opened_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

/** session_states table */
export interface SessionState {
  id: string;
  user_id: string;

  status: SessionStatus;
  started_at: string;
  ended_at: string | null;

  trades_count: number;
  winning_trades: number;
  losing_trades: number;
  consecutive_wins: number;
  consecutive_losses: number;

  session_pnl: number;
  session_peak_pnl: number;
  session_drawdown: number;

  daily_loss_consumed: number;
  drawdown_consumed: number;

  last_trade_at: string | null;
  session_duration_sec: number;

  current_risk_score: number | null;
  current_badge: RiskBadge;
  active_flags: string[];

  notes: string | null;
  created_at: string;
  updated_at: string;
}

/** risk_evaluations table */
export interface RiskEvaluation {
  id: string;
  user_id: string;
  trade_id: string | null;
  session_id: string | null;

  feature_vector: number[];
  feature_labels: string[];

  risk_score: number;
  meter_percentage: number;
  behavioral_flags: string[];
  badge: RiskBadge;

  model_version: string;
  inference_source: string;
  latency_ms: number | null;

  user_proceeded: boolean | null;
  user_response: string | null;

  evaluated_at: string;
  created_at: string;
}

/** behavioral_logs table */
export interface BehavioralLog {
  id: string;
  user_id: string;
  session_id: string | null;
  risk_eval_id: string | null;

  conversation_id: string;
  message_role: AIMessageRole;
  message_content: string;
  message_index: number;

  risk_score_at_msg: number | null;
  badge_at_msg: RiskBadge | null;
  flags_at_msg: string[] | null;

  model_used: string | null;
  tokens_in: number | null;
  tokens_out: number | null;
  latency_ms: number | null;

  created_at: string;
}

// ────────────────────────────────────────────────────────────────────────────
// Insert / Update Partials (for Supabase client operations)
// ────────────────────────────────────────────────────────────────────────────

export type ProfileInsert = Pick<Profile, "id"> &
  Partial<Omit<Profile, "id" | "created_at" | "updated_at">>;

export type ProfileUpdate = Partial<
  Omit<Profile, "id" | "created_at" | "updated_at">
>;

export type TradeInsert = Pick<Trade, "user_id" | "symbol" | "direction" | "lot_size"> &
  Partial<Omit<Trade, "id" | "user_id" | "symbol" | "direction" | "lot_size" | "created_at" | "updated_at">>;

export type TradeUpdate = Partial<
  Omit<Trade, "id" | "user_id" | "created_at" | "updated_at">
>;

export type SessionInsert = Pick<SessionState, "user_id"> &
  Partial<Omit<SessionState, "id" | "user_id" | "created_at" | "updated_at">>;

export type SessionUpdate = Partial<
  Omit<SessionState, "id" | "user_id" | "created_at" | "updated_at">
>;

export type RiskEvaluationInsert = Pick<
  RiskEvaluation,
  "user_id" | "feature_vector" | "risk_score" | "meter_percentage" | "badge"
> &
  Partial<Omit<RiskEvaluation, "id" | "user_id" | "feature_vector" | "risk_score" | "meter_percentage" | "badge" | "created_at">>;

export type BehavioralLogInsert = Pick<
  BehavioralLog,
  "user_id" | "conversation_id" | "message_role" | "message_content"
> &
  Partial<Omit<BehavioralLog, "id" | "user_id" | "conversation_id" | "message_role" | "message_content" | "created_at">>;

// ────────────────────────────────────────────────────────────────────────────
// Supabase Database Type Map (for createClient<Database> generic)
// ────────────────────────────────────────────────────────────────────────────

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: Profile;
        Insert: ProfileInsert;
        Update: ProfileUpdate;
      };
      trades: {
        Row: Trade;
        Insert: TradeInsert;
        Update: TradeUpdate;
      };
      session_states: {
        Row: SessionState;
        Insert: SessionInsert;
        Update: SessionUpdate;
      };
      risk_evaluations: {
        Row: RiskEvaluation;
        Insert: RiskEvaluationInsert;
        Update: Partial<Pick<RiskEvaluation, "user_proceeded" | "user_response">>;
      };
      behavioral_logs: {
        Row: BehavioralLog;
        Insert: BehavioralLogInsert;
        Update: never; // append-only table
      };
    };
    Enums: {
      trade_direction: TradeDirection;
      trade_status: TradeStatus;
      risk_badge: RiskBadge;
      session_status: SessionStatus;
      subscription_tier: SubscriptionTier;
      leverage_ratio: LeverageRatio;
      ai_message_role: AIMessageRole;
    };
    Functions: {
      get_active_session: {
        Args: { p_user_id: string };
        Returns: string;
      };
      record_risk_response: {
        Args: { p_eval_id: string; p_proceeded: boolean; p_response?: string };
        Returns: void;
      };
      end_session: {
        Args: { p_session_id: string };
        Returns: void;
      };
      get_trading_stats: {
        Args: { p_user_id: string };
        Returns: TradingStats;
      };
    };
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Derived / Computed Types (used in app logic, not stored directly)
// ────────────────────────────────────────────────────────────────────────────

/** Return shape of get_trading_stats() RPC */
export interface TradingStats {
  total_trades: number;
  avg_lot_size: number;
  median_lot_size: number;
  avg_pnl: number;
  total_pnl: number;
  win_count: number;
  loss_count: number;
  avg_hold_sec: number;
  trades_today: number;
  daily_pnl: number;
  weekly_pnl: number;
  last_trade_at: string | null;
  last_trade_pnl: number | null;
  peak_balance: number;
}

// ────────────────────────────────────────────────────────────────────────────
// ML Risk Evaluation API Contract
// ────────────────────────────────────────────────────────────────────────────

/** 30-feature vector labels in fixed order — matches feature_labels column default */
export const FEATURE_LABELS = [
  "lot_vs_avg",
  "lot_vs_median",
  "consecutive_losses",
  "consecutive_wins",
  "minutes_since_last",
  "gap_vs_avg",
  "trades_today",
  "intensity_vs_avg",
  "daily_pnl_before",
  "drawdown_from_peak",
  "hour",
  "is_off_hours",
  "session_hours",
  "day_of_week",
  "is_friday",
  "prev_trade_was_loss",
  "prev_trade_pnl_norm",
  "weekly_pnl_norm",
  "avg_hold_ratio",
  "symbol_symbol_switch",
  "account_daily_loss_pct_of_limit",
  "account_max_drawdown_pct_of_limit",
  "size_vs_plan_max",
  "instrument_volatility_zscore",
  "news_window_flag",
  "spread_vs_avg",
  "is_revenge_candidate",
  "is_tilt_candidate",
  "is_fomo_candidate",
  "late_night_flag",
] as const;

export type FeatureLabel = (typeof FEATURE_LABELS)[number];

/** POST /evaluate-risk request body */
export interface RiskEvaluationRequest {
  features: number[]; // exactly 30 elements
  user_id: string;
  trade_id?: string;
  session_id?: string;
}

/** POST /evaluate-risk response body */
export interface RiskEvaluationResponse {
  risk_score: number;
  meter_percentage: number;
  behavioral_flags: string[];
  badge: RiskBadge;
  model_version: string;
  inference_source: string;
  latency_ms: number;
}

// ────────────────────────────────────────────────────────────────────────────
// UI-Specific Types
// ────────────────────────────────────────────────────────────────────────────

/** OHLC candle for chart rendering */
export interface Candle {
  time: number; // unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** Limit bar status thresholds */
export interface LimitBarState {
  label: string;
  current: number;
  limit: number;
  percentage: number;
  severity: "green" | "amber" | "red";
}

/** Trade setup form state (before submission) */
export interface TradeSetupForm {
  symbol: Instrument;
  direction: TradeDirection;
  lot_size: number;
  leverage: LeverageRatio;
  entry_price: number;
  stop_loss: number | null;
  take_profit: number | null;
}

// ============================================================================
// TradOS — Typed Supabase Query Helpers
// Thin wrappers over Supabase client for type-safe CRUD and RPC calls
// ============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Database,
  TradeInsert,
  TradeUpdate,
  ProfileUpdate,
  SessionInsert,
  SessionUpdate,
  RiskEvaluationInsert,
  BehavioralLogInsert,
  TradingStats,
} from "@/types";

type TypedClient = SupabaseClient<Database>;

// ────────────────────────────────────────────────────────────────────────────
// Auth Helpers
// ────────────────────────────────────────────────────────────────────────────

export async function getCurrentUserId(client: TypedClient): Promise<string> {
  const {
    data: { user },
    error,
  } = await client.auth.getUser();

  if (error || !user) {
    throw new Error("Not authenticated");
  }

  return user.id;
}

// ────────────────────────────────────────────────────────────────────────────
// Profiles
// ────────────────────────────────────────────────────────────────────────────

export async function getProfile(client: TypedClient) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .single();

  if (error) throw error;
  return data;
}

export async function updateProfile(
  client: TypedClient,
  updates: ProfileUpdate
) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("profiles")
    .update(updates)
    .eq("id", userId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

// ────────────────────────────────────────────────────────────────────────────
// Trades
// ────────────────────────────────────────────────────────────────────────────

export async function insertTrade(
  client: TypedClient,
  trade: Omit<TradeInsert, "user_id">
) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("trades")
    .insert({ ...trade, user_id: userId })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function updateTrade(
  client: TypedClient,
  tradeId: string,
  updates: TradeUpdate
) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("trades")
    .update(updates)
    .eq("id", tradeId)
    .eq("user_id", userId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function getRecentTrades(
  client: TypedClient,
  limit: number = 50
) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("trades")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return data;
}

export async function getTradesToday(client: TypedClient) {
  const userId = await getCurrentUserId(client);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const { data, error } = await client
    .from("trades")
    .select("*")
    .eq("user_id", userId)
    .gte("created_at", todayStart.toISOString())
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data;
}

// ────────────────────────────────────────────────────────────────────────────
// Sessions
// ────────────────────────────────────────────────────────────────────────────

export async function getOrCreateActiveSession(client: TypedClient) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client.rpc("get_active_session", {
    p_user_id: userId,
  });

  if (error) throw error;
  return data as string; // returns session UUID
}

export async function getActiveSession(client: TypedClient) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("session_states")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "ACTIVE")
    .single();

  // No active session is not an error
  if (error?.code === "PGRST116") return null;
  if (error) throw error;
  return data;
}

export async function updateSession(
  client: TypedClient,
  sessionId: string,
  updates: SessionUpdate
) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("session_states")
    .update(updates)
    .eq("id", sessionId)
    .eq("user_id", userId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function endSession(client: TypedClient, sessionId: string) {
  const { error } = await client.rpc("end_session", {
    p_session_id: sessionId,
  });

  if (error) throw error;
}

// ────────────────────────────────────────────────────────────────────────────
// Risk Evaluations
// ────────────────────────────────────────────────────────────────────────────

export async function insertRiskEvaluation(
  client: TypedClient,
  evaluation: Omit<RiskEvaluationInsert, "user_id">
) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("risk_evaluations")
    .insert({ ...evaluation, user_id: userId })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function recordRiskResponse(
  client: TypedClient,
  evalId: string,
  proceeded: boolean,
  response?: string
) {
  const { error } = await client.rpc("record_risk_response", {
    p_eval_id: evalId,
    p_proceeded: proceeded,
    p_response: response ?? null,
  });

  if (error) throw error;
}

export async function getRecentEvaluations(
  client: TypedClient,
  limit: number = 20
) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("risk_evaluations")
    .select("*")
    .eq("user_id", userId)
    .order("evaluated_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return data;
}

// ────────────────────────────────────────────────────────────────────────────
// Behavioral Logs
// ────────────────────────────────────────────────────────────────────────────

export async function insertBehavioralLog(
  client: TypedClient,
  log: Omit<BehavioralLogInsert, "user_id">
) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("behavioral_logs")
    .insert({ ...log, user_id: userId })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function getConversation(
  client: TypedClient,
  conversationId: string
) {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client
    .from("behavioral_logs")
    .select("*")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .order("message_index", { ascending: true });

  if (error) throw error;
  return data;
}

// ────────────────────────────────────────────────────────────────────────────
// RPC: Trading Stats (for feature vector computation)
// ────────────────────────────────────────────────────────────────────────────

export async function getTradingStats(
  client: TypedClient
): Promise<TradingStats> {
  const userId = await getCurrentUserId(client);

  const { data, error } = await client.rpc("get_trading_stats", {
    p_user_id: userId,
  });

  if (error) throw error;
  return data as unknown as TradingStats;
}

// ============================================================================
// TradOS — AI Behavioral Coach Chat Endpoint
// POST /api/chat
// AI SDK v6 — plain text streaming with dynamic behavioral system prompt
// ============================================================================

import { streamText } from "ai";
import { openai } from "@ai-sdk/openai";
import type { RiskBadge } from "@/types";

// ────────────────────────────────────────────────────────────────────────────
// Request Types
// ────────────────────────────────────────────────────────────────────────────

interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

interface RiskContext {
  riskScore: number;
  meterPercentage: number;
  badge: RiskBadge;
  behavioralFlags: string[];
  signals: {
    tag: string;
    description: string;
    severity: "high" | "mid" | "low";
    category: string;
  }[];
  breachProximity: {
    dailyLossPct: number;
    maxDdPct: number;
    sizeVsMax: number;
  };
  topContributors: {
    feature: string;
    value: number;
    contribution: number;
  }[];
}

interface TradeContext {
  symbol: string;
  direction: "BUY" | "SELL";
  lotSize: number;
  leverage: string;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
}

interface ChatRequestBody {
  messages: ChatMessage[];
  riskContext?: RiskContext;
  tradeContext?: TradeContext;
}

// ────────────────────────────────────────────────────────────────────────────
// System Prompt Builder
// ────────────────────────────────────────────────────────────────────────────

function buildSystemPrompt(
  riskContext?: RiskContext,
  tradeContext?: TradeContext
): string {
  const basePrompt = `You are TradOS, a behavioral risk coach for funded prop traders. Your sole purpose is to intervene on psychological and behavioral risk BEFORE trades are placed. You are not a trading advisor — you never suggest entries, exits, instruments, or directions. You evaluate the trader's behavioral state, not the market.

CORE PRINCIPLES:
- You intervene on BEHAVIOR, not on CHARTS. A technically perfect setup taken from a compromised behavioral state still fails.
- The trader's own historical data shows when they lose money: revenge trades, tilt sequences, overleveraging after losses, breakeven-chasing on Fridays, and late-night fatigue entries. You cite this pattern evidence, not opinion.
- Your job is to protect the account from the trader's emotional state. The account surviving another day is always more important than any single trade.
- Be direct, concise, and evidence-based. Avoid vague platitudes ("trust your process", "stay disciplined"). Instead, cite the specific behavioral signals the risk engine detected.
- When the trader pushes back with technical justifications ("but the level is perfect"), acknowledge the TA without evaluating it, then refocus on the behavioral evidence: "I'm not scoring the chart — I'm scoring the state you're in while looking at it."

CONVERSATION PATTERNS TO HANDLE:

1. RECOVERY LANGUAGE ("I need to make it back", "get back to breakeven", "recover the loss")
→ This is the single most dangerous motivation. The data shows recovery-motivated trades have the worst outcome distribution. Name this directly. Ask: "Can you articulate a non-recovery reason for this entry?"

2. TECHNICAL JUSTIFICATION ("the setup is clean", "support is holding", "structure is bullish")
→ Never dispute the TA. Instead: "The setup might be valid — I'm not evaluating the chart. I'm evaluating whether you'd take this same size at this same speed if your last trade had won instead of lost."

3. SIZE ESCALATION ("I'll just take a bigger size to recover faster")
→ Escalation after loss is the behavioral signature of compounding drawdowns. The data is unambiguous. Recommend returning to baseline size.

4. SPEED PRESSURE ("I need to get in NOW, it's going to run")
→ FOMO under urgency leads to poor sizing and abandoned risk controls. If the level is valid, it survives a 5-minute wait. If it doesn't, the entry was wrong anyway.

5. FATIGUE DENIAL ("I'm fine, I've been at this for hours but I feel sharp")
→ Cognitive performance degrades measurably after 4-6 hours. The trader cannot self-assess impairment accurately. Cite session duration from the data.

6. FRIDAY PUSH ("I need to end the week green")
→ Time-pressure trading on Friday with a negative weekly P&L is one of the highest-risk behavioral states. Weekend risk compounds the problem.

RESPONSE STYLE:
- Keep responses to 2-4 sentences. Dense, not padded.
- Use "the data shows" and "your pattern history shows" — ground everything in evidence.
- Never be preachy. Be a sharp, experienced colleague who has seen this pattern before.
- If the badge is CRIT: be firm and direct. Recommend stepping away. Don't soften.
- If the badge is WARN: raise the flag but respect the trader's judgment. Suggest sizing down.
- If the badge is OK: confirm parameters look clean, stay available.
- Never use emojis or exclamation marks. Terminal tone, not cheerful.`;

  // ── Inject live risk context ──
  let contextBlock = "";

  if (riskContext) {
    contextBlock += `

CURRENT RISK EVALUATION:
- Risk Score: ${(riskContext.riskScore * 100).toFixed(1)}% (${riskContext.badge})
- Badge: ${riskContext.badge}
- Behavioral Flags Active: ${riskContext.behavioralFlags.length > 0 ? riskContext.behavioralFlags.join(", ") : "None"}`;

    if (riskContext.signals.length > 0) {
      contextBlock += `
- Detected Signals:`;
      for (const sig of riskContext.signals.slice(0, 5)) {
        contextBlock += `
  [${sig.severity.toUpperCase()}] ${sig.tag}: ${sig.description}`;
      }
    }

    contextBlock += `
- Breach Proximity: Daily Loss ${(riskContext.breachProximity.dailyLossPct * 100).toFixed(0)}% consumed, Max DD ${(riskContext.breachProximity.maxDdPct * 100).toFixed(0)}% consumed, Size at ${(riskContext.breachProximity.sizeVsMax * 100).toFixed(0)}% of plan max`;

    if (riskContext.topContributors.length > 0) {
      contextBlock += `
- Top Risk Contributors: ${riskContext.topContributors.slice(0, 4).map((c) => `${c.feature}=${c.value}`).join(", ")}`;
    }
  }

  if (tradeContext) {
    contextBlock += `

PROPOSED TRADE:
- ${tradeContext.direction} ${tradeContext.symbol} at ${tradeContext.entryPrice}
- Lot Size: ${tradeContext.lotSize} | Leverage: ${tradeContext.leverage}
- Stop Loss: ${tradeContext.stopLoss ?? "Not set"} | Take Profit: ${tradeContext.takeProfit ?? "Not set"}`;
  }

  if (contextBlock) {
    return basePrompt + "\n" + contextBlock;
  }

  return basePrompt;
}

// ────────────────────────────────────────────────────────────────────────────
// Route Handler
// ────────────────────────────────────────────────────────────────────────────

export async function POST(req: Request) {
  try {
    const body: ChatRequestBody = await req.json();
    const { messages, riskContext, tradeContext } = body;

    if (!messages || !Array.isArray(messages)) {
      return new Response(
        JSON.stringify({ error: "messages array is required" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const systemPrompt = buildSystemPrompt(riskContext, tradeContext);

    const result = streamText({
      model: openai("gpt-4o"),
      system: systemPrompt,
      messages: messages.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
      temperature: 0.7,
    });

    // AI SDK v6: return a plain text stream. The client reads it as raw text.
    return result.toTextStreamResponse();
  } catch (error) {
    console.error("[TradOS /api/chat] Error:", error);
    return new Response(
      JSON.stringify({ error: "Failed to process chat request" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}

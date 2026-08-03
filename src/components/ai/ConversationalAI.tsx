// ============================================================================
// TradOS — Conversational AI Coach (Right Column, toggled)
// Hybrid: instant local opener + GPT-4o plain-text streaming for user messages
// AI SDK v6 compatible (reads toTextStreamResponse output)
// ============================================================================

"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useTradeStore } from "@/lib/store/useTradeStore";
import { cn } from "@/lib/utils";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

function generateOpener(
  badge: string,
  score: number,
  flags: string[],
  direction: string,
  symbol: string
): string {
  if (badge === "CRIT") {
    let msg = `Your behavioral risk score is at ${(score * 100).toFixed(1)}% — CRITICAL territory. `;
    if (flags.includes("#revenge_trading")) {
      msg +=
        "The pattern here is a classic revenge sequence: last trade lost, size is up significantly, re-entry within minutes. ";
    }
    if (flags.includes("#tilt_pattern")) {
      msg +=
        "Tilt indicators are active — consecutive losses with accelerating frequency. ";
    }
    if (flags.includes("#breach_proximity")) {
      msg += "You are close to a daily loss limit breach. Capital preservation is the priority. ";
    }
    msg +=
      "I would strongly recommend stepping away for 15 minutes. The level will still be there. What is driving this entry?";
    return msg;
  }

  if (badge === "WARN") {
    let msg = `Risk score at ${(score * 100).toFixed(1)}% — elevated but not critical. `;
    if (flags.length > 0) {
      msg += `Active flags: ${flags.join(", ")}. `;
    }
    msg += `Walk me through your reasoning on this ${direction} ${symbol} setup.`;
    return msg;
  }

  return (
    `Risk score at ${(score * 100).toFixed(1)}% — within normal parameters. ` +
    `No elevated behavioral flags on this ${direction} ${symbol} setup. ` +
    `Standard checks: is the stop placed for the timeframe, and does the R:R justify entry?`
  );
}

export function ConversationalAI() {
  const evaluation = useTradeStore((s) => s.currentEvaluation);
  const toggleCoach = useTradeStore((s) => s.toggleCoach);
  const symbol = useTradeStore((s) => s.symbol);
  const direction = useTradeStore((s) => s.direction);
  const lotSize = useTradeStore((s) => s.lotSize);
  const leverage = useTradeStore((s) => s.leverage);
  const entryPrice = useTradeStore((s) => s.entryPrice);
  const stopLoss = useTradeStore((s) => s.stopLoss);
  const takeProfit = useTradeStore((s) => s.takeProfit);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lastEvalRef = useRef<string | null>(null);

  useEffect(() => {
    if (!evaluation) return;

    const evalKey = `${evaluation.riskScore}-${evaluation.badge}`;
    if (lastEvalRef.current === evalKey) return;
    lastEvalRef.current = evalKey;

    const opener = generateOpener(
      evaluation.badge,
      evaluation.riskScore,
      evaluation.signals.flagTags,
      direction,
      symbol
    );

    setMessages([
      {
        id: crypto.randomUUID(),
        role: "assistant",
        content: opener,
      },
    ]);
  }, [evaluation, direction, symbol]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const buildBody = useCallback(() => {
    const body: Record<string, unknown> = {};

    if (evaluation) {
      body.riskContext = {
        riskScore: evaluation.riskScore,
        meterPercentage: evaluation.meterPercentage,
        badge: evaluation.badge,
        behavioralFlags: evaluation.signals.flagTags,
        signals: evaluation.signals.signals.map((s) => ({
          tag: s.tag,
          description: s.description,
          severity: s.severity,
          category: s.category,
        })),
        breachProximity: evaluation.signals.breachProximity,
        topContributors: evaluation.topContributors,
      };
    }

    body.tradeContext = {
      symbol,
      direction,
      lotSize,
      leverage,
      entryPrice,
      stopLoss,
      takeProfit,
    };

    return body;
  }, [evaluation, symbol, direction, lotSize, leverage, entryPrice, stopLoss, takeProfit]);

  const handleSend = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: trimmed,
    };

    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    setInput("");
    setIsLoading(true);

    const assistantId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: assistantId, role: "assistant", content: "" },
    ]);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: updatedMessages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          ...buildBody(),
        }),
      });

      if (!response.ok) {
        throw new Error(`API returned ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) throw new Error("No response body");

      let fullContent = "";

      // AI SDK v6 toTextStreamResponse() emits raw text chunks — just append them.
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        fullContent += chunk;

        setMessages((prev) => {
          const updated = [...prev];
          const idx = updated.findIndex((m) => m.id === assistantId);
          if (idx !== -1) {
            updated[idx] = { ...updated[idx], content: fullContent };
          }
          return updated;
        });
      }

      if (!fullContent.trim()) {
        setMessages((prev) => {
          const updated = [...prev];
          const idx = updated.findIndex((m) => m.id === assistantId);
          if (idx !== -1) {
            updated[idx] = {
              ...updated[idx],
              content:
                "I could not generate a response. Check that your OpenAI API key is set in .env.local and the /api/chat route is running.",
            };
          }
          return updated;
        });
      }
    } catch (error) {
      console.error("[TradOS Coach] Error:", error);
      setMessages((prev) => {
        const updated = [...prev];
        const idx = updated.findIndex((m) => m.id === assistantId);
        if (idx !== -1) {
          updated[idx] = {
            ...updated[idx],
            content:
              "Connection to the AI coach failed. Verify your OpenAI API key is configured and try again.",
          };
        }
        return updated;
      });
    } finally {
      setIsLoading(false);
    }
  }, [input, isLoading, messages, buildBody]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Header */}
      <div className="terminal-panel-header sticky top-0 bg-[var(--surface-0)] z-10">
        <div className="flex items-center gap-2">
          <span>AI Behavioral Coach</span>
        </div>
        <button
          onClick={toggleCoach}
          className="text-[10px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors"
        >
          ← Back to Risk
        </button>
      </div>

      {/* Context Banner */}
      {evaluation && (
        <div className="px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--surface-2)]">
          <div className="flex items-center gap-2 text-[10px]">
            <span
              className={cn(
                "risk-badge",
                evaluation.badge === "OK" && "risk-badge-ok",
                evaluation.badge === "WARN" && "risk-badge-warn",
                evaluation.badge === "CRIT" && "risk-badge-crit"
              )}
            >
              {evaluation.badge}
            </span>
            <span className="font-mono text-[var(--text-secondary)]">
              Score: {(evaluation.riskScore * 100).toFixed(1)}%
            </span>
            <span className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-tertiary)]">
              {evaluation.signals.flagTags.length} flags active
            </span>
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={cn(
              "max-w-[92%] px-3 py-2 text-[12px] leading-relaxed",
              msg.role === "user"
                ? "chat-msg-user ml-auto text-[var(--text-primary)]"
                : "chat-msg-assistant text-[var(--text-primary)]"
            )}
          >
            {msg.content}
            {msg.role === "assistant" &&
              isLoading &&
              msg.id === messages[messages.length - 1]?.id &&
              !msg.content && (
                <span className="inline-block w-1.5 h-3.5 bg-[var(--accent)] ml-0.5 animate-pulse rounded-sm" />
              )}
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="p-2 border-t border-[var(--border-subtle)] shrink-0">
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Debate this evaluation..."
            disabled={isLoading}
            rows={1}
            className="terminal-input text-[12px] resize-none min-h-[36px] max-h-[100px]"
            style={{ fontFamily: "var(--font-body)" }}
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || isLoading}
            className={cn(
              "terminal-btn terminal-btn-primary text-[10px] py-2 px-3 shrink-0",
              isLoading && "opacity-40"
            )}
          >
            Send
          </button>
        </div>
        <div className="flex items-center justify-between mt-1.5 px-1">
          <span className="text-[9px] text-[var(--text-muted)]">
            GPT-4o · Behavioral coaching only · No trading advice
          </span>
        </div>
      </div>
    </div>
  );
}

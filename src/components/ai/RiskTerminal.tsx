// ============================================================================
// TradOS — Risk Terminal (Right Column)
// Radial risk score meter + behavioral flags + top contributors
// This is the visual center of the product thesis
// ============================================================================

"use client";

import { useTradeStore } from "@/lib/store/useTradeStore";
import { cn, formatPct } from "@/lib/utils";
import type { RiskBadge } from "@/types";
import type { FeatureContribution } from "@/lib/risk-engine";

// ────────────────────────────────────────────────────────────────────────────
// Radial Risk Meter SVG
// ────────────────────────────────────────────────────────────────────────────

function RiskMeter({
  score,
  badge,
}: {
  score: number;
  badge: RiskBadge;
}) {
  // SVG ring geometry
  const size = 180;
  const strokeWidth = 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const arc = circumference * 0.75; // 270° arc
  const offset = arc - arc * Math.min(score, 1);

  // Color based on badge
  const strokeColor =
    badge === "CRIT"
      ? "var(--risk-crit)"
      : badge === "WARN"
        ? "var(--risk-warn)"
        : "var(--risk-ok)";

  const glowColor =
    badge === "CRIT"
      ? "var(--risk-crit)"
      : badge === "WARN"
        ? "var(--risk-warn)"
        : "var(--accent)";

  return (
    <div className="relative flex items-center justify-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="transform rotate-[135deg]"
      >
        {/* Track */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--surface-3)"
          strokeWidth={strokeWidth}
          strokeDasharray={`${arc} ${circumference}`}
          strokeLinecap="round"
        />
        {/* Filled arc */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={`${arc} ${circumference}`}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="risk-meter-ring"
          style={{
            filter: `drop-shadow(0 0 6px ${glowColor}40)`,
          }}
        />
      </svg>

      {/* Center content */}
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className={cn(
            "font-mono text-3xl font-bold leading-none",
            badge === "CRIT" && "text-[var(--risk-crit)] animate-pulse-crit",
            badge === "WARN" && "text-[var(--risk-warn)]",
            badge === "OK" && "text-[var(--risk-ok)]"
          )}
        >
          {(score * 100).toFixed(1)}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mt-1">
          Risk Score
        </span>
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Badge Display
// ────────────────────────────────────────────────────────────────────────────

function BadgeDisplay({ badge }: { badge: RiskBadge }) {
  const config = {
    OK: {
      label: "CLEAR — Within Parameters",
      className: "risk-badge risk-badge-ok",
    },
    WARN: {
      label: "WARNING — Elevated Risk",
      className: "risk-badge risk-badge-warn",
    },
    CRIT: {
      label: "CRITICAL — Step Away",
      className: "risk-badge risk-badge-crit animate-pulse-crit",
    },
  };

  const c = config[badge];
  return <span className={c.className}>{c.label}</span>;
}

// ────────────────────────────────────────────────────────────────────────────
// Contributor Bar
// ────────────────────────────────────────────────────────────────────────────

function ContributorBar({ item }: { item: FeatureContribution }) {
  const maxContrib = 0.02; // normalize bar width
  const widthPct = Math.min(100, (item.contribution / maxContrib) * 100);

  // Clean up feature name for display
  const displayName = item.feature.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] text-[var(--text-tertiary)] w-[130px] truncate font-mono">
        {displayName}
      </span>
      <div className="flex-1 h-1.5 bg-[var(--surface-3)] rounded-full overflow-hidden">
        <div
          className="h-full rounded-full bg-[var(--accent)]"
          style={{ width: `${widthPct}%`, opacity: 0.7 + (widthPct / 100) * 0.3 }}
        />
      </div>
      <span className="text-[10px] font-mono text-[var(--text-muted)] w-[40px] text-right">
        {item.value.toFixed(1)}
      </span>
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Main Risk Terminal
// ────────────────────────────────────────────────────────────────────────────

export function RiskTerminal() {
  const evaluation = useTradeStore((s) => s.currentEvaluation);
  const isEvaluating = useTradeStore((s) => s.isEvaluating);
  const toggleCoach = useTradeStore((s) => s.toggleCoach);

  // ── Empty State ──
  if (!evaluation && !isEvaluating) {
    return (
      <div className="flex flex-col flex-1 min-h-0">
        <div className="terminal-panel-header">
          <span>AI Risk Terminal</span>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 rounded-full border-2 border-dashed border-[var(--border-default)] flex items-center justify-center mb-4">
            <span className="text-2xl text-[var(--text-muted)]">⊘</span>
          </div>
          <p className="text-sm text-[var(--text-tertiary)] max-w-[220px]">
            Configure your trade setup and press{" "}
            <span className="text-[var(--accent)] font-semibold">
              Evaluate Pre-Trade Risk
            </span>{" "}
            to run the behavioral risk engine.
          </p>
        </div>
      </div>
    );
  }

  // ── Loading State ──
  if (isEvaluating) {
    return (
      <div className="flex flex-col flex-1 min-h-0">
        <div className="terminal-panel-header">
          <span>AI Risk Terminal</span>
          <span className="text-[10px] text-[var(--accent)] animate-pulse">Evaluating...</span>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="w-12 h-12 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
            <span className="text-xs text-[var(--text-tertiary)]">
              Computing behavioral features...
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (!evaluation) return null;

  const { riskScore, badge, signals, topContributors, inferenceSource, latencyMs } =
    evaluation;

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
      {/* ── Header ── */}
      <div className="terminal-panel-header sticky top-0 bg-[var(--surface-0)] z-10">
        <span>AI Risk Terminal</span>
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-mono text-[var(--text-muted)]">
            {inferenceSource} · {latencyMs}ms
          </span>
        </div>
      </div>

      <div className="p-3 space-y-4">
        {/* ── Badge ── */}
        <div className="flex justify-center">
          <BadgeDisplay badge={badge} />
        </div>

        {/* ── Risk Meter ── */}
        <div className="flex justify-center">
          <RiskMeter score={riskScore} badge={badge} />
        </div>

        {/* ── Behavioral Flags ── */}
        {signals.flagTags.length > 0 && (
          <div>
            <div className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Behavioral Flags
            </div>
            <div className="flex flex-wrap gap-1.5">
              {signals.flagTags.map((tag) => {
                const isHigh = signals.signals.some(
                  (s) =>
                    s.severity === "high" &&
                    tag.toLowerCase().includes(s.tag.split(" ")[0].toLowerCase())
                );
                return (
                  <span
                    key={tag}
                    className={cn(
                      "flag-tag",
                      isHigh ? "flag-tag-high" : "flag-tag-mid"
                    )}
                  >
                    {tag}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Signals Detail ── */}
        {signals.signals.length > 0 && (
          <div>
            <div className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Signals
            </div>
            <div className="space-y-1.5">
              {signals.signals.map((signal, i) => (
                <div
                  key={i}
                  className={cn(
                    "p-2 rounded text-[11px] leading-relaxed border",
                    signal.severity === "high"
                      ? "bg-[var(--risk-crit-dim)] border-[#ef444420] text-[var(--text-primary)]"
                      : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  )}
                >
                  <span
                    className={cn(
                      "font-mono font-semibold text-[10px] uppercase mr-1.5",
                      signal.severity === "high"
                        ? "text-[var(--risk-crit)]"
                        : "text-[var(--risk-warn)]"
                    )}
                  >
                    [{signal.tag}]
                  </span>
                  {signal.description}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Top Contributors ── */}
        <div>
          <div className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Top Risk Contributors
          </div>
          <div className="space-y-1.5">
            {topContributors.map((item) => (
              <ContributorBar key={item.feature} item={item} />
            ))}
          </div>
        </div>

        {/* ── Breach Proximity ── */}
        <div className="p-2 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)]">
          <div className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Breach Proximity
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="text-center">
              <div className="font-mono text-sm font-bold text-[var(--text-secondary)]">
                {formatPct(signals.breachProximity.dailyLossPct, 0)}
              </div>
              <div className="text-[8px] text-[var(--text-muted)] uppercase">Daily Loss</div>
            </div>
            <div className="text-center">
              <div className="font-mono text-sm font-bold text-[var(--text-secondary)]">
                {formatPct(signals.breachProximity.maxDdPct, 0)}
              </div>
              <div className="text-[8px] text-[var(--text-muted)] uppercase">Max DD</div>
            </div>
            <div className="text-center">
              <div className="font-mono text-sm font-bold text-[var(--text-secondary)]">
                {formatPct(signals.breachProximity.sizeVsMax, 0)}
              </div>
              <div className="text-[8px] text-[var(--text-muted)] uppercase">Size/Max</div>
            </div>
          </div>
        </div>

        {/* ── Coach Button ── */}
        <button
          onClick={toggleCoach}
          className="w-full terminal-btn terminal-btn-ghost text-[11px] py-2.5"
        >
          Debate This With AI Coach →
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// TradOS — Authentication
// Email + password sign-in / sign-up via Supabase Auth.
// ============================================================================

"use client";

import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

type Mode = "signin" | "signup";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setBusy(true);
    const supabase = getSupabaseBrowserClient();

    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;

        if (data.session) {
          router.push(nextPath);
          router.refresh();
        } else {
          setNotice(
            "Account created. Check your email to confirm it, then sign in."
          );
          setMode("signin");
          setPassword("");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;

        router.push(nextPath);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[var(--surface-0)] px-4">
      <div className="w-full max-w-sm">
        {/* ── Brand ── */}
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            TradOS
          </h1>
          <p className="mt-1 text-xs text-[var(--text-tertiary)]">
            Pre-trade behavioural risk terminal
          </p>
        </div>

        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] p-6">
          {/* ── Mode switch ── */}
          <div className="mb-5 flex gap-1 rounded bg-[var(--surface-3)] p-1">
            {(["signin", "signup"] as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setError(null);
                  setNotice(null);
                }}
                className={
                  "flex-1 rounded px-3 py-1.5 text-xs font-semibold transition-colors " +
                  (mode === m
                    ? "bg-[var(--surface-1)] text-[var(--text-primary)]"
                    : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]")
                }
              >
                {m === "signin" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="email"
                className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]"
              >
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@firm.com"
                className="rounded border border-[var(--border-default)] bg-[var(--surface-3)]
                           px-3 py-2 text-sm text-[var(--text-primary)] outline-none
                           placeholder:text-[var(--text-muted)]
                           focus:border-[var(--accent)]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="password"
                className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]"
              >
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={8}
                autoComplete={
                  mode === "signup" ? "new-password" : "current-password"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="rounded border border-[var(--border-default)] bg-[var(--surface-3)]
                           px-3 py-2 text-sm text-[var(--text-primary)] outline-none
                           placeholder:text-[var(--text-muted)]
                           focus:border-[var(--accent)]"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="rounded border border-[var(--risk-crit)] bg-[var(--risk-crit-dim)]
                           px-3 py-2 text-xs text-[var(--risk-crit)]"
              >
                {error}
              </p>
            )}

            {notice && (
              <p
                role="status"
                className="rounded border border-[var(--accent)] bg-[var(--accent-dim)]
                           px-3 py-2 text-xs text-[var(--accent)]"
              >
                {notice}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-1 rounded bg-[var(--accent)] px-4 py-2 text-sm font-semibold
                         text-[var(--surface-0)] transition-colors
                         hover:bg-[var(--accent-hover)]
                         disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy
                ? "Working…"
                : mode === "signin"
                  ? "Sign in"
                  : "Create account"}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-[10px] text-[var(--text-muted)]">
          Behavioural risk scoring for funded traders.
        </p>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[var(--surface-0)]" aria-busy="true" />
      }
    >
      <LoginForm />
    </Suspense>
  );
}

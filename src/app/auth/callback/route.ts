// ============================================================================
// TradOS — Auth Callback
// GET /auth/callback?code=...
// Exchanges the PKCE code from an email confirmation / magic link for a
// session cookie, then redirects into the app.
// ============================================================================

import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/client";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") || "/";

  if (!code) {
    return NextResponse.redirect(
      new URL("/login?error=missing_code", url.origin)
    );
  }

  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    console.error("[TradOS /auth/callback] Exchange failed:", error.message);
    return NextResponse.redirect(
      new URL("/login?error=auth_failed", url.origin)
    );
  }

  return NextResponse.redirect(new URL(next, url.origin));
}

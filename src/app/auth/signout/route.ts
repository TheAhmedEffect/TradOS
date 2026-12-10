// ============================================================================
// TradOS — Sign Out
// POST /auth/signout
// ============================================================================

import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/client";

export async function POST(request: Request) {
  const supabase = await getSupabaseServerClient();
  await supabase.auth.signOut();

  // 303 so the browser follows with GET rather than re-POSTing.
  return NextResponse.redirect(new URL("/login", request.url), { status: 303 });
}

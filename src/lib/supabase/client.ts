// ============================================================================
// TradOS — Supabase Server Clients  (SERVER ONLY)
// Per-request server client + middleware client.
//
// Do NOT import this module from a Client Component: it imports next/headers,
// which is server-only, and doing so pulls it into the browser bundle and
// breaks the build. Client Components use @/lib/supabase/browser instead.
// ============================================================================

import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/types";

// ────────────────────────────────────────────────────────────────────────────
// Environment variables (validated at build time)
// ────────────────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error(
    "Missing Supabase environment variables. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local"
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Server Client (per-request — for Server Components, Route Handlers, Actions)
// ────────────────────────────────────────────────────────────────────────────

export async function getSupabaseServerClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options ?? {})
          );
        } catch {
          // setAll can throw in Server Components (read-only context).
          // Safe to ignore — the middleware handles cookie refresh.
        }
      },
    },
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Middleware Client (for src/middleware.ts — refreshes auth tokens)
// ────────────────────────────────────────────────────────────────────────────

import { type NextRequest, NextResponse } from "next/server";

export function getSupabaseMiddlewareClient(request: NextRequest) {
  let response = NextResponse.next({ request });

  const client = createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options ?? {})
        );
      },
    },
  });

  return { client, response };
}

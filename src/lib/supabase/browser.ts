// ============================================================================
// TradOS — Supabase Browser Client
// Safe to import from Client Components.
//
// Kept separate from client.ts on purpose: that module imports next/headers,
// which is server-only. Importing it from a Client Component pulls the whole
// module into the browser bundle and fails the build.
// ============================================================================

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error(
    "Missing Supabase environment variables. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local"
  );
}

let browserClient: ReturnType<typeof createBrowserClient<Database>> | null =
  null;

/** Singleton browser client — safe for Client Components. */
export function getSupabaseBrowserClient() {
  if (browserClient) return browserClient;
  browserClient = createBrowserClient<Database>(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  );
  return browserClient;
}

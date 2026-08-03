// ============================================================================
// TradOS — Next.js Middleware
// Refreshes Supabase auth session on every request
// ============================================================================

import { type NextRequest } from "next/server";
import { getSupabaseMiddlewareClient } from "@/lib/supabase/client";

export async function middleware(request: NextRequest) {
  const { client, response } = getSupabaseMiddlewareClient(request);

  // Refresh the auth token — this is the primary job of the middleware.
  // getUser() triggers a token refresh if the session is close to expiry.
  await client.auth.getUser();

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all routes except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico, sitemap.xml, robots.txt
     * - Public assets
     */
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};

// ============================================================================
// TradOS — Next.js Middleware
// Refreshes the Supabase auth session and gates unauthenticated access.
// ============================================================================

import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseMiddlewareClient } from "@/lib/supabase/client";

/** Paths reachable without a session. */
const PUBLIC_PATHS = ["/login", "/auth"];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

export async function middleware(request: NextRequest) {
  const { client, response } = getSupabaseMiddlewareClient(request);

  // Refreshes the token if it is close to expiry, and tells us who (if anyone)
  // is signed in. The result is now enforced rather than discarded.
  const {
    data: { user },
  } = await client.auth.getUser();

  const { pathname } = request.nextUrl;

  // Supabase email-confirmation links redirect to the site root carrying a
  // PKCE code. Route it to the callback so it can be exchanged for a session.
  const code = request.nextUrl.searchParams.get("code");
  if (code && pathname !== "/auth/callback") {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/callback";
    return NextResponse.redirect(url);
  }

  // API routes authenticate themselves and must return JSON (401), not an
  // HTML redirect — redirecting them would break fetch() callers.
  if (pathname.startsWith("/api/")) {
    return response;
  }

  // Unauthenticated request for a protected page -> send to login, remembering
  // where they were headed.
  if (!user && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // Already signed in and visiting /login -> go to the terminal.
  if (user && pathname === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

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

import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { trustedOrigins } from "@/server/trustedOrigin";

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api/")) {
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const origin = req.headers.get("origin");
      // Next normalizes 127.0.0.1 to localhost in nextUrl. Honor the configured
      // canonical origin in development too when one is provided.
      const expected = process.env.NODE_ENV === "production" || process.env.NEXTAUTH_URL
        ? trustedOrigins() : [req.nextUrl.origin];
      if (req.headers.get("sec-fetch-site") === "cross-site" || (origin && !expected.includes(origin)) ||
          (!origin && (req.headers.has("cookie") || req.headers.has("sec-fetch-site")))) {
        return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
      }
    }
  } else {
    // The server session callback rechecks current permissions against MongoDB.
    const token = await getToken({ req });
    if (!token?.id) return NextResponse.redirect(new URL("/login", req.url));
    if (pathname.startsWith("/admin") && !token.isAdmin)
      return NextResponse.redirect(new URL("/dashboard", req.url));
  }
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = { matcher: ["/api/:path*", "/dashboard/:path*", "/admin/:path*"] };

import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth/auth.config";

const { auth } = NextAuth(authConfig);

/**
 * Optimistic route guard: bounces visitors without a session cookie to the login
 * page before rendering. The authoritative checks (signature, user existence,
 * session version, room membership) run server-side in every page and API route.
 */
export default auth((request) => {
  if (request.auth?.user?.id) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const url = new URL("/login", request.nextUrl.origin);
  url.searchParams.set("callbackUrl", `${pathname}${search}`);
  return NextResponse.redirect(url);
});

export const config = {
  matcher: ["/dashboard/:path*", "/room/:path*", "/join/:path*"],
};

import { NextResponse } from "next/server";
import { viewerDetails } from "@/lib/community-db";
import { cookieSecurity, refreshSession, SESSION_COOKIE, SESSION_SECONDS, sessionUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const user = sessionUser(request);
  const response = NextResponse.json({ user: user && !user.disabled ? viewerDetails(user.id) : null }, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
  const renewed = user && !user.disabled ? refreshSession(request) : null;
  if (renewed) response.cookies.set(SESSION_COOKIE, renewed.token, {
    httpOnly: true, secure: cookieSecurity(request), sameSite: "lax", path: "/",
    maxAge: SESSION_SECONDS, expires: new Date(renewed.expiresAt),
  });
  return response;
}

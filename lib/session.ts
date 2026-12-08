import "server-only";

import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { PublicUser } from "@/lib/community-types";
import { deleteSession, extendSession, saveSession, userForSession } from "@/lib/community-db";
import { requestOrigin } from "@/lib/request-origin";

export const SESSION_COOKIE = "suieikat_session";
export const GUEST_COOKIE = "suieikat_guest";
export const SESSION_SECONDS = 60 * 60 * 24 * 30;
export const SESSION_RENEW_INTERVAL = 60 * 60;

export function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$32768$8$1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export function verifyPassword(password: string, encoded: string) {
  try {
    const [algorithm, n, r, p, salt, expected] = encoded.split("$");
    if (algorithm !== "scrypt") return false;
    const actual = scryptSync(password, Buffer.from(salt, "base64url"), 64, { N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
    return timingSafeEqual(actual, Buffer.from(expected, "base64url"));
  } catch {
    return false;
  }
}

export function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("base64url");
}

export function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000).toISOString();
  saveSession(tokenHash(token), userId, expiresAt);
  return { token, expiresAt };
}

function cookieValue(request: Request, name: string) {
  const cookie = request.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) {
      try { return decodeURIComponent(value.join("=")); } catch { return null; }
    }
  }
  return null;
}

export function sessionUser(request: Request): PublicUser | null {
  const token = cookieValue(request, SESSION_COOKIE);
  return token ? userForSession(tokenHash(token)) : null;
}

export function destroySession(request: Request) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (token) deleteSession(tokenHash(token));
}

export function refreshSession(request: Request) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return null;
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_SECONDS * 1000).toISOString();
  const renewBefore = new Date(now + (SESSION_SECONDS - SESSION_RENEW_INTERVAL) * 1000).toISOString();
  return extendSession(tokenHash(token), expiresAt, renewBefore, new Date(now).toISOString()) ? { token, expiresAt } : null;
}

export function actorKey(request: Request, viewer: PublicUser | null) {
  if (viewer) return `u:${viewer.id}`;
  const guest = cookieValue(request, GUEST_COOKIE);
  return guest ? `g:${guest}` : null;
}

export function cookieSecurity(request: Request) {
  if (new URL(request.url).protocol === "https:") return true;

  try {
    const origin = requestOrigin(request);
    if (origin.startsWith("https:")) return true;
    // The directly bound LAN endpoint is the only production HTTP exception.
    if (origin === process.env.SITE_LAN_HTTP_ORIGIN) return false;
  } catch {
    return true;
  }

  return process.env.NODE_ENV === "production";
}

import "server-only";
import { isSameOrigin } from "@/lib/request-origin";
export async function readingBody(request: Request) {
  if (!isSameOrigin(request)) throw new Error("ORIGIN");
  if (!request.headers.get("content-type")?.includes("application/json")) throw new Error("JSON_REQUIRED");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("EMPTY");
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 65536) { await reader.cancel(); throw new Error("TOO_LARGE"); } chunks.push(value); }
    const buffer = new Uint8Array(size); let offset = 0; for (const part of chunks) { buffer.set(part, offset); offset += part.length; }
    const value = JSON.parse(new TextDecoder().decode(buffer));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID");
    return value as Record<string, unknown>;
  } finally { reader.releaseLock(); }
}
export const readingHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie" };

import { akinator } from "@/lib/akinator";
import { isSameOrigin } from "@/lib/request-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const COOKIE = "suieikat_aki";
export async function POST(request: Request) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (request.headers.get("sec-fetch-site") === "cross-site" || !isSameOrigin(request)) return Response.json({ error: "请从本站打开游戏。" }, { status: 403, headers });
  if (!request.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "请求格式不正确。" }, { status: 415, headers });
  const reader = request.body?.getReader();
  if (!reader) return Response.json({ error: "请求内容为空。" }, { status: 400, headers });
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.length;
      if (size > 1024) { await reader.cancel(); return Response.json({ error: "请求内容过长。" }, { status: 413, headers }); }
      chunks.push(value);
    }
  } catch { return Response.json({ error: "请求读取失败。" }, { status: 400, headers }); }
  finally { reader.releaseLock(); }
  const buffer = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
  const raw = new TextDecoder().decode(buffer);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return Response.json({ error: "请求格式不正确。" }, { status: 400, headers }); }
  const token = request.headers.get("cookie")?.split(";").map(value => value.trim()).find(value => value.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const result = await akinator.handle(body, token);
  if (result.token) headers.set("Set-Cookie", `${COOKIE}=${result.token}; HttpOnly; SameSite=Strict; Path=/api/akinator; Max-Age=1200${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
  else if (result.body.ended) headers.set("Set-Cookie", `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/api/akinator; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
  if (result.status === 429) headers.set("Retry-After", "60");
  return Response.json(result.body, { status: result.status, headers });
}

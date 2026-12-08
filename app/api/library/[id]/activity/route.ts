import { sessionUser } from "@/lib/session";
import { recordReadingTime } from "@/lib/reading-library";
import { readingBody, readingHeaders } from "@/lib/reading-request";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = sessionUser(request);
  if (!user || user.disabled) return Response.json({ error: "请先登录。" }, { status: 401, headers: readingHeaders });
  try {
    const body = await readingBody(request), { id } = await context.params;
    if (body.accountId !== user.id) throw new Error("账号已变化。");
    if (typeof body.sessionId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.sessionId) || !Number.isSafeInteger(body.elapsed) || Number(body.elapsed) < 0 || Number(body.elapsed) > 86400) throw new Error("无效的阅读时间。");
    return Response.json({ addedSeconds: recordReadingTime(user.id, id, body.sessionId, Number(body.elapsed)) }, { headers: readingHeaders });
  } catch (error) {
    const message = error instanceof Error ? error.message : "记录失败。";
    return Response.json({ error: message === "ORIGIN" ? "请从本站保存阅读记录。" : message }, { status: message === "ORIGIN" ? 403 : message === "TOO_LARGE" ? 413 : message === "BOOK_NOT_FOUND" ? 404 : 400, headers: readingHeaders });
  }
}

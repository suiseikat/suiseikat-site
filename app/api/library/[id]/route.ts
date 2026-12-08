import { sessionUser } from "@/lib/session";
import { getNovelRow } from "@/lib/community-db";
import { readingEntry, saveReadingEntry } from "@/lib/reading-library";
import { readingBody, readingHeaders } from "@/lib/reading-request";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = sessionUser(request);
  if (!user || user.disabled) return Response.json({ error: "请先登录。" }, { status: 401, headers: readingHeaders });
  const { id } = await context.params;
  if (!getNovelRow(id)) return Response.json({ error: "这本书已不在书库中。" }, { status: 404, headers: readingHeaders });
  return Response.json({ entry: readingEntry(user.id, id), accountId: user.id }, { headers: readingHeaders });
}
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = sessionUser(request);
  if (!user || user.disabled) return Response.json({ error: "请先登录。" }, { status: 401, headers: readingHeaders });
  try {
    const { id } = await context.params, body = await readingBody(request);
    if (body.accountId !== user.id) return Response.json({ error: "账号已变化，请重新打开阅读器。" }, { status: 409, headers: readingHeaders });
    if (!Number.isSafeInteger(body.baseVersion) || Number(body.baseVersion) < 0) throw new Error("缺少有效的同步版本。");
    const result = saveReadingEntry(user.id, id, Number(body.baseVersion), body);
    return Response.json(result, { status: result.conflict ? 409 : 200, headers: readingHeaders });
  } catch (error) {
    const message = error instanceof Error ? error.message : "保存失败。";
    return Response.json({ error: message === "ORIGIN" ? "请从本站保存书架。" : message }, { status: message === "ORIGIN" ? 403 : message === "BOOK_NOT_FOUND" ? 404 : message === "TOO_LARGE" ? 413 : 400, headers: readingHeaders });
  }
}

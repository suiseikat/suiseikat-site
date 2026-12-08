import { sessionUser } from "@/lib/session";
import { readingBody } from "@/lib/reading-request";
import { markNotificationRead, messageKey, readNotifications, ThreadError } from "@/lib/message-threads";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
export async function GET(request: Request) {
  const viewer = sessionUser(request);
  if (!viewer || viewer.disabled) return Response.json({ error: "登录后查看自己的消息。" }, { status: 401, headers });
  const limit = Number(new URL(request.url).searchParams.get("limit") ?? 30);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return Response.json({ error: "消息数量不正确。" }, { status: 400, headers });
  return Response.json(readNotifications(viewer, limit), { headers });
}
export async function PATCH(request: Request) {
  const viewer = sessionUser(request);
  if (!viewer || viewer.disabled) return Response.json({ error: "请先登录。" }, { status: 401, headers });
  try {
    const body = await readingBody(request);
    if (body.all === true) markNotificationRead(viewer, null, typeof body.cursor === "number" ? body.cursor : null);
    else markNotificationRead(viewer, messageKey(body.id), null);
    return Response.json({ ok: true }, { headers });
  } catch (error) { return Response.json({ error: error instanceof ThreadError ? error.message : "无法更新消息，请刷新后重试。" }, { status: error instanceof ThreadError ? error.status : 400, headers }); }
}

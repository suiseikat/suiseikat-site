import { actorKey, sessionUser } from "@/lib/session";
import { viewerDetails } from "@/lib/community-db";
import { readingBody } from "@/lib/reading-request";
import { createReplyWithReward, messageKey, readThread, removeReply, ThreadError } from "@/lib/message-threads";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
function failed(error: unknown) { return Response.json({ error: error instanceof ThreadError ? error.message : "对话暂时不可用，请稍后重试。" }, { status: error instanceof ThreadError ? error.status : 500, headers }); }
export async function GET(request: Request, context: Context) {
  try {
    const id = messageKey((await context.params).id), user = sessionUser(request), params = new URL(request.url).searchParams;
    const viewer = user && !user.disabled ? user : null;
    const focus = params.get("focus");
    return Response.json(readThread(id, viewer, actorKey(request, viewer), Number(params.get("offset") ?? 0), focus ? messageKey(focus) : null), { headers });
  } catch (error) { return failed(error); }
}
export async function POST(request: Request, context: Context) {
  const viewer = sessionUser(request);
  if (!viewer || viewer.disabled) return Response.json({ error: "请先登录后再回复。" }, { status: 401, headers });
  let body: Record<string, unknown>;
  try { body = await readingBody(request); } catch { return Response.json({ error: "回复请求无效，请刷新后重试。" }, { status: 400, headers }); }
  try {
    const result = createReplyWithReward(viewer, messageKey((await context.params).id), body.content, body.replyToId, body.clientId);
    return Response.json({ ...result, viewer: viewerDetails(viewer.id) }, { status: 201, headers });
  } catch (error) { return failed(error); }
}
export async function DELETE(request: Request, context: Context) {
  const viewer = sessionUser(request);
  if (!viewer || viewer.disabled) return Response.json({ error: "请先登录。" }, { status: 401, headers });
  let body: Record<string, unknown>;
  try { body = await readingBody(request); } catch { return Response.json({ error: "删除请求无效。" }, { status: 400, headers }); }
  try { removeReply(viewer, messageKey((await context.params).id), messageKey(body.replyId)); return Response.json({ ok: true }, { headers }); }
  catch (error) { return failed(error); }
}

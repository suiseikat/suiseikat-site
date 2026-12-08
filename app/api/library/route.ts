import { sessionUser } from "@/lib/session";
import { readingLibrary } from "@/lib/reading-library";
import { readingHeaders } from "@/lib/reading-request";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const user = sessionUser(request);
  if (!user || user.disabled) return Response.json({ error: "请先登录。" }, { status: 401, headers: readingHeaders });
  return Response.json({ ...readingLibrary(user.id), accountId: user.id }, { headers: readingHeaders });
}

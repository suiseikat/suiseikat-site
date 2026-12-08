import { api, getNeteaseCookie } from "@/lib/netease-music";
import { readingBody } from "@/lib/reading-request";
import { MusicError, musicId, musicFormat, prepareMusicDownload, createMusicTicket, takeMusicTicket, streamMusicFile } from "@/lib/music-search";

export const runtime = "nodejs";
function failure(error: unknown) {
  return Response.json({ error: error instanceof MusicError ? error.message : "下载暂不可用，请稍后重试。" }, { status: error instanceof MusicError ? error.status : 502, headers: { "Cache-Control": "private, no-store" } });
}
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try { body = await readingBody(request); } catch { return Response.json({ error: "下载请求不正确，请刷新后重试。" }, { status: 400 }); }
  try {
    const id = musicId(body.id), format = musicFormat(body.format), cookie = getNeteaseCookie();
    const file = await prepareMusicDownload(path => api(path, cookie), id, format);
    return Response.json(createMusicTicket(file), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return failure(error); }
}
export async function GET(request: Request) {
  try { return await streamMusicFile(takeMusicTicket(new URL(request.url).searchParams.get("ticket")), request.signal); }
  catch (error) { return failure(error); }
}

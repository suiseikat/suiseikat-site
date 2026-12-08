import { api, getNeteaseCookie } from "@/lib/netease-music";
import { MusicError, searchMusic } from "@/lib/music-search";

export const runtime = "nodejs";
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  try {
    const cookie = getNeteaseCookie();
    const result = await searchMusic(path => api(path, cookie), params.get("q") ?? "", Number(params.get("offset") ?? 0));
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof MusicError ? error.message : "网易云接口连接失败，请稍后重试。" }, { status: error instanceof MusicError ? error.status : 502 });
  }
}

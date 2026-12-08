import "server-only";
import { randomBytes } from "node:crypto";

export type MusicFormat = "mp3" | "flac";
export type MusicTrack = { id: number; name: string; artists: string; album: string; cover: string; duration: number };
export type MusicRequest = <T>(path: string) => Promise<T>;
type Song = { id: number; name: string; dt?: number; duration?: number; ar?: { name: string }[]; artists?: { name: string }[]; al?: { name?: string; picUrl?: string }; album?: { name?: string; picUrl?: string } };
type Download = { url?: string | null; type?: string; encodeType?: string; freeTrialInfo?: unknown; size?: number; code?: number };
export class MusicError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function musicId(value: unknown): number {
  if ((typeof value !== "string" && typeof value !== "number") || !/^\d{1,16}$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new MusicError("歌曲编号不正确。");
  return Number(value);
}
export function musicFormat(value: unknown): MusicFormat {
  if (value !== "mp3" && value !== "flac") throw new MusicError("请选择 MP3 或 FLAC 格式。");
  return value;
}
function track(song: Song): MusicTrack {
  const album = song.al ?? song.album;
  return { id: song.id, name: song.name, artists: (song.ar ?? song.artists ?? []).map(artist => artist.name).join(" / ") || "未知歌手", album: album?.name || "未知专辑", cover: /^https?:\/\//.test(album?.picUrl ?? "") ? album!.picUrl!.replace(/^http:/, "https:") : "", duration: song.dt ?? song.duration ?? 0 };
}
export async function searchMusic(request: MusicRequest, query: string, offset: number) {
  const keywords = query.trim();
  if (!keywords || keywords.length > 100 || !Number.isInteger(offset) || offset < 0 || offset > 1000 || offset % 20) throw new MusicError("请输入 1–100 字的歌名或歌手。");
  const result = await request<{ code?: number; result?: { songs?: Song[]; songCount?: number } }>(`/cloudsearch?keywords=${encodeURIComponent(keywords)}&type=1&limit=20&offset=${offset}`);
  if (result.code !== 200) throw new MusicError("音乐搜索暂不可用，请稍后重试。", 502);
  return { tracks: (result.result?.songs ?? []).filter(song => Number.isSafeInteger(song.id) && song.id > 0).slice(0, 20).map(track), total: Math.max(0, result.result?.songCount ?? 0), offset };
}

export function musicCdnUrl(input: string) {
  let url: URL;
  try { url = new URL(input); } catch { throw new MusicError("音乐接口没有返回有效文件。", 502); }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port || !/^(?:[a-z0-9-]+\.)*music\.(?:126|163)\.net$/i.test(url.hostname)) throw new MusicError("音乐接口返回了不支持的文件地址。", 502);
  url.protocol = "https:";
  return url.href;
}
export function musicFileName(name: string, artists: string, format: MusicFormat) {
  const cleaned = `${name} - ${artists}`.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, "-").replace(/[. ]+$/g, "").trim();
  const stem = Array.from(cleaned).slice(0, 120).join("") || "网易云音乐";
  return `${stem}.${format}`;
}
export async function prepareMusicDownload(request: MusicRequest, id: number, format: MusicFormat) {
  const [song, audio] = await Promise.all([
    request<{ songs?: Song[] }>(`/song/detail?ids=${id}`),
    request<{ data?: Download }>(`/song/download/url/v1?id=${id}&level=${format === "flac" ? "lossless" : "exhigh"}&unblock=false`),
  ]);
  const file = audio.data;
  if (!file?.url || (file.code !== undefined && file.code !== 200)) throw new MusicError("当前网易云账号没有这首歌的下载权限，请换一首，或在后台重新登录有权限的账号。", 403);
  if (file.freeTrialInfo) throw new MusicError("接口只返回了试听片段，无法作为完整歌曲下载。", 403);
  const actual = (file.type || file.encodeType || "").toLowerCase();
  if (actual !== format) throw new MusicError(`这首歌暂未提供 ${format.toUpperCase()} 文件，请选择另一种格式。`, 409);
  const info = song.songs?.find(song => song.id === id);
  if (!info) throw new MusicError("没有找到这首歌的资料。", 404);
  const normalized = track(info);
  return { url: musicCdnUrl(file.url), format, filename: musicFileName(normalized.name, normalized.artists, format), size: file.size ?? 0 };
}

type Ticket = Awaited<ReturnType<typeof prepareMusicDownload>> & { expires: number };
const state = globalThis as typeof globalThis & { musicDownloadTickets?: Map<string, Ticket> };
const tickets = state.musicDownloadTickets ??= new Map();
export function createMusicTicket(file: Awaited<ReturnType<typeof prepareMusicDownload>>) {
  for (const [key, value] of tickets) if (value.expires < Date.now()) tickets.delete(key);
  if (tickets.size >= 100) throw new MusicError("当前下载请求较多，请稍后重试。", 429);
  const ticket = randomBytes(24).toString("hex");
  tickets.set(ticket, { ...file, expires: Date.now() + 90_000 });
  return { url: `/api/music/download?ticket=${ticket}`, filename: file.filename, format: file.format, size: file.size };
}
export function takeMusicTicket(key: string | null) {
  const ticket = key && /^[a-f0-9]{48}$/.test(key) ? tickets.get(key) : undefined;
  if (key) tickets.delete(key);
  if (!ticket || ticket.expires < Date.now()) throw new MusicError("下载链接已过期，请重新点击下载。", 410);
  return ticket;
}

/** Stream to the browser with backpressure; never buffer an entire FLAC in memory. */
export async function streamMusicFile(file: Ticket, signal: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, 180_000);
  const cleanup = () => { clearTimeout(timeout); signal.removeEventListener("abort", abort); };
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    if (signal.aborted) throw new Error("aborted");
    let url = file.url;
    let response: Response | undefined;
    for (let redirects = 0; redirects <= 3; redirects++) {
      response = await fetch(musicCdnUrl(url), { redirect: "manual", signal: controller.signal, cache: "no-store" });
      if (response.status < 300 || response.status >= 400) break;
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) break;
      url = new URL(location, url).href;
    }
    const max = 200 * 1024 * 1024;
    if (!response?.ok || !response.body || Number(response.headers.get("content-length")) > max) throw new MusicError("音乐文件暂时无法下载，请重试。", 502);
    reader = response.body.getReader();
    // Reject HTML/error responses or a misleading extension, even if metadata said FLAC.
    let bytes = new Uint8Array(0);
    while (bytes.length < 4) {
      const part = await reader.read();
      if (part.done) break;
      const joined = new Uint8Array(bytes.length + part.value.length);
      joined.set(bytes); joined.set(part.value, bytes.length); bytes = joined;
    }
    const isFlac = bytes && bytes.length >= 4 && String.fromCharCode(...bytes.slice(0, 4)) === "fLaC";
    const isMp3 = bytes && bytes.length >= 3 && (String.fromCharCode(...bytes.slice(0, 3)) === "ID3" || (bytes[0] === 255 && (bytes[1] & 224) === 224));
    if (!bytes.length || (file.format === "flac" ? !isFlac : !isMp3)) throw new MusicError("文件内容与所选格式不符，下载已取消。", 502);
    let size = bytes.length;
    const source = reader;
    const stream = new ReadableStream<Uint8Array>({
      start(control) { control.enqueue(bytes); },
      async pull(control) {
        try {
          const part = await source.read();
          if (part.done) { cleanup(); control.close(); return; }
          size += part.value.length;
          if (size > max) throw new Error("File too large");
          control.enqueue(part.value);
        } catch (error) { cleanup(); controller.abort(); control.error(error); }
      },
      async cancel() { cleanup(); controller.abort(); await source.cancel().catch(() => {}); },
    });
    return new Response(stream, { headers: { "Content-Type": file.format === "flac" ? "audio/flac" : "audio/mpeg", "Content-Disposition": `attachment; filename="music.${file.format}"; filename*=UTF-8''${encodeURIComponent(file.filename).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`)}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    cleanup(); controller.abort(); await reader?.cancel().catch(() => {});
    throw error;
  }
}

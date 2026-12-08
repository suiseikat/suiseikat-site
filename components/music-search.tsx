"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ChevronLeft, ChevronRight, LoaderCircle, Music2, Search } from "lucide-react";
import { notify } from "@/lib/notifications";
import type { MusicFormat, MusicTrack } from "@/lib/music-search";

type Results = { tracks: MusicTrack[]; total: number; offset: number };
function duration(ms: number) { const seconds = Math.floor(ms / 1000); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; }
export function MusicSearch() {
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState("");
  const [format, setFormat] = useState<MusicFormat>("mp3");
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState<number | null>(null);
  const searchRequest = useRef<AbortController | null>(null);
  const downloadRequest = useRef<AbortController | null>(null);
  const downloadFrame = useRef<HTMLIFrameElement>(null);
  useEffect(() => () => { searchRequest.current?.abort(); downloadRequest.current?.abort(); }, []);

  async function search(keywords: string, offset = 0) {
    if (!keywords.trim()) return;
    searchRequest.current?.abort();
    const controller = new AbortController(); searchRequest.current = controller;
    setLoading(true); setError(""); setSearched(keywords.trim());
    try {
      const response = await fetch(`/api/music/search?q=${encodeURIComponent(keywords.trim())}&offset=${offset}`, { signal: controller.signal });
      const data = await response.json() as Results & { error?: string };
      if (!response.ok) throw new Error(data.error || "搜索失败，请重试。");
      if (!controller.signal.aborted) setResults(data);
    } catch (error) {
      if (!controller.signal.aborted) { setError(error instanceof Error ? error.message : "搜索失败，请重试。"); setResults(null); }
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }
  async function download(track: MusicTrack) {
    if (downloadRequest.current) return;
    const controller = new AbortController(); downloadRequest.current = controller;
    setDownloading(track.id); setError("");
    try {
      const response = await fetch("/api/music/download", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: track.id, format }), signal: controller.signal });
      const data = await response.json() as { error?: string; url: string; filename: string };
      if (!response.ok) throw new Error(data.error || "下载失败，请重试。");
      // A same-origin frame keeps server-side file errors out of the current page.
      if (downloadFrame.current) downloadFrame.current.src = data.url;
      notify(`正在获取 ${data.filename}，浏览器收到文件后会开始下载。`, "info");
    } catch (error) { if (!controller.signal.aborted) { const message = error instanceof Error ? error.message : "下载失败，请重试。"; setError(message); notify(message, "error"); } }
    finally { downloadRequest.current = null; if (!controller.signal.aborted) setDownloading(null); }
  }
  function fileResponse() {
    try {
      const text = downloadFrame.current?.contentDocument?.body?.textContent;
      if (text?.startsWith("{")) { const data = JSON.parse(text); if (typeof data.error === "string") { setError(data.error); notify(data.error, "error"); } }
    } catch { /* An attachment has no document to inspect. */ }
  }
  return <div className="music-studio">
    <form className="music-search-form" onSubmit={event => { event.preventDefault(); void search(query); }}>
      <label className="music-query"><Search size={20}/><span className="sr-only">歌名或歌手</span><input value={query} onChange={event => setQuery(event.target.value)} maxLength={100} placeholder="搜索歌名、歌手…" required/></label>
      <button type="submit" className="music-submit">{loading ? <LoaderCircle className="music-spin" size={17}/> : <Search size={17}/>}搜索</button>
    </form>
    <div className="music-toolbar"><div role="group" aria-label="下载格式" className="music-formats">{(["mp3", "flac"] as const).map(value => <button key={value} type="button" aria-pressed={format === value} onClick={() => setFormat(value)}>{value.toUpperCase()}<small>{value === "mp3" ? "通用音质" : "无损音质"}</small></button>)}</div><span>文件以「歌名 - 歌手」命名</span></div>
    <p className="music-permissions">下载与无损音质以网易云账号权限和歌曲提供的格式为准；仅有试听或无权限时会提示。</p>
    {error && <p role="alert" className="music-error">{error}</p>}
    <div aria-live="polite" className="music-results-status">{loading ? "正在搜索…" : results ? `「${searched}」 · ${results.total} 首结果` : ""}</div>
    <div aria-busy={loading} className="music-results">
      {!results && !loading && !error && <div className="music-empty"><Music2 size={40}/><h3>把喜欢的音乐，留在身边。</h3><p>输入歌名或歌手，选择格式后下载。</p><span>SEARCH / DOWNLOAD / KEEP</span></div>}
      {results && !results.tracks.length && <div className="music-empty"><Music2/><p>没有找到歌曲，换个关键词试试。</p></div>}
      {results?.tracks.map((track, index) => <article className="music-track" key={track.id}>
        <span className="music-number">{String(results.offset + index + 1).padStart(2, "0")}</span>
        <div className="music-cover">{track.cover ? <img src={`${track.cover}${track.cover.includes("?") ? "&" : "?"}param=120y120`} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event => { event.currentTarget.style.display = "none"; }}/> : <Music2 size={22}/>}</div>
        <div className="music-track-copy"><h3 title={track.name}>{track.name}</h3><p title={`${track.artists} · ${track.album}`}>{track.artists} <span>· {track.album}</span></p></div>
        <time>{duration(track.duration)}</time><button className="music-download" disabled={downloading !== null} aria-label={`下载 ${track.name} ${format.toUpperCase()}`} onClick={() => void download(track)}>{downloading === track.id ? <LoaderCircle size={17} className="music-spin"/> : <ArrowDownToLine size={17}/>}<span>{downloading === track.id ? "获取中" : format.toUpperCase()}</span></button>
      </article>)}
    </div>
    {results && results.total > 20 && <nav className="music-pagination" aria-label="歌曲搜索翻页"><button disabled={loading || results.offset === 0} onClick={() => void search(searched, Math.max(0, results.offset - 20))}><ChevronLeft size={17}/>上一页</button><span>{results.offset / 20 + 1}</span><button disabled={loading || results.offset + 20 >= results.total || results.offset >= 1000} onClick={() => void search(searched, results.offset + 20)}>下一页<ChevronRight size={17}/></button></nav>}
    <iframe ref={downloadFrame} title="音乐文件下载" className="music-download-frame" onLoad={fileResponse}/>
  </div>;
}

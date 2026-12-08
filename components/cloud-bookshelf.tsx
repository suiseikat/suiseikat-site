"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { BookOpen, Cloud, Heart, History, RefreshCw } from "lucide-react";
import { BookLibraryActions } from "@/components/book-library-actions";
import type { LibrarySummary, ReadingStatus } from "@/lib/reading-types";

const statuses = { want: "想读", reading: "在读", finished: "已读完" };
export function CloudBookshelf({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<(LibrarySummary & { accountId: string }) | null>(null);
  const [guest, setGuest] = useState(false), [busy, setBusy] = useState(true), [error, setError] = useState("");
  const [filter, setFilter] = useState<ReadingStatus | "all" | "favorite">("all");
  const generation = useRef(0);
  const load = useCallback(async (signal?: AbortSignal) => {
    const requestId = ++generation.current;
    try {
      const response = await fetch("/api/library", { cache: "no-store", signal });
      if (signal?.aborted || requestId !== generation.current) return;
      if (response.status === 401) { setGuest(true); setData(null); setError(""); return; }
      if (!response.ok) throw Error("暂时无法读取云书架，你的本地阅读进度仍然保留。");
      const next = await response.json() as LibrarySummary & { accountId: string }; if (signal?.aborted || requestId !== generation.current) return;
      setData(next); setGuest(false); setError("");
    } catch (issue) { if (!signal?.aborted && requestId === generation.current) setError(issue instanceof Error ? issue.message : "读取失败，请重试。"); }
    finally { if (!signal?.aborted && requestId === generation.current) setBusy(false); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => void load(controller.signal);
    const auth = () => { setData(null); setBusy(true); refresh(); };
    refresh(); window.addEventListener("comet:auth-change", auth); window.addEventListener("comet:library-updated", refresh); window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.removeEventListener("comet:auth-change", auth); window.removeEventListener("comet:library-updated", refresh); window.removeEventListener("focus", refresh); };
  }, [load]);
  const entries = data?.entries.filter(entry => filter === "all" || (filter === "favorite" ? entry.favorite : entry.status === filter)) ?? [];
  const recent = data?.entries.filter(entry => entry.lastReadAt).slice(0, compact ? 3 : 8) ?? [];
  return <section className={`cloud-library${compact ? " is-compact" : ""}`} aria-label="我的云端书架">
    <header className="cloud-library-heading"><div><span>YOUR PRIVATE READING SPACE</span><h2>{compact ? "我的阅读轨迹" : "云端书架"}<Cloud size={24} /></h2><p>故事读到哪里，都能接着上次。书架、进度与书签随账号同步。</p></div>{compact ? <Link href="/bookshelf">完整书架 ↗</Link> : <button onClick={() => void load()} aria-label="刷新云书架"><RefreshCw size={17} /></button>}</header>
    {busy && <p role="status">正在整理你的书架…</p>}
    {error && <p role="alert">{error} <button onClick={() => void load()}>重试</button></p>}
    {guest && <div className="cloud-library-empty"><BookOpen size={32} /><h3>给喜欢的故事留一个位置。</h3><p>登录后可在不同设备续读。个人阅读记录仅自己可见。</p><Link href="/login">登录，开启我的书架 →</Link></div>}
    {data && <>
      <div className="reading-stat-grid">{[["书架藏书", data.stats.books, "本"], ["正在阅读", data.stats.reading, "本"], ["已读完成", data.stats.finished, "本"], ["阅读陪伴", Math.floor(data.stats.seconds / 60), "分钟"], ["阅读天数", data.stats.days, "天"]].map(([label, number, unit]) => <article key={String(label)}><small>{label}</small><strong>{number}<em>{unit}</em></strong></article>)}</div>
      {!compact && <><nav className="library-filters" aria-label="筛选我的书架">{(["all", "reading", "want", "finished", "favorite"] as const).map(item => <button key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item === "all" ? "全部" : item === "favorite" ? "我的收藏" : statuses[item]}</button>)}</nav>
      <div className="cloud-book-grid">{entries.map(entry => <article className="cloud-book-card" key={`${entry.novelId}:${entry.version}`}>
        <Link className="cloud-book-cover" href={`/works?read=${entry.novelId}`} aria-label={`继续阅读 ${entry.title}`}><Image src={entry.coverUrl || "/novel-cover-placeholder.webp"} alt="" width={144} height={204} sizes="(max-width:620px) 100px, 144px" />{entry.favorite && <Heart size={15} fill="currentColor" />}</Link>
        <div className="cloud-book-info"><small>{statuses[entry.status]}</small><h3><Link href={`/works?read=${entry.novelId}`}>{entry.title}</Link></h3><p>{entry.author || "佚名"}</p><div className="reading-progress"><i style={{ width: `${entry.progress?.percent ?? 0}%` }} /></div><small>{entry.progress ? `约 ${Math.round(entry.progress.percent ?? 0)}% · ${entry.bookmarks.length} 个书签` : "还未开始阅读"}</small><BookLibraryActions novelId={entry.novelId} initial={entry} accountId={data.accountId} /><Link className="cloud-continue" href={`/works?read=${entry.novelId}`}><BookOpen size={15} />{entry.progress ? "继续阅读" : "开始阅读"} →</Link></div>
      </article>)}</div>{entries.length === 0 && <div className="cloud-library-empty"><p>这里还没有故事，去文库挑一本吧。</p><Link href="/works#library">探索轻小说文库 →</Link></div>}</>}
      <section className="reading-history"><header><History size={18} /><h3>最近阅读</h3><small>仅自己可见</small></header>{recent.length ? recent.map(entry => <Link key={entry.novelId} href={`/works?read=${entry.novelId}`}><span><b>{entry.title}</b><small>约 {Math.round(entry.progress?.percent ?? 0)}% · {entry.bookmarks.length} 个书签</small></span><time>{new Date(entry.lastReadAt!).toLocaleDateString("zh-CN")}</time><span aria-hidden="true">↗</span></Link>) : <p>打开一本书，第一条阅读记录就会出现在这里。</p>}</section>
      {!compact && data.daily.length > 0 && <details className="reading-daily"><summary>最近 30 个阅读日</summary><div>{data.daily.map(day => <span key={day.day}><time>{day.day}</time><b>{day.seconds < 60 ? "不足 1 分钟" : `${Math.floor(day.seconds / 60)} 分钟`}</b></span>)}</div></details>}
      <p className="reading-privacy">阅读时长按页面可见、近期有操作的时间估算；闲置或后台不计时。离线阅读先保存于本机，联网后续传进度。</p>
    </>}
  </section>;
}

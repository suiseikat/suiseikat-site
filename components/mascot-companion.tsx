"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, Heart, History, Shuffle, VolumeX, X } from "lucide-react";
import Link from "next/link";
import type { LibraryEntry } from "@/lib/reading-types";
import { companionGreeting, MASCOT_ENABLED_KEY, parseRecentReading, pickCompanionNovel, READING_ACTIVITY_EVENT, RECENT_READING_KEY, type CompanionNovel, type RecentReading } from "@/lib/mascot-companion";

export function MascotCompanion() {
  const pathname = usePathname(), router = useRouter(), panelId = useId();
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("你好呀，我是小站的陪伴看板娘。");
  const [recent, setRecent] = useState<RecentReading | null>(null);
  const [recommendation, setRecommendation] = useState<CompanionNovel | null>(null);
  const [affection, setAffection] = useState(0);
  const [mood, setMood] = useState(0), [cloudRecent, setCloudRecent] = useState(false);
  const sprites = ["/mascot-companion-v2.webp", "/mascot-companion-happy.webp", "/mascot-companion-shy.webp", "/mascot-companion-reading.webp"];
  const root = useRef<HTMLElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const controller = useRef<AbortController | null>(null);
  const catalog = useRef<CompanionNovel[] | null>(null);

  const loadRecent = useCallback(() => {
    try { const account = localStorage.getItem("reading:active-account"); setRecent(parseRecentReading(localStorage.getItem(account ? `${RECENT_READING_KEY}:user:${account}` : RECENT_READING_KEY))); setCloudRecent(false); } catch { setRecent(null); }
  }, []);
  useEffect(() => {
    const sync = () => {
      try { setEnabled(localStorage.getItem(MASCOT_ENABLED_KEY) !== "false"); } catch { setEnabled(true); }
      loadRecent();
    };
    const frame = requestAnimationFrame(sync);
    window.addEventListener("comet:mascot-preference", sync);
    window.addEventListener("storage", sync);
    window.addEventListener(READING_ACTIVITY_EVENT, loadRecent);
    return () => {
      cancelAnimationFrame(frame); controller.current?.abort();
      window.removeEventListener("comet:mascot-preference", sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener(READING_ACTIVITY_EVENT, loadRecent);
    };
  }, [loadRecent]);
  useEffect(() => {
    if (!open) return;
    const cloudRequest = new AbortController();
    const refresh = () => void fetch("/api/library", { cache: "no-store", signal: cloudRequest.signal }).then(async response => {
      if (response.status === 401) { setRecent(null); loadRecent(); return; }
      if (!response.ok) return;
      const data = await response.json() as { entries: LibraryEntry[] };
      const latest = data.entries.find(item => item.lastReadAt);
      setRecent(latest ? { id: latest.novelId, title: latest.title, at: Date.parse(latest.lastReadAt!) } : null); setCloudRecent(true);
    }).catch(() => undefined);
    refresh();
    window.addEventListener("comet:library-updated", refresh);
    window.addEventListener("comet:auth-change", refresh);
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    };
    const frame = requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>(".companion-close")?.focus({ preventScroll: true }));
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { cloudRequest.abort(); window.removeEventListener("comet:library-updated", refresh); window.removeEventListener("comet:auth-change", refresh); cancelAnimationFrame(frame); document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open, loadRecent]);
  useEffect(() => {
    const update = () => { catalog.current = null; };
    window.addEventListener("novels-updated", update);
    return () => window.removeEventListener("novels-updated", update);
  }, []);

  const greet = () => { loadRecent(); setMood(value => (value + 1) % 4); setAffection(value => value + 1); setMessage(companionGreeting(new Date().getHours())); setOpen(true); };
  const pet = () => {
    setAffection(value => value + 1);
    setMood(affection % 2 ? 2 : 1);
    setMessage(["收到摸摸啦。今天也有一点小开心。", "猫耳没有偷偷动哦……好吧，被你发现了。", "别急着赶路，喜欢的那一页可以多停一会儿。"][affection % 3]);
  };
  const recommend = async () => {
    if (busy) return;
    setBusy(true);
    setMood(3);
    controller.current?.abort();
    const request = new AbortController(); controller.current = request;
    try {
      if (!catalog.current) {
        const response = await fetch("/api/novels", { cache: "no-store", signal: request.signal });
        if (!response.ok) throw new Error("catalog unavailable");
        const data = await response.json() as { novels?: CompanionNovel[]; unavailable?: boolean };
        if (data.unavailable || !Array.isArray(data.novels)) throw new Error("catalog unavailable");
        catalog.current = data.novels;
      }
      if (request.signal.aborted) return;
      const novel = pickCompanionNovel(catalog.current, recommendation?.id);
      setRecommendation(novel);
      setMessage(novel ? `今天抽到的是《${novel.title}》。要不要一起打开看看？` : "书架还在等新故事。等有书入库，我再推荐给你。");
    } catch {
      if (!request.signal.aborted) setMessage("暂时没有拿到书单，稍后再问我一次吧。");
    } finally { if (!request.signal.aborted) setBusy(false); }
  };
  const read = (id: string) => {
    setOpen(false);
    if (pathname === "/works") window.dispatchEvent(new CustomEvent("comet:open-book", { detail: { id, read: true } }));
    else router.push(`/works?read=${encodeURIComponent(id)}`);
  };
  const hide = () => {
    setOpen(false); setEnabled(false);
    try { localStorage.setItem(MASCOT_ENABLED_KEY, "false"); } catch { /* Optional storage. */ }
    window.dispatchEvent(new Event("comet:mascot-preference"));
  };
  if (!enabled || pathname?.startsWith("/creative/") || pathname === "/companion" || pathname?.startsWith("/admin") || pathname === "/media" || ["/login", "/register", "/reset-password"].includes(pathname)) return null;
  return <aside ref={root} className="mascot-companion" data-open={open} aria-label="小站看板娘">
    {open && <section className="companion-panel" id={panelId} role="region" aria-label="和看板娘聊一会儿">
      <header><span><i /> SUISEI · COMPANION</span><button className="companion-close" aria-label="收起看板娘对话" onClick={() => { setOpen(false); trigger.current?.focus(); }}><X size={16} /></button></header>
      <h2>今天，也陪你一小会儿。</h2>
      <p className="companion-message" role="status" aria-live="polite">{message}</p>
      <div className="companion-actions"><button onClick={pet}><Heart size={15} />摸摸头</button><button disabled={busy} onClick={() => void recommend()}><Shuffle size={15} />{busy ? "正在选书…" : "推荐一本"}</button></div>
      {recommendation && <button className="companion-book" onClick={() => read(recommendation.id)}><BookOpen size={18} /><span><small>一起读这本</small><b>{recommendation.title}</b></span><span aria-hidden="true">↗</span></button>}
      {recent && <button className="companion-book" onClick={() => read(recent.id)}><History size={18} /><span><small>接着上次 · {cloudRecent ? "云端书架" : "此浏览器"}</small><b>{recent.title}</b></span><span aria-hidden="true">↗</span></button>}
      <Link className="companion-library-link" href="/companion" onClick={() => setOpen(false)}>去看板娘的小房间 ↗</Link>
      <Link className="companion-library-link" href="/bookshelf" onClick={() => setOpen(false)}>我的云端书架与阅读记录 →</Link>
      {!recent && <small className="companion-hint">打开一本小说后，这里会记住你的续读入口。</small>}
      <footer><span>轻声陪伴，不打扰阅读</span><button onClick={hide}><VolumeX size={13} />隐藏 · 可在控制中心恢复</button></footer>
    </section>}
    <button ref={trigger} type="button" className="companion-character" aria-label={open ? "点击看板娘切换表情" : "和看板娘聊一会儿"} aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={greet}>
      <img key={affection} className={affection ? "companion-sprite is-happy" : "companion-sprite"} src={sprites[mood]} onError={event => { event.currentTarget.src = sprites[0]; }} alt={`${["招手", "开心猫爪", "害羞", "抱书阅读"][mood]}的银发猫耳 Q 版看板娘`} width={144} height={176} draggable={false} />
      <span className="companion-tag">{open ? "点我换表情" : "来聊一会儿"}<i aria-hidden="true">✦</i></span>
    </button>
  </aside>;
}

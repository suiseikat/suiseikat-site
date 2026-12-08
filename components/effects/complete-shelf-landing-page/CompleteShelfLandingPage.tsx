"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ShelfNovel } from "@/lib/complete-shelf-document";

type Props = { novels: ShelfNovel[]; onSelect: (novel: ShelfNovel) => void; paused?: boolean };
type SceneWindow = Window & { __suiseiShelf?: { dispose: () => void } | null };

export function CompleteShelfLandingPage({ novels, onSelect, paused = false }: Props) {
  const section = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const progress = useRef(0);
  const active = useRef(false);
  const ready = useRef(false);
  const pauseScene = useRef(paused);
  const current = useRef({ novels, onSelect });
  const lastActive = useRef<boolean | null>(null);
  const lastProgress = useRef(-1);
  const [started, setStarted] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [attempt, setAttempt] = useState(0);
  const signature = JSON.stringify(novels);
  const count = novels.length;
  useEffect(() => { current.current = { novels, onSelect }; }, [novels, onSelect]);

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    // Prepare while the title is at rest, rather than compiling shaders on entry.
    let idle = 0;
    let timer = 0;
    const start = () => { setStarted(true); observer.disconnect(); };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) start();
    });
    observer.observe(element);
    timer = window.setTimeout(() => {
      if ("requestIdleCallback" in window) idle = window.requestIdleCallback(start, { timeout: 1500 });
      else start();
    }, 250);
    return () => { observer.disconnect(); clearTimeout(timer); if (idle) window.cancelIdleCallback(idle); };
  }, []);

  const post = useCallback((data: Record<string, unknown>) => {
    frame.current?.contentWindow?.postMessage({ type: "suisei-shelf-host", ...data }, window.location.origin);
  }, []);
  useEffect(() => {
    pauseScene.current = paused;
    const next = active.current && !paused;
    if (ready.current && lastActive.current !== next) {
      lastActive.current = next;
      post({ action: "active", active: next });
    }
  }, [paused, post]);

  const sync = useCallback(() => {
    const element = section.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const vh = window.innerHeight;
    const distance = Math.max(1, element.offsetHeight - vh);
    progress.current = Math.min(1, Math.max(0, -rect.top / distance));
    active.current = rect.top < vh && rect.bottom > 0;
    if (ready.current) {
      if (active.current && lastProgress.current !== progress.current) {
        lastProgress.current = progress.current;
        post({ action: "progress", progress: progress.current });
      }
      const next = active.current && !pauseScene.current;
      if (lastActive.current !== next) {
        lastActive.current = next;
        post({ action: "active", active: next });
      }
    }
  }, [post]);

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    let raf = 0;
    const measure = () => {
      // Same sticky vertical-scroll contract as the old horizontal track.
      const distance = Math.max(window.innerHeight * .65, Math.max(0, count - 1) * Math.max(240, window.innerWidth * .36));
      element.style.height = `${window.innerHeight + distance}px`;
      sync();
    };
    const scroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; sync(); }); };
    measure();
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("resize", measure);
      cancelAnimationFrame(raf);
    };
  }, [count, sync]);

  useEffect(() => {
    if (!started) return;
    ready.current = false;
    lastActive.current = null; lastProgress.current = -1;
    const timeout = window.setTimeout(() => setAvailable(false), 30000);
    const currentFrame = frame.current;
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== currentFrame?.contentWindow || event.data?.type !== "suisei-shelf") return;
      const message = event.data as { action: string; delta?: number; index?: number; id?: string };
      if (message.action === "ready") {
        clearTimeout(timeout); ready.current = true; setAvailable(true); sync();
      } else if (message.action === "fallback") {
        clearTimeout(timeout); ready.current = false; setAvailable(false); post({ action: "active", active: false });
      } else if (message.action === "wheel" && Number.isFinite(message.delta)) {
        window.scrollBy({ top: Math.max(-window.innerHeight * 2, Math.min(window.innerHeight * 2, message.delta!)), behavior: "instant" });
      } else if (message.action === "select" && Number.isInteger(message.index) && section.current) {
        const index = Math.min(Math.max(0, message.index!), Math.max(0, count - 1));
        const top = window.scrollY + section.current.getBoundingClientRect().top;
        const range = section.current.offsetHeight - window.innerHeight;
        window.scrollTo({ top: top + index / Math.max(1, count - 1) * range, behavior: "instant" });
      } else if (message.action === "open") {
        const novel = current.current.novels.find(novel => novel.id === message.id);
        if (novel) current.current.onSelect(novel);
      }
    };
    window.addEventListener("message", receive);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
      ready.current = false;
      try { (currentFrame?.contentWindow as SceneWindow | null)?.__suiseiShelf?.dispose(); } catch { /* Frame already unloaded. */ }
    };
  }, [signature, attempt, count, started, sync, post]);

  return <section className="complete-shelf-section" id="shelf" ref={section} aria-label="物語の棚：推荐小说书架">
    <div className="complete-shelf-sticky">
      {started && available !== false && <iframe key={`${signature}:${attempt}`} ref={frame} src="/api/novels/shelf" title="物語の棚 · 3D 小说书架"
        sandbox="allow-downloads allow-forms allow-modals allow-popups allow-same-origin allow-scripts" loading="eager"
        className="complete-shelf-frame" tabIndex={0}
        onError={() => setAvailable(false)} />}
      {available === false && <div className="complete-shelf-fallback">
        <header><small>02 / SELECTED STORIES</small><h2>物語の棚</h2><p>3D 书架暂不可用，仍可选择小说阅读。</p>
          <button onClick={() => { setAvailable(null); setAttempt(value => value + 1); }}>重试 3D 书架</button></header>
        <div className="complete-shelf-fallback-books">{novels.length ? novels.map(novel => <button key={novel.id} onClick={() => onSelect(novel)}>
          <img src={novel.coverUrl || "/novel-cover-placeholder.webp"} alt={`${novel.title}封面`} onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = "/novel-cover-placeholder.webp"; }} />
          <span>{novel.title}</span></button>) : <p>等待故事入库。</p>}</div>
      </div>}
    </div>
  </section>;
}

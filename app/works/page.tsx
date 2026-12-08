"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowRight, BookOpen, Search, X } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { AccordionGallery, GlideSelect } from "@/components/orbit-micro-ui";
import { leaveBorderGlow, moveBorderGlow } from "@/components/border-glow";
import { novelDownloadName } from "@/lib/novel-download";
import { encounterForVisit } from "@/lib/book-encounter";
import { notify } from "@/lib/notifications";
import { BookLibraryActions } from "@/components/book-library-actions";
import "./reader-load.css";

const PLACEHOLDER = "/novel-cover-placeholder.webp";
const CompleteShelfLandingPage = dynamic(() => import("@/components/effects/complete-shelf-landing-page/CompleteShelfLandingPage").then(module => module.CompleteShelfLandingPage), { ssr: false });
const NovelReader = lazy(() => import("@/components/novel-reader").then(
  module => ({ default: module.NovelReader }),
  () => ({ default: ReaderLoadFailed }),
));

function ReaderLoadDialog({ onClose, novelId }: { onClose: () => void; novelId?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const retry = () => {
    if (!novelId) return;
    const url = new URL(window.location.href);
    url.searchParams.set("read", novelId);
    window.location.assign(url);
  };
  return <dialog
    ref={ref}
    className="reader-load-dialog"
    aria-label="阅读器"
    onCancel={event => { event.preventDefault(); onClose(); }}
  >
    <p role="status">{novelId ? "阅读器暂时无法加载，可以刷新后重试。" : "正在打开阅读器…"}</p>
    <div>
      <button type="button" onClick={onClose}>返回书库</button>
      {novelId && <button type="button" onClick={retry}>刷新重试</button>}
    </div>
  </dialog>;
}

function ReaderLoadFailed({ novelId, onClose }: { novelId: string; onClose: () => void }) {
  return <ReaderLoadDialog novelId={novelId} onClose={onClose} />;
}

export type Novel = {
  id: string; title: string; author: string; kana: string; genre: string; description: string;
  format: string; coverUrl: string | null; fileUrl: string; featured: boolean; createdAt: string;
};

function CoverImage({ url, sizes }: { url: string | null; sizes: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = !url || failedUrl === url ? PLACEHOLDER : url;
  return <Image src={src} alt="" fill sizes={sizes} loading="lazy" onError={() => setFailedUrl(url)} />;
}

function Cover({ novel, className = "" }: { novel: Novel | null; className?: string }) {
  return <div className={`novel-cover ${className}`} aria-label={novel ? `${novel.title} 封面` : "封面"}>
    <CoverImage url={novel?.coverUrl ?? null} sizes={className.includes("book-dialog") ? "(max-width: 620px) 180px, 360px" : "(max-width: 620px) 45vw, 220px"} />
  </div>;
}

function BookDialog({ novel, close, onRead }: { novel: Novel; close: () => void; onRead: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const returnTo = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(); }
      if (event.key !== "Tab") return;
      const controls = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]');
      if (!controls?.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", keydown);
      if (returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus({ preventScroll: true });
    };
  }, [close]);
  return <div ref={dialog} className="book-dialog-backdrop" role="dialog" aria-modal="true" aria-label={`${novel.title} 详情`} onMouseDown={(event) => event.target === event.currentTarget && close()}>
    <article className="book-dialog"><button className="book-dialog-close" onClick={close} aria-label="关闭"><X /></button><div className="book-dialog-cover-wrap"><Cover novel={novel} className="book-dialog-cover" /></div><div className="book-dialog-copy"><small>{novel.format.toUpperCase()} / LIBRARY</small><p className="book-dialog-kana">{novel.kana || novel.genre || "轻小说"}</p><h2>{novel.title}</h2><div className="book-dialog-meta"><span>{novel.author || "佚名"}</span><span>{novel.genre || "轻小说"}</span><span>{novel.featured ? "推荐中" : "已入库"}</span></div><div className="book-dialog-desc"><p>{novel.description || "这本书还没有简介。"}</p></div><BookLibraryActions novelId={novel.id} /><div className="book-dialog-actions"><button className="start-reading border-glow-action" onPointerMove={moveBorderGlow} onPointerLeave={leaveBorderGlow} onClick={onRead}><BookOpen /> 在线阅读</button><a className="download-book" href={novel.fileUrl} download={novelDownloadName(novel.title, novel.format)}><ArrowRight /> 下载文件</a></div></div></article>
  </div>;
}

/** 小说墙：把封面铺成倾斜的连续网格，两份内容首尾相接无缝滚动。 */
function NovelWall({ novels, darkenRef }: { novels: Novel[]; darkenRef: React.RefObject<HTMLDivElement | null> }) {
  const [count, setCount] = useState(48);
  const gridRef = useRef<HTMLDivElement | null>(null);

  // 每个副本都必须至少铺满可视高度，否则滚动到末尾会露出空白。
  useEffect(() => {
    const measure = () => {
      const grid = gridRef.current;
      if (!grid) return;
      const columns = getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length || 8;
      const firstCell = grid.firstElementChild as HTMLElement | null;
      const cellHeight = firstCell?.getBoundingClientRect().height ?? 240;
      const gap = Number.parseFloat(getComputedStyle(grid).rowGap) || 14;
      const visible = grid.parentElement?.parentElement?.getBoundingClientRect().height ?? window.innerHeight;
      const rows = Math.ceil(visible / (cellHeight + gap)) + 2;
      setCount(Math.max(48, columns * rows));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [novels.length]);

  const cells = useMemo(() => {
    // The wall is decoration, not the complete catalog. Keep decoded cover memory bounded.
    const base: Array<Novel | null> = novels.length ? novels.slice(0, 16) : new Array(12).fill(null);
    const target = count;
    return Array.from({ length: target }, (_, index) => base[index % base.length]);
  }, [novels, count]);

  return <div className="novel-wall-fixed" aria-hidden="true">
    <div className="novel-wall-tilt">
      <div className="novel-wall-track">
        {[0, 1].map((copy) => <div className="novel-wall-grid" ref={copy === 0 ? gridRef : undefined} key={copy}>{cells.map((novel, index) => <div className="novel-wall-cell" key={`${copy}-${index}`}><WallCover novel={novel} /></div>)}</div>)}
      </div>
    </div>
    <div className="novel-wall-darken" ref={darkenRef} />
  </div>;
}

function WallCover({ novel }: { novel: Novel | null }) {
  return <CoverImage url={novel?.coverUrl ?? null} sizes="180px" />;
}

export default function WorksPage() {
  const [novels, setNovels] = useState<Novel[]>([]);
  const [encounters, setEncounters] = useState<Novel[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<Novel | null>(null);
  const [reading, setReading] = useState<Novel | null>(null);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("全部");
  const [sort, setSort] = useState<"newest" | "oldest" | "title" | "author">("newest");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/novels", { cache: "no-store" });
      const data = await response.json() as { novels?: Novel[] };
      setNovels(data.novels ?? []);
      setEncounters(encounterForVisit(data.novels ?? []));
    } catch {
      setNovels([]);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => {
    const refresh = () => { void load(); };
    window.addEventListener("novels-updated", refresh);
    return () => window.removeEventListener("novels-updated", refresh);
  }, [load]);

  // 第二页推荐：优先取管理员标记为推荐的书，没有标记时展示全部。
  const featured = useMemo(() => novels.filter((novel) => novel.featured), [novels]);
  const shelf = featured.length ? featured : novels;
  const genres = useMemo(() => ["全部", ...Array.from(new Set(novels.map((novel) => novel.genre).filter(Boolean)))], [novels]);
  const filtered = useMemo(() => {
    const list = novels.filter((novel) => (genre === "全部" || novel.genre === genre) && `${novel.title}${novel.author}${novel.kana}`.toLowerCase().includes(query.toLowerCase()));
    return list.sort((left, right) => {
      if (sort === "oldest") return new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
      if (sort === "title") return left.title.localeCompare(right.title, "zh-CN", { numeric: true });
      if (sort === "author") return (left.author || "佚名").localeCompare(right.author || "佚名", "zh-CN", { numeric: true });
      return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
    });
  }, [novels, genre, query, sort]);
  const recent = useMemo(() => novels.slice(0, 8), [novels]);
  useEffect(() => {
    if (!loaded) return;
    const openBook = (id: unknown) => {
      if (typeof id !== "string") return;
      const novel = novels.find(item => item.id === id);
      if (novel) { setSelected(null); setReading(novel); }
      else notify("这本书暂时不在书库中，可以换一本看看。", "info");
    };
    const receive = (event: Event) => openBook((event as CustomEvent<{ id?: unknown }>).detail?.id);
    window.addEventListener("comet:open-book", receive);
    const frame = requestAnimationFrame(() => {
      const url = new URL(window.location.href);
      const id = url.searchParams.get("read");
      if (!id) return;
      openBook(id);
      url.searchParams.delete("read");
      window.history.replaceState(window.history.state, "", url);
    });
    return () => { cancelAnimationFrame(frame); window.removeEventListener("comet:open-book", receive); };
  }, [loaded, novels]);

  const heroRef = useRef<HTMLElement | null>(null);
  const titleRef = useRef<HTMLDivElement | null>(null);
  const charRef = useRef<HTMLImageElement | null>(null);
  const darkenRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;

    let raf = 0;
    let lastProgress = -1;
    let lastPaused: boolean | null = null;
    const library = hero.closest<HTMLElement>(".novel-library");
    const cue = hero.querySelector<HTMLElement>(".novel-scroll-cue");
    const seg = (p: number, from: number, to: number) => Math.min(1, Math.max(0, (p - from) / (to - from)));
    const render = () => {
      raf = 0;
      const vh = window.innerHeight;

      // ---- 第一页过渡：封面墙保持固定，黑色背景从底边柔和抬升 ----
      const heroRect = hero.getBoundingClientRect();
      const heroTotal = hero.offsetHeight - vh;
      const hp = heroTotal > 0 ? Math.min(1, Math.max(0, -heroRect.top / heroTotal)) : 0;
      // Keep the wall in place, but don't animate hundreds of covered tiles behind the shelf.
      const wallPaused = hp > .01 || Boolean(selected || reading) || document.hidden;
      if (lastPaused !== wallPaused) {
        library?.setAttribute("data-wall-paused", String(wallPaused));
        lastPaused = wallPaused;
      }
      // Once the hero has left, don't invalidate its styles on every shelf scroll.
      if (lastProgress === hp) return;
      lastProgress = hp;
      const t1 = seg(hp, 0.18, 0.72);
      if (titleRef.current) {
        titleRef.current.style.transform = `translateY(calc(-50% - ${t1 * 75}vh)) rotate(-1deg)`;
        titleRef.current.style.opacity = String(1 - t1);
      }
      const t2 = seg(hp, 0.16, 0.68);
      if (charRef.current) {
        charRef.current.style.transform = `translateY(${-t2 * 60}vh)`;
        charRef.current.style.opacity = String(1 - t2);
      }
      if (cue) cue.style.opacity = String(1 - t1);
      const t4 = seg(hp, 0.08, 0.92);
      if (darkenRef.current) darkenRef.current.style.setProperty("--transition-offset", `${(1 - t4) * 100}%`);

    };

    const onScroll = () => { if (raf) return; raf = window.requestAnimationFrame(render); };
    const onResize = () => { render(); };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onScroll);
    render();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [novels.length, selected, reading]);

  const total = String(novels.length).padStart(3, "0");

  return <main className="novel-library">
    <NovelWall novels={novels} darkenRef={darkenRef} />

    <section className="novel-hero" id="novel-top" ref={heroRef}>
      <div className="hero-sticky">
        <div className="novel-title-card" ref={titleRef}><small>SUISEI / A COLLECTION OF STORIES</small><h1><span>ライト</span><span>ノベル</span></h1><b>轻小说文库</b><p>LIGHT NOVEL LIBRARY<br />VOL. 001 — {total}</p></div>
        <img
          className="novel-hero-character"
          ref={charRef}
          src="/novel-mascot-full.webp"
          alt="银白猫耳、黑红服装的网站看板娘"
          fetchPriority="high"
          decoding="async"
          onError={event => {
            if (event.currentTarget.getAttribute("src") !== "/novel-mascot-full.png") {
              event.currentTarget.src = "/novel-mascot-full.png";
            }
          }}
        />
        <a className="novel-scroll-cue" href="#shelf"><span>SCROLL TO BROWSE</span><ArrowDown /></a>
      </div>
    </section>

    {loaded && <CompleteShelfLandingPage novels={shelf} paused={Boolean(selected || reading)} onSelect={novel => setSelected(shelf.find(item => item.id === novel.id) ?? null)} />}

    <section className="novel-catalog" id="catalog"><div className="catalog-background" aria-hidden="true" /><div className="catalog-window">
      <aside className="catalog-sidebar">
        <div className="catalog-brand"><div className="catalog-monogram">文</div><span>LIGHT NOVEL<br />LIBRARY</span></div>
        <section className="recent-reading"><header><b>最近入库</b><small>NEW</small></header>
          {recent.length ? recent.map((novel) => <button onClick={() => setSelected(novel)} key={novel.id}><Cover novel={novel} /><span><b>{novel.title}</b><small>{novel.author || "佚名"}</small></span><small>↗</small></button>) : <p className="catalog-empty">还没有收录小说。</p>}
        </section>
      </aside>
      <div className="catalog-main">
        <div className="catalog-toolbar">
          <label><Search aria-hidden="true" /><input aria-label="搜索书名或作者" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索书名、作者…" /></label>
          <div className="catalog-recent-updated"><span>RECENT UPDATES</span><b>最近更新</b></div>
          <nav>{genres.slice(0, 5).map((item) => <button className={genre === item ? "is-active" : ""} onClick={() => setGenre(item)} key={item}>{item}</button>)}</nav>
          <div className="catalog-user"><span>文</span><b>文库收藏<small>{total} STORIES</small></b></div>
        </div>
        <div className="catalog-mobile-recent">{recent.map((novel) => <button onClick={() => setSelected(novel)} key={novel.id}><Cover novel={novel} /><span>{novel.title}</span></button>)}</div>
        {novels.length > 1 && <section className="orbit-recommendations"><header><span>DISCOVER / 展开书页</span><h3>偶遇一本书。</h3></header><AccordionGallery items={encounters.map(novel => ({id:novel.id,title:novel.title,image:novel.coverUrl || PLACEHOLDER,caption:novel.author || "佚名"}))} onPick={id => setSelected(novels.find(novel => novel.id === id) ?? null)} /></section>}
        <div className="catalog-all-heading"><div><h3>全部小说</h3><span>{String(filtered.length).padStart(2, "0")} TITLES</span></div><div className="catalog-sort">SORT BY<GlideSelect label="小说排序" value={sort} onChange={value => setSort(value as typeof sort)} options={[{value:"newest",label:"最新加入"},{value:"oldest",label:"最早加入"},{value:"title",label:"按书名"},{value:"author",label:"按作者"}]} /></div></div>
        {filtered.length
          ? <div className="catalog-grid catalog-grid-all">{filtered.map((novel) => <button className="catalog-book" onClick={() => setSelected(novel)} key={novel.id}><Cover novel={novel} /><div><small>{novel.genre || "轻小说"}</small><h3>{novel.title}</h3><p>{novel.author || "佚名"}</p></div></button>)}</div>
          : <p className="catalog-empty">{!loaded ? "正在载入文库…" : novels.length ? "没有找到匹配的故事，试试其他书名或作者。" : "故事正在整理中，稍后再来看看。"}</p>}
      </div>
    </div></section>

    {selected && <BookDialog novel={selected} close={() => setSelected(null)} onRead={() => { setReading(selected); setSelected(null); }} />}
    {reading && <Suspense fallback={<ReaderLoadDialog onClose={() => setReading(null)} />}>
      <NovelReader novelId={reading.id} title={reading.title} fileUrl={reading.fileUrl} onClose={() => setReading(null)} />
    </Suspense>}
  </main>;
}

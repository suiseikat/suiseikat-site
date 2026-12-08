"use client";
import { useEffect, useRef, useState } from "react";
import { parseWallpaperAppearance, wallpaperMobileFocus, wallpaperParallax, wallpaperPolicy, WALLPAPER_APPEARANCE_KEY, WALLPAPER_POSTER, WALLPAPER_PREFERENCE_EVENT, WALLPAPER_PREFERENCE_KEY, type WallpaperPreference } from "@/lib/wallpaper";

type Connection = EventTarget & { saveData?: boolean };
const backdropSelector = ".novel-reader,.editorial-menu,[data-slot='sheet-overlay'],[data-slot='dialog-overlay']";

export function AmbientWallpaper({ variant = "home" }: { variant?: "home" | "bookshelf" }) {
  const root = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null);
  const backdropBlocked = useRef(false);
  const [policy, setPolicy] = useState(() => wallpaperPolicy("static", false, false, false, false));
  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)"), fine = matchMedia("(pointer: fine)"), narrow = matchMedia("(max-width: 700px)");
    const connection = (navigator as Navigator & { connection?: Connection }).connection;
    const update = () => {
      let preference: WallpaperPreference = "dynamic";
      let appearanceRaw: string | null = null;
      try { if (localStorage.getItem(WALLPAPER_PREFERENCE_KEY) === "static") preference = "static"; appearanceRaw = localStorage.getItem(WALLPAPER_APPEARANCE_KEY); } catch { /* Optional storage. */ }
      const appearance = parseWallpaperAppearance(appearanceRaw);
      root.current?.style.setProperty("--wallpaper-brightness", `${appearance.brightness}%`);
      root.current?.style.setProperty("--wallpaper-blur", `${appearance.blur}px`);
      if (root.current) root.current.dataset.blurred = String(appearance.blur > 0);
      if (root.current) root.current.dataset.adjusted = String(appearance.brightness !== 100 || appearance.blur > 0);
      const next = wallpaperPolicy(preference, reduced.matches, Boolean(connection?.saveData), fine.matches, narrow.matches);
      setPolicy(current => current.motion === next.motion && current.parallax === next.parallax && current.source === next.source ? current : next);
    };
    const initial = requestAnimationFrame(update);
    for (const media of [reduced, fine, narrow]) media.addEventListener("change", update);
    connection?.addEventListener("change", update);
    window.addEventListener(WALLPAPER_PREFERENCE_EVENT, update); window.addEventListener("storage", update);
    return () => {
      cancelAnimationFrame(initial);
      for (const media of [reduced, fine, narrow]) media.removeEventListener("change", update);
      connection?.removeEventListener("change", update);
      window.removeEventListener(WALLPAPER_PREFERENCE_EVENT, update); window.removeEventListener("storage", update);
    };
  }, []);

  useEffect(() => {
    const player = video.current, surface = root.current;
    if (!player || !surface) return;
    surface.dataset.ready = "false";
    let disposed = false;
    let observerFrame = 0;
    let pageActive = true;
    let loadAllowed = false;
    let loadedSource = false;
    let playAttempt = 0;
    let pendingPlay = false;

    const pause = () => {
      playAttempt += 1;
      pendingPlay = false;
      if (!player.paused) player.pause();
      surface.dataset.playing = "false";
    };
    const play = () => {
      if (disposed || backdropBlocked.current || !loadedSource || pendingPlay || !player.paused) return;
      const attempt = ++playAttempt;
      pendingPlay = true;
      void player.play().then(() => {
        if (disposed || attempt !== playAttempt) return;
        pendingPlay = false;
        surface.dataset.playing = "true";
        if (player.readyState >= 2) surface.dataset.ready = "true";
      }).catch(() => {
        if (disposed || attempt !== playAttempt) return;
        pendingPlay = false;
        surface.dataset.playing = "false";
        surface.dataset.ready = "false";
      });
    };
    const loaded = () => { if (!disposed) surface.dataset.ready = "true"; };
    const failed = () => {
      if (!disposed) surface.dataset.ready = "false";
      pause();
    };
    const refresh = () => {
      backdropBlocked.current = !pageActive || document.visibilityState !== "visible" || Boolean(document.querySelector(backdropSelector));
      if (backdropBlocked.current) {
        pause();
        return;
      }
      if (!loadAllowed || disposed) return;
      if (!loadedSource) {
        if (!player.canPlayType('video/webm; codecs="vp9"')) return;
        loadedSource = true;
        player.muted = true;
        player.setAttribute("src", policy.source);
        player.load();
      }
      play();
    };
    const show = () => { pageActive = true; refresh(); };
    const hide = () => { pageActive = false; refresh(); };
    const containsBackdrop = (node: Node) =>
      node instanceof Element && (node.matches(backdropSelector) || Boolean(node.querySelector(backdropSelector)));
    const mutations = new MutationObserver(records => {
      if (observerFrame || !records.some(record => [...record.addedNodes, ...record.removedNodes].some(containsBackdrop))) return;
      observerFrame = requestAnimationFrame(() => { observerFrame = 0; refresh(); });
    });
    if (!policy.motion) return;
    player.addEventListener("loadeddata", loaded);
    player.addEventListener("error", failed);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", show);
    window.addEventListener("pagehide", hide);
    mutations.observe(document.body, { childList: true, subtree: true });
    refresh();
    const loadTimer = setTimeout(() => { loadAllowed = true; refresh(); }, 900);
    return () => {
      disposed = true;
      clearTimeout(loadTimer);
      cancelAnimationFrame(observerFrame);
      mutations.disconnect();
      player.removeEventListener("loadeddata", loaded);
      player.removeEventListener("error", failed);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", show);
      window.removeEventListener("pagehide", hide);
      pause();
      if (loadedSource) {
        player.removeAttribute("src");
        player.load();
      }
    };
  }, [policy.motion, policy.source]);

  useEffect(() => {
    const surface = root.current; if (!surface) return;
    let frame = 0;
    let x = 0, y = 0;
    const reset = () => {
      cancelAnimationFrame(frame); frame = 0;
      for (const name of ["--wallpaper-x", "--wallpaper-y", "--wallpaper-rx", "--wallpaper-ry"]) surface.style.removeProperty(name);
    };
    if (!policy.parallax) { reset(); return; }
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || backdropBlocked.current) return;
      x = event.clientX;
      y = event.clientY;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (backdropBlocked.current) return;
        const point = wallpaperParallax(x, y, innerWidth, innerHeight);
        surface.style.setProperty("--wallpaper-x", `${point.x}px`); surface.style.setProperty("--wallpaper-y", `${point.y}px`);
        surface.style.setProperty("--wallpaper-rx", `${point.rotateX}deg`); surface.style.setProperty("--wallpaper-ry", `${point.rotateY}deg`);
      });
    };
    document.addEventListener("pointermove", move, { passive: true }); document.addEventListener("pointerleave", reset); window.addEventListener("blur", reset);
    return () => { reset(); document.removeEventListener("pointermove", move); document.removeEventListener("pointerleave", reset); window.removeEventListener("blur", reset); };
  }, [policy.parallax]);
  useEffect(() => {
    const surface = root.current; if (!surface) return;
    const focus = () => surface.style.setProperty("--wallpaper-mobile-focus", `${wallpaperMobileFocus(surface.clientWidth, surface.clientHeight)}%`);
    const initial = requestAnimationFrame(focus);
    const observer = new ResizeObserver(focus); observer.observe(surface);
    return () => { cancelAnimationFrame(initial); observer.disconnect(); };
  }, []);
  return <div ref={root} className={`fixed-site-background ambient-wallpaper wallpaper-${variant}`} data-motion={policy.motion} data-parallax={policy.parallax} aria-hidden="true">
    <div className="wallpaper-plane"><div className="wallpaper-still" /><video ref={video} className="wallpaper-video" poster={WALLPAPER_POSTER} preload="none" muted loop playsInline disablePictureInPicture tabIndex={-1} /></div>
    <div className="wallpaper-depth" /><div className="wallpaper-wash" />
  </div>;
}

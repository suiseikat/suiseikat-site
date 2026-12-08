"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/** No background heartbeat: only visible navigation, focus and real interaction renew a login. */
export function SessionActivity() {
  const pathname = usePathname();
  const lastAttempt = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const signedIn = useRef<boolean | null>(null);
  const refresh = useCallback((force = false) => {
    if (document.visibilityState !== "visible") return;
    if (!force && (signedIn.current === false || Date.now() - lastAttempt.current < 60_000)) return;
    if (pending.current) { if (!force) return; pending.current.abort(); }
    const controller = new AbortController();
    pending.current = controller;
    lastAttempt.current = Date.now();
    void fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const data = await response.json() as { user?: { id?: string } | null };
        if (!controller.signal.aborted) {
          signedIn.current = Boolean(data.user);
          try { if (data.user?.id) localStorage.setItem("reading:active-account", data.user.id); else localStorage.removeItem("reading:active-account"); } catch { /* Optional storage. */ }
        }
      }).catch(() => { /* A temporary network failure must not log the user out. */ })
      .finally(() => { if (pending.current === controller) pending.current = null; });
  }, []);
  useEffect(() => { refresh(true); }, [pathname, refresh]);
  useEffect(() => {
    const activity = () => refresh();
    const auth = () => refresh(true);
    window.addEventListener("focus", auth);
    window.addEventListener("comet:auth-change", auth);
    window.addEventListener("comet:reading-activity", activity);
    document.addEventListener("visibilitychange", activity);
    document.addEventListener("pointerdown", activity, { passive: true, capture: true });
    document.addEventListener("keydown", activity, true);
    document.addEventListener("scroll", activity, { passive: true, capture: true });
    return () => {
      pending.current?.abort();
      pending.current = null; lastAttempt.current = 0;
      window.removeEventListener("focus", auth);
      window.removeEventListener("comet:auth-change", auth);
      window.removeEventListener("comet:reading-activity", activity);
      document.removeEventListener("visibilitychange", activity);
      document.removeEventListener("pointerdown", activity, true);
      document.removeEventListener("keydown", activity, true);
      document.removeEventListener("scroll", activity, true);
    };
  }, [refresh]);
  return null;
}

"use client";
import { browserUuid } from "@/lib/browser-uuid";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LibraryEntry } from "@/lib/reading-types";
import { readSnapshot, readerKey, READER_CHANGED_EVENT, writeSnapshot } from "@/lib/reader-cloud-storage";

export function useReaderSync(id: string, epub: boolean) {
  const [ready, setReady] = useState(false), [scope, setScope] = useState("guest");
  const [message, setMessage] = useState("正在检查云端进度…");
  const [conflict, setConflict] = useState<LibraryEntry | null>(null), [revision, setRevision] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const state = useRef({ accountId: "", version: 0, baseline: "", dirty: false, pending: false, disposed: false, conflict: false });
  const conflictRef = useRef<LibraryEntry | null>(null);
  const flush = useRef<(keepalive?: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    let alive = true, timeout: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    state.current = { accountId: "", version: 0, baseline: "", dirty: false, pending: false, disposed: false, conflict: false };
    const current = state.current;
    const initialize = async () => {
      try {
        timeout = setTimeout(() => controller.abort(), 8000);
        const response = await fetch(`/api/library/${id}`, { cache: "no-store", signal: controller.signal });
        if (!alive) return;
        if (response.status === 401) { setScope("guest"); setMessage("游客 · 进度保存在此浏览器，登录后可同步"); return; }
        if (!response.ok) throw new Error("cloud unavailable");
        const data = await response.json() as { entry: LibraryEntry | null; accountId: string };
        if (!alive) return;
        current.accountId = data.accountId; current.version = data.entry?.version ?? 0;
        const local = readSnapshot(data.accountId, id, epub);
        const pendingKey = readerKey(data.accountId, "pending", id);
        const pending = JSON.parse(localStorage.getItem(pendingKey) || "null");
        localStorage.setItem(readerKey(data.accountId, "cloud-version", id), String(current.version));
        if (pending && (local.progress || local.bookmarks.length)) {
          current.dirty = true;
          if (pending.version !== current.version && data.entry) {
            current.conflict = true; conflictRef.current = data.entry; setConflict(data.entry);
            setMessage("另一台设备更新了进度，请选择要保留的位置。");
          } else setMessage("本地有未同步进度，正在重试…");
        } else if (data.entry) {
          writeSnapshot(data.accountId, id, data.entry.progress, data.entry.bookmarks);
          setMessage("已载入账号云端进度");
        } else {
          const guest = readSnapshot("guest", id, epub);
          if (!local.progress && guest.progress) writeSnapshot(data.accountId, id, guest.progress, guest.bookmarks);
          current.dirty = true; setMessage("已登录 · 将保存到云书架");
        }
        current.baseline = current.dirty ? "" : JSON.stringify(readSnapshot(data.accountId, id, epub));
        setScope(data.accountId);
      } catch {
        if (alive) {
          current.accountId = "";
          let cached = "guest"; try { cached = localStorage.getItem("reading:active-account") || "guest"; } catch { /* Optional storage. */ }
          setScope(cached); setMessage("云端暂不可用 · 先保留本地进度，不覆盖云端");
        }
      } finally { if (timeout) clearTimeout(timeout); if (alive) setReady(true); }
    };
    void initialize();
    return () => { alive = false; controller.abort(); if (timeout) clearTimeout(timeout); current.disposed = true; };
  }, [id, epub, attempt]);

  useEffect(() => {
    if (!ready || state.current.accountId || scope === "guest") return;
    const changed = (event: Event) => {
      if (event instanceof CustomEvent && event.detail?.id !== id) return;
      try { localStorage.setItem(readerKey(scope, "pending", id), JSON.stringify({ version: Number(localStorage.getItem(readerKey(scope, "cloud-version", id)) ?? -1) })); } catch { /* Optional storage. */ }
    };
    const reconnect = () => { setReady(false); setAttempt(value => value + 1); };
    window.addEventListener(READER_CHANGED_EVENT, changed);
    window.addEventListener("online", reconnect);
    return () => { window.removeEventListener(READER_CHANGED_EVENT, changed); window.removeEventListener("online", reconnect); };
  }, [ready, scope, id]);

  useEffect(() => {
    if (!ready || !state.current.accountId) return;
    const current = state.current;
    const pendingKey = readerKey(current.accountId, "pending", id);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastInteraction = Date.now(), elapsed = 0, previousTick = Date.now();
    const sessionId = browserUuid();
    const save = async (keepalive = false) => {
      if (current.pending || current.conflict || !current.dirty) return;
      let snapshot;
      try { snapshot = readSnapshot(current.accountId, id, epub); } catch { return; }
      const serialized = JSON.stringify(snapshot);
      current.pending = true;
      if (!current.disposed) setMessage("正在同步阅读进度…");
      try {
        const response = await fetch(`/api/library/${id}`, { method: "PATCH", keepalive, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...snapshot, accountId: current.accountId, baseVersion: current.version, ...(current.version === 0 ? { status: "reading" } : {}) }) });
        const data = await response.json() as { entry?: LibraryEntry; conflict?: boolean; error?: string };
        if (response.status === 409 && data.conflict && data.entry) {
          current.conflict = true; conflictRef.current = data.entry;
          if (!current.disposed) { setConflict(data.entry); setMessage("另一台设备更新了进度，请选择要保留的位置。"); }
          return;
        }
        if (!response.ok || !data.entry) throw new Error(data.error || "sync failed");
        current.version = data.entry.version; current.baseline = serialized;
        localStorage.setItem(readerKey(current.accountId, "cloud-version", id), String(current.version));
        current.dirty = JSON.stringify(readSnapshot(current.accountId, id, epub)) !== serialized;
        if (current.dirty) localStorage.setItem(pendingKey, JSON.stringify({ version: current.version })); else localStorage.removeItem(pendingKey);
        window.dispatchEvent(new Event("comet:library-updated"));
        if (!current.disposed) setMessage("进度与书签已同步到云端");
      } catch {
        if (!current.disposed) setMessage("网络暂不可用 · 已保留本地进度，将自动重试");
      } finally { current.pending = false; }
    };
    flush.current = save;
    const changed = (event?: Event) => {
      if (event instanceof CustomEvent && event.detail?.id !== id) return;
      lastInteraction = Date.now();
      try {
        if (JSON.stringify(readSnapshot(current.accountId, id, epub)) !== current.baseline) {
          current.dirty = true;
          localStorage.setItem(pendingKey, JSON.stringify({ version: current.version }));
        }
      } catch { return; }
      if (!timer) timer = setTimeout(() => { timer = undefined; void save(); }, 4000);
    };
    const activity = () => { lastInteraction = Date.now(); };
    const retry = () => { void save(); };
    const pagehide = () => { void save(true); };
    const interval = setInterval(() => {
      const now = Date.now();
      if (document.visibilityState === "visible" && document.hasFocus() && now - lastInteraction < 120000) {
        elapsed = Math.min(86400, elapsed + Math.min(30, Math.floor((now - previousTick) / 1000)));
        if (elapsed > 0) void fetch(`/api/library/${id}/activity`, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: current.accountId, sessionId, elapsed }) }).catch(() => undefined);
      }
      previousTick = now; void save();
    }, 30000);
    window.addEventListener(READER_CHANGED_EVENT, changed);
    window.addEventListener("online", retry); window.addEventListener("pagehide", pagehide);
    document.addEventListener("pointerdown", activity, { passive: true });
    document.addEventListener("keydown", activity);
    if (current.dirty) changed();
    return () => {
      if (timer) clearTimeout(timer); clearInterval(interval);
      window.removeEventListener(READER_CHANGED_EVENT, changed); window.removeEventListener("online", retry); window.removeEventListener("pagehide", pagehide);
      document.removeEventListener("pointerdown", activity); document.removeEventListener("keydown", activity);
      void save(true);
    };
  }, [id, epub, ready, scope]);
  const useCloud = useCallback(() => {
    const cloud = conflictRef.current; if (!cloud) return;
    try {
      writeSnapshot(state.current.accountId, id, cloud.progress, cloud.bookmarks);
      localStorage.removeItem(readerKey(state.current.accountId, "pending", id));
      state.current.version = cloud.version; state.current.dirty = false; state.current.conflict = false;
      state.current.baseline = JSON.stringify(readSnapshot(state.current.accountId, id, epub));
      setConflict(null); setMessage("已使用云端进度"); setRevision(value => value + 1);
    } catch { setMessage("浏览器无法保存进度，请检查存储设置。"); }
  }, [id, epub]);
  const keepLocal = useCallback(() => {
    const cloud = conflictRef.current; if (!cloud) return;
    state.current.version = cloud.version; state.current.conflict = false; state.current.dirty = true;
    setConflict(null); void flush.current();
  }, []);
  const retry = useCallback(() => { setReady(false); setAttempt(value => value + 1); }, []);
  return { ready, scope, message, conflict, revision, useCloud, keepLocal, retry };
}

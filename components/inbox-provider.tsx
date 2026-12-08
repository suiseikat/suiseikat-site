"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { SiteNotification } from "@/lib/community-types";

type InboxData = { accountId: string; items: SiteNotification[]; unreadCount: number; total: number; snapshotCursor: number };
type Inbox = { data: InboxData | null; loading: boolean; error: string; refresh: () => Promise<void>; markRead: (id: string) => Promise<void>; markAll: () => Promise<void>; showMore: () => void; limit: number };
const InboxContext = createContext<Inbox | null>(null);
export function useInbox() {
  const value = useContext(InboxContext);
  if (!value) throw new Error("InboxProvider is required");
  return value;
}
export function InboxProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<InboxData | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [limit, setLimit] = useState(30);
  const request = useRef<AbortController | null>(null);
  const guest = useRef(false);
  const snapshot = useRef<InboxData | null>(null);
  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    try {
      const response = await fetch(`/api/notifications?limit=${limit}`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) });
      if (controller.signal.aborted) return;
      if (response.status === 401) { setData(null); snapshot.current = null; guest.current = true; setError(""); return; }
      if (!response.ok) throw new Error("消息暂时无法载入，请重试。");
      const next = await response.json() as InboxData;
      if (!controller.signal.aborted) { setData(next); snapshot.current = next; guest.current = false; setError(""); }
    } catch { if (!controller.signal.aborted) setError("消息暂时无法载入，请重试。"); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }, [limit]);
  useEffect(() => {
    const auth = () => { request.current?.abort(); setData(null); snapshot.current = null; setLoading(true); guest.current = false; void refresh(); };
    const visible = () => { if (!document.hidden) void refresh(); };
    const frame = requestAnimationFrame(() => { void refresh(); });
    const timer = window.setInterval(() => { if (!document.hidden && !guest.current) void refresh(); }, 45000);
    window.addEventListener("comet:auth-change", auth);
    window.addEventListener("comet:inbox-change", visible);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => { cancelAnimationFrame(frame); clearInterval(timer); request.current?.abort(); window.removeEventListener("comet:auth-change", auth); window.removeEventListener("comet:inbox-change", visible); window.removeEventListener("focus", visible); document.removeEventListener("visibilitychange", visible); };
  }, [refresh]);
  const mark = useCallback(async (body: Record<string, unknown>) => {
    const response = await fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("未能更新已读状态，请重试。");
    await refresh();
  }, [refresh]);
  const markRead = useCallback((id: string) => mark({ id }), [mark]);
  const markAll = useCallback(async () => { if (snapshot.current) await mark({ all: true, cursor: snapshot.current.snapshotCursor }); }, [mark]);
  return <InboxContext.Provider value={{ data, loading, error, refresh, markRead, markAll, showMore: () => setLimit(value => Math.min(100, value + 30)), limit }}>{children}</InboxContext.Provider>;
}

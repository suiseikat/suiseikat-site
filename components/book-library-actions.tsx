"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BookmarkPlus, Heart } from "lucide-react";
import type { LibraryEntry, ReadingStatus } from "@/lib/reading-types";

export function BookLibraryActions({ novelId, initial, accountId, onSaved }: { novelId: string; initial?: LibraryEntry; accountId?: string; onSaved?: () => void }) {
  const [entry, setEntry] = useState<LibraryEntry | null>(initial ?? null);
  const [owner, setOwner] = useState(accountId ?? ""), [guest, setGuest] = useState(false);
  const [busy, setBusy] = useState(!accountId), [message, setMessage] = useState("");
  useEffect(() => {
    if (accountId) return;
    const abort = new AbortController();
    const load = () => void fetch(`/api/library/${novelId}`, { cache: "no-store", signal: abort.signal }).then(async response => {
      if (response.status === 401) { setGuest(true); setOwner(""); setEntry(null); return; }
      if (!response.ok) throw Error();
      const data = await response.json() as { accountId: string; entry: LibraryEntry | null }; setOwner(data.accountId); setEntry(data.entry); setGuest(false);
    }).catch(() => { if (!abort.signal.aborted) setMessage("暂时无法读取云书架，请重新打开重试。"); }).finally(() => { if (!abort.signal.aborted) setBusy(false); });
    load(); window.addEventListener("comet:auth-change", load);
    return () => { abort.abort(); window.removeEventListener("comet:auth-change", load); };
  }, [accountId, novelId]);
  const save = async (patch: { favorite?: boolean; status?: ReadingStatus }) => {
    if (busy || !owner) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/library/${novelId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...patch, accountId: owner, baseVersion: entry?.version ?? 0 }) });
      const data = await response.json() as { entry: LibraryEntry; error?: string };
      if (response.status === 409) { setEntry(data.entry ?? entry); throw Error("书架已在别处更新，已刷新状态，请再选择一次。"); }
      if (!response.ok) throw Error(data.error || "保存失败，请重试。");
      setEntry(data.entry); setMessage("已保存到云书架"); onSaved?.(); window.dispatchEvent(new Event("comet:library-updated"));
    } catch (error) { setMessage(error instanceof Error ? error.message : "保存失败，请重试。"); }
    finally { setBusy(false); }
  };
  if (guest) return <div className="book-library-actions"><Link href="/login">登录后加入云书架，同步进度与书签 →</Link></div>;
  return <div className="book-library-actions" aria-label="云书架操作">
    <button disabled={busy || !owner} aria-pressed={Boolean(entry?.favorite)} onClick={() => void save({ favorite: !entry?.favorite })}><Heart size={15} fill={entry?.favorite ? "currentColor" : "none"} />{entry?.favorite ? "已收藏" : "收藏"}</button>
    {!entry ? <button disabled={busy || !owner} onClick={() => void save({ status: "want" })}><BookmarkPlus size={15} />{busy ? "读取中…" : "加入想读"}</button> : <label><span className="sr-only">阅读状态</span><select disabled={busy} value={entry.status} onChange={event => void save({ status: event.target.value as ReadingStatus })}><option value="want">想读</option><option value="reading">在读</option><option value="finished">已读完</option></select></label>}
    {message && <small role="status">{message}</small>}
  </div>;
}

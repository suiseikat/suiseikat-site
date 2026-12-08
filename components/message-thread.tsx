"use client";
import { browserUuid } from "@/lib/browser-uuid";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, MessageCircle, Reply, Send, Trash2, X } from "lucide-react";
import { MemberBadge } from "@/components/member-badge";
import { notify } from "@/lib/notifications";
import { discussionRewardNotice, MESSAGE_REPLY_XP, MESSAGE_DAILY_REWARD_LIMIT, type MessageXpReward, type CommunityRewardStatus, type GuestbookMessage, type MessageReply, type Viewer } from "@/lib/community-types";

type Thread = { message: GuestbookMessage; replies: MessageReply[]; total: number; offset: number; hasMore: boolean };
export function MessageThread({ message, viewer, initiallyOpen = false, focusReply = null, onCountChange, onReward }: { message: GuestbookMessage; viewer: Viewer | null; initiallyOpen?: boolean; focusReply?: string | null; onCountChange: (id: string, count: number) => void; onReward?: (viewer: Viewer, quota: CommunityRewardStatus) => void }) {
  const [open, setOpen] = useState(initiallyOpen), [data, setData] = useState<Thread | null>(null);
  const [offset, setOffset] = useState(0), [focus, setFocus] = useState(focusReply), [revision, setRevision] = useState(0);
  const [content, setContent] = useState(""), [target, setTarget] = useState<MessageReply | null>(null);
  const [loading, setLoading] = useState(false), [sending, setSending] = useState(false), [error, setError] = useState("");
  const posting = useRef(false);
  const nonce = useRef<string | null>(null), form = useRef<HTMLFormElement>(null), scrolled = useRef<string | null>(null);
  const onCount = useRef(onCountChange);
  useEffect(() => { onCount.current = onCountChange; }, [onCountChange]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const load = async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch(`/api/messages/${encodeURIComponent(message.id)}/replies?offset=${offset}${focus ? `&focus=${encodeURIComponent(focus)}` : ""}`, { cache: "no-store", signal: controller.signal });
        const next = await response.json() as Thread & { error?: string };
        if (!response.ok) throw new Error(next.error || "回复无法载入，请重试。");
        if (!controller.signal.aborted) { setData(next); onCount.current(message.id, next.total); }
      } catch (issue) { if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : "回复无法载入。"); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    };
    void load(); return () => controller.abort();
  }, [open, message.id, offset, focus, revision]);
  useEffect(() => {
    if (!open || !data || !focus || scrolled.current === focus) return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(`reply-${focus}`);
      if (element) { scrolled.current = focus; element.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }); }
    });
    return () => cancelAnimationFrame(frame);
  }, [data, focus, open]);
  const send = async (event: React.FormEvent) => {
    event.preventDefault(); if (posting.current || !content.trim()) return;
    posting.current = true;
    setSending(true); setError(""); nonce.current ??= browserUuid();
    try {
      const response = await fetch(`/api/messages/${encodeURIComponent(message.id)}/replies`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content, replyToId: target?.id ?? null, clientId: nonce.current }) });
      const result = await response.json() as { reply?: MessageReply; error?: string; reward?: MessageXpReward; viewer?: Viewer };
      if (!response.ok || !result.reply) throw new Error(result.error || "回复发送失败，请重试。");
      setContent(""); setTarget(null); nonce.current = null; setFocus(result.reply.id); setRevision(value => value + 1);
      if (result.viewer && result.reward) onReward?.(result.viewer, result.reward.rewards);
      notify(discussionRewardNotice("reply", result.reward), "success"); window.dispatchEvent(new Event("comet:inbox-change")); window.dispatchEvent(new Event("comet:auth-change"));
    } catch (issue) { setError(issue instanceof Error ? issue.message : "回复发送失败，请重试。"); }
    finally { posting.current = false; setSending(false); }
  };
  const remove = async (reply: MessageReply) => {
    if (!window.confirm("确定删除这条回复吗？")) return;
    try {
      const response = await fetch(`/api/messages/${encodeURIComponent(message.id)}/replies`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ replyId: reply.id }) });
      if (!response.ok) throw new Error("无法删除回复，请重试。");
      setRevision(value => value + 1); window.dispatchEvent(new Event("comet:inbox-change")); notify("回复已删除。", "success");
    } catch { setError("无法删除回复，请重试。"); }
  };
  const count = data?.total ?? message.replyCount;
  return <div className={`message-thread${open ? " is-open" : ""}`}>
    <button className="thread-toggle" aria-expanded={open} aria-controls={`thread-${message.id}`} onClick={() => setOpen(value => !value)}><MessageCircle size={16}/>{open ? "收起对话" : "回复"}{count > 0 && <span>{count}</span>}<ChevronDown size={13}/></button>
    {open && <section id={`thread-${message.id}`} className="thread-content" aria-label={`${message.name} 留言的回复`}>
      {loading && <p className="thread-status" role="status">正在载入回复…</p>}
      {error && <p className="thread-error" role="alert">{error}<button onClick={() => setRevision(value => value + 1)}>重试载入</button></p>}
      {data && !data.replies.length && <p className="thread-status">还没有回复，接着聊几句吧。</p>}
      {data?.replies.map(reply => <article key={reply.id} id={`reply-${reply.id}`} className={`thread-reply${reply.id === focus ? " is-highlighted" : ""}`}>
        <div className="thread-avatar">{reply.avatarUrl ? <img src={reply.avatarUrl} alt=""/> : <span>{reply.name.slice(0, 1)}</span>}</div><div className="thread-reply-copy"><header>{reply.userId ? <Link href={`/u/${encodeURIComponent(reply.name)}`}>{reply.name}</Link> : <strong>{reply.name}</strong>}<MemberBadge tier={reply.tier} level={reply.level} compact/><time dateTime={reply.createdAt}>{new Date(reply.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</time></header><p>{reply.replyToName && <span className="reply-recipient">回复 @{reply.replyToName}：</span>}{reply.content}</p><footer>{viewer && <button onClick={() => { setTarget(reply); nonce.current = null; form.current?.querySelector("textarea")?.focus(); }}><Reply size={13}/>回复</button>}{reply.canDelete && <button onClick={() => void remove(reply)}><Trash2 size={13}/>删除</button>}</footer></div>
      </article>)}
      {data && (data.offset > 0 || data.hasMore) && <nav className="thread-pagination" aria-label="回复翻页"><button disabled={loading || data.offset === 0} onClick={() => { setFocus(null); setOffset(Math.max(0, data.offset - 30)); }}>上一页</button><span>{data.offset / 30 + 1} / {Math.max(1, Math.ceil(data.total / 30))}</span><button disabled={loading || !data.hasMore} onClick={() => { setFocus(null); setOffset(data.offset + 30); }}>下一页</button></nav>}
      {viewer ? <form ref={form} className="reply-form" onSubmit={send}>
        <div className="reply-form-heading"><label htmlFor={`reply-input-${message.id}`}>{target ? `回复 @${target.name}` : `回复 @${message.name}`}</label>{target && <button type="button" disabled={sending} onClick={() => { setTarget(null); nonce.current = null; }} aria-label="取消定向回复"><X size={14}/></button>}</div>
        <textarea id={`reply-input-${message.id}`} value={content} readOnly={sending} onChange={event => { setContent(event.target.value); nonce.current = null; }} placeholder="继续这段对话…" maxLength={500} rows={3} required/>
        <div className="reply-form-footer"><small>{content.length} / 500 · 回复 +{MESSAGE_REPLY_XP} 经验，每日奖励 {MESSAGE_DAILY_REWARD_LIMIT} 次</small><button disabled={sending || !content.trim()}><Send size={14}/>{sending ? "正在发送…" : "发送回复"}</button></div>
      </form> : <p className="thread-login"><Link href="/login">登录后加入对话 →</Link></p>}
    </section>}
  </div>;
}

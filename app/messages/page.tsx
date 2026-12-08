"use client";
import { useFeedback } from "@/lib/notifications";
import { browserUuid } from "@/lib/browser-uuid";

import { ChangeEvent, FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MessageThread } from "@/components/message-thread";
import Link from "next/link";
import { ImagePlus, MessageCircleHeart, MoreHorizontal, Pin, Send, Trash2, X } from "lucide-react";
import { MemberBadge } from "@/components/member-badge";
import { PulseReaction } from "@/components/orbit-micro-ui";
import { discussionRewardNotice, MESSAGE_POST_XP, MESSAGE_REPLY_XP, MESSAGE_DAILY_REWARD_LIMIT, type CommunityRewardStatus, type MessageXpReward, type GuestbookMessage, type ReactionType, type Viewer } from "@/lib/community-types";

const reactions: Array<{ type: ReactionType; symbol: string; label: string }> = [
  { type: "like", symbol: "👍", label: "赞" },
  { type: "dislike", symbol: "👎", label: "踩" },
  { type: "heart", symbol: "❤️", label: "喜欢" },
  { type: "laugh", symbol: "😂", label: "好笑" },
  { type: "party", symbol: "🎉", label: "庆祝" },
];

export default function MessagesPage() {
  return <Suspense fallback={<main className="community-page"><p>正在打开留言板…</p></main>}><Guestbook/></Suspense>;
}
function Guestbook() {
  const params = useSearchParams();
  const threadId = params.get("thread"), focusReply = params.get("reply");
  const [messages, setMessages] = useState<GuestbookMessage[]>([]);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [content, setContent] = useState("");
  const [rewards, setRewards] = useState<CommunityRewardStatus | null>(null);
  const nonce = useRef<string | null>(null), posting = useRef(false);
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [, setStatus] = useFeedback("");
  const [sending, setSending] = useState(false);
  const [pendingReaction, setPendingReaction] = useState<string | null>(null);
  const reacting = useRef(false);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadRevision, setLoadRevision] = useState(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/messages?limit=500", { cache: "no-store", signal });
    if (!response.ok) throw new Error("无法读取留言");
    const data = await response.json() as { messages: GuestbookMessage[]; viewer: Viewer | null; rewards?: CommunityRewardStatus | null };
    if (threadId && !data.messages.some(message => message.id === threadId)) {
      const focus = await fetch(`/api/messages/${encodeURIComponent(threadId)}/replies`, { cache: "no-store", signal });
      if (focus.ok) { const thread = await focus.json() as { message: GuestbookMessage }; data.messages.unshift(thread.message); }
      else if (!signal?.aborted) setStatus("这条留言已被删除或不存在。");
    }
    if (signal?.aborted) return;
    setMessages(data.messages);
    setViewer(data.viewer);
    setRewards(data.rewards ?? null);
  }, [threadId, setStatus]);
  const rewardChanged = useCallback((updated: Viewer, quota: CommunityRewardStatus) => {
    setViewer(updated); setRewards(quota);
    setMessages(items => items.map(item => item.userId === updated.id && item.author ? { ...item, author: { ...item.author, level: updated.level } } : item));
  }, []);
  const replyCountChanged = useCallback((id: string, count: number) => setMessages(items => items.map(item => item.id === id ? { ...item, replyCount: count } : item)), []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoadState("loading");
      try {
        await load(controller.signal);
        if (!controller.signal.aborted) setLoadState("ready");
      } catch {
        if (!controller.signal.aborted) setLoadState("error");
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load, loadRevision]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const chooseImage = (event: ChangeEvent<HTMLInputElement>) => {
    nonce.current = null;
    const file = event.target.files?.[0] ?? null;
    if (preview) URL.revokeObjectURL(preview);
    setImage(file);
    setPreview(file ? URL.createObjectURL(file) : "");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (posting.current) return;
    posting.current = true; nonce.current ??= browserUuid();
    setSending(true);
    setStatus("");
    const form = new FormData();
    form.set("content", content);
    form.set("clientId", nonce.current);
    if (image) form.set("image", image);
    try {
      const response = await fetch("/api/messages", { method: "POST", body: form });
      const data = await response.json() as { message?: GuestbookMessage; error?: string; reward?: MessageXpReward; viewer?: Viewer };
      if (!response.ok || !data.message) throw new Error(data.error ?? "发送失败，请稍后再试。");
      nonce.current = null;
      setContent("");
      setImage(null);
      if (preview) URL.revokeObjectURL(preview);
      setPreview("");
      if (data.viewer && data.reward) rewardChanged(data.viewer, data.reward.rewards);
      setStatus(discussionRewardNotice("post", data.reward));
      window.dispatchEvent(new Event("comet:auth-change"));
      await load();
    } catch (error) { setStatus(error instanceof Error ? error.message : "发送失败，请稍后再试。"); }
    finally { posting.current = false; setSending(false); }
  };

  const react = async (message: GuestbookMessage, type: ReactionType) => {
    if (reacting.current) return;
    reacting.current = true;
    setPendingReaction(`${message.id}:${type}`);
    try {
      const response = await fetch(`/api/messages/${encodeURIComponent(message.id)}/reactions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type }) });
      const data = await response.json() as { message?: GuestbookMessage; error?: string };
      if (!response.ok) throw new Error(data.error || "回应未能送出，请稍后重试。");
      const updated = data.message;
      if (!updated) { await load(); return; }
      setMessages(items => items.map(item => {
        if (item.id === updated.id) {
          return { ...item, author: updated.author, reactions: updated.reactions, myReactions: updated.myReactions };
        }
        if (updated.userId && updated.userId === item.userId && updated.author && item.author?.level !== updated.author.level) {
          return { ...item, author: updated.author };
        }
        return item;
      }));
      const updatedLevel = updated.author?.level;
      if (updatedLevel !== undefined) {
        setViewer(current => current && current.id === updated.userId && current.level !== updatedLevel ? { ...current, level: updatedLevel } : current);
      }
    } catch (error) { setStatus(error instanceof Error ? error.message : "回应失败。"); }
    finally { reacting.current = false; setPendingReaction(null); }
  };

  const remove = async (message: GuestbookMessage) => {
    if (!window.confirm("确定删除这条留言吗？")) return;
    try {
      const response = await fetch(`/api/messages/${message.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error((await response.json() as { error?: string }).error ?? "删除失败。");
      await load(); setStatus("留言已删除。");
    } catch (error) { setStatus(error instanceof Error ? error.message : "删除失败，请重试。"); }
  };

  const pin = async (message: GuestbookMessage) => {
    try {
      const response = await fetch(`/api/messages/${message.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pinned: !message.pinned }) });
      if (!response.ok) throw new Error((await response.json() as { error?: string }).error ?? "置顶操作失败。");
      await load(); setStatus(message.pinned ? "已取消置顶。" : "留言已置顶。");
    } catch (error) { setStatus(error instanceof Error ? error.message : "置顶操作失败，请重试。"); }
  };

  return (
    <main className="guestbook-shell">
      <header className="guestbook-header">
        
        <div className="guestbook-title"><img className="section-signature" src="/suieikat-signature.webp" alt="" /><span><MessageCircleHeart size={18} /> GUESTBOOK</span><h1>把一句话<br />留在这里。</h1><p>每句话都和一个真实账号相连。你可以回应、收藏片刻，也可以回到自己的轨迹。</p></div>
      </header>

      <section className="guestbook-layout">
        {viewer ? <form className="message-form" onSubmit={submit}>
          <div><img className="section-signature" src="/suieikat-signature.webp" alt="" /><span className="form-kicker">WRITE A NOTE</span><h2>发表留言</h2></div>
          <div className="composer-user"><Link href={`/u/${encodeURIComponent(viewer.username)}`}>{viewer.username}</Link><MemberBadge tier={viewer.tier} level={viewer.level} compact /></div>
          <div className="guestbook-xp-rules" aria-label="今日留言与回复经验奖励"><div><span>发布留言 <b>+{MESSAGE_POST_XP} 经验</b></span><strong>{Math.min(rewards?.posts ?? 0, MESSAGE_DAILY_REWARD_LIMIT)} / {MESSAGE_DAILY_REWARD_LIMIT}</strong></div><div><span>发布回复 <b>+{MESSAGE_REPLY_XP} 经验</b></span><strong>{Math.min(rewards?.replies ?? 0, MESSAGE_DAILY_REWARD_LIMIT)} / {MESSAGE_DAILY_REWARD_LIMIT}</strong></div><p>每日分别奖励 {MESSAGE_DAILY_REWARD_LIMIT} 次；达到上限后仍可正常发布。每日 00:00（香港时间）重置。</p></div>
          <label>想说的话<textarea value={content} readOnly={sending} onChange={(event) => { setContent(event.target.value); nonce.current = null; }} maxLength={280} rows={6} placeholder="写下此刻想说的话……" required /></label>
          <label className="message-image-picker"><ImagePlus size={17} /><span>{image ? image.name : "附上一张图片（JPG / PNG / WebP，最大 5MB）"}</span><input type="file" accept="image/jpeg,image/png,image/webp" disabled={sending} onChange={chooseImage} /></label>
          {preview && <div className="message-image-preview"><img src={preview} alt="待上传图片预览" /><button type="button" disabled={sending} onClick={() => { nonce.current = null; URL.revokeObjectURL(preview); setPreview(""); setImage(null); }} aria-label="移除图片"><X /></button></div>}
          <div className="form-footer"><small>{content.length} / 280</small><button type="submit" disabled={sending}>{sending ? "正在送出…" : <><Send size={16} /> 留下这句话</>}</button></div>
          
        </form> : loadState !== "ready" ? <div aria-hidden="true" /> : <div className="message-login-gate">
          <span>MEMBER ACCESS</span><h2>登录之后，<br />再留下你的星迹。</h2><p>访客仍然可以阅读和使用表情回应；发表留言和图片需要一个账号。</p><Link href="/login">登录或注册 →</Link>
          
        </div>}

        <div className="message-list-section">
          <div className="message-list-heading"><div><img className="section-signature" src="/suieikat-signature.webp" alt="" /><span>ALL NOTES / ECHOES</span><h2>所有留言</h2></div>{(loadState === "ready" || messages.length > 0) && <strong>{messages.length}</strong>}</div>
          {loadState === "error" && <div className="empty-messages"><p role="alert">留言暂时无法载入。</p><button type="button" onClick={() => setLoadRevision(value => value + 1)}>重新载入</button></div>}
          <div className="message-list">
            {messages.length ? messages.map((message) => <article id={`message-${message.id}`} className={`message-item${message.pinned ? " is-pinned" : ""}${threadId === message.id ? " is-focused-thread" : ""}`} key={message.id}>
              <div className="reaction-menu"><button className="reaction-trigger" type="button" aria-label="打开表情回应"><MoreHorizontal /></button><div className="reaction-list">{reactions.map((reaction) => <PulseReaction key={reaction.type} active={message.myReactions.includes(reaction.type)} disabled={pendingReaction !== null} count={message.reactions[reaction.type]} symbol={reaction.symbol} label={reaction.label} onClick={() => void react(message, reaction.type)} />)}</div></div>
              {message.pinned && <div className="pinned-label"><Pin size={13} /> PINNED / 置顶</div>}
              <div className="message-author">
                {message.author?.avatarUrl && <img className="message-author-avatar" src={message.author.avatarUrl} alt="" />}
                {message.userId ? <Link href={`/u/${encodeURIComponent(message.name)}`}>{message.name}</Link> : <strong>{message.name}</strong>}
                {message.author && <MemberBadge tier={message.author.tier} level={message.author.level} compact />}
                <time dateTime={message.createdAt}>{new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", day: "numeric" }).format(new Date(message.createdAt))}</time>
              </div>
              <p>{message.content}</p>
              {message.imageUrl && <a className="message-image" href={message.imageUrl} target="_blank" rel="noreferrer"><img src={message.imageUrl} alt={`${message.name} 留言附图`} loading="lazy" /></a>}
              <footer className="message-actions">
                <div className="reaction-persisted">{reactions.filter((reaction) => message.reactions[reaction.type] > 0).map((reaction) => <PulseReaction key={reaction.type} active={message.myReactions.includes(reaction.type)} disabled={pendingReaction !== null} count={message.reactions[reaction.type]} symbol={reaction.symbol} label={reaction.label} onClick={() => void react(message, reaction.type)} />)}</div>
                <div className="moderation-actions">{message.canModerate && <button type="button" onClick={() => pin(message)}><Pin size={14} />{message.pinned ? "取消置顶" : "置顶"}</button>}{message.canDelete && <button type="button" onClick={() => remove(message)}><Trash2 size={14} />删除</button>}</div>
                {message.city && <span className="message-city">IP AREA / {message.city}</span>}
              </footer>
              <MessageThread key={threadId === message.id ? `${threadId}:${focusReply}` : "thread"} message={message} viewer={viewer} initiallyOpen={threadId === message.id} focusReply={threadId === message.id ? focusReply : null} onCountChange={replyCountChanged} onReward={rewardChanged}/>
            </article>) : loadState === "loading" ? <p className="empty-messages" role="status">正在载入留言…</p> : loadState === "ready" ? <div className="empty-messages">还没有留言。第一句话，也许就从你开始。</div> : null}
          </div>
        </div>
      </section>
    </main>
  );
}

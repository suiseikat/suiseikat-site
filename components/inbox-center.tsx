"use client";
/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Bell, CheckCheck, MessageCircle, RefreshCw, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useInbox } from "@/components/inbox-provider";
import { notify } from "@/lib/notifications";
import type { SiteNotification } from "@/lib/community-types";

export function InboxBadge() { const { data } = useInbox(); return data?.unreadCount ? <span className="inbox-count">{data.unreadCount > 99 ? "99+" : data.unreadCount}</span> : null; }
function NoticeCard({ item, close }: { item: SiteNotification; close?: () => void }) {
  const { markRead } = useInbox();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const open = async (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault(); if (busy) return; setBusy(true);
    // Opening a conversation must not wait for the read-receipt request.
    close?.(); router.push(item.href);
    try { if (!item.readAt) await markRead(item.id); }
    catch { notify("未能标记已读，你仍可查看回复。", "info"); }
    finally { setBusy(false); }
  };
  return <Link href={item.href} className={`inbox-card${item.readAt ? "" : " is-unread"}`} onClick={open} aria-busy={busy}>
    <div className="inbox-avatar">{item.avatarUrl ? <img src={item.avatarUrl} alt=""/> : <MessageCircle size={19}/>}</div>
    <div className="inbox-card-copy"><header><strong>{item.actor}</strong><span>回复了留言</span>{!item.readAt && <i aria-label="未读"/>}</header><p>{item.content}</p><blockquote>原留言：{item.messagePreview}</blockquote><footer><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</time><span>查看对话 <ArrowUpRight size={13}/></span></footer></div>
  </Link>;
}
export function InboxFeed({ compact = false, close }: { compact?: boolean; close?: () => void }) {
  const { data, loading, error, refresh, markAll, showMore, limit } = useInbox();
  const [busy, setBusy] = useState(false);
  const all = async () => { setBusy(true); try { await markAll(); } catch { notify("未能标记已读，请重试。", "error"); } finally { setBusy(false); } };
  if (loading && !data) return <p className="inbox-empty" role="status">正在整理你的消息…</p>;
  if (error && !data) return <div className="inbox-empty" role="alert"><p>{error}</p><button onClick={() => void refresh()}>重新载入</button></div>;
  if (!data) return <div className="inbox-empty"><Bell size={30}/><h3>不错过每一次回应。</h3><p>登录后，留言的新回复会在这里等你。</p><Link href="/login" onClick={close}>登录，查看我的消息 <ArrowUpRight size={15}/></Link></div>;
  const items = compact ? data.items.slice(0, 5) : data.items;
  return <>
    <div className="inbox-toolbar"><span>{data.unreadCount ? `${data.unreadCount} 条未读` : "消息已读完"}</span><div><button onClick={() => void refresh()} aria-label="刷新消息"><RefreshCw size={15}/></button><button disabled={busy || !data.unreadCount} onClick={() => void all()}><CheckCheck size={15}/>全部已读</button></div></div>
    {error && <p className="inbox-error" role="status">{error}</p>}
    {items.length ? <div className="inbox-list">{items.map(item => <NoticeCard key={item.id} item={item} close={close}/>)}</div> : <div className="inbox-empty"><MessageCircle size={32}/><h3>还没有新的回应。</h3><p>有人回复你的留言时，会在这里通知你。</p><Link href="/messages" onClick={close}>去留言板看看 <ArrowUpRight size={15}/></Link></div>}
    {compact ? <Link className="inbox-view-all" href="/notifications" onClick={close}>查看全部消息 <ArrowUpRight size={15}/></Link> : data.total > data.items.length && limit < 100 ? <button className="inbox-view-all" onClick={showMore}>加载更多消息</button> : data.items.length >= 100 ? <p className="inbox-history-note">显示最近 100 条消息。</p> : null}
  </>;
}
export function InboxCenter() {
  const { data, refresh } = useInbox();
  const [open, setOpen] = useState(false);
  const change = (value: boolean) => { setOpen(value); if (value) void refresh(); };
  return <Sheet open={open} onOpenChange={change}>
    <SheetTrigger className="inbox-button" aria-label={data?.unreadCount ? `我的消息，${data.unreadCount} 条未读` : "我的消息"}><Bell size={20}/><InboxBadge/></SheetTrigger>
    <SheetContent className="inbox-sheet" showCloseButton={false}><SheetHeader className="inbox-sheet-header"><div><small>YOUR INBOX</small><SheetTitle>我的消息</SheetTitle><SheetDescription>每一次回应，都有迹可循。</SheetDescription></div><SheetClose className="panel-close" aria-label="关闭消息"><X size={19}/></SheetClose></SheetHeader><div className="inbox-sheet-body"><InboxFeed compact close={() => change(false)}/></div></SheetContent>
  </Sheet>;
}

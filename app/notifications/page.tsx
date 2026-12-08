"use client";
import { Bell } from "lucide-react";
import { InboxFeed } from "@/components/inbox-center";
export default function NotificationsPage() {
  return <main className="community-page inbox-page"><div className="fixed-site-background"/><header className="community-heading"><span><Bell size={18}/> YOUR INBOX</span><h1>每一声回应，<br/>都值得看见。</h1><p>查看留言的新回复，点击消息回到那段对话。</p></header><section className="inbox-page-panel" aria-label="我的消息"><InboxFeed/></section></main>;
}

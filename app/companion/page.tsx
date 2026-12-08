"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen } from "lucide-react";
import { companionGreeting } from "@/lib/mascot-companion";
import { CompanionChat } from "@/components/companion-chat";
import "./room.css";

const KEY = "suiseikat:companion-room:v1";
function day(date: Date) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`; }
export default function CompanionRoom() {
  const [message,setMessage]=useState("今天想聊些什么？");
  const [birthday,setBirthday]=useState("");
  const [birthdayStatus,setBirthdayStatus]=useState("");
  const [mood,setMood]=useState(false);
  useEffect(()=>{const frame=requestAnimationFrame(()=>{
    try { const data=JSON.parse(localStorage.getItem(KEY)||"{}"); const now=new Date(); const current=day(now); const stored=typeof data.birthday==="string"?data.birthday:"";
      setBirthday(stored);
      if(stored===current.slice(5)) setMessage("生日快乐！今天的你是小房间里最闪亮的星星。");
      else if(current.slice(5)==="01-01") setMessage("新年快乐！新的一年也一起收集喜欢的故事吧。");
      else if(current.slice(5)==="12-25") setMessage("圣诞快乐！要不要在这里暖暖地待一会儿？");
      else if(data.lastVisit && Date.now()-new Date(`${data.lastVisit}T12:00:00`).getTime()>3*86400000) setMessage("好久不见，欢迎回来。我一直给你留着这个位置。");
      else setMessage(companionGreeting(now.getHours()));
      localStorage.setItem(KEY,JSON.stringify({...data,lastVisit:current}));
    } catch { setMessage(companionGreeting(new Date().getHours())); }
  });return()=>cancelAnimationFrame(frame);},[]);
  const saveBirthday=()=>{if(birthday){const [month,date]=birthday.split("-").map(Number),check=new Date(2000,month-1,date);if(!/^\d{2}-\d{2}$/.test(birthday)||check.getMonth()!==month-1||check.getDate()!==date){setBirthdayStatus("请输入有效日期，例如 03-18。");return;}}try{const data=JSON.parse(localStorage.getItem(KEY)||"{}");localStorage.setItem(KEY,JSON.stringify({...data,birthday}));setBirthdayStatus(birthday?"记住啦，生日当天见。":"已清除生日。");if(birthday && birthday===day(new Date()).slice(5))setMessage("生日快乐！今天的你是小房间里最闪亮的星星。");}catch{setBirthdayStatus("保存失败，请检查浏览器设置。");}};
  return <main className="mascot-room">
    <div className="room-ambient" aria-hidden="true" />
    <div className="room-shell">
      <header className="room-header"><div><span className="room-index">SUISEI / COMPANION SPACE</span><h1>和她聊聊天<span> ✳</span></h1><p>在小站的一角，留一点时间给彼此。</p></div><Link href="/works" className="room-library"><BookOpen size={16}/> 故事书架 <ArrowUpRight size={14}/></Link></header>
      <div className="room-layout">
        <aside className="room-portrait"><div className="room-portrait-top"><span>01 / LITTLE COMPANION</span><span>✦</span></div><div className="room-orbit" aria-hidden="true" /><div className="room-orbit room-orbit-second" aria-hidden="true" /><div className="room-portrait-copy"><span>HELLO, YOU.</span><p>在这里，<br/>慢慢说就好。</p></div><img src={mood?"/mascot-companion-happy.webp":"/mascot-companion-v2.webp"} alt="银发猫耳 Q 版看板娘" /><div className="room-caption"><span><i/> A LITTLE MESSAGE</span><p>{message}</p></div></aside>
        <CompanionChat onReply={text=>{setMessage(text.length>100?`${text.slice(0,100)}…`:text);setMood(true);}} />
      </div>
      <details className="room-birthday"><summary>✳ &nbsp; 生日的约定 <span>可选设置</span></summary><div className="room-birthday-content"><p>留下月和日，当天来访时她会为你送上祝福。仅保存在当前浏览器。</p><label htmlFor="room-birthday">生日（月-日）</label><div><input id="room-birthday" value={birthday} onChange={e=>setBirthday(e.target.value)} placeholder="例如 03-18" maxLength={5} inputMode="numeric"/><button type="button" onClick={saveBirthday}>保存</button></div><small role="status">{birthdayStatus}</small></div></details>
    </div>
  </main>;
}

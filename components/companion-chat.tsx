"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";

type Config = { provider: string; model: string; configured: boolean } | null;
type Settings = {personal:Config; shared:Config; sharedAvailable:boolean; isAdmin:boolean};
type Message = {role:"user"|"assistant";content:string};
const defaults:Record<string,string>={deepseek:"deepseek-flash",openai:"gpt-4o-mini"};
const maxMessageLength = 2000;
const maxContextLength = 12000;
const maxContextMessages = 16;

function recentContext(messages: Message[], prompt: Message) {
  const context = [prompt];
  let length = prompt.content.length;
  // Completed history is stored as user/assistant pairs. Keep the newest
  // complete turns that fit the API's limits.
  for (let index = messages.length - 2; index >= 0 && context.length + 2 <= maxContextMessages; index -= 2) {
    const question = messages[index];
    const answer = { ...messages[index + 1], content: messages[index + 1].content.slice(0, maxMessageLength) };
    const turnLength = question.content.length + answer.content.length;
    if (length + turnLength > maxContextLength) break;
    context.unshift(question, answer);
    length += turnLength;
  }
  return context;
}

export function CompanionChat({onReply}:{onReply:(message:string)=>void}) {
  const [settings,setSettings]=useState<Settings|null>(null), [status,setStatus]=useState("正在读取 AI 配置…"), [source,setSource]=useState<"personal"|"shared">("shared");
  const [scope,setScope]=useState<"personal"|"shared">("personal"), [provider,setProvider]=useState("deepseek"), [model,setModel]=useState(defaults.deepseek), [apiKey,setApiKey]=useState("");
  const [busy,setBusy]=useState(false),[configBusy,setConfigBusy]=useState(false),[draft,setDraft]=useState(""),[messages,setMessages]=useState<Message[]>([]),[showSettings,setShowSettings]=useState(false);
  const messagesRef=useRef<HTMLDivElement>(null), followLatest=useRef(true), sending=useRef(false);
  useEffect(()=>{const box=messagesRef.current;if(box && followLatest.current) box.scrollTop=box.scrollHeight;},[messages,busy]);
  const refresh=useCallback(async()=>{ try { const response=await fetch("/api/companion-ai/settings",{cache:"no-store"}); if(response.status===401){setStatus("登录后可配置密钥并聊天。");return;} if(!response.ok) throw new Error(); const data=await response.json() as Settings;setSettings(data);setSource(current=> current === "personal" && data.personal ? "personal" : data.sharedAvailable ? "shared" : data.personal ? "personal" : "shared"); setStatus("");} catch {setStatus("无法读取 AI 配置，请稍后重试。");} },[]);
  useEffect(()=>{const frame=requestAnimationFrame(()=>void refresh());return ()=>cancelAnimationFrame(frame);},[refresh]);
  const save=async(event:FormEvent)=>{event.preventDefault();setConfigBusy(true);setStatus("");try {const response=await fetch("/api/companion-ai/settings",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope,provider,model,apiKey})});const data=await response.json() as {error?:string};if(!response.ok)throw new Error(data.error);setApiKey("");await refresh();setSource(scope);setStatus(scope==="shared"?"共享配置已保存。":"个人配置已保存。");}catch(error){setStatus(error instanceof Error?error.message:"保存失败。") }finally{setConfigBusy(false);}};
  const remove=async()=>{setConfigBusy(true);try{const response=await fetch("/api/companion-ai/settings",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope})});if(!response.ok)throw new Error();await refresh();setStatus("配置已删除。");}catch{setStatus("删除配置失败。");}finally{setConfigBusy(false);}};
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending.current) return;
    const prompt: Message = { role: "user", content: text };
    sending.current = true;
    followLatest.current = true;
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/companion-ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, messages: recentContext(messages, prompt) }),
      });
      const data = await response.json() as { error?: string; reply?: string };
      if (!response.ok || !data.reply) throw new Error(data.error || "未收到回复，请再试一次。");
      const answer: Message = { role: "assistant", content: data.reply };
      setMessages(current => [...current, prompt, answer]);
      setDraft("");
      onReply(answer.content);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "聊天失败，请稍后再试。");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const active=scope==="shared"?settings?.shared:settings?.personal;
  return <section className="room-chat"><p className="room-eyebrow">02 / A CONVERSATION</p><h2>和她聊聊天</h2><p className="room-description">AI 会收到你发送的内容和近期对话，请勿输入敏感信息。对话只保存在当前页面，离开后不会留存。</p>
    {!settings ? <p className="room-chat-status" role="status">{status} {status.startsWith("登录") && <Link href="/login">去登录 ↗</Link>}</p> : <><div className="room-chat-toolbar"><label>使用 <select value={source} onChange={e=>setSource(e.target.value as "personal"|"shared")}><option value="shared" disabled={!settings.sharedAvailable}>小站共享{settings.sharedAvailable?"":"（未配置）"}</option><option value="personal" disabled={!settings.personal}>我的密钥{settings.personal?"":"（未配置）"}</option></select></label><button type="button" onClick={()=>setShowSettings(!showSettings)}>{showSettings?"收起设置":"AI 设置"}</button></div>
    <p className="room-chat-note">共享额度每人每天最多 20 次，按 UTC 日期重置；每次请求可能由密钥所属账号付费。</p>
    {showSettings&&<div className="room-ai-settings"><div className="room-choices"><button type="button" aria-pressed={scope==="personal"} onClick={()=>setScope("personal")}>我的配置</button>{settings.isAdmin&&<button type="button" aria-pressed={scope==="shared"} onClick={()=>setScope("shared")}>全站共享配置</button>}</div><p className="room-chat-note">{scope==="shared"?"管理员提供的共享密钥供登录用户聊天使用。":"个人密钥只供自己的账号使用，优先由你主动选择。"}{active?` 已配置 ${active.provider} / ${active.model}；重新保存会替换密钥。`:" 尚未配置。"}</p><form onSubmit={save}><label>服务商<select value={provider} onChange={e=>{setProvider(e.target.value);setModel(defaults[e.target.value]);}}><option value="deepseek">DeepSeek</option><option value="openai">OpenAI</option></select></label><label>模型<input value={model} onChange={e=>setModel(e.target.value)} maxLength={120} required /></label><label>API Key<input type="password" autoComplete="off" value={apiKey} onChange={e=>setApiKey(e.target.value)} placeholder="输入新的 API Key" minLength={8} maxLength={512} required /></label><div className="room-ai-buttons"><button type="submit" disabled={configBusy}>保存配置</button>{active&&<button type="button" disabled={configBusy} onClick={()=>void remove()}>删除密钥</button>}</div></form><p className="room-chat-note">密钥加密保存在服务器，页面不会再次显示完整密钥；请使用对应服务商的官方密钥。</p></div>}
    <div ref={messagesRef} onScroll={event=>{const box=event.currentTarget;followLatest.current=box.scrollHeight-box.scrollTop-box.clientHeight<60;}} className="room-chat-messages" aria-label="聊天记录" aria-live="polite">{messages.length === 0 && !busy ? <p>想聊点什么？我在听哦。</p> : messages.map((item,i)=><p className={item.role==="user"?"is-user":"is-mascot"} key={i}><strong>{item.role==="user"?"你":"看板娘"}</strong>{item.content}</p>)}{busy&&<><p className="is-user"><strong>你</strong>{draft.trim()}</p><p>她正在思考…</p></>}</div>
    <form onSubmit={send} className="room-chat-form"><label className="sr-only" htmlFor="room-chat-input">输入聊天内容</label><textarea id="room-chat-input" disabled={busy} value={draft} onChange={e=>setDraft(e.target.value)} maxLength={maxMessageLength} placeholder="和她说点什么…" rows={2}/><button disabled={busy||!draft.trim()||!(source==="shared"?settings.sharedAvailable:settings.personal)} type="submit">发送</button></form><div className="room-chat-bottom"><button type="button" disabled={!messages.length||busy} onClick={()=>setMessages([])}>清空对话</button><span>AI 只读取近期对话</span></div>{status&&<p className="room-chat-status" role="status">{status}</p>}</>}
  </section>;
}

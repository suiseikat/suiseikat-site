"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Check, LoaderCircle, RotateCcw, Sparkles } from "lucide-react";
import type { AkinatorAction, AkinatorRegion, AkinatorReply, AkinatorView } from "@/lib/akinator-types";

const answers = ["是", "不是", "不知道", "可能是", "可能不是"];
export function AkinatorGame() {
  const [region, setRegion] = useState<AkinatorRegion>("cn");
  const [game, setGame] = useState<AkinatorView | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function act(action: AkinatorAction, answer?: number) {
    if (pending.current) return;
    const controller = new AbortController(); pending.current = controller;
    const timer = setTimeout(() => controller.abort("timeout"), 18_000);
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/akinator", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, region, answer, turn: game?.turn }), signal: controller.signal });
      const data: AkinatorReply = await response.json();
      if (!response.ok || !data.game) {
        if (["UPSTREAM", "EXPIRED", "STALE"].includes(data.code ?? "")) { setGame(null); setConfirmed(false); }
        setError(data.error || "游戏暂时不可用，请稍后再试。"); return;
      }
      setGame(data.game); setConfirmed(false);
    } catch {
      if (!controller.signal.aborted || controller.signal.reason === "timeout") {
        setGame(null); setError("连接中断或等待超时，请重新开始。不会自动重复提交你的回答。");
      }
    } finally {
      clearTimeout(timer);
      if (!controller.signal.aborted || controller.signal.reason === "timeout") setBusy(false);
      if (pending.current === controller) pending.current = null;
    }
  }

  return <div className="aki-game" aria-busy={busy}>
    <aside className="aki-oracle">
      <span className="aki-kicker"><Sparkles size={14} /> A MIND-READING EXPERIMENT</span>
      <div className="aki-mascot"><img src="/mascot-companion-reading.webp" alt="小站看板娘正在思考" width="320" height="320" /></div>
      <h3>藏好你的答案。</h3><p>在心里想一个真实人物或虚构角色。回答几个问题，看看我能不能猜到。</p>
      <div className="aki-language"><label htmlFor="aki-language">题库语言</label><select id="aki-language" value={region} disabled={busy || Boolean(game)} onChange={event => setRegion(event.target.value as AkinatorRegion)}><option value="cn">中文</option><option value="en">English</option><option value="jp">日本語</option></select></div>
      <small>答案和题库语言会发送给 Akinator。不会发送你的小站账号、密码或阅读记录。已开启内容过滤。</small>
    </aside>
    <section className="aki-panel">
      <header><span>{game ? `QUESTION / ${String(game.step + 1).padStart(2, "0")}` : "AKINATOR / 猜人物"}</span>{game && <button type="button" disabled={busy} onClick={() => { setGame(null); setConfirmed(false); setError(""); }}><RotateCcw size={14} /> 换个角色</button>}</header>
      {game && <div className="aki-progress" role="progressbar" aria-label="猜测进度" aria-valuenow={Math.round(game.progress)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${game.progress}%` }} /></div>}
      {error && <div className="aki-error" role="alert"><strong>连接暂时没有成功</strong><p>{error}</p><a href="https://cn.akinator.com/" target="_blank" rel="noopener noreferrer">打开官方游戏 <ArrowUpRight size={14} /></a></div>}
      {game?.finished && <div className="aki-live" role="status"><span className="aki-question-number">YOU WIN THIS ROUND</span><h3>这次把我难住了。</h3><p>当前安全题库没有给出可展示的答案。再想一个角色，我们重新来过。</p><button type="button" className="aki-primary" disabled={busy} onClick={() => void act("start")}><RotateCcw size={16} /> 再玩一局</button></div>}
      <div className="aki-live" aria-live="polite" aria-atomic="true" hidden={Boolean(game?.finished)}>
        {!game ? <><span className="aki-question-number">{busy ? "CONNECTING" : "READY WHEN YOU ARE"}</span><h3>想一个人，<br />让我来猜。</h3><p>不用输入名字。准备好后，再开始这场猜心实验。</p><button type="button" className="aki-primary" disabled={busy} onClick={() => void act("start")}>{busy ? <LoaderCircle className="aki-spin" size={18} /> : <Sparkles size={18} />}{busy ? "正在连接题库…" : error ? "重新连接" : "开始猜人物"}</button></> : game.guess ? <><span className="aki-question-number">{confirmed ? "A LITTLE MAGIC" : "I THINK I KNOW"}</span>{game.guess.image && <img className="aki-guess-photo" src={game.guess.image} alt={game.guess.name} referrerPolicy="no-referrer" width="180" height="180" />}<h3>{confirmed ? "猜中了！" : "你想的是不是…"}<br /><span>{game.guess.name}</span></h3><p>{game.guess.description}</p>{confirmed ? <button type="button" className="aki-primary" disabled={busy} onClick={() => void act("start")}><RotateCcw size={16} /> 再玩一局</button> : <div className="aki-guess-actions"><button type="button" className="aki-primary" disabled={busy} onClick={() => setConfirmed(true)}><Check size={16} /> 就是这个角色</button><button type="button" disabled={busy} onClick={() => void act("continue")}>猜错了，继续</button></div>}</> : <><span className="aki-question-number">第 {game.step + 1} 题 · 凭第一感觉回答</span><h3 className="aki-question">{game.question}</h3><div className="aki-answers">{answers.map((label, index) => <button type="button" key={label} disabled={busy} onClick={() => void act("answer", index)}><span>{String(index + 1).padStart(2, "0")}</span>{label}</button>)}</div><button type="button" className="aki-back" disabled={busy || game.step === 0} onClick={() => void act("back")}><ArrowLeft size={15} /> 上一题</button></>}
      </div>
      <footer><span role="status">{busy ? "正在等待 Akinator 回答…" : "每局连接闲置 20 分钟后失效"}</span><a href="https://cn.akinator.com/" target="_blank" rel="noopener noreferrer">Akinator 题库 <ArrowUpRight size={12} /></a></footer>
    </section>
  </div>;
}

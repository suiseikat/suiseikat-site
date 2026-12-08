import { randomBytes } from "node:crypto";
import type { AkinatorAction, AkinatorRegion, AkinatorReply, AkinatorView } from "./akinator-types";

// Only these methods/properties cross the library boundary. Session/signature stay server-side.
export interface AkinatorClient {
  question?: string; answers: string[]; currentStep: number; progress: number; finished?: boolean;
  start(): Promise<unknown>; step(answer: number): Promise<unknown>;
  back(): Promise<unknown>; continue(): Promise<unknown>;
}
type Entry = { client: AkinatorClient | null; view: AkinatorView | null; touched: number; busy: boolean; starts: number[]; requests: number[] };
type Result = { status: number; token?: string; body: AkinatorReply };
const TTL = 20 * 60_000;
const regions = new Set(["cn", "en", "jp"]);
const actions = new Set(["start", "answer", "back", "continue", "end"]);
const text = (value: unknown, max = 600) => typeof value === "string" ? value.slice(0, max) : "";
function photo(value: unknown) {
  try { const url = new URL(String(value)); return url.protocol === "https:" && (url.hostname === "akinator.com" || url.hostname.endsWith(".akinator.com")) ? url.href : null; } catch { return null; }
}
const error = (status: number, message: string, code: string, token?: string): Result => ({ status, token, body: { error: message, code } });

export class AkinatorService {
  private entries = new Map<string, Entry>();
  private starts: number[] = [];
  constructor(private factory: (region: AkinatorRegion) => AkinatorClient, private now = Date.now) {}

  async handle(input: unknown, cookie?: string): Promise<Result> {
    const body = input as { action?: AkinatorAction; region?: AkinatorRegion; answer?: number; turn?: number } | null;
    if (!body || typeof body !== "object" || !actions.has(body.action ?? "")) return error(400, "无效的游戏操作。", "INVALID");
    if (body.action === "start" && !regions.has(body.region ?? "cn")) return error(400, "请选择支持的题库语言。", "INVALID");
    if (body.action === "answer" && (!Number.isInteger(body.answer) || body.answer! < 0 || body.answer! > 4)) return error(400, "请选择一个有效答案。", "INVALID");
    const now = this.now();
    for (const [key, value] of this.entries) if (!value.busy && now - value.touched > TTL) this.entries.delete(key);
    let token = cookie && this.entries.has(cookie) ? cookie : undefined;
    if (!token && body.action === "end") return { status: 200, body: { ended: true } };
    if (!token && body.action !== "start") return error(410, "这局游戏已过期，请重新开始。", "EXPIRED");
    if (!token) {
      if (this.entries.size >= 200) return error(503, "当前玩家较多，请稍后再试。", "CAPACITY");
      token = randomBytes(32).toString("base64url");
      this.entries.set(token, { client: null, view: null, touched: now, busy: false, starts: [], requests: [] });
    }
    const entry = this.entries.get(token)!;
    if (entry.busy) return error(409, "上一条回答还在处理，请稍候。", "BUSY", token);
    entry.requests = entry.requests.filter(time => now - time < 60_000);
    if (entry.requests.length >= 90) return error(429, "操作太快，请稍后继续。", "RATE_LIMIT", token);
    entry.requests.push(now);
    if (body.action === "end") { this.entries.delete(token); return { status: 200, body: { ended: true } }; }
    if (body.action === "start") {
      entry.starts = entry.starts.filter(time => now - time < 60_000);
      this.starts = this.starts.filter(time => now - time < 60_000);
      if (entry.starts.length >= 4 || this.starts.length >= 30) return error(429, "开始得太频繁，请一分钟后再试。", "RATE_LIMIT", token);
      entry.starts.push(now); this.starts.push(now);
    } else {
      if (!entry.client || !entry.view) return error(410, "这局游戏已结束，请重新开始。", "EXPIRED", token);
      if (entry.view.finished) return error(410, "这局已经结束，可以再想一个角色。", "EXPIRED", token);
      if (body.turn !== entry.view.turn) return error(409, "题目已更新，请重新开始这一局。", "STALE", token);
      if (body.action === "back" && (entry.view.step === 0 || entry.view.guess)) return error(400, "现在不能返回上一题。", "INVALID", token);
      if ((body.action === "continue") !== Boolean(entry.view.guess)) return error(400, "当前游戏阶段不支持这个操作。", "INVALID", token);
    }
    entry.busy = true; entry.touched = now;
    try {
      const region = body.action === "start" ? body.region ?? "cn" : entry.view!.region;
      let result: unknown;
      if (body.action === "start") { entry.client = this.factory(region); result = await entry.client.start(); }
      else if (body.action === "answer") result = await entry.client!.step(body.answer!);
      else if (body.action === "back") result = await entry.client!.back();
      else result = await entry.client!.continue();
      if (result instanceof Error) throw result;
      const data = (result ?? {}) as Record<string, unknown>;
      if (typeof data.completion === "string" && data.completion.startsWith("KO")) throw Error("upstream");
      const guess = data.id_proposition || data.id_base_proposition ? { name: text(data.name_proposition, 160), description: text(data.description_proposition), image: photo(data.photo) } : null;
      const client = entry.client!;
      const question = text(client.question);
      if (!guess && (!question || !Number.isFinite(client.currentStep) || !Number.isFinite(client.progress))) throw Error("invalid upstream response");
      if (guess && !guess.name) throw Error("invalid guess");
      entry.view = { region, turn: (entry.view?.turn ?? 0) + 1, step: client.currentStep, progress: Math.max(0, Math.min(100, client.progress)), question, answers: client.answers.slice(0, 5).map(value => text(value, 100)), guess, finished: Boolean(client.finished) };
      return { status: 200, token, body: { game: entry.view } };
    } catch (cause) {
      // A failed answer may have reached upstream. Never retry it against a stale question.
      entry.client = null; entry.view = null;
      const status = (cause as { response?: { status?: number } })?.response?.status;
      return error(502, status === 403 || status === 429 ? "Akinator 暂时拦截了游戏连接，请稍后重试，或打开官方游戏。" : "暂时无法连接 Akinator 服务，请稍后重新开始，或换一个题库语言。", "UPSTREAM", token);
    } finally { entry.busy = false; }
  }
}

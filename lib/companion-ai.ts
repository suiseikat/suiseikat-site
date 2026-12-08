import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { db } from "@/lib/community-db";

export const providers = { deepseek: { endpoint: "https://api.deepseek.com/chat/completions", model: "deepseek-flash" }, openai: { endpoint: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini" } } as const;
export type Provider = keyof typeof providers;
type Config = { provider: Provider; model: string; encrypted: string };
function database() {
  const conn = db();
  conn.exec(`CREATE TABLE IF NOT EXISTS companion_ai_config (owner TEXT PRIMARY KEY, provider TEXT NOT NULL, model TEXT NOT NULL, encrypted TEXT NOT NULL); CREATE TABLE IF NOT EXISTS companion_ai_usage (user_id TEXT NOT NULL, day TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id,day));`);
  return conn;
}
function secretKey() {
  const base = process.env.SITE_DATA_FILE ? path.dirname(process.env.SITE_DATA_FILE) : path.join(process.cwd(), "data");
  const file = path.join(base, ".companion-ai-key");
  mkdirSync(base, { recursive: true });
  try { writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 }); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
  const key = readFileSync(file);
  if (key.length !== 32) throw new Error("Invalid AI key encryption secret");
  return key;
}
function seal(value: string) { const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", secretKey(), iv); return [iv, cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()].map(x => x.toString("base64url")).join("."); }
function unseal(value: string) { const [iv, data, final, tag] = value.split(".").map(x => Buffer.from(x, "base64url")); const decipher = createDecipheriv("aes-256-gcm", secretKey(), iv); decipher.setAuthTag(tag); return Buffer.concat([decipher.update(Buffer.concat([data,final])), decipher.final()]).toString("utf8"); }
export function getConfig(owner: string): Config | null { return (database().prepare("SELECT provider,model,encrypted FROM companion_ai_config WHERE owner=?").get(owner) as Config | undefined) || null; }
export function saveConfig(owner: string, provider: unknown, model: unknown, apiKey: unknown) {
  if (typeof provider !== "string" || !Object.hasOwn(providers, provider) || typeof model !== "string" || !/^[\w.:-]{1,120}$/.test(model) || typeof apiKey !== "string" || apiKey.length < 8 || apiKey.length > 512 || !/^[\x21-\x7e]+$/.test(apiKey)) throw new Error("请填写有效的服务商、模型和 API 密钥。");
  database().prepare("INSERT INTO companion_ai_config(owner,provider,model,encrypted) VALUES(?,?,?,?) ON CONFLICT(owner) DO UPDATE SET provider=excluded.provider,model=excluded.model,encrypted=excluded.encrypted").run(owner, provider, model, seal(apiKey));
}
export function deleteConfig(owner: string) { database().prepare("DELETE FROM companion_ai_config WHERE owner=?").run(owner); }
export function credentials(owner: string) { const value=getConfig(owner); return value ? { ...value, apiKey: unseal(value.encrypted) } : null; }
export function reserveShared(userId: string) {
  const conn = database(), day = new Date().toISOString().slice(0,10);
  const result = conn.prepare("INSERT INTO companion_ai_usage(user_id,day,used) VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET used=used+1 WHERE used<20").run(userId,day);
  return Number(result.changes) > 0;
}

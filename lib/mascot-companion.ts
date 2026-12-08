export const MASCOT_ENABLED_KEY = "suiseikat:mascot-enabled";
export const RECENT_READING_KEY = "suiseikat:recent-reading";
export const READING_ACTIVITY_EVENT = "comet:reading-activity";
export type RecentReading = { id: string; title: string; at: number };
export type CompanionNovel = { id: string; title: string; author?: string; featured?: boolean };
const novelId = /^[0-9a-f-]{36}$/i;

export function parseRecentReading(raw: string | null): RecentReading | null {
  try {
    const value = JSON.parse(raw || "null");
    if (!value || typeof value.id !== "string" || !novelId.test(value.id) || typeof value.title !== "string" || !value.title.trim()
      || !Number.isFinite(value.at) || value.at <= 0 || value.at > Date.now() + 60_000) return null;
    return { id: value.id, title: value.title.slice(0, 160), at: value.at };
  } catch { return null; }
}

export function recordRecentReading(id: string, title: string, scope?: string) {
  if (typeof window === "undefined" || !novelId.test(id)) return;
  try {
    const account = scope === "guest" ? null : scope || localStorage.getItem("reading:active-account");
    localStorage.setItem(account ? `${RECENT_READING_KEY}:user:${account}` : RECENT_READING_KEY, JSON.stringify({ id, title: title.slice(0, 160), at: Date.now() }));
  } catch { /* Optional storage. */ }
  window.dispatchEvent(new Event(READING_ACTIVITY_EVENT));
}

export function companionGreeting(hour: number) {
  if (hour >= 5 && hour < 11) return "早上好。今天也挑一个喜欢的故事吧。";
  if (hour >= 11 && hour < 17) return "午后好。给自己留一点读故事的时间？";
  if (hour >= 17 && hour < 23) return "晚上好。忙完一天，我陪你翻几页。";
  return "夜深啦。故事可以慢慢读，眼睛也要休息哦。";
}

export function pickCompanionNovel(novels: CompanionNovel[], avoidId?: string, random = Math.random): CompanionNovel | null {
  const valid = novels.filter(novel => novelId.test(novel.id) && typeof novel.title === "string" && novel.title.trim());
  const different = valid.filter(novel => novel.id !== avoidId);
  const candidates = different.length ? different : valid;
  const featured = candidates.filter(novel => novel.featured);
  const pool = featured.length ? featured : candidates;
  return pool.length ? pool[Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)))] : null;
}

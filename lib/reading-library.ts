import "server-only";
import { db, getNovelRow } from "@/lib/community-db";
import { validateReadingPatch, type LibraryEntry, type LibrarySummary, type ReadingStatus } from "@/lib/reading-types";

type Row = { novel_id: string; title: string; author: string; cover_name: string | null; format: string; status: ReadingStatus; favorite: number; progress_json: string | null; bookmarks_json: string; version: number; updated_at: string; last_read_at: string | null };
const select = `SELECT l.*,n.title,n.author,n.cover_name,n.format FROM user_library l JOIN novels n ON n.id=l.novel_id WHERE l.user_id=? AND n.deleted_at IS NULL`;
function entry(row: Row): LibraryEntry {
  return { novelId: row.novel_id, title: row.title, author: row.author, coverUrl: row.cover_name ? `/api/novels/cover/${row.cover_name}` : null, format: row.format,
    status: row.status, favorite: Boolean(row.favorite), progress: row.progress_json ? JSON.parse(row.progress_json) : null,
    bookmarks: JSON.parse(row.bookmarks_json), version: row.version, updatedAt: row.updated_at, lastReadAt: row.last_read_at };
}
export function readingEntry(userId: string, novelId: string) {
  const row = db().prepare(select + " AND l.novel_id=?").get(userId, novelId) as Row | undefined;
  return row ? entry(row) : null;
}
export function readingLibrary(userId: string): LibrarySummary {
  const entries = (db().prepare(select + " ORDER BY COALESCE(l.last_read_at,l.updated_at) DESC").all(userId) as Row[]).map(entry);
  const total = db().prepare("SELECT COALESCE(SUM(seconds),0) AS seconds,COUNT(DISTINCT day) AS days FROM reading_daily WHERE user_id=? AND seconds>0").get(userId) as { seconds: number; days: number };
  const daily = db().prepare("SELECT day,SUM(seconds) AS seconds FROM reading_daily WHERE user_id=? GROUP BY day ORDER BY day DESC LIMIT 30").all(userId) as Array<{ day: string; seconds: number }>;
  return { entries, daily, stats: { books: entries.length, reading: entries.filter(e => e.status === "reading").length, finished: entries.filter(e => e.status === "finished").length, favorites: entries.filter(e => e.favorite).length, seconds: Number(total.seconds), days: Number(total.days) } };
}
export function saveReadingEntry(userId: string, novelId: string, baseVersion: number, raw: unknown) {
  if (!getNovelRow(novelId)) throw new Error("BOOK_NOT_FOUND");
  const patch = validateReadingPatch(raw), database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    const current = readingEntry(userId, novelId);
    if ((current?.version ?? 0) !== baseVersion) { database.exec("ROLLBACK"); return { conflict: true as const, entry: current }; }
    const now = new Date().toISOString();
    const status = patch.status ?? (patch.progress && current?.status !== "finished" ? "reading" : current?.status ?? "want");
    database.prepare(`INSERT INTO user_library(user_id,novel_id,status,favorite,progress_json,bookmarks_json,version,updated_at,last_read_at) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,novel_id) DO UPDATE SET status=excluded.status,favorite=excluded.favorite,progress_json=excluded.progress_json,bookmarks_json=excluded.bookmarks_json,version=excluded.version,updated_at=excluded.updated_at,last_read_at=excluded.last_read_at`)
      .run(userId, novelId, status, Number(patch.favorite ?? current?.favorite ?? false), JSON.stringify(patch.progress ?? current?.progress ?? null), JSON.stringify(patch.bookmarks ?? current?.bookmarks ?? []), (current?.version ?? 0) + 1, now, patch.progress ? now : current?.lastReadAt ?? null);
    const result = readingEntry(userId, novelId);
    database.exec("COMMIT"); return { conflict: false as const, entry: result };
  } catch (error) { database.exec("ROLLBACK"); throw error; }
}
export function recordReadingTime(userId: string, novelId: string, sessionId: string, elapsed: number) {
  if (!getNovelRow(novelId)) throw new Error("BOOK_NOT_FOUND");
  const database = db(), now = new Date(), iso = now.toISOString();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  database.exec("BEGIN IMMEDIATE");
  try {
    const old = database.prepare("SELECT novel_id,elapsed,last_at FROM reading_sessions WHERE user_id=? AND session_id=?").get(userId, sessionId) as { novel_id: string; elapsed: number; last_at: string } | undefined;
    if (old && old.novel_id !== novelId) throw new Error("SESSION_BOOK_MISMATCH");
    const delta = Math.min(Math.max(0, elapsed - (old?.elapsed ?? 0)), old ? Math.max(0, Math.floor((now.getTime() - Date.parse(old.last_at)) / 1000)) : 30, 60);
    if (!old || elapsed > old.elapsed) {
      database.prepare("INSERT INTO reading_sessions(user_id,session_id,novel_id,elapsed,last_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,session_id) DO UPDATE SET elapsed=excluded.elapsed,last_at=excluded.last_at").run(userId, sessionId, novelId, elapsed, iso);
      if (delta > 0) database.prepare("INSERT INTO reading_daily(user_id,novel_id,day,seconds) VALUES(?,?,?,?) ON CONFLICT(user_id,novel_id,day) DO UPDATE SET seconds=seconds+excluded.seconds").run(userId, novelId, day, delta);
    }
    database.exec("COMMIT"); return delta;
  } catch (error) { database.exec("ROLLBACK"); throw error; }
}

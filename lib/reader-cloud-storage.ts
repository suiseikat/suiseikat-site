import type { CloudBookmark, ReadingPosition } from "@/lib/reading-types";
export const READER_CHANGED_EVENT = "comet:reader-changed";
function parse<T>(raw: string | null, fallback: T): T { try { return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; } }
export function readerKey(scope: string, name: string, id: string) {
  return scope === "guest" ? `novel:${name}:${id}` : `novel:user:${scope}:${name}:${id}`;
}
export function readSnapshot(scope: string, id: string, epub: boolean): { progress?: ReadingPosition; bookmarks: CloudBookmark[] } {
  const marks = parse<CloudBookmark[]>(localStorage.getItem(readerKey(scope, "bookmarks", id)), []);
  const bookmarks: CloudBookmark[] = Array.isArray(marks) ? marks.slice(0, 150) : [];
  if (epub) {
    const cfi = localStorage.getItem(readerKey(scope, "epub-progress", id));
    const meta = parse<Partial<ReadingPosition>>(localStorage.getItem(readerKey(scope, "position-meta", id)), {}) || {};
    return { bookmarks, ...(cfi?.startsWith("epubcfi(") ? { progress: { kind: "epub", cfi, chapter: meta.chapter, percent: meta.percent } as ReadingPosition } : {}) };
  }
  const raw = parse<Partial<ReadingPosition> | null>(localStorage.getItem(readerKey(scope, "progress", id)), null);
  return { bookmarks, ...(raw && Number.isInteger(raw.chapter) ? { progress: { kind: "legacy", chapter: raw.chapter, page: raw.page ?? 0, scrollTop: raw.scrollTop ?? 0, percent: raw.percent } as ReadingPosition } : {}) };
}
export function writeSnapshot(scope: string, id: string, progress: ReadingPosition | null | undefined, bookmarks: CloudBookmark[]) {
  if (!progress) for (const name of ["epub-progress", "position-meta", "progress"]) localStorage.removeItem(readerKey(scope, name, id));
  if (progress?.kind === "epub") {
    localStorage.setItem(readerKey(scope, "epub-progress", id), progress.cfi || "");
    localStorage.setItem(readerKey(scope, "position-meta", id), JSON.stringify(progress));
  } else if (progress?.kind === "legacy") localStorage.setItem(readerKey(scope, "progress", id), JSON.stringify(progress));
  localStorage.setItem(readerKey(scope, "bookmarks", id), JSON.stringify(bookmarks));
}
export function readerChanged(id: string) { window.dispatchEvent(new CustomEvent(READER_CHANGED_EVENT, { detail: { id } })); }

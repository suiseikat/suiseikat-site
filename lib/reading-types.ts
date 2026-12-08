export type ReadingStatus = "want" | "reading" | "finished";
export type ReadingPosition = { kind: "epub" | "legacy"; cfi?: string; chapter?: number; page?: number; scrollTop?: number; percent?: number };
export type CloudBookmark = { id: string; chapter: number; chapterTitle: string; scrollTop: number; page?: number; cfi?: string; note: string; createdAt: string };
export type LibraryEntry = {
  novelId: string; title: string; author: string; coverUrl: string | null; format: string;
  status: ReadingStatus; favorite: boolean; progress: ReadingPosition | null; bookmarks: CloudBookmark[];
  version: number; updatedAt: string; lastReadAt: string | null;
};
export type LibrarySummary = { entries: LibraryEntry[]; stats: { books: number; reading: number; finished: number; favorites: number; seconds: number; days: number }; daily: Array<{ day: string; seconds: number }> };

export function validateReadingPatch(input: unknown): { status?: ReadingStatus; favorite?: boolean; progress?: ReadingPosition; bookmarks?: CloudBookmark[] } {
  if (!input || typeof input !== "object") throw new Error("无效的书架数据。");
  const value = input as Record<string, unknown>, result: ReturnType<typeof validateReadingPatch> = {};
  if (value.status !== undefined) {
    if (!["want", "reading", "finished"].includes(String(value.status))) throw new Error("无效的阅读状态。");
    result.status = value.status as ReadingStatus;
  }
  if (value.favorite !== undefined) {
    if (typeof value.favorite !== "boolean") throw new Error("无效的收藏状态。");
    result.favorite = value.favorite;
  }
  if (value.progress !== undefined) {
    if (!value.progress || typeof value.progress !== "object") throw new Error("无效的阅读位置。");
    const p = value.progress as Record<string, unknown>;
    if (p.kind !== "epub" && p.kind !== "legacy") throw new Error("无效的阅读器类型。");
    const next: ReadingPosition = { kind: p.kind };
    if (p.kind === "epub") {
      if (typeof p.cfi !== "string" || !p.cfi.startsWith("epubcfi(") || p.cfi.length > 4096) throw new Error("无效的 EPUB 阅读位置。");
      next.cfi = p.cfi;
    }
    for (const key of ["chapter", "page", "scrollTop", "percent"] as const) {
      if (p[key] === undefined) continue;
      if (typeof p[key] !== "number" || !Number.isFinite(p[key]) || p[key] < 0 || p[key] > (key === "percent" ? 100 : 10_000_000)) throw new Error("无效的进度数值。");
      next[key] = p[key];
    }
    if (p.kind === "legacy" && !Number.isInteger(next.chapter)) throw new Error("无效的章节。");
    result.progress = next;
  }
  if (value.bookmarks !== undefined) {
    if (!Array.isArray(value.bookmarks) || value.bookmarks.length > 150) throw new Error("书签最多保存 150 条。");
    const ids = new Set<string>();
    result.bookmarks = value.bookmarks.map(item => {
      if (!item || typeof item !== "object") throw new Error("无效的书签。");
      const b = item as Record<string, unknown>;
      if (typeof b.id !== "string" || !/^[0-9a-f-]{36}$/i.test(b.id) || ids.has(b.id) || !Number.isInteger(b.chapter) || Number(b.chapter) < 0 || Number(b.chapter) > 100000
        || typeof b.chapterTitle !== "string" || b.chapterTitle.length > 240 || typeof b.note !== "string" || b.note.length > 500
        || typeof b.createdAt !== "string" || !Number.isFinite(Date.parse(b.createdAt)) || typeof b.scrollTop !== "number" || !Number.isFinite(b.scrollTop) || b.scrollTop < 0 || b.scrollTop > 10_000_000) throw new Error("无效的书签。");
      ids.add(b.id);
      const next: CloudBookmark = { id: b.id, chapter: Number(b.chapter), chapterTitle: b.chapterTitle, note: b.note, createdAt: new Date(b.createdAt).toISOString(), scrollTop: b.scrollTop };
      if (b.cfi !== undefined) { if (typeof b.cfi !== "string" || !b.cfi.startsWith("epubcfi(") || b.cfi.length > 4096) throw new Error("无效的书签位置。"); next.cfi = b.cfi; }
      if (b.page !== undefined) { if (!Number.isInteger(b.page) || Number(b.page) < 0 || Number(b.page) > 100000) throw new Error("无效的书签页码。"); next.page = Number(b.page); }
      return next;
    });
  }
  if (!Object.keys(result).length) throw new Error("没有需要保存的内容。");
  return result;
}

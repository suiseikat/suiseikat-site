import { db } from "@/lib/community-db";
import { sessionUser } from "@/lib/session";
import { readingBody, readingHeaders } from "@/lib/reading-request";
import { PIXEL_BOARD_SIZE, PIXEL_BATCH_SIZE } from "@/lib/pixel-board";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const PAGE_SIZE = 10_000;
let initialized: ReturnType<typeof db> | undefined;

function store() {
  const database = db();
  if (database === initialized) return database;
  database.exec(`CREATE TABLE IF NOT EXISTS creative_pixels (
    pos INTEGER PRIMARY KEY, color TEXT NOT NULL, user_id TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS creative_pixel_version (
    id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO creative_pixel_version(id, version) VALUES (1, 0)`);
  initialized = database;
  return database;
}

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: readingHeaders });
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const cursor = Number(query.get("cursor") ?? -1);
  if (!Number.isInteger(cursor) || cursor < -1 || cursor >= PIXEL_BOARD_SIZE ** 2) {
    return json({ error: "参数无效。" }, 400);
  }
  const database = store();
  const { version } = database.prepare("SELECT version FROM creative_pixel_version WHERE id=1").get() as { version: number };
  const user = sessionUser(request);
  const canPaint = Boolean(user && !user.disabled);
  if (cursor === -1 && query.get("version") === String(version)) {
    return json({ unchanged: true, version, canPaint });
  }
  const pixels = database.prepare("SELECT pos, color FROM creative_pixels WHERE pos > ? ORDER BY pos LIMIT ?")
    .all(cursor, PAGE_SIZE + 1) as { pos: number; color: string }[];
  const hasMore = pixels.length > PAGE_SIZE;
  if (hasMore) pixels.pop();
  return json({
    size: PIXEL_BOARD_SIZE,
    pixels,
    next: hasMore ? pixels.at(-1)!.pos : null,
    canPaint,
    version,
  });
}

export async function POST(request: Request) {
  const user = sessionUser(request);
  if (!user || user.disabled) return json({ error: "登录后可以参与绘制。" }, 401);

  const edits = new Map<number, string>();
  try {
    const body = await readingBody(request);
    // Keep single-pixel requests from an older open tab compatible.
    const points = body.pixels === undefined ? [body] : body.pixels;
    if (!Array.isArray(points) || !points.length || points.length > PIXEL_BATCH_SIZE) throw new Error();
    for (const point of points) {
      const { x, y, color } = point ?? {};
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 ||
          x >= PIXEL_BOARD_SIZE || y >= PIXEL_BOARD_SIZE ||
          typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) throw new Error();
      edits.set(y * PIXEL_BOARD_SIZE + x, color.toUpperCase());
    }
  } catch {
    return json({ error: "像素数据无效，未保存本批笔迹。" }, 400);
  }

  const viewer = sessionUser(request);
  if (!viewer || viewer.disabled || viewer.id !== user.id) {
    return json({ error: "登录已失效，请重新登录后保存。" }, 401);
  }
  const database = store();
  const updatedAt = new Date().toISOString();
  const upsert = database.prepare(`INSERT INTO creative_pixels (pos, color, user_id, updated_at)
    VALUES (?, ?, ?, ?) ON CONFLICT(pos) DO UPDATE SET
    color=excluded.color, user_id=excluded.user_id, updated_at=excluded.updated_at`);
  try {
    database.exec("BEGIN IMMEDIATE");
    try {
      for (const [position, color] of edits) upsert.run(position, color, user.id, updatedAt);
      database.prepare("UPDATE creative_pixel_version SET version=version+1 WHERE id=1").run();
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  } catch {
    return json({ error: "笔迹暂时无法保存，请重试。" }, 503);
  }
  return json({ ok: true, saved: edits.size });
}

import "server-only";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { mkdirSync, openSync, closeSync, readSync, writeSync, ftruncateSync, fsyncSync, statSync, unlinkSync, createReadStream } from "node:fs";
import { Readable } from "node:stream";
import path from "node:path";
import { db, getUserById } from "@/lib/community-db";
import { sessionUser } from "@/lib/session";
import { isSameOrigin } from "@/lib/request-origin";
import { previewFormat } from "@/lib/drive-preview-types";
import type { PublicUser } from "@/lib/community-types";

export const DRIVE_CHUNK_BYTES = 8 * 1024 * 1024;
const directory = process.env.DRIVE_DATA_DIR ?? path.join(path.dirname(process.env.SITE_DATA_FILE ?? path.join(process.cwd(), "data/site.sqlite")), "drive");
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
type DriveRow = { id: string; owner: string; name: string; size: number; offset: number; state: string; created: string; touched: number; share: string | null; expires: number | null; public: number; folder_id: string | null; public_folder_id: string | null; public_name: string | null; publication_id: string | null };
type DriveScope = "private" | "public";
type FolderRow = { id: string; owner: string; name: string; parent_id: string | null; created: string; source_id: string | null; cover_file_id: string | null; publication_parent_id: string | null; public_edits: number; published?: number };
const initialized = new WeakSet<ReturnType<typeof db>>();
const pageSize = 50;
const publicFolderEdit = { name: 1, position: 2, cover: 4 };

export class DriveError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

function database() {
  const database = db();
  if (initialized.has(database)) return database;
  transaction(() => {
    database.exec(`
    CREATE TABLE IF NOT EXISTS drive_access (user_id TEXT PRIMARY KEY, granted_by TEXT NOT NULL, granted_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS drive_files (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL,
      offset INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'uploading',
      created TEXT NOT NULL, touched INTEGER NOT NULL, share TEXT UNIQUE, expires INTEGER
    );
    CREATE INDEX IF NOT EXISTS drive_files_owner ON drive_files(owner, created);
    CREATE TABLE IF NOT EXISTS drive_folders (
      id TEXT PRIMARY KEY, scope TEXT NOT NULL, owner TEXT NOT NULL,
      parent_id TEXT, name TEXT NOT NULL, created TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS drive_folders_parent ON drive_folders(scope, parent_id, name COLLATE NOCASE);
    `);
    const columns = new Set((database.prepare("PRAGMA table_info(drive_files)").all() as { name: string }[]).map(column => column.name));
    if (!columns.has("public")) database.exec("ALTER TABLE drive_files ADD COLUMN public INTEGER NOT NULL DEFAULT 0");
    if (!columns.has("folder_id")) database.exec("ALTER TABLE drive_files ADD COLUMN folder_id TEXT");
    if (!columns.has("public_folder_id")) database.exec("ALTER TABLE drive_files ADD COLUMN public_folder_id TEXT");
    if (!columns.has("public_name")) database.exec("ALTER TABLE drive_files ADD COLUMN public_name TEXT");
    const folderColumns = database.prepare("PRAGMA table_info(drive_folders)").all() as { name: string }[];
    if (!folderColumns.some(column => column.name === "source_id")) database.exec("ALTER TABLE drive_folders ADD COLUMN source_id TEXT");
    if (!folderColumns.some(column => column.name === "cover_file_id")) database.exec("ALTER TABLE drive_folders ADD COLUMN cover_file_id TEXT");
    if (!folderColumns.some(column => column.name === "public_edits")) database.exec("ALTER TABLE drive_folders ADD COLUMN public_edits INTEGER NOT NULL DEFAULT 0");
    if (!folderColumns.some(column => column.name === "publication_parent_id")) database.exec(`
      ALTER TABLE drive_folders ADD COLUMN publication_parent_id TEXT;
      UPDATE drive_folders AS child SET publication_parent_id=parent_id
      WHERE child.source_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM drive_folders parent WHERE parent.id=child.parent_id AND parent.source_id IS NOT NULL AND parent.owner=child.owner
      );
    `);
    if (!columns.has("publication_id")) database.exec(`
      ALTER TABLE drive_files ADD COLUMN publication_id TEXT;
      UPDATE drive_files AS file SET publication_id=public_folder_id WHERE file.public=1 AND EXISTS (
        SELECT 1 FROM drive_folders folder WHERE folder.id=file.public_folder_id AND folder.source_id IS NOT NULL AND folder.owner=file.owner
      );
    `);
    database.exec(`
      CREATE INDEX IF NOT EXISTS drive_files_directory ON drive_files(owner, folder_id, state, created);
      CREATE INDEX IF NOT EXISTS drive_files_public_directory ON drive_files(public_folder_id, created) WHERE state='ready' AND public=1;
      CREATE UNIQUE INDEX IF NOT EXISTS drive_folders_source ON drive_folders(source_id) WHERE source_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS drive_publication_children ON drive_folders(publication_parent_id) WHERE publication_parent_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS drive_publication_files ON drive_files(publication_id) WHERE publication_id IS NOT NULL;
    `);
  });
  initialized.add(database);
  return database;
}

export function driveAllowed(user: PublicUser | null) {
  return Boolean(user && !user.disabled && (user.role === "admin" || database().prepare("SELECT 1 FROM drive_access WHERE user_id=?").get(user.id)));
}

export function driveUser(request: Request, admin = false): PublicUser {
  const user = sessionUser(request);
  if (!user || user.disabled) throw new DriveError("请先登录。", 401);
  if (admin ? user.role !== "admin" : !driveAllowed(user)) throw new DriveError("请联系管理员开通网盘权限。", 403);
  if (!["GET", "HEAD"].includes(request.method) && !isSameOrigin(request)) throw new DriveError("请求来源无效。", 403);
  return user;
}

export function driveJson(value: unknown, status = 200) { return Response.json(value, { status, headers }); }
export function driveFailure(error: unknown) {
  if (error instanceof DriveError) return driveJson({ error: error.message }, error.status);
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === "ENOSPC") return driveJson({ error: "服务器磁盘空间不足，请联系管理员。" }, 507);
  console.error("File drive operation failed", code ?? (error instanceof Error ? error.message : "unknown"));
  return driveJson({ error: "操作暂时失败，请稍后重试。" }, 500);
}

async function limitedBody(request: Request, limit: number) {
  if (Number(request.headers.get("content-length")) > limit) throw new DriveError("请求过大，请分块上传。", 413);
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const buffers: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) { await reader.cancel(); throw new DriveError("请求过大，请分块上传。", 413); }
      buffers.push(value);
    }
    return Buffer.concat(buffers);
  } finally { reader.releaseLock(); }
}

export async function driveBody(request: Request) {
  try {
    const value = JSON.parse((await limitedBody(request, 16384)).toString());
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch (error) { if (error instanceof DriveError) throw error; throw new DriveError("请求格式无效。"); }
}

function filePath(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new DriveError("文件不存在。", 404);
  return path.join(/* turbopackIgnore: true */ directory, id);
}
function filename(value: unknown) {
  if (typeof value !== "string") throw new DriveError("请填写文件名。");
  const clean = value.normalize("NFC").replace(/[\u0000-\u001f\u007f/\\]/g, "_").trim();
  if (!clean || clean === "." || clean === ".." || Buffer.byteLength(clean) > 240) throw new DriveError("文件名为空或太长，请缩短后重试。");
  return clean;
}
function owned(id: string, user: PublicUser) {
  const row = database().prepare("SELECT * FROM drive_files WHERE id=? AND owner=?").get(id, user.id) as DriveRow | undefined;
  if (!row || row.state === "deleted") throw new DriveError("文件不存在。", 404);
  return row;
}
function entry(row: DriveRow) {
  return { id: row.id, name: row.name, size: row.size, offset: row.offset, state: row.state, created: row.created,
    shareUrl: row.share && (!row.expires || row.expires > Date.now()) ? `/drive/share/${row.share}` : null, expires: row.expires, public: Boolean(row.public) };
}

// SQLite serializes writers. File bytes are synced before committing the offset.
// A failed append can be retried safely by truncating to the last committed offset.
function transaction<T>(operation: () => T): T {
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try { const result = operation(); database.exec("COMMIT"); return result; }
  catch (error) { database.exec("ROLLBACK"); throw error; }
}

function cleanAbandoned() {
  const database = db();
  const rows = database.prepare("SELECT id FROM drive_files WHERE state='deleted' OR (state='uploading' AND touched<?) LIMIT 25").all(Date.now() - 7 * 86400000) as { id: string }[];
  for (const { id } of rows) {
    try { unlinkSync(filePath(id)); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") continue; }
    database.prepare("DELETE FROM drive_files WHERE id=?").run(id);
  }
}

export function driveListOptions(request: Request) {
  const params = new URL(request.url).searchParams;
  return {
    query: params.get("q") ?? "",
    page: Math.max(0, Math.min(1000000, Math.floor(Number(params.get("page")) || 0))),
    folder: params.get("folder") || null,
    directoriesOnly: params.get("folders") === "1",
  };
}

function searchPattern(query: string) { return `%${query.trim().slice(0, 160).replace(/[\\%_]/g, "\\$&")}%`; }

export function listDrive(user: PublicUser, query: string, page: number, folder: string | null = null, directoriesOnly = false) {
  const database = databaseForCleanup();
  const pattern = searchPattern(query);
  const listing = folderListing("private", user, folder, pattern, page, directoriesOnly);
  const total = database.prepare("SELECT count(*) AS count, coalesce(sum(size),0) AS bytes FROM drive_files WHERE owner=? AND state='ready'").get(user.id);
  const rows = listing.capacity ? database.prepare(`SELECT * FROM drive_files WHERE owner=? AND folder_id IS ? AND state='ready' AND name LIKE ? ESCAPE '\\'
    ORDER BY created DESC,id DESC LIMIT ? OFFSET ?`).all(user.id, folder, pattern, listing.capacity, listing.fileOffset) as DriveRow[] : [];
  return { path: listing.path, folders: listing.folders, coverEditable: listing.coverEditable, hasCover: listing.hasCover,
    files: rows.slice(0, pageSize - listing.folders.length).map(row => ({ ...entry(row), editable: true, uploader: user.username })),
    more: listing.more || rows.length === listing.capacity && listing.capacity > 0, totals: total, chunkBytes: DRIVE_CHUNK_BYTES };
}
function databaseForCleanup() { const connection = database(); transaction(cleanAbandoned); return connection; }

export function createUpload(user: PublicUser, body: Record<string, unknown>) {
  const name = filename(body.name), size = body.size;
  const folder = folderId(body.folder);
  const scope = body.scope === "public" ? "public" : "private";
  const directories = body.directories === undefined ? [] : directoryNames(body.directories);
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) throw new DriveError("文件大小无效。");
  databaseForCleanup();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const id = randomUUID();
  const fd = openSync(filePath(id), "wx", 0o600); closeSync(fd);
  try {
    transaction(() => {
      const destination = uploadDestination(scope, user, folder, directories);
      db().prepare("INSERT INTO drive_files(id,owner,name,size,created,touched,folder_id,public,public_folder_id) VALUES(?,?,?,?,?,?,?,?,?)")
        .run(id, user.id, name, size, new Date().toISOString(), Date.now(), destination.privateFolder, Number(scope === "public"), destination.publicFolder);
    });
  }
  catch (error) { unlinkSync(filePath(id)); throw error; }
  return { id, offset: 0, chunkBytes: DRIVE_CHUNK_BYTES };
}

export async function appendUpload(request: Request, id: string) {
  const user = driveUser(request);
  owned(id, user);
  const offset = Number(new URL(request.url).searchParams.get("offset"));
  if (!Number.isSafeInteger(offset) || offset < 0) throw new DriveError("上传位置无效。");
  const bytes = await limitedBody(request, DRIVE_CHUNK_BYTES);
  driveUser(request); // The grant may have been revoked while receiving the body.
  return transaction(() => {
    const row = owned(id, user);
    if (row.state !== "uploading") throw new DriveError("文件已完成上传。", 409);
    if (offset > row.offset) return driveJson({ offset: row.offset }, 409);
    if (offset < row.offset) return driveJson({ offset: row.offset });
    if (!bytes.length || offset + bytes.length > row.size) throw new DriveError("分块长度无效。");
    const fd = openSync(filePath(id), "r+");
    try {
      if (statSync(filePath(id)).size < row.offset) throw new DriveError("上传数据不完整，请重新上传。", 409);
      ftruncateSync(fd, row.offset);
      let written = 0;
      while (written < bytes.length) written += writeSync(fd, bytes, written, bytes.length - written, offset + written);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    db().prepare("UPDATE drive_files SET offset=?,touched=? WHERE id=?").run(offset + bytes.length, Date.now(), id);
    return driveJson({ offset: offset + bytes.length });
  });
}

export function changeFile(user: PublicUser, id: string, body: Record<string, unknown>) {
  const row = owned(id, user);
  if (body.action === "complete") {
    if (row.offset !== row.size || statSync(filePath(id)).size !== row.size) throw new DriveError("文件尚未上传完整。", 409);
    db().prepare("UPDATE drive_files SET state='ready',touched=? WHERE id=?").run(Date.now(), id);
  } else if (body.action === "publish") {
    setFilePublication(row, body.enabled);
  } else if (body.action === "rename") {
    db().prepare("UPDATE drive_files SET name=? WHERE id=?").run(filename(body.name), id);
  } else if (body.action === "share") {
    if (row.state !== "ready") throw new DriveError("请先完成上传。");
    if (![0, 1, 7, 30].includes(Number(body.days))) throw new DriveError("分享期限无效。");
    const token = randomBytes(32).toString("base64url");
    db().prepare("UPDATE drive_files SET share=?,expires=? WHERE id=?").run(token, Number(body.days) ? Date.now() + Number(body.days) * 86400000 : null, id);
  } else if (body.action === "unshare") {
    db().prepare("UPDATE drive_files SET share=NULL,expires=NULL WHERE id=?").run(id);
  } else throw new DriveError("操作无效。");
  return entry(owned(id, user));
}

export function deleteFile(user: PublicUser, id: string) {
  owned(id, user);
  transaction(() => {
    db().prepare("UPDATE drive_files SET state='deleted',share=NULL WHERE id=?").run(id);
  });
  // A failed unlink remains tombstoned and is retried on subsequent operations.
  cleanAbandoned();
}

export function driveGrants() {
  return database().prepare("SELECT a.user_id AS id,u.username FROM drive_access a JOIN users u ON u.id=a.user_id ORDER BY a.granted_at DESC").all();
}
export function grantDrive(admin: PublicUser, id: unknown, enabled: unknown) {
  if (typeof id !== "string" || typeof enabled !== "boolean") throw new DriveError("授权参数无效。");
  const user = getUserById(id);
  if (!user || user.disabled) throw new DriveError("账号不存在或已停用。", 404);
  if (user.role === "admin") throw new DriveError("管理员自动拥有网盘权限。");
  database();
  transaction(() => {
    if (enabled) db().prepare("INSERT OR IGNORE INTO drive_access(user_id,granted_by,granted_at) VALUES(?,?,?)").run(id, admin.id, new Date().toISOString());
    else {
      db().prepare("DELETE FROM drive_access WHERE user_id=?").run(id);
      db().prepare("UPDATE drive_files SET share=NULL,expires=NULL,public=0,public_folder_id=NULL,publication_id=NULL,public_name=NULL WHERE owner=?").run(id);
      const mirrors = db().prepare("SELECT * FROM drive_folders WHERE owner=? AND source_id IS NOT NULL").all(id) as FolderRow[];
      removePublishedFolders(mirrors);
    }
  });
}

export function sharedFile(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new DriveError("分享已失效或文件已被删除。", 404);
  const row = database().prepare("SELECT * FROM drive_files WHERE share=? AND state='ready'").get(token) as DriveRow | undefined;
  if (!row || (row.expires && row.expires <= Date.now()) || !driveAllowed(getUserById(row.owner))) throw new DriveError("分享已失效或文件已被删除。", 404);
  return row;
}
export function shareInfo(token: string) { const row = sharedFile(token); return { name: row.name, size: row.size, expires: row.expires }; }

export function downloadFile(request: Request, id: string, shared = false, publicly = false) {
  const row = publicly ? publicFile(id) : shared ? sharedFile(id) : owned(id, driveUser(request));
  return streamFile(request, row);
}

export async function downloadFolder(request: Request, id: string) {
  const scope = new URL(request.url).searchParams.get("scope") === "public" ? "public" : "private";
  const viewer = scope === "private" ? driveUser(request) : null;
  const connection = database();
  const { zipName, uniqueZipName, zipResponse } = await import("@/lib/drive-folder-zip");
  folderPath(scope, viewer, id);
  const root = getFolder(scope, viewer, id);
  const rootName = zipName(root.name);
  const directories = connection.prepare("SELECT * FROM drive_folders WHERE scope=? AND parent_id=? ORDER BY name COLLATE NOCASE,id");
  const publicEntries = connection.prepare(`SELECT f.* FROM drive_files f JOIN users u ON u.id=f.owner
    WHERE f.public_folder_id=? AND f.state='ready' AND f.public=1 AND u.disabled=0
    AND (u.role='admin' OR EXISTS(SELECT 1 FROM drive_access a WHERE a.user_id=u.id)) ORDER BY f.name COLLATE NOCASE,f.id`);
  const privateEntries = connection.prepare("SELECT * FROM drive_files WHERE folder_id=? AND owner=? AND state='ready' ORDER BY name COLLATE NOCASE,id");
  const entries: import("@/lib/drive-folder-zip").ZipEntry[] = [];
  const pending = [{ folder: root, name: rootName }];
  const visited = new Set<string>();
  for (const { folder, name } of pending) {
    if (visited.has(folder.id)) throw new DriveError("文件夹路径无效。", 409);
    visited.add(folder.id);
    if (Buffer.byteLength(name) >= 0xffff) throw new DriveError("压缩包内有过长的文件夹路径。", 409);
    entries.push({ name, created: folder.created });
    const used = new Set<string>();
    for (const child of directories.all(scope, folder.id) as FolderRow[]) {
      if (viewer && child.owner !== viewer.id) continue;
      pending.push({ folder: child, name: name + "/" + uniqueZipName(child.name, used) });
    }
    const files = (viewer ? privateEntries.all(folder.id, viewer.id) : publicEntries.all(folder.id)) as DriveRow[];
    for (const file of files) {
      const relative = name + "/" + uniqueZipName(viewer ? file.name : file.public_name ?? file.name, used, true);
      if (Buffer.byteLength(relative) > 0xffff) throw new DriveError("压缩包内有过长的文件路径。", 409);
      const open = () => {
        folderPath(scope, viewer, folder.id);
        const current = viewer ? owned(file.id, driveUser(request)) : publicFile(file.id);
        const parent = viewer ? current.folder_id : current.public_folder_id;
        if (parent !== folder.id) throw new DriveError("文件位置已改变，请重新下载。", 409);
        return readyFilePath(current);
      };
      entries.push({ name: relative, created: file.created, file: { open, size: file.size } });
    }
  }
  return zipResponse(request, rootName, entries);
}

function readyFilePath(row: DriveRow) {
  if (row.state !== "ready") throw new DriveError("文件尚未完成上传。", 409);
  const file = filePath(row.id);
  if (statSync(file, { throwIfNoEntry: false })?.size !== row.size) throw new DriveError("文件暂时不可用，请联系上传者。", 409);
  return file;
}

function streamFile(request: Request, row: DriveRow, pdf = false) {
  const file = readyFilePath(row);
  const etag = `"${createHash("sha256").update(row.id).digest("hex")}"`;
  const disposition = pdf ? 'inline; filename="preview.pdf"' : 'attachment; filename="download"';
  const downloadHeaders: Record<string, string> = { ...headers, "Content-Type": pdf ? "application/pdf" : "application/octet-stream",
    "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(row.name).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16))}`,
    "Accept-Ranges": "bytes", "Content-Security-Policy": pdf ? "frame-ancestors 'self'; base-uri 'none'" : "sandbox", "Referrer-Policy": "no-referrer", ETag: etag };
  let start = 0, end = row.size - 1, status = 200;
  const range = request.headers.get("range");
  const ifRange = request.headers.get("if-range");
  if (range && (!ifRange || ifRange === etag)) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { ...downloadHeaders, "Content-Range": `bytes */${row.size}` } });
    start = match[1] ? Number(match[1]) : Math.max(0, row.size - Number(match[2]));
    end = match[1] && match[2] ? Math.min(Number(match[2]), end) : end;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= row.size) return new Response(null, { status: 416, headers: { ...downloadHeaders, "Content-Range": `bytes */${row.size}` } });
    status = 206;
    downloadHeaders["Content-Range"] = `bytes ${start}-${end}/${row.size}`;
  }
  downloadHeaders["Content-Length"] = String(Math.max(0, end - start + 1));
  if (request.method === "HEAD" || row.size === 0) return new Response(null, { status, headers: downloadHeaders });
  const stream = createReadStream(file, { start, end, signal: request.signal });
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status, headers: downloadHeaders });
}

export async function previewFile(request: Request, id: string, publicly = false) {
  const access = () => publicly ? publicFile(id) : owned(id, driveUser(request));
  const row = access();
  const file = readyFilePath(row);
  const format = previewFormat(row.name);
  if (format === "pdf") {
    const signature = Buffer.alloc(5);
    const fd = openSync(file, "r");
    try { readSync(fd, signature, 0, signature.length, 0); }
    finally { closeSync(fd); }
    if (signature.toString("ascii") !== "%PDF-") throw new DriveError("无法识别这个 PDF 文件。", 415);
    return streamFile(request, row, true);
  }
  if (format === "image") {
    const bytes = await rasterPreview(row, 1920, 1920);
    access();
    return imageResponse(bytes);
  }
  if (format === "word") {
    const { readWordPreview, WORD_PREVIEW_LIMIT } = await import("@/lib/drive-word-preview");
    if (row.size > WORD_PREVIEW_LIMIT) throw new DriveError("DOCX 超过 12 MB，请下载后查看。", 413);
    const blocks = await readWordPreview(file).catch(() => {
      throw new DriveError("无法预览此 DOCX，文件可能受保护、损坏或内容过大。", 415);
    });
    access();
    return driveJson({ blocks });
  }
  throw new DriveError("此格式暂不支持在线预览。", 415);
}

export function driveAccounts() { return database().prepare("SELECT id,username,role,disabled FROM users ORDER BY created_at DESC").all(); }
export async function thumbnail(request: Request, id: string) {
 const row=owned(id,driveUser(request));
 const bytes = await rasterPreview(row, 480, 320);
 owned(id,driveUser(request));
 return imageResponse(bytes);
}

async function rasterPreview(row: DriveRow, width: number, height: number) {
  if (row.state !== "ready" || row.size > 40 * 1024 * 1024 || previewFormat(row.name) !== "image") {
    throw new DriveError("图片格式不支持或文件超过 40 MB，请下载后查看。",404);
  }
  const sharp = (await import("sharp")).default;
  try {
    const image = sharp(filePath(row.id), { limitInputPixels: 40_000_000, animated: false });
    const { format } = await image.metadata();
    if (!format || !["png", "jpeg", "webp", "gif", "heif"].includes(format)) throw new Error("Unsupported raster");
    return await image.rotate().resize(width, height, { fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  } catch { throw new DriveError("此图片无法预览，请下载后查看。", 415); }
}

function imageResponse(bytes: Buffer) {
  return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": "image/webp", "Content-Security-Policy": "sandbox" } });
}

export async function folderCover(request: Request, id: string) {
  const scope = new URL(request.url).searchParams.get("scope") === "public" ? "public" : "private";
  const access = () => {
    const viewer = scope === "private" ? driveUser(request) : null;
    database();
    folderPath(scope, viewer, id);
    return coverFile(scope, getFolder(scope, viewer, id));
  };
  const image = access();
  if (!image) throw new DriveError("未设置可用的封面。", 404);
  const bytes = await rasterPreview(image, 480, 320);
  if (access()?.id !== image.id) throw new DriveError("封面已更改。", 404);
  return imageResponse(bytes);
}

function publicFile(id: string) {
 const row=database().prepare("SELECT * FROM drive_files WHERE id=? AND state='ready' AND public=1").get(id) as DriveRow|undefined;
 if(!row || !driveAllowed(getUserById(row.owner))) throw new DriveError("文件已取消公开或不存在。",404);
 return { ...row, name: row.public_name ?? row.name };
}
export function listPublicDrive(query: string, page: number, folder: string | null = null, viewer: PublicUser | null = null, directoriesOnly = false) {
  const connection = database();
  const editor = driveAllowed(viewer) ? viewer : null;
  const pattern = searchPattern(query);
  const listing = folderListing("public", editor, folder, pattern, page, directoriesOnly);
  const rows = listing.capacity ? connection.prepare(`SELECT f.id,coalesce(f.public_name,f.name) AS name,f.size,f.created,u.username AS uploader
    FROM drive_files f JOIN users u ON u.id=f.owner WHERE f.state='ready' AND f.public=1 AND f.public_folder_id IS ? AND u.disabled=0
    AND (u.role='admin' OR EXISTS(SELECT 1 FROM drive_access a WHERE a.user_id=u.id)) AND coalesce(f.public_name,f.name) LIKE ? ESCAPE '\\'
    ORDER BY f.created DESC,f.id DESC LIMIT ? OFFSET ?`).all(folder, pattern, listing.capacity, listing.fileOffset) as
    { id: string; name: string; size: number; created: string; uploader: string }[] : [];
  return { allowed: true, canOrganize: Boolean(editor), linked: listing.linked, path: listing.path, folders: listing.folders, coverEditable: listing.coverEditable, hasCover: listing.hasCover,
    files: rows.slice(0, pageSize - listing.folders.length).map(row => ({ ...row, editable: Boolean(editor) })),
    more: listing.more || rows.length === listing.capacity && listing.capacity > 0 };
}

function folderId(value: unknown) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !/^[0-9a-f-]{36}$/.test(value)) throw new DriveError("找不到此文件夹。", 404);
  return value;
}

function mayEdit(scope: DriveScope, user: PublicUser | null, owner: string) {
  return Boolean(user && (scope === "public" || user.id === owner));
}

function getFolder(scope: DriveScope, user: PublicUser | null, id: string) {
  const row = db().prepare("SELECT * FROM drive_folders WHERE scope=? AND id=?").get(scope, id) as FolderRow | undefined;
  if (!row || (scope === "private" && row.owner !== user?.id)) {
    throw new DriveError("找不到此文件夹。", 404);
  }
  return row;
}

function folderPath(scope: DriveScope, user: PublicUser | null, id: string | null) {
  const path: { id: string; name: string }[] = [];
  const visited = new Set<string>();
  while (id) {
    if (visited.has(id)) throw new DriveError("文件夹路径无效。", 409);
    const folder = getFolder(scope, user, id);
    path.push({ id: folder.id, name: folder.name });
    visited.add(id);
    id = folder.parent_id;
  }
  return path.reverse();
}

function coverFile(scope: DriveScope, folder: FolderRow) {
  if (!folder.cover_file_id) return null;
  const row = db().prepare("SELECT * FROM drive_files WHERE id=? AND state='ready'").get(folder.cover_file_id) as DriveRow | undefined;
  if (!row || previewFormat(row.name) !== "image" || row.size > 40 * 1024 * 1024) return null;
  const allowed = scope === "private" ? row.folder_id === folder.id && row.owner === folder.owner
    : row.public && row.public_folder_id === folder.id && driveAllowed(getUserById(row.owner));
  return allowed ? row : null;
}

function folderListing(scope: DriveScope, user: PublicUser | null, folder: string | null, pattern: string, page: number, directoriesOnly: boolean) {
  const path = folderPath(scope, user, folder);
  const database = db();
  const offset = page * pageSize;
  const filter = "scope=? AND parent_id IS ? AND (?='public' OR owner=?) AND name LIKE ? ESCAPE '\\'";
  const args = [scope, folder, scope, user?.id ?? null, pattern] as const;
  const rows = database.prepare(`SELECT *, EXISTS(SELECT 1 FROM drive_folders mirror WHERE mirror.source_id=drive_folders.id) AS published
    FROM drive_folders WHERE ${filter} ORDER BY name COLLATE NOCASE,id LIMIT ? OFFSET ?`)
    .all(...args, pageSize + 1, offset) as FolderRow[];
  const more = rows.length > pageSize;
  const folders = rows.slice(0, pageSize).map(row => ({ id: row.id, name: row.name, created: row.created,
    editable: mayEdit(scope, user, row.owner), public: Boolean(row.published), linked: Boolean(row.source_id), hasCover: Boolean(coverFile(scope, row)) }));
  const capacity = more || directoriesOnly ? 0 : pageSize + 1 - folders.length;
  const count = capacity && offset && !rows.length
    ? (database.prepare(`SELECT count(*) AS count FROM drive_folders WHERE ${filter}`).get(...args) as { count: number }).count : offset;
  const current = folder ? getFolder(scope, user, folder) : null;
  const linked = Boolean(current?.source_id);
  return { path, folders, more, capacity, linked,
    coverEditable: Boolean(current && mayEdit(scope, user, current.owner)),
    hasCover: Boolean(current && coverFile(scope, current)),
    fileOffset: Math.max(0, offset - count) };
}

function checkFolderName(scope: DriveScope, user: PublicUser, parent: string | null, name: string, except?: string) {
  const exists = db().prepare(`SELECT 1 FROM drive_folders WHERE scope=? AND parent_id IS ? AND (?='public' OR owner=?)
    AND name=? COLLATE NOCASE AND id IS NOT ?`).get(scope, parent, scope, user.id, name, except ?? null);
  if (exists) throw new DriveError(`此位置已有名为「${name}」的文件夹。`, 409);
}

function directoryNames(value: unknown) {
  if (!Array.isArray(value)) throw new DriveError("文件夹路径无效。");
  return value.map(filename);
}

function uploadDirectory(scope: DriveScope, user: PublicUser, parent: string | null, name: string) {
  const connection = db();
  const existing = connection.prepare("SELECT id FROM drive_folders WHERE scope=? AND (?='public' OR owner=?) AND parent_id IS ? AND name=? COLLATE NOCASE")
    .get(scope, scope, user.id, parent, name) as { id: string } | undefined;
  if (existing) return existing.id;
  const id = randomUUID();
  connection.prepare("INSERT INTO drive_folders(id,scope,owner,parent_id,name,created) VALUES(?,?,?,?,?,?)")
    .run(id, scope, user.id, parent, name, new Date().toISOString());
  return id;
}

function uploadDestination(scope: DriveScope, user: PublicUser, folder: string | null, names: string[]) {
  folderPath(scope, user, folder);
  const place = (inScope: DriveScope, start: string | null) => names.reduce<string | null>(
    (parent, name) => uploadDirectory(inScope, user, parent, name), start
  );
  return { privateFolder: place("private", scope === "private" ? folder : null), publicFolder: scope === "public" ? place("public", folder) : null };
}


function setFilePublication(row: DriveRow, enabled: unknown) {
  if (row.state !== "ready" || typeof enabled !== "boolean") throw new DriveError("只能公开已完成上传的文件。");
  if (enabled) db().prepare("UPDATE drive_files SET public=1 WHERE id=?").run(row.id);
  else db().prepare("UPDATE drive_files SET public=0,public_folder_id=NULL,publication_id=NULL,public_name=NULL WHERE id=?").run(row.id);
}

function privateFolderTree(user: PublicUser, root: string) {
  return db().prepare(`WITH RECURSIVE tree(id,depth) AS (
    SELECT id,0 FROM drive_folders WHERE id=? AND scope='private' AND owner=?
    UNION ALL
    SELECT child.id,tree.depth+1 FROM drive_folders child JOIN tree ON child.parent_id=tree.id
    WHERE child.scope='private' AND child.owner=?
  ) SELECT drive_folders.* FROM tree JOIN drive_folders USING(id) ORDER BY tree.depth,id`)
    .all(root, user.id, user.id) as FolderRow[];
}

function publishedFolderTree(root: string, user: PublicUser) {
  return db().prepare(`WITH RECURSIVE tree(id) AS (
    SELECT id FROM drive_folders WHERE id=? AND source_id IS NOT NULL AND owner=?
    UNION
    SELECT child.id FROM drive_folders child JOIN tree ON child.publication_parent_id=tree.id
    WHERE child.source_id IS NOT NULL AND child.owner=?
  ) SELECT drive_folders.* FROM tree JOIN drive_folders USING(id)`).all(root, user.id, user.id) as FolderRow[];
}

function publicMirror(source: string | null, user: PublicUser) {
  return source ? db().prepare("SELECT * FROM drive_folders WHERE source_id=? AND owner=?").get(source, user.id) as FolderRow | undefined : undefined;
}

function removePublishedFolders(folders: FolderRow[]) {
  const connection = db();
  const removeFiles = connection.prepare("UPDATE drive_files SET public=0,public_folder_id=NULL,publication_id=NULL,public_name=NULL WHERE publication_id=?");
  const hasFolder = connection.prepare("SELECT 1 FROM drive_folders WHERE scope='public' AND parent_id=? LIMIT 1");
  const hasFile = connection.prepare("SELECT 1 FROM drive_files WHERE public_folder_id=? AND public=1 AND state<>'deleted' LIMIT 1");
  const detach = connection.prepare("UPDATE drive_folders SET source_id=NULL,publication_parent_id=NULL,public_edits=0 WHERE id=?");
  const remove = connection.prepare("DELETE FROM drive_folders WHERE id=?");
  // The shared layout can differ from the publication tree after collaborators move folders.
  const byLocation = folders.map(folder => ({ id: folder.id, depth: folderPath("public", null, folder.id).length }))
    .sort((a, b) => b.depth - a.depth);
  for (const { id } of byLocation) removeFiles.run(id);
  for (const { id } of byLocation) {
    if (hasFolder.get(id) || hasFile.get(id)) detach.run(id);
    else remove.run(id);
  }
}

function unpublishFolder(user: PublicUser, source: string) {
  const mirror = publicMirror(source, user);
  if (!mirror) return;
  removePublishedFolders(publishedFolderTree(mirror.id, user));
}

function publishFolder(user: PublicUser, root: string) {
  const tree = privateFolderTree(user, root);
  const known = new Set(tree.map(row => row.id));
  const old = publicMirror(root, user);
  if (old) removePublishedFolders(publishedFolderTree(old.id, user).filter(row => row.source_id && !known.has(row.source_id)));
  const connection = db();
  const nameTaken = connection.prepare("SELECT 1 FROM drive_folders WHERE scope='public' AND parent_id IS ? AND name=? COLLATE NOCASE AND id<>?");
  for (const row of tree) {
    const publicationParent = publicMirror(row.parent_id, user)?.id ?? null;
    const mirror = publicMirror(row.id, user);
    const id = mirror?.id ?? randomUUID();
    let parent = mirror && (mirror.public_edits & publicFolderEdit.position) ? mirror.parent_id : publicationParent;
    if (parent && folderPath("public", null, parent).some(folder => folder.id === id)) parent = mirror?.parent_id ?? null;
    const preferredName = mirror && (mirror.public_edits & publicFolderEdit.name) ? mirror.name : row.name;
    let name = preferredName;
    for (let suffix = 2; nameTaken.get(parent, name, id); suffix++) name = `${preferredName} (${suffix})`;
    connection.prepare(`INSERT INTO drive_folders(id,scope,owner,parent_id,name,created,source_id,publication_parent_id) VALUES(?, 'public', ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,parent_id=excluded.parent_id,publication_parent_id=excluded.publication_parent_id`)
      .run(id, user.id, parent, name, row.created, row.id, publicationParent);
    connection.prepare("UPDATE drive_files SET public=0,public_folder_id=NULL,publication_id=NULL,public_name=NULL WHERE publication_id=? AND folder_id IS NOT ?")
      .run(id, row.id);
    connection.prepare(`UPDATE drive_files SET public=1,publication_id=?,
      public_folder_id=CASE WHEN publication_id=? OR (public=1 AND public_folder_id IS NOT NULL) THEN public_folder_id ELSE ? END
      WHERE owner=? AND folder_id=? AND state='ready'`).run(id, id, id, user.id, row.id);
    if (!mirror || !(mirror.public_edits & publicFolderEdit.cover)) {
      connection.prepare("UPDATE drive_folders SET cover_file_id=? WHERE id=?").run(coverFile("private", row)?.id ?? null, id);
    }
  }
}

function publishEntries(user: PublicUser, body: Record<string, unknown>) {
  if (typeof body.enabled !== "boolean") throw new DriveError("公开参数无效。");
  for (const { id, kind } of selectedEntries(body)) {
    if (kind === "file") setFilePublication(owned(id, user), body.enabled);
    else {
      getFolder("private", user, id);
      if (body.enabled) publishFolder(user, id);
      else unpublishFolder(user, id);
    }
  }
  return { ok: true };
}

function selectedEntries(body: Record<string, unknown>) {
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > pageSize) throw new DriveError("请选择 1 至 50 个项目。");
  const seen = new Set<string>();
  return body.items.map((item): { id: string; kind: "file" | "folder" } => {
    if (!item || typeof item !== "object" || (item.kind !== "folder" && item.kind !== "file")) throw new DriveError("所选项目无效。");
    const id = folderId(item.id);
    if (!id || seen.has(id)) throw new DriveError("所选项目无效。");
    seen.add(id);
    return { id, kind: item.kind };
  });
}

function moveEntries(scope: DriveScope, user: PublicUser, body: Record<string, unknown>) {
  const items = selectedEntries(body);
  const target = folderId(body.parent);
  const ancestors = new Set(folderPath(scope, user, target).map(item => item.id));
  const directoryColumn = scope === "private" ? "folder_id" : "public_folder_id";
  const database = db();
  for (const item of items) {
    const { id } = item;
    if (item.kind === "folder") {
      const folder = getFolder(scope, user, id);
      if (ancestors.has(id)) throw new DriveError("无法将文件夹移动到自身或下级目录。", 409);
      checkFolderName(scope, user, target, folder.name, id);
      database.prepare("UPDATE drive_folders SET parent_id=?,public_edits=public_edits | ? WHERE id=?")
        .run(target, scope === "public" ? publicFolderEdit.position : 0, id);
    } else {
      const row = scope === "private" ? owned(id, user) : publicFile(id);
      if (row.state !== "ready") throw new DriveError("请等文件上传完成后再移动。", 409);
      database.prepare(`UPDATE drive_files SET ${directoryColumn}=? WHERE id=?`).run(target, id);
    }
  }
  return { moved: items.length };
}

export function changeFolders(user: PublicUser, body: Record<string, unknown>) {
  const scope = body.scope;
  if (scope !== "private" && scope !== "public") throw new DriveError("网盘类型无效。");
  const connection = database();
  return transaction(() => {
    if (body.action === "move") return moveEntries(scope, user, body);
    if (scope === "private" && body.action === "publish") return publishEntries(user, body);
    if (body.action === "upload-directory") {
      const names = directoryNames(body.directories);
      if (!names.length) throw new DriveError("请提供文件夹名称。");
      uploadDestination(scope, user, folderId(body.parent), names);
      return { ok: true };
    }
    if (body.action === "create") {
      const parent = folderId(body.parent), name = filename(body.name);
      folderPath(scope, user, parent);
      checkFolderName(scope, user, parent, name);
      const id = randomUUID();
      connection.prepare("INSERT INTO drive_folders(id,scope,owner,parent_id,name,created) VALUES(?,?,?,?,?,?)")
        .run(id, scope, user.id, parent, name, new Date().toISOString());
      return { id };
    }
    const id = folderId(body.id);
    if (!id) throw new DriveError("请选择一个项目。");
    if (scope === "public" && body.action === "rename-file") {
      publicFile(id);
      connection.prepare("UPDATE drive_files SET public_name=? WHERE id=?").run(filename(body.name), id);
      return { ok: true };
    }
    const folder = getFolder(scope, user, id);
    if (body.action === "cover") {
      const cover = folderId(body.file);
      if (cover && !coverFile(scope, { ...folder, cover_file_id: cover })) throw new DriveError("请选择当前文件夹内可预览的图片。");
      connection.prepare("UPDATE drive_folders SET cover_file_id=?,public_edits=public_edits | ? WHERE id=?")
        .run(cover, scope === "public" ? publicFolderEdit.cover : 0, id);
    } else if (body.action === "rename") {
      const name = filename(body.name);
      checkFolderName(scope, user, folder.parent_id, name, id);
      connection.prepare("UPDATE drive_folders SET name=?,public_edits=public_edits | ? WHERE id=?")
        .run(name, scope === "public" ? publicFolderEdit.name : 0, id);
    } else if (body.action === "delete") {
      if (folder.source_id) throw new DriveError("此文件夹可由发布者在私人网盘取消公开。", 409);
      const child = connection.prepare("SELECT 1 FROM drive_folders WHERE parent_id=?").get(id);
      const file = scope === "private"
        ? connection.prepare("SELECT 1 FROM drive_files WHERE folder_id=? AND state<>'deleted'").get(id)
        : connection.prepare("SELECT 1 FROM drive_files WHERE public_folder_id=? AND state<>'deleted' AND public=1").get(id);
      if (child || file) throw new DriveError("文件夹内还有项目，请移出后再删除。", 409);
      if (scope === "private") unpublishFolder(user, id);
      connection.prepare("DELETE FROM drive_folders WHERE id=?").run(id);
    } else throw new DriveError("操作无效。");
    return { ok: true };
  });
}

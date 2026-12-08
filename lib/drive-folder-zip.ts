import "server-only";
import path from "node:path";
import { createReadStream } from "node:fs";
import { addAbortSignal, Readable } from "node:stream";
import { ZipFile } from "yazl";

export type ZipEntry = { name: string; created: string; file?: { size: number; open: () => string } };

export function zipName(input: string) {
  const name = input.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "") || "_";
  return /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(name) ? "_" + name : name;
}

export function uniqueZipName(input: string, used: Set<string>, file = false) {
  const base = zipName(input);
  const extension = file ? path.posix.extname(base) : "";
  const stem = extension ? base.slice(0, -extension.length) : base;
  let name = base;
  for (let index = 2; used.has(name.toLowerCase()); index++) name = stem + " (" + index + ")" + extension;
  used.add(name.toLowerCase());
  return name;
}

export function zipResponse(request: Request, name: string, entries: ZipEntry[]) {
  const zip = new ZipFile();
  const controller = new AbortController();
  const output = zip.outputStream as Readable;
  zip.on("error", error => output.destroy(error));
  output.once("close", () => controller.abort());
  const head = request.method === "HEAD";
  const stream = head ? null : Readable.toWeb(addAbortSignal(request.signal, output), {
    strategy: { highWaterMark: 64 * 1024, size: (chunk: Uint8Array) => chunk.byteLength },
  }) as ReadableStream<Uint8Array>;
  if (head) output.on("error", () => {});

  for (const entry of entries) {
    const mtime = new Date(entry.created);
    if (!entry.file) {
      zip.addEmptyDirectory(entry.name, { mtime });
      continue;
    }
    const file = entry.file;
    zip.addReadStreamLazy(entry.name, { mtime, size: file.size, compress: false }, callback => {
      if (head || controller.signal.aborted) return;
      try {
        const source = createReadStream(file.open(), { signal: controller.signal });
        callback(null, source);
      } catch (error) {
        (callback as (error: Error) => void)(error as Error);
      }
    });
  }
  let size = -1;
  zip.end({ forceZip64Format: false, comment: "" }, (length?: number) => { size = length ?? -1; });
  if (head) output.destroy();
  const filename = encodeURIComponent(name + ".zip").replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16));
  return new Response(stream, { headers: {
    "Cache-Control": "private, no-store",
    "Content-Type": "application/zip",
    "Content-Disposition": "attachment; filename=\"folder.zip\"; filename*=UTF-8''" + filename,
    "X-Content-Type-Options": "nosniff",
    ...(size >= 0 ? { "Content-Length": String(size) } : {}),
  } });
}
